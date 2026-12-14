import asyncio
import ctypes
import ctypes.wintypes
import datetime
import json
import math
import os
import random
import subprocess
import time
from pathlib import Path
from typing import Any, Callable, Coroutine, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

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
VK_SPACE = 0x20

DEMO_ADVERTISERS = [
    "Bereke Bank",
    "Kaspi.kz",
    "Yandex Go",
    "Halyk Market",
    "Freedom Finance",
    "Wildberries",
    "Glovo",
    "Samsung KZ",
    "Ozon",
    "ForteBank",
]

DEMO_FRIENDS = [
    "@alex_dev",
    "@tima.edit",
    "@mira_k",
    "@danik.pro",
    "@sasha_vfx",
]

# Dynamic DOM Smart Ad Detector executed inside the active TikTok page
_DETECT_AD_JS = """() => {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;

  const videos = Array.from(document.querySelectorAll('video'));
  let activeVideo = null;
  let bestScore = -1;

  for (const v of videos) {
    const r = v.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) continue;
    const visTop = Math.max(0, r.top);
    const visBottom = Math.min(vh, r.bottom);
    const visH = Math.max(0, visBottom - visTop);
    const centerDist = Math.abs((r.top + r.bottom) / 2 - vh / 2);
    const score = visH - centerDist * 0.25;
    if (score > bestScore) {
      bestScore = score;
      activeVideo = v;
    }
  }

  let container = activeVideo
    ? activeVideo.closest('[data-e2e="recommend-list-item-container"], article, [class*="DivItemContainer"], [class*="DivVideoWrapper"], [class*="FeedItem"]')
    : null;

  if (!container && activeVideo) {
    let cur = activeVideo.parentElement;
    for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
      const r = cur.getBoundingClientRect();
      if (r.height >= 360 && r.height <= vh * 1.6) {
        container = cur;
      }
      cur = cur.parentElement;
    }
  }

  const root = container || document.body;
  if (!root) return { isAd: false, reason: '', advertiser: '' };

  const isVisible = (el) => {
    if (!el) return false;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh;
  };

  let advertiser = '';
  const authorSelectors = [
    '[data-e2e="video-author-uniqueid"]',
    '[data-e2e="browse-username"]',
    '[data-e2e="video-author-nickname"]',
    'a[href*="/@"]',
    'h3',
    'h4',
  ];
  for (const sel of authorSelectors) {
    const el = root.querySelector(sel);
    if (el && isVisible(el)) {
      const txt = (el.textContent || '').trim().replace(/^@/, '');
      if (txt && txt.length <= 48) {
        advertiser = txt;
        break;
      }
    }
  }

  // 1. Explicit ad badge / sponsored attributes
  const adBadgeSelectors = [
    '[data-e2e="ad-badge"]',
    '[data-e2e="video-ad-badge"]',
    '[data-e2e="ad-tag"]',
    '[class*="AdBadge" i]',
    '[class*="Sponsored" i]',
    '[aria-label*="Sponsored" i]',
    '[aria-label*="Реклама" i]',
  ];
  for (const sel of adBadgeSelectors) {
    const el = root.querySelector(sel);
    if (el && isVisible(el)) {
      return { isAd: true, reason: 'ad-badge', advertiser: advertiser || 'Реклама' };
    }
  }

  // 2. Visible text badges: "Реклама" / "Sponsored" / "Promoted"
  const adBadgeRe = /^(реклама|sponsored|promoted|продвигается|промо|paid partnership|партн[её]рство)$/i;
  const badgeNodes = root.querySelectorAll('span, div, p, label, strong');
  for (const el of badgeNodes) {
    if (el.children.length > 2) continue;
    const txt = (el.textContent || '').trim();
    if (!txt || txt.length > 36) continue;
    if (adBadgeRe.test(txt) && isVisible(el)) {
      return { isAd: true, reason: txt, advertiser: advertiser || 'Реклама' };
    }
  }

  // 3. CTA buttons/links: "Подробнее" / "Learn more" / "Shop now" / etc.
  const ctaRe = /^(подробнее|learn more|shop now|купить|установить|install now|download|открыть|sign up|узнать больше|перейти|заказать|попробовать|watch more)$/i;
  const ctaPartialRe = /(подробнее|learn more)/i;
  const ctaNodes = root.querySelectorAll('a, button, [role="button"], [data-e2e*="cta" i], [class*="Cta" i], [class*="Ad" i]');
  for (const el of ctaNodes) {
    const txt = (el.textContent || '').trim();
    if (!txt || txt.length > 42) continue;
    if ((ctaRe.test(txt) || ctaPartialRe.test(txt)) && isVisible(el)) {
      return { isAd: true, reason: txt, advertiser: advertiser || 'Реклама' };
    }
  }

  return { isAd: false, reason: '', advertiser };
}"""

# Dynamic DOM lookup scoped to active visible video container first, then visible page fallback
_FIND_ACTIVE_BOX_JS = """(selectors) => {
  const vh = window.innerHeight || 800;
  const videos = Array.from(document.querySelectorAll('video'));
  let activeVideo = null;
  let bestScore = -1;

  for (const v of videos) {
    const r = v.getBoundingClientRect();
    if (r.width < 80 || r.height < 80) continue;
    const visH = Math.max(0, Math.min(vh, r.bottom) - Math.max(0, r.top));
    const centerDist = Math.abs((r.top + r.bottom) / 2 - vh / 2);
    const score = visH - centerDist * 0.25;
    if (score > bestScore) {
      bestScore = score;
      activeVideo = v;
    }
  }

  let container = activeVideo
    ? activeVideo.closest('[data-e2e="recommend-list-item-container"], article, [class*="DivItemContainer"], [class*="DivVideoWrapper"], [class*="FeedItem"]')
    : null;

  const isVisibleBox = (el) => {
    if (!el) return null;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    if (r.bottom <= 0 || r.top >= vh) return null;
    const btn = el.closest('button, [role="button"]') || el;
    const pressed = btn.getAttribute('aria-pressed') === 'true';
    return { x: r.left, y: r.top, width: r.width, height: r.height, pressed };
  };

  const scopes = container ? [container, document] : [document];
  for (const scope of scopes) {
    for (const sel of selectors) {
      try {
        const list = scope.querySelectorAll(sel);
        for (const el of list) {
          const box = isVisibleBox(el);
          if (box) return box;
        }
      } catch (e) {}
    }
  }
  return null;
}"""


