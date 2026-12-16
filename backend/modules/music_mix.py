from __future__ import annotations

import array
import hashlib
import json
import math
import re
import subprocess
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import yt_dlp
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from modules.lyric_studio.config import BACKEND_DIR, FFMPEG_BIN, FFMPEG_DIR
from modules.lyric_studio.services.audio_service import (
    UA_HEADERS,
    _clean_artist_title,
    _extract_direct_page_audio,
    _norm_dedup_key,
    upgrade_cover_url,
)
from modules.lyric_studio.services.quiz_service import ARTIST_ALIAS_GROUPS

MIX_CACHE_DIR = BACKEND_DIR / "generated_media" / "music_mix_cache"
MIX_CACHE_DIR.mkdir(parents=True, exist_ok=True)

CAMELOT_KEYS = [
    "1A", "2A", "3A", "4A", "5A", "6A", "7A", "8A", "9A", "10A", "11A", "12A",
    "1B", "2B", "3B", "4B", "5B", "6B", "7B", "8B", "9B", "10B", "11B", "12B",
]

BROWSER_AUDIO_EXTS = {".mp3", ".m4a", ".aac", ".webm", ".opus", ".ogg", ".wav"}

# Fast in-memory cache for track searches (TTL 5 minutes)
_SEARCH_CACHE: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}
_SEARCH_CACHE_TTL = 300.0
_SHARED_HTTP = httpx.Client(
    timeout=httpx.Timeout(connect=1.5, read=2.0, write=2.0, pool=2.0),
    follow_redirects=True,
    headers=UA_HEADERS,
)

router = APIRouter(prefix="/api/music-mix", tags=["music-mix"])


class MixPrepareRequest(BaseModel):
    trackId: Optional[str] = None
    title: str
    artist: str
    coverUrl: str = ""
    previewUrl: str = ""
    sourceUrl: str = ""
    durationSec: Optional[float] = None
    fullMode: bool = False


