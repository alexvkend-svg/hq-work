from __future__ import annotations

import asyncio
import base64
import html
import json
import logging
import os
import re
import subprocess
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
from playwright.async_api import async_playwright

from modules.lyric_studio.config import (
    BACKEND_HOST,
    BACKEND_PORT,
    FFMPEG_BIN,
    RENDERS_DIR,
    ROOT_DIR,
    STORAGE_DIR,
    TEMP_DIR,
)
from modules.lyric_studio.schemas import RenderStatus, ViralRenderRequest

logger = logging.getLogger("obhod.viral_render")

IOS_ASSETS_DIR = ROOT_DIR / "assets" / "ios"
IOS_FONTS_DIR = IOS_ASSETS_DIR / "fonts"
IOS_ICONS_DIR = IOS_ASSETS_DIR / "icons"
IOS_EMOJIS_DIR = IOS_ASSETS_DIR / "emojis"

_VIRAL_JOBS: Dict[str, RenderStatus] = {}
_VIRAL_LOCK = threading.Lock()


def _update_viral_job(job_id: str, **kwargs: Any) -> None:
    with _VIRAL_LOCK:
        job = _VIRAL_JOBS.get(job_id)
        if not job:
            return
        _VIRAL_JOBS[job_id] = job.model_copy(update=kwargs)


def get_viral_render_status(job_id: str) -> Optional[RenderStatus]:
    with _VIRAL_LOCK:
        return _VIRAL_JOBS.get(job_id)


def _resolve_local_media_path(url: str) -> Optional[Path]:
    """Resolve /media/... or http://127.0.0.1:8765/media/... or local file path to a real Path."""
    if not url:
        return None
    u = url.strip()
    prefix = f"http://{BACKEND_HOST}:{BACKEND_PORT}"
    if u.startswith(prefix):
        u = u[len(prefix):]
    if u.startswith("/media/"):
        rel = u[len("/media/"):].split("?")[0]
        p = STORAGE_DIR / rel
        if p.exists():
            return p
    if u.startswith("/api/music-quiz/file/"):
        fname = u.split("/api/music-quiz/file/", 1)[1].split("?")[0]
        for cand in (
            ROOT_DIR / "backend" / "generated_media" / "quiz_cache" / fname,
            STORAGE_DIR / "cache" / fname,
        ):
            if cand.exists():
                return cand
    p = Path(u)
    if p.exists():
        return p
    return None


def _file_to_data_uri(path: Path, mime: str) -> str:
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _resolve_cover_uri(url: str, temp_prefix: str) -> str:
    """Return a data URI or file URI for cover art so headless Chromium loads it reliably."""
    if not url:
        return ""
    if url.startswith("data:"):
        return url
    local = _resolve_local_media_path(url)
    if local and local.exists():
        ext = local.suffix.lower()
        mime = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
        return _file_to_data_uri(local, mime)
    if url.startswith("http://") or url.startswith("https://"):
        try:
            with httpx.Client(timeout=8.0, follow_redirects=True) as client:
                r = client.get(url)
                if r.status_code == 200 and len(r.content) > 200:
                    ct = r.headers.get("content-type", "image/jpeg").split(";")[0].strip()
                    if not ct.startswith("image/"):
                        ct = "image/jpeg"
                    return f"data:{ct};base64,{base64.b64encode(r.content).decode('ascii')}"
        except Exception:
            pass
    return ""


def _resolve_audio_file(url: str, track_id: str = "") -> Optional[Path]:
    if url:
        local = _resolve_local_media_path(url)
        if local and local.exists():
            return local
    if track_id:
        for folder in (STORAGE_DIR / "uploads", STORAGE_DIR / "cache"):
            if not folder.exists():
                continue
            for ext in (".mp3", ".wav", ".m4a", ".ogg", ".flac", ".webm"):
                cand = folder / f"{track_id}{ext}"
                if cand.exists():
                    return cand
            for f in folder.glob(f"{track_id}*"):
                if f.suffix.lower() in (".mp3", ".wav", ".m4a", ".ogg", ".flac", ".webm"):
                    return f
    return None


def _emoji_to_hex(emoji_str: str) -> str:
    return "-".join(f"{ord(ch):x}" for ch in emoji_str)


def _ensure_apple_emoji_cached(emoji_str: str) -> Optional[Path]:
    IOS_EMOJIS_DIR.mkdir(parents=True, exist_ok=True)
    hex_full = _emoji_to_hex(emoji_str)
    candidates = [hex_full]
    if "-fe0f" in hex_full:
        candidates.append(hex_full.replace("-fe0f", ""))
    else:
        candidates.append(f"{hex_full}-fe0f")

    for cand in candidates:
        p = IOS_EMOJIS_DIR / f"{cand}.png"
        if p.exists() and p.stat().st_size > 100:
            return p

    try:
        with httpx.Client(timeout=6.0, follow_redirects=True) as client:
            for cand in candidates:
                url = f"https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/{cand}.png"
                r = client.get(url)
                if r.status_code == 200 and len(r.content) > 100:
                    dest = IOS_EMOJIS_DIR / f"{hex_full}.png"
                    dest.write_bytes(r.content)
                    return dest
    except Exception:
        pass
    return None


_EMOJI_CHAR_RE = re.compile(
    r"([\U0001F300-\U0001FAFF\u2600-\u27BF\u2300-\u23FF\u2B50\u2705\u26A1\u2764](?:\uFE0F|\uFE0E)?(?:\u200D[\U0001F300-\U0001FAFF\u2600-\u27BF](?:\uFE0F|\uFE0E)?)*)"
)


def _render_text_with_apple_emojis_html(text: str, emoji_uri_cache: Dict[str, str]) -> str:
    if not text:
        return ""
    out: List[str] = []
    last = 0
    for m in _EMOJI_CHAR_RE.finditer(text):
        if m.start() > last:
            out.append(html.escape(text[last:m.start()]))
        em = m.group(0)
        uri = emoji_uri_cache.get(em)
        if uri is None:
            p = _ensure_apple_emoji_cached(em)
            uri = _file_to_data_uri(p, "image/png") if p else ""
            emoji_uri_cache[em] = uri
        if uri:
            out.append(
                f'<img class="apple-emoji" src="{uri}" alt="{html.escape(em)}" />'
            )
        else:
            out.append(html.escape(em))
        last = m.end()
    if last < len(text):
        out.append(html.escape(text[last:]))
    return "".join(out)