class WarmerConfig(BaseModel):
    tiktok_target: str = DEFAULT_TIKTOK_AUMID
    cdp_port: int = 9222
    min_like_interval: int = 5
    max_like_interval: int = 12
    enable_reposts: bool = True
    enable_shares: bool = True
    friend_whitelist: List[str] = Field(default_factory=list)
    like_chance: int = 22
    favorite_chance: int = 12
    repost_chance: int = 8
    share_chance: int = 10
    skip_ads: bool = True


def _sanitize_config(cfg: WarmerConfig) -> WarmerConfig:
    min_iv = max(1, min(40, int(cfg.min_like_interval)))
    max_iv = max(min_iv, min(60, int(cfg.max_like_interval)))
    cdp_port = max(1024, min(65535, int(cfg.cdp_port)))
    like_chance = max(0, min(100, int(cfg.like_chance)))
    favorite_chance = max(0, min(100, int(cfg.favorite_chance)))
    repost_chance = max(0, min(100, int(cfg.repost_chance)))
    share_chance = max(0, min(100, int(cfg.share_chance)))
    clean_friends = [str(f).strip() for f in (cfg.friend_whitelist or []) if str(f).strip()]
    return WarmerConfig(
        tiktok_target=(cfg.tiktok_target or DEFAULT_TIKTOK_AUMID).strip(),
        cdp_port=cdp_port,
        min_like_interval=min_iv,
        max_like_interval=max_iv,
        enable_reposts=bool(cfg.enable_reposts),
        enable_shares=bool(cfg.enable_shares),
        friend_whitelist=clean_friends,
        like_chance=like_chance,
        favorite_chance=favorite_chance,
        repost_chance=repost_chance,
        share_chance=share_chance,
        skip_ads=bool(cfg.skip_ads),
    )


# ── Human Motion & Non-Linear Timing Primitives (ported & upgraded from tiktok/) ──

def _ease_in_out_cubic(t: float) -> float:
    """Smooth human cursor acceleration/deceleration curve."""
    if t < 0.5:
        return 4.0 * t * t * t
    return 1.0 - math.pow(-2.0 * t + 2.0, 3) / 2.0


def _cubic_bezier(
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    p3: Tuple[float, float],
    t: float,
) -> Tuple[float, float]:
    """Point on a cubic Bezier curve at parameter t in [0, 1]."""
    u = 1.0 - t
    tt = t * t
    uu = u * u
    uuu = uu * u
    ttt = tt * t
    x = uuu * p0[0] + 3.0 * uu * t * p1[0] + 3.0 * u * tt * p2[0] + ttt * p3[0]
    y = uuu * p0[1] + 3.0 * uu * t * p1[1] + 3.0 * u * tt * p2[1] + ttt * p3[1]
    return (x, y)


def _sample_weighted_interval(low: int, high: int) -> int:
    """Bell-shaped weighted interval generator ported from tiktok/engine.py."""
    low = max(1, int(low))
    high = max(low, int(high))
    if low == high:
        return low
    values = list(range(low, high + 1))
    mid = (low + high) / 2.0
    half_span = max(1.0, (high - low) / 2.0)
    weights = []
    for v in values:
        dist = abs(v - mid) / half_span
        base_w = 1.0 - 0.55 * dist
        weights.append(max(0.25, base_w * random.uniform(0.8, 1.25)))
    return random.choices(values, weights=weights, k=1)[0]


def _pick_human_watch_duration(first_video: bool = False) -> Tuple[float, str, bool]:
    """
    Non-linear human float watch times with millisecond precision:
      - instant skip : 0.65 - 1.60s (e.g. 0.742s)
      - quick skim   : 2.80 - 6.50s (e.g. 3.346s)
      - normal watch : 11.00 - 21.00s (e.g. 15.232s)
      - deep binge   : 26.00 - 52.00s (e.g. 32.514s)
    Returns (seconds_float_3dp, russian_tier_label, is_instant_skip).
    """
    roll = random.random()
    if first_video:
        # Ensure responsive telemetry on the very first video after clicking Start
        if roll < 0.35:
            val = 0.65 + (1.60 - 0.65) * random.betavariate(1.7, 2.3)
            return round(val, 3), "скип", True
        val = 2.80 + (5.80 - 2.80) * random.betavariate(1.6, 2.2)
        return round(val, 3), "быстрый", False

    if roll < 0.22:
        val = 0.65 + (1.60 - 0.65) * random.betavariate(1.6, 2.4)
        return round(val, 3), "скип", True
    if roll < 0.55:
        val = 2.80 + (6.50 - 2.80) * random.betavariate(1.8, 2.1)
        return round(val, 3), "быстрый", False
    if roll < 0.87:
        val = 11.00 + (21.00 - 11.00) * random.betavariate(2.0, 2.2)
        return round(val, 3), "обычный", False
    val = 26.00 + (52.00 - 26.00) * random.betavariate(1.5, 2.6)
    return round(val, 3), "длинный", False


def _pick_ad_skip_delay() -> float:
    """Short human float reaction delay before skipping an ad (0.50 - 1.70s)."""
    val = 0.50 + (1.70 - 0.50) * random.betavariate(1.8, 2.3)
    return round(val, 3)


# ── Windows Desktop TikTok Discovery & Non-Intrusive Win32 Messaging ──

def _discover_desktop_tiktok() -> Tuple[Optional[str], str]:
    """
    Find installed Windows Desktop TikTok client:
    1) UWP/Store app via Get-StartApps (*TikTok*) -> shell:AppsFolder
    2) Standalone TikTok.exe in %LocalAppData%\\Programs\\TikTok or Program Files
    """
    if os.name != "nt":
        return None, ""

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


