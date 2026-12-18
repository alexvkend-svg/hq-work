from __future__ import annotations

import array
import hashlib
import json
import math
import re
import shutil
import subprocess
import tempfile
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import yt_dlp
from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from modules.lyric_studio.config import BACKEND_DIR, FFMPEG_BIN, FFMPEG_DIR
from modules.lyric_studio.services.audio_service import (
    UA_HEADERS,
    _clean_artist_title,
    _extract_direct_page_audio,
    _norm_dedup_key,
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

BROWSER_AUDIO_EXTS = {".mp3", ".m4a", ".aac", ".webm", ".opus", ".ogg", ".wav"}

NODE_BIN = shutil.which("node") or (
    r"C:\Program Files\nodejs\node.exe" if Path(r"C:\Program Files\nodejs\node.exe").exists() else ""
)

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
    fullMode: bool = True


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


def _relevance_score(query: str, item: Dict[str, Any]) -> float:
    q_low = query.lower().replace("ё", "е")
    q_tokens = [t for t in re.split(r"[^a-zа-я0-9]+", q_low) if len(t) >= 2]
    hay = f"{item.get('artist', '')} {item.get('title', '')}".lower().replace("ё", "е")
    if not q_tokens:
        return 0.0
    matched = sum(1 for tok in q_tokens if tok in hay)
    score = matched / float(len(q_tokens))
    # Bonus for direct full-track sources (SoundCloud / YouTube) and studio duration
    if item.get("source") == "soundcloud":
        score += 0.25
    elif item.get("source") == "youtube":
        score += 0.12
    dur = float(item.get("durationSec") or 0)
    if 60 <= dur <= 420:
        score += 0.08
    # Prefer original tracks over speed-up / slowed / remix edits unless explicitly requested
    for edit_tag in ("speed up", "sped up", "slowed", "reverb", "nightcore", "8d", "cover"):
        if edit_tag in hay and edit_tag not in q_low:
            score -= 0.18
    return score


def _search_itunes_mix(query: str, country: str = "RU", limit: int = 15) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = (
        f"https://itunes.apple.com/search?term={encoded}"
        f"&entity=song&country={urllib.parse.quote(country)}&limit={limit}"
    )
    out: List[Dict[str, Any]] = []
    try:
        resp = _SHARED_HTTP.get(url, timeout=2.0)
        if resp.status_code != 200:
            return out
        for item in resp.json().get("results", []):
            title = (item.get("trackName") or "").strip()
            artist = (item.get("artistName") or "").strip()
            preview = (item.get("previewUrl") or "").strip()
            if not title:
                continue
            cover = upgrade_cover_url(item.get("artworkUrl100") or item.get("artworkUrl60") or "")
            dur_ms = item.get("trackTimeMillis") or 180000
            out.append(
                {
                    "id": f"itunes_{item.get('trackId') or _hash_key(artist + title)}",
                    "title": title,
                    "artist": artist or query,
                    "coverUrl": cover,
                    "previewUrl": preview,
                    "sourceUrl": f"scsearch1:{artist} {title}",
                    "durationSec": round(max(10.0, float(dur_ms) / 1000.0), 1),
                    "source": "itunes",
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


def search_mix_tracks(query: str, platform: str = "ytmusic", limit: int = 14) -> List[Dict[str, Any]]:
    """Reuse TikTok Studio track search (audio_service.search_tracks) for accurate YouTube / SoundCloud / URL hits."""
    q = (query or "").strip()
    if not q:
        return []

    plat = platform if platform in ("ytmusic", "soundcloud", "url") else "ytmusic"
    target = max(6, min(25, int(limit or 14)))
    cache_id = f"{plat}:{q.lower()}:{target}"
    now = time.time()
    cached = _SEARCH_CACHE.get(cache_id)
    if cached and (now - cached[0]) < _SEARCH_CACHE_TTL:
        return cached[1]

    raw_items = yt_search_tracks(q, platform=plat, limit=target)
    candidates: List[Dict[str, Any]] = []
    for item in raw_items:
        candidates.append(
            {
                "id": f"{item.platform or plat}_{item.id}",
                "title": item.title,
                "artist": item.artist,
                "coverUrl": item.thumbnail or "",
                "previewUrl": "",
                "sourceUrl": item.webpageUrl,
                "durationSec": item.durationSec,
                "source": item.platform or plat,
            }
        )

    if not q.startswith(("http://", "https://")):
        candidates.sort(key=lambda it: _relevance_score(q, it), reverse=True)

    final: List[Dict[str, Any]] = []
    seen: set[str] = set()
    for it in candidates:
        key = _norm_dedup_key(str(it.get("artist") or ""), str(it.get("title") or ""))
        if key and key in seen:
            continue
        if key:
            seen.add(key)
        final.append(it)
        if len(final) >= target:
            break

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

    bucket_25hz = 80
    energies: List[float] = []
    max_bpm_samples = min(len(samples), sr * 32)
    for i in range(0, max_bpm_samples, bucket_25hz):
        seg = samples[i : i + bucket_25hz]
        if not seg:
            continue
        energies.append(math.sqrt(sum(v * v for v in seg) / len(seg)))

    bpm = _estimate_bpm_from_energies(energies, frame_hz=25.0)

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
        resp = _SHARED_HTTP.get(cover_url, timeout=6.0)
        if resp.status_code == 200 and len(resp.content) > 512:
            cover_file.write_bytes(resp.content)
            return f"/api/music-mix/file/{cover_file.name}"
    except Exception:
        pass
    return cover_url


def _run_ytdlp_audio(expr: str, cache_key: str) -> Optional[Path]:
    for p in MIX_CACHE_DIR.glob(f"dl_{cache_key}.*"):
        p.unlink(missing_ok=True)
    out_tmpl = str(MIX_CACHE_DIR / f"dl_{cache_key}.%(ext)s")
    ydl_opts: Dict[str, Any] = {
        "format": "bestaudio/best",
        "outtmpl": out_tmpl,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 8,
        "http_headers": UA_HEADERS,
    }
    if FFMPEG_DIR:
        ydl_opts["ffmpeg_location"] = FFMPEG_DIR
    if NODE_BIN:
        ydl_opts["js_runtimes"] = {"node": {"path": NODE_BIN}}
        ydl_opts["remote_components"] = ["ejs:github"]

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.extract_info(expr, download=True)

    downloaded = [p for p in MIX_CACHE_DIR.glob(f"dl_{cache_key}.*") if p.is_file() and p.stat().st_size > 2048]
    if not downloaded:
        return None

    src = downloaded[0]
    ext = src.suffix.lower()
    if ext in BROWSER_AUDIO_EXTS:
        dest = MIX_CACHE_DIR / f"audio_{cache_key}{ext}"
        src.replace(dest)
        return dest

    dest = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"
    res = subprocess.run(
        [FFMPEG_BIN, "-y", "-i", str(src), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(dest)],
        capture_output=True,
        text=True,
    )
    src.unlink(missing_ok=True)
    if res.returncode == 0 and dest.exists():
        return dest
    return None


def _fast_download_yt_audio(target_src: str, cache_key: str, title: str = "", artist: str = "") -> Path:
    """Download full-length native audio via direct link, SoundCloud, or YouTube (with cross-source fallback)."""
    for ext in (".m4a", ".mp3", ".webm", ".opus", ".ogg", ".wav"):
        cand = MIX_CACHE_DIR / f"audio_{cache_key}{ext}"
        if cand.exists() and cand.stat().st_size > 2048:
            return cand

    if "lmusic.kz" in target_src.lower() or re.search(r"\.(mp3|wav|m4a|ogg)(\?.*)?$", target_src, re.IGNORECASE):
        parsed = _extract_direct_page_audio(target_src)
        if parsed and parsed.get("audio_url"):
            resp = _SHARED_HTTP.get(parsed["audio_url"], timeout=16.0)
            resp.raise_for_status()
            dest = MIX_CACHE_DIR / f"audio_{cache_key}.mp3"
            dest.write_bytes(resp.content)
            return dest

    clean_raw = re.sub(r"[\(\[].*?[\)\]]", " ", f"{artist} {title}")
    clean_q_clean = re.sub(r"[^a-zа-яё0-9\s]+", " ", clean_raw, flags=re.IGNORECASE)
    clean_q_clean = re.sub(r"\s+", " ", clean_q_clean).strip()

    attempts: List[str] = []
    if target_src:
        attempts.append(target_src)
    if clean_q_clean and not target_src.startswith("scsearch") and "soundcloud.com" not in target_src.lower():
        attempts.append(f"scsearch1:{clean_q_clean}")
    if clean_q_clean and not target_src.startswith("ytsearch"):
        attempts.append(f"ytsearch1:{clean_q_clean} audio")

    last_err: Exception = RuntimeError("Не удалось скачать полный трек")
    for expr in attempts:
        try:
            res_path = _run_ytdlp_audio(expr, cache_key)
            if res_path is not None and res_path.exists():
                return res_path
        except Exception as exc:
            last_err = exc

    raise RuntimeError(str(last_err))


@router.get("/search")
async def api_mix_search(
    q: str = Query(..., min_length=1),
    platform: str = Query("ytmusic"),
    limit: int = 14,
) -> Dict[str, Any]:
    tracks = search_mix_tracks(q, platform=platform, limit=limit)
    return {"ok": True, "tracks": tracks}


@router.post("/prepare")
async def api_mix_prepare(req: MixPrepareRequest) -> Dict[str, Any]:
    want_full = bool(req.fullMode)
    seed = f"{'full' if want_full else 'prev'}:{req.sourceUrl or req.previewUrl}:{req.artist}:{req.title}"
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
    is_full_loaded = False

    # Always prioritize FULL track (SoundCloud direct / YT android / direct MP3)
    if want_full or not req.previewUrl:
        target_src = req.sourceUrl.strip() or f"scsearch1:{req.artist} {req.title}"
        try:
            audio_file = _fast_download_yt_audio(target_src, cache_key, title=req.title, artist=req.artist)
            is_full_loaded = True
        except Exception as exc:
            if not req.previewUrl:
                raise HTTPException(status_code=502, detail=f"Не удалось загрузить аудио: {exc}")

    # Fallback to 30s preview ONLY if explicit preview-only mode or full download unavailable
    if audio_file is None and req.previewUrl:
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

    if audio_file is None:
        raise HTTPException(status_code=502, detail="Не удалось загрузить аудиодорожку")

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
        "displayDurationSec": analysis["durationSec"] if is_full_loaded else (req.durationSec or analysis["durationSec"]),
        "bpm": analysis["bpm"],
        "camelotKey": analysis["camelotKey"],
        "peaks": analysis["peaks"],
        "isFull": is_full_loaded,
        "canLoadFull": bool(not is_full_loaded and (req.sourceUrl or req.title)),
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


@router.post("/export-tiktok")
async def api_mix_export_tiktok(
    bg_png: UploadFile = File(...),
    unplayed_png: UploadFile = File(...),
    played_png: UploadFile = File(...),
    playhead_png: UploadFile = File(...),
    audio_wav: UploadFile = File(...),
    duration: float = Form(...),
    stage_x: int = Form(48),
    stage_y: int = Form(610),
    stage_w: int = Form(984),
    stage_h: int = Form(620),
    particles_png: Optional[UploadFile] = File(None),
    prog_bg_png: Optional[UploadFile] = File(None),
    prog_fg_png: Optional[UploadFile] = File(None),
    prog_x: int = Form(48),
    prog_y: int = Form(1264),
    prog_w: int = Form(984),
    prog_h: int = Form(8),
    shimmer_png: Optional[UploadFile] = File(None),
    promo_x: int = Form(160),
    promo_y: int = Form(1322),
    promo_w: int = Form(760),
    promo_h: int = Form(104),
) -> Response:
    """Renders a 1080x1920 9:16 Liquid Glass H.264+AAC TikTok MP4 with progress bar, particles, and @obhodpay shimmer."""
    dur = max(1.0, min(90.0, float(duration)))
    sx = max(0, min(1000, int(stage_x)))
    sy = max(0, min(1800, int(stage_y)))
    sw = max(64, min(1080, int(stage_w)))
    sh = max(64, min(1920, int(stage_h)))

    bg_bytes = await bg_png.read()
    unplayed_bytes = await unplayed_png.read()
    played_bytes = await played_png.read()
    playhead_bytes = await playhead_png.read()
    audio_bytes = await audio_wav.read()

    if not unplayed_bytes or not played_bytes or not audio_bytes:
        raise HTTPException(status_code=400, detail="Отсутствуют данные дорожки или аудио для видео")

    particles_bytes = await particles_png.read() if particles_png else b""
    prog_bg_bytes = await prog_bg_png.read() if prog_bg_png else b""
    prog_fg_bytes = await prog_fg_png.read() if prog_fg_png else b""
    shimmer_bytes = await shimmer_png.read() if shimmer_png else b""

    with tempfile.TemporaryDirectory(prefix="mix_tiktok_") as tmp_dir:
        tmp = Path(tmp_dir)
        bg_path = tmp / "bg.png"
        unplayed_path = tmp / "unplayed.png"
        played_path = tmp / "played.png"
        playhead_path = tmp / "playhead.png"
        audio_path = tmp / "audio.wav"
        out_path = tmp / "tiktok_mix.mp4"

        bg_path.write_bytes(bg_bytes)
        unplayed_path.write_bytes(unplayed_bytes)
        played_path.write_bytes(played_bytes)
        playhead_path.write_bytes(playhead_bytes)
        audio_path.write_bytes(audio_bytes)

        dur_s = f"{dur:.3f}"
        inputs: List[str] = [
            "-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(bg_path),
            "-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(unplayed_path),
            "-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(played_path),
            "-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(playhead_path),
        ]
        next_idx = 4
        particles_idx: Optional[int] = None
        prog_bg_idx: Optional[int] = None
        prog_fg_idx: Optional[int] = None
        shimmer_idx: Optional[int] = None

        if particles_bytes:
            pp = tmp / "particles.png"
            pp.write_bytes(particles_bytes)
            inputs += ["-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(pp)]
            particles_idx = next_idx
            next_idx += 1

        if prog_bg_bytes and prog_fg_bytes:
            pbg = tmp / "prog_bg.png"
            pfg = tmp / "prog_fg.png"
            pbg.write_bytes(prog_bg_bytes)
            pfg.write_bytes(prog_fg_bytes)
            inputs += ["-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(pbg)]
            prog_bg_idx = next_idx
            next_idx += 1
            inputs += ["-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(pfg)]
            prog_fg_idx = next_idx
            next_idx += 1

        if shimmer_bytes:
            shp = tmp / "shimmer.png"
            shp.write_bytes(shimmer_bytes)
            inputs += ["-loop", "1", "-framerate", "30", "-t", dur_s, "-i", str(shp)]
            shimmer_idx = next_idx
            next_idx += 1

        audio_idx = next_idx
        inputs += ["-i", str(audio_path)]

        # Base composition: drifting ambient particles -> wiped waveform stage -> glowing playhead -> progress bar -> @obhodpay shimmer
        steps: List[str] = []
        cur = "0:v"

        if particles_idx is not None:
            # Seamless subtle upward float using two stacked copies wrapping mod 1920
            steps.append(f"[{particles_idx}:v]format=rgba[pt1]")
            steps.append(f"[{cur}][pt1]overlay=x=0:y=-mod(t*22\\,1920):format=auto:shortest=1[bp1]")
            steps.append(f"[{particles_idx}:v]format=rgba[pt2]")
            steps.append(f"[bp1][pt2]overlay=x=0:y=1920-mod(t*22\\,1920):format=auto:shortest=1[bp2]")
            cur = "bp2"

        steps.append(f"[1:v]format=yuv420p[u]")
        steps.append(f"[2:v]format=yuv420p[p]")
        steps.append(f"[u][p]xfade=transition=wiperight:duration={dur_s}:offset=0[st]")
        steps.append(f"[{cur}][st]overlay=x={sx}:y={sy}:shortest=1[b1]")
        steps.append(f"[b1][3:v]overlay=x={sx}+{sw}*min(1\\,t/{dur_s})-10:y={sy}:format=auto:shortest=1[b2]")
        cur = "b2"

        if prog_bg_idx is not None and prog_fg_idx is not None:
            px = max(0, min(1000, int(prog_x)))
            py = max(0, min(1900, int(prog_y)))
            steps.append(f"[{prog_bg_idx}:v]format=yuv420p[pr0]")
            steps.append(f"[{prog_fg_idx}:v]format=yuv420p[pr1]")
            steps.append(f"[pr0][pr1]xfade=transition=wiperight:duration={dur_s}:offset=0[prog]")
            steps.append(f"[{cur}][prog]overlay=x={px}:y={py}:shortest=1[b3]")
            cur = "b3"

        if shimmer_idx is not None:
            prx = max(0, min(1000, int(promo_x)))
            pry = max(0, min(1860, int(promo_y)))
            prw = max(180, min(1040, int(promo_w)))
            # Periodic liquid glass glint sweeping smoothly inside @obhodpay capsule every 4.2s
            steps.append(
                f"[{cur}][{shimmer_idx}:v]overlay=x={prx}+({prw}-160)*mod(t\\,4.2)/1.15:y={pry}"
                f":enable='lt(mod(t\\,4.2)\\,1.15)':format=auto:shortest=1[b4]"
            )
            cur = "b4"

        steps.append(f"[{cur}]format=yuv420p[v]")
        filter_complex = ";".join(steps)

        cmd = [
            FFMPEG_BIN,
            "-y",
            "-nostdin",
            "-v",
            "error",
            *inputs,
            "-filter_complex", filter_complex,
            "-map", "[v]",
            "-map", f"{audio_idx}:a",
            "-t", dur_s,
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "17",
            "-profile:v", "high",
            "-c:a", "aac",
            "-b:a", "192k",
            "-ar", "44100",
            "-movflags", "+faststart",
            str(out_path),
        ]
        proc = subprocess.run(cmd, capture_output=True, timeout=180)
        if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size < 1024:
            err = (proc.stderr or b"").decode("utf-8", errors="replace").strip()
            raise HTTPException(status_code=500, detail=f"Ошибка FFmpeg при сборке видео: {err or proc.returncode}")

        mp4_bytes = out_path.read_bytes()
        return Response(
            content=mp4_bytes,
            media_type="video/mp4",
            headers={"Content-Disposition": 'attachment; filename="obhod_mix_tiktok.mp4"'},
        )
