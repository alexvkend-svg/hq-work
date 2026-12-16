from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import uuid
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.database import db as main_db
from modules.ai_carousels.brain import (
    DATA_DIR,
    build_custom_carousel_script,
    build_news_carousel_script,
    fetch_fresh_news,
    get_db_stats,
    get_settings,
    init_db,
    mark_news_seen,
    record_carousel_generated,
    set_setting,
)
from modules.ai_carousels.renderer import DEFAULT_OUT_DIR, render_carousel_slides

logger = logging.getLogger("obhod.carousels")

router = APIRouter(prefix="/api/carousels", tags=["ai-carousels"])

LATEST_STATE_PATH = DATA_DIR / "ai_carousels_latest.json"


class CarouselSettingsRequest(BaseModel):
    brain_mode: Optional[str] = None  # gemini | local | fast
    theme_mode: Optional[str] = None  # auto | lime | orange
    period_mode: Optional[str] = None  # week | month | topic
    slide_count: Optional[int] = None  # 5 | 6 | 8 | 10
    tg_tag: Optional[str] = None
    autopilot_enabled: Optional[bool] = None
    autopilot_interval_hours: Optional[int] = None  # 4 | 6 | 8
    owner_chat_id: Optional[str] = None


class CarouselGenerateRequest(BaseModel):
    mode: str = "news"  # news | custom
    period_mode: str = "week"  # week | month | topic
    slide_count: int = 8  # 5 | 6 | 8 | 10
    engine: Optional[str] = None  # gemini | local | fast
    theme_mode: Optional[str] = None  # auto | lime | orange
    tg_tag: Optional[str] = None
    custom_text: Optional[str] = ""
    priority_link: Optional[str] = None
    ignore_seen: bool = False


class SendTelegramRequest(BaseModel):
    chat_id: Optional[str] = None
    tg_username: Optional[str] = None
    caption: Optional[str] = None
    run_id: Optional[str] = None


def _read_bot_token() -> str:
    for env_key in ("CAROUSEL_BOT_TOKEN", "BOT_TOKEN"):
        val = os.environ.get(env_key, "").strip()
        if val:
            return val
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    for env_path in (repo_root / "tg_bot" / ".env", repo_root / ".env"):
        if env_path.exists():
            try:
                for line in env_path.read_text(encoding="utf-8").splitlines():
                    s = line.strip()
                    if s.startswith("BOT_TOKEN=") or s.startswith("CAROUSEL_BOT_TOKEN="):
                        tok = s.split("=", 1)[1].strip().strip('"').strip("'")
                        if tok:
                            return tok
            except Exception:
                pass
    return ""


def _resolve_chat_id(explicit_chat: Optional[str] = None, tg_username: Optional[str] = None) -> Optional[str]:
    cand = (explicit_chat or "").strip()
    if cand:
        return cand

    settings = get_settings()
    saved = (settings.get("owner_chat_id") or "").strip()
    if saved:
        return saved

    uname = (tg_username or "").strip().lstrip("@").lower()
    if uname:
        row = main_db.fetchone("SELECT chat_id FROM tg_chat_links WHERE tg_username = ?", (uname,))
        if row and row.get("chat_id"):
            return str(row["chat_id"])

    # Fallback: check tg_bot/bot_state.json for admin chat_id
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    state_file = repo_root / "tg_bot" / "bot_state.json"
    if state_file.exists():
        try:
            data = json.loads(state_file.read_text(encoding="utf-8"))
            if uname:
                for sec in ("admins", "users"):
                    cid = (data.get(sec) or {}).get(uname)
                    if cid:
                        return str(cid)
            admins = data.get("admins") or {}
            if admins:
                return str(next(iter(admins.values())))
        except Exception:
            pass

    # Fallback: first row in tg_chat_links
    first = main_db.fetchone("SELECT chat_id FROM tg_chat_links ORDER BY updated_at DESC LIMIT 1")
    if first and first.get("chat_id"):
        return str(first["chat_id"])

    return None


