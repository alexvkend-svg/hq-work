from __future__ import annotations

import array
import hashlib
import json
import math
import re
import subprocess
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from modules.lyric_studio.config import BACKEND_DIR, FFMPEG_BIN
from modules.lyric_studio.services.audio_service import (
    UA_HEADERS,
    _norm_dedup_key,
    download_track,
    search_tracks as yt_search_tracks,
    upgrade_cover_url,
)
from modules.lyric_studio.services.quiz_service import ARTIST_ALIAS_GROUPS

MIX_CACHE_DIR = BACKEND_DIR / "generated_media" / "music_mix_cache"
MIX_CACHE_DIR.mkdir(parents=True, exist_ok=True)

CAMELOT_KEYS = [
    "1A", "2A", "3A", "4A", "5A", "6A", "7A", "8A", "9A", "10A", "11A", "12A",
    "1B", "2B", "3B", "4B", "5B", "6B", "7B", "8B", "9B", "10B", "11B", "12B",
]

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


def _search_itunes_mix(query: str, country: str = "RU", limit: int = 25) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = (
        f"https://itunes.apple.com/search?term={encoded}"
        f"&entity=song&country={urllib.parse.quote(country)}&limit={limit}"
    )
    out: List[Dict[str, Any]] = []
    try:
        with httpx.Client(timeout=4.5, follow_redirects=True, headers=UA_HEADERS) as client:
            resp = client.get(url)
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


def _search_deezer_mix(query: str, limit: int = 25) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = f"https://api.deezer.com/search?q={encoded}&limit={limit}"
    out: List[Dict[str, Any]] = []
    try:
        with httpx.Client(timeout=4.5, follow_redirects=True, headers=UA_HEADERS) as client:
            resp = client.get(url)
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


def search_mix_tracks(query: str, limit: int = 18) -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []

    target = max(6, min(30, int(limit or 18)))
    is_url = q.startswith("http://") or q.startswith("https://")
    results: List[Dict[str, Any]] = []
    seen: set[str] = set()

    def _add(item: Dict[str, Any]) -> None:
        key = _norm_dedup_key(str(item.get("artist") or ""), str(item.get("title") or ""))
        if not key or key in seen:
            return
        seen.add(key)
        results.append(item)

    if not is_url:
        alias_q = _resolve_alias_query(q)
        with ThreadPoolExecutor(max_workers=4) as pool:
            f_ru = pool.submit(_search_itunes_mix, q, "RU", 25)
            f_us = pool.submit(_search_itunes_mix, q, "US", 20)
            f_dz = pool.submit(_search_deezer_mix, q, 25)
            f_al = pool.submit(_search_deezer_mix, alias_q, 15) if alias_q and alias_q != q.lower() else None

            batches = [f_ru.result(), f_us.result(), f_dz.result()]
            if f_al is not None:
                batches.append(f_al.result())

        # Prioritize entries that have an instant playable previewUrl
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

    if is_url or len(results) < 4:
        try:
            yt_hits = yt_search_tracks(q, platform="ytmusic", limit=min(12, target))
            for item in yt_hits:
                _add(
                    {
                        "id": f"yt_{item.id}",
                        "title": item.title,
                        "artist": item.artist,
                        "coverUrl": item.thumbnail or "",
                        "previewUrl": "",
                        "sourceUrl": item.webpageUrl,
                        "durationSec": item.durationSec,
                        "source": item.platform or "ytmusic",
                    }
                )
        except Exception:
            pass

    return results[:target]


def _estimate_bpm_from_energies(energies: List[float], frame_hz: float = 40.0) -> int:
    """Fast onset-envelope autocorrelation BPM estimator (76..164 BPM)."""
    if len(energies) < int(frame_hz * 6):
        return 124
    # First-order positive difference (onset strength)
    onsets = [max(0.0, energies[i] - energies[i - 1]) for i in range(1, len(energies))]
    mean_o = sum(onsets) / max(1, len(onsets))
    norm = [x - mean_o for x in onsets]

    min_bpm, max_bpm = 76, 164
    best_bpm = 124
    best_corr = -1e9
    n = len(norm)
    # Use a sliding slice up to 22 seconds to stay < 15ms CPU time
    win_n = min(n, int(frame_hz * 22))
    seg = norm[:win_n]

    for bpm in range(min_bpm, max_bpm + 1):
        lag = int(round((60.0 / bpm) * frame_hz))
        if lag <= 2 or lag >= win_n - 4:
            continue
        corr = 0.0
        limit_k = win_n - lag
        for k in range(limit_k):
            corr += seg[k] * seg[k + lag]
        # Slight harmonic weight toward realistic pop/EDM/hip-hop range (92..142)
        if 92 <= bpm <= 142:
            corr *= 1.08
        if corr > best_corr:
            best_corr = corr
            best_bpm = bpm
    return best_bpm


