from __future__ import annotations

import array
import hashlib
import json
import math
import random
import re
import subprocess
import tempfile
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from modules.lyric_studio.config import BACKEND_DIR, FFMPEG_BIN, FFMPEG_DIR

QUIZ_CACHE_DIR = BACKEND_DIR / "generated_media" / "quiz_cache"
QUIZ_CACHE_DIR.mkdir(parents=True, exist_ok=True)

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/128.0.0.0 Safari/537.36"
)

ALLOWED_PROXY_SUFFIXES = (
    "mzstatic.com",
    "apple.com",
    "dzcdn.net",
    "deezer.com",
    "ytimg.com",
    "googleusercontent.com",
    "ggpht.com",
    "sndcdn.com",
)

DIFFICULTY_PROGRESSION = ["ЛЕГКО", "СРЕДНЕ", "СЛОЖНО", "СЛОЖНО", "ХАРД"]
SCENARIO_PROGRESSION = ["car", "metro", "wall", "phone", "mall"]
ACCENT_PALETTE = [
    "#EC4899",
    "#6366F1",
    "#14B8A6",
    "#3B82F6",
    "#8B5CF6",
    "#F43F5E",
    "#10B981",
    "#F59E0B",
    "#A855F7",
    "#F97316",
    "#06B6D4",
]


def _normalize_text(text: str) -> str:
    s = (text or "").lower().strip()
    # Strip parenthetical/bracketed suffixes like (feat. ...), [Official Video], etc.
    s = re.sub(r"\s*[\(\[].*?[\)\]]", "", s)
    s = re.sub(r"\b(feat\.?|ft\.?|prod\.?)\b.*$", "", s)
    s = re.sub(r"[^a-zа-яё0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _clean_display_title(raw: str, artist: str = "") -> str:
    title = (raw or "").strip()
    if artist and " - " in title:
        left, right = title.split(" - ", 1)
        if _normalize_text(artist) in _normalize_text(left) or _normalize_text(left) in _normalize_text(artist):
            title = right.strip()
    title = re.sub(
        r"\s*[\(\[](official\s*(music\s*)?(video|audio|lyric\s*video)|lyric\s*video|audio|visualizer|клип|премьера)[\)\]]",
        "",
        title,
        flags=re.IGNORECASE,
    ).strip()
    return title or (raw or "Без названия").strip()


def _upgrade_itunes_artwork(url: str) -> str:
    if not url:
        return ""
    return re.sub(r"/\d+x\d+bb\.", "/600x600bb.", url)


def _http_get_json(url: str, timeout: float = 8.0) -> Optional[Dict[str, Any]]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)
    except Exception:
        return None


def _http_get_bytes(url: str, timeout: float = 12.0, max_bytes: int = 16 * 1024 * 1024) -> Tuple[bytes, str]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ctype = resp.headers.get("Content-Type", "application/octet-stream")
        chunks: List[bytes] = []
        total = 0
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError("Remote asset exceeds maximum allowed size")
            chunks.append(chunk)
        return b"".join(chunks), ctype


def is_allowed_proxy_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        host = (parsed.hostname or "").lower().strip(".")
        if not host:
            return False
        for suffix in ALLOWED_PROXY_SUFFIXES:
            if host == suffix or host.endswith(f".{suffix}"):
                return True
        return False
    except Exception:
        return False


def proxy_remote_asset(url: str) -> Tuple[bytes, str]:
    if not is_allowed_proxy_url(url):
        raise ValueError("URL host is not in allow-list")
    return _http_get_bytes(url, timeout=14.0)


def _make_proxy_url(remote_url: str) -> str:
    if not remote_url:
        return ""
    if is_allowed_proxy_url(remote_url):
        return f"/api/music-quiz/proxy?url={urllib.parse.quote(remote_url, safe='')}"
    return remote_url


