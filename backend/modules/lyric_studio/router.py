from __future__ import annotations

import shutil
import threading
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from modules.lyric_studio.config import (
    AI_PROVIDER,
    FFMPEG_BIN,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    OPENAI_API_KEY,
    OPENAI_BASE_URL,
    OPENAI_MODEL,
    RENDERS_DIR,
    WHISPER_COMPUTE_TYPE,
    WHISPER_DEVICE,
    WHISPER_MODEL,
)
from modules.lyric_studio.schemas import (
    DirectScenarioRequest,
    DownloadTrackRequest,
    ProcessClipRequest,
    RenderRequest,
    RenderStatus,
    SearchTrackItem,
    SearchTrackRequest,
    TrackLoadedResponse,
)
from modules.lyric_studio.services.align_service import align_clip_lyrics
from modules.lyric_studio.services.audio_service import (
    download_track,
    get_track_meta,
    save_uploaded_audio,
    save_uploaded_media,
    search_tracks,
    slice_audio_clip,
)
from modules.lyric_studio.services.director_service import direct_scenario
from modules.lyric_studio.services.drop_detector import analyze_drop, compute_bpm_and_beats
from modules.lyric_studio.services.lyrics_service import fetch_lyrics_cascade, sanitize_lyrics
from modules.lyric_studio.services.render_service import get_render_status, start_render_job

router = APIRouter(prefix="/api/lyric", tags=["lyric-studio"])

_CLIP_JOBS: Dict[str, Dict[str, Any]] = {}