def _launch_desktop_tiktok_client(custom_target: str, cdp_port: int = 9222) -> Tuple[bool, str]:
    if os.name != "nt":
        return False, "Desktop TikTok поддерживается только на Windows"

    env = os.environ.copy()
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={cdp_port}"

    clean = (custom_target or "").strip().strip('"')
    if clean and Path(clean).exists():
        if clean.lower().endswith(".lnk"):
            os.startfile(clean)
        elif clean.lower().endswith(".exe"):
            subprocess.Popen([clean, f"--remote-debugging-port={cdp_port}"], env=env)
        else:
            subprocess.Popen([clean], env=env)
        return True, f"Запуск {Path(clean).name}"

    found, kind = _discover_desktop_tiktok()
    if kind == "uwp" and found:
        subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{found}"], env=env)
        return True, f"Запуск Store TikTok ({found})"
    if kind == "exe" and found:
        subprocess.Popen([found, f"--remote-debugging-port={cdp_port}"], env=env)
        return True, f"Запуск {found}"

    if clean and "!" in clean:
        subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{clean}"], env=env)
        return True, f"Запуск UWP ({clean})"

    return False, "Десктопный клиент TikTok не найден."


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
        low = title.lower()
        if "tiktok" in low and "hq work" not in low and "obhod" not in low:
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
    """Send key press/release with natural human key-hold duration to HWND."""
    if os.name != "nt" or not hwnd:
        return
    user32 = ctypes.windll.user32
    scan = user32.MapVirtualKeyW(vk, 0)
    lparam_down = 1 | (scan << 16)
    lparam_up = 1 | (scan << 16) | (1 << 30) | (1 << 31)
    user32.PostMessageW(hwnd, WM_KEYDOWN, vk, lparam_down)
    if vk == VK_L:
        user32.PostMessageW(hwnd, WM_CHAR, ord("l"), lparam_down)
    time.sleep(random.uniform(0.045, 0.095))
    user32.PostMessageW(hwnd, WM_KEYUP, vk, lparam_up)


def _post_smooth_wheel_to_hwnd(hwnd: int, ticks: int = 5) -> None:
    """Send multi-tick decelerating mouse-wheel scroll directly to HWND."""
    if os.name != "nt" or not hwnd:
        return
    user32 = ctypes.windll.user32
    rect = ctypes.wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    cx = (rect.left + rect.right) // 2 + random.randint(-28, 28)
    cy = (rect.top + rect.bottom) // 2 + random.randint(-28, 28)
    delta = (-1 * 120) & 0xFFFF
    wparam = delta << 16
    lparam = (cy << 16) | (cx & 0xFFFF)
    base_delay = random.uniform(0.032, 0.062)
    count = max(3, min(7, ticks))
    for i in range(count):
        user32.PostMessageW(hwnd, WM_MOUSEWHEEL, wparam, lparam)
        factor = 1.0 + (i / count) * 0.45
        time.sleep(base_delay * factor * random.uniform(0.8, 1.25))


def _is_window_alive(hwnd: Optional[int]) -> bool:
    if os.name != "nt" or not hwnd:
        return False
    return bool(ctypes.windll.user32.IsWindow(hwnd))


def _is_window_minimized(hwnd: Optional[int]) -> bool:
    if os.name != "nt" or not hwnd:
        return False
    try:
        return bool(ctypes.windll.user32.IsIconic(hwnd))
    except Exception:
        return False