def _search_itunes(query: str, limit: int = 50) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = f"https://itunes.apple.com/search?term={encoded}&entity=song&limit={limit}"
    data = _http_get_json(url, timeout=8.0)
    if not data:
        return []
    out: List[Dict[str, Any]] = []
    for item in data.get("results", []):
        title = (item.get("trackName") or "").strip()
        artist = (item.get("artistName") or "").strip()
        preview = (item.get("previewUrl") or "").strip()
        cover = _upgrade_itunes_artwork(item.get("artworkUrl100") or item.get("artworkUrl60") or "")
        if not title:
            continue
        dur_ms = item.get("trackTimeMillis") or 30000
        out.append(
            {
                "id": f"itunes_{item.get('trackId') or hashlib.md5((artist + title).encode()).hexdigest()[:10]}",
                "title": title,
                "artist": artist or query,
                "genre": (item.get("primaryGenreName") or "").strip(),
                "coverUrl": cover,
                "previewUrl": preview,
                "webpageUrl": item.get("trackViewUrl") or "",
                "durationSec": round(max(10.0, float(dur_ms) / 1000.0), 1),
                "source": "itunes",
            }
        )
    return out


def _search_deezer(query: str, limit: int = 50) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = f"https://api.deezer.com/search?q={encoded}&limit={limit}"
    data = _http_get_json(url, timeout=8.0)
    if not data:
        return []
    out: List[Dict[str, Any]] = []
    for item in data.get("data", []):
        title = (item.get("title_short") or item.get("title") or "").strip()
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
        if not title:
            continue
        out.append(
            {
                "id": f"deezer_{item.get('id') or hashlib.md5((artist + title).encode()).hexdigest()[:10]}",
                "title": title,
                "artist": artist or query,
                "genre": "",
                "coverUrl": cover,
                "previewUrl": preview,
                "webpageUrl": item.get("link") or "",
                "durationSec": float(item.get("duration") or 30),
                "source": "deezer",
            }
        )
    return out


def _search_ytdlp(query: str, limit: int = 10) -> List[Dict[str, Any]]:
    try:
        import yt_dlp
    except Exception:
        return []

    opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "skip_download": True,
        "ignoreerrors": True,
    }
    if FFMPEG_DIR:
        opts["ffmpeg_location"] = FFMPEG_DIR

    out: List[Dict[str, Any]] = []
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(f"ytsearch{limit}:{query}", download=False)
            entries = (info or {}).get("entries") or []
            for entry in entries:
                if not entry:
                    continue
                vid = entry.get("id") or ""
                raw_title = (entry.get("title") or "").strip()
                if not vid or not raw_title:
                    continue
                duration = float(entry.get("duration") or 0)
                # Skip mixes / 1-hour compilations
                if duration > 480:
                    continue
                thumb = entry.get("thumbnail") or (
                    entry.get("thumbnails")[-1].get("url") if entry.get("thumbnails") else ""
                )
                if not thumb and vid:
                    thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                webpage = entry.get("url") or f"https://www.youtube.com/watch?v={vid}"
                if not webpage.startswith("http"):
                    webpage = f"https://www.youtube.com/watch?v={vid}"
                out.append(
                    {
                        "id": f"yt_{vid}",
                        "title": _clean_display_title(raw_title, query),
                        "artist": query,
                        "coverUrl": thumb,
                        "previewUrl": "",
                        "webpageUrl": webpage,
                        "durationSec": duration if duration > 0 else 150.0,
                        "source": "youtube",
                    }
                )
    except Exception:
        return []
    return out