@router.get("/health")
def lyric_health() -> Dict[str, Any]:
    renders = sorted(RENDERS_DIR.glob("*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True)
    last_render = renders[0].name if renders else None
    return {
        "status": "ok",
        "ffmpeg": FFMPEG_BIN,
        "demucsAvailable": shutil.which("demucs") is not None,
        "lastRender": last_render,
        "renderCount": len(renders),
        "whisper": {
            "model": WHISPER_MODEL,
            "device": WHISPER_DEVICE,
            "computeType": WHISPER_COMPUTE_TYPE,
        },
        "ai": {
            "defaultProvider": AI_PROVIDER,
            "openaiConfigured": bool(OPENAI_API_KEY),
            "openaiBaseUrl": OPENAI_BASE_URL,
            "openaiModel": OPENAI_MODEL,
            "geminiConfigured": bool(GEMINI_API_KEY),
            "geminiModel": GEMINI_MODEL,
        },
    }


@router.post("/tracks/search", response_model=List[SearchTrackItem])
def api_search_tracks(req: SearchTrackRequest) -> List[SearchTrackItem]:
    try:
        return search_tracks(req.query, platform=req.platform, limit=req.limit)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Search failed: {exc}")


@router.post("/tracks/download", response_model=TrackLoadedResponse)
def api_download_track(req: DownloadTrackRequest) -> TrackLoadedResponse:
    try:
        track_id, meta, cached = download_track(
            url=req.url,
            title_override=req.title,
            artist_override=req.artist,
            thumbnail_override=req.thumbnail,
        )
        drop_start, drop_end, duration_ms, curve = analyze_drop(track_id)
        return TrackLoadedResponse(
            trackId=track_id,
            title=meta["title"],
            artist=meta["artist"],
            coverUrl=meta.get("coverUrl", ""),
            fullAudioUrl=meta["fullAudioUrl"],
            durationMs=duration_ms,
            suggestedDropStartMs=drop_start,
            suggestedDropEndMs=drop_end,
            energyCurve=curve,
            cached=cached,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Download/analysis failed: {exc}")


@router.post("/tracks/upload", response_model=TrackLoadedResponse)
async def api_upload_track(
    file: UploadFile = File(...),
    title: Optional[str] = Form(default=None),
    artist: Optional[str] = Form(default=None),
) -> TrackLoadedResponse:
    try:
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Empty audio file")
        track_id, meta, cached = save_uploaded_audio(
            filename=file.filename or "audio.mp3",
            content=content,
            title=title,
            artist=artist,
        )
        drop_start, drop_end, duration_ms, curve = analyze_drop(track_id)
        return TrackLoadedResponse(
            trackId=track_id,
            title=meta["title"],
            artist=meta["artist"],
            coverUrl=meta.get("coverUrl", ""),
            fullAudioUrl=meta["fullAudioUrl"],
            durationMs=duration_ms,
            suggestedDropStartMs=drop_start,
            suggestedDropEndMs=drop_end,
            energyCurve=curve,
            cached=cached,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Upload/analysis failed: {exc}")


@router.post("/media/background")
async def api_upload_background(file: UploadFile = File(...)) -> Dict[str, str]:
    try:
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Empty media file")
        return save_uploaded_media(file.filename or "bg.mp4", content)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Background upload failed: {exc}")


def _run_process_clip_sync(
    req: ProcessClipRequest,
    progress_cb: Optional[Any] = None,
) -> Dict[str, Any]:
    meta = get_track_meta(req.trackId)
    clip_path, clip_url = slice_audio_clip(req.trackId, req.startMs, req.endMs)
    if progress_cb:
        progress_cb(1, "1/4 Очистка текста...", 15)
    lyrics_data = fetch_lyrics_cascade(req.trackId, meta["artist"], meta["title"])
    if req.customLyrics:
        plain_text = sanitize_lyrics(req.customLyrics)
    else:
        plain_text = sanitize_lyrics(lyrics_data.get("plainText", ""))

    words, align_method, demucs_used = align_clip_lyrics(
        track_id=req.trackId,
        clip_path=clip_path,
        start_ms=req.startMs,
        end_ms=req.endMs,
        lyrics_data=lyrics_data,
        use_demucs=req.useDemucs,
        custom_lyrics=req.customLyrics,
        language=req.language,
        progress_cb=progress_cb,
    )

    if progress_cb:
        progress_cb(4, "4/4 Сборка сцен и битов...", 92)
    bpm, beat_times_ms = compute_bpm_and_beats(str(clip_path))

    return {
        "trackId": req.trackId,
        "clipAudioUrl": clip_url,
        "clipStartMs": req.startMs,
        "clipEndMs": req.endMs,
        "durationMs": max(3000, req.endMs - req.startMs),
        "lyricsSource": lyrics_data.get("source", "unknown"),
        "alignmentMethod": align_method,
        "demucsUsed": demucs_used,
        "plainLyrics": plain_text,
        "bpm": bpm,
        "beatTimesMs": beat_times_ms,
        "words": [w.model_dump() for w in words],
    }


@router.post("/clips/process")
def api_process_clip(req: ProcessClipRequest) -> Dict[str, Any]:
    try:
        return _run_process_clip_sync(req)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Clip processing failed: {exc}")


@router.post("/clips/process-async")
def api_process_clip_async(req: ProcessClipRequest) -> Dict[str, Any]:
    job_id = uuid.uuid4().hex[:12]
    _CLIP_JOBS[job_id] = {
        "jobId": job_id,
        "status": "running",
        "step": 1,
        "totalSteps": 4,
        "percent": 10,
        "label": "1/4 Очистка текста...",
        "result": None,
        "error": None,
    }

    def _worker() -> None:
        def _on_prog(step: int, label: str, percent: int) -> None:
            _CLIP_JOBS[job_id].update(
                {"step": step, "totalSteps": 4, "percent": percent, "label": label}
            )

        try:
            res = _run_process_clip_sync(req, progress_cb=_on_prog)
            _CLIP_JOBS[job_id].update(
                {
                    "status": "done",
                    "step": 4,
                    "percent": 100,
                    "label": "Готово",
                    "result": res,
                }
            )
        except Exception as exc:
            _CLIP_JOBS[job_id].update(
                {
                    "status": "error",
                    "label": f"Ошибка: {exc}",
                    "error": str(exc),
                }
            )

    threading.Thread(target=_worker, daemon=True).start()
    return _CLIP_JOBS[job_id]


@router.get("/clips/job/{job_id}")
def api_clip_job_status(job_id: str) -> Dict[str, Any]:
    job = _CLIP_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Clip processing job not found")
    return job


@router.post("/director/generate")
def api_direct_scenario(req: DirectScenarioRequest) -> Dict[str, Any]:
    try:
        return direct_scenario(
            title=req.title,
            artist=req.artist,
            lyrics=req.lyrics,
            duration_ms=req.durationMs,
            provider=req.provider,
            api_key=req.apiKey,
            base_url=req.baseUrl,
            model=req.model,
            watermark=req.watermark,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI Director failed: {exc}")


@router.post("/render", response_model=RenderStatus)
def api_start_render(req: RenderRequest) -> RenderStatus:
    return start_render_job(
        scenario=req.scenario,
        aspect_ratio=req.aspectRatio,
        crf=req.crf,
        concurrency=req.concurrency,
    )


@router.get("/render/{job_id}", response_model=RenderStatus)
def api_render_status(job_id: str) -> RenderStatus:
    st = get_render_status(job_id)
    if not st:
        raise HTTPException(status_code=404, detail="Render job not found")
    return st
