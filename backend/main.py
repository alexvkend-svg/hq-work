import json
import re
from pathlib import Path
from typing import Any, Dict, Set

import httpx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from core.auth import router as auth_router, set_auth_broadcaster
from modules.ai_carousels.renderer import DEFAULT_OUT_DIR as CAROUSEL_SLIDES_DIR
from modules.ai_carousels.router import carousels_service, router as carousels_router
from modules.ai_workspace import router as ai_router
from modules.launcher import router as launcher_router
from modules.lyric_studio.config import STORAGE_DIR as LYRIC_STORAGE_DIR
from modules.lyric_studio.router import quiz_router as music_quiz_router, router as lyric_router
from modules.markets import router as markets_router
from modules.gifts import router as gifts_router
from modules.music_mix import router as music_mix_router
from modules.media_downloader import media_service, router as media_router
from modules.radar import radar_service, router as radar_router
from modules.tiktok_warmer import router as warmer_router, warmer_service
from modules.tracker import router as tracker_router, tracker_service
from modules.uptime import router as uptime_router
from modules.vault import clipboard_watcher, router as vault_router

app = FastAPI(title="HQ Work Local Engine", version="2.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

IOS_ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets" / "ios"
(IOS_ASSETS_DIR / "fonts").mkdir(parents=True, exist_ok=True)
(IOS_ASSETS_DIR / "icons").mkdir(parents=True, exist_ok=True)
(IOS_ASSETS_DIR / "emojis").mkdir(parents=True, exist_ok=True)

app.mount("/media", StaticFiles(directory=str(LYRIC_STORAGE_DIR)), name="lyric-media")
app.mount("/carousel-slides", StaticFiles(directory=str(CAROUSEL_SLIDES_DIR)), name="carousel-slides")
app.mount("/ios-assets", StaticFiles(directory=str(IOS_ASSETS_DIR)), name="ios-assets")


@app.get("/api/ios-assets/emoji/{hex_code}.png")
async def get_apple_emoji_png(hex_code: str) -> FileResponse:
    clean = re.sub(r"[^0-9a-f\-]", "", hex_code.lower()).strip("-")
    if not clean or len(clean) > 48:
        raise HTTPException(status_code=400, detail="Invalid emoji code")
    emojis_dir = IOS_ASSETS_DIR / "emojis"
    candidates = [clean]
    if "-fe0f" in clean:
        candidates.append(clean.replace("-fe0f", ""))
    else:
        candidates.append(f"{clean}-fe0f")

    for cand in candidates:
        local = emojis_dir / f"{cand}.png"
        if local.exists() and local.stat().st_size > 100:
            return FileResponse(str(local), media_type="image/png", headers={"Cache-Control": "public, max-age=31536000"})

    # On-demand fetch & local cache from emoji-datasource-apple@15.1.2
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
        for cand in candidates:
            url = f"https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/{cand}.png"
            try:
                resp = await client.get(url)
                if resp.status_code == 200 and len(resp.content) > 100:
                    dest = emojis_dir / f"{clean}.png"
                    dest.write_bytes(resp.content)
                    return FileResponse(str(dest), media_type="image/png", headers={"Cache-Control": "public, max-age=31536000"})
            except Exception:
                continue

    raise HTTPException(status_code=404, detail="Apple emoji PNG not found")

app.include_router(auth_router)
app.include_router(carousels_router)
app.include_router(tracker_router)
app.include_router(radar_router)
app.include_router(warmer_router)
app.include_router(ai_router)
app.include_router(markets_router)
app.include_router(gifts_router)
app.include_router(launcher_router)
app.include_router(media_router)
app.include_router(vault_router)
app.include_router(uptime_router)
app.include_router(lyric_router)
app.include_router(music_quiz_router)
app.include_router(music_mix_router)


class ConnectionManager:
    def __init__(self) -> None:
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self.active.discard(ws)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        if not self.active:
            return
        payload = json.dumps(message, ensure_ascii=False)
        dead = []
        for ws in list(self.active):
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.active.discard(ws)


ws_manager = ConnectionManager()


@app.on_event("startup")
async def on_startup() -> None:
    set_auth_broadcaster(ws_manager.broadcast)
    tracker_service.set_broadcaster(ws_manager.broadcast)
    radar_service.set_broadcaster(ws_manager.broadcast)
    warmer_service.set_broadcaster(ws_manager.broadcast)
    media_service.set_broadcaster(ws_manager.broadcast)
    carousels_service.set_broadcaster(ws_manager.broadcast)
    carousels_service.start_autopilot_if_enabled()
    await tracker_service.start()
    clipboard_watcher.start()


def _read_app_version() -> str:
    try:
        vpath = Path(__file__).resolve().parent.parent / "version.json"
        if vpath.exists():
            data = json.loads(vpath.read_text(encoding="utf-8"))
            ver = str(data.get("version") or "").strip()
            if ver:
                return ver
    except Exception:
        pass
    return "1.01"


@app.get("/health")
@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "version": _read_app_version(),
        "engine": "hq-work-python",
        "tracker_running": tracker_service.running,
        "warmer_running": warmer_service.running,
    }


@app.get("/api/version")
async def get_app_version() -> Dict[str, Any]:
    return {"ok": True, "version": _read_app_version()}


@app.post("/api/presence/ping")
async def presence_ping_alias(payload: Dict[str, Any]) -> Dict[str, Any]:
    from core.auth import SessionPingRequest, session_ping

    req = SessionPingRequest(
        user_id=str(payload.get("user_id") or ""),
        session_token=str(payload.get("session_token") or ""),
    )
    return await session_ping(req)


@app.get("/api/owner/users")
async def owner_users_alias(operator: str = "jesplo", hide_test: bool = False) -> Dict[str, Any]:
    from core.auth import operator_list_accounts

    return await operator_list_accounts(operator=operator, hide_test=hide_test)


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    await ws_manager.connect(ws)
    try:
        await ws.send_text(json.dumps({"type": "warmer:state", "data": warmer_service.get_state()}, ensure_ascii=False))
        await ws.send_text(json.dumps({"type": "media:progress", "data": media_service.get_state()}, ensure_ascii=False))
        while True:
            data = await ws.receive_text()
            if data == "ping":
                await ws.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
    except Exception:
        ws_manager.disconnect(ws)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8765, reload=False)
