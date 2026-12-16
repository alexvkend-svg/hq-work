from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import yt_dlp
from bs4 import BeautifulSoup

from modules.lyric_studio.config import CACHE_DIR, FFMPEG_BIN, FFMPEG_DIR, UPLOADS_DIR
from modules.lyric_studio.schemas import SearchTrackItem

UA_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
}


def _hash_str(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def _hash_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def get_track_dir(track_id: str) -> Path:
    d = CACHE_DIR / track_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_track_meta(track_id: str) -> Dict[str, Any]:
    meta_path = get_track_dir(track_id) / "meta.json"
    if not meta_path.exists():
        raise FileNotFoundError(f"Track {track_id} not found in cache")
    return json.loads(meta_path.read_text(encoding="utf-8"))


def save_track_meta(track_id: str, meta: Dict[str, Any]) -> None:
    meta_path = get_track_dir(track_id) / "meta.json"
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def _clean_artist_title(raw_title: str, uploader: str = "") -> Tuple[str, str]:
    title = (raw_title or "Untitled").strip()
    artist = (uploader or "Unknown Artist").strip()
    artist = re.sub(r"\s*-\s*Topic$", "", artist, flags=re.IGNORECASE).strip()

    cleaned = re.sub(
        r"\s*[\(\[](?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video)|lyrics?|audio|hd|4k|visualizer)[\)\]]",
        "",
        title,
        flags=re.IGNORECASE,
    ).strip()

    if " - " in cleaned:
        parts = cleaned.split(" - ", 1)
        if len(parts[0].strip()) >= 2 and len(parts[1].strip()) >= 1:
            return parts[0].strip(), parts[1].strip()
    return artist, cleaned


def _extract_direct_page_audio(url: str) -> Optional[Dict[str, str]]:
    """Parse direct .mp3 URLs or music pages like lmusic.kz (<audio>, data-url, .mp3 links)."""
    if re.search(r"\.(mp3|wav|m4a|ogg)(\?.*)?$", url, re.IGNORECASE):
        name = urllib.parse.unquote(Path(urllib.parse.urlparse(url).path).stem) or "Direct Audio"
        artist, title = _clean_artist_title(name, "Direct URL")
        return {"audio_url": url, "title": title, "artist": artist, "thumbnail": ""}

    try:
        with httpx.Client(timeout=12.0, follow_redirects=True, headers=UA_HEADERS) as client:
            r = client.get(url)
            r.raise_for_status()
            ctype = (r.headers.get("content-type") or "").lower()
            if "audio/" in ctype:
                return {"audio_url": str(r.url), "title": "Direct Track", "artist": "Web Audio", "thumbnail": ""}

            soup = BeautifulSoup(r.text, "html.parser")
            audio_url = ""
            # 1) <audio src> or <source src>
            el = soup.select_one("audio[src], audio source[src]")
            if el and el.get("src"):
                audio_url = str(el.get("src"))
            # 2) data-url / download link pointing to .mp3 or /download/ (lmusic.kz pattern)
            if not audio_url:
                for a in soup.select("a[href], [data-url], [data-src], [data-mp3]"):
                    cand = a.get("data-mp3") or a.get("data-url") or a.get("data-src") or a.get("href") or ""
                    if ".mp3" in str(cand).lower() or "/api/download/" in str(cand).lower():
                        audio_url = str(cand)
                        break
            # 3) Regex fallback in page scripts
            if not audio_url:
                m = re.search(r"https?://[^\s'\"<>]+\.mp3(?:\?[^\s'\"<>]*)?", r.text, re.IGNORECASE)
                if m:
                    audio_url = m.group(0)

            if not audio_url:
                return None

            audio_url = urllib.parse.urljoin(str(r.url), audio_url)
            og_title = soup.select_one("meta[property='og:title']")
            raw_title = (
                (og_title.get("content") if og_title else "")
                or (soup.title.string if soup.title and soup.title.string else "")
                or "Web Track"
            )
            raw_title = re.sub(r"\s*[-|]\s*(?:lmusic\.kz|скачать.*|слушать.*)$", "", str(raw_title), flags=re.IGNORECASE).strip()
            artist, title = _clean_artist_title(raw_title, "Web Track")
            og_img = soup.select_one("meta[property='og:image']")
            thumb = urllib.parse.urljoin(str(r.url), str(og_img.get("content"))) if (og_img and og_img.get("content")) else ""
            return {"audio_url": audio_url, "title": title, "artist": artist, "thumbnail": thumb}
    except Exception:
        return None


def upgrade_cover_url(url: str) -> str:
    if not url:
        return ""
    u = url.strip()
    if "mzstatic.com" in u.lower() or re.search(r"/\d+x\d+bb", u, re.I):
        u = re.sub(r"/\d+x\d+bb([^/]*)\.", r"/1000x1000bb\1.", u, flags=re.I)
    if "sndcdn.com" in u.lower():
        u = re.sub(r"-(?:large|t200x200|t300x300)\.(jpg|jpeg|png|webp)", r"-t500x500.\1", u, flags=re.I)
    return u


def _norm_dedup_key(artist: str, title: str) -> str:
    s = f"{artist} {title}".lower().replace("ё", "е")
    s = re.sub(r"[\(\[][^\)\]]*[\)\]]", " ", s)
    s = re.sub(r"\b(?:official|audio|video|lyrics?|hd|4k|prod\.?.*|feat\.?.*|ft\.?.*)\b", " ", s)
    s = re.sub(r"[^a-zа-я0-9]+", " ", s).strip()
    return re.sub(r"\s+", " ", s)


def _fetch_catalog_tracks(query: str, limit: int = 50) -> List[SearchTrackItem]:
    """Fast parallel-style catalog lookup from iTunes + Deezer (up to 50 tracks with HD covers)."""
    out: List[SearchTrackItem] = []
    seen: set[str] = set()
    q_enc = urllib.parse.quote(query)

    def _add(artist: str, title: str, dur: Optional[float], thumb: str, key_prefix: str) -> None:
        if not title or len(title.strip()) < 1:
            return
        k = _norm_dedup_key(artist, title)
        if not k or k in seen:
            return
        seen.add(k)
        # Use ytsearch1: so yt_dlp downloads full HD audio when selected!
        search_url = f"ytsearch1:{artist} - {title} audio"
        out.append(
            SearchTrackItem(
                id=_hash_str(f"{key_prefix}:{k}"),
                title=title.strip(),
                artist=artist.strip() or query,
                durationSec=dur,
                thumbnail=thumb,
                webpageUrl=search_url,
                platform="ytmusic",
            )
        )

    try:
        with httpx.Client(timeout=2.2, follow_redirects=True, headers=UA_HEADERS) as client:
            # 1) iTunes Search API (RU + US storefronts, limit=50)
            for country in ("RU", "US"):
                if len(out) >= limit:
                    break
                try:
                    r = client.get(
                        f"https://itunes.apple.com/search?term={q_enc}&entity=song&limit=50&country={country}"
                    )
                    if r.status_code == 200:
                        for item in r.json().get("results", []):
                            t_name = str(item.get("trackName") or "").strip()
                            a_name = str(item.get("artistName") or "").strip()
                            art = upgrade_cover_url(str(item.get("artworkUrl100") or ""))
                            dur_ms = item.get("trackTimeMillis")
                            dur = round(float(dur_ms) / 1000.0, 1) if dur_ms else None
                            _add(a_name, t_name, dur, art, "itunes")
                except Exception:
                    pass

            # 2) Deezer Public Search API (limit=50)
            if len(out) < limit:
                try:
                    r = client.get(f"https://api.deezer.com/search?q={q_enc}&limit=50")
                    if r.status_code == 200:
                        for item in r.json().get("data", []):
                            t_name = str(item.get("title_short") or item.get("title") or "").strip()
                            a_name = str((item.get("artist") or {}).get("name") or "").strip()
                            alb = item.get("album") or {}
                            art = str(alb.get("cover_xl") or alb.get("cover_big") or alb.get("cover_medium") or "")
                            dur = float(item["duration"]) if item.get("duration") else None
                            _add(a_name, t_name, dur, art, "deezer")
                except Exception:
                    pass
    except Exception:
        pass
    return out[:limit]


def search_tracks(query: str, platform: str = "ytmusic", limit: int = 45) -> List[SearchTrackItem]:
    q = query.strip()
    if not q:
        return []

    target_limit = max(10, min(50, int(limit or 45)))
    is_url = q.startswith("http://") or q.startswith("https://")
    if is_url:
        # Check direct .mp3 / lmusic.kz first
        if "lmusic.kz" in q.lower() or re.search(r"\.(mp3|wav|m4a|ogg)(\?.*)?$", q, re.IGNORECASE):
            parsed = _extract_direct_page_audio(q)
            if parsed:
                return [
                    SearchTrackItem(
                        id=_hash_str(q),
                        title=parsed["title"],
                        artist=parsed["artist"],
                        durationSec=None,
                        thumbnail=parsed["thumbnail"],
                        webpageUrl=q,
                        platform="url",
                    )
                ]
        search_expr = q
    elif platform == "soundcloud":
        search_expr = f"scsearch{target_limit}:{q}"
    else:
        search_expr = f"ytsearch{min(35, target_limit)}:{q}"

    ydl_opts: Dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "noplaylist": True,
        "http_headers": UA_HEADERS,
    }

    results: List[SearchTrackItem] = []
    seen_keys: set[str] = set()

    def _append_unique(item: SearchTrackItem) -> None:
        key = _norm_dedup_key(item.artist, item.title)
        if key and key in seen_keys:
            return
        if key:
            seen_keys.add(key)
        results.append(item)

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(search_expr, download=False)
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
                thumbs = entry.get("thumbnails") or []
                thumb = upgrade_cover_url(entry.get("thumbnail") or (thumbs[-1].get("url") if thumbs else ""))
                _append_unique(
                    SearchTrackItem(
                        id=str(entry.get("id") or _hash_str(webpage_url or raw_title)),
                        title=title,
                        artist=artist,
                        durationSec=entry.get("duration"),
                        thumbnail=thumb or "",
                        webpageUrl=webpage_url or q,
                        platform=platform if not is_url else "url",
                    )
                )
    except Exception:
        if is_url:
            parsed = _extract_direct_page_audio(q)
            if parsed:
                _append_unique(
                    SearchTrackItem(
                        id=_hash_str(q),
                        title=parsed["title"],
                        artist=parsed["artist"],
                        durationSec=None,
                        thumbnail=parsed["thumbnail"],
                        webpageUrl=q,
                        platform="url",
                    )
                )

    # Supplement with iTunes + Deezer catalog up to 45–50 unique tracks (full artist discography + HD covers!)
    if not is_url and len(results) < target_limit:
        catalog_items = _fetch_catalog_tracks(q, limit=target_limit)
        for ci in catalog_items:
            if len(results) >= target_limit:
                break
            _append_unique(ci)

    return results[:target_limit]


