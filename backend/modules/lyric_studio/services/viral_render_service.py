from __future__ import annotations

import asyncio
import base64
import html
import json
import logging
import mimetypes
import re
import subprocess
import threading
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from playwright.async_api import async_playwright

from modules.lyric_studio.config import (
    BACKEND_DIR,
    CACHE_DIR,
    FFMPEG_BIN,
    RENDERS_DIR,
    TEMP_DIR,
    UPLOADS_DIR,
)
from modules.lyric_studio.schemas import RenderStatus, ViralRenderRequest

logger = logging.getLogger("hq.viral_render")

IOS_ASSETS_DIR = BACKEND_DIR.parent / "assets" / "ios"
IOS_FONTS_DIR = IOS_ASSETS_DIR / "fonts"
IOS_EMOJIS_DIR = IOS_ASSETS_DIR / "emojis"
IOS_EMOJIS_DIR.mkdir(parents=True, exist_ok=True)

_VIRAL_JOBS: Dict[str, RenderStatus] = {}
_VIRAL_LOCK = threading.Lock()

EMOJI_RE = re.compile(
    r"(?:[\U0001F300-\U0001FAFF]|[\u2600-\u27BF]|[\u2300-\u23FF])(?:\uFE0F|\u200D(?:[\U0001F300-\U0001FAFF]|[\u2600-\u27BF]))*"
)


def _update_viral_job(job_id: str, **kwargs: Any) -> None:
    with _VIRAL_LOCK:
        job = _VIRAL_JOBS.get(job_id)
        if not job:
            return
        for k, v in kwargs.items():
            setattr(job, k, v)


def get_viral_render_status(job_id: str) -> Optional[RenderStatus]:
    with _VIRAL_LOCK:
        return _VIRAL_JOBS.get(job_id)


def _file_to_data_uri(path: Path) -> str:
    if not path.exists() or not path.is_file():
        return ""
    mime, _ = mimetypes.guess_type(str(path))
    if not mime:
        ext = path.suffix.lower()
        mime = {
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
        }.get(ext, "application/octet-stream")
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _emoji_to_hex(emoji_str: str) -> str:
    cps = [f"{ord(ch):x}" for ch in emoji_str]
    return "-".join(cps)


def _get_emoji_data_uri(emoji_str: str) -> str:
    hex_full = _emoji_to_hex(emoji_str)
    hex_no_fe0f = "-".join(p for p in hex_full.split("-") if p != "fe0f")
    for cand in (hex_full, hex_no_fe0f):
        p = IOS_EMOJIS_DIR / f"{cand}.png"
        if p.exists() and p.stat().st_size > 120:
            return _file_to_data_uri(p)
    # Download on demand from jsDelivr Apple Emoji CDN and cache locally
    for cand in (hex_full, hex_no_fe0f):
        url = f"https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/{cand}.png"
        dest = IOS_EMOJIS_DIR / f"{cand}.png"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = resp.read()
                if data and len(data) > 120:
                    dest.write_bytes(data)
                    return _file_to_data_uri(dest)
        except Exception:
            continue
    return ""


def _render_text_with_apple_emojis_html(text: str) -> str:
    if not text:
        return ""
    out: List[str] = []
    last = 0
    for m in EMOJI_RE.finditer(text):
        if m.start() > last:
            out.append(html.escape(text[last : m.start()]))
        em = m.group(0)
        uri = _get_emoji_data_uri(em)
        if uri:
            out.append(
                f'<img src="{uri}" alt="{html.escape(em)}" '
                'style="width:1.15em;height:1.15em;vertical-align:-0.2em;display:inline-block;object-fit:contain;margin:0 0.04em;" />'
            )
        else:
            out.append(html.escape(em))
        last = m.end()
    if last < len(text):
        out.append(html.escape(text[last:]))
    return "".join(out)


def _resolve_local_media_path(url: str) -> Optional[Path]:
    if not url:
        return None
    clean = url.strip()
    if clean.startswith("http://127.0.0.1:8765/"):
        clean = "/" + clean.split("http://127.0.0.1:8765/", 1)[1]
    elif clean.startswith("http://localhost:8765/"):
        clean = "/" + clean.split("http://localhost:8765/", 1)[1]

    if clean.startswith("/media/cache/"):
        rel = clean[len("/media/cache/") :]
        p = CACHE_DIR / rel
        if p.exists():
            return p
    if clean.startswith("/media/uploads/"):
        rel = clean[len("/media/uploads/") :]
        p = UPLOADS_DIR / rel
        if p.exists():
            return p
    if clean.startswith("/media/renders/"):
        rel = clean[len("/media/renders/") :]
        p = RENDERS_DIR / rel
        if p.exists():
            return p
    p = Path(clean)
    if p.exists() and p.is_file():
        return p
    return None