def _load_icon_data_uris() -> Dict[str, str]:
    icons: Dict[str, str] = {}
    if IOS_ICONS_DIR.exists():
        for svg_file in IOS_ICONS_DIR.glob("*.svg"):
            icons[svg_file.stem] = _file_to_data_uri(svg_file, "image/svg+xml")
    return icons


def _font_faces_css() -> str:
    mapping = [
        ("SF Pro Display", 500, "SF-Pro-Display-Medium.otf"),
        ("SF Pro Display", 600, "SF-Pro-Display-Semibold.otf"),
        ("SF Pro Display", 700, "SF-Pro-Display-Bold.otf"),
        ("SF Pro Text", 400, "SF-Pro-Text-Regular.otf"),
        ("SF Pro Text", 500, "SF-Pro-Text-Medium.otf"),
        ("SF Pro Text", 600, "SF-Pro-Text-Semibold.otf"),
    ]
    rules: List[str] = []
    for family, weight, fname in mapping:
        fpath = IOS_FONTS_DIR / fname
        if fpath.exists():
            rules.append(
                f"""
                @font-face {{
                  font-family: '{family}';
                  src: url('{fpath.as_uri()}') format('opentype');
                  font-weight: {weight};
                  font-style: normal;
                  font-display: block;
                }}
                """
            )
    return "\n".join(rules)


def _compute_total_duration_sec(mode: str, cfg: Dict[str, Any]) -> float:
    if mode == "month":
        intro = max(0.0, float(cfg.get("introSec", 0.0)))
        clip = max(0.6, min(5.0, float(cfg.get("clipDurationSec", 1.6))))
        months = cfg.get("months") or []
        count = max(1, min(12, len(months) if months else 12))
        return round(intro + count * clip, 3)
    if mode == "shazam":
        return max(4.0, min(60.0, float(cfg.get("totalDurationSec", 15.0))))
    return max(4.0, min(60.0, float(cfg.get("totalDurationSec", 16.0))))


def _build_scene_html(req: ViralRenderRequest, job_id: str) -> Tuple[str, float]:
    mode = req.mode
    cfg = dict(req.config or {})
    tg_push = req.telegramPush.model_dump() if req.telegramPush else {"enabled": False}
    total_dur = _compute_total_duration_sec(mode, cfg)
    icons = _load_icon_data_uris()
    emoji_cache: Dict[str, str] = {}

    # Pre-resolve cover data URIs and pre-render Apple Emoji HTML strings
    if mode == "month":
        months_in = cfg.get("months") or []
        prepared_months = []
        for idx, m in enumerate(months_in[:12]):
            prepared_months.append(
                {
                    "monthHtml": _render_text_with_apple_emojis_html(str(m.get("month") or f"Месяц {idx + 1}"), emoji_cache),
                    "titleHtml": _render_text_with_apple_emojis_html(str(m.get("title") or "Untitled Track"), emoji_cache),
                    "artistHtml": _render_text_with_apple_emojis_html(str(m.get("artist") or "Artist"), emoji_cache),
                    "coverUri": _resolve_cover_uri(str(m.get("coverUrl") or ""), f"{job_id}_m{idx}"),
                    "startSec": float(m.get("startSec") or 0.0),
                }
            )
        scene_data: Dict[str, Any] = {
            "mode": "month",
            "totalDurationSec": total_dur,
            "statusTime": str(cfg.get("statusTime") or "03:17"),
            "topTitleHtml": _render_text_with_apple_emojis_html(
                str(cfg.get("topTitle") or "Какая ты песня по месяцу рождения?"), emoji_cache
            ),
            "introSec": max(0.0, float(cfg.get("introSec", 0.0))),
            "clipDurationSec": max(0.6, min(5.0, float(cfg.get("clipDurationSec", 1.6)))),
            "months": prepared_months,
        }
    elif mode == "shazam":
        scene_data = {
            "mode": "shazam",
            "totalDurationSec": total_dur,
            "statusTime": str(cfg.get("statusTime") or "03:17"),
            "revealTimeSec": max(0.8, min(total_dur - 1.0, float(cfg.get("revealTimeSec", 2.8)))),
            "listeningTextHtml": _render_text_with_apple_emojis_html(str(cfg.get("listeningText") or "Слушаю..."), emoji_cache),
            "subLabelHtml": _render_text_with_apple_emojis_html(
                str(cfg.get("subLabel") or "Убедитесь, что устройство слышит песню"), emoji_cache
            ),
            "showSubLabel": bool(cfg.get("showSubLabel", True)),
            "titleHtml": _render_text_with_apple_emojis_html(str(cfg.get("title") or "Midnight Pulse"), emoji_cache),
            "artistHtml": _render_text_with_apple_emojis_html(str(cfg.get("artist") or "OBHOD Sound"), emoji_cache),
            "coverUri": _resolve_cover_uri(str(cfg.get("coverUrl") or ""), f"{job_id}_shazam"),
            "startSec": float(cfg.get("startSec") or 0.0),
        }
    else:
        scene_data = {
            "mode": "dnd",
            "totalDurationSec": total_dur,
            "statusTime": str(cfg.get("statusTime") or "03:00"),
            "dndTitleHtml": _render_text_with_apple_emojis_html(str(cfg.get("dndTitle") or "Не беспокоить"), emoji_cache),
            "dndSubLabelHtml": _render_text_with_apple_emojis_html(str(cfg.get("dndSubLabel") or "Вкл."), emoji_cache),
            "dndTriggerSec": max(0.2, float(cfg.get("dndTriggerSec", 1.2))),
            "rampStartSec": max(0.4, float(cfg.get("rampStartSec", 1.8))),
            "rampEndSec": max(1.0, float(cfg.get("rampEndSec", 4.8))),
            "startVolumePct": max(5.0, min(95.0, float(cfg.get("startVolumePct", 30.0)))),
            "targetVolumePct": max(10.0, min(100.0, float(cfg.get("targetVolumePct", 100.0)))),
            "targetDimPct": max(10.0, min(62.0, float(cfg.get("targetDimPct", 45.0)))),
            "titleHtml": _render_text_with_apple_emojis_html(str(cfg.get("title") or "Night Drive"), emoji_cache),
            "artistHtml": _render_text_with_apple_emojis_html(str(cfg.get("artist") or "OBHOD Sound"), emoji_cache),
            "coverUri": _resolve_cover_uri(str(cfg.get("coverUrl") or ""), f"{job_id}_dnd"),
            "startSec": float(cfg.get("startSec") or 0.0),
        }

    push_data = {
        "enabled": bool(tg_push.get("enabled", False)),
        "senderHtml": _render_text_with_apple_emojis_html(str(tg_push.get("sender") or "OBHOD SPACE"), emoji_cache),
        "messageHtml": _render_text_with_apple_emojis_html(str(tg_push.get("message") or "⚡ Собрано в OBHOD SPACE"), emoji_cache),
        "timeHtml": _render_text_with_apple_emojis_html(str(tg_push.get("timeLabel") or "сейчас"), emoji_cache),
        "triggerSec": max(0.0, float(tg_push.get("triggerSec", 4.5))),
        "durationSec": max(1.0, float(tg_push.get("durationSec", 3.8))),
    }

    payload_json = json.dumps({"scene": scene_data, "push": push_data, "icons": icons}, ensure_ascii=False)

    doc_html = f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=360, height=640, initial-scale=1.0" />
