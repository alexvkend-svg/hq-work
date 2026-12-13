import asyncio
import hashlib
import re
import time
import xml.etree.ElementTree as ET
from typing import Any, Callable, Coroutine, Dict, List, Optional

import httpx
from bs4 import BeautifulSoup
from fastapi import APIRouter
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/radar", tags=["radar"])

NICHE_KEYWORDS = {
    "sites": ["сайт", "лендинг", "react", "next", "wordpress", "tilda", "верстка", "frontend", "веб", "web"],
    "bots": ["бот", "telegram", "aiogram", "telebot", "discord", "автоматизация", "парсер", "скрипт"],
    "design": ["дизайн", "figma", "ui", "ux", "логотип", "баннер", "оформление", "презентация"],
    "editing": ["монтаж", "видео", "reels", "shorts", "premiere", "after effects", "capcut"],
    "smm": ["smm", "таргет", "реклама", "продвижение", "контент", "tiktok"],
    "scripts": ["python", "скрипт", "парсинг", "api", "интеграция", "fastapi", "selenium", "playwright"],
}

TELEGRAM_CHANNELS_BY_COUNTRY = {
    "KZ": ["freelance_kz", "it_kz_jobs", "kz_freelance"],
    "RU": ["freelance_ru_orders", "dev_orders_cis", "work_for_it"],
    "BY": ["freelance_by", "it_belarus_jobs"],
    "UA": ["freelance_ua_orders", "it_ua_freelance"],
}

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
}


class RadarFilterRequest(BaseModel):
    countries: List[str] = ["KZ", "RU", "BY", "UA"]
    niches: List[str] = ["sites", "bots", "scripts"]
    keywords: List[str] = []
    stop_words: List[str] = []
    min_budget: int = 0
    telegram_channels: List[str] = []


def _extract_budget_num(text: str) -> int:
    if not text:
        return 0
    cleaned = text.replace(" ", "").replace("\xa0", "")
    nums = re.findall(r"\d+", cleaned)
    if not nums:
        return 0
    val = int(nums[0])
    if "$" in text or "usd" in text.lower():
        return val * 95
    if "₸" in text or "kzt" in text.lower() or "тг" in text.lower():
        return int(val * 0.2)
    if "byn" in text.lower():
        return val * 30
    if "грн" in text.lower() or "uah" in text.lower():
        return int(val * 2.4)
    return val


def _make_id(source: str, url: str, title: str) -> str:
    return hashlib.sha1(f"{source}:{url}:{title}".encode("utf-8")).hexdigest()[:16]