def _analyze_audio_file(audio_path: Path, key_seed: str, fallback_duration: Optional[float] = None) -> Dict[str, Any]:
    """Decode audio via FFmpeg 8kHz mono PCM to compute waveform peaks, duration, and BPM."""
    cmd = [
        FFMPEG_BIN,
        "-i",
        str(audio_path),
        "-ac",
        "1",
        "-ar",
        "8000",
        "-f",
        "s16le",
        "-hide_banner",
        "-loglevel",
        "error",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    raw = proc.stdout
    if not raw or len(raw) < 1600:
        dur = float(fallback_duration or 30.0)
        return {
            "durationSec": round(dur, 1),
            "peaks": [round(0.32 + 0.45 * abs(math.sin(i * 0.42)), 3) for i in range(128)],
            "bpm": 124,
            "camelotKey": CAMELOT_KEYS[sum(ord(c) for c in key_seed) % len(CAMELOT_KEYS)],
        }

    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    sr = 8000
    dur_sec = max(1.0, len(samples) / float(sr))

    # 25ms frames (40 Hz) for onset/BPM detection
    bucket_40hz = 200
    energies: List[float] = []
    for i in range(0, len(samples), bucket_40hz):
        seg = samples[i : i + bucket_40hz]
        if not seg:
            continue
        rms = math.sqrt(sum(v * v for v in seg) / len(seg))
        energies.append(rms)

    bpm = _estimate_bpm_from_energies(energies, frame_hz=40.0)

    # 128 visual waveform bars (RMS + local peak blend for crisp Spotify-like silhouette)
    target_bars = 128
    step = max(1, len(samples) // target_bars)
    bars_raw: List[float] = []
    for b in range(target_bars):
        s = b * step
        e = min(len(samples), s + step)
        chunk = samples[s:e]
        if not chunk:
            bars_raw.append(0.15)
            continue
        # Sub-sample max + RMS for sharp rhythmic transients
        stride = max(1, len(chunk) // 40)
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
        with httpx.Client(timeout=10.0, follow_redirects=True, headers=UA_HEADERS) as client:
            resp = client.get(cover_url)
            if resp.status_code == 200 and len(resp.content) > 512:
                cover_file.write_bytes(resp.content)
                return f"/api/music-mix/file/{cover_file.name}"
    except Exception:
        pass
    return cover_url


@router.get("/search")
async def api_mix_search(q: str = Query(..., min_length=1), limit: int = 18) -> Dict[str, Any]:
    tracks = search_mix_tracks(q, limit=limit)
    return {"ok": True, "tracks": tracks}


@router.post("/prepare")
async def api_mix_prepare(req: MixPrepareRequest) -> Dict[str, Any]:
    seed = f"{'full' if req.fullMode else 'prev'}:{req.previewUrl or req.sourceUrl}:{req.artist}:{req.title}"
    cache_key = _hash_key(seed)
    meta_file = MIX_CACHE_DIR / f"meta_{cache_key}.json"
    mp3_file = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"

    if meta_file.exists() and mp3_file.exists() and mp3_file.stat().st_size > 2048:
        try:
            cached = json.loads(meta_file.read_text(encoding="utf-8"))
            return {"ok": True, "track": cached}
        except Exception:
            pass

    audio_downloaded = False
    if not req.fullMode and req.previewUrl:
        for _attempt in range(2):
            try:
                with httpx.Client(timeout=10.0, follow_redirects=True, headers=UA_HEADERS) as client:
                    resp = client.get(req.previewUrl)
                    if resp.status_code == 200 and len(resp.content) > 2048:
                        ext_guess = ".m4a" if ".m4a" in req.previewUrl.lower() else ".mp3"
                        raw_tmp = MIX_CACHE_DIR / f"raw_{cache_key}{ext_guess}"
                        raw_tmp.write_bytes(resp.content)
                        cmd = [
                            FFMPEG_BIN, "-y", "-i", str(raw_tmp),
                            "-vn", "-acodec", "libmp3lame", "-q:a", "2",
                            str(mp3_file),
                        ]
                        res = subprocess.run(cmd, capture_output=True, text=True)
                        raw_tmp.unlink(missing_ok=True)
                        if res.returncode == 0 and mp3_file.exists():
                            audio_downloaded = True
                            break
            except Exception:
                pass

    if not audio_downloaded:
        target_src = req.sourceUrl.strip() or f"ytsearch1:{req.artist} - {req.title} audio"
        try:
            dl_id, dl_meta, _ = download_track(
                target_src,
                title_override=req.title,
                artist_override=req.artist,
                thumbnail_override=req.coverUrl or None,
            )
            src_mp3 = BACKEND_DIR / "storage" / "lyric_studio" / "cache" / dl_id / "full.mp3"
            if src_mp3.exists():
                mp3_file.write_bytes(src_mp3.read_bytes())
                audio_downloaded = True
        except Exception as exc:
            # Last resort fallback to previewUrl if yt_dlp failed even under fullMode
            if req.previewUrl:
                try:
                    with httpx.Client(timeout=14.0, follow_redirects=True, headers=UA_HEADERS) as client:
                        resp = client.get(req.previewUrl)
                        if resp.status_code == 200 and len(resp.content) > 2048:
                            raw_tmp = MIX_CACHE_DIR / f"raw_{cache_key}.tmp"
                            raw_tmp.write_bytes(resp.content)
                            cmd = [
                                FFMPEG_BIN, "-y", "-i", str(raw_tmp),
                                "-vn", "-acodec", "libmp3lame", "-q:a", "2",
                                str(mp3_file),
                            ]
                            subprocess.run(cmd, capture_output=True, text=True)
                            raw_tmp.unlink(missing_ok=True)
                            if mp3_file.exists():
                                audio_downloaded = True
                except Exception:
                    pass
            if not audio_downloaded:
                raise HTTPException(status_code=502, detail=f"Не удалось загрузить аудио: {exc}")

    analysis = _analyze_audio_file(mp3_file, f"{req.artist}:{req.title}", req.durationSec)
    local_cover = _cache_cover(req.coverUrl, cache_key)
    payload = {
        "id": req.trackId or cache_key,
        "cacheKey": cache_key,
        "title": req.title,
        "artist": req.artist,
        "coverUrl": local_cover,
        "audioUrl": f"/api/music-mix/file/{mp3_file.name}",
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
    mp3_file = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"
    meta_file = MIX_CACHE_DIR / f"meta_{cache_key}.json"

    if meta_file.exists() and mp3_file.exists():
        return {"ok": True, "track": json.loads(meta_file.read_text(encoding="utf-8"))}

    ext = Path(file.filename or "track.mp3").suffix.lower() or ".mp3"
    raw_tmp = MIX_CACHE_DIR / f"upload_{cache_key}{ext}"
    raw_tmp.write_bytes(raw)
    if ext == ".mp3":
        raw_tmp.replace(mp3_file)
    else:
        res = subprocess.run(
            [FFMPEG_BIN, "-y", "-i", str(raw_tmp), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(mp3_file)],
            capture_output=True,
            text=True,
        )
        raw_tmp.unlink(missing_ok=True)
        if res.returncode != 0 or not mp3_file.exists():
            raise HTTPException(status_code=400, detail="Неподдерживаемый формат аудио")

    stem = Path(file.filename or "Uploaded Track").stem
    artist, title = ("Local Track", stem)
    if " - " in stem:
        parts = stem.split(" - ", 1)
        artist, title = parts[0].strip() or "Local Track", parts[1].strip() or stem

    analysis = _analyze_audio_file(mp3_file, f"{artist}:{title}")
    payload = {
        "id": f"upload_{cache_key}",
        "cacheKey": cache_key,
        "title": title,
        "artist": artist,
        "coverUrl": "",
        "audioUrl": f"/api/music-mix/file/{mp3_file.name}",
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
    media_type = "audio/mpeg" if safe_name.endswith(".mp3") else "image/jpeg"
    return FileResponse(str(path), media_type=media_type)