class CarouselsService:
    def __init__(self) -> None:
        self._gen_lock = asyncio.Lock()
        self.generating = False
        self.status_message = "Готов к генерации каруселей"
        self.latest: Optional[Dict[str, Any]] = self._load_latest()
        self.cached_news: List[Dict[str, Any]] = []
        self._autopilot_task: Optional[asyncio.Task] = None
        self.autopilot_next_run: float = 0.0
        self._broadcaster: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None

    def set_broadcaster(self, fn: Callable[[Dict[str, Any]], Awaitable[None]]) -> None:
        self._broadcaster = fn

    def _load_latest(self) -> Optional[Dict[str, Any]]:
        if not LATEST_STATE_PATH.exists():
            return None
        try:
            data = json.loads(LATEST_STATE_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data.get("slides"):
                return data
        except Exception:
            pass
        return None

    def _save_latest(self, data: Dict[str, Any]) -> None:
        self.latest = data
        try:
            LATEST_STATE_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    async def _broadcast_state(self) -> None:
        if self._broadcaster:
            try:
                await self._broadcaster({"type": "carousels:state", "data": self.get_state()})
            except Exception:
                pass

    def get_state(self) -> Dict[str, Any]:
        init_db()
        settings = get_settings()
        return {
            "ok": True,
            "generating": self.generating,
            "status_message": self.status_message,
            "settings": {
                "brain_mode": settings.get("brain_mode", "gemini"),
                "theme_mode": settings.get("theme_mode", "auto"),
                "period_mode": settings.get("period_mode", "week"),
                "slide_count": int(settings.get("slide_count", "8") or 8),
                "tg_tag": settings.get("tg_tag", "@obhodpay"),
                "autopilot_enabled": settings.get("autopilot_enabled", "0") == "1",
                "autopilot_interval_hours": int(settings.get("autopilot_interval_hours", "6") or 6),
                "owner_chat_id": settings.get("owner_chat_id", ""),
            },
            "stats": get_db_stats(),
            "autopilot_running": bool(self._autopilot_task and not self._autopilot_task.done()),
            "autopilot_next_run": self.autopilot_next_run,
            "latest": self.latest,
            "news": self.cached_news,
            "bot_configured": bool(_read_bot_token()),
        }

    def start_autopilot_if_enabled(self) -> None:
        init_db()
        settings = get_settings()
        enabled = settings.get("autopilot_enabled", "0") == "1"
        if self._autopilot_task and not self._autopilot_task.done():
            self._autopilot_task.cancel()
            self._autopilot_task = None
        if not enabled:
            self.autopilot_next_run = 0.0
            return
        interval_h = int(settings.get("autopilot_interval_hours", "6") or 6)
        interval_h = interval_h if interval_h in (4, 6, 8) else 6
        self._autopilot_task = asyncio.create_task(self._autopilot_loop(interval_h))

    async def _autopilot_loop(self, interval_hours: int) -> None:
        interval_sec = max(60, interval_hours * 3600)
        logger.info("AI Carousels Autopilot 24/7 active (every %dh)", interval_hours)
        try:
            while True:
                self.autopilot_next_run = time.time() + interval_sec
                await self._broadcast_state()
                await asyncio.sleep(interval_sec)
                try:
                    result = await self.generate(
                        CarouselGenerateRequest(mode="news", ignore_seen=False)
                    )
                    if result.get("ok") and _read_bot_token() and _resolve_chat_id():
                        await self.send_to_telegram(SendTelegramRequest(run_id=result.get("run_id")))
                except Exception as exc:
                    logger.warning("Autopilot cycle error: %s", exc)
        except asyncio.CancelledError:
            self.autopilot_next_run = 0.0

    async def fetch_news(
        self, limit: int = 10, ignore_seen: bool = False, period_mode: str = "week"
    ) -> List[Dict[str, Any]]:
        items = await fetch_fresh_news(limit=limit, ignore_seen=ignore_seen, period_mode=period_mode)
        self.cached_news = items
        return items

    async def generate(self, req: CarouselGenerateRequest) -> Dict[str, Any]:
        init_db()
        async with self._gen_lock:
            self.generating = True
            self.status_message = "Парсинг AI-новостей, перевод и генерация сценария..."
            await self._broadcast_state()
            try:
                settings = get_settings()
                engine_choice = (req.engine or settings.get("brain_mode") or "gemini").strip().lower()
                if engine_choice not in ("gemini", "local", "fast"):
                    engine_choice = "gemini"
                theme_mode = (req.theme_mode or settings.get("theme_mode") or "auto").strip().lower()
                period_mode = (req.period_mode or settings.get("period_mode") or "week").strip().lower()
                if period_mode not in ("week", "month", "topic"):
                    period_mode = "week"
                if req.mode == "custom" or period_mode == "topic":
                    is_topic = True
                    period_mode = "topic"
                else:
                    is_topic = False
                slide_count = req.slide_count if req.slide_count in (5, 6, 8, 10) else int(settings.get("slide_count", "8") or 8)
                if slide_count not in (5, 6, 8, 10):
                    slide_count = 8

                tg_tag = (req.tg_tag or settings.get("tg_tag") or "@obhodpay").strip()
                if not tg_tag.startswith("@"):
                    tg_tag = f"@{tg_tag}"

                set_setting("brain_mode", engine_choice)
                set_setting("theme_mode", theme_mode)
                set_setting("period_mode", period_mode)
                set_setting("slide_count", str(slide_count))
                set_setting("tg_tag", tg_tag)

                fast_mode = engine_choice == "fast"
                used_items: List[Dict[str, Any]] = []

                if is_topic:
                    raw_text = (req.custom_text or "").strip()
                    if len(raw_text) < 5:
                        raise HTTPException(status_code=400, detail="Введите тему или запрос (минимум 5 символов)")
                    self.status_message = f"AI-генерация карусели ({slide_count} слайдов) по вашей теме..."
                    await self._broadcast_state()
                    payload, engine_used = await build_custom_carousel_script(
                        raw_text,
                        fast_mode=fast_mode,
                        slide_count=slide_count,
                    )
                    mode_tag = "custom_topic"
                else:
                    priority_item = None
                    if req.priority_link and self.cached_news:
                        priority_item = next(
                            (x for x in self.cached_news if x.get("link") == req.priority_link),
                            None,
                        )
                    self.status_message = f"Сбор {'за месяц' if period_mode == 'month' else 'за неделю'} + виральный сценарий ({slide_count} сл.)..."
                    await self._broadcast_state()
                    payload, used_items, engine_used = await build_news_carousel_script(
                        ignore_seen=req.ignore_seen,
                        priority_item=priority_item,
                        fast_mode=fast_mode,
                        period_mode=period_mode,
                        slide_count=slide_count,
                    )
                    mode_tag = f"news_{period_mode}"

                self.status_message = f"HTML/CSS рендер {slide_count} слайдов 1080×1350 PNG..."
                await self._broadcast_state()

                run_id = f"run_{int(time.time())}_{uuid.uuid4().hex[:6]}"
                out_dir = DEFAULT_OUT_DIR / run_id
                slide_paths = await render_carousel_slides(
                    payload,
                    tg_tag=tg_tag,
                    theme_mode=theme_mode,
                    output_dir=out_dir,
                )

                if used_items:
                    mark_news_seen(used_items)
                record_carousel_generated(mode=mode_tag, cover_title=str(payload.get("cover_title") or ""))

                # Prune old run folders (keep latest 6 runs to avoid disk bloat)
                try:
                    run_dirs = sorted(
                        [d for d in DEFAULT_OUT_DIR.iterdir() if d.is_dir() and d.name.startswith("run_")],
                        key=lambda p: p.stat().st_mtime,
                        reverse=True,
                    )
                    for old_dir in run_dirs[6:]:
                        for f in old_dir.glob("*"):
                            f.unlink(missing_ok=True)
                        old_dir.rmdir()
                except Exception:
                    pass

                slide_urls = [f"/carousel-slides/{run_id}/{p.name}" for p in slide_paths]
                result_data: Dict[str, Any] = {
                    "ok": True,
                    "run_id": run_id,
                    "slides": slide_urls,
                    "slide_files": [str(p) for p in slide_paths],
                    "caption": str(payload.get("tiktok_caption") or ""),
                    "cover_title": str(payload.get("cover_title") or ""),
                    "cover_subtitle": str(payload.get("cover_subtitle") or ""),
                    "payload": payload,
                    "engine": engine_used,
                    "period_mode": period_mode,
                    "slide_count": slide_count,
                    "theme_mode": theme_mode,
                    "tg_tag": tg_tag,
                    "generated_at": time.time(),
                    "stats": get_db_stats(),
                }
                self._save_latest(result_data)
                self.status_message = f"Готово: {len(slide_urls)} слайдов ({engine_used})"
                return result_data
            finally:
                self.generating = False
                await self._broadcast_state()

    async def send_to_telegram(self, req: SendTelegramRequest) -> Dict[str, Any]:
        bot_token = _read_bot_token()
        if not bot_token:
            raise HTTPException(
                status_code=400,
                detail="BOT_TOKEN не найден в .env или tg_bot/.env",
            )
        chat_id = _resolve_chat_id(req.chat_id, req.tg_username)
        if not chat_id:
            raise HTTPException(
                status_code=400,
                detail="Укажите Chat ID получателя (или напишите /start боту @obhodpaybot)",
            )

        latest = self.latest
        if not latest or not latest.get("slide_files"):
            raise HTTPException(status_code=400, detail="Сначала сгенерируйте карусель (8 слайдов)")

        slide_files = [Path(p) for p in latest["slide_files"] if Path(p).exists()]
        if len(slide_files) < 2:
            raise HTTPException(status_code=404, detail="Файлы слайдов не найдены — перегенерируйте карусель")

        caption = (req.caption or latest.get("caption") or "").strip()

        # Send 8 slides as a single Telegram MediaGroup album
        media_spec = []
        files_payload = {}
        for idx, fpath in enumerate(slide_files[:10]):
            attach_name = f"slide_{idx}"
            entry: Dict[str, Any] = {"type": "photo", "media": f"attach://{attach_name}"}
            if idx == 0 and caption:
                entry["caption"] = caption[:1024]
            media_spec.append(entry)
            files_payload[attach_name] = (fpath.name, fpath.read_bytes(), "image/png")

        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                f"https://api.telegram.org/bot{bot_token}/sendMediaGroup",
                data={"chat_id": chat_id, "media": json.dumps(media_spec, ensure_ascii=False)},
                files=files_payload,
            )
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"Telegram API error ({resp.status_code}): {resp.text[:160]}",
                )

            if caption and len(caption) > 1024:
                await client.post(
                    f"https://api.telegram.org/bot{bot_token}/sendMessage",
                    json={"chat_id": chat_id, "text": caption[:4000]},
                )

        set_setting("owner_chat_id", str(chat_id))
        return {"ok": True, "chat_id": str(chat_id), "slides_sent": len(slide_files)}