def _hash_key(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _resolve_alias_query(query: str) -> str:
    low = query.strip().lower().replace("ё", "е")
    for group in ARTIST_ALIAS_GROUPS:
        if any(alias in low for alias in group):
            for alias in group:
                if re.search(r"[a-z]", alias):
                    return alias
    return ""


def _search_itunes_mix(query: str, country: str = "RU", limit: int = 18) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = (
        f"https://itunes.apple.com/search?term={encoded}"
        f"&entity=song&country={urllib.parse.quote(country)}&limit={limit}"
    )
    out: List[Dict[str, Any]] = []
    try:
        resp = _SHARED_HTTP.get(url, timeout=2.2)
        if resp.status_code != 200:
            return out
        for item in resp.json().get("results", []):
            title = (item.get("trackName") or "").strip()
            artist = (item.get("artistName") or "").strip()
            preview = (item.get("previewUrl") or "").strip()
            if not title:
                continue
            cover = upgrade_cover_url(item.get("artworkUrl100") or item.get("artworkUrl60") or "")
            dur_ms = item.get("trackTimeMillis") or 30000
            out.append(
                {
                    "id": f"itunes_{item.get('trackId') or _hash_key(artist + title)}",
                    "title": title,
                    "artist": artist or query,
                    "coverUrl": cover,
                    "previewUrl": preview,
                    "sourceUrl": f"ytsearch1:{artist} - {title} audio",
                    "durationSec": round(max(10.0, float(dur_ms) / 1000.0), 1),
                    "source": "itunes",
                }
            )
    except Exception:
        pass
    return out


def _search_deezer_mix(query: str, limit: int = 18) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = f"https://api.deezer.com/search?q={encoded}&limit={limit}"
    out: List[Dict[str, Any]] = []
    try:
        resp = _SHARED_HTTP.get(url, timeout=1.8)
        if resp.status_code != 200:
            return out
        for item in resp.json().get("data", []):
            title = (item.get("title_short") or item.get("title") or "").strip()
            if not title:
                continue
            artist_obj = item.get("artist") or {}
            album_obj = item.get("album") or {}
            artist = (artist_obj.get("name") or "").strip()
            preview = (item.get("preview") or "").strip()
            cover = (
                album_obj.get("cover_xl")
                or album_obj.get("cover_big")
                or album_obj.get("cover_medium")
                or ""
            )
            out.append(
                {
                    "id": f"deezer_{item.get('id') or _hash_key(artist + title)}",
                    "title": title,
                    "artist": artist or query,
                    "coverUrl": cover,
                    "previewUrl": preview,
                    "sourceUrl": f"ytsearch1:{artist} - {title} audio",
                    "durationSec": float(item.get("duration") or 30),
                    "source": "deezer",
                }
            )
    except Exception:
        pass
    return out


def _ytdlp_flat_search(expr: str, platform: str) -> List[Dict[str, Any]]:
    ydl_opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "noplaylist": True,
        "socket_timeout": 5,
        "http_headers": UA_HEADERS,
    }
    out: List[Dict[str, Any]] = []
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(expr, download=False)
            entries = info.get("entries") if isinstance(info, dict) and "entries" in info else [info]
            for entry in entries or []:
                if not entry:
                    continue
                raw_title = entry.get("title") or "Untitled"
                uploader = entry.get("artist") or entry.get("uploader") or entry.get("channel") or ""
                artist, title = _clean_artist_title(raw_title, uploader)
                webpage_url = entry.get("webpage_url") or entry.get("url") or ""
                if webpage_url and not webpage_url.startswith("http") and entry.get("id"):
                    webpage_url = f"https://www.youtube.com/watch?v={entry['id']}"
                if not webpage_url:
                    continue
                thumbs = entry.get("thumbnails") or []
                thumb = upgrade_cover_url(entry.get("thumbnail") or (thumbs[-1].get("url") if thumbs else ""))
                out.append(
                    {
                        "id": f"{platform}_{entry.get('id') or _hash_key(webpage_url)}",
                        "title": title,
                        "artist": artist,
                        "coverUrl": thumb or "",
                        "previewUrl": "",
                        "sourceUrl": webpage_url,
                        "durationSec": entry.get("duration"),
                        "source": platform,
                    }
                )
    except Exception:
        pass
    return out


def search_mix_tracks(query: str, limit: int = 16) -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []

    target = max(6, min(25, int(limit or 16)))
    cache_id = f"{q.lower()}:{target}"
    now = time.time()
    cached = _SEARCH_CACHE.get(cache_id)
    if cached and (now - cached[0]) < _SEARCH_CACHE_TTL:
        return cached[1]

    is_url = q.startswith("http://") or q.startswith("https://")
    results: List[Dict[str, Any]] = []
    seen: set[str] = set()

    def _add(item: Dict[str, Any]) -> None:
        key = _norm_dedup_key(str(item.get("artist") or ""), str(item.get("title") or ""))
        if not key or key in seen:
            return
        seen.add(key)
        results.append(item)

    if is_url:
        if "lmusic.kz" in q.lower() or re.search(r"\.(mp3|wav|m4a|ogg)(\?.*)?$", q, re.IGNORECASE):
            parsed = _extract_direct_page_audio(q)
            if parsed:
                _add(
                    {
                        "id": f"url_{_hash_key(q)}",
                        "title": parsed["title"],
                        "artist": parsed["artist"],
                        "coverUrl": parsed["thumbnail"],
                        "previewUrl": "",
                        "sourceUrl": q,
                        "durationSec": None,
                        "source": "url",
                    }
                )
        if not results:
            for item in _ytdlp_flat_search(q, "url"):
                _add(item)
    else:
        alias_q = _resolve_alias_query(q)
        pool = ThreadPoolExecutor(max_workers=4)
        f_ru = pool.submit(_search_itunes_mix, q, "RU", 15)
        f_us = pool.submit(_search_itunes_mix, q, "US", 15)
        f_dz = pool.submit(_search_deezer_mix, q, 15)
        f_al = pool.submit(_search_itunes_mix, alias_q, "RU", 12) if alias_q and alias_q != q.lower() else None

        primary = [f_ru, f_us] + ([f_al] if f_al is not None else [])
        wait(primary, timeout=1.8)
        wait([f_dz], timeout=0.35)

        batches: List[List[Dict[str, Any]]] = []
        for fut in primary + [f_dz]:
            if fut.done():
                try:
                    batches.append(fut.result())
                except Exception:
                    pass
        pool.shutdown(wait=False)

        with_preview: List[Dict[str, Any]] = []
        without_preview: List[Dict[str, Any]] = []
        for batch in batches:
            for item in batch:
                if item.get("previewUrl"):
                    with_preview.append(item)
                else:
                    without_preview.append(item)

        for item in with_preview + without_preview:
            _add(item)
            if len(results) >= target:
                break

        # Fast parallel SoundCloud + YouTube lookup for underground / CIS tracks absent on iTunes/Deezer
        if len(results) < 4:
            yt_pool = ThreadPoolExecutor(max_workers=2)
            f_sc = yt_pool.submit(_ytdlp_flat_search, f"scsearch6:{q}", "soundcloud")
            f_yt = yt_pool.submit(_ytdlp_flat_search, f"ytsearch6:{q}", "youtube")
            wait([f_sc, f_yt], timeout=3.8)
            for fut in (f_sc, f_yt):
                if fut.done():
                    try:
                        for item in fut.result():
                            _add(item)
                            if len(results) >= target:
                                break
                    except Exception:
                        pass
            yt_pool.shutdown(wait=False)

    final = results[:target]
    if final:
        _SEARCH_CACHE[cache_id] = (now, final)
    return final