def _download_cover(url: str, dest: Path) -> bool:
    if not url:
        return False
    try:
        with httpx.Client(timeout=15.0, follow_redirects=True, headers=UA_HEADERS) as client:
            resp = client.get(url)
            if resp.status_code == 200 and resp.content:
                dest.write_bytes(resp.content)
                return True
    except Exception:
        pass
    return False


def download_track(
    url: str,
    title_override: Optional[str] = None,
    artist_override: Optional[str] = None,
    thumbnail_override: Optional[str] = None,
) -> Tuple[str, Dict[str, Any], bool]:
    track_id = _hash_str(url.strip())
    track_dir = get_track_dir(track_id)
    audio_path = track_dir / "full.mp3"
    meta_path = track_dir / "meta.json"

    if audio_path.exists() and meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        # Automatically upgrade cached low-res covers when a higher-res thumbnail URL is provided
        cover_path = track_dir / "cover.jpg"
        if thumbnail_override and (not cover_path.exists() or cover_path.stat().st_size < 25000):
            hd_thumb = upgrade_cover_url(thumbnail_override)
            if _download_cover(hd_thumb, cover_path):
                meta["coverUrl"] = f"/media/cache/{track_id}/cover.jpg"
                save_track_meta(track_id, meta)
        return track_id, meta, True

    info: Dict[str, Any] = {}
    downloaded_direct = False

    # Direct MP3 / lmusic.kz page extractor
    if "lmusic.kz" in url.lower() or re.search(r"\.(mp3|wav|m4a|ogg)(\?.*)?$", url, re.IGNORECASE):
        parsed = _extract_direct_page_audio(url)
        if parsed and parsed.get("audio_url"):
            with httpx.Client(timeout=30.0, follow_redirects=True, headers=UA_HEADERS) as client:
                resp = client.get(parsed["audio_url"])
                resp.raise_for_status()
                raw_file = track_dir / "direct_raw.mp3"
                raw_file.write_bytes(resp.content)
                _run_ffmpeg(["-y", "-i", str(raw_file), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(audio_path)])
                raw_file.unlink(missing_ok=True)
                info = {"title": parsed["title"], "artist": parsed["artist"], "thumbnail": parsed["thumbnail"]}
                downloaded_direct = True

    if not downloaded_direct:
        out_tmpl = str(track_dir / "raw.%(ext)s")
        ydl_opts: Dict[str, Any] = {
            "format": "bestaudio/best",
            "outtmpl": out_tmpl,
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "http_headers": UA_HEADERS,
            "postprocessors": [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": "192",
                }
            ],
        }
        if FFMPEG_DIR:
            ydl_opts["ffmpeg_location"] = FFMPEG_DIR
        node_bin = shutil.which("node") or (
            r"C:\Program Files\nodejs\node.exe" if Path(r"C:\Program Files\nodejs\node.exe").exists() else ""
        )
        if node_bin:
            ydl_opts["js_runtimes"] = {"node": {"path": node_bin}}
            ydl_opts["remote_components"] = ["ejs:github"]

        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True) or {}

        raw_mp3 = track_dir / "raw.mp3"
        if raw_mp3.exists():
            raw_mp3.replace(audio_path)
        else:
            candidates = [p for p in track_dir.glob("raw.*") if p.is_file()]
            if not candidates:
                raise RuntimeError("Не удалось скачать аудио по этой ссылке")
            src = candidates[0]
            _run_ffmpeg(["-y", "-i", str(src), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(audio_path)])
            src.unlink(missing_ok=True)

    raw_title = info.get("title") or "Untitled"
    uploader = info.get("artist") or info.get("uploader") or info.get("channel") or ""
    parsed_artist, parsed_title = _clean_artist_title(raw_title, uploader)

    title = (title_override or parsed_title).strip()
    artist = (artist_override or parsed_artist).strip()
    thumb_url = upgrade_cover_url(thumbnail_override or info.get("thumbnail") or "")
    cover_path = track_dir / "cover.jpg"
    has_cover = _download_cover(thumb_url, cover_path)

    meta = {
        "trackId": track_id,
        "title": title,
        "artist": artist,
        "coverUrl": f"/media/cache/{track_id}/cover.jpg" if has_cover else thumb_url,
        "fullAudioUrl": f"/media/cache/{track_id}/full.mp3",
        "source": url,
    }
    save_track_meta(track_id, meta)
    return track_id, meta, False