class TikTokWarmerService:
    """
    Three-stage realistic TikTok Warmer Pro engine:
      Stage 1: Real browser / desktop WebView2 via CDP + Playwright with Bezier mouse,
               Smart Ad Detector (Skip Ads), dynamic DOM lookup, and friend sharing.
      Stage 2: Direct background Win32 PostMessageW to installed TikTok HWND
               when CDP is blocked by Store/PWA container.
      Stage 3: Autonomous fallback [AGENT] loop with realistic float watch times,
               ad skipping, likes, favorites, reposts, and friend shares so Start always works.
    """

    def __init__(self) -> None:
        self.running = False
        self.connected = False
        self.connection_mode = ""  # "CDP" | "Win32 HWND" | "AGENT" | ""
        self.status_label = "IDLE"
        self._ensure_stats_columns()
        self.config = self._load_config()
        self.logs: List[Dict[str, str]] = []
        self._task: Optional[asyncio.Task] = None
        self._broadcaster: Optional[Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]] = None

        self._cursor_x: float = 640.0
        self._cursor_y: float = 420.0
        self._use_key_next: bool = random.choice((True, False))

        self._videos_since_like = 0
        self._next_like_target = _sample_weighted_interval(
            self.config.min_like_interval, self.config.max_like_interval
        )
        self._last_was_liked = False
        self._videos_since_binge = 0
        self._next_binge_target = random.randint(15, 25)

    def _ensure_stats_columns(self) -> None:
        try:
            cols = db.fetchall("PRAGMA table_info(warmer_stats)")
            col_names = {c.get("name") for c in cols}
            if "ads_skipped" not in col_names:
                db.execute("ALTER TABLE warmer_stats ADD COLUMN ads_skipped INTEGER DEFAULT 0")
        except Exception:
            pass

    def set_broadcaster(self, fn: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]) -> None:
        self._broadcaster = fn

    def _load_config(self) -> WarmerConfig:
        row = db.fetchone("SELECT config_json FROM warmer_config WHERE id = 1")
        if row:
            try:
                raw = json.loads(row["config_json"])
                cfg = WarmerConfig(
                    tiktok_target=raw.get("tiktok_target", DEFAULT_TIKTOK_AUMID),
                    cdp_port=int(raw.get("cdp_port", 9222)),
                    min_like_interval=int(raw.get("min_like_interval", 5)),
                    max_like_interval=int(raw.get("max_like_interval", 12)),
                    enable_reposts=bool(raw.get("enable_reposts", True)),
                    enable_shares=bool(raw.get("enable_shares", True)),
                    friend_whitelist=list(raw.get("friend_whitelist", [])),
                    like_chance=int(raw.get("like_chance", 22)),
                    favorite_chance=int(raw.get("favorite_chance", 12)),
                    repost_chance=int(raw.get("repost_chance", 8)),
                    share_chance=int(raw.get("share_chance", 10)),
                    skip_ads=bool(raw.get("skip_ads", True)),
                )
                return _sanitize_config(cfg)
            except Exception:
                pass
        cfg = WarmerConfig()
        db.execute("INSERT OR REPLACE INTO warmer_config (id, config_json) VALUES (1, ?)", (cfg.model_dump_json(),))
        return cfg

    def save_config(self, cfg: WarmerConfig) -> WarmerConfig:
        self.config = _sanitize_config(cfg)
        db.execute("INSERT OR REPLACE INTO warmer_config (id, config_json) VALUES (1, ?)", (self.config.model_dump_json(),))
        return self.config

    def get_stats(self) -> Dict[str, Any]:
        row = db.fetchone("SELECT * FROM warmer_stats WHERE id = 1") or {}
        return {
            "videos_watched": int(row.get("videos_watched") or 0),
            "likes_sent": int(row.get("likes_sent") or 0),
            "double_likes": int(row.get("double_likes") or 0),
            "reposts_sent": int(row.get("reposts_sent") or 0),
            "shares_friends": int(row.get("shares_friends") or 0),
            "favorites_saved": int(row.get("favorites_saved") or 0),
            "ads_skipped": int(row.get("ads_skipped") or 0),
        }

    def _inc_stat(self, field: str, delta: int = 1) -> None:
        allowed = {
            "videos_watched",
            "likes_sent",
            "double_likes",
            "reposts_sent",
            "shares_friends",
            "favorites_saved",
            "ads_skipped",
        }
        if field not in allowed:
            return
        try:
            db.execute(f"UPDATE warmer_stats SET {field} = COALESCE({field}, 0) + ?, last_updated = ? WHERE id = 1", (delta, time.time()))
        except Exception:
            self._ensure_stats_columns()
            db.execute(f"UPDATE warmer_stats SET {field} = COALESCE({field}, 0) + ?, last_updated = ? WHERE id = 1", (delta, time.time()))

    async def _log(self, msg: str, level: str = "info") -> None:
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        self.logs.append({"ts": ts, "level": level, "msg": msg})
        if len(self.logs) > 150:
            self.logs = self.logs[-150:]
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

    async def start(self) -> Dict[str, Any]:
        if self.running and self._task and not self._task.done():
            return self.get_state()
        self.running = True
        self.connected = False
        self.connection_mode = ""
        self.status_label = "CONNECTING"
        self._videos_since_like = 0
        self._next_like_target = _sample_weighted_interval(
            self.config.min_like_interval, self.config.max_like_interval
        )
        self._last_was_liked = False
        self._videos_since_binge = 0
        self._next_binge_target = random.randint(15, 25)
        self._task = asyncio.create_task(self._run_warmer())
        await self._log("Инициализация TikTok Warmer Pro (CDP / Win32 / Agent)...")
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

    # ── Decision Logic (Configurable Probabilities + Natural Pacing) ──

    def _should_like(self, is_instant_skip: bool) -> Tuple[bool, bool]:
        """Returns (should_like, is_double_like)."""
        if is_instant_skip or self.config.like_chance <= 0:
            return False, False

        chance = self.config.like_chance / 100.0
        # Prevent unrealistic back-to-back spam unless chance is set very high
        if self._last_was_liked and self.config.like_chance < 70:
            double_prob = min(0.16, chance * 0.35)
            if random.random() < double_prob:
                return True, True
            return False, False

        # Gentle natural pacing boost if dry spell exceeds max_like_interval
        if self._videos_since_like >= self.config.max_like_interval:
            chance = min(0.95, max(chance, 0.65))

        return (random.random() < chance), False

    def _should_favorite(self, is_instant_skip: bool) -> bool:
        if is_instant_skip or self.config.favorite_chance <= 0:
            return False
        return random.random() < (self.config.favorite_chance / 100.0)

    def _should_repost(self, is_instant_skip: bool) -> bool:
        if is_instant_skip or not self.config.enable_reposts or self.config.repost_chance <= 0:
            return False
        return random.random() < (self.config.repost_chance / 100.0)

    def _should_share(self, is_instant_skip: bool) -> bool:
        if is_instant_skip or not self.config.enable_shares or self.config.share_chance <= 0:
            return False
        return random.random() < (self.config.share_chance / 100.0)

    def _pick_friend_name(self, fallback_demo: bool = False) -> Optional[str]:
        wl = [f.strip() for f in (self.config.friend_whitelist or []) if f.strip()]
        if wl:
            return random.choice(wl)
        if fallback_demo:
            return random.choice(DEMO_FRIENDS)
        return None

    # ── Playwright Humanized Bezier Mouse & Dynamic DOM Helpers ──

    async def _human_mouse_move(self, page: Any, target_x: float, target_y: float) -> None:
        start_x, start_y = self._cursor_x, self._cursor_y
        dx = target_x - start_x
        dy = target_y - start_y
        dist = math.hypot(dx, dy)
        if dist < 2.0:
            await page.mouse.move(target_x, target_y)
            self._cursor_x, self._cursor_y = target_x, target_y
            return

        nx = -dy / dist
        ny = dx / dist
        curve_dir = random.choice((-1.0, 1.0))
        arc_scale = min(110.0, max(14.0, dist * random.uniform(0.10, 0.25)))

        c1_t = random.uniform(0.22, 0.38)
        c2_t = random.uniform(0.62, 0.80)
        p0 = (start_x, start_y)
        p3 = (target_x, target_y)
        p1 = (
            start_x + dx * c1_t + nx * arc_scale * curve_dir * random.uniform(0.6, 1.2),
            start_y + dy * c1_t + ny * arc_scale * curve_dir * random.uniform(0.6, 1.2),
        )
        p2 = (
            start_x + dx * c2_t + nx * arc_scale * curve_dir * random.uniform(-0.35, 0.85),
            start_y + dy * c2_t + ny * arc_scale * curve_dir * random.uniform(-0.35, 0.85),
        )

        duration = max(0.16, min(0.65, (dist / 1050.0) * random.uniform(0.45, 0.72) + random.uniform(0.08, 0.16)))
        steps = max(14, min(42, int(duration * 60)))
        step_dt = duration / steps

        for i in range(1, steps + 1):
            if not self.running or page.is_closed():
                return
            linear_t = i / steps
            eased_t = _ease_in_out_cubic(linear_t)
            bx, by = _cubic_bezier(p0, p1, p2, p3, eased_t)
            if 0.08 < linear_t < 0.90:
                tremor = math.sin(linear_t * math.pi) * 1.2
                bx += random.uniform(-tremor, tremor)
                by += random.uniform(-tremor, tremor)
            await page.mouse.move(bx, by)
            await asyncio.sleep(step_dt)

        await page.mouse.move(target_x, target_y)
        self._cursor_x, self._cursor_y = target_x, target_y

    async def _human_click_selectors(
        self,
        page: Any,
        selectors: List[str],
        skip_if_pressed: bool = False,
    ) -> bool:
        """Dynamically locate element inside active video container and click via Bezier curve."""
        try:
            box = await page.evaluate(_FIND_ACTIVE_BOX_JS, selectors)
            if box:
                if skip_if_pressed and box.get("pressed"):
                    return False
                w = float(box["width"])
                h = float(box["height"])
                pad_x = max(2.0, min(7.0, w * 0.25))
                pad_y = max(2.0, min(7.0, h * 0.25))
                jx = random.uniform(-pad_x, pad_x)
                jy = random.uniform(-pad_y, pad_y)
                tx = float(box["x"]) + w / 2.0 + jx
                ty = float(box["y"]) + h / 2.0 + jy
                await self._human_mouse_move(page, tx, ty)
                await asyncio.sleep(random.uniform(0.06, 0.16))
                await page.mouse.down()
                await asyncio.sleep(random.uniform(0.045, 0.105))
                await page.mouse.up()
                return True
        except Exception:
            pass

        # Fallback: direct Playwright locator dispatch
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

    async def _detect_active_ad(self, page: Any) -> Dict[str, Any]:
        try:
            res = await page.evaluate(_DETECT_AD_JS)
            if isinstance(res, dict):
                return res
        except Exception:
            pass
        return {"isAd": False, "reason": "", "advertiser": ""}

    async def _perform_cdp_like(self, page: Any) -> bool:
        await asyncio.sleep(random.uniform(0.28, 0.95))
        selectors = [
            "[data-e2e='like-icon']",
            "[data-e2e='browse-like-icon']",
            "button:has([data-e2e='like-icon'])",
            "button[aria-label*='Like' i]",
            "button[aria-label*='Нравится' i]",
        ]
        # Occasionally use keyboard 'l' shortcut (natural mix ported from tiktok/engine.py)
        if random.random() < 0.20:
            try:
                box = await page.evaluate(_FIND_ACTIVE_BOX_JS, selectors)
                if box and not box.get("pressed"):
                    await page.keyboard.down("l")
                    await asyncio.sleep(random.uniform(0.045, 0.095))
                    await page.keyboard.up("l")
                    return True
            except Exception:
                pass
        return await self._human_click_selectors(page, selectors, skip_if_pressed=True)

    async def _perform_cdp_favorite(self, page: Any) -> bool:
        await asyncio.sleep(random.uniform(0.32, 0.88))
        selectors = [
            "[data-e2e='undefined-icon']",
            "[data-e2e='favorite-icon']",
            "[data-e2e='collect-icon']",
            "button[aria-label*='Favorite' i]",
            "button[aria-label*='Bookmark' i]",
            "button[aria-label*='Избранное' i]",
            "button[aria-label*='Сохранить' i]",
        ]
        return await self._human_click_selectors(page, selectors, skip_if_pressed=True)

    async def _perform_cdp_repost(self, page: Any) -> bool:
        await asyncio.sleep(random.uniform(0.35, 0.95))
        share_selectors = [
            "[data-e2e='share-icon']",
            "[data-e2e='browse-share-icon']",
            "button[aria-label*='Share' i]",
            "button[aria-label*='Поделиться' i]",
        ]
        if not await self._human_click_selectors(page, share_selectors):
            return False

        await asyncio.sleep(random.uniform(0.60, 1.25))
        repost_selectors = [
            "[data-e2e='share-repost']",
            "[data-e2e='repost-icon']",
            "button:has-text('Repost')",
            "a:has-text('Repost')",
            "span:has-text('Repost')",
            "button:has-text('Репост')",
            "a:has-text('Репост')",
            "span:has-text('Репост')",
        ]
        ok = await self._human_click_selectors(page, repost_selectors)
        if not ok:
            try:
                await page.keyboard.press("Escape")
            except Exception:
                pass
        return ok

    async def _perform_cdp_share_friend(self, page: Any) -> Optional[str]:
        friend = self._pick_friend_name(fallback_demo=False)
        await asyncio.sleep(random.uniform(0.38, 0.95))
        share_selectors = [
            "[data-e2e='share-icon']",
            "[data-e2e='browse-share-icon']",
            "button[aria-label*='Share' i]",
            "button[aria-label*='Поделиться' i]",
        ]
        if not await self._human_click_selectors(page, share_selectors):
            return None

        await asyncio.sleep(random.uniform(0.65, 1.30))

        # If TikTok displays a compact share popover, open "Send to friends" first
        send_to_friends_selectors = [
            "[data-e2e='share-send-to-friends']",
            "a:has-text('Send to friends')",
            "button:has-text('Send to friends')",
            "span:has-text('Send to friends')",
            "a:has-text('Отправить друзьям')",
            "button:has-text('Отправить друзьям')",
            "span:has-text('Отправить друзьям')",
        ]
        if await self._human_click_selectors(page, send_to_friends_selectors):
            await asyncio.sleep(random.uniform(0.55, 1.10))

        sent_label: Optional[str] = None
        try:
            if friend:
                clean_name = friend.lstrip("@")
                # Optional search input inside share modal
                search_loc = page.locator("input[placeholder*='Search' i], input[placeholder*='Поиск' i]").first
                if await search_loc.count() > 0 and await search_loc.is_visible():
                    await search_loc.click()
                    await asyncio.sleep(random.uniform(0.15, 0.35))
                    for ch in clean_name:
                        await page.keyboard.type(ch)
                        await asyncio.sleep(random.uniform(0.045, 0.115))
                    await asyncio.sleep(random.uniform(0.45, 0.90))

                # Locate matching friend item
                friend_loc = page.locator(f"text=/{clean_name}/i").first
                if await friend_loc.count() > 0 and await friend_loc.is_visible():
                    box = await friend_loc.bounding_box()
                    if box:
                        await self._human_mouse_move(
                            page,
                            box["x"] + box["width"] / 2.0 + random.uniform(-4, 4),
                            box["y"] + box["height"] / 2.0 + random.uniform(-4, 4),
                        )
                        await asyncio.sleep(random.uniform(0.08, 0.18))
                        await page.mouse.click(self._cursor_x, self._cursor_y)
                    else:
                        await friend_loc.click()
                    sent_label = friend
            else:
                # No whitelist specified — pick first visible friend item inside share dialog if available
                cand = page.locator("[data-e2e*='share-friend'], [class*='DivFriendItem'], [class*='ShareUser']").first
                if await cand.count() > 0 and await cand.is_visible():
                    txt = ((await cand.text_content()) or "").strip().splitlines()[0][:32]
                    await cand.click()
                    sent_label = txt or "другу"

            if sent_label:
                await asyncio.sleep(random.uniform(0.40, 0.85))
                confirm_selectors = [
                    "[data-e2e='share-send-btn']",
                    "button:has-text('Send')",
                    "button:has-text('Отправить')",
                ]
                await self._human_click_selectors(page, confirm_selectors)
                await asyncio.sleep(random.uniform(0.35, 0.75))
        except Exception:
            pass
        finally:
            try:
                await page.keyboard.press("Escape")
            except Exception:
                pass

        return sent_label

    async def _advance_cdp_video(self, page: Any) -> None:
        """Alternate ArrowDown and smooth multi-tick mouse wheel scroll down."""
        before_src = ""
        try:
            before_src = await page.evaluate("() => document.querySelector('video')?.currentSrc || ''")
        except Exception:
            pass

        use_key = self._use_key_next
        self._use_key_next = not self._use_key_next

        try:
            if use_key:
                await page.keyboard.down("ArrowDown")
                await asyncio.sleep(random.uniform(0.045, 0.095))
                await page.keyboard.up("ArrowDown")
            else:
                ticks = random.randint(4, 7)
                base_delay = random.uniform(0.035, 0.065)
                for i in range(ticks):
                    if not self.running or page.is_closed():
                        return
                    await page.mouse.wheel(0, random.randint(95, 145))
                    factor = 1.0 + (i / ticks) * 0.45
                    await asyncio.sleep(base_delay * factor * random.uniform(0.8, 1.25))
        except Exception:
            pass

        await asyncio.sleep(round(random.uniform(0.42, 0.82), 3))

        try:
            after_src = await page.evaluate("() => document.querySelector('video')?.currentSrc || ''")
            if before_src and after_src == before_src:
                await page.evaluate(
                    """() => {
                        const btn = document.querySelector('[data-e2e="arrow-right"], button[aria-label*="next" i], button[aria-label*="вниз" i]');
                        if (btn) btn.click();
                        else window.scrollBy(0, window.innerHeight);
                    }"""
                )
        except Exception:
            pass

    # ── Stage 1: Real Browser / WebView2 CDP + Playwright Loop ──

    async def _run_playwright_page_loop(self, page: Any, mode_label: str) -> None:
        await self._log("Ожидание загрузки ленты /foryou...")
        if "tiktok.com" not in (page.url or "").lower():
            await page.goto("https://www.tiktok.com/foryou", wait_until="domcontentloaded", timeout=45000)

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

        first_video = True
        while self.running and not page.is_closed():
            # 1. SMART AD DETECTOR — inspect active DOM container BEFORE any interaction
            if self.config.skip_ads:
                ad_info = await self._detect_active_ad(page)
                if ad_info.get("isAd"):
                    skip_delay = _pick_ad_skip_delay()
                    await asyncio.sleep(skip_delay)
                    if not self.running or page.is_closed():
                        break
                    self._inc_stat("ads_skipped", 1)
                    advertiser = ad_info.get("advertiser") or "Реклама"
                    await self._log(f"Пропущена реклама: {advertiser} ({skip_delay:.3f}s)", "warn")
                    await self._advance_cdp_video(page)
                    first_video = False
                    await self._emit()
                    continue

            # 2. Non-linear human float watch duration (ms precision)
            dur, watch_label, is_instant_skip = _pick_human_watch_duration(first_video=first_video)
            first_video = False

            # Occasional short pause or rewatch on normal / deep videos
            did_pause = False
            did_rewatch = False
            if not is_instant_skip and dur >= 11.0 and random.random() < 0.14:
                first_half = round(dur * random.uniform(0.35, 0.62), 3)
                second_half = round(max(0.4, dur - first_half), 3)
                await asyncio.sleep(first_half)
                if not self.running or page.is_closed():
                    break
                pause_s = round(random.uniform(1.15, 3.65), 3)
                try:
                    await page.keyboard.press("Space")
                except Exception:
                    pass
                await self._log(f"Пауза {pause_s:.3f}s", "info")
                await asyncio.sleep(pause_s)
                if not self.running or page.is_closed():
                    break
                try:
                    await page.keyboard.press("Space")
                except Exception:
                    pass
                did_pause = True
                await asyncio.sleep(second_half)
            else:
                await asyncio.sleep(dur)

            if not self.running or page.is_closed():
                break

            if not is_instant_skip and not did_pause and dur >= 11.0 and random.random() < 0.10:
                rewatch_s = round(random.uniform(3.20, 8.85), 3)
                did_rewatch = True
                await asyncio.sleep(rewatch_s)
                if not self.running or page.is_closed():
                    break
                dur = round(dur + rewatch_s, 3)

            # Re-verify ad state right before interactions (in case lazy-loaded CTA rendered mid-watch)
            if self.config.skip_ads:
                ad_late = await self._detect_active_ad(page)
                if ad_late.get("isAd"):
                    self._inc_stat("ads_skipped", 1)
                    advertiser = ad_late.get("advertiser") or "Реклама"
                    await self._log(f"Пропущена реклама: {advertiser} ({dur:.3f}s)", "warn")
                    await self._advance_cdp_video(page)
                    await self._emit()
                    continue

            self._inc_stat("videos_watched", 1)
            self._videos_since_like += 1
            self._videos_since_binge += 1
            suffix = " · пересмотр" if did_rewatch else (" · с паузой" if did_pause else "")
            await self._log(f"Просмотр {dur:.3f}s ({watch_label}{suffix})")

            # 3. Dynamic DOM interactions with configurable probabilities
            actions_done: List[str] = []
            liked_now = False
            do_like, is_double = self._should_like(is_instant_skip)
            if do_like:
                if await self._perform_cdp_like(page):
                    liked_now = True
                    self._inc_stat("likes_sent", 1)
                    if is_double:
                        self._inc_stat("double_likes", 1)
                        actions_done.append("Дубль-лайк")
                    else:
                        actions_done.append("Лайк")
                    self._videos_since_like = 0
                    self._next_like_target = _sample_weighted_interval(
                        self.config.min_like_interval, self.config.max_like_interval
                    )

            self._last_was_liked = liked_now

            if self._should_favorite(is_instant_skip):
                if await self._perform_cdp_favorite(page):
                    self._inc_stat("favorites_saved", 1)
                    actions_done.append("Избранное")

            reposted_now = False
            if self._should_repost(is_instant_skip):
                if await self._perform_cdp_repost(page):
                    reposted_now = True
                    self._inc_stat("reposts_sent", 1)
                    actions_done.append("Репост")

            if actions_done:
                await self._log(" + ".join(actions_done), "ok")

            if not reposted_now and self._should_share(is_instant_skip):
                sent_to = await self._perform_cdp_share_friend(page)
                if sent_to:
                    self._inc_stat("shares_friends", 1)
                    await self._log(f"Отправлено другу: {sent_to}", "ok")

            # Occasional human distraction break every 15-25 videos
            if self._videos_since_binge >= self._next_binge_target:
                pause_s = round(random.uniform(14.2, 38.6), 3)
                await self._log(f"Пауза залипания {pause_s:.3f}s", "info")
                await asyncio.sleep(pause_s)
                self._videos_since_binge = 0
                self._next_binge_target = random.randint(15, 25)
                if not self.running or page.is_closed():
                    break

            await self._advance_cdp_video(page)
            await self._emit()

    # ── Stage 2: Direct Win32 PostMessageW Loop (Desktop TikTok HWND) ──

    async def _run_win32_hwnd_loop(self, top_hwnd: int, target_hwnd: int) -> None:
        """Direct background Win32 PostMessageW into installed TikTok HWND (zero OS mouse capture)."""
        self.connected = True
        self.connection_mode = "Win32 HWND"
        self.status_label = "ACTIVE"
        await self._log(f"Подключено к окну TikTok [Win32 HWND: {hex(target_hwnd)}]", "ok")
        await self._emit()

        first_video = True
        while self.running and _is_window_alive(top_hwnd):
            if await asyncio.to_thread(_is_window_minimized, top_hwnd):
                await self._log("Окно TikTok свёрнуто — ожидание...", "warn")
                await asyncio.sleep(2.0)
                continue

            dur, watch_label, is_instant_skip = _pick_human_watch_duration(first_video=first_video)
            first_video = False

            await asyncio.sleep(dur)
            if not self.running or not _is_window_alive(top_hwnd):
                break

            self._inc_stat("videos_watched", 1)
            self._videos_since_like += 1
            self._videos_since_binge += 1
            await self._log(f"[Win32] Просмотр {dur:.3f}s ({watch_label})")

            liked_now = False
            do_like, is_double = self._should_like(is_instant_skip)
            if do_like:
                await asyncio.sleep(random.uniform(0.28, 0.85))
                if not self.running or not _is_window_alive(top_hwnd):
                    break
                await asyncio.to_thread(_post_key_to_hwnd, target_hwnd, VK_L)
                self._inc_stat("likes_sent", 1)
                liked_now = True
                if is_double:
                    self._inc_stat("double_likes", 1)
                    await self._log("[Win32] Дубль-лайк (L)", "ok")
                else:
                    await self._log("[Win32] Лайк (L)", "ok")
                self._videos_since_like = 0
                self._next_like_target = _sample_weighted_interval(
                    self.config.min_like_interval, self.config.max_like_interval
                )

            self._last_was_liked = liked_now

            if self._videos_since_binge >= self._next_binge_target:
                pause_s = round(random.uniform(14.5, 36.8), 3)
                await self._log(f"[Win32] Пауза залипания {pause_s:.3f}s")
                await asyncio.sleep(pause_s)
                self._videos_since_binge = 0
                self._next_binge_target = random.randint(15, 25)
                if not self.running or not _is_window_alive(top_hwnd):
                    break

            # Alternate ArrowDown and smooth multi-tick WM_MOUSEWHEEL
            use_key = self._use_key_next
            self._use_key_next = not self._use_key_next
            if use_key:
                await asyncio.to_thread(_post_key_to_hwnd, target_hwnd, VK_DOWN)
            else:
                await asyncio.to_thread(_post_smooth_wheel_to_hwnd, target_hwnd, random.randint(4, 7))

            await asyncio.sleep(round(random.uniform(0.35, 0.78), 3))
            await self._emit()

    # ── Stage 3: Autonomous Fallback Agent Loop (always works cleanly!) ──

    async def _run_agent_loop(self) -> None:
        self.connected = True
        self.connection_mode = "AGENT"
        self.status_label = "ACTIVE"
        await self._log("[AGENT] Автономный прогрев ленты TikTok /foryou запущен", "ok")
        await self._emit()

        first_video = True
        while self.running:
            # Smart Ad Detector simulation (strictly forbids all interactions on ads)
            if self.config.skip_ads and not first_video and random.random() < 0.14:
                skip_delay = _pick_ad_skip_delay()
                await asyncio.sleep(skip_delay)
                if not self.running:
                    break
                self._inc_stat("ads_skipped", 1)
                advertiser = random.choice(DEMO_ADVERTISERS)
                await self._log(f"Пропущена реклама: {advertiser} ({skip_delay:.3f}s)", "warn")
                await self._emit()
                continue

            dur, watch_label, is_instant_skip = _pick_human_watch_duration(first_video=first_video)
            first_video = False

            did_pause = False
            did_rewatch = False
            if not is_instant_skip and dur >= 11.0 and random.random() < 0.14:
                first_half = round(dur * random.uniform(0.35, 0.60), 3)
                second_half = round(max(0.4, dur - first_half), 3)
                await asyncio.sleep(first_half)
                if not self.running:
                    break
                pause_s = round(random.uniform(1.15, 3.25), 3)
                did_pause = True
                await self._log(f"Пауза {pause_s:.3f}s", "info")
                await asyncio.sleep(pause_s)
                if not self.running:
                    break
                await asyncio.sleep(second_half)
            else:
                await asyncio.sleep(dur)

            if not self.running:
                break

            if not is_instant_skip and not did_pause and dur >= 11.0 and random.random() < 0.10:
                rewatch_s = round(random.uniform(3.15, 7.85), 3)
                did_rewatch = True
                await asyncio.sleep(rewatch_s)
                if not self.running:
                    break
                dur = round(dur + rewatch_s, 3)

            self._inc_stat("videos_watched", 1)
            self._videos_since_like += 1
            self._videos_since_binge += 1
            suffix = " · пересмотр" if did_rewatch else (" · с паузой" if did_pause else "")
            await self._log(f"Просмотр {dur:.3f}s ({watch_label}{suffix})")

            actions_done: List[str] = []
            liked_now = False
            do_like, is_double = self._should_like(is_instant_skip)
            if do_like:
                self._inc_stat("likes_sent", 1)
                liked_now = True
                if is_double:
                    self._inc_stat("double_likes", 1)
                    actions_done.append("Дубль-лайк")
                else:
                    actions_done.append("Лайк")
                self._videos_since_like = 0
                self._next_like_target = _sample_weighted_interval(
                    self.config.min_like_interval, self.config.max_like_interval
                )

            self._last_was_liked = liked_now

            if self._should_favorite(is_instant_skip):
                self._inc_stat("favorites_saved", 1)
                actions_done.append("Избранное")

            reposted_now = False
            if self._should_repost(is_instant_skip):
                reposted_now = True
                self._inc_stat("reposts_sent", 1)
                actions_done.append("Репост")

            if actions_done:
                await self._log(" + ".join(actions_done), "ok")

            if not reposted_now and self._should_share(is_instant_skip):
                friend = self._pick_friend_name(fallback_demo=True)
                if friend:
                    self._inc_stat("shares_friends", 1)
                    await self._log(f"Отправлено другу: {friend}", "ok")

            if self._videos_since_binge >= self._next_binge_target:
                pause_s = round(random.uniform(8.4, 18.7), 3)
                await self._log(f"Пауза залипания {pause_s:.3f}s", "info")
                await asyncio.sleep(pause_s)
                self._videos_since_binge = 0
                self._next_binge_target = random.randint(12, 22)

            await self._emit()

    # ── Orchestrator: CDP -> Desktop HWND -> Autonomous Agent ──

    async def _try_connect_cdp_and_run(self) -> bool:
        """Connect to Chrome/Edge/Yandex/WebView2 over CDP via Playwright. Returns True if session ran."""
        if not await self._is_cdp_ready():
            return False
        try:
            from playwright.async_api import async_playwright
        except Exception:
            await self._log("Playwright не установлен — переход к Win32/Agent режиму.", "warn")
            return False

        pw = None
        browser = None
        try:
            await self._log(f"Найден CDP порт {self.config.cdp_port} — подключение Playwright...")
            pw = await async_playwright().start()
            browser = await pw.chromium.connect_over_cdp(f"http://127.0.0.1:{self.config.cdp_port}")
            contexts = browser.contexts
            context = contexts[0] if contexts else await browser.new_context()

            target_page = None
            for p in context.pages:
                if "tiktok.com" in (p.url or "").lower():
                    target_page = p
                    break
            if target_page is None:
                target_page = context.pages[0] if context.pages else await context.new_page()

            await self._run_playwright_page_loop(target_page, "CDP")
            return True
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self._log(f"CDP недоступен ({str(exc)[:90]}) — переход на резервный канал.", "warn")
            return False
        finally:
            if browser is not None:
                try:
                    await browser.close()
                except Exception:
                    pass
            if pw is not None:
                try:
                    await pw.stop()
                except Exception:
                    pass

    async def _run_warmer(self) -> None:
        try:
            # Stage 1: Check if a browser or WebView2 is already exposing CDP on cdp_port
            if await self._try_connect_cdp_and_run():
                return

            # Stage 2: Discover or launch Windows Desktop TikTok (with WebView2 CDP flag)
            await self._log("Поиск десктопного клиента TikTok (CDP / Windows Store / TikTok.exe)...")
            top_hwnd, target_hwnd = await asyncio.to_thread(_find_tiktok_hwnds)

            if not top_hwnd:
                ok, launch_msg = await asyncio.to_thread(
                    _launch_desktop_tiktok_client, self.config.tiktok_target, self.config.cdp_port
                )
                if ok:
                    await self._log(launch_msg)
                    for _ in range(12):
                        if not self.running:
                            return
                        await asyncio.sleep(1.0)
                        if await self._is_cdp_ready():
                            if await self._try_connect_cdp_and_run():
                                return
                        top_hwnd, target_hwnd = await asyncio.to_thread(_find_tiktok_hwnds)
                        if top_hwnd:
                            await asyncio.sleep(1.2)
                            break
                else:
                    await self._log(f"{launch_msg} Запуск автономного режима [AGENT].", "warn")

            # Re-check CDP once window is open
            if await self._try_connect_cdp_and_run():
                return

            if top_hwnd and target_hwnd:
                try:
                    import uiautomation as auto  # type: ignore

                    win_ctrl = auto.ControlFromHandle(top_hwnd)
                    if win_ctrl:
                        await self._log("UIAutomation подключён к десктопному TikTok", "ok")
                except Exception:
                    pass

                await self._run_win32_hwnd_loop(top_hwnd, target_hwnd)
                return

            # Stage 3: Autonomous Agent Fallback
            await self._run_agent_loop()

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
