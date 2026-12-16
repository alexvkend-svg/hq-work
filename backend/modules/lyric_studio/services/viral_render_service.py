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


def _upgrade_cover_url(url: str) -> str:
    u = (url or "").strip()
    if not u:
        return ""
    if "mzstatic.com" in u.lower() or re.search(r"/\d+x\d+bb", u, re.I):
        u = re.sub(r"/\d+x\d+bb([^/]*)\.", r"/1000x1000bb\1.", u, flags=re.I)
    if "sndcdn.com" in u.lower():
        u = re.sub(r"-(?:large|t200x200|t300x300)\.(jpg|jpeg|png|webp)", r"-t500x500.\1", u, flags=re.I)
    return u


def _resolve_cover_data_uri(cover_url: str, track_id: str = "") -> str:
    cover_url = _upgrade_cover_url(cover_url)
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


from modules.lyric_studio.services.viral_scene_html import build_clean_scene_html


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
            "cardScale": max(0.65, min(1.10, float(cfg.get("cardScale", 0.82)))),
            "months": prepared_months,
            "totalDurationSec": total_dur,
        }
    elif mode == "shazam":
        cov_uri = _resolve_cover_data_uri(str(cfg.get("coverUrl") or ""), str(cfg.get("trackId") or ""))
        total_dur = max(6.0, float(cfg.get("totalDurationSec", 16.0)))
        reveal_sec = max(1.8, float(cfg.get("revealTimeSec", 4.0)))
        search_sec = max(1.0, min(reveal_sec - 0.5, float(cfg.get("searchingStartSec", 3.0))))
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
            "listeningHtml": _render_text_with_apple_emojis_html(str(cfg.get("listeningText") or "Слушаю музыку")),
            "searchingHtml": _render_text_with_apple_emojis_html(str(cfg.get("searchingText") or "Поиск...")),
            "searchingSubHtml": _render_text_with_apple_emojis_html(str(cfg.get("searchingSubText") or "Подождите")),
            "subLabelHtml": _render_text_with_apple_emojis_html(str(cfg.get("subLabel") or "Убедитесь, что устройство слышит песню")),
            "showSubLabel": bool(cfg.get("showSubLabel", True)),
            "shazamGenreYear": str(cfg.get("shazamGenreYear") or "73 · Hip-Hop/Rap · 2026"),
            "shazamCtaText": str(cfg.get("shazamCtaText") or "Shazam"),
            "cardScale": max(0.65, min(1.10, float(cfg.get("cardScale", 0.88)))),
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
            "dndTriggerSec": float(cfg.get("dndTriggerSec", 0.8)),
            "rampStartSec": float(cfg.get("rampStartSec", 1.8)),
            "rampEndSec": float(cfg.get("rampEndSec", 5.2)),
            "ccDismissSec": float(cfg.get("ccDismissSec", 5.8)),
            "startVolumePct": float(cfg.get("startVolumePct", 20.0)),
            "targetVolumePct": float(cfg.get("targetVolumePct", 100.0)),
            "targetDimPct": min(42.0, max(10.0, float(cfg.get("targetDimPct", 40.0)))),
            "cardScale": max(0.65, min(1.10, float(cfg.get("cardScale", 0.88)))),
            "totalDurationSec": total_dur,
        }

    default_avatar_uri = _file_to_data_uri(IOS_ASSETS_DIR / "icons" / "obhodpay-avatar.png")
    custom_av = str(tp.get("avatarUrl") or "").strip()
    avatar_uri = custom_av if custom_av.startswith("data:") else default_avatar_uri

    tg_data = {
        "enabled": bool(tp.get("enabled")),
        "senderHtml": _render_text_with_apple_emojis_html(str(tp.get("sender") or "OBHOD PAY")),
        "messageHtml": _render_text_with_apple_emojis_html(str(tp.get("message") or "ChatGPT, Claude и Steam без границ → @obhodpay")),
        "scalePct": max(75.0, min(110.0, float(tp.get("scalePct") or 92.0))),
        "avatarUri": avatar_uri,
        "triggerSec": float(tp.get("triggerSec") or 4.5),
        "durationSec": float(tp.get("durationSec") or 3.8),
    }

    font_css = _build_font_css()
    doc = build_clean_scene_html(scene_data, tg_data, font_css)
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

    # Mode 1: Month Roulette — Intro ambience/silence + 12 month clips with smooth 0.40s musical crossfades
    months = cfg.get("months") or []
    intro = max(0.0, float(cfg.get("introDurationSec", 2.4)))
    clip = max(1.2, float(cfg.get("clipDurationSec", 2.6)))
    xf = min(0.40, clip * 0.28)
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

    month_count = min(12, len(months))
    for idx, m in enumerate(months[:12]):
        seg_p = TEMP_DIR / f"viral_seg_{job_id}_{idx:02d}.wav"
        src = _resolve_audio_file(str(m.get("audioUrl") or ""), str(m.get("trackId") or ""))
        st = max(0.0, float(m.get("startSec") or 0.0))
        seg_len = clip + (xf if idx < month_count - 1 else 0.0)
        af_filters: List[str] = []
        if idx == 0 and intro <= 0.05:
            af_filters.append("afade=t=in:st=0:d=0.35")
        if idx == month_count - 1:
            fade_st = max(0.0, seg_len - 0.45)
            af_filters.append(f"afade=t=out:st={fade_st:.3f}:d=0.45")
        if src:
            cmd_seg = [
                FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{st:.3f}", "-i", str(src), "-t", f"{seg_len:.3f}",
            ]
            if af_filters:
                cmd_seg.extend(["-af", ",".join(af_filters)])
            cmd_seg.extend(["-ar", "44100", "-ac", "2", str(seg_p)])
            r = subprocess.run(cmd_seg, capture_output=True)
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
    crf = max(14, min(28, int(req.crf or 16)))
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
            "-profile:v", "high",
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