def _score_track_relevance(track: Dict[str, Any], norm_query: str) -> float:
    score = 0.0
    norm_artist = _normalize_text(track.get("artist") or "")
    norm_title = _normalize_text(track.get("title") or "")

    if norm_query and norm_artist:
        if norm_artist == norm_query:
            score += 100.0
        elif norm_query in norm_artist or norm_artist in norm_query:
            score += 65.0
        else:
            q_words = set(norm_query.split())
            a_words = set(norm_artist.split())
            if q_words and q_words.intersection(a_words):
                score += 35.0
    if norm_query and norm_query in norm_title:
        score += 12.0

    if track.get("previewUrl"):
        score += 30.0
    if track.get("coverUrl"):
        score += 15.0
    if track.get("source") == "itunes":
        score += 6.0
    elif track.get("source") == "deezer":
        score += 5.0
    return score


def search_artist_tracks(query: str, limit: int = 15) -> Dict[str, Any]:
    clean_query = (query or "").strip()
    if not clean_query:
        return {"artist": "", "tracks": []}

    norm_query = _normalize_text(clean_query)

    # Query iTunes and Deezer concurrently with limit=50 for plenty of unique tracks
    itunes_res: List[Dict[str, Any]] = []
    deezer_res: List[Dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_it = pool.submit(_search_itunes, clean_query, 50)
        f_dz = pool.submit(_search_deezer, clean_query, 50)
        itunes_res = f_it.result()
        deezer_res = f_dz.result()

    combined = itunes_res + deezer_res

    # Deduplicate by normalized track title, keeping the highest-scored candidate
    dedup: Dict[str, Dict[str, Any]] = {}
    for item in combined:
        norm_title = _normalize_text(item.get("title") or "")
        if not norm_title:
            continue
        score = _score_track_relevance(item, norm_query)
        existing = dedup.get(norm_title)
        if existing is None or score > existing["_score"]:
            enriched = dict(item)
            enriched["_score"] = score
            dedup[norm_title] = enriched
        else:
            # Fill missing cover or preview from duplicate source if available
            if not existing.get("previewUrl") and item.get("previewUrl"):
                existing["previewUrl"] = item["previewUrl"]
                existing["_score"] += 25.0
            if not existing.get("coverUrl") and item.get("coverUrl"):
                existing["coverUrl"] = item["coverUrl"]

    ranked = sorted(dedup.values(), key=lambda x: x["_score"], reverse=True)

    # Filter count of playable tracks that match artist reasonably well
    playable_matching = [
        t
        for t in ranked
        if t.get("previewUrl") and t["_score"] >= 60.0
    ]
    playable_any = [t for t in ranked if t.get("previewUrl")]

    # Fallback to yt-dlp if fewer than 3 playable tracks found (e.g. underground Russian artists)
    if len(playable_matching) < 3 and len(playable_any) < 3:
        yt_items = _search_ytdlp(clean_query, limit=10)
        for item in yt_items:
            norm_title = _normalize_text(item.get("title") or "")
            if not norm_title or norm_title in dedup:
                continue
            enriched = dict(item)
            enriched["_score"] = 50.0 + (10.0 if item.get("coverUrl") else 0.0)
            dedup[norm_title] = enriched
        ranked = sorted(dedup.values(), key=lambda x: x["_score"], reverse=True)

    # Pick canonical display artist name from top matching hit if available
    canonical_artist = clean_query
    if ranked:
        top_artist = ranked[0].get("artist") or ""
        if top_artist and (_normalize_text(top_artist) == norm_query or norm_query in _normalize_text(top_artist)):
            canonical_artist = top_artist

    final_tracks: List[Dict[str, Any]] = []
    for item in ranked[: max(5, min(limit, 50))]:
        t = {k: v for k, v in item.items() if k != "_score"}
        t["proxyCoverUrl"] = _make_proxy_url(t.get("coverUrl") or "")
        t["proxyPreviewUrl"] = _make_proxy_url(t.get("previewUrl") or "")
        final_tracks.append(t)

    return {
        "artist": canonical_artist,
        "tracks": final_tracks,
    }


def compute_loudest_hook_start_sec(audio_path: Path, window_sec: float = 4.5) -> Tuple[float, float]:
    """
    Decodes audio_path to 16kHz mono s16le PCM via ffmpeg and scans sliding RMS energy windows
    to locate the loudest 4.5s chorus/hook start timestamp.
    Returns (best_start_sec, total_duration_sec).
    """
    sample_rate = 16000
    cmd = [
        FFMPEG_BIN,
        "-nostdin",
        "-v",
        "error",
        "-i",
        str(audio_path),
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "s16le",
        "pipe:1",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=20)
        if proc.returncode != 0 or not proc.stdout:
            return 5.0, 30.0

        pcm = array.array("h")
        pcm.frombytes(proc.stdout[: len(proc.stdout) - (len(proc.stdout) % 2)])
        total_samples = len(pcm)
        if total_samples < sample_rate:
            return 0.0, max(1.0, total_samples / sample_rate)

        total_dur = total_samples / float(sample_rate)
        # Keep room for the full 5.0s quiz round
        clip_len = max(window_sec, 5.0)
        max_start = max(0.0, total_dur - clip_len - 0.15)
        if max_start <= 0.5:
            return 0.0, round(total_dur, 2)

        frame_sec = 0.25
        frame_samples = int(sample_rate * frame_sec)
        n_frames = total_samples // frame_samples
        if n_frames < 6:
            return 0.0, round(total_dur, 2)

        # Compute RMS energy per 0.25s frame
        frame_rms: List[float] = []
        for idx in range(n_frames):
            start_i = idx * frame_samples
            end_i = start_i + frame_samples
            chunk = pcm[start_i:end_i]
            sq_sum = 0.0
            for s in chunk:
                sq_sum += float(s) * float(s)
            frame_rms.append(math.sqrt(sq_sum / max(1, len(chunk))) / 32768.0)

        win_frames = max(1, int(round(window_sec / frame_sec)))
        max_frame_start = min(n_frames - win_frames, int(math.floor(max_start / frame_sec)))
        min_frame_start = 4 if total_dur > 14.0 and max_frame_start > 6 else 0

        if max_frame_start <= min_frame_start:
            return round(min_frame_start * frame_sec, 2), round(total_dur, 2)

        # Prefix sum for O(N) sliding window
        prefix = [0.0] * (n_frames + 1)
        for i, val in enumerate(frame_rms):
            prefix[i + 1] = prefix[i] + val

        best_idx = min_frame_start
        best_score = -1.0
        for i in range(min_frame_start, max_frame_start + 1):
            mean_rms = (prefix[i + win_frames] - prefix[i]) / float(win_frames)
            pos_ratio = (i * frame_sec) / max(1.0, total_dur)
            # Subtle chorus preference in the middle 20%..75% of the track
            chorus_weight = 1.08 if 0.20 <= pos_ratio <= 0.75 else 1.0
            score = mean_rms * chorus_weight
            if score > best_score:
                best_score = score
                best_idx = i

        return round(best_idx * frame_sec, 2), round(total_dur, 2)
    except Exception:
        return 5.0, 30.0


def _cache_cover_image(cover_url: str) -> Optional[str]:
    if not cover_url:
        return None
    digest = hashlib.sha1(cover_url.encode("utf-8")).hexdigest()[:16]
    # Check existing cached cover
    for ext in ("jpg", "png", "webp"):
        existing = QUIZ_CACHE_DIR / f"cover_{digest}.{ext}"
        if existing.exists() and existing.stat().st_size > 256:
            return f"/api/music-quiz/cache/{existing.name}"

    try:
        data, ctype = _http_get_bytes(cover_url, timeout=10.0, max_bytes=8 * 1024 * 1024)
        if len(data) < 256:
            return None
        ext = "jpg"
        if "png" in ctype.lower():
            ext = "png"
        elif "webp" in ctype.lower():
            ext = "webp"
        out_path = QUIZ_CACHE_DIR / f"cover_{digest}.{ext}"
        out_path.write_bytes(data)
        return f"/api/music-quiz/cache/{out_path.name}"
    except Exception:
        return None


def _cache_track_audio(track: Dict[str, Any]) -> Tuple[Optional[Path], Optional[str]]:
    preview_url = (track.get("previewUrl") or "").strip()
    webpage_url = (track.get("webpageUrl") or "").strip()
    key_src = preview_url or webpage_url or str(track.get("id") or "")
    if not key_src:
        return None, None

    digest = hashlib.sha1(key_src.encode("utf-8")).hexdigest()[:16]
    for ext in ("m4a", "mp3", "ogg"):
        existing = QUIZ_CACHE_DIR / f"audio_{digest}.{ext}"
        if existing.exists() and existing.stat().st_size > 2048:
            return existing, f"/api/music-quiz/cache/{existing.name}"

    # Path 1: Direct fast preview download (iTunes m4a / Deezer mp3)
    if preview_url:
        try:
            data, ctype = _http_get_bytes(preview_url, timeout=14.0, max_bytes=12 * 1024 * 1024)
            if len(data) > 2048:
                ext = "mp3"
                if "mp4" in ctype.lower() or "m4a" in preview_url.lower() or "aac" in ctype.lower():
                    ext = "m4a"
                elif "ogg" in ctype.lower():
                    ext = "ogg"
                out_path = QUIZ_CACHE_DIR / f"audio_{digest}.{ext}"
                out_path.write_bytes(data)
                return out_path, f"/api/music-quiz/cache/{out_path.name}"
        except Exception:
            pass

    # Path 2: yt-dlp audio snippet download for YouTube / underground tracks
    if webpage_url and ("youtube.com" in webpage_url or "youtu.be" in webpage_url):
        try:
            import yt_dlp

            raw_template = str(QUIZ_CACHE_DIR / f"yt_raw_{digest}.%(ext)s")
            final_mp3 = QUIZ_CACHE_DIR / f"audio_{digest}.mp3"

            opts: Dict[str, Any] = {
                "quiet": True,
                "no_warnings": True,
                "format": "bestaudio[ext=m4a]/bestaudio/best",
                "outtmpl": raw_template,
                "noplaylist": True,
                "max_filesize": 20 * 1024 * 1024,
            }
            if FFMPEG_DIR:
                opts["ffmpeg_location"] = FFMPEG_DIR

            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(webpage_url, download=True)
                downloaded = Path(ydl.prepare_filename(info))

            if downloaded.exists() and downloaded.stat().st_size > 2048:
                # Trim/transcode a clean 45s snippet (starting at 15s if long) into compact mp3
                dur = float((info or {}).get("duration") or 0)
                seek_sec = 20 if dur > 75 else 0
                cmd = [
                    FFMPEG_BIN,
                    "-y",
                    "-nostdin",
                    "-v",
                    "error",
                    "-ss",
                    str(seek_sec),
                    "-i",
                    str(downloaded),
                    "-t",
                    "45",
                    "-vn",
                    "-acodec",
                    "libmp3lame",
                    "-b:a",
                    "160k",
                    str(final_mp3),
                ]
                proc = subprocess.run(cmd, capture_output=True, timeout=30)
                try:
                    downloaded.unlink(missing_ok=True)
                except Exception:
                    pass
                if proc.returncode == 0 and final_mp3.exists() and final_mp3.stat().st_size > 2048:
                    return final_mp3, f"/api/music-quiz/cache/{final_mp3.name}"
        except Exception:
            pass

    return None, None


def _fetch_related_genre_tracks(genre: str, exclude_titles: set[str], needed: int) -> List[Dict[str, Any]]:
    """
    Fetches additional unique distractors from a similar genre when an artist's own discography
    has fewer than roundCount * 3 distinct tracks.
    """
    queries: List[str] = []
    clean_genre = (genre or "").strip()
    if clean_genre:
        queries.append(clean_genre)
    queries.extend(["russian pop", "russian rap", "indie rock", "hip-hop"])

    extras: List[Dict[str, Any]] = []
    seen = set(exclude_titles)
    for q in queries:
        if len(extras) >= needed:
            break
        hits = _search_itunes(q, limit=40)
        if not hits:
            hits = _search_deezer(q, limit=40)
        for t in hits:
            nt = _normalize_text(t.get("title") or "")
            if not nt or nt in seen:
                continue
            seen.add(nt)
            extras.append(t)
            if len(extras) >= needed:
                break
    return extras


def prepare_quiz_rounds(
    artist: str,
    round_count: int = 3,
    selected_tracks: Optional[List[Dict[str, Any]]] = None,
    tracks: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    count = max(3, min(5, int(round_count or 3)))
    required_total = count * 3
    clean_artist = (artist or "").strip()

    pool_tracks: List[Dict[str, Any]] = []
    seen_pool_norms: set[str] = set()
    for t in list(tracks or []):
        nt = _normalize_text(t.get("title") or "")
        if nt and nt not in seen_pool_norms:
            seen_pool_norms.add(nt)
            pool_tracks.append(t)

    canonical_artist = clean_artist
    # Always ensure we have at least roundCount * 3 unique tracks in the pool
    if len(pool_tracks) < required_total:
        search_res = search_artist_tracks(clean_artist, limit=50)
        canonical_artist = search_res.get("artist") or clean_artist
        for t in search_res.get("tracks", []):
            nt = _normalize_text(t.get("title") or "")
            if nt and nt not in seen_pool_norms:
                seen_pool_norms.add(nt)
                pool_tracks.append(t)

    if not pool_tracks:
        raise ValueError(f"Не удалось найти треки для артиста «{clean_artist}»")

    # Strict cross-round uniqueness registry (normalized titles AND track IDs)
    used_track_keys: set[str] = set()
    used_track_ids: set[str] = set()

    def _is_used(t: Dict[str, Any]) -> bool:
        nt = _normalize_text(t.get("title") or "")
        tid = str(t.get("id") or "").strip()
        if not nt or nt in used_track_keys:
            return True
        if tid and tid in used_track_ids:
            return True
        return False

    def _mark_used(t: Dict[str, Any]) -> None:
        nt = _normalize_text(t.get("title") or "")
        tid = str(t.get("id") or "").strip()
        if nt:
            used_track_keys.add(nt)
        if tid:
            used_track_ids.add(tid)

    # 1. Reserve `count` unique winning tracks first so NO winner can appear as a distractor
    winners: List[Dict[str, Any]] = []

    for t in list(selected_tracks or []):
        if not _is_used(t):
            _mark_used(t)
            winners.append(t)
        if len(winners) >= count:
            break

    if len(winners) < count:
        for t in pool_tracks:
            if not t.get("previewUrl") and t.get("source") != "youtube":
                continue
            if not _is_used(t):
                _mark_used(t)
                winners.append(t)
            if len(winners) >= count:
                break

    if len(winners) < count:
        for t in pool_tracks:
            if not _is_used(t):
                _mark_used(t)
                winners.append(t)
            if len(winners) >= count:
                break

    # 2. Gather strictly unique distractor pool (count * 2 distractors needed)
    distractor_pool: List[Dict[str, Any]] = [t for t in pool_tracks if not _is_used(t)]
    needed_distractors = count * 2

    if len(distractor_pool) < needed_distractors:
        detected_genre = next((t.get("genre") for t in winners if t.get("genre")), "") or next(
            (t.get("genre") for t in pool_tracks if t.get("genre")), ""
        )
        exclude_set = set(used_track_keys) | {_normalize_text(t.get("title") or "") for t in distractor_pool}
        related = _fetch_related_genre_tracks(
            detected_genre,
            exclude_set,
            needed_distractors - len(distractor_pool) + 4,
        )
        for rt in related:
            if not _is_used(rt):
                distractor_pool.append(rt)

    # Shuffle distractor pool deterministically and allocate 2 unique distractors per round
    rng = random.Random(f"{canonical_artist}:{len(winners)}:{winners[0].get('title', '')}")
    rng.shuffle(distractor_pool)

    fallback_titles = [
        "Ночной рейс",
        "Тёмный свет",
        "Последний кадр",
        "Без тебя",
        "Эхо улиц",
        "Не звони",
        "Холодный ветер",
        "Огни квартала",
        "Пустой вокзал",
        "Северный мост",
        "Белый шум",
        "До рассвета",
        "Тишина в зале",
        "Линия горизонта",
        "Зеркала",
    ]
    fb_cursor = 0

    round_distractors: List[List[Dict[str, Any]]] = []
    d_idx = 0
    for idx, win in enumerate(winners):
        pair: List[Dict[str, Any]] = []
        while d_idx < len(distractor_pool) and len(pair) < 2:
            cand = distractor_pool[d_idx]
            d_idx += 1
            if not _is_used(cand):
                _mark_used(cand)
                pair.append(cand)
        while len(pair) < 2:
            fb_title = fallback_titles[fb_cursor % len(fallback_titles)]
            fb_cursor += 1
            if _normalize_text(fb_title) in used_track_keys:
                fb_title = f"{fb_title} #{fb_cursor}"
            fb_obj = {
                "id": f"fb_d_{idx}_{len(pair)}_{fb_cursor}",
                "title": fb_title,
                "coverUrl": "",
            }
            _mark_used(fb_obj)
            pair.append(fb_obj)
        round_distractors.append(pair)

    # 3. Concurrently cache winner audio + cover art and chosen distractor cover art
    all_cover_urls: set[str] = set()
    for t in winners:
        if t.get("coverUrl"):
            all_cover_urls.add(t["coverUrl"])
    for pair in round_distractors:
        for d in pair:
            if d.get("coverUrl"):
                all_cover_urls.add(d["coverUrl"])

    cached_covers: Dict[str, str] = {}
    cached_audio_results: Dict[int, Tuple[Optional[str], float, float]] = {}

    def _process_winner(idx: int, track: Dict[str, Any]) -> Tuple[int, Optional[str], float, float]:
        audio_path, audio_url = _cache_track_audio(track)
        if audio_path and audio_url:
            best_start, dur = compute_loudest_hook_start_sec(audio_path, window_sec=4.5)
            return idx, audio_url, best_start, dur
        fallback_url = _make_proxy_url(track.get("previewUrl") or "") if track.get("previewUrl") else None
        return idx, fallback_url, 6.0, float(track.get("durationSec") or 30.0)

    with ThreadPoolExecutor(max_workers=6) as pool:
        cover_futures = {pool.submit(_cache_cover_image, u): u for u in all_cover_urls}
        audio_futures = [pool.submit(_process_winner, idx, w) for idx, w in enumerate(winners)]

        for fut in as_completed(cover_futures):
            orig_url = cover_futures[fut]
            try:
                local_url = fut.result()
                if local_url:
                    cached_covers[orig_url] = local_url
            except Exception:
                pass

        for fut in as_completed(audio_futures):
            try:
                idx, a_url, best_start, dur = fut.result()
                cached_audio_results[idx] = (a_url, best_start, dur)
            except Exception:
                pass

    def _resolve_cover(track: Dict[str, Any]) -> Optional[str]:
        raw = (track.get("coverUrl") or "").strip()
        if not raw:
            return None
        return cached_covers.get(raw) or _make_proxy_url(raw)

    rounds_out: List[Dict[str, Any]] = []
    for idx, win in enumerate(winners):
        distractors = round_distractors[idx]

        # Deterministic varied slot placement so correct answer isn't always option 0
        correct_slot = (idx * 2 + 1) % 3
        raw_options: List[Optional[Dict[str, Any]]] = [None, None, None]
        raw_options[correct_slot] = win
        d_iter = iter(distractors)
        for slot in range(3):
            if raw_options[slot] is None:
                raw_options[slot] = next(d_iter)

        audio_url, best_start, audio_dur = cached_audio_results.get(idx, (None, 6.0, 30.0))
        uid = f"auto_r{idx + 1}_{hashlib.md5((win.get('title', '') + str(idx)).encode()).hexdigest()[:6]}"

        options_payload = []
        for o_idx, opt in enumerate(raw_options):
            assert opt is not None
            options_payload.append(
                {
                    "id": f"{uid}_o{o_idx}",
                    "title": (opt.get("title") or f"Трек {o_idx + 1}").strip(),
                    "coverUrl": _resolve_cover(opt),
                    "accentHex": ACCENT_PALETTE[(idx * 3 + o_idx) % len(ACCENT_PALETTE)],
                }
            )

        rounds_out.append(
            {
                "id": uid,
                "difficulty": DIFFICULTY_PROGRESSION[idx % len(DIFFICULTY_PROGRESSION)],
                "scenarioId": SCENARIO_PROGRESSION[idx % len(SCENARIO_PROGRESSION)],
                "audioUrl": audio_url,
                "audioFileName": f"{win.get('title', 'track')} ({win.get('source', 'api')})",
                "audioDurationSec": round(audio_dur, 2),
                "startSec": round(best_start, 2),
                "bestStartSec": round(best_start, 2),
                "roundCoverUrl": _resolve_cover(win),
                "correctIndex": correct_slot,
                "options": options_payload,
            }
        )

    return {
        "artist": canonical_artist,
        "rounds": rounds_out,
        "tracksCount": len(pool_tracks),
    }


def transcode_blob_to_mp4(raw_bytes: bytes, input_ext: str = "webm") -> bytes:
    """
    Transcodes a recorded MediaRecorder video blob (WebM/MP4) into a 100% genuine,
    Windows Media Player / QuickTime / Telegram / TikTok compatible H.264 + AAC MP4
    with faststart moov atom.
    """
    if not raw_bytes or len(raw_bytes) < 128:
        raise ValueError("Uploaded video payload is empty or too small")

    safe_ext = re.sub(r"[^a-z0-9]", "", (input_ext or "webm").lower()) or "webm"
    with tempfile.TemporaryDirectory(prefix="obhod_quiz_mp4_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        in_file = tmp_path / f"input.{safe_ext}"
        out_file = tmp_path / "output.mp4"
        in_file.write_bytes(raw_bytes)

        cmd = [
            FFMPEG_BIN,
            "-y",
            "-nostdin",
            "-v",
            "error",
            "-i",
            str(in_file),
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-profile:v",
            "high",
            "-preset",
            "fast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-movflags",
            "+faststart",
            str(out_file),
        ]
        proc = subprocess.run(cmd, capture_output=True, timeout=180)
        if proc.returncode != 0 or not out_file.exists() or out_file.stat().st_size < 256:
            stderr_msg = (proc.stderr or b"").decode("utf-8", errors="replace").strip()
            raise RuntimeError(f"ffmpeg MP4 transcode failed: {stderr_msg or proc.returncode}")

        mp4_bytes = out_file.read_bytes()
        if b"ftyp" not in mp4_bytes[:32]:
            raise RuntimeError("Transcoded output does not contain valid MP4 ftyp header")
        return mp4_bytes


def resolve_cached_file(filename: str) -> Optional[Path]:
    # Strict basename sanitization to prevent path traversal
    safe_name = Path(filename).name
    if not safe_name or safe_name != filename or ".." in safe_name:
        return None
    target = (QUIZ_CACHE_DIR / safe_name).resolve()
    if target.parent != QUIZ_CACHE_DIR.resolve():
        return None
    if not target.exists() or not target.is_file():
        return None
    return target