<style>
{_font_faces_css()}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: 360px;
  height: 640px;
  overflow: hidden;
  background: #06070B;
  color: #FFFFFF;
  font-family: 'SF Pro Text', 'SF Pro Display', -apple-system, 'Inter', sans-serif;
  -webkit-font-smoothing: antialiased;
  text-rendering: geometricPrecision;
}}
.apple-emoji {{
  width: 1.15em;
  height: 1.15em;
  vertical-align: -0.2em;
  display: inline-block;
  object-fit: contain;
  margin: 0 0.04em;
}}
.stage {{
  position: relative;
  width: 360px;
  height: 640px;
  overflow: hidden;
  background: #08090D;
}}
.backdrop-wrap {{
  position: absolute;
  inset: -40px;
  overflow: hidden;
  z-index: 0;
}}
.backdrop-img {{
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(55px) saturate(140%) brightness(0.42);
  transform: scale(1.25);
}}
.backdrop-fallback {{
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at 30% 25%, #272c45 0%, #10121a 55%, #06070a 100%);
}}
.backdrop-vignette {{
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 42%, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.58) 100%);
  z-index: 1;
}}

/* Status Bar + Dynamic Island (exact 44px height) */
.status-bar {{
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 44px;
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  z-index: 30;
}}
.status-time {{
  font-family: 'SF Pro Text', -apple-system, sans-serif;
  font-weight: 600;
  font-size: 13.5px;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  color: #FFFFFF;
  width: 64px;
}}
.dynamic-island {{
  position: absolute;
  left: 50%;
  top: 8px;
  transform: translate3d(-50%, 0, 0);
  width: 96px;
  height: 28px;
  border-radius: 999px;
  background: #000000;
  box-shadow: 0 2px 10px rgba(0,0,0,0.6), inset 0 0.5px 0 rgba(255,255,255,0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
}}
.island-camera {{
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #1d2842 0%, #090b12 75%);
}}
.island-bars {{
  display: flex;
  align-items: center;
  gap: 2px;
  height: 12px;
  opacity: 0;
}}
.island-bar {{
  width: 2px;
  border-radius: 2px;
  background: #38BDF8;
  height: 4px;
}}
.status-right {{
  display: flex;
  align-items: center;
  gap: 5px;
}}
.status-5g {{
  font-family: 'SF Pro Text', sans-serif;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: #FFFFFF;
}}

/* Clean Unbranded Mobile Player Card */
.player-card {{
  width: 312px;
  border-radius: 24px;
  padding: 18px;
  background: rgba(28, 28, 30, 0.72);
  backdrop-filter: blur(28px) saturate(180%);
  -webkit-backdrop-filter: blur(28px) saturate(180%);
  border: 0.5px solid rgba(255, 255, 255, 0.16);
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.22), 0 18px 40px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 14px;
  will-change: transform, opacity;
}}
.cover-box {{
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 16px;
  overflow: hidden;
  background: linear-gradient(145deg, #252734, #14151c);
  box-shadow: 0 14px 32px rgba(0,0,0,0.48);
  position: relative;
}}
.cover-box img {{
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}}
.track-meta {{
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0 2px;
}}
.track-title {{
  font-family: 'SF Pro Display', 'SF Pro Text', sans-serif;
  font-weight: 700;
  font-size: 18px;
  line-height: 1.2;
  letter-spacing: -0.02em;
  color: #FFFFFF;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}}
.track-artist {{
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 500;
  font-size: 14px;
  line-height: 1.25;
  letter-spacing: -0.01em;
  color: rgba(255, 255, 255, 0.68);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}}
.scrubber-wrap {{
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0 2px;
}}
.scrubber-track {{
  width: 100%;
  height: 3.5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  overflow: hidden;
}}
.scrubber-fill {{
  height: 100%;
  width: 30%;
  border-radius: 999px;
  background: #FFFFFF;
}}
.scrubber-times {{
  display: flex;
  justify-content: space-between;
  font-family: 'SF Pro Text', sans-serif;
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.48);
}}
.controls-row {{
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 36px;
  padding: 2px 0;
}}

/* Mode 1: Month Roulette */
.month-layer {{
  position: absolute;
  inset: 0;
  padding: 58px 24px 28px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  z-index: 10;
}}
.month-top-title {{
  font-family: 'SF Pro Display', sans-serif;
  font-weight: 700;
  font-size: 20px;
  line-height: 1.22;
  letter-spacing: -0.02em;
  text-align: center;
  color: #FFFFFF;
  text-shadow: 0 4px 18px rgba(0, 0, 0, 0.65);
  max-width: 312px;
}}
.month-pill {{
  padding: 7px 18px;
  border-radius: 999px;
  background: rgba(28, 28, 30, 0.72);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  border: 0.5px solid rgba(255, 255, 255, 0.22);
  box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.28), 0 10px 26px rgba(0,0,0,0.4);
  font-family: 'SF Pro Display', sans-serif;
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #FFFFFF;
  will-change: transform, opacity;
}}

/* Mode 2: Shazam POV */
.shazam-layer {{
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  z-index: 12;
  will-change: transform, opacity;
}}
.shazam-orb-wrap {{
  position: relative;
  width: 144px;
  height: 144px;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.sonar-ring {{
  position: absolute;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  border: 1.5px solid rgba(56, 174, 255, 0.55);
  background: radial-gradient(circle, rgba(0, 136, 255, 0.14) 0%, rgba(0, 136, 255, 0.02) 70%);
  will-change: transform, opacity;
}}
.shazam-btn {{
  position: relative;
  z-index: 2;
  width: 112px;
  height: 112px;
  border-radius: 50%;
  box-shadow: 0 16px 42px rgba(0, 110, 255, 0.45), inset 0 1px 1px rgba(255,255,255,0.35);
  will-change: transform;
}}
.shazam-label {{
  margin-top: 30px;
  font-family: 'SF Pro Display', sans-serif;
  font-weight: 600;
  font-size: 20px;
  letter-spacing: -0.02em;
  color: #FFFFFF;
}}
.shazam-sub {{
  margin-top: 8px;
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 400;
  font-size: 12.5px;
  letter-spacing: -0.01em;
  color: rgba(255,255,255,0.58);
  text-align: center;
  max-width: 260px;
  line-height: 1.35;
}}
.center-card-layer {{
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 56px 24px 28px 24px;
  z-index: 10;
  will-change: transform, opacity;
}}

/* Mode 3: Do Not Disturb + Control Center Sliders */
.dnd-dim-overlay {{
  position: absolute;
  inset: 0;
  background: #000000;
  opacity: 0;
  pointer-events: none;
  z-index: 16;
}}
.dnd-pill {{
  position: absolute;
  top: 52px;
  left: 50%;
  transform: translate3d(-50%, -90px, 0);
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(28, 28, 30, 0.84);
  backdrop-filter: blur(28px) saturate(180%);
  -webkit-backdrop-filter: blur(28px) saturate(180%);
  border: 0.5px solid rgba(255, 255, 255, 0.18);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.5), inset 0 0.5px 0 rgba(255,255,255,0.22);
  display: flex;
  align-items: center;
  gap: 8px;
  z-index: 22;
  white-space: nowrap;
  will-change: transform, opacity;
}}
.dnd-pill-title {{
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 600;
  font-size: 13px;
  letter-spacing: -0.01em;
  color: #FFFFFF;
}}
.dnd-pill-sub {{
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 500;
  font-size: 12px;
  color: #8E8CF7;
}}
.cc-sliders-wrap {{
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 22px;
  z-index: 24;
  pointer-events: none;
  opacity: 0;
  will-change: transform, opacity;
}}
.cc-slider {{
  position: relative;
  width: 68px;
  height: 176px;
  border-radius: 22px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(28px) saturate(180%);
  -webkit-backdrop-filter: blur(28px) saturate(180%);
  border: 0.5px solid rgba(255, 255, 255, 0.22);
  box-shadow: 0 20px 44px rgba(0, 0, 0, 0.52);
}}
.cc-slider-fill {{
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 50%;
  background: #FFFFFF;
}}
.cc-slider-icon {{
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  width: 24px;
  height: 24px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
}}

/* Native iOS Telegram Push Notification Banner */
.tg-push {{
  position: absolute;
  top: 52px;
  left: 12px;
  right: 12px;
  border-radius: 22px;
  padding: 12px 14px;
  background: rgba(36, 36, 38, 0.84);
  backdrop-filter: blur(30px) saturate(190%);
  -webkit-backdrop-filter: blur(30px) saturate(190%);
  border: 0.5px solid rgba(255, 255, 255, 0.18);
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.22), 0 18px 42px rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  gap: 11px;
  z-index: 40;
  transform: translate3d(0, -140%, 0);
  opacity: 0;
  will-change: transform, opacity;
}}
.tg-push-icon {{
  width: 38px;
  height: 38px;
  border-radius: 9px;
  flex-shrink: 0;
  display: block;
}}
.tg-push-body {{
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}}
.tg-push-top {{
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}}
.tg-push-sender {{
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 600;
  font-size: 14px;
  letter-spacing: -0.015em;
  color: #FFFFFF;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}}
.tg-push-time {{
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 400;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
  flex-shrink: 0;
}}
.tg-push-msg {{
  font-family: 'SF Pro Text', sans-serif;
  font-weight: 400;
  font-size: 13.5px;
  line-height: 1.28;
  letter-spacing: -0.01em;
  color: rgba(255, 255, 255, 0.92);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}}

/* Home Indicator */
.home-indicator {{
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  width: 120px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.35);
  z-index: 50;
}}
</style>
</head>
<body>
<div class="stage" id="stage">
  <div class="backdrop-wrap" id="backdrop-wrap">
    <div class="backdrop-fallback" id="backdrop-fallback"></div>
    <img class="backdrop-img" id="backdrop-img" style="display:none;" alt="" />
  </div>
  <div class="backdrop-vignette"></div>

  <!-- iOS Status Bar + Dynamic Island -->
  <div class="status-bar">
    <div class="status-time" id="status-time">03:17</div>
    <div class="dynamic-island">
      <div class="island-camera"></div>
      <div class="island-bars" id="island-bars">
        <div class="island-bar" id="ib0"></div>
        <div class="island-bar" id="ib1"></div>
        <div class="island-bar" id="ib2"></div>
        <div class="island-bar" id="ib3"></div>
      </div>
    </div>
    <div class="status-right">
      <img id="ic-signal" style="width:15px;height:10px;" alt="" />
      <span class="status-5g">5G</span>
      <img id="ic-wifi" style="width:14px;height:10px;" alt="" />
      <img id="ic-battery" style="width:23px;height:11px;" alt="" />
    </div>
  </div>

  <!-- Mode 1: Month Roulette -->
  <div class="month-layer" id="month-layer" style="display:none;">
    <div class="month-top-title" id="month-top-title"></div>
    <div class="month-pill" id="month-pill">ЯНВАРЬ</div>
    <div class="player-card" id="month-card">
      <div class="cover-box"><img id="month-cover" style="display:none;" alt="" /></div>
      <div class="track-meta">
        <div class="track-title" id="month-title"></div>
        <div class="track-artist" id="month-artist"></div>
      </div>
      <div class="scrubber-wrap">
        <div class="scrubber-track"><div class="scrubber-fill" id="month-scrub"></div></div>
        <div class="scrubber-times"><span id="month-t0">0:42</span><span id="month-t1">-2:18</span></div>
      </div>
      <div class="controls-row">
        <img class="ic-prev" style="width:22px;height:18px;opacity:0.9;" alt="" />
        <img class="ic-pause" style="width:24px;height:24px;" alt="" />
        <img class="ic-next" style="width:22px;height:18px;opacity:0.9;" alt="" />
      </div>
    </div>
  </div>

  <!-- Mode 2: Shazam Listening Overlay -->
  <div class="shazam-layer" id="shazam-layer" style="display:none;">
    <div class="shazam-orb-wrap">
      <div class="sonar-ring" id="sonar-0"></div>
      <div class="sonar-ring" id="sonar-1"></div>
      <div class="sonar-ring" id="sonar-2"></div>
      <img class="shazam-btn" id="shazam-btn" alt="" />
    </div>
    <div class="shazam-label" id="shazam-label"></div>
    <div class="shazam-sub" id="shazam-sub"></div>
  </div>

  <!-- Shared Center Mobile Player Card (Shazam Phase 2 & DND) -->
  <div class="center-card-layer" id="center-card-layer" style="display:none;">
    <div class="player-card" id="center-card">
      <div class="cover-box"><img id="center-cover" style="display:none;" alt="" /></div>
      <div class="track-meta">
        <div class="track-title" id="center-title"></div>
        <div class="track-artist" id="center-artist"></div>
      </div>
      <div class="scrubber-wrap">
        <div class="scrubber-track"><div class="scrubber-fill" id="center-scrub"></div></div>
        <div class="scrubber-times"><span id="center-t0">0:38</span><span id="center-t1">-2:24</span></div>
      </div>
      <div class="controls-row">
        <img class="ic-prev" style="width:22px;height:18px;opacity:0.9;" alt="" />
        <img class="ic-pause" style="width:24px;height:24px;" alt="" />
        <img class="ic-next" style="width:22px;height:18px;opacity:0.9;" alt="" />
      </div>
    </div>
  </div>

  <!-- Mode 3: DND Dimming Overlay + Focus Pill + Control Center Sliders -->
  <div class="dnd-dim-overlay" id="dnd-dim"></div>
  <div class="dnd-pill" id="dnd-pill" style="display:none;">
    <img id="ic-dnd-moon" style="width:16px;height:16px;" alt="" />
    <span class="dnd-pill-title" id="dnd-pill-title"></span>
    <span style="color:rgba(255,255,255,0.35);">•</span>
    <span class="dnd-pill-sub" id="dnd-pill-sub"></span>
  </div>
  <div class="cc-sliders-wrap" id="cc-sliders" style="display:none;">
    <div class="cc-slider">
      <div class="cc-slider-fill" id="cc-bright-fill"></div>
      <div class="cc-slider-icon" id="cc-bright-icon"></div>
    </div>
    <div class="cc-slider">
      <div class="cc-slider-fill" id="cc-vol-fill"></div>
      <div class="cc-slider-icon" id="cc-vol-icon"></div>
    </div>
  </div>

  <!-- Native iOS Telegram Push Notification -->
  <div class="tg-push" id="tg-push" style="display:none;">
    <img class="tg-push-icon" id="tg-push-icon" alt="" />
    <div class="tg-push-body">
      <div class="tg-push-top">
        <div class="tg-push-sender" id="tg-push-sender"></div>
        <div class="tg-push-time" id="tg-push-time"></div>
      </div>
      <div class="tg-push-msg" id="tg-push-msg"></div>
    </div>
  </div>

  <div class="home-indicator"></div>
</div>

<script>
const DATA = {payload_json};
const S = DATA.scene;
const P = DATA.push;
const IC = DATA.icons;

function clamp01(v) {{ return Math.max(0, Math.min(1, v)); }}
function cubicBezier(t, p1x, p1y, p2x, p2y) {{
  const x = clamp01(t);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const sx = u => (((1 - 3*p2x + 3*p1x)*u + (3*p2x - 6*p1x))*u + 3*p1x)*u;
  const sy = u => (((1 - 3*p2y + 3*p1y)*u + (3*p2y - 6*p1y))*u + 3*p1y)*u;
  let lo = 0, hi = 1, u = x;
  for (let i = 0; i < 12; i++) {{
    u = (lo + hi) * 0.5;
    if (sx(u) < x) lo = u; else hi = u;
  }}
  return sy(u);
}}
function easeOut(t) {{ return cubicBezier(t, 0.22, 1, 0.36, 1); }}
function easeSheet(t) {{ return cubicBezier(t, 0.32, 0.72, 0, 1); }}
function spring(tSec, stiffness = 280, damping = 24) {{
  if (tSec <= 0) return 0;
  if (tSec > 2.5) return 1;
  const w0 = Math.sqrt(stiffness);
  const zeta = damping / (2 * w0);
  if (zeta < 1) {{
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-zeta * w0 * tSec);
    return 1 - e * (Math.cos(wd * tSec) + (zeta * w0 / wd) * Math.sin(wd * tSec));
  }}
  const e = Math.exp(-w0 * tSec);
  return 1 - e * (1 + w0 * tSec);
}}
function fmtTime(sec) {{
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}}

// Hydrate static icons & texts
document.getElementById('status-time').textContent = S.statusTime || '03:17';
document.getElementById('ic-signal').src = IC.signal || '';
document.getElementById('ic-wifi').src = IC.wifi || '';
document.getElementById('ic-battery').src = IC.battery || '';
document.querySelectorAll('.ic-prev').forEach(el => el.src = IC.prev || '');
document.querySelectorAll('.ic-pause').forEach(el => el.src = IC.pause || '');
document.querySelectorAll('.ic-next').forEach(el => el.src = IC.next || '');

if (P.enabled) {{
  const pushEl = document.getElementById('tg-push');
  pushEl.style.display = 'flex';
  document.getElementById('tg-push-icon').src = IC.telegram || '';
  document.getElementById('tg-push-sender').innerHTML = P.senderHtml;
  document.getElementById('tg-push-time').innerHTML = P.timeHtml;
  document.getElementById('tg-push-msg').innerHTML = P.messageHtml;
}}

const bgImg = document.getElementById('backdrop-img');
const bgFallback = document.getElementById('backdrop-fallback');
function setBackdrop(uri, opacity = 1) {{
  if (uri) {{
    if (bgImg.src !== uri) bgImg.src = uri;
    bgImg.style.display = 'block';
    bgImg.style.opacity = String(opacity);
    bgFallback.style.display = 'none';
  }} else {{
    bgImg.style.display = 'none';
    bgFallback.style.display = 'block';
  }}
}}

// Inline crisp SVG helpers for sliders (so color dynamically switches dark/light over white fill)
const SUN_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.6" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="2.2" x2="12" y2="4.6"/><line x1="12" y1="19.4" x2="12" y2="21.8"/><line x1="2.2" y1="12" x2="4.6" y2="12"/><line x1="19.4" y1="12" x2="21.8" y2="12"/><line x1="5.07" y1="5.07" x2="6.77" y2="6.77"/><line x1="17.23" y1="17.23" x2="18.93" y2="18.93"/><line x1="18.93" y1="5.07" x2="17.23" y2="6.77"/><line x1="6.77" y1="17.23" x2="5.07" y2="18.93"/></g></svg>`;
const SPK_SVG = `<svg width="24" height="20" viewBox="0 0 28 24" fill="none"><path d="M2.5 9.2H6.4L11.8 4.4C12.5 3.8 13.5 4.3 13.5 5.2V18.8C13.5 19.7 12.5 20.2 11.8 19.6L6.4 14.8H2.5C1.7 14.8 1 14.1 1 13.3V10.7C1 9.9 1.7 9.2 2.5 9.2Z" fill="currentColor"/><path d="M16.8 8.6C18.1 9.6 18.8 10.7 18.8 12C18.8 13.3 18.1 14.4 16.8 15.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M19.6 6.1C21.6 7.7 22.7 9.7 22.7 12C22.7 14.3 21.6 16.3 19.6 17.9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M22.4 3.7C25.1 5.9 26.6 8.7 26.6 12C26.6 15.3 25.1 18.1 22.4 20.3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`;

if (S.mode === 'month') {{
  document.getElementById('month-layer').style.display = 'flex';
  document.getElementById('month-top-title').innerHTML = S.topTitleHtml;
}} else if (S.mode === 'shazam') {{
  document.getElementById('shazam-layer').style.display = 'flex';
  document.getElementById('center-card-layer').style.display = 'flex';
  document.getElementById('shazam-btn').src = IC.shazam || '';
  document.getElementById('shazam-label').innerHTML = S.listeningTextHtml;
  const subEl = document.getElementById('shazam-sub');
  subEl.innerHTML = S.subLabelHtml;
  subEl.style.display = S.showSubLabel ? 'block' : 'none';
  document.getElementById('center-title').innerHTML = S.titleHtml;
  document.getElementById('center-artist').innerHTML = S.artistHtml;
  if (S.coverUri) {{
    const c = document.getElementById('center-cover');
    c.src = S.coverUri;
    c.style.display = 'block';
  }}
}} else if (S.mode === 'dnd') {{
  document.getElementById('center-card-layer').style.display = 'flex';
  document.getElementById('dnd-pill').style.display = 'flex';
  document.getElementById('cc-sliders').style.display = 'flex';
  document.getElementById('ic-dnd-moon').src = IC['dnd-moon'] || '';
  document.getElementById('dnd-pill-title').innerHTML = S.dndTitleHtml;
  document.getElementById('dnd-pill-sub').innerHTML = S.dndSubLabelHtml;
  document.getElementById('cc-bright-icon').innerHTML = SUN_SVG;
  document.getElementById('cc-vol-icon').innerHTML = SPK_SVG;
  document.getElementById('center-title').innerHTML = S.titleHtml;
  document.getElementById('center-artist').innerHTML = S.artistHtml;
  if (S.coverUri) {{
    const c = document.getElementById('center-cover');
    c.src = S.coverUri;
    c.style.display = 'block';
  }}
  setBackdrop(S.coverUri, 1);
}}

let lastMonthIdx = -1;

window.renderFrameAtTime = function(t) {{
  // 1. Mode choreography
  if (S.mode === 'month') {{
    const intro = S.introSec || 0;
    const clip = S.clipDurationSec || 1.6;
    const months = S.months || [];
    const pillEl = document.getElementById('month-pill');
    const cardEl = document.getElementById('month-card');
    const titleEl = document.getElementById('month-top-title');

    if (t < intro) {{
      const p = easeOut(t / Math.max(0.25, intro * 0.45));
      titleEl.style.transform = `translate3d(0, ${{180 * (1 - p * 0.15)}}px, 0) scale(${{1.15}})`;
      pillEl.style.opacity = '0';
      cardEl.style.opacity = '0';
      setBackdrop(months[0]?.coverUri || '', 0.65);
    }} else {{
      const rel = t - intro;
      const idx = Math.min(Math.max(0, months.length - 1), Math.floor(rel / clip));
      const localT = rel - idx * clip;
      const item = months[idx] || {{ monthHtml: 'ЯНВАРЬ', titleHtml: 'Track', artistHtml: 'Artist', coverUri: '', startSec: 0 }};

      titleEl.style.transform = 'translate3d(0, 0, 0) scale(1)';
      if (idx !== lastMonthIdx) {{
        lastMonthIdx = idx;
        pillEl.innerHTML = item.monthHtml;
        document.getElementById('month-title').innerHTML = item.titleHtml;
        document.getElementById('month-artist').innerHTML = item.artistHtml;
        const cImg = document.getElementById('month-cover');
        if (item.coverUri) {{ cImg.src = item.coverUri; cImg.style.display = 'block'; }}
        else {{ cImg.style.display = 'none'; }}
        setBackdrop(item.coverUri, 1);
      }}

      const pillSpring = spring(localT, 340, 22);
      pillEl.style.opacity = String(clamp01(localT / 0.12));
      pillEl.style.transform = `translate3d(0, ${{(1 - pillSpring) * -10}}px, 0) scale(${{0.86 + 0.14 * pillSpring}})`;

      const cardEase = easeOut(localT / Math.min(0.45, clip));
      const zoom = 1.04 - 0.04 * cardEase;
      cardEl.style.opacity = String(clamp01(localT / 0.1));
      cardEl.style.transform = `translate3d(0, 0, 0) scale(${{zoom.toFixed(4)}})`;

      const pct = 20 + ((localT / clip) * 55);
      document.getElementById('month-scrub').style.width = `${{pct.toFixed(2)}}%`;
      const curS = (item.startSec || 0) + localT;
      document.getElementById('month-t0').textContent = fmtTime(curS);
      document.getElementById('month-t1').textContent = '-' + fmtTime(Math.max(5, 190 - curS));
    }}
  }} else if (S.mode === 'shazam') {{
    const rev = S.revealTimeSec;
    const shazamEl = document.getElementById('shazam-layer');
    const cardLayer = document.getElementById('center-card-layer');
    const cardEl = document.getElementById('center-card');
    const btnEl = document.getElementById('shazam-btn');
    const barsEl = document.getElementById('island-bars');

    if (t < rev) {{
      // Phase 1: Listening
      setBackdrop(S.coverUri, 0.25);
      const breathe = 1.0 + 0.035 * (1 - Math.cos(t * 2.8));
      btnEl.style.transform = `translate3d(0,0,0) scale(${{breathe.toFixed(4)}})`;
      for (let i = 0; i < 3; i++) {{
        const ring = document.getElementById('sonar-' + i);
        const phase = ((t * 0.58) + i / 3) % 1;
        const sc = 0.96 + phase * 1.45;
        const op = (1 - phase) * (1 - phase) * 0.72;
        ring.style.transform = `translate3d(0,0,0) scale(${{sc.toFixed(4)}})`;
        ring.style.opacity = op.toFixed(3);
      }}
      shazamEl.style.opacity = '1';
      shazamEl.style.transform = 'translate3d(0,0,0) scale(1)';
      cardLayer.style.opacity = '0';
      cardLayer.style.transform = 'translate3d(0, 28px, 0) scale(0.86)';

      barsEl.style.opacity = '1';
      for (let b = 0; b < 4; b++) {{
        const h = 3 + Math.abs(Math.sin(t * 9.5 + b * 1.4)) * 9;
        document.getElementById('ib' + b).style.height = h.toFixed(1) + 'px';
      }}
    }} else {{
      // Phase 2: Spring Reveal
      const dt = t - rev;
      const orbOut = easeOut(dt / 0.34);
      shazamEl.style.opacity = String(Math.max(0, 1 - orbOut * 1.3));
      shazamEl.style.transform = `translate3d(0,0,0) scale(${{(1 - orbOut * 0.32).toFixed(4)}})`;
      barsEl.style.opacity = String(Math.max(0, 1 - orbOut * 2));

      const sp = spring(dt, 260, 22);
      const cardOp = clamp01(dt / 0.22);
      cardLayer.style.opacity = cardOp.toFixed(3);
      cardLayer.style.transform = `translate3d(0, ${{(1 - sp) * 32}}px, 0) scale(${{(0.84 + 0.16 * sp).toFixed(4)}})`;
      cardEl.style.transform = 'translate3d(0,0,0)';
      setBackdrop(S.coverUri, 0.25 + 0.75 * easeOut(dt / 0.5));

      const playPct = 15 + ((t / S.totalDurationSec) * 65);
      document.getElementById('center-scrub').style.width = `${{playPct.toFixed(2)}}%`;
      const curS = (S.startSec || 0) + t;
      document.getElementById('center-t0').textContent = fmtTime(curS);
      document.getElementById('center-t1').textContent = '-' + fmtTime(Math.max(5, 195 - curS));
    }}
  }} else if (S.mode === 'dnd') {{
    const cardLayer = document.getElementById('center-card-layer');
    const pillEl = document.getElementById('dnd-pill');
    const slidersEl = document.getElementById('cc-sliders');
    const dimEl = document.getElementById('dnd-dim');

    cardLayer.style.opacity = '1';
    cardLayer.style.transform = 'translate3d(0,0,0) scale(1)';

    const playPct = 18 + ((t / S.totalDurationSec) * 62);
    document.getElementById('center-scrub').style.width = `${{playPct.toFixed(2)}}%`;
    const curS = (S.startSec || 0) + t;
    document.getElementById('center-t0').textContent = fmtTime(curS);
    document.getElementById('center-t1').textContent = '-' + fmtTime(Math.max(5, 195 - curS));

    // Step 1: Do Not Disturb Pill springs down at dndTriggerSec
    const dndDt = t - S.dndTriggerSec;
    if (dndDt < 0) {{
      pillEl.style.opacity = '0';
      pillEl.style.transform = 'translate3d(-50%, -64px, 0) scale(0.88)';
    }} else {{
      const sp = spring(dndDt, 270, 23);
      pillEl.style.opacity = String(clamp01(dndDt / 0.18));
      pillEl.style.transform = `translate3d(-50%, ${{(1 - sp) * -56}}px, 0) scale(${{(0.9 + 0.1 * sp).toFixed(4)}})`;
    }}

    // Step 2: Control Center Sliders glide in, ramp brightness down & volume up, then glide out
    const rs = S.rampStartSec;
    const re = Math.max(rs + 0.4, S.rampEndSec);
    const enterStart = Math.max(0, rs - 0.42);
    const exitStart = re + 0.85;
    const exitEnd = exitStart + 0.42;

    let sliderVis = 0;
    let sliderScale = 0.9;
    let sliderY = 18;
    if (t >= enterStart && t < exitEnd) {{
      if (t < rs) {{
        const p = easeSheet((t - enterStart) / Math.max(0.01, rs - enterStart));
        sliderVis = p;
        sliderScale = 0.9 + 0.1 * p;
        sliderY = (1 - p) * 18;
      }} else if (t <= exitStart) {{
        sliderVis = 1;
        sliderScale = 1;
        sliderY = 0;
      }} else {{
        const p = easeSheet((t - exitStart) / Math.max(0.01, exitEnd - exitStart));
        sliderVis = 1 - p;
        sliderScale = 1 - 0.08 * p;
        sliderY = p * 14;
      }}
    }}
    slidersEl.style.opacity = sliderVis.toFixed(3);
    slidersEl.style.transform = `translate3d(0, ${{sliderY.toFixed(2)}}px, 0) scale(${{sliderScale.toFixed(4)}})`;

    const rampP = t <= rs ? 0 : (t >= re ? 1 : easeOut((t - rs) / (re - rs)));
    const brightPct = 85 - 50 * rampP; // 85% -> 35%
    const volPct = S.startVolumePct + (S.targetVolumePct - S.startVolumePct) * rampP;

    document.getElementById('cc-bright-fill').style.height = `${{brightPct.toFixed(2)}}%`;
    document.getElementById('cc-vol-fill').style.height = `${{volPct.toFixed(2)}}%`;
    document.getElementById('cc-bright-icon').style.color = brightPct > 24 ? '#1C1C1E' : '#FFFFFF';
    document.getElementById('cc-vol-icon').style.color = volPct > 24 ? '#1C1C1E' : '#FFFFFF';

    const dimAlpha = (S.targetDimPct / 100.0) * rampP;
    dimEl.style.opacity = dimAlpha.toFixed(3);
  }}

  // 2. Native iOS Telegram Push Notification Overlay (runs across all modes)
  if (P.enabled) {{
    const pushEl = document.getElementById('tg-push');
    const tIn = P.triggerSec;
    const tOut = tIn + P.durationSec;
    if (t < tIn || t > tOut + 0.4) {{
      pushEl.style.opacity = '0';
      pushEl.style.transform = 'translate3d(0, -140%, 0)';
    }} else if (t < tIn + 0.45) {{
      const dt = t - tIn;
      const sp = spring(dt, 290, 22); // crisp Apple spring overshoot
      pushEl.style.opacity = String(clamp01(dt / 0.14));
      pushEl.style.transform = `translate3d(0, ${{((1 - sp) * -135).toFixed(2)}}%, 0)`;
    }} else if (t <= tOut) {{
      pushEl.style.opacity = '1';
      pushEl.style.transform = 'translate3d(0, 0, 0)';
    }} else {{
      const p = easeSheet((t - tOut) / 0.35);
      pushEl.style.opacity = String(Math.max(0, 1 - p));
      pushEl.style.transform = `translate3d(0, ${{(p * -135).toFixed(2)}}%, 0)`;
    }}
  }}
}};

// Initialize at t=0
window.renderFrameAtTime(0);
</script>
</body>
</html>"""

    return doc_html, total_dur


def _prepare_audio_track(req: ViralRenderRequest, total_dur: float, job_id: str) -> Optional[Path]:
    """Build exact DSP-processed WAV/AAC audio track matching the video timeline to the millisecond."""
    mode = req.mode
    cfg = req.config or {}
    out_audio = TEMP_DIR / f"viral_audio_{job_id}.m4a"

    def _make_silence(dur: float) -> Optional[Path]:
        r = subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=stereo",
                "-t", f"{dur:.3f}",
                "-c:a", "aac", "-b:a", "192k",
                str(out_audio),
            ],
            capture_output=True,
        )
        return out_audio if r.returncode == 0 and out_audio.exists() else None

    if mode == "shazam":
        src = _resolve_audio_file(str(cfg.get("audioUrl") or ""), str(cfg.get("trackId") or ""))
        if not src:
            return _make_silence(total_dur)
        start_s = max(0.0, float(cfg.get("startSec") or 0.0))
        rev = max(0.5, min(total_dur - 0.5, float(cfg.get("revealTimeSec", 2.8))))
        preset = str(cfg.get("mufflePreset") or "car").lower()
        lp_freq, vol_muf = (950, 0.80) if preset == "light" else ((420, 0.62) if preset == "heavy" else (650, 0.72))
        fade_out_st = max(0.0, total_dur - 0.6)
        xf = 0.06

        # Exact 2-segment split + 0.06s anti-click crossfade from muffled lowpass to 100% clean
        filter_complex = (
            f"[0:a]atrim=start={start_s:.3f}:duration={total_dur:.3f},asetpts=PTS-STARTPTS,asplit=2[a1][a2];"
            f"[a1]atrim=0:{rev + xf:.3f},asetpts=PTS-STARTPTS,highpass=f=120,lowpass=f={lp_freq},volume={vol_muf}[muf];"
            f"[a2]atrim={rev:.3f}:{total_dur:.3f},asetpts=PTS-STARTPTS[clean];"
            f"[muf][clean]acrossfade=d={xf:.3f}:c1=tri:c2=tri,afade=t=out:st={fade_out_st:.3f}:d=0.6[out]"
        )
        r = subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(src),
                "-filter_complex", filter_complex,
                "-map", "[out]",
                "-t", f"{total_dur:.3f}",
                "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
                str(out_audio),
            ],
            capture_output=True,
        )
        return out_audio if r.returncode == 0 and out_audio.exists() else _make_silence(total_dur)

    if mode == "dnd":
        src = _resolve_audio_file(str(cfg.get("audioUrl") or ""), str(cfg.get("trackId") or ""))
        if not src:
            return _make_silence(total_dur)
        start_s = max(0.0, float(cfg.get("startSec") or 0.0))
        rs = max(0.2, float(cfg.get("rampStartSec", 1.8)))
        re_s = max(rs + 0.4, float(cfg.get("rampEndSec", 4.8)))
        rd = re_s - rs
        sv = max(0.05, min(0.95, float(cfg.get("startVolumePct", 30.0)) / 100.0))
        tv = max(0.10, min(1.0, float(cfg.get("targetVolumePct", 100.0)) / 100.0))
        dv = tv - sv
        fade_out_st = max(0.0, total_dur - 0.8)

        vol_expr = f"if(lt(t,{rs:.3f}),{sv:.3f},if(lt(t,{re_s:.3f}),{sv:.3f}+{dv:.3f}*(t-{rs:.3f})/{rd:.3f},{tv:.3f}))"
        af = f"atrim=start={start_s:.3f}:duration={total_dur:.3f},asetpts=PTS-STARTPTS,volume='{vol_expr}':eval=frame,afade=t=out:st={fade_out_st:.3f}:d=0.8"
        r = subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(src),
                "-af", af,
                "-t", f"{total_dur:.3f}",
                "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
                str(out_audio),
            ],
            capture_output=True,
        )
        return out_audio if r.returncode == 0 and out_audio.exists() else _make_silence(total_dur)

    # Mode 1: Month Roulette — stitch up to 12 drops with 0.04s anti-click crossfades
    intro = max(0.0, float(cfg.get("introSec", 0.0)))
    clip = max(0.6, min(5.0, float(cfg.get("clipDurationSec", 1.6))))
    months = cfg.get("months") or []
    xf = 0.04
    seg_paths: List[Path] = []

    if intro > 0.05:
        intro_p = TEMP_DIR / f"viral_seg_{job_id}_intro.wav"
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                "-t", f"{intro + xf:.3f}",
                str(intro_p),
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
                    "-ss", f"{st:.3f}", "-i", str(src),
                    "-t", f"{seg_len:.3f}",
                    "-ar", "44100", "-ac", "2",
                    str(seg_p),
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
                    "-t", f"{seg_len:.3f}",
                    str(seg_p),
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
        _update_viral_job(job_id, status="rendering", progress=4.0, stage="Подготовка iOS сцены и ассетов...")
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
                stage="Готово (1080×1920 · 60fps)!",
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
