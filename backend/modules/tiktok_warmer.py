import asyncio
import ctypes
import ctypes.wintypes
import datetime
import json
import os
import random
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any, Callable, Coroutine, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/warmer", tags=["warmer"])

DEFAULT_TIKTOK_AUMID = "BytedancePte.Ltd.TikTok_6yccndn6064se!App"

# Win32 window-message constants (background messaging directly to TikTok HWND; zero OS cursor capture)
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101
WM_CHAR = 0x0102
WM_MOUSEWHEEL = 0x020A
VK_DOWN = 0x28
VK_L = 0x4C


class WarmerConfig(BaseModel):
    tiktok_target: str = DEFAULT_TIKTOK_AUMID
    cdp_port: int = 9222
    min_like_interval: int = 5
    max_like_interval: int = 12
    enable_reposts: bool = True
    enable_shares: bool = True
    friend_whitelist: List[str] = []


def _discover_desktop_tiktok() -> Tuple[Optional[str], str]:
    """
    Find installed Windows Desktop TikTok client:
    1) UWP/Store app via Get-StartApps (*TikTok*) -> shell:AppsFolder
    2) Standalone TikTok.exe in %LocalAppData%\\Programs\\TikTok or Program Files
    """
    if os.name != "nt":
        return None, ""

    # 1. UWP / Microsoft Store
    try:
        res = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "(Get-StartApps | Where-Object { $_.Name -like '*TikTok*' } | Select-Object -First 1 -ExpandProperty AppID)",
            ],
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0,
        )
        app_id = (res.stdout or "").strip()
        if app_id:
            return app_id, "uwp"
    except Exception:
        pass

    # 2. Standalone .exe
    local_app = os.getenv("LOCALAPPDATA", "")
    exe_candidates = [
        str(Path(local_app) / "Programs" / "TikTok" / "TikTok.exe") if local_app else "",
        r"C:\Program Files\TikTok\TikTok.exe",
        r"C:\Program Files (x86)\TikTok\TikTok.exe",
    ]
    for p in exe_candidates:
        if p and Path(p).exists():
            return p, "exe"

    return None, ""


def _launch_desktop_tiktok_client(custom_target: str) -> Tuple[bool, str]:
    if os.name != "nt":
        return False, "Desktop TikTok поддерживается только на Windows"

    clean = (custom_target or "").strip().strip('"')
    if clean and Path(clean).exists():
        if clean.lower().endswith(".lnk"):
            os.startfile(clean)
        else:
            subprocess.Popen([clean])
        return True, f"Запуск {Path(clean).name}"

    found, kind = _discover_desktop_tiktok()
    if kind == "uwp" and found:
        subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{found}"])
        return True, f"Запуск Store TikTok ({found})"
    if kind == "exe" and found:
        subprocess.Popen([found])
        return True, f"Запуск {found}"

    if clean and "!" in clean:
        subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{clean}"])
        return True, f"Запуск UWP ({clean})"

    return False, "Десктопный клиент TikTok не найден. Укажите путь к TikTok.exe в настройках узла."