carousels_service = CarouselsService()


@router.get("/state")
async def get_carousels_state() -> Dict[str, Any]:
    return carousels_service.get_state()


@router.post("/settings")
async def update_carousels_settings(req: CarouselSettingsRequest) -> Dict[str, Any]:
    init_db()
    if req.brain_mode in ("gemini", "local", "fast"):
        set_setting("brain_mode", req.brain_mode)
    if req.theme_mode in ("auto", "lime", "orange"):
        set_setting("theme_mode", req.theme_mode)
    if req.period_mode in ("week", "month", "topic"):
        set_setting("period_mode", req.period_mode)
    if req.slide_count in (5, 6, 8, 10):
        set_setting("slide_count", str(req.slide_count))
    if req.tg_tag is not None:
        tag = req.tg_tag.strip() or "@obhodpay"
        if not tag.startswith("@"):
            tag = f"@{tag}"
        set_setting("tg_tag", tag)
    if req.owner_chat_id is not None:
        set_setting("owner_chat_id", req.owner_chat_id.strip())
    if req.autopilot_interval_hours in (4, 6, 8):
        set_setting("autopilot_interval_hours", str(req.autopilot_interval_hours))
    if req.autopilot_enabled is not None:
        set_setting("autopilot_enabled", "1" if req.autopilot_enabled else "0")

    carousels_service.start_autopilot_if_enabled()
    return carousels_service.get_state()


@router.get("/news")
async def get_fresh_ai_news(limit: int = 10, ignore_seen: bool = False, period_mode: str = "week") -> Dict[str, Any]:
    items = await carousels_service.fetch_news(limit=limit, ignore_seen=ignore_seen, period_mode=period_mode)
    return {"ok": True, "items": items, "stats": get_db_stats()}


@router.post("/generate")
async def generate_carousel(req: CarouselGenerateRequest) -> Dict[str, Any]:
    return await carousels_service.generate(req)


@router.post("/send-telegram")
async def send_carousel_telegram(req: SendTelegramRequest) -> Dict[str, Any]:
    return await carousels_service.send_to_telegram(req)