def save_uploaded_audio(
    filename: str,
    content: bytes,
    title: Optional[str] = None,
    artist: Optional[str] = None,
) -> Tuple[str, Dict[str, Any], bool]:
    track_id = _hash_bytes(content)
    track_dir = get_track_dir(track_id)
    audio_path = track_dir / "full.mp3"
    meta_path = track_dir / "meta.json"

    if audio_path.exists() and meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        # Automatically upgrade cached low-res covers when a higher-res thumbnail URL is provided
        cover_path = track_dir / "cover.jpg"
        if thumbnail_override and (not cover_path.exists() or cover_path.stat().st_size < 25000):
            hd_thumb = upgrade_cover_url(thumbnail_override)
            if _download_cover(hd_thumb, cover_path):
                meta["coverUrl"] = f"/media/cache/{track_id}/cover.jpg"
                save_track_meta(track_id, meta)
        return track_id, meta, True

    ext = Path(filename or "audio.mp3").suffix.lower() or ".mp3"
    raw_path = track_dir / f"upload{ext}"
    raw_path.write_bytes(content)

    if ext == ".mp3":
        raw_path.replace(audio_path)
    else:
        _run_ffmpeg(["-y", "-i", str(raw_path), "-vn", "-acodec", "libmp3lame", "-q:a", "2", str(audio_path)])
        raw_path.unlink(missing_ok=True)

    stem = Path(filename or "Uploaded Track").stem
    parsed_artist, parsed_title = _clean_artist_title(stem, "Local Track")
    meta = {
        "trackId": track_id,
        "title": (title or parsed_title).strip(),
        "artist": (artist or parsed_artist).strip(),
        "coverUrl": "",
        "fullAudioUrl": f"/media/cache/{track_id}/full.mp3",
        "source": "upload",
    }
    save_track_meta(track_id, meta)
    return track_id, meta, False