async def _fetch_habr(client: httpx.AsyncClient) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://freelance.habr.com/tasks", headers=HEADERS)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        for el in soup.select("article.task")[:20]:
            a = el.select_one(".task__title a")
            if not a:
                continue
            title = a.get_text(strip=True)
            href = a.get("href", "")
            url = f"https://freelance.habr.com{href}" if href.startswith("/") else href
            price_el = el.select_one(".task__price")
            budget = price_el.get_text(" ", strip=True) if price_el else "Договорная"
            time_el = el.select_one(".params__published-at")
            pub = time_el.get_text(strip=True) if time_el else "Сегодня"
            items.append(
                {
                    "id": _make_id("Habr", url, title),
                    "source": "Habr Freelance",
                    "country": "RU",
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": url,
                    "niche": "dev",
                    "description": "",
                    "published_at": pub,
                }
            )
        return {"source": "Habr Freelance", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": "Habr Freelance", "status": "error", "error": str(exc)[:80], "items": []}


async def _fetch_fl_rss(client: httpx.AsyncClient) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://www.fl.ru/rss/all.xml?category=5", headers=HEADERS)
        r.raise_for_status()
        root = ET.fromstring(r.text)
        for item in root.findall("./channel/item")[:20]:
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            desc = (item.findtext("description") or "").strip()
            pub = (item.findtext("pubDate") or "Недавно").strip()[:16]
            m = re.search(r"Бюджет:\s*([^<\n]+)", desc) or re.search(r"(\d[\d\s]+\s*(?:руб|₽|\$))", title)
            budget = m.group(1).strip() if m else "Договорная"
            items.append(
                {
                    "id": _make_id("FL.ru", link, title),
                    "source": "FL.ru",
                    "country": "RU",
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": link,
                    "niche": "dev",
                    "description": re.sub(r"<[^>]+>", " ", desc)[:160],
                    "published_at": pub,
                }
            )
        return {"source": "FL.ru", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": "FL.ru", "status": "error", "error": str(exc)[:80], "items": []}


async def _fetch_freelancehunt(client: httpx.AsyncClient) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://freelancehunt.com/projects", headers=HEADERS)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        for row in soup.select("table.project-list tr")[:20]:
            a = row.select_one("a.biggest") or row.select_one("a[href*='/project/']")
            if not a:
                continue
            title = a.get_text(strip=True)
            url = a.get("href", "")
            if url.startswith("/"):
                url = f"https://freelancehunt.com{url}"
            price_el = row.select_one(".price") or row.select_one("td:nth-child(2)")
            budget = price_el.get_text(" ", strip=True) if price_el else "Договорная"
            items.append(
                {
                    "id": _make_id("Freelancehunt", url, title),
                    "source": "Freelancehunt",
                    "country": "UA",
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": url,
                    "niche": "dev",
                    "description": "",
                    "published_at": "Сегодня",
                }
            )
        return {"source": "Freelancehunt", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": "Freelancehunt", "status": "error", "error": str(exc)[:80], "items": []}


async def _fetch_telegram_channel(client: httpx.AsyncClient, channel: str, country: str) -> Dict[str, Any]:
    clean = channel.lstrip("@").strip()
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get(f"https://t.me/s/{clean}", headers=HEADERS)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        for msg in soup.select(".tgme_widget_message_wrap")[-12:]:
            txt_el = msg.select_one(".tgme_widget_message_text")
            if not txt_el:
                continue
            text = txt_el.get_text(" ", strip=True)
            if len(text) < 20:
                continue
            link_el = msg.select_one("a.tgme_widget_message_date")
            url = link_el.get("href", f"https://t.me/{clean}") if link_el else f"https://t.me/{clean}"
            title = text[:90] + ("..." if len(text) > 90 else "")
            m = re.search(r"(\d[\d\s]{2,}\s*(?:₽|руб|₸|тг|kzt|\$|usd|byn|грн))", text, re.IGNORECASE)
            budget = m.group(1).strip() if m else "В сообщении"
            items.append(
                {
                    "id": _make_id(f"tg:{clean}", url, title),
                    "source": f"@{clean}",
                    "country": country,
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": url,
                    "niche": "tg",
                    "description": text[:200],
                    "published_at": "Telegram",
                }
            )
        return {"source": f"@{clean}", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": f"@{clean}", "status": "error", "error": str(exc)[:80], "items": []}


class RadarService:
    def __init__(self) -> None:
        self.scanning = False
        self.last_sources: List[Dict[str, Any]] = []
        self._broadcaster: Optional[Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]] = None

    def set_broadcaster(self, fn: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]) -> None:
        self._broadcaster = fn

    def _is_online_only(self, item: Dict[str, Any]) -> bool:
        text = f"{item.get('title', '')} {item.get('description', '')}".lower()
        remote_markers = ("удалён", "удален", "remote", "онлайн", "online", "фриланс", "freelance")
        if any(m in text for m in remote_markers):
            return True
        offline_markers = (
            "в офис",
            "офис ",
            "работа в офисе",
            "гибрид",
            "личные встречи",
            "личная встреча",
            "на месте",
            "переезд",
            "выезд к заказчику",
            "город:",
            "г. москва",
            "г. алматы",
            "г. астана",
            "г. киев",
            "г. минск",
            "г. санкт-петербург",
            "полный день в офисе",
        )
        return not any(m in text for m in offline_markers)

    def _matches_filters(self, item: Dict[str, Any], filters: RadarFilterRequest) -> bool:
        if not self._is_online_only(item):
            return False
        haystack = f"{item['title']} {item.get('description', '')}".lower()

        for stop in filters.stop_words:
            s = stop.strip().lower()
            if s and s in haystack:
                return False

        if filters.min_budget > 0 and item["budget_num"] > 0 and item["budget_num"] < filters.min_budget:
            return False

        # Keywords & niches matching
        kw_pool = [k.strip().lower() for k in filters.keywords if k.strip()]
        for n in filters.niches:
            kw_pool.extend(NICHE_KEYWORDS.get(n, []))

        if kw_pool:
            if not any(k in haystack for k in kw_pool):
                return False

        return True

    async def scan(self, filters: RadarFilterRequest) -> Dict[str, Any]:
        self.scanning = True
        countries = [c.upper() for c in filters.countries] or ["KZ", "RU", "BY", "UA"]

        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True) as client:
            tasks = []
            if "RU" in countries:
                tasks.append(_fetch_habr(client))
                tasks.append(_fetch_fl_rss(client))
            if "UA" in countries:
                tasks.append(_fetch_freelancehunt(client))

            seen_ch = set()
            for c in countries:
                for ch in TELEGRAM_CHANNELS_BY_COUNTRY.get(c, []):
                    if ch not in seen_ch:
                        seen_ch.add(ch)
                        tasks.append(_fetch_telegram_channel(client, ch, c))

            for custom_ch in filters.telegram_channels:
                clean = custom_ch.lstrip("@").strip()
                if clean and clean not in seen_ch:
                    seen_ch.add(clean)
                    tasks.append(_fetch_telegram_channel(client, clean, countries[0]))

            results = await asyncio.gather(*tasks, return_exceptions=True)

        sources_status: List[Dict[str, Any]] = []
        matched: List[Dict[str, Any]] = []
        now = time.time()

        for res in results:
            if isinstance(res, Exception):
                continue
            sources_status.append(
                {
                    "source": res["source"],
                    "status": res["status"],
                    "count": len(res.get("items", [])),
                    "error": res.get("error"),
                }
            )
            for item in res.get("items", []):
                if item["country"] not in countries:
                    continue
                if self._matches_filters(item, filters):
                    item["online"] = True
                    matched.append(item)
                    db.execute(
                        """
                        INSERT OR REPLACE INTO orders_cache
                        (id, source, country, title, budget, budget_num, url, niche, description, published_at, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            item["id"],
                            item["source"],
                            item["country"],
                            item["title"],
                            item["budget"],
                            item["budget_num"],
                            item["url"],
                            item["niche"],
                            item["description"],
                            item["published_at"],
                            now,
                        ),
                    )

        self.last_sources = sources_status
        self.scanning = False

        payload = {"orders": matched[:60], "sources": sources_status, "scanned_at": now}
        if self._broadcaster:
            await self._broadcaster({"type": "radar:update", "data": payload})
        return payload

    def get_cached(self) -> Dict[str, Any]:
        rows = db.fetchall("SELECT * FROM orders_cache ORDER BY created_at DESC LIMIT 60")
        return {"orders": rows, "sources": self.last_sources}


radar_service = RadarService()


@router.get("/orders")
async def get_cached_orders() -> Dict[str, Any]:
    return radar_service.get_cached()


@router.post("/scan")
async def scan_orders(filters: RadarFilterRequest) -> Dict[str, Any]:
    return await radar_service.scan(filters)
