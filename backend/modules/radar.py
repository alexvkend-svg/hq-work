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

SUPPORTED_COUNTRIES = ("KZ", "RU", "BY", "GLOBAL")

NICHE_KEYWORDS = {
    "sites": [
        "сайт", "лендинг", "react", "next", "nextjs", "next.js", "wordpress",
        "tilda", "верстка", "frontend", "веб", "web", "website", "landing",
        "typescript", "javascript", "html", "css", "tailwind", "shopify",
        "webflow", "fullstack", "full-stack", "full stack",
    ],
    "bots": [
        "бот", "bot", "telegram", "aiogram", "telebot", "discord",
        "автоматизация", "automation", "парсер", "скрипт", "scraper",
        "scraping", "n8n", "zapier", "webhook", "chatbot",
    ],
    "design": [
        "дизайн", "design", "designer", "figma", "ui", "ux", "логотип",
        "logo", "баннер", "оформление", "презентация", "branding", "graphic",
    ],
    "editing": [
        "монтаж", "видео", "video", "editor", "editing", "reels", "shorts",
        "premiere", "after effects", "capcut", "motion", "youtube", "davinci",
    ],
    "smm": [
        "smm", "таргет", "реклама", "продвижение", "контент", "tiktok",
        "marketing", "social media", "seo", "growth", "copywriting",
    ],
    "scripts": [
        "python", "скрипт", "script", "парсинг", "scraping", "parser",
        "api", "интеграция", "integration", "fastapi", "selenium",
        "playwright", "nodejs", "node.js", "backend", "automation",
    ],
}

TELEGRAM_CHANNELS_BY_COUNTRY = {
    "KZ": ["freelance_kz", "it_kz_jobs", "kz_freelance"],
    "RU": ["freelance_ru_orders", "dev_orders_cis", "work_for_it"],
    "BY": ["freelance_by", "it_belarus_jobs"],
    "GLOBAL": ["remote_dev_jobs", "remotedevjobs", "freelance_remote_jobs"],
}

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
}


class RadarFilterRequest(BaseModel):
    countries: List[str] = ["KZ", "RU", "BY", "GLOBAL"]
    niches: List[str] = ["sites", "bots", "scripts"]
    keywords: List[str] = []
    stop_words: List[str] = []
    min_budget: int = 0
    telegram_channels: List[str] = []


def _normalize_country(code: str) -> Optional[str]:
    c = (code or "").strip().upper()
    if c == "UA":
        return "GLOBAL"
    if c in SUPPORTED_COUNTRIES:
        return c
    return None


def _normalize_countries(countries: List[str]) -> List[str]:
    if not countries:
        return list(SUPPORTED_COUNTRIES)
    normalized: List[str] = []
    for raw in countries:
        c = _normalize_country(raw)
        if c and c not in normalized:
            normalized.append(c)
    return normalized


def _extract_budget_num(text: str) -> int:
    if not text:
        return 0
    cleaned = text.replace(" ", "").replace("\xa0", "")
    cleaned = re.sub(r"(?<=\d),(?=\d{3}\b)", "", cleaned)
    k_match = re.search(r"(\d+(?:[.,]\d+)?)\s*k\b", cleaned, re.IGNORECASE)
    if k_match:
        val = int(float(k_match.group(1).replace(",", ".")) * 1000)
    else:
        nums = re.findall(r"\d+", cleaned)
        if not nums:
            return 0
        val = int(nums[0])
    lower = text.lower()
    if "$" in text or "usd" in lower:
        return val * 95
    if "€" in text or "eur" in lower:
        return val * 105
    if "£" in text or "gbp" in lower:
        return val * 120
    if "₸" in text or "kzt" in lower or "тг" in lower:
        return int(val * 0.2)
    if "byn" in lower:
        return val * 30
    if "грн" in lower or "uah" in lower:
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