def _resolve_cover_data_uri(cover_url: str, track_id: str = "") -> str:
    if not cover_url and track_id:
        for ext in ("jpg", "jpeg", "png", "webp"):
            p = CACHE_DIR / track_id / f"cover.{ext}"
            if p.exists():
                return _file_to_data_uri(p)
        return ""
    if not cover_url:
        return ""
    if cover_url.startswith("data:"):
        return cover_url
    local_p = _resolve_local_media_path(cover_url)
    if local_p:
        return _file_to_data_uri(local_p)
    if cover_url.startswith("http://") or cover_url.startswith("https://"):
        try:
            req = urllib.request.Request(cover_url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read()
                ctype = resp.headers.get("Content-Type", "image/jpeg").split(";")[0].strip()
                if raw and len(raw) > 200:
                    return f"data:{ctype};base64,{base64.b64encode(raw).decode('ascii')}"
        except Exception:
            pass
    return ""


def _resolve_audio_file(audio_url: str, track_id: str = "") -> Optional[Path]:
    if track_id:
        for fname in ("full.mp3", "clip.mp3", "full.wav", "full.m4a"):
            p = CACHE_DIR / track_id / fname
            if p.exists():
                return p
    return _resolve_local_media_path(audio_url)


def _build_font_css() -> str:
    rules = [
        ("SF Pro Display", 500, "SF-Pro-Display-Medium.otf"),
        ("SF Pro Display", 600, "SF-Pro-Display-Semibold.otf"),
        ("SF Pro Display", 700, "SF-Pro-Display-Bold.otf"),
        ("SF Pro Text", 400, "SF-Pro-Text-Regular.otf"),
        ("SF Pro Text", 500, "SF-Pro-Text-Medium.otf"),
        ("SF Pro Text", 600, "SF-Pro-Text-Semibold.otf"),
    ]
    chunks: List[str] = []
    for fam, wt, fname in rules:
        fp = IOS_FONTS_DIR / fname
        if fp.exists():
            uri = fp.as_uri()
            chunks.append(
                f"@font-face {{ font-family: '{fam}'; src: url('{uri}') format('opentype'); font-weight: {wt}; font-style: normal; }}"
            )
    return "\n".join(chunks)


# ============================================================================
# 100% Inline Vector SVGs (Zero external <img> URLs -> Zero broken icons ever!)
# ============================================================================
SVG_TELEGRAM = """<svg width="38" height="38" viewBox="0 0 64 64" fill="none" style="display:block;flex-shrink:0;"><defs><linearGradient id="tg-sq" x1="32" y1="0" x2="32" y2="64" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#37AEE2"/><stop offset="100%" stop-color="#1E96C8"/></linearGradient></defs><rect width="64" height="64" rx="14.5" fill="url(#tg-sq)"/><path d="M48.4 17.6L42.8 45.2C42.4 47.0 41.2 47.5 39.6 46.6L30.8 40.1L26.5 44.2C26.0 44.7 25.6 45.1 24.7 45.1L25.3 36.1L41.7 21.3C42.4 20.7 41.5 20.3 40.6 20.9L20.3 33.7L11.6 31.0C9.7 30.4 9.7 29.1 12.0 28.2L46.0 15.1C47.6 14.5 49.0 15.5 48.4 17.6Z" fill="#FFFFFF"/></svg>"""

SVG_SHAZAM_WHITE = """<svg width="78" height="78" viewBox="0 0 100 100" fill="none" style="display:block;"><path d="M54.8 25.5L41.4 39.6C35.2 46.1 35.4 56.4 41.9 62.6C45.0 65.5 49.0 67.0 53.0 67.0C57.3 67.0 61.5 65.3 64.7 62.0" stroke="#FFFFFF" stroke-width="11.5" stroke-linecap="round"/><path d="M45.2 74.5L58.6 60.4C64.8 53.9 64.6 43.6 58.1 37.4C55.0 34.5 51.0 33.0 47.0 33.0C42.7 33.0 38.5 34.7 35.3 38.0" stroke="#FFFFFF" stroke-width="11.5" stroke-linecap="round"/></svg>"""

SVG_SHAZAM_MINI = """<svg width="14" height="14" viewBox="0 0 32 32" fill="none" style="display:block;flex-shrink:0;"><defs><linearGradient id="shz-mb" x1="16" y1="0" x2="16" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#12A8FF"/><stop offset="100%" stop-color="#0066FF"/></linearGradient></defs><circle cx="16" cy="16" r="16" fill="url(#shz-mb)"/><path d="M17.5 8.5L13.2 13C11.3 15 11.4 18.2 13.4 20.1C15.3 21.9 18.4 21.8 20.3 19.9" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M14.5 23.5L18.8 19C20.7 17 20.6 13.8 18.6 11.9C16.7 10.1 13.6 10.2 11.7 12.1" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>"""

SVG_SIGNAL = """<svg width="16" height="11" viewBox="0 0 18 12" fill="none" style="display:block;"><rect x="0.5" y="8" width="2.8" height="3.5" rx="0.9" fill="#FFFFFF"/><rect x="4.8" y="5.8" width="2.8" height="5.7" rx="0.9" fill="#FFFFFF"/><rect x="9.1" y="3.3" width="2.8" height="8.2" rx="0.9" fill="#FFFFFF"/><rect x="13.4" y="0.8" width="2.8" height="10.7" rx="0.9" fill="#FFFFFF"/></svg>"""
SVG_WIFI = """<svg width="15" height="11" viewBox="0 0 18 13" fill="none" style="display:block;"><path d="M1.4 4.3C5.6 0.6 12.4 0.6 16.6 4.3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/><path d="M4.2 7.2C6.9 4.8 11.1 4.8 13.8 7.2" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/><circle cx="9" cy="10.6" r="1.5" fill="#FFFFFF"/></svg>"""
SVG_BATTERY = """<svg width="26" height="12" viewBox="0 0 28 13" fill="none" style="display:block;"><rect x="0.7" y="1" width="23.2" height="11" rx="3.2" stroke="rgba(255,255,255,0.45)" stroke-width="1.1"/><rect x="2.2" y="2.5" width="13" height="8" rx="1.8" fill="#FFFFFF"/><path d="M25.2 4.6V8.4C26.1 8.1 26.7 7.4 26.7 6.5C26.7 5.6 26.1 4.9 25.2 4.6Z" fill="rgba(255,255,255,0.48)"/></svg>"""
SVG_AIRPLANE_SM = """<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M21 15.2V13.4L13.5 8.8V4.2C13.5 3.3 12.8 2.5 12 2.5C11.2 2.5 10.5 3.3 10.5 4.2V8.8L3 13.4V15.2L10.5 12.8V17.4L8.3 19V20.5L12 19.3L15.7 20.5V19L13.5 17.4V12.8L21 15.2Z" fill="#FFFFFF" transform="rotate(45 12 12)"/></svg>"""
SVG_AIRPLANE_LG = """<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M21 15.2V13.4L13.5 8.8V4.2C13.5 3.3 12.8 2.5 12 2.5C11.2 2.5 10.5 3.3 10.5 4.2V8.8L3 13.4V15.2L10.5 12.8V17.4L8.3 19V20.5L12 19.3L15.7 20.5V19L13.5 17.4V12.8L21 15.2Z" fill="#FFFFFF" transform="rotate(45 12 12)"/></svg>"""
SVG_MOON_SM = """<svg width="11" height="11" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M19.4 14.8A8 8 0 0 1 9.2 4.6a8.2 8.2 0 1 0 10.2 10.2Z" fill="#FFFFFF"/></svg>"""
SVG_MOON_LG = """<svg width="19" height="19" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M19.4 14.8A8 8 0 0 1 9.2 4.6a8.2 8.2 0 1 0 10.2 10.2Z" fill="#FFFFFF"/></svg>"""
SVG_PREV = """<svg width="23" height="23" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="4" y="5" width="2.6" height="14" rx="1.2" fill="#FFFFFF"/><path d="M19 6.3V17.7C19 18.6 18 19.2 17.2 18.7L8.6 13.1C7.9 12.6 7.9 11.4 8.6 10.9L17.2 5.3C18 4.8 19 5.4 19 6.3Z" fill="#FFFFFF"/></svg>"""
SVG_NEXT = """<svg width="23" height="23" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="17.4" y="5" width="2.6" height="14" rx="1.2" fill="#FFFFFF"/><path d="M5 6.3V17.7C5 18.6 6 19.2 6.8 18.7L15.4 13.1C16.1 12.6 16.1 11.4 15.4 10.9L6.8 5.3C6 4.8 5 5.4 5 6.3Z" fill="#FFFFFF"/></svg>"""
SVG_PAUSE_DARK = """<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="6" y="4.8" width="4.4" height="14.4" rx="1.8" fill="#141414"/><rect x="13.6" y="4.8" width="4.4" height="14.4" rx="1.8" fill="#141414"/></svg>"""
SVG_PAUSE_WHITE = """<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="6" y="4.8" width="4.4" height="14.4" rx="1.8" fill="#FFFFFF"/><rect x="13.6" y="4.8" width="4.4" height="14.4" rx="1.8" fill="#FFFFFF"/></svg>"""
SVG_PLAY_WHITE = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M7.2 4.8C6.3 4.3 5.2 4.9 5.2 6V18C5.2 19.1 6.3 19.7 7.2 19.2L18.4 13.1C19.3 12.6 19.3 11.4 18.4 10.9L7.2 4.8Z" fill="#FFFFFF"/></svg>"""
SVG_CLOSE_X = """<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M6 6L18 18M18 6L6 18" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round"/></svg>"""
SVG_PLUS = """<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M12 5V19M5 12H19" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round"/></svg>"""
SVG_POWER = """<svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M12 3.5V11.5" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round"/><path d="M7.2 6.6A7.5 7.5 0 1 0 16.8 6.6" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round"/></svg>"""
SVG_CHEVRON_DOWN = """<svg width="17" height="17" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M6 9L12 15L18 9" stroke="rgba(255,255,255,0.88)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>"""
SVG_SHARE = """<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M12 3V15M12 3L8 7M12 3L16 7" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 12V18C5 19.6 6.4 21 8 21H16C17.6 21 19 19.6 19 18V12" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/></svg>"""
SVG_MORE = """<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="display:block;"><circle cx="6" cy="12" r="1.8" fill="#FFFFFF"/><circle cx="12" cy="12" r="1.8" fill="#FFFFFF"/><circle cx="18" cy="12" r="1.8" fill="#FFFFFF"/></svg>"""
SVG_AIRPLAY = """<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M5.5 16.5A8 8 0 1 1 18.5 16.5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/><path d="M8.5 14A4.5 4.5 0 1 1 15.5 14" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/><path d="M12 13L15.5 19H8.5L12 13Z" fill="#FFFFFF"/></svg>"""
SVG_QUEUE = """<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M4 7H20M4 12H20M4 17H14" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/></svg>"""
SVG_DISLIKE = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M12 20.2C12 20.2 4 15.1 4 9.2C4 6.5 6.1 4.5 8.6 4.5C10.2 4.5 11.4 5.3 12 6.4C12.6 5.3 13.8 4.5 15.4 4.5C17.9 4.5 20 6.5 20 9.2C20 15.1 12 20.2 12 20.2Z" stroke="rgba(255,255,255,0.68)" stroke-width="1.9" stroke-linejoin="round"/><path d="M4.5 4.5L19.5 19.5" stroke="rgba(255,255,255,0.68)" stroke-width="1.9" stroke-linecap="round"/></svg>"""
SVG_HEART = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M12 20.2C12 20.2 4 15.1 4 9.2C4 6.5 6.1 4.5 8.6 4.5C10.2 4.5 11.4 5.3 12 6.4C12.6 5.3 13.8 4.5 15.4 4.5C17.9 4.5 20 6.5 20 9.2C20 15.1 12 20.2 12 20.2Z" stroke="rgba(255,255,255,0.78)" stroke-width="1.9" stroke-linejoin="round"/></svg>"""
SVG_REPEAT = """<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M17 3L20 6L17 9" stroke="rgba(255,255,255,0.72)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 11V9C4 7.3 5.3 6 7 6H20" stroke="rgba(255,255,255,0.72)" stroke-width="1.9" stroke-linecap="round"/><path d="M7 21L4 18L7 15" stroke="rgba(255,255,255,0.72)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 13V15C20 16.7 18.7 18 17 18H4" stroke="rgba(255,255,255,0.72)" stroke-width="1.9" stroke-linecap="round"/></svg>"""
SVG_LYRICS = """<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M5 6H15M10 6V17M14 11H19M14 15H19M14 19H18" stroke="rgba(255,255,255,0.48)" stroke-width="1.9" stroke-linecap="round"/></svg>"""
SVG_CHECK = """<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M5 12.5L10 17.5L19 7.5" stroke="rgba(255,255,255,0.78)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>"""
SVG_SUN = """<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;"><circle cx="12" cy="12" r="4.3" fill="#F5B800"/><g stroke="#F5B800" stroke-width="1.9" stroke-linecap="round"><path d="M12 2.8V5.1M12 18.9V21.2M2.8 12H5.1M18.9 12H21.2M5.5 5.5L7.1 7.1M16.9 16.9L18.5 18.5M18.5 5.5L16.9 7.1M7.1 16.9L5.5 18.5"/></g></svg>"""
SVG_SPK_MUTE = """<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill="rgba(255,255,255,0.88)"/><path d="M5 4.5L19.5 19" stroke="rgba(255,255,255,0.88)" stroke-width="2.1" stroke-linecap="round"/></svg>"""
SVG_SPK_LOW = """<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill="#0A84FF"/><path d="M15.4 9.2C16.5 10.4 16.5 13.6 15.4 14.8" stroke="#0A84FF" stroke-width="1.9" stroke-linecap="round"/></svg>"""
SVG_SPK_HIGH = """<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill="#0A84FF"/><path d="M15.4 9.2C16.5 10.4 16.5 13.6 15.4 14.8" stroke="#0A84FF" stroke-width="1.9" stroke-linecap="round"/><path d="M18.1 6.8C20.3 9.2 20.3 14.8 18.1 17.2" stroke="#0A84FF" stroke-width="1.9" stroke-linecap="round" opacity="0.72"/></svg>"""
SVG_ROT_LOCK = """<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M19.5 12A7.5 7.5 0 1 1 16.4 5.9" stroke="#FF453A" stroke-width="1.9" stroke-linecap="round"/><path d="M17.5 3.6L17.2 7.2L13.6 6.8" stroke="#FF453A" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><rect x="9" y="11" width="6" height="5" rx="1.2" fill="#FF453A"/><path d="M10.4 11V9.6A1.6 1.6 0 0 1 13.6 9.6V11" stroke="#FF453A" stroke-width="1.6"/></svg>"""
SVG_MIRROR = """<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="4" y="6" width="11" height="8.5" rx="2" stroke="#FFFFFF" stroke-width="1.9"/><rect x="9" y="10" width="11" height="8.5" rx="2" fill="rgba(255,255,255,0.12)" stroke="#FFFFFF" stroke-width="1.9"/></svg>"""
SVG_FLASH = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M8 4H16V7.2L14.2 10V20H9.8V10L8 7.2V4Z" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13.5" r="1.2" fill="#FFFFFF"/></svg>"""
SVG_TIMER = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><circle cx="12" cy="13" r="7.2" stroke="#FFFFFF" stroke-width="1.8"/><path d="M12 13L9.4 9.5M10 3.5H14" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round"/></svg>"""
SVG_CALC = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="5.5" y="3.5" width="13" height="17" rx="2.5" stroke="#FFFFFF" stroke-width="1.8"/><rect x="8" y="6" width="8" height="3" rx="0.8" fill="#FFFFFF"/><circle cx="9" cy="12.5" r="1.1" fill="#FFFFFF"/><circle cx="12" cy="12.5" r="1.1" fill="#FFFFFF"/><circle cx="15" cy="12.5" r="1.1" fill="#FFFFFF"/><circle cx="9" cy="16" r="1.1" fill="#FFFFFF"/><circle cx="12" cy="16" r="1.1" fill="#FFFFFF"/><circle cx="15" cy="16" r="1.1" fill="#FFFFFF"/></svg>"""
SVG_CAMERA = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M4 8.5C4 7.4 4.9 6.5 6 6.5H8.2L9.5 4.8H14.5L15.8 6.5H18C19.1 6.5 20 7.4 20 8.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V8.5Z" fill="#FFFFFF"/><circle cx="12" cy="13" r="3.3" fill="#1C1C1E"/></svg>"""
SVG_RECORD = """<svg width="26" height="26" viewBox="0 0 24 24" fill="none" style="display:block;"><circle cx="12" cy="12" r="8.2" stroke="#FF453A" stroke-width="2.1"/><circle cx="12" cy="12" r="5" fill="#FF453A"/></svg>"""
SVG_BAT_LOW = """<svg width="21" height="21" viewBox="0 0 24 24" fill="none" style="display:block;"><rect x="3.5" y="7.5" width="15" height="9" rx="2.2" stroke="#FFFFFF" stroke-width="1.8"/><rect x="5.5" y="9.5" width="6" height="5" rx="1" fill="#FFFFFF"/><path d="M20.2 10.2V13.8" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/></svg>"""
SVG_QR = """<svg width="19" height="19" viewBox="0 0 24 24" fill="none" style="display:block;"><path d="M4 8V5.5C4 4.7 4.7 4 5.5 4H8M16 4H18.5C19.3 4 20 4.7 20 5.5V8M20 16V18.5C20 19.3 19.3 20 18.5 20H16M8 20H5.5C4.7 20 4 19.3 4 18.5V16" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round"/><rect x="7.5" y="7.5" width="3.5" height="3.5" rx="0.6" stroke="#FFFFFF" stroke-width="1.5"/><rect x="13" y="7.5" width="3.5" height="3.5" rx="0.6" stroke="#FFFFFF" stroke-width="1.5"/><rect x="7.5" y="13" width="3.5" height="3.5" rx="0.6" stroke="#FFFFFF" stroke-width="1.5"/><rect x="13.5" y="13.5" width="3" height="3" rx="0.5" fill="#FFFFFF"/></svg>"""
SVG_ACCESS = """<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="display:block;"><circle cx="12" cy="12" r="8.5" stroke="#FFFFFF" stroke-width="1.6"/><circle cx="12" cy="7.5" r="1.4" fill="#FFFFFF"/><path d="M7.5 10.5H16.5M12 10.5V14M12 14L9.8 17.8M12 14L14.2 17.8" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round"/></svg>"""


def _build_scene_html(req: ViralRenderRequest, job_id: str) -> Tuple[str, float]:
    cfg = dict(req.config or {})
    mode = req.mode
    tp = req.telegramPush.model_dump() if req.telegramPush else {"enabled": False}

    # Resolve all cover images to self-contained base64 data URIs
    if mode == "month":
        months = cfg.get("months") or []
        prepared_months = []
        for m in months:
            cov_uri = _resolve_cover_data_uri(str(m.get("coverUrl") or ""), str(m.get("trackId") or ""))
            prepared_months.append(
                {
                    "monthHtml": _render_text_with_apple_emojis_html(str(m.get("month") or "")),
                    "titleHtml": _render_text_with_apple_emojis_html(str(m.get("title") or "Track")),
                    "artistHtml": _render_text_with_apple_emojis_html(str(m.get("artist") or cfg.get("artistName") or "Artist")),
                    "coverUri": cov_uri,
                    "startSec": float(m.get("startSec") or 0),
                }
            )
        intro_dur = max(0.0, float(cfg.get("introDurationSec", 2.4)))
        clip_dur = max(1.2, float(cfg.get("clipDurationSec", 2.6)))
        total_dur = intro_dur + clip_dur * max(1, len(prepared_months))
        scene_data = {
            "mode": "month",
            "artistName": str(cfg.get("artistName") or "CUPSIZE"),
            "topTitleHtml": _render_text_with_apple_emojis_html(
                str(cfg.get("topTitle") or 'Какая ты песня "CUPSIZE" по месяцу рождения?')
            ),
            "introDurationSec": intro_dur,
            "clipDurationSec": clip_dur,
            "clockTime": str(cfg.get("clockTime") or "20:56"),
            "months": prepared_months,
            "totalDurationSec": total_dur,
        }
    elif mode == "shazam":
        cov_uri = _resolve_cover_data_uri(str(cfg.get("coverUrl") or ""), str(cfg.get("trackId") or ""))
        total_dur = max(6.0, float(cfg.get("totalDurationSec", 16.0)))
        reveal_sec = max(1.8, float(cfg.get("revealTimeSec", 4.0)))
        search_sec = max(1.0, min(reveal_sec - 0.5, float(cfg.get("searchingStartSec", 3.0))))
        yandex_sec = max(reveal_sec + 1.2, float(cfg.get("yandexSwitchSec", 6.8)))
        scene_data = {
            "mode": "shazam",
            "title": str(cfg.get("title") or "крещендо"),
            "titleHtml": _render_text_with_apple_emojis_html(str(cfg.get("title") or "крещендо")),
            "artistHtml": _render_text_with_apple_emojis_html(str(cfg.get("artist") or "CUPSIZE")),
            "explicit": bool(cfg.get("explicit", True)),
            "coverUri": cov_uri,
            "audioStartSec": float(cfg.get("audioStartSec") or 25.0),
            "searchingStartSec": search_sec,
            "revealTimeSec": reveal_sec,
            "yandexSwitchSec": yandex_sec,
            "listeningHtml": _render_text_with_apple_emojis_html(str(cfg.get("listeningText") or "Слушаю музыку")),
            "searchingHtml": _render_text_with_apple_emojis_html(str(cfg.get("searchingText") or "Поиск...")),
            "searchingSubHtml": _render_text_with_apple_emojis_html(str(cfg.get("searchingSubText") or "Подождите")),
            "subLabelHtml": _render_text_with_apple_emojis_html(str(cfg.get("subLabel") or "Убедитесь, что устройство слышит песню")),
            "showSubLabel": bool(cfg.get("showSubLabel", True)),
            "shazamGenreYear": str(cfg.get("shazamGenreYear") or "73 · Hip-Hop/Rap · 2026"),
            "shazamCtaText": str(cfg.get("shazamCtaText") or "Слушать целиком"),
            "vibeSubtitle": str(cfg.get("vibeSubtitle") or "Моя волна"),
            "vibeMood": str(cfg.get("vibeMood") or "Энергичное"),
            "clockTime": str(cfg.get("clockTime") or "20:54"),
            "totalDurationSec": total_dur,
        }
    else:
        cov_uri = _resolve_cover_data_uri(str(cfg.get("coverUrl") or ""), str(cfg.get("trackId") or ""))
        total_dur = max(6.0, float(cfg.get("totalDurationSec", 16.0)))
        scene_data = {
            "mode": "dnd",
            "title": str(cfg.get("title") or "Fever"),
            "titleHtml": _render_text_with_apple_emojis_html(str(cfg.get("title") or "Fever")),
            "artistHtml": _render_text_with_apple_emojis_html(str(cfg.get("artist") or "CUPSIZE")),
            "explicit": bool(cfg.get("explicit", True)),
            "coverUri": cov_uri,
            "audioStartSec": float(cfg.get("audioStartSec") or 20.0),
            "dndTitleHtml": _render_text_with_apple_emojis_html(str(cfg.get("dndTitle") or "Не беспокоить")),
            "dndSubHtml": _render_text_with_apple_emojis_html(str(cfg.get("dndSubLabel") or "Вкл.")),
            "airplaneMode": bool(cfg.get("airplaneMode", True)),
            "vibeSubtitle": str(cfg.get("vibeSubtitle") or "Моя волна"),
            "vibeMood": str(cfg.get("vibeMood") or "Энергичное"),
            "clockTime": str(cfg.get("clockTime") or cfg.get("statusTime") or "20:58"),
            "dndTriggerSec": float(cfg.get("dndTriggerSec", 0.8)),
            "rampStartSec": float(cfg.get("rampStartSec", 1.8)),
            "rampEndSec": float(cfg.get("rampEndSec", 5.2)),
            "ccDismissSec": float(cfg.get("ccDismissSec", 5.8)),
            "startVolumePct": float(cfg.get("startVolumePct", 20.0)),
            "targetVolumePct": float(cfg.get("targetVolumePct", 100.0)),
            "targetDimPct": min(48.0, max(10.0, float(cfg.get("targetDimPct", 40.0)))),
            "totalDurationSec": total_dur,
        }

    tg_data = {
        "enabled": bool(tp.get("enabled")),
        "senderHtml": _render_text_with_apple_emojis_html(str(tp.get("sender") or "OBHOD SPACE")),
        "messageHtml": _render_text_with_apple_emojis_html(str(tp.get("message") or "⚡ Собрано в OBHOD SPACE")),
        "timeLabel": str(tp.get("timeLabel") or "сейчас"),
        "triggerSec": float(tp.get("triggerSec") or 4.5),
        "durationSec": float(tp.get("durationSec") or 3.8),
    }

    font_css = _build_font_css()
    payload_json = json.dumps({"scene": scene_data, "tg": tg_data}, ensure_ascii=False)

    doc = f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<style>
{font_css}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: 360px; height: 640px; overflow: hidden; background: #050609;
  font-family: 'SF Pro Text', -apple-system, 'Inter', sans-serif;
  color: #FFFFFF; -webkit-font-smoothing: antialiased;
}}
.stage {{ position: relative; width: 360px; height: 640px; overflow: hidden; background: #050609; }}

/* Status Bar + Dynamic Island */
.status-bar {{
  position: absolute; top: 0; left: 0; right: 0; height: 44px; padding: 0 20px;
  display: flex; align-items: center; justify-content: space-between; z-index: 55;
}}
.status-left {{ display: flex; align-items: center; gap: 5px; }}
.status-time {{
  font-family: 'SF Pro Text', sans-serif; font-weight: 600; font-size: 13.5px;
  letter-spacing: -0.02em; font-variant-numeric: tabular-nums;
}}
.dynamic-island {{
  position: absolute; left: 50%; top: 8px; transform: translateX(-50%);
  width: 98px; height: 28px; border-radius: 999px; background: #000000;
  box-shadow: 0 0 0 0.5px rgba(255,255,255,0.08);
  display: flex; align-items: center; justify-content: space-between; padding: 0 10px;
}}
.island-cam {{ width: 7px; height: 7px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #24334B, #090D16); }}
.island-bars {{ display: none; align-items: center; gap: 2px; }}
.island-bar {{ width: 2px; height: 6px; border-radius: 999px; background: #38BDF8; }}
.status-right {{ display: flex; align-items: center; gap: 5px; }}

/* Shared Cover Art Placeholder */
.cover-art {{
  position: relative; overflow: hidden; flex-shrink: 0;
  background: radial-gradient(circle at 30% 25%, rgba(168,85,247,0.34), #14131E 100%);
  border: 0.5px solid rgba(255,255,255,0.12);
}}
.cover-art img {{ width: 100%; height: 100%; object-fit: cover; display: block; }}

/* Reusable Yandex Music Player Screen */
.ym-screen {{
  position: absolute; inset: 0; display: none; flex-direction: column;
  padding: 48px 20px 18px; z-index: 10;
  background: linear-gradient(180deg, #2A0B2E 0%, #140718 100%);
}}
.ym-top {{ display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }}
.ym-btn {{
  width: 34px; height: 30px; border-radius: 10px; background: rgba(255,255,255,0.1);
  display: flex; align-items: center; justify-content: center;
}}
.ym-btn-pair {{
  height: 30px; border-radius: 10px; background: rgba(255,255,255,0.1);
  display: flex; align-items: center; gap: 8px; padding: 0 9px;
}}
.ym-sub {{ font-size: 10.5px; font-weight: 500; color: rgba(255,255,255,0.62); text-align: center; }}
.ym-mood {{ font-family: 'SF Pro Display', sans-serif; font-size: 13px; font-weight: 700; text-align: center; letter-spacing: -0.015em; }}
.ym-cover-wrap {{ display: flex; justify-content: center; margin-bottom: 18px; }}
.ym-info-row {{ display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }}
.ym-meta-l {{ display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }}
.ym-title-row {{ display: flex; align-items: center; gap: 5px; }}
.ym-title {{
  font-family: 'SF Pro Display', sans-serif; font-weight: 700; font-size: 16.5px;
  letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}}
.badge-e-outline {{
  display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px;
  border-radius: 3.5px; border: 1px solid rgba(255,255,255,0.72); font-weight: 700; font-size: 9px; flex-shrink: 0;
}}
.badge-e-solid {{
  display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px;
  border-radius: 3.5px; background: #FFFFFF; color: #141414; font-weight: 800; font-size: 9.5px; flex-shrink: 0;
}}
.ym-artist {{ font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.62); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }}
.ym-scrubber {{ margin-bottom: 14px; }}
.ym-track {{ position: relative; height: 3px; border-radius: 999px; background: rgba(255,255,255,0.2); }}
.ym-fill {{ height: 100%; border-radius: 999px; background: #FFFFFF; width: 28%; }}
.ym-thumb {{ position: absolute; top: 50%; left: 28%; transform: translate(-50%, -50%); width: 9px; height: 9px; border-radius: 50%; background: #FFFFFF; }}
.ym-times {{ display: flex; justify-content: space-between; margin-top: 6px; font-size: 10.5px; font-weight: 500; font-variant-numeric: tabular-nums; color: rgba(255,255,255,0.52); }}
.ym-controls {{ display: flex; align-items: center; justify-content: space-between; padding: 0 6px; margin-bottom: 16px; }}
.ym-yellow-play {{
  width: 58px; height: 58px; border-radius: 50%; background: #FED42B;
  box-shadow: 0 10px 26px rgba(254,212,43,0.28); display: flex; align-items: center; justify-content: center;
}}
.ym-pills {{ display: flex; gap: 10px; margin-bottom: 10px; }}
.ym-pill {{ flex: 1; height: 32px; border-radius: 999px; background: rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: center; }}
.ym-vibe-bar {{
  height: 26px; border-radius: 999px; background: rgba(255,255,255,0.07); padding: 0 12px;
  display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 10.5px; color: rgba(255,255,255,0.74);
}}

/* Mode 1: Month = Track */
.month-bg {{ position: absolute; inset: 0; z-index: 1; display: none; overflow: hidden; }}
.month-bg img {{ width: 100%; height: 100%; object-fit: cover; filter: blur(52px) saturate(145%) brightness(0.38); transform: scale(1.28); }}
.month-bg-fallback {{ position: absolute; inset: 0; background: radial-gradient(circle at 50% 35%, rgba(94,92,230,0.32), #090A10 70%); }}
.month-bg-vig {{ position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0.08), rgba(0,0,0,0.68) 100%); }}
.month-intro {{
  position: absolute; inset: 0; z-index: 15; display: none; flex-direction: column;
  align-items: center; justify-content: center; padding: 0 28px; text-align: center;
}}
.month-intro-chip {{
  padding: 6px 14px; border-radius: 999px; background: rgba(255,255,255,0.1);
  border: 0.5px solid rgba(255,255,255,0.2); font-size: 11px; font-weight: 600;
  letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255,255,255,0.82); margin-bottom: 16px;
}}
.month-intro-title {{
  font-family: 'SF Pro Display', sans-serif; font-weight: 700; font-size: 25px;
  line-height: 1.24; letter-spacing: -0.025em; text-shadow: 0 8px 28px rgba(0,0,0,0.55);
}}
.month-stage {{
  position: absolute; inset: 0; z-index: 15; display: none; flex-direction: column;
  align-items: center; justify-content: space-between; padding: 56px 20px 28px;
}}
.month-top-hook {{
  font-family: 'SF Pro Display', sans-serif; font-weight: 700; font-size: 16.5px;
  line-height: 1.24; letter-spacing: -0.02em; text-align: center; color: rgba(255,255,255,0.92);
  text-shadow: 0 4px 16px rgba(0,0,0,0.65); max-width: 312px;
}}
.month-pill {{
  padding: 7px 20px; border-radius: 999px; background: rgba(28,28,32,0.78);
  backdrop-filter: blur(24px) saturate(180%); border: 0.5px solid rgba(255,255,255,0.22);
  font-family: 'SF Pro Display', sans-serif; font-weight: 700; font-size: 14px;
  letter-spacing: 0.09em; text-transform: uppercase;
}}
.month-card {{
  width: 312px; border-radius: 24px; padding: 16px; background: rgba(28,28,32,0.76);
  backdrop-filter: blur(28px) saturate(180%); border: 0.5px solid rgba(255,255,255,0.18);
  box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.22), 0 22px 46px rgba(0,0,0,0.52);
  display: flex; flex-direction: column; gap: 12px;
}}

/* Mode 2: Shazam POV */
.shz-listen {{
  position: absolute; inset: 0; z-index: 12; display: none;
  background: radial-gradient(circle at 50% 44%, #0B191E 0%, #040B0D 72%);
}}
.shz-x-btn {{
  position: absolute; top: 52px; left: 16px; width: 34px; height: 34px; border-radius: 50%;
  background: rgba(255,255,255,0.08); border: 0.5px solid rgba(255,255,255,0.16);
  display: flex; align-items: center; justify-content: center;
}}
.shz-orb-wrap {{
  position: absolute; top: 43%; left: 50%; transform: translate(-50%, -50%);
  width: 240px; height: 240px; display: flex; align-items: center; justify-content: center;
}}
.shz-ring {{
  position: absolute; width: 132px; height: 132px; border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.28); background: rgba(255,255,255,0.03);
}}
.shz-orb {{
  width: 132px; height: 132px; border-radius: 50%; background: rgba(42,48,56,0.88);
  border: 0.8px solid rgba(255,255,255,0.24); box-shadow: 0 14px 40px rgba(0,0,0,0.55);
  display: flex; align-items: center; justify-content: center;
}}
.shz-status {{
  position: absolute; bottom: 112px; left: 24px; right: 24px;
  display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px;
}}
.shz-eq {{ display: flex; align-items: center; gap: 3.5px; height: 14px; }}
.shz-eq-bar {{ width: 2.5px; height: 5px; border-radius: 999px; background: #FFFFFF; }}
.shz-label {{ font-family: 'SF Pro Display', sans-serif; font-weight: 700; font-size: 18px; letter-spacing: -0.02em; }}
.shz-sub {{ font-size: 12.5px; color: rgba(255,255,255,0.52); }}

.shz-sheet {{
  position: absolute; inset: 0; z-index: 20; display: none; flex-direction: column;
  padding: 50px 20px 20px;
  background: linear-gradient(180deg, #B54509 0%, #3A1604 52%, #0C0908 82%, #050506 100%);
}}
.shz-circle {{
  width: 34px; height: 34px; border-radius: 50%; background: rgba(255,255,255,0.16);
  border: 0.5px solid rgba(255,255,255,0.22); display: flex; align-items: center; justify-content: center;
}}
.shz-cta {{
  height: 40px; border-radius: 999px; background: #C2510C;
  display: flex; align-items: center; justify-content: center; gap: 7px;
  font-weight: 600; font-size: 13.5px; box-shadow: 0 8px 22px rgba(0,0,0,0.32);
}}

/* Mode 3: iOS 18 Control Center Overlay */
.cc-layer {{
  position: absolute; inset: 0; z-index: 24; display: none; flex-direction: column;
  background: rgba(14,12,20,0.36); padding: 48px 18px 24px; gap: 12px;
}}
.cc-grid2 {{ display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }}
.cc-grid4 {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }}
.cc-tile {{
  height: 150px; border-radius: 26px; padding: 12px;
  background: rgba(38,34,48,0.58); border: 0.5px solid rgba(255,255,255,0.18);
}}
.cc-circle-btn {{
  height: 68px; border-radius: 50%; background: rgba(38,34,48,0.58);
  border: 0.5px solid rgba(255,255,255,0.16); display: flex; align-items: center; justify-content: center;
}}
.cc-slider {{
  position: relative; height: 148px; border-radius: 30px; overflow: hidden;
  background: rgba(38,34,48,0.58); border: 0.5px solid rgba(255,255,255,0.2);
}}
.cc-slider-fill {{ position: absolute; left: 0; right: 0; bottom: 0; background: #FFFFFF; }}
.cc-slider-ic {{ position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 2; }}
.dim-veil {{ position: absolute; inset: 0; background: #000000; opacity: 0; z-index: 35; pointer-events: none; }}

/* Native iOS 18 Telegram Push Notification */
.tg-push {{
  position: absolute; top: 56px; left: 12px; right: 12px; border-radius: 22px; padding: 11px 14px;
  background: rgba(34,34,38,0.86); backdrop-filter: blur(28px) saturate(180%);
  border: 0.5px solid rgba(255,255,255,0.16);
  box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.24), 0 18px 40px rgba(0,0,0,0.52);
  display: flex; align-items: center; gap: 11px; z-index: 60; opacity: 0;
  transform: translate3d(0, -140%, 0);
}}
.home-bar {{
  position: absolute; bottom: 8px; left: 50%; transform: translateX(-50%);
  width: 122px; height: 4px; border-radius: 999px; background: rgba(255,255,255,0.36); z-index: 65;
}}
</style>
</head>
<body>
<div class="stage" id="stage">
  <!-- iOS 18 Status Bar + Dynamic Island -->
  <div class="status-bar">
    <div class="status-left">
      <span class="status-time" id="status-time">20:56</span>
      <span id="status-dnd-ic" style="display:none;">{SVG_MOON_SM}</span>
    </div>
    <div class="dynamic-island">
      <div class="island-cam"></div>
      <div class="island-bars" id="island-bars">
        <div class="island-bar" id="ib0"></div><div class="island-bar" id="ib1"></div>
        <div class="island-bar" id="ib2"></div><div class="island-bar" id="ib3"></div>
      </div>
    </div>
    <div class="status-right">
      <span id="st-air" style="display:none;">{SVG_AIRPLANE_SM}</span>
      <span id="st-sig">{SVG_SIGNAL}</span>
      <span id="st-wifi">{SVG_WIFI}</span>
      <span>{SVG_BATTERY}</span>
    </div>
  </div>

  <!-- MODE 1: Month = Track -->
  <div class="month-bg" id="month-bg">
    <div class="month-bg-fallback"></div>
    <img id="month-bg-img" style="display:none;" alt="" />
    <div class="month-bg-vig"></div>
  </div>
  <div class="month-intro" id="month-intro">
    <div class="month-intro-chip" id="month-intro-chip">CUPSIZE · 12 МЕСЯЦЕВ</div>
    <div class="month-intro-title" id="month-intro-title"></div>
  </div>
  <div class="month-stage" id="month-stage">
    <div class="month-top-hook" id="month-top-hook"></div>
    <div class="month-pill" id="month-pill">ЯНВАРЬ</div>
    <div class="month-card" id="month-card">
      <div class="cover-art" style="width:280px;height:280px;border-radius:16px;"><img id="month-cov" style="display:none;" alt="" /></div>
      <div style="min-width:0;">
        <div id="month-title" style="font-family:'SF Pro Display',sans-serif;font-weight:700;font-size:18px;letter-spacing:-0.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
        <div id="month-artist" style="font-size:13.5px;font-weight:500;color:rgba(255,255,255,0.65);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
      </div>
      <div style="height:3.5px;border-radius:999px;background:rgba(255,255,255,0.18);overflow:hidden;">
        <div id="month-scrub" style="width:30%;height:100%;background:#FFFFFF;border-radius:999px;"></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:center;gap:38px;padding-top:2px;">
        {SVG_PREV}{SVG_PAUSE_WHITE}{SVG_NEXT}
      </div>
    </div>
  </div>

  <!-- MODE 2: Shazam Listening + Searching -->
  <div class="shz-listen" id="shz-listen">
    <div class="shz-x-btn">{SVG_CLOSE_X}</div>
    <div class="shz-orb-wrap">
      <div class="shz-ring" id="sr0"></div><div class="shz-ring" id="sr1"></div>
      <div class="shz-ring" id="sr2"></div><div class="shz-ring" id="sr3"></div>
      <div class="shz-orb" id="shz-orb">{SVG_SHAZAM_WHITE}</div>
    </div>
    <div class="shz-status">
      <div class="shz-eq">
        <div class="shz-eq-bar" id="eq0"></div><div class="shz-eq-bar" id="eq1"></div>
        <div class="shz-eq-bar" id="eq2"></div><div class="shz-eq-bar" id="eq3"></div>
        <div class="shz-eq-bar" id="eq4"></div>
      </div>
      <div class="shz-label" id="shz-label">Слушаю музыку</div>
      <div class="shz-sub" id="shz-sub">Убедитесь, что устройство слышит песню</div>
    </div>
  </div>

  <!-- MODE 2: Shazam Colored Match Sheet -->
  <div class="shz-sheet" id="shz-sheet">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
      <div class="shz-circle">{SVG_CLOSE_X}</div>
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="shz-circle">{SVG_PLUS}</div>
        <div style="height:34px;border-radius:999px;background:rgba(255,255,255,0.16);border:0.5px solid rgba(255,255,255,0.22);padding:0 12px;display:flex;align-items:center;gap:12px;">
          {SVG_SHARE}{SVG_MORE}
        </div>
      </div>
    </div>
    <div style="display:flex;justify-content:center;margin-bottom:18px;">
      <div class="cover-art" style="width:304px;height:304px;border-radius:20px;box-shadow:0 22px 50px rgba(0,0,0,0.45);">
        <img id="shz-cov" style="display:none;" alt="" />
      </div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;">
      <div style="min-width:0;flex:1;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span id="shz-title" style="font-family:'SF Pro Display',sans-serif;font-weight:700;font-size:22px;letter-spacing:-0.025em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
          <span id="shz-e" class="badge-e-solid">E</span>
        </div>
        <div id="shz-artist" style="font-size:14.5px;font-weight:500;color:rgba(255,255,255,0.72);margin-top:2px;"></div>
      </div>
      <div id="shz-play-btn" style="width:48px;height:48px;border-radius:50%;background:#C2510C;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 8px 20px rgba(0,0,0,0.35);">
        {SVG_PLAY_WHITE}
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:rgba(255,255,255,0.62);margin-bottom:14px;">
      {SVG_SHAZAM_MINI}<span id="shz-genre">73 · Hip-Hop/Rap · 2026</span>
    </div>
    <div class="shz-cta" id="shz-cta">{SVG_PLAY_WHITE}<span id="shz-cta-txt">Слушать целиком</span></div>
  </div>

  <!-- Reusable Yandex Music Player Screen (used by BOTH Shazam POV Phase 4 & DND Mode) -->
  <div class="ym-screen" id="ym-screen">
    <div class="ym-top">
      <div class="ym-btn">{SVG_CHEVRON_DOWN}</div>
      <div>
        <div class="ym-sub" id="ym-sub">Моя волна</div>
        <div class="ym-mood" id="ym-mood">Энергичное</div>
      </div>
      <div class="ym-btn-pair">{SVG_AIRPLAY}<div style="width:1px;height:14px;background:rgba(255,255,255,0.14);"></div>{SVG_QUEUE}</div>
    </div>
    <div class="ym-cover-wrap">
      <div class="cover-art" style="width:312px;height:312px;border-radius:16px;box-shadow:0 22px 48px rgba(0,0,0,0.48);">
        <img id="ym-cov" style="display:none;" alt="" />
      </div>
    </div>
    <div class="ym-info-row">
      <div class="ym-meta-l">
        <div class="cover-art" style="width:36px;height:36px;border-radius:999px;">
          <img id="ym-thumb" style="display:none;" alt="" />
        </div>
        <div style="min-width:0;flex:1;">
          <div class="ym-title-row">
            <span class="ym-title" id="ym-title">Track</span>
            <span class="badge-e-outline" id="ym-e">E</span>
          </div>
          <div class="ym-artist" id="ym-artist">Artist</div>
        </div>
      </div>
      <div style="display:flex;gap:7px;flex-shrink:0;">
        <div class="ym-btn">{SVG_SHARE}</div>
        <div class="ym-btn">{SVG_MORE}</div>
      </div>
    </div>
    <div class="ym-scrubber">
      <div class="ym-track"><div class="ym-fill" id="ym-fill"></div><div class="ym-thumb" id="ym-dot"></div></div>
      <div class="ym-times"><span id="ym-t0">0:39</span><span id="ym-t1">1:45</span></div>
    </div>
    <div class="ym-controls">
      {SVG_DISLIKE}{SVG_PREV}
      <div class="ym-yellow-play">{SVG_PAUSE_DARK}</div>
      {SVG_NEXT}{SVG_HEART}
    </div>
    <div class="ym-pills">
      <div class="ym-pill">{SVG_REPEAT}</div>
      <div class="ym-pill">{SVG_LYRICS}</div>
      <div class="ym-pill">{SVG_CHECK}</div>
    </div>
    <div class="ym-vibe-bar">
      <span style="opacity:0.65;flex-shrink:0;">Моя волна по треку</span>
      <span style="opacity:0.4;">•</span>
      <span id="ym-vibe-track" style="font-weight:600;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">▶ Track</span>
    </div>
  </div>

  <!-- MODE 3: Authentic iOS 18 Control Center Grid -->
  <div class="cc-layer" id="cc-layer">
    <div style="display:flex;justify-content:space-between;margin-bottom:2px;">
      <div style="width:26px;height:26px;border-radius:50%;background:rgba(255,255,255,0.14);display:flex;align-items:center;justify-content:center;">{SVG_PLUS}</div>
      <div style="width:26px;height:26px;border-radius:50%;background:rgba(255,255,255,0.14);display:flex;align-items:center;justify-content:center;">{SVG_POWER}</div>
    </div>
    <div class="cc-grid2">
      <div class="cc-tile" style="display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:10px;align-items:center;justify-items:center;">
        <div id="cc-air-btn" style="width:52px;height:52px;border-radius:50%;background:rgba(255,255,255,0.14);display:flex;align-items:center;justify-content:center;">{SVG_AIRPLANE_LG}</div>
        <div style="width:52px;height:52px;border-radius:50%;background:rgba(255,255,255,0.14);display:flex;align-items:center;justify-content:center;">{SVG_AIRPLAY}</div>
        <div id="cc-wifi-btn" style="width:52px;height:52px;border-radius:50%;background:#0A84FF;display:flex;align-items:center;justify-content:center;">{SVG_WIFI}</div>
        <div style="width:52px;height:52px;display:grid;grid-template-columns:1fr 1fr;gap:5px;">
          <div style="border-radius:50%;background:rgba(255,255,255,0.14);"></div>
          <div style="border-radius:50%;background:#FFFFFF;"></div>
          <div style="border-radius:50%;background:rgba(255,255,255,0.14);"></div>
          <div style="border-radius:50%;background:rgba(255,255,255,0.14);"></div>
        </div>
      </div>
      <div class="cc-tile" style="display:flex;flex-direction:column;justify-content:space-between;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;">
          <div class="cover-art" style="width:46px;height:46px;border-radius:11px;"><img id="cc-cov" style="display:none;" alt="" /></div>
          <div style="width:26px;height:26px;border-radius:50%;background:rgba(255,255,255,0.14);display:flex;align-items:center;justify-content:center;">{SVG_AIRPLAY}</div>
        </div>
        <div style="min-width:0;">
          <div style="display:flex;align-items:center;gap:4px;">
            <span id="cc-title" style="font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
            <span id="cc-e" style="width:11px;height:11px;border-radius:2.5px;background:rgba(255,255,255,0.88);color:#141414;font-weight:800;font-size:7.5px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">E</span>
          </div>
          <div id="cc-artist" style="font-size:11px;color:rgba(255,255,255,0.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;padding:0 4px;">
          {SVG_PREV}{SVG_PLAY_WHITE}{SVG_NEXT}
        </div>
      </div>
    </div>

    <div class="cc-grid2">
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="cc-grid2">
          <div class="cc-circle-btn" style="background:rgba(255,255,255,0.92);">{SVG_ROT_LOCK}</div>
          <div class="cc-circle-btn">{SVG_MIRROR}</div>
        </div>
        <div id="cc-focus-pill" style="height:68px;border-radius:34px;padding:0 12px;background:rgba(38,34,48,0.58);border:0.5px solid rgba(255,255,255,0.2);display:flex;align-items:center;gap:10px;">
          <div id="cc-focus-ic" style="width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,0.16);display:flex;align-items:center;justify-content:center;flex-shrink:0;">{SVG_MOON_LG}</div>
          <div style="min-width:0;flex:1;">
            <div id="cc-focus-title" style="font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Не беспокоить</div>
            <div id="cc-focus-sub" style="font-size:10px;font-weight:500;color:rgba(255,255,255,0.52);">Выкл.</div>
          </div>
        </div>
      </div>
      <div class="cc-grid2">
        <div class="cc-slider">
          <div class="cc-slider-fill" id="cc-bright-fill" style="height:90%;"></div>
          <div class="cc-slider-ic">{SVG_SUN}</div>
        </div>
        <div class="cc-slider">
          <div class="cc-slider-fill" id="cc-vol-fill" style="height:20%;"></div>
          <div class="cc-slider-ic" id="cc-vol-ic">{SVG_SPK_MUTE}</div>
        </div>
      </div>
    </div>

    <div class="cc-grid4">
      <div class="cc-circle-btn">{SVG_FLASH}</div><div class="cc-circle-btn">{SVG_TIMER}</div>
      <div class="cc-circle-btn">{SVG_CALC}</div><div class="cc-circle-btn">{SVG_CAMERA}</div>
    </div>
    <div class="cc-grid4">
      <div class="cc-circle-btn" style="background:rgba(255,255,255,0.92);">{SVG_RECORD}</div>
      <div class="cc-circle-btn">{SVG_BAT_LOW}</div><div class="cc-circle-btn">{SVG_QR}</div>
      <div class="cc-circle-btn">{SVG_ACCESS}</div>
    </div>
  </div>

  <div class="dim-veil" id="dim-veil"></div>

  <!-- Authentic iOS 18 Telegram Push Notification -->
  <div class="tg-push" id="tg-push">
    {SVG_TELEGRAM}
    <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;">
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
        <span id="tg-sender" style="font-weight:600;font-size:14px;letter-spacing:-0.015em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
        <span id="tg-time" style="font-size:12px;color:rgba(255,255,255,0.48);flex-shrink:0;"></span>
      </div>
      <div id="tg-msg" style="font-size:13.5px;line-height:1.26;color:rgba(255,255,255,0.92);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
    </div>
  </div>

  <div class="home-bar"></div>
</div>

<script>
const PAYLOAD = {payload_json};
const S = PAYLOAD.scene;
const TG = PAYLOAD.tg;
const SPK_MUTE = {json.dumps(SVG_SPK_MUTE)};
const SPK_LOW = {json.dumps(SVG_SPK_LOW)};
const SPK_HIGH = {json.dumps(SVG_SPK_HIGH)};

function clamp01(v) {{ return Math.max(0, Math.min(1, v)); }}
function cubicBezier(t, p1x, p1y, p2x, p2y) {{
  const x = clamp01(t); if (x <= 0) return 0; if (x >= 1) return 1;
  const sx = u => (((1 - 3*p2x + 3*p1x)*u + (3*p2x - 6*p1x))*u + 3*p1x)*u;
  const sy = u => (((1 - 3*p2y + 3*p1y)*u + (3*p2y - 6*p1y))*u + 3*p1y)*u;
  let lo = 0, hi = 1, u = x;
  for (let i = 0; i < 12; i++) {{ u = (lo + hi)*0.5; if (sx(u) < x) lo = u; else hi = u; }}
  return sy(u);
}}
function easeOut(t) {{ return cubicBezier(t, 0.22, 1, 0.36, 1); }}
function easeSheet(t) {{ return cubicBezier(t, 0.32, 0.72, 0, 1); }}
function spring(dt, k=260, c=22) {{
  if (dt <= 0) return 0;
  const w0 = Math.sqrt(k), z = c/(2*w0);
  if (z < 1) {{ const wd = w0*Math.sqrt(1 - z*z); return 1 - Math.exp(-z*w0*dt)*(Math.cos(wd*dt) + (z*w0/wd)*Math.sin(wd*dt)); }}
  return 1 - Math.exp(-w0*dt)*(1 + w0*dt);
}}
function fmtT(sec) {{
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s/60) + ':' + String(s%60).padStart(2, '0');
}}
function setImg(el, uri) {{
  if (uri) {{ el.src = uri; el.style.display = 'block'; }}
  else {{ el.removeAttribute('src'); el.style.display = 'none'; }}
}}

// Auto-sample dominant cover color into Yandex Music background + Shazam Sheet tint
function applyCoverPalette(uri) {{
  if (!uri) return;
  const img = new Image();
  img.onload = () => {{
    try {{
      const cv = document.createElement('canvas'); cv.width = 24; cv.height = 24;
      const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, 24, 24);
      const d = cx.getImageData(0, 0, 24, 24).data;
      let rS=0, gS=0, bS=0, wS=0;
      for (let i=0; i<d.length; i+=4) {{
        const r=d[i], g=d[i+1], b=d[i+2], mx=Math.max(r,g,b), mn=Math.min(r,g,b);
        const wt = 0.25 + (mx > 0 ? (mx-mn)/mx : 0)*2.2;
        rS += r*wt; gS += g*wt; bS += b*wt; wS += wt;
      }}
      if (wS > 0) {{
        const r=Math.round(rS/wS), g=Math.round(gS/wS), b=Math.round(bS/wS);
        const yr=Math.max(14,Math.min(64,Math.round(r*0.34))), yg=Math.max(10,Math.min(54,Math.round(g*0.30))), yb=Math.max(18,Math.min(72,Math.round(b*0.38)));
        const sr=Math.max(48,Math.min(205,Math.round(r*0.92))), sg=Math.max(32,Math.min(165,Math.round(g*0.78))), sb=Math.max(24,Math.min(185,Math.round(b*0.85)));
        document.getElementById('ym-screen').style.background = `linear-gradient(180deg, rgb(${{yr}},${{yg}},${{yb}}) 0%, #140718 100%)`;
        document.getElementById('shz-sheet').style.background = `linear-gradient(180deg, rgb(${{sr}},${{sg}},${{sb}}) 0%, #3A1604 52%, #0C0908 82%, #050506 100%)`;
        const acc = `rgb(${{Math.min(220,sr+18)}},${{Math.min(180,sg+14)}},${{Math.min(200,sb+12)}})`;
        document.getElementById('shz-play-btn').style.background = acc;
        document.getElementById('shz-cta').style.background = acc;
      }}
    }} catch (e) {{}}
  }};
  img.src = uri;
}}

// Initialize static DOM content
document.getElementById('status-time').textContent = S.clockTime || '20:56';
document.getElementById('tg-sender').innerHTML = TG.senderHtml || 'OBHOD SPACE';
document.getElementById('tg-msg').innerHTML = TG.messageHtml || '';
document.getElementById('tg-time').textContent = TG.timeLabel || 'сейчас';

if (S.mode === 'month') {{
  document.getElementById('month-bg').style.display = 'block';
  document.getElementById('month-intro-chip').textContent = (S.artistName || 'ARTIST') + ' · 12 МЕСЯЦЕВ';
  document.getElementById('month-intro-title').innerHTML = S.topTitleHtml;
  document.getElementById('month-top-hook').innerHTML = S.topTitleHtml;
}} else if (S.mode === 'shazam') {{
  setImg(document.getElementById('shz-cov'), S.coverUri);
  setImg(document.getElementById('ym-cov'), S.coverUri);
  setImg(document.getElementById('ym-thumb'), S.coverUri);
  applyCoverPalette(S.coverUri);
  document.getElementById('shz-title').innerHTML = S.titleHtml;
  document.getElementById('shz-artist').innerHTML = S.artistHtml;
  document.getElementById('shz-e').style.display = S.explicit ? 'inline-flex' : 'none';
  document.getElementById('shz-genre').textContent = S.shazamGenreYear;
  document.getElementById('shz-cta-txt').textContent = S.shazamCtaText;
  document.getElementById('ym-sub').textContent = S.vibeSubtitle;
  document.getElementById('ym-mood').textContent = S.vibeMood;
  document.getElementById('ym-title').innerHTML = S.titleHtml;
  document.getElementById('ym-artist').innerHTML = S.artistHtml;
  document.getElementById('ym-e').style.display = S.explicit ? 'inline-flex' : 'none';
  document.getElementById('ym-vibe-track').textContent = '▶ ' + S.title;
}} else if (S.mode === 'dnd') {{
  setImg(document.getElementById('ym-cov'), S.coverUri);
  setImg(document.getElementById('ym-thumb'), S.coverUri);
  setImg(document.getElementById('cc-cov'), S.coverUri);
  applyCoverPalette(S.coverUri);
  document.getElementById('ym-sub').textContent = S.vibeSubtitle;
  document.getElementById('ym-mood').textContent = S.vibeMood;
  document.getElementById('ym-title').innerHTML = S.titleHtml;
  document.getElementById('ym-artist').innerHTML = S.artistHtml;
  document.getElementById('ym-e').style.display = S.explicit ? 'inline-flex' : 'none';
  document.getElementById('ym-vibe-track').textContent = '▶ ' + S.title;
  document.getElementById('cc-title').innerHTML = S.titleHtml;
  document.getElementById('cc-artist').innerHTML = S.artistHtml;
  document.getElementById('cc-e').style.display = S.explicit ? 'inline-flex' : 'none';
  document.getElementById('cc-focus-title').innerHTML = S.dndTitleHtml;
}}

let lastMonthIdx = -1;
let introBgLoaded = false;
let lastSpkState = '';

window.renderFrameAtTime = function(t) {{
  // Update Yandex scrubber helper
  function updateYandexProgress(elapsed) {{
    const total = 148;
    const cl = Math.max(0, Math.min(total - 2, elapsed));
    const pct = clamp01(cl / total) * 100;
    document.getElementById('ym-fill').style.width = pct.toFixed(2) + '%';
    document.getElementById('ym-dot').style.left = pct.toFixed(2) + '%';
    document.getElementById('ym-t0').textContent = fmtT(cl);
    document.getElementById('ym-t1').textContent = fmtT(total - cl);
  }}

  if (S.mode === 'month') {{
    const intro = S.introDurationSec || 0;
    const clip = S.clipDurationSec || 2.6;
    const inIntro = intro > 0 && t < intro;
    const introEl = document.getElementById('month-intro');
    const stageEl = document.getElementById('month-stage');
    if (inIntro) {{
      introEl.style.display = 'flex';
      stageEl.style.display = 'none';
      const eIn = easeOut(t / 0.55);
      const eOut = intro > 0.5 ? clamp01((intro - t) / 0.38) : 1;
      introEl.style.opacity = (eIn * eOut).toFixed(3);
      introEl.style.transform = `translate3d(0, ${{((1 - eIn)*18).toFixed(2)}}px, 0) scale(${{(0.94 + 0.06*eIn).toFixed(4)}})`;
      if (!introBgLoaded && S.months[0]) {{
        setImg(document.getElementById('month-bg-img'), S.months[0].coverUri);
        introBgLoaded = true;
      }}
    }} else {{
      introEl.style.display = 'none';
      stageEl.style.display = 'flex';
      const elap = Math.max(0, t - intro);
      const idx = Math.min(S.months.length - 1, Math.floor(elap / clip));
      const loc = elap - idx * clip;
      const slot = S.months[idx] || S.months[0];
      if (slot && idx !== lastMonthIdx) {{
        lastMonthIdx = idx;
        document.getElementById('month-pill').innerHTML = slot.monthHtml;
        document.getElementById('month-title').innerHTML = slot.titleHtml;
        document.getElementById('month-artist').innerHTML = slot.artistHtml;
        setImg(document.getElementById('month-cov'), slot.coverUri);
        setImg(document.getElementById('month-bg-img'), slot.coverUri);
      }}
      const sIn = easeOut(loc / 0.36);
      const sOut = clamp01((clip - loc) / 0.25);
      const op = Math.min(sIn, sOut);
      const pSp = spring(loc, 240, 22);
      const pill = document.getElementById('month-pill');
      pill.style.opacity = op.toFixed(3);
      pill.style.transform = `translate3d(0, ${{((1 - pSp)*-10).toFixed(2)}}px, 0) scale(${{(0.9 + 0.1*pSp).toFixed(4)}})`;
      const card = document.getElementById('month-card');
      card.style.opacity = op.toFixed(3);
      card.style.transform = `translate3d(0, ${{((1 - sIn)*14).toFixed(2)}}px, 0) scale(${{(0.96 + 0.04*sIn).toFixed(4)}})`;
      document.getElementById('month-scrub').style.width = (18 + (loc / clip)*68).toFixed(1) + '%';
    }}
  }} else if (S.mode === 'shazam') {{
    const searchAt = S.searchingStartSec, matchAt = S.revealTimeSec, yandexAt = S.yandexSwitchSec;
    const inSearching = t >= searchAt && t < matchAt;
    const inMatch = t >= matchAt;
    const inYandex = t >= yandexAt;

    // Dynamic Island bars during listening
    const barsEl = document.getElementById('island-bars');
    barsEl.style.display = !inMatch ? 'flex' : 'none';
    if (!inMatch) {{
      for (let i=0; i<4; i++) {{
        document.getElementById('ib'+i).style.height = (4 + Math.abs(Math.sin(t*8 + i*1.4))*7).toFixed(1) + 'px';
      }}
    }}

    // Phase 1 & 2: Listening / Searching
    const listenEl = document.getElementById('shz-listen');
    listenEl.style.display = (!inMatch || (t - matchAt) < 0.3) ? 'block' : 'none';
    listenEl.style.opacity = inMatch ? clamp01(1 - (t - matchAt)/0.28).toFixed(3) : '1';
    const tapDip = t < 0.35 ? 1 - 0.07*Math.sin(clamp01(t/0.35)*Math.PI) : 1;
    const breath = (1 + 0.03*(1 - Math.cos(t*3.1))) * tapDip;
    document.getElementById('shz-orb').style.transform = `scale(${{breath.toFixed(4)}})`;
    for (let i=0; i<4; i++) {{
      const spd = inSearching ? 1.55 : 1.95;
      const ph = ((t / spd) + i*0.25) % 1;
      const mx = inSearching ? 1.65 : 2.1;
      const sc = 0.85 + ph*(mx - 0.85);
      const rEl = document.getElementById('sr'+i);
      rEl.style.transform = `scale(${{sc.toFixed(3)}})`;
      rEl.style.opacity = ((1-ph)*(1-ph)*0.34).toFixed(3);
    }}
    for (let i=0; i<5; i++) {{
      const amp = Math.abs(Math.sin(t*7.5 + i*1.15));
      document.getElementById('eq'+i).style.height = (3.5 + amp*(i===2 ? 10 : 7.5)).toFixed(1) + 'px';
    }}
    document.getElementById('shz-label').innerHTML = inSearching ? S.searchingHtml : S.listeningHtml;
    const subEl = document.getElementById('shz-sub');
    subEl.style.display = S.showSubLabel ? 'block' : 'none';
    subEl.innerHTML = inSearching ? S.searchingSubHtml : S.subLabelHtml;

    // Phase 3: Colored Shazam Match Sheet
    const sheetEl = document.getElementById('shz-sheet');
    const yandexP = inYandex ? easeSheet((t - yandexAt)/0.52) : 0;
    if (inMatch && yandexP < 0.99) {{
      const sp = spring(Math.max(0, t - matchAt), 240, 24);
      sheetEl.style.display = 'flex';
      sheetEl.style.transform = `translate3d(0, ${{((1 - sp)*100).toFixed(2)}}%, 0) scale(${{(1 - yandexP*0.06).toFixed(4)}})`;
      sheetEl.style.opacity = clamp01(1 - yandexP*1.15).toFixed(3);
    }} else {{
      sheetEl.style.display = 'none';
    }}

    // Phase 4: Yandex Music Player
    const ymEl = document.getElementById('ym-screen');
    if (inYandex) {{
      ymEl.style.display = 'flex';
      ymEl.style.zIndex = '25';
      ymEl.style.opacity = yandexP.toFixed(3);
      ymEl.style.transform = `scale(${{(0.94 + 0.06*yandexP).toFixed(4)}})`;
      updateYandexProgress((S.audioStartSec || 25) + t);
    }} else {{
      ymEl.style.display = 'none';
    }}
  }} else if (S.mode === 'dnd') {{
    const focusOn = t >= S.dndTriggerSec;
    const rStart = S.rampStartSec, rEnd = Math.max(rStart + 0.4, S.rampEndSec);
    const rampP = t <= rStart ? 0 : (t >= rEnd ? 1 : easeSheet((t - rStart)/(rEnd - rStart)));
    const brightPct = 90 - 65*rampP;
    const volPct = S.startVolumePct + (S.targetVolumePct - S.startVolumePct)*rampP;
    const dimOp = (S.targetDimPct / 100) * rampP;

    const dismissStart = Math.max(rEnd + 0.25, S.ccDismissSec || 5.8);
    const dismissP = t <= dismissStart ? 0 : easeSheet((t - dismissStart)/0.65);
    const blurPx = (1 - dismissP)*34;

    // Status bar indicators
    document.getElementById('status-dnd-ic').style.display = focusOn ? 'block' : 'none';
    const airOn = S.airplaneMode && focusOn;
    document.getElementById('st-air').style.display = airOn ? 'block' : 'none';
    document.getElementById('st-sig').style.display = airOn ? 'none' : 'block';
    document.getElementById('st-wifi').style.display = airOn ? 'none' : 'block';

    // Base Yandex Music Player
    const ymEl = document.getElementById('ym-screen');
    ymEl.style.display = 'flex';
    ymEl.style.zIndex = '10';
    ymEl.style.filter = blurPx > 0.5 ? `blur(${{blurPx.toFixed(1)}}px) brightness(${{(1 - (1 - dismissP)*0.22).toFixed(2)}})` : 'none';
    ymEl.style.transform = `scale(${{(1 + (1 - dismissP)*0.04).toFixed(4)}})`;
    updateYandexProgress((S.audioStartSec || 20) + t);

    // iOS 18 Control Center Grid
    const ccEl = document.getElementById('cc-layer');
    if (dismissP < 0.995) {{
      ccEl.style.display = 'flex';
      ccEl.style.opacity = clamp01(1 - dismissP*1.15).toFixed(3);
      ccEl.style.transform = `translate3d(0, ${{(-dismissP*68).toFixed(1)}}%, 0) scale(${{(1 - dismissP*0.04).toFixed(4)}})`;
      document.getElementById('cc-air-btn').style.background = airOn ? '#FF9500' : 'rgba(255,255,255,0.14)';
      document.getElementById('cc-wifi-btn').style.background = airOn ? 'rgba(255,255,255,0.14)' : '#0A84FF';
      const fPill = document.getElementById('cc-focus-pill');
      fPill.style.background = focusOn ? 'rgba(255,255,255,0.94)' : 'rgba(38,34,48,0.58)';
      document.getElementById('cc-focus-ic').style.background = focusOn ? '#5E5CE6' : 'rgba(255,255,255,0.16)';
      document.getElementById('cc-focus-title').style.color = focusOn ? '#141416' : '#FFFFFF';
      const fSub = document.getElementById('cc-focus-sub');
      fSub.innerHTML = focusOn ? S.dndSubHtml : 'Выкл.';
      fSub.style.color = focusOn ? '#5E5CE6' : 'rgba(255,255,255,0.52)';
      document.getElementById('cc-bright-fill').style.height = brightPct.toFixed(2) + '%';
      document.getElementById('cc-vol-fill').style.height = volPct.toFixed(2) + '%';
      const spkKey = volPct <= 22 ? 'm' : (volPct >= 60 ? 'h' : 'l');
      if (spkKey !== lastSpkState) {{
        lastSpkState = spkKey;
        document.getElementById('cc-vol-ic').innerHTML = spkKey === 'm' ? SPK_MUTE : (spkKey === 'h' ? SPK_HIGH : SPK_LOW);
      }}
    }} else {{
      ccEl.style.display = 'none';
    }}
    document.getElementById('dim-veil').style.opacity = dimOp.toFixed(3);
  }}

  // Native iOS 18 Telegram Push Notification Overlay
  const tgEl = document.getElementById('tg-push');
  if (TG.enabled) {{
    const trig = Math.max(0, TG.triggerSec || 0);
    const hold = Math.max(1.0, TG.durationSec || 3.8);
    const endT = trig + hold;
    if (t < trig - 0.02 || t > endT + 0.38) {{
      tgEl.style.opacity = '0';
      tgEl.style.transform = 'translate3d(0, -140%, 0)';
    }} else if (t < trig + 0.45) {{
      const dt = Math.max(0, t - trig);
      const sp = spring(dt, 280, 22);
      tgEl.style.opacity = clamp01(dt / 0.16).toFixed(3);
      tgEl.style.transform = `translate3d(0, ${{(-140*(1 - sp)).toFixed(2)}}%, 0)`;
    }} else if (t > endT) {{
      const p = easeOut((t - endT) / 0.35);
      tgEl.style.opacity = clamp01(1 - p*1.15).toFixed(3);
      tgEl.style.transform = `translate3d(0, ${{(-140*p).toFixed(2)}}%, 0)`;
    }} else {{
      tgEl.style.opacity = '1';
      tgEl.style.transform = 'translate3d(0, 0%, 0)';
    }}
  }} else {{
    tgEl.style.opacity = '0';
  }}
}};

window.renderFrameAtTime(0);
</script>
</body>
</html>"""

    return doc, float(total_dur)


def _prepare_audio_track(req: ViralRenderRequest, total_dur: float, job_id: str) -> Optional[Path]:
    cfg = req.config or {}
    out_audio = TEMP_DIR / f"viral_audio_{job_id}.m4a"

    def _make_silence(dur: float) -> Optional[Path]:
        r = subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                "-t", f"{dur:.3f}", "-c:a", "aac", "-b:a", "192k", str(out_audio),
            ],
            capture_output=True,
        )
        return out_audio if r.returncode == 0 and out_audio.exists() else None

    if req.mode == "shazam":
        src = _resolve_audio_file(str(cfg.get("audioUrl") or ""), str(cfg.get("trackId") or ""))
        if not src:
            return _make_silence(total_dur)
        start_s = max(0.0, float(cfg.get("audioStartSec") or 0.0))
        reveal = max(1.0, min(total_dur - 0.5, float(cfg.get("revealTimeSec") or 4.0)))
        preset = str(cfg.get("mufflePreset") or "car")
        lp_freq = 1250 if preset == "light" else (430 if preset == "heavy" else 650)
        xf = 0.06
        fc = (
            f"[0:a]atrim=start={start_s:.3f}:duration={reveal + xf:.3f},asetpts=PTS-STARTPTS,"
            f"lowpass=f={lp_freq},highpass=f=120,volume=0.72[muf];"
            f"[0:a]atrim=start={start_s + reveal:.3f}:duration={max(0.5, total_dur - reveal):.3f},asetpts=PTS-STARTPTS[cln];"
            f"[muf][cln]acrossfade=d={xf:.3f}:c1=tri:c2=tri[out]"
        )
        r = subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(src), "-filter_complex", fc, "-map", "[out]",
                "-t", f"{total_dur:.3f}", "-c:a", "aac", "-b:a", "192k", "-ar", "44100", str(out_audio),
            ],
            capture_output=True,
        )
        return out_audio if r.returncode == 0 and out_audio.exists() else _make_silence(total_dur)

    if req.mode == "dnd":
        src = _resolve_audio_file(str(cfg.get("audioUrl") or ""), str(cfg.get("trackId") or ""))
        if not src:
            return _make_silence(total_dur)
        start_s = max(0.0, float(cfg.get("audioStartSec") or 0.0))
        r_start = max(0.1, float(cfg.get("rampStartSec") or 1.8))
        r_end = max(r_start + 0.3, float(cfg.get("rampEndSec") or 5.2))
        v0 = max(0.05, min(1.0, float(cfg.get("startVolumePct") or 20.0) / 100.0))
        v1 = max(v0, min(1.0, float(cfg.get("targetVolumePct") or 100.0) / 100.0))
        span = r_end - r_start
        dv = v1 - v0
        vol_expr = f"if(lt(t,{r_start:.3f}),{v0:.3f},if(lt(t,{r_end:.3f}),{v0:.3f}+{dv:.3f}*(t-{r_start:.3f})/{span:.3f},{v1:.3f}))"
        r = subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{start_s:.3f}", "-i", str(src), "-t", f"{total_dur:.3f}",
                "-af", f"volume='{vol_expr}':eval=frame",
                "-c:a", "aac", "-b:a", "192k", "-ar", "44100", str(out_audio),
            ],
            capture_output=True,
        )
        return out_audio if r.returncode == 0 and out_audio.exists() else _make_silence(total_dur)

    # Mode 1: Month Roulette — Intro ambience/silence + 12 month clips with smooth 0.08s anti-click crossfades
    months = cfg.get("months") or []
    intro = max(0.0, float(cfg.get("introDurationSec", 2.4)))
    clip = max(1.2, float(cfg.get("clipDurationSec", 2.6)))
    xf = 0.08
    seg_paths: List[Path] = []

    if intro > 0.05:
        intro_p = TEMP_DIR / f"viral_intro_{job_id}.wav"
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                "-t", f"{intro + xf:.3f}", str(intro_p),
            ],
            capture_output=True,
        )
        if intro_p.exists():
            seg_paths.append(intro_p)

    for idx, m in enumerate(months[:12]):
        seg_p = TEMP_DIR / f"viral_seg_{job_id}_{idx:02d}.wav"
        src = _resolve_audio_file(str(m.get("audioUrl") or ""), str(m.get("trackId") or ""))
        st = max(0.0, float(m.get("startSec") or 0.0))
        seg_len = clip + (xf if idx < len(months) - 1 else 0.0)
        if src:
            r = subprocess.run(
                [
                    FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                    "-ss", f"{st:.3f}", "-i", str(src), "-t", f"{seg_len:.3f}",
                    "-ar", "44100", "-ac", "2", str(seg_p),
                ],
                capture_output=True,
            )
            if r.returncode != 0 or not seg_p.exists():
                src = None
        if not src:
            subprocess.run(
                [
                    FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                    "-t", f"{seg_len:.3f}", str(seg_p),
                ],
                capture_output=True,
            )
        if seg_p.exists():
            seg_paths.append(seg_p)

    if not seg_paths:
        return _make_silence(total_dur)

    try:
        if len(seg_paths) == 1:
            r = subprocess.run(
                [FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error", "-i", str(seg_paths[0]), "-c:a", "aac", "-b:a", "192k", str(out_audio)],
                capture_output=True,
            )
            return out_audio if r.returncode == 0 else _make_silence(total_dur)

        cmd = [FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error"]
        for sp in seg_paths:
            cmd.extend(["-i", str(sp)])
        fc_parts = []
        prev_label = "[0:a]"
        for i in range(1, len(seg_paths)):
            out_lbl = f"[m{i}]" if i < len(seg_paths) - 1 else "[out]"
            fc_parts.append(f"{prev_label}[{i}:a]acrossfade=d={xf:.3f}:c1=tri:c2=tri{out_lbl}")
            prev_label = out_lbl
        cmd.extend(["-filter_complex", ";".join(fc_parts), "-map", "[out]", "-t", f"{total_dur:.3f}", "-c:a", "aac", "-b:a", "192k", "-ar", "44100", str(out_audio)])
        r = subprocess.run(cmd, capture_output=True)
        return out_audio if r.returncode == 0 and out_audio.exists() else _make_silence(total_dur)
    finally:
        for sp in seg_paths:
            sp.unlink(missing_ok=True)


async def _render_viral_async(job_id: str, req: ViralRenderRequest) -> None:
    fps = 60
    crf = max(14, min(28, int(req.crf or 17)))
    preset = req.preset if req.preset in ("ultrafast", "veryfast", "fast", "medium", "slow") else "slow"
    out_filename = f"ios_{req.mode}_{job_id}.mp4"
    out_path = RENDERS_DIR / out_filename
    html_path = TEMP_DIR / f"viral_scene_{job_id}.html"
    audio_path: Optional[Path] = None

    try:
        _update_viral_job(job_id, status="rendering", progress=4.0, stage="Подготовка iOS 18 сцены и ассетов...")
        doc_html, total_dur = _build_scene_html(req, job_id)
        html_path.write_text(doc_html, encoding="utf-8")

        _update_viral_job(job_id, progress=10.0, stage="Синхронизация аудио DSP (FFmpeg)...")
        audio_path = await asyncio.to_thread(_prepare_audio_track, req, total_dur, job_id)

        total_frames = max(60, int(round(total_dur * fps)))

        ffmpeg_cmd = [
            FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
            "-framerate", str(fps),
            "-f", "image2pipe",
            "-vcodec", "png",
            "-i", "pipe:0",
        ]
        if audio_path and audio_path.exists():
            ffmpeg_cmd.extend(["-i", str(audio_path), "-map", "0:v:0", "-map", "1:a:0"])
        else:
            ffmpeg_cmd.extend(["-map", "0:v:0"])

        ffmpeg_cmd.extend([
            "-vf", "setsar=1",
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-crf", str(crf),
            "-preset", preset,
            "-r", str(fps),
            "-c:a", "aac",
            "-b:a", "192k",
            "-shortest",
            "-movflags", "+faststart",
            str(out_path),
        ])

        ff_proc = subprocess.Popen(
            ffmpeg_cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

        _update_viral_job(job_id, progress=14.0, stage=f"Запуск 60fps движка (0/{total_frames})...")

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                context = await browser.new_context(
                    viewport={"width": 360, "height": 640},
                    device_scale_factor=3,
                )
                page = await context.new_page()
                await page.goto(html_path.as_uri(), wait_until="load", timeout=20000)
                try:
                    await page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
                except Exception:
                    pass

                # Pre-render asset integrity assertion: verify ZERO broken <img> elements!
                broken_imgs = await page.evaluate(
                    """() => Array.from(document.querySelectorAll('img'))
                        .filter(img => img.style.display !== 'none' && img.getAttribute('src') && img.naturalWidth === 0)
                        .map(img => img.getAttribute('src').slice(0, 80))"""
                )
                if broken_imgs:
                    raise RuntimeError(f"Broken <img> asset detected before render: {broken_imgs}")

                cdp = await context.new_cdp_session(page)
                assert ff_proc.stdin is not None

                for f_idx in range(total_frames):
                    t_sec = f_idx / float(fps)
                    await page.evaluate("t => window.renderFrameAtTime(t)", t_sec)
                    shot = await cdp.send(
                        "Page.captureScreenshot",
                        {
                            "format": "png",
                            "fromSurface": True,
                            "clip": {
                                "x": 0,
                                "y": 0,
                                "width": 360,
                                "height": 640,
                                "scale": 3,
                            },
                        },
                    )
                    png_bytes = base64.b64decode(shot["data"])
                    ff_proc.stdin.write(png_bytes)

                    if f_idx % 12 == 0 or f_idx == total_frames - 1:
                        pct = 14.0 + ((f_idx + 1) / total_frames) * 80.0
                        _update_viral_job(
                            job_id,
                            progress=round(min(94.0, pct), 1),
                            stage=f"Рендер 1080×1920 @ 60fps: {f_idx + 1}/{total_frames}",
                        )

                await context.close()
            finally:
                await browser.close()

        _update_viral_job(job_id, progress=96.0, stage="Финализация H.264 MP4...")
        if ff_proc.stdin:
            ff_proc.stdin.close()
        _, ff_err = await asyncio.to_thread(ff_proc.communicate)
        if ff_proc.returncode == 0 and out_path.exists():
            _update_viral_job(
                job_id,
                status="done",
                progress=100.0,
                stage="Готово (1080×1920 · 60fps · SAR 1:1)!",
                outputUrl=f"/media/renders/{out_filename}",
            )
        else:
            err_msg = ff_err.decode("utf-8", errors="replace").strip() or f"FFmpeg exited {ff_proc.returncode}"
            _update_viral_job(job_id, status="error", stage="Ошибка FFmpeg", error=err_msg[:300])
    except Exception as exc:
        logger.exception("Viral render error: %s", exc)
        _update_viral_job(job_id, status="error", stage="Ошибка рендера", error=str(exc)[:300])
    finally:
        html_path.unlink(missing_ok=True)
        if audio_path:
            audio_path.unlink(missing_ok=True)


def start_viral_render_job(req: ViralRenderRequest) -> RenderStatus:
    job_id = uuid.uuid4().hex[:10]
    status = RenderStatus(
        jobId=job_id,
        status="queued",
        progress=0.0,
        stage="В очереди (1080×1920 · 60fps)...",
    )
    with _VIRAL_LOCK:
        _VIRAL_JOBS[job_id] = status

    def _runner() -> None:
        asyncio.run(_render_viral_async(job_id, req))

    threading.Thread(target=_runner, daemon=True).start()
    return status