def slice_audio_clip(track_id: str, start_ms: int, end_ms: int) -> Tuple[Path, str]:
    track_dir = get_track_dir(track_id)
    full_audio = track_dir / "full.mp3"
    if not full_audio.exists():
        raise FileNotFoundError(f"Full audio missing for track {track_id}")

    start_ms = max(0, int(start_ms))
    end_ms = max(start_ms + 3000, int(end_ms))
    clip_name = f"clip_{start_ms}_{end_ms}.mp3"
    clip_path = track_dir / clip_name

    if not clip_path.exists():
        start_sec = start_ms / 1000.0
        duration_sec = (end_ms - start_ms) / 1000.0
        fade_start = max(0.0, duration_sec - 2.0)
        _run_ffmpeg(
            [
                "-y",
                "-ss",
                f"{start_sec:.3f}",
                "-t",
                f"{duration_sec:.3f}",
                "-i",
                str(full_audio),
                "-af",
                f"afade=t=out:st={fade_start:.3f}:d=2.0",
                "-acodec",
                "libmp3lame",
                "-q:a",
                "2",
                str(clip_path),
            ]
        )

    return clip_path, f"/media/cache/{track_id}/{clip_name}"


def save_uploaded_media(filename: str, content: bytes) -> Dict[str, str]:
    file_hash = _hash_bytes(content)
    ext = Path(filename or "bg.mp4").suffix.lower() or ".mp4"
    dest = UPLOADS_DIR / f"{file_hash}{ext}"
    if not dest.exists():
        dest.write_bytes(content)
    media_type = "image" if ext in (".jpg", ".jpeg", ".png", ".webp", ".gif") else "video"
    return {"url": f"/media/uploads/{dest.name}", "type": media_type}


def _run_ffmpeg(args: List[str]) -> None:
    cmd = [FFMPEG_BIN, "-hide_banner", "-loglevel", "error", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg error: {res.stderr.strip()[:240]}")