async def _fetch_remoteok(client: httpx.AsyncClient) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://remoteok.com/api", headers=HEADERS)
        r.raise_for_status()
        data = r.json()
        if not isinstance(data, list):
            return {"source": "RemoteOK", "status": "ok", "items": []}
        for job in data:
            if not isinstance(job, dict) or not job.get("position") or not job.get("url"):
                continue
            position = str(job.get("position", "")).strip()
            company = str(job.get("company", "")).strip()
            title = f"{position} — {company}" if company else position
            url = str(job.get("url", "")).strip()
            sal_min = int(job.get("salary_min") or 0)
            sal_max = int(job.get("salary_max") or 0)
            if sal_min > 0 and sal_max > 0:
                budget = f"${sal_min:,} - ${sal_max:,}"
                budget_num = sal_max * 95
            elif sal_max > 0 or sal_min > 0:
                val = sal_max or sal_min
                budget = f"${val:,}"
                budget_num = val * 95
            else:
                budget = "Remote / Negotiable"
                budget_num = 0
            tags = [str(t).strip() for t in (job.get("tags") or []) if t]
            loc = str(job.get("location") or "Worldwide").strip()
            raw_desc = re.sub(r"<[^>]+>", " ", str(job.get("description") or ""))
            clean_desc = re.sub(r"\s+", " ", raw_desc).strip()
            prefix = f"[{loc}] {', '.join(tags[:6])}" if tags else f"[{loc}]"
            desc = f"{prefix} · {clean_desc}"[:220] if clean_desc else prefix[:220]
            pub = str(job.get("date") or "Today")[:10]
            items.append(
                {
                    "id": _make_id("RemoteOK", url, title),
                    "source": "RemoteOK",
                    "country": "GLOBAL",
                    "title": title,
                    "budget": budget,
                    "budget_num": budget_num,
                    "url": url,
                    "niche": "dev",
                    "description": desc,
                    "published_at": pub,
                }
            )
            if len(items) >= 25:
                break
        return {"source": "RemoteOK", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": "RemoteOK", "status": "error", "error": str(exc)[:80], "items": []}


async def _fetch_weworkremotely_rss(client: httpx.AsyncClient) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://weworkremotely.com/remote-jobs.rss", headers=HEADERS)
        r.raise_for_status()
        root = ET.fromstring(r.text)
        for item in root.findall("./channel/item")[:25]:
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            if not title or not link:
                continue
            raw_desc = (item.findtext("description") or "").strip()
            clean_desc = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw_desc)).strip()
            region = (item.findtext("region") or "Anywhere").strip()
            category = (item.findtext("category") or "").strip()
            skills = (item.findtext("skills") or "").strip()
            pub = (item.findtext("pubDate") or "Recently").strip()[:16]
            m = re.search(r"(\$\s?\d[\d,.]*\s*[kK]?(?:\s*[-–]\s*\$?\s?\d[\d,.]*\s*[kK]?)?)", f"{title} {clean_desc}")
            budget = m.group(1).strip() if m else "Remote / Negotiable"
            meta = " · ".join(p for p in (f"[{region}]", category, skills) if p)
            desc = f"{meta} · {clean_desc}"[:220] if meta else clean_desc[:220]
            items.append(
                {
                    "id": _make_id("WeWorkRemotely", link, title),
                    "source": "WeWorkRemotely",
                    "country": "GLOBAL",
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": link,
                    "niche": "dev",
                    "description": desc,
                    "published_at": pub,
                }
            )
        return {"source": "WeWorkRemotely", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": "WeWorkRemotely", "status": "error", "error": str(exc)[:80], "items": []}


async def _fetch_remotive(client: httpx.AsyncClient) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://remotive.com/api/remote-jobs?limit=25", headers=HEADERS)
        r.raise_for_status()
        data = r.json()
        for job in (data.get("jobs") or [])[:25]:
            raw_title = str(job.get("title") or "").strip()
            company = str(job.get("company_name") or "").strip()
            url = str(job.get("url") or "").strip()
            if not raw_title or not url:
                continue
            title = f"{raw_title} — {company}" if company else raw_title
            salary = str(job.get("salary") or "").strip() or "Remote / Negotiable"
            tags = [str(t).strip() for t in (job.get("tags") or []) if t]
            loc = str(job.get("candidate_required_location") or "Worldwide").strip()
            raw_desc = re.sub(r"<[^>]+>", " ", str(job.get("description") or ""))
            clean_desc = re.sub(r"\s+", " ", raw_desc).strip()
            prefix = f"[{loc}] {', '.join(tags[:6])}" if tags else f"[{loc}]"
            desc = f"{prefix} · {clean_desc}"[:220] if clean_desc else prefix[:220]
            pub = str(job.get("publication_date") or "Today")[:10]
            items.append(
                {
                    "id": _make_id("Remotive", url, title),
                    "source": "Remotive",
                    "country": "GLOBAL",
                    "title": title,
                    "budget": salary,
                    "budget_num": _extract_budget_num(salary),
                    "url": url,
                    "niche": "dev",
                    "description": desc,
                    "published_at": pub,
                }
            )
        return {"source": "Remotive", "status": "ok", "items": items}
    except Exception as exc:
        return {"source": "Remotive", "status": "error", "error": str(exc)[:80], "items": []}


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
        remote_markers = (
            "удалён", "удален", "remote", "онлайн", "online",
            "фриланс", "freelance", "anywhere", "worldwide",
        )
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
            "on-site",
            "onsite",
            "in-office",
            "relocation required",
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
        countries = _normalize_countries(filters.countries)
        now = time.time()

        if not countries:
            self.last_sources = []
            self.scanning = False
            payload = {"orders": [], "sources": [], "scanned_at": now}
            if self._broadcaster:
                await self._broadcaster({"type": "radar:update", "data": payload})
            return payload

        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True) as client:
            tasks = []
            if "RU" in countries:
                tasks.append(_fetch_habr(client))
                tasks.append(_fetch_fl_rss(client))
            if "GLOBAL" in countries:
                tasks.append(_fetch_remoteok(client))
                tasks.append(_fetch_weworkremotely_rss(client))
                tasks.append(_fetch_remotive(client))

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
        seen_ids = set()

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
                norm_country = _normalize_country(str(item.get("country") or ""))
                if not norm_country or norm_country not in countries:
                    continue
                item["country"] = norm_country
                if item["id"] in seen_ids:
                    continue
                if self._matches_filters(item, filters):
                    seen_ids.add(item["id"])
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

    def get_cached(self, country: Optional[str] = None) -> Dict[str, Any]:
        if country:
            norm = _normalize_country(country)
            if not norm:
                return {"orders": [], "sources": self.last_sources}
            rows = db.fetchall(
                "SELECT * FROM orders_cache WHERE country = ? ORDER BY created_at DESC LIMIT 60",
                (norm,),
            )
            return {"orders": rows, "sources": self.last_sources}

        rows = db.fetchall("SELECT * FROM orders_cache ORDER BY created_at DESC LIMIT 60")
        normalized_rows: List[Dict[str, Any]] = []
        for row in rows:
            norm = _normalize_country(str(row.get("country") or ""))
            if not norm:
                continue
            row["country"] = norm
            normalized_rows.append(row)
        return {"orders": normalized_rows, "sources": self.last_sources}


radar_service = RadarService()


@router.get("/orders")
async def get_cached_orders(country: Optional[str] = None) -> Dict[str, Any]:
    return radar_service.get_cached(country=country)


@router.post("/scan")
async def scan_orders(filters: RadarFilterRequest) -> Dict[str, Any]:
    return await radar_service.scan(filters)