def _estimate_bpm_from_energies(energies: List[float], frame_hz: float = 25.0) -> int:
    """Fast onset-envelope autocorrelation BPM estimator (78..164 BPM, < 5ms)."""
    if len(energies) < int(frame_hz * 6):
        return 124
    onsets = [max(0.0, energies[i] - energies[i - 1]) for i in range(1, len(energies))]
    mean_o = sum(onsets) / max(1, len(onsets))
    norm = [x - mean_o for x in onsets]

    win_n = min(len(norm), int(frame_hz * 24))
    seg = norm[:win_n]

    def _score(bpm_val: int) -> float:
        lag = int(round((60.0 / bpm_val) * frame_hz))
        if lag <= 2 or lag >= win_n - 4:
            return -1e9
        corr = sum(seg[k] * seg[k + lag] for k in range(win_n - lag))
        if 92 <= bpm_val <= 142:
            corr *= 1.08
        return corr

    # Coarse step-2 pass then local +-1 refinement
    coarse_best = max(range(78, 164, 2), key=_score)
    best_bpm = max(range(max(76, coarse_best - 2), min(165, coarse_best + 3)), key=_score)
    return best_bpm


def _analyze_audio_file(audio_path: Path, key_seed: str, fallback_duration: Optional[float] = None) -> Dict[str, Any]:
    """Decode audio via ultra-fast 2kHz mono PCM to compute waveform peaks, duration, and BPM."""
    cmd = [
        FFMPEG_BIN,
        "-i",
        str(audio_path),
        "-ac",
        "1",
        "-ar",
        "2000",
        "-f",
        "s16le",
        "-hide_banner",
        "-loglevel",
        "error",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    raw = proc.stdout
    if not raw or len(raw) < 400:
        dur = float(fallback_duration or 30.0)
        return {
            "durationSec": round(dur, 1),
            "peaks": [round(0.32 + 0.45 * abs(math.sin(i * 0.42)), 3) for i in range(240)],
            "bpm": 124,
            "camelotKey": CAMELOT_KEYS[sum(ord(c) for c in key_seed) % len(CAMELOT_KEYS)],
        }

    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    sr = 2000
    dur_sec = max(1.0, len(samples) / float(sr))

    # 40ms frames (25 Hz) -> 80 samples per bucket for instant BPM estimation
    bucket_25hz = 80
    energies: List[float] = []
    # Analyze first 32 seconds for BPM speed
    max_bpm_samples = min(len(samples), sr * 32)
    for i in range(0, max_bpm_samples, bucket_25hz):
        seg = samples[i : i + bucket_25hz]
        if not seg:
            continue
        energies.append(math.sqrt(sum(v * v for v in seg) / len(seg)))

    bpm = _estimate_bpm_from_energies(energies, frame_hz=25.0)

    # 240 high-resolution visual waveform bars for smooth horizontal track dragging
    target_bars = 240
    step = max(1, len(samples) // target_bars)
    bars_raw: List[float] = []
    for b in range(target_bars):
        s = b * step
        e = min(len(samples), s + step)
        chunk = samples[s:e]
        if not chunk:
            bars_raw.append(0.15)
            continue
        stride = max(1, len(chunk) // 24)
        sub = chunk[::stride]
        rms = math.sqrt(sum(v * v for v in sub) / len(sub))
        peak = max(abs(v) for v in sub)
        bars_raw.append(0.55 * rms + 0.45 * peak)

    mx = max(bars_raw) if bars_raw else 1.0
    if mx <= 1e-6:
        mx = 1.0
    peaks = [round(min(1.0, max(0.08, v / mx)), 3) for v in bars_raw]
    camelot = CAMELOT_KEYS[int(hashlib.md5(key_seed.encode("utf-8")).hexdigest()[:4], 16) % len(CAMELOT_KEYS)]

    return {
        "durationSec": round(dur_sec, 1),
        "peaks": peaks,
        "bpm": bpm,
        "camelotKey": camelot,
    }


def _cache_cover(cover_url: str, cache_key: str) -> str:
    if not cover_url:
        return ""
    cover_file = MIX_CACHE_DIR / f"cover_{cache_key}.jpg"
    if cover_file.exists() and cover_file.stat().st_size > 512:
        return f"/api/music-mix/file/{cover_file.name}"
    try:
        with httpx.Client(timeout=6.0, follow_redirects=True, headers=UA_HEADERS) as client:
            resp = client.get(cover_url)
            if resp.status_code == 200 and len(resp.content) > 512:
                cover_file.write_bytes(resp.content)
                return f"/api/music-mix/file/{cover_file.name}"
    except Exception:
        pass
    return cover_url


def _fast_download_yt_audio(target_src: str, cache_key: str) -> Path:
    """Download native audio directly via yt-dlp without slow MP3 re-encoding unless needed."""
    for ext in (".m4a", ".mp3", ".webm", ".opus", ".ogg", ".wav"):
        cand = MIX_CACHE_DIR / f"audio_{cache_key}{ext}"
        if cand.exists() and cand.stat().st_size > 2048:
            return cand

    # 1) Try direct .mp3 / lmusic.kz link first
    if "lmusic.kz" in target_src.lower() or re.search(r"\.(mp3|wav|m4a|ogg)(\?.*)?$", target_src, re.IGNORECASE):
        parsed = _extract_direct_page_audio(target_src)
        if parsed and parsed.get("audio_url"):
            with httpx.Client(timeout=20.0, follow_redirects=True, headers=UA_HEADERS) as client:
                resp = client.get(parsed["audio_url"])
                resp.raise_for_status()
                dest = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"
                dest.write_bytes(resp.content)
                return dest

    # 2) Fast yt-dlp bestaudio download WITHOUT FFmpegExtractAudio slow re-encode
    out_tmpl = str(MIX_CACHE_DIR / f"dl_{cache_key}.%(ext)s")
    ydl_opts: Dict[str, Any] = {
        "format": "bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best",
        "outtmpl": out_tmpl,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 8,
        "http_headers": UA_HEADERS,
    }
    if FFMPEG_DIR:
        ydl_opts["ffmpeg_location"] = FFMPEG_DIR

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.extract_info(target_src, download=True)

    downloaded = [p for p in MIX_CACHE_DIR.glob(f"dl_{cache_key}.*") if p.is_file() and p.stat().st_size > 2048]
    if not downloaded:
        raise RuntimeError("Не удалось скачать аудиодорожку")

    src = downloaded[0]
    ext = src.suffix.lower()
    if ext in BROWSER_AUDIO_EXTS:
        dest = MIX_CACHE_DIR / f"audio_{cache_key}{ext}"
        src.replace(dest)
        return dest

    # Convert exotic container (.mp4/.mkv/.ts) directly to audio
    dest = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"
    res = subprocess.run(
        [FFMPEG_BIN, "-y", "-i", str(src), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(dest)],
        capture_output=True,
        text=True,
    )
    src.unlink(missing_ok=True)
    if res.returncode != 0 or not dest.exists():
        raise RuntimeError(f"FFmpeg error: {res.stderr.strip()[:200]}")
    return dest


@router.get("/search")
async def api_mix_search(q: str = Query(..., min_length=1), limit: int = 16) -> Dict[str, Any]:
    tracks = search_mix_tracks(q, limit=limit)
    return {"ok": True, "tracks": tracks}


@router.post("/prepare")
async def api_mix_prepare(req: MixPrepareRequest) -> Dict[str, Any]:
    seed = f"{'full' if req.fullMode else 'prev'}:{req.previewUrl or req.sourceUrl}:{req.artist}:{req.title}"
    cache_key = _hash_key(seed)
    meta_file = MIX_CACHE_DIR / f"meta_{cache_key}.json"

    if meta_file.exists():
        try:
            cached = json.loads(meta_file.read_text(encoding="utf-8"))
            audio_fname = Path(str(cached.get("audioUrl") or "")).name
            if audio_fname and (MIX_CACHE_DIR / audio_fname).exists():
                return {"ok": True, "track": cached}
        except Exception:
            pass

    audio_file: Optional[Path] = None

    # Fast path 1: direct native download of iTunes .m4a / Deezer .mp3 preview (ZERO ffmpeg transcoding!)
    if not req.fullMode and req.previewUrl:
        ext_guess = ".m4a" if ".m4a" in req.previewUrl.lower() else ".mp3"
        dest_preview = MIX_CACHE_DIR / f"audio_{cache_key}{ext_guess}"
        if dest_preview.exists() and dest_preview.stat().st_size > 2048:
            audio_file = dest_preview
        else:
            for _attempt in range(2):
                try:
                    resp = _SHARED_HTTP.get(req.previewUrl, timeout=6.0)
                    if resp.status_code == 200 and len(resp.content) > 2048:
                        dest_preview.write_bytes(resp.content)
                        audio_file = dest_preview
                        break
                except Exception:
                    pass

    # Path 2: YouTube / SoundCloud / full track direct native bestaudio download
    if audio_file is None:
        target_src = req.sourceUrl.strip() or f"ytsearch1:{req.artist} - {req.title} audio"
        try:
            audio_file = _fast_download_yt_audio(target_src, cache_key)
        except Exception as exc:
            if req.previewUrl:
                ext_guess = ".m4a" if ".m4a" in req.previewUrl.lower() else ".mp3"
                dest_fb = MIX_CACHE_DIR / f"audio_{cache_key}{ext_guess}"
                try:
                    with httpx.Client(timeout=8.0, follow_redirects=True, headers=UA_HEADERS) as client:
                        resp = client.get(req.previewUrl)
                        if resp.status_code == 200 and len(resp.content) > 2048:
                            dest_fb.write_bytes(resp.content)
                            audio_file = dest_fb
                except Exception:
                    pass
            if audio_file is None:
                raise HTTPException(status_code=502, detail=f"Не удалось загрузить аудио: {exc}")

    # Analyze waveform/BPM fast; keep direct HTTPS cover URL for instant rendering without blocking prepare
    analysis = _analyze_audio_file(audio_file, f"{req.artist}:{req.title}", req.durationSec)
    local_cover = req.coverUrl if req.coverUrl.startswith(("http://", "https://")) else _cache_cover(req.coverUrl, cache_key)

    payload = {
        "id": req.trackId or cache_key,
        "cacheKey": cache_key,
        "title": req.title,
        "artist": req.artist,
        "coverUrl": local_cover,
        "audioUrl": f"/api/music-mix/file/{audio_file.name}",
        "durationSec": analysis["durationSec"],
        "displayDurationSec": req.durationSec or analysis["durationSec"],
        "bpm": analysis["bpm"],
        "camelotKey": analysis["camelotKey"],
        "peaks": analysis["peaks"],
        "isFull": bool(req.fullMode or not req.previewUrl),
        "canLoadFull": bool(not req.fullMode and (req.sourceUrl or req.title)),
        "previewUrl": req.previewUrl,
        "sourceUrl": req.sourceUrl,
    }
    meta_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True, "track": payload}


@router.post("/upload")
async def api_mix_upload(file: UploadFile = File(...)) -> Dict[str, Any]:
    raw = await file.read()
    if not raw or len(raw) < 1024:
        raise HTTPException(status_code=400, detail="Пустой аудиофайл")

    cache_key = hashlib.sha256(raw).hexdigest()[:16]
    meta_file = MIX_CACHE_DIR / f"meta_{cache_key}.json"

    if meta_file.exists():
        try:
            cached = json.loads(meta_file.read_text(encoding="utf-8"))
            audio_fname = Path(str(cached.get("audioUrl") or "")).name
            if audio_fname and (MIX_CACHE_DIR / audio_fname).exists():
                return {"ok": True, "track": cached}
        except Exception:
            pass

    ext = Path(file.filename or "track.mp3").suffix.lower() or ".mp3"
    if ext in BROWSER_AUDIO_EXTS:
        audio_file = MIX_CACHE_DIR / f"audio_{cache_key}{ext}"
        audio_file.write_bytes(raw)
    else:
        raw_tmp = MIX_CACHE_DIR / f"upload_{cache_key}{ext}"
        raw_tmp.write_bytes(raw)
        audio_file = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"
        res = subprocess.run(
            [FFMPEG_BIN, "-y", "-i", str(raw_tmp), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(audio_file)],
            capture_output=True,
            text=True,
        )
        raw_tmp.unlink(missing_ok=True)
        if res.returncode != 0 or not audio_file.exists():
            raise HTTPException(status_code=400, detail="Неподдерживаемый формат аудио")

    stem = Path(file.filename or "Uploaded Track").stem
    artist, title = ("Local Track", stem)
    if " - " in stem:
        parts = stem.split(" - ", 1)
        artist, title = parts[0].strip() or "Local Track", parts[1].strip() or stem

    analysis = _analyze_audio_file(audio_file, f"{artist}:{title}")
    payload = {
        "id": f"upload_{cache_key}",
        "cacheKey": cache_key,
        "title": title,
        "artist": artist,
        "coverUrl": "",
        "audioUrl": f"/api/music-mix/file/{audio_file.name}",
        "durationSec": analysis["durationSec"],
        "displayDurationSec": analysis["durationSec"],
        "bpm": analysis["bpm"],
        "camelotKey": analysis["camelotKey"],
        "peaks": analysis["peaks"],
        "isFull": True,
        "canLoadFull": False,
        "previewUrl": "",
        "sourceUrl": "",
    }
    meta_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True, "track": payload}


@router.get("/file/{filename}")
async def api_mix_file(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    if safe_name != filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    path = MIX_CACHE_DIR / safe_name
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    ext = path.suffix.lower()
    mime_map = {
        ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4",
        ".aac": "audio/aac",
        ".webm": "audio/webm",
        ".opus": "audio/opus",
        ".ogg": "audio/ogg",
        ".wav": "audio/wav",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
    }
    return FileResponse(str(path), media_type=mime_map.get(ext, "application/octet-stream"))