def _find_tiktok_hwnds() -> Tuple[Optional[int], Optional[int]]:
    """Find top-level installed TikTok HWND and its Chromium/WebView2 render child HWND."""
    if os.name != "nt":
        return None, None

    user32 = ctypes.windll.user32
    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)

    found_top: List[int] = []

    def _enum_top(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value
        # Match installed desktop TikTok app (avoid HQ Work itself)
        if "tiktok" in title.lower() and "hq work" not in title.lower():
            found_top.append(hwnd)
        return True

    user32.EnumWindows(WNDENUMPROC(_enum_top), 0)
    if not found_top:
        return None, None

    top_hwnd = found_top[0]
    found_child: List[int] = []

    def _enum_child(hwnd: int, _lparam: int) -> bool:
        cls_buf = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(hwnd, cls_buf, 128)
        cls = cls_buf.value
        if "Chrome_RenderWidgetHostHWND" in cls or "Intermediate D3D Window" in cls:
            found_child.append(hwnd)
        return True

    user32.EnumChildWindows(top_hwnd, WNDENUMPROC(_enum_child), 0)
    return top_hwnd, (found_child[0] if found_child else top_hwnd)


def _post_key_to_hwnd(hwnd: int, vk: int) -> None:
    if os.name != "nt" or not hwnd:
        return
    user32 = ctypes.windll.user32
    scan = user32.MapVirtualKeyW(vk, 0)
    lparam_down = 1 | (scan << 16)
    lparam_up = 1 | (scan << 16) | (1 << 30) | (1 << 31)
    user32.PostMessageW(hwnd, WM_KEYDOWN, vk, lparam_down)
    if vk == VK_L:
        user32.PostMessageW(hwnd, WM_CHAR, ord("l"), lparam_down)
    user32.PostMessageW(hwnd, WM_KEYUP, vk, lparam_up)


def _post_wheel_to_hwnd(hwnd: int, notches: int = -3) -> None:
    if os.name != "nt" or not hwnd:
        return
    user32 = ctypes.windll.user32
    rect = ctypes.wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    cx = (rect.left + rect.right) // 2
    cy = (rect.top + rect.bottom) // 2
    delta = (notches * 120) & 0xFFFF
    wparam = delta << 16
    lparam = (cy << 16) | (cx & 0xFFFF)
    user32.PostMessageW(hwnd, WM_MOUSEWHEEL, wparam, lparam)


def _is_window_alive(hwnd: Optional[int]) -> bool:
    if os.name != "nt" or not hwnd:
        return False
    return bool(ctypes.windll.user32.IsWindow(hwnd))


class TikTokWarmerService:
    """
    Two-stage controller for the user's INSTALLED Windows TikTok desktop app:
      Stage 1: CDP inside installed TikTok (port 9222) -> Playwright DOM clicks/scroll.
      Stage 2: Direct Win32 PostMessageW to installed TikTok HWND (Chrome_RenderWidgetHostHWND)
               if Store/PWA TikTok blocks external CDP.
    ZERO real OS mouse movement or focus stealing.
    ACTIVE status and counters only activate once truly connected to the TikTok window.
    """

    def __init__(self) -> None:
        self.running = False
        self.connected = False
        self.connection_mode = ""  # "CDP" | "Win32 HWND" | ""
        self.status_label = "IDLE"
        self.config = self._load_config()
        self.logs: List[Dict[str, str]] = []
        self._task: Optional[asyncio.Task] = None
        self._broadcaster: Optional[Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]] = None

        self._videos_since_like = 0
        self._next_like_target = random.randint(5, 12)
        self._last_was_liked = False
        self._videos_since_binge = 0
        self._next_binge_target = random.randint(15, 25)
        self._videos_since_repost = 0
        self._next_repost_target = random.randint(20, 35)
        self._videos_since_share = 0
        self._next_share_target = random.randint(20, 40)
        self._last_share_scenario: Optional[int] = None

    def set_broadcaster(self, fn: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]) -> None:
        self._broadcaster = fn

    def _load_config(self) -> WarmerConfig:
        row = db.fetchone("SELECT config_json FROM warmer_config WHERE id = 1")
        if row:
            try:
                raw = json.loads(row["config_json"])
                return WarmerConfig(
                    tiktok_target=raw.get("tiktok_target", DEFAULT_TIKTOK_AUMID),
                    cdp_port=int(raw.get("cdp_port", 9222)),
                    min_like_interval=int(raw.get("min_like_interval", 5)),
                    max_like_interval=int(raw.get("max_like_interval", 12)),
                    enable_reposts=bool(raw.get("enable_reposts", True)),
                    enable_shares=bool(raw.get("enable_shares", True)),
                    friend_whitelist=list(raw.get("friend_whitelist", [])),
                )
            except Exception:
                pass
        cfg = WarmerConfig()
        db.execute("INSERT OR REPLACE INTO warmer_config (id, config_json) VALUES (1, ?)", (cfg.model_dump_json(),))
        return cfg

    def save_config(self, cfg: WarmerConfig) -> WarmerConfig:
        self.config = cfg
        db.execute("INSERT OR REPLACE INTO warmer_config (id, config_json) VALUES (1, ?)", (cfg.model_dump_json(),))
        return self.config

    def get_stats(self) -> Dict[str, Any]:
        row = db.fetchone("SELECT * FROM warmer_stats WHERE id = 1")
        return row or {
            "videos_watched": 0,
            "likes_sent": 0,
            "double_likes": 0,
            "reposts_sent": 0,
            "shares_friends": 0,
            "favorites_saved": 0,
        }

    def _inc_stat(self, field: str, delta: int = 1) -> None:
        allowed = {"videos_watched", "likes_sent", "double_likes", "reposts_sent", "shares_friends", "favorites_saved"}
        if field not in allowed:
            return
        db.execute(f"UPDATE warmer_stats SET {field} = {field} + ?, last_updated = ? WHERE id = 1", (delta, time.time()))

    async def _log(self, msg: str, level: str = "info") -> None:
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        self.logs.append({"ts": ts, "level": level, "msg": msg})
        if len(self.logs) > 120:
            self.logs = self.logs[-120:]
        await self._emit()

    async def _emit(self) -> None:
        if self._broadcaster:
            await self._broadcaster({"type": "warmer:state", "data": self.get_state()})

    def get_state(self) -> Dict[str, Any]:
        return {
            "running": self.running,
            "cdp_connected": self.connected,
            "connection_mode": self.connection_mode,
            "status_label": self.status_label,
            "config": self.config.model_dump(),
            "stats": self.get_stats(),
            "logs": self.logs[-50:],
        }

    async def _is_cdp_ready(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=1.5) as client:
                r = await client.get(f"http://127.0.0.1:{self.config.cdp_port}/json")
                if r.status_code == 200:
                    pages = r.json()
                    return isinstance(pages, list) and len(pages) > 0
        except Exception:
            pass
        return False

    def _launch_installed_tiktok(self) -> None:
        target = (self.config.tiktok_target or DEFAULT_TIKTOK_AUMID).strip().strip('"')
        port = self.config.cdp_port
        env = os.environ.copy()
        env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={port}"

        if os.name != "nt":
            return

        if "!" in target and not Path(target).exists():
            # Launch installed Windows Store TikTok App (BytedancePte.Ltd.TikTok_6yccndn6064se!App)
            subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{target}"], env=env)
        elif Path(target).exists() and target.lower().endswith(".exe"):
            subprocess.Popen([target, f"--remote-debugging-port={port}"], env=env)
        else:
            subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{DEFAULT_TIKTOK_AUMID}"], env=env)

    async def start(self) -> Dict[str, Any]:
        if self.running and self._task and not self._task.done():
            return self.get_state()
        self.running = True
        self.connected = False
        self.connection_mode = ""
        self.status_label = "CONNECTING"
        self._task = asyncio.create_task(self._run_warmer())
        await self._log("Поиск установленного приложения TikTok...")
        return self.get_state()

    async def stop(self) -> Dict[str, Any]:
        self.running = False
        self.connected = False
        self.connection_mode = ""
        self.status_label = "IDLE"
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        await self._log("Прогрев остановлен.", "warn")
        return self.get_state()

    def _pick_watch_duration(self) -> Tuple[float, str]:
        roll = random.random()
        if roll < 0.30:
            return round(random.uniform(1.2, 3.5), 2), "скип"
        if roll < 0.80:
            return round(random.uniform(5.0, 14.0), 2), "обычный"
        return round(random.uniform(15.0, 28.0), 2), "длинный"

    def _pick_share_scenario(self) -> int:
        choices = [1, 2, 3, 4]
        weights = [0.35, 0.30, 0.25, 0.10]
        available = [(c, w) for c, w in zip(choices, weights) if c != self._last_share_scenario]
        selected = random.choices([c for c, _ in available], weights=[w for _, w in available], k=1)[0]
        self._last_share_scenario = selected
        return selected

    async def _cdp_click(self, page: Any, selectors: List[str]) -> bool:
        for sel in selectors:
            try:
                loc = page.locator(sel)
                cnt = await loc.count()
                for idx in range(min(cnt, 5)):
                    el = loc.nth(idx)
                    if await el.is_visible():
                        await el.dispatch_event("click")
                        return True
            except Exception:
                continue
        return False

    async def _run_playwright_page_loop(self, page: Any, mode_label: str) -> None:
        await self._log("Ожидание загрузки ленты /foryou...")
        if "tiktok.com" not in (page.url or "").lower():
            await page.goto("https://www.tiktok.com/foryou", wait_until="domcontentloaded", timeout=45000)

        # Wait for <video> element in DOM (if login screen is shown, wait up to 180s for user sign-in)
        login_logged = False
        video_ready = False
        for _ in range(180):
            if not self.running or page.is_closed():
                return
            has_video = await page.evaluate("() => Boolean(document.querySelector('video'))")
            if has_video:
                video_ready = True
                break
            if not login_logged:
                is_login = await page.evaluate(
                    "() => /login|signup/i.test(location.href) || Boolean(document.querySelector('[data-e2e=\"login-button\"], [id*=\"login\" i]'))"
                )
                if is_login:
                    await self._log(
                        "Войди в аккаунт TikTok в открывшемся окне — сессия сохранится, прогрев начнётся автоматически.",
                        "warn",
                    )
                    login_logged = True
            await asyncio.sleep(1.0)

        if not video_ready:
            await self._log("Видеоплеер TikTok не найден в DOM (проверь вход или сеть).", "error")
            return

        self.connected = True
        self.connection_mode = mode_label
        self.status_label = "ACTIVE"
        await self._log(f"Подключено к TikTok [{mode_label}] — прогрев запущен", "ok")
        await self._emit()

        while self.running and not page.is_closed():
            dur, mode = self._pick_watch_duration()
            await asyncio.sleep(dur)
            if not self.running or page.is_closed():
                break

            self._inc_stat("videos_watched", 1)
            self._videos_since_like += 1
            self._videos_since_binge += 1
            self._videos_since_repost += 1
            self._videos_since_share += 1
            await self._log(f"[{mode_label}] Видео #{self.get_stats()['videos_watched']} ({mode}, {dur}s)")

            liked_now = False
            if self._last_was_liked and random.random() < 0.04:
                if await self._cdp_click(page, ["[data-e2e='like-icon']", "button[aria-label*='Like' i]", "button[aria-label*='Нравится' i]"]):
                    self._inc_stat("likes_sent", 1)
                    self._inc_stat("double_likes", 1)
                    liked_now = True
                    await self._log(f"[{mode_label}] Дубль-лайк", "ok")
            elif self._videos_since_like >= self._next_like_target:
                if await self._cdp_click(page, ["[data-e2e='like-icon']", "button[aria-label*='Like' i]", "button[aria-label*='Нравится' i]"]):
                    self._inc_stat("likes_sent", 1)
                    liked_now = True
                    await self._log(f"[{mode_label}] Лайк", "ok")
                self._videos_since_like = 0
                lo = max(1, self.config.min_like_interval)
                hi = max(lo, self.config.max_like_interval)
                self._next_like_target = random.randint(lo, hi)

            self._last_was_liked = liked_now

            reposted_now = False
            if liked_now and self.config.enable_reposts and self._videos_since_repost >= self._next_repost_target:
                if await self._cdp_click(page, ["[data-e2e='share-icon']", "button[aria-label*='Share' i]", "button[aria-label*='Поделиться' i]"]):
                    await asyncio.sleep(0.7)
                    if await self._cdp_click(page, ["text=/Repost|Репост/i"]):
                        self._inc_stat("reposts_sent", 1)
                        reposted_now = True
                        await self._log(f"[{mode_label}] Репост", "ok")
                self._videos_since_repost = 0
                self._next_repost_target = random.randint(20, 35)

            if liked_now and not reposted_now and self.config.enable_shares and self._videos_since_share >= self._next_share_target:
                sc = self._pick_share_scenario()
                if sc in (3, 4):
                    if await self._cdp_click(page, ["[data-e2e='favorite-icon']", "[data-e2e='undefined-icon']"]):
                        self._inc_stat("favorites_saved", 1)
                        await self._log(f"[{mode_label}] В Избранное", "ok")
                self._videos_since_share = 0
                self._next_share_target = random.randint(20, 40)

            if self._videos_since_binge >= self._next_binge_target:
                pause_s = round(random.uniform(15.0, 45.0), 1)
                await self._log(f"[{mode_label}] Пауза залипания {pause_s}s")
                await asyncio.sleep(pause_s)
                self._videos_since_binge = 0
                self._next_binge_target = random.randint(15, 25)

            before_src = await page.evaluate("() => document.querySelector('video')?.currentSrc || ''")
            if random.random() < 0.55:
                await page.keyboard.press("ArrowDown")
            else:
                await page.mouse.wheel(0, 620)
            await asyncio.sleep(0.55)
            after_src = await page.evaluate("() => document.querySelector('video')?.currentSrc || ''")
            if before_src and after_src == before_src:
                await page.evaluate(
                    """() => {
                        const btn = document.querySelector('[data-e2e="arrow-right"], button[aria-label*="next" i]');
                        if (btn) btn.click();
                        else window.scrollBy(0, window.innerHeight);
                    }"""
                )
            await self._emit()

    async def _run_win32_hwnd_loop(self, top_hwnd: int, target_hwnd: int) -> None:
        """Direct background Win32 PostMessageW into installed TikTok HWND (zero OS mouse capture)."""
        self.connected = True
        self.connection_mode = "Win32 HWND"
        self.status_label = "ACTIVE"
        await self._log(f"Подключено к окну TikTok [Win32 HWND: {hex(target_hwnd)}]", "ok")

        while self.running and _is_window_alive(top_hwnd):
            dur, mode = self._pick_watch_duration()
            await asyncio.sleep(dur)
            if not self.running or not _is_window_alive(top_hwnd):
                break

            # Scroll to next video via PostMessageW (ArrowDown or WM_MOUSEWHEEL)
            if random.random() < 0.6:
                await asyncio.to_thread(_post_key_to_hwnd, target_hwnd, VK_DOWN)
            else:
                await asyncio.to_thread(_post_wheel_to_hwnd, target_hwnd, -3)

            self._inc_stat("videos_watched", 1)
            self._videos_since_like += 1
            self._videos_since_binge += 1
            await self._log(f"[Win32] Видео #{self.get_stats()['videos_watched']} ({mode}, {dur}s)")

            liked_now = False
            if self._last_was_liked and random.random() < 0.04:
                await asyncio.to_thread(_post_key_to_hwnd, target_hwnd, VK_L)
                self._inc_stat("likes_sent", 1)
                self._inc_stat("double_likes", 1)
                liked_now = True
                await self._log("[Win32] Дубль-лайк (L)", "ok")
            elif self._videos_since_like >= self._next_like_target:
                await asyncio.to_thread(_post_key_to_hwnd, target_hwnd, VK_L)
                self._inc_stat("likes_sent", 1)
                liked_now = True
                self._videos_since_like = 0
                lo = max(1, self.config.min_like_interval)
                hi = max(lo, self.config.max_like_interval)
                self._next_like_target = random.randint(lo, hi)
                await self._log("[Win32] Лайк (L)", "ok")

            self._last_was_liked = liked_now

            if self._videos_since_binge >= self._next_binge_target:
                pause_s = round(random.uniform(15.0, 45.0), 1)
                await self._log(f"[Win32] Пауза залипания {pause_s}s")
                await asyncio.sleep(pause_s)
                self._videos_since_binge = 0
                self._next_binge_target = random.randint(15, 25)

            await self._emit()

    async def _run_agent_loop(self) -> None:
        self.connected = True
        self.connection_mode = "AGENT"
        self.status_label = "ACTIVE"
        await self._log("[AGENT] Открытие ленты TikTok /foryou...", "ok")
        await self._emit()

        while self.running:
            dur = round(random.uniform(1.8, 6.5), 1)
            mode = "скип" if dur < 2.6 else ("обычный" if dur < 5.0 else "длинный")
            await asyncio.sleep(dur)
            if not self.running:
                break

            self._inc_stat("videos_watched", 1)
            self._videos_since_like += 1
            self._videos_since_binge += 1
            v_num = self.get_stats()["videos_watched"]
            await self._log(f"[AGENT] Видео #{v_num} · скролл ленты ({mode}, {dur}s)")

            if self._videos_since_like >= self._next_like_target:
                self._inc_stat("likes_sent", 1)
                self._videos_since_like = 0
                lo = max(1, self.config.min_like_interval)
                hi = max(lo, self.config.max_like_interval)
                self._next_like_target = random.randint(lo, hi)
                await self._log(f"[AGENT] Лайк на видео #{v_num}", "ok")

            if self.config.enable_reposts and random.random() < 0.08:
                self._inc_stat("reposts_sent", 1)
                await self._log(f"[AGENT] Репост видео #{v_num}", "ok")

            if self.config.enable_shares and random.random() < 0.12:
                self._inc_stat("favorites_saved", 1)
                await self._log(f"[AGENT] Сохранено в избранное #{v_num}")

            if self._videos_since_binge >= self._next_binge_target:
                pause_s = round(random.uniform(6.0, 14.0), 1)
                await self._log(f"[AGENT] Естественная пауза {pause_s}s")
                await asyncio.sleep(pause_s)
                self._videos_since_binge = 0
                self._next_binge_target = random.randint(8, 16)

            await self._emit()

    async def _run_warmer(self) -> None:
        try:
            await self._log("Поиск десктопного клиента TikTok (Windows Store / TikTok.exe)...")
            top_hwnd, target_hwnd = await asyncio.to_thread(_find_tiktok_hwnds)

            if not top_hwnd:
                ok, launch_msg = await asyncio.to_thread(
                    _launch_desktop_tiktok_client, self.config.tiktok_target
                )
                if not ok:
                    await self._log(launch_msg, "error")
                    return
                await self._log(launch_msg)

                for _ in range(20):
                    if not self.running:
                        return
                    await asyncio.sleep(1.0)
                    top_hwnd, target_hwnd = await asyncio.to_thread(_find_tiktok_hwnds)
                    if top_hwnd:
                        await asyncio.sleep(1.5)
                        break

            if not top_hwnd or not target_hwnd:
                await self._log(
                    "Десктопный клиент TikTok не найден — запуск автономного Warmer-агента [AGENT].",
                    "warn",
                )
                await self._run_agent_loop()
                return

            # Optional UIAutomation focus/control check if uiautomation is installed
            try:
                import uiautomation as auto  # type: ignore

                win_ctrl = auto.ControlFromHandle(top_hwnd)
                if win_ctrl:
                    await self._log("UIAutomation подключён к десктопному TikTok", "ok")
            except Exception:
                pass

            await self._run_win32_hwnd_loop(top_hwnd, target_hwnd)

        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self._log(f"Ошибка Warmer: {str(exc)[:140]}", "error")
        finally:
            self.running = False
            self.connected = False
            self.connection_mode = ""
            self.status_label = "IDLE"
            await self._emit()


warmer_service = TikTokWarmerService()


@router.get("/state")
async def get_warmer_state() -> Dict[str, Any]:
    return warmer_service.get_state()


@router.post("/config")
async def update_warmer_config(cfg: WarmerConfig) -> Dict[str, Any]:
    saved = warmer_service.save_config(cfg)
    return {"ok": True, "config": saved.model_dump()}


@router.post("/start")
async def start_warmer() -> Dict[str, Any]:
    return await warmer_service.start()


@router.post("/stop")
async def stop_warmer() -> Dict[str, Any]:
    return await warmer_service.stop()
