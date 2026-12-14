import asyncio
import hashlib
import html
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
CIS_COUNTRIES = ("KZ", "RU", "BY")

NICHE_KEYWORDS = {
    "sites": [
        "сайт", "сделать сайт", "лендинг", "react", "next", "nextjs", "next.js", "wordpress",
        "tilda", "верстка", "вёрстка", "frontend", "веб", "web", "website", "landing",
        "typescript", "javascript", "html", "css", "tailwind", "shopify",
        "webflow", "fullstack", "full-stack", "full stack", "оптимизировать",
        "оптимизация", "ускорить", "пофиксить", "доработать", "доработка",
    ],
    "bots": [
        "бот", "сделать бота", "telegram бот", "телеграм бот", "tg bot", "bot",
        "telegram", "mini app", "мини-апп", "aiogram", "telebot", "discord",
        "автоматизация", "automation", "парсер", "парсинг", "скрипт", "scraper",
        "scraping", "n8n", "zapier", "webhook", "chatbot", "чат-бот",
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
        "python", "скрипт", "script", "парсер", "парсинг", "scraping", "parser",
        "написать программу", "программа", "api", "интеграция", "integration",
        "fastapi", "selenium", "playwright", "nodejs", "node.js", "backend",
        "automation", "автоматизация", "оптимизировать", "ускорить",
        "пофиксить", "доработать", "доработка",
    ],
}

TELEGRAM_CHANNELS_BY_COUNTRY = {
    "KZ": ["freelance_kz", "kz_freelance", "zakazy_kz", "freelance_birzha_kz"],
    "RU": ["freelance_ru_orders", "dev_orders_cis", "work_for_it"],
    "BY": ["freelance_by", "it_belarus_jobs"],
    "GLOBAL": ["remote_dev_jobs", "remotedevjobs", "freelance_remote_jobs"],
}

# Strict corporate / office / full-time vacancy stop-words (case-insensitive)
# Rejected unconditionally for KZ, RU, BY so only genuine freelance orders appear.
CORPORATE_VACANCY_STOP_WORDS = (
    "в штат",
    "офис",
    "график 5/2",
    "5/2",
    "senior",
    "middle",
    "junior",
    "team lead",
    "тимлид",
    "компания:",
    "город:",
    "зарплата:",
    "опыт от",
    "опыт работы от",
    "трудоустройство",
    "оформление по тк",
    "вакансия",
    "резюме",
    "full-time",
    "фулл-тайм",
    "system administrator",
    "devops",
    "hr ",
    "ищем разработчика в команду",
)

# KZ / KZT & quick-dev freelance matching indicators for KZ-suitable tasks
KZ_KZT_MARKERS = (
    "₸",
    "тенге",
    "kzt",
    "kaspi",
    "каспи",
    "freedom",
    "казахстан",
)

KZ_QUICK_DEV_INTENTS = (
    # сайты / лендинги
    "сделать сайт",
    "лендинг",
    "верстка",
    "вёрстка",
    "tilda",
    "react",
    "html",
    # боты / mini apps
    "сделать бота",
    "telegram бот",
    "телеграм бот",
    "tg bot",
    "mini app",
    # скрипты / парсеры / программы
    "написать программу",
    "скрипт",
    "парсер",
    "автоматизация",
    "python",
    # доработка / оптимизация
    "оптимизировать",
    "ускорить",
    "пофиксить",
    "доработать",
)

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
}

_EMOJI_PREFIX_RE = re.compile(
    r"^(?:[\s\u200d\ufe0f]|"
    r"[💼🏢📍🔥⚡🚀💰📌📢✅❗🔴🟢🟡🔵👉💻🌐🎯🆕⭐🌟💎🛠⚙️🧩📝💬📣🔎📲🤖🖥🧑‍💻👨‍💻👩‍💻🏷💳💵💸])+"
)
_INLINE_DECOR_EMOJI_RE = re.compile(r"[💼🏢📍🔥⚡🚀💰📌📢✅❗🔴🟢👉💻🌐🎯🆕⭐🌟💎🛠⚙️🧩📝💬📣🔎📲🤖🖥🏷💳💵💸]\ufe0f?")
_BOILERPLATE_FIELD_RE = re.compile(
    r"(?:^|[\n|•·/])\s*(?:компания|город|локация|зарплата|занятость|формат(?:\s+работы)?|опыт(?:\s+работы)?)\s*:\s*[^\n|•·/]+",
    re.IGNORECASE,
)
_TITLE_BUDGET_PAREN_RE = re.compile(r"\(\s*Бюджет\s*:[^)]*\)", re.IGNORECASE)
_TITLE_FOR_ALL_RE = re.compile(r"\(\s*для\s+всех\s*\)", re.IGNORECASE)
_HASHTAG_RE = re.compile(r"(?:^|\s)#[\wа-яА-ЯёЁ-]+")
_KZ_WORD_RE = re.compile(r"(?:\.kz\b|\bkz\b)", re.IGNORECASE)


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


def _is_corporate_vacancy(text: str) -> bool:
    if not text:
        return False
    unescaped = html.unescape(text)
    normalized = re.sub(r"\s+", " ", unescaped).lower()
    for stop in CORPORATE_VACANCY_STOP_WORDS:
        if stop in normalized:
            return True
    # Also catch standalone HR labels (e.g. "HR-менеджер", "HR:", "HR\n")
    if re.search(r"(?:^|[\s(/|•·])hr(?:[\s\-:/.,)]|$)", normalized):
        return True
    return False


def _is_kz_suitable_freelance(text: str) -> bool:
    if not text or _is_corporate_vacancy(text):
        return False
    lower = html.unescape(text).lower()
    if any(marker in lower for marker in KZ_KZT_MARKERS):
        return True
    if _KZ_WORD_RE.search(lower):
        return True
    if any(intent in lower for intent in KZ_QUICK_DEV_INTENTS):
        return True
    return False


def _clean_order_text(text: str, *, is_title: bool = False, max_len: int = 180) -> str:
    if not text:
        return ""
    cleaned = html.unescape(text)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = cleaned.replace("\xa0", " ")
    cleaned = _INLINE_DECOR_EMOJI_RE.sub(" ", cleaned)
    cleaned = _EMOJI_PREFIX_RE.sub("", cleaned).strip()
    cleaned = _BOILERPLATE_FIELD_RE.sub(" ", cleaned)
    cleaned = _HASHTAG_RE.sub(" ", cleaned)
    if is_title:
        cleaned = _TITLE_BUDGET_PAREN_RE.sub("", cleaned)
        cleaned = _TITLE_FOR_ALL_RE.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    cleaned = _EMOJI_PREFIX_RE.sub("", cleaned).strip()
    cleaned = cleaned.strip(" -–—|/·:,;•")
    if max_len and len(cleaned) > max_len:
        cleaned = cleaned[: max_len - 1].rstrip(" -–—|/·:,;") + "…"
    return cleaned


def _format_num_str(raw: str) -> str:
    s = raw.replace("\xa0", " ").strip()
    s = re.sub(r"\s+", "", s)
    if re.fullmatch(r"\d{4,}", s):
        return f"{int(s):,}".replace(",", " ")
    return raw.strip()


def _normalize_budget(raw_budget: str, full_text: str = "", country: str = "") -> str:
    raw = html.unescape(raw_budget or "").replace("\xa0", " ").strip()
    combined = html.unescape(f"{raw} {full_text or ''}").replace("\xa0", " ")
    lower_combined = combined.lower()

    # 1. Explicit KZT / tenge amount (prioritize highlighting with ₸)
    kzt_range = re.search(
        r"(\d[\d\s.,]{0,12}(?:\s*(?:k|к|тыс\.?))?\s*[-–—]\s*\d[\d\s.,]{0,12}(?:\s*(?:k|к|тыс\.?))?)\s*(?:₸|тенге|тг\.?|kzt)\b",
        combined,
        re.IGNORECASE,
    )
    if kzt_range:
        amt = re.sub(r"\s+", " ", kzt_range.group(1)).strip()
        return f"{amt} ₸"

    kzt_single = re.search(
        r"(?:(от|до)\s+)?(\d[\d\s.,]{1,12}(?:\s*(?:k|к|тыс\.?))?)\s*(?:₸|тенге|тг\.?|kzt)\b",
        combined,
        re.IGNORECASE,
    ) or re.search(r"₸\s*(\d[\d\s.,]{1,12})", combined)
    if kzt_single:
        if len(kzt_single.groups()) == 2:
            prefix = (kzt_single.group(1) or "").strip()
            num_part = _format_num_str(kzt_single.group(2))
            return f"{prefix} {num_part} ₸".strip()
        return f"{_format_num_str(kzt_single.group(1))} ₸"

    # 2. Check raw_budget if present and meaningful
    if raw and raw.lower() not in ("договорная", "в сообщении", "remote / negotiable", "по договоренности", "по договорённости"):
        # Normalize currency symbols inside raw budget
        rub_m = re.search(
            r"(?:(от|до)\s+)?(\d[\d\s.,]*(?:\s*[-–—]\s*\d[\d\s.,]*)?)\s*(?:₽|руб(?:лей|ля|\.)?|rub|р\.)",
            raw,
            re.IGNORECASE,
        )
        if rub_m:
            prefix = (rub_m.group(1) or "").strip()
            num_part = re.sub(r"\s+", " ", rub_m.group(2)).strip()
            if "-" not in num_part and "–" not in num_part and "—" not in num_part:
                num_part = _format_num_str(num_part)
            return f"{prefix} {num_part} ₽".strip()

        usd_m = re.search(
            r"(?:(от|до)\s+)?(?:\$\s*(\d[\d\s.,]*[kK]?(?:\s*[-–—]\s*\$?\s*\d[\d\s.,]*[kK]?)?)|(\d[\d\s.,]*[kK]?)\s*(?:\$|usd|usdt))",
            raw,
            re.IGNORECASE,
        )
        if usd_m:
            prefix = (usd_m.group(1) or "").strip()
            val = (usd_m.group(2) or usd_m.group(3) or "").strip()
            val = _format_num_str(val) if re.fullmatch(r"[\d\s]+", val) else val
            return f"{prefix} ${val}".strip()

        eur_m = re.search(r"(?:€\s*(\d[\d\s.,]*)|(\d[\d\s.,]*)\s*(?:€|eur))", raw, re.IGNORECASE)
        if eur_m:
            val = (eur_m.group(1) or eur_m.group(2) or "").strip()
            return f"€{_format_num_str(val)}"

        byn_m = re.search(r"(\d[\d\s.,]*)\s*byn\b", raw, re.IGNORECASE)
        if byn_m:
            return f"{_format_num_str(byn_m.group(1))} BYN"

        cleaned_raw = re.sub(r"\s+", " ", raw).strip()
        if cleaned_raw:
            return cleaned_raw

    # 3. Extract RUB / USD / BYN from full_text if raw was empty/generic
    rub_full = re.search(r"(?:(от|до)\s+)?(\d[\d\s]{2,10})\s*(?:₽|руб(?:лей|ля|\.)?|rub)\b", combined, re.IGNORECASE)
    if rub_full:
        prefix = (rub_full.group(1) or "").strip()
        return f"{prefix} {_format_num_str(rub_full.group(2))} ₽".strip()

    usd_full = re.search(r"(?:\$\s*(\d[\d\s.,]{1,8})|(\d[\d\s.,]{1,8})\s*(?:\$|usd|usdt)\b)", combined, re.IGNORECASE)
    if usd_full:
        val = (usd_full.group(1) or usd_full.group(2) or "").strip()
        return f"${_format_num_str(val)}"

    # 4. KZ-specific KZT/Kaspi highlight when no explicit numeric sum is specified
    if country.upper() == "KZ":
        if "kaspi" in lower_combined or "каспи" in lower_combined:
            return "Kaspi · ₸"
        if any(m in lower_combined for m in ("₸", "тенге", "kzt", "freedom")):
            return "Оплата в ₸"

    return "Remote / Negotiable" if country.upper() == "GLOBAL" else "Договорная"


def _extract_budget_num(text: str) -> int:
    if not text:
        return 0
    unescaped = html.unescape(text)
    cleaned = unescaped.replace(" ", "").replace("\xa0", "")
    cleaned = re.sub(r"(?<=\d),(?=\d{3}\b)", "", cleaned)
    k_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:k|к|тыс\.?)\b", cleaned, re.IGNORECASE)
    if k_match:
        val = int(float(k_match.group(1).replace(",", ".")) * 1000)
    else:
        nums = re.findall(r"\d+", cleaned)
        if not nums:
            return 0
        val = int(nums[0])
    lower = unescaped.lower()
    if "$" in unescaped or "usd" in lower or "usdt" in lower:
        return val * 95
    if "€" in unescaped or "eur" in lower:
        return val * 105
    if "£" in unescaped or "gbp" in lower:
        return val * 120
    if "₸" in unescaped or "kzt" in lower or "тг" in lower or "тенге" in lower:
        return int(val * 0.2)
    if "byn" in lower:
        return val * 30
    if "грн" in lower or "uah" in lower:
        return int(val * 2.4)
    return val


def _make_id(source: str, url: str, title: str) -> str:
    return hashlib.sha1(f"{source}:{url}:{title}".encode("utf-8")).hexdigest()[:16]


async def _fetch_habr(
    client: httpx.AsyncClient,
    country: str = "RU",
    kz_filter: bool = False,
) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    source_name = "Habr Freelance"
    try:
        r = await client.get("https://freelance.habr.com/tasks", headers=HEADERS)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        for el in soup.select("article.task")[:25]:
            a = el.select_one(".task__title a")
            if not a:
                continue
            raw_title = a.get_text(" ", strip=True)
            href = a.get("href", "")
            url = f"https://freelance.habr.com{href}" if href.startswith("/") else href
            price_el = el.select_one(".task__price")
            raw_budget = price_el.get_text(" ", strip=True) if price_el else ""
            time_el = el.select_one(".params__published-at")
            pub = time_el.get_text(strip=True) if time_el else "Сегодня"
            raw_combined = f"{raw_title} {raw_budget}"

            if country in CIS_COUNTRIES and _is_corporate_vacancy(raw_combined):
                continue
            if kz_filter and not _is_kz_suitable_freelance(raw_combined):
                continue

            title = _clean_order_text(raw_title, is_title=True, max_len=120)
            if not title:
                continue
            budget = _normalize_budget(raw_budget, raw_combined, country=country)
            items.append(
                {
                    "id": _make_id(f"Habr:{country}", url, title),
                    "source": source_name,
                    "country": country,
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": url,
                    "niche": "dev",
                    "description": "",
                    "published_at": pub,
                    "_raw_text": raw_combined,
                }
            )
        return {"source": source_name, "status": "ok", "items": items}
    except Exception as exc:
        return {"source": source_name, "status": "error", "error": str(exc)[:80], "items": []}


async def _fetch_fl_rss(
    client: httpx.AsyncClient,
    country: str = "RU",
    category: int = 5,
    kz_filter: bool = False,
) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    source_name = "FL.ru" if category == 5 else "FL.ru Web"
    try:
        r = await client.get(f"https://www.fl.ru/rss/all.xml?category={category}", headers=HEADERS)
        r.raise_for_status()
        root = ET.fromstring(r.text)
        for item in root.findall("./channel/item")[:35]:
            raw_title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            raw_desc = (item.findtext("description") or "").strip()
            pub = (item.findtext("pubDate") or "Недавно").strip()[:16]
            raw_combined = f"{raw_title} {raw_desc}"

            if country in CIS_COUNTRIES and _is_corporate_vacancy(raw_combined):
                continue
            if kz_filter and not _is_kz_suitable_freelance(raw_combined):
                continue

            m = (
                re.search(r"Бюджет:\s*([^<\n)]+)", html.unescape(raw_title), re.IGNORECASE)
                or re.search(r"Бюджет:\s*([^<\n)]+)", html.unescape(raw_desc), re.IGNORECASE)
                or re.search(r"(\d[\d\s]+\s*(?:руб|₽|₸|тг|тенге|kzt|\$))", html.unescape(raw_combined), re.IGNORECASE)
            )
            raw_budget = m.group(1).strip() if m else ""
            title = _clean_order_text(raw_title, is_title=True, max_len=120)
            if not title:
                continue
            clean_desc = _clean_order_text(raw_desc, is_title=False, max_len=180)
            budget = _normalize_budget(raw_budget, raw_combined, country=country)
            items.append(
                {
                    "id": _make_id(f"FL.ru:{country}", link, title),
                    "source": source_name,
                    "country": country,
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": link,
                    "niche": "dev",
                    "description": clean_desc,
                    "published_at": pub,
                    "_raw_text": raw_combined,
                }
            )
        return {"source": source_name, "status": "ok", "items": items}
    except Exception as exc:
        return {"source": source_name, "status": "error", "error": str(exc)[:80], "items": []}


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
        for msg in soup.select(".tgme_widget_message_wrap")[-18:]:
            txt_el = msg.select_one(".tgme_widget_message_text")
            if not txt_el:
                continue
            raw_text = txt_el.get_text("\n", strip=True)
            if len(raw_text) < 20:
                continue

            # Strictly reject corporate/office/full-time vacancies for KZ, RU, BY before cleanup
            if country in CIS_COUNTRIES and _is_corporate_vacancy(raw_text):
                continue

            link_el = msg.select_one("a.tgme_widget_message_date")
            url = link_el.get("href", f"https://t.me/{clean}") if link_el else f"https://t.me/{clean}"

            # Pick first meaningful non-boilerplate line as title, fallback to cleaned summary
            lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            first_meaningful = ""
            for ln in lines:
                candidate = _clean_order_text(ln, is_title=True, max_len=110)
                if len(candidate) >= 12:
                    first_meaningful = candidate
                    break
            clean_summary = _clean_order_text(raw_text, is_title=False, max_len=200)
            title = first_meaningful or _clean_order_text(raw_text, is_title=True, max_len=110)
            if not title or len(title) < 8:
                continue

            budget_m = re.search(
                r"(?:(?:от|до)\s+)?\d[\d\s.,]{1,12}(?:\s*(?:k|к|тыс\.?))?\s*(?:₽|руб(?:лей|ля|\.)?|₸|тенге|тг\.?|kzt|\$|usd|usdt|byn|грн)",
                raw_text,
                re.IGNORECASE,
            )
            raw_budget = budget_m.group(0).strip() if budget_m else ""
            budget = _normalize_budget(raw_budget, raw_text, country=country)

            items.append(
                {
                    "id": _make_id(f"tg:{clean}:{country}", url, title),
                    "source": f"@{clean}",
                    "country": country,
                    "title": title,
                    "budget": budget,
                    "budget_num": _extract_budget_num(budget),
                    "url": url,
                    "niche": "tg",
                    "description": clean_summary,
                    "published_at": "Telegram",
                    "_raw_text": raw_text,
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
        country = (item.get("country") or "").upper()
        raw = f"{item.get('_raw_text', '')} {item.get('title', '')} {item.get('description', '')}"
        text = raw.lower()

        # Hard reject any corporate / full-time / office vacancy for KZ, RU, BY
        if country in CIS_COUNTRIES and _is_corporate_vacancy(raw):
            return False

        offline_markers = (
            "в офис",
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
        if any(m in text for m in offline_markers):
            return False

        if country == "GLOBAL":
            remote_markers = (
                "remote", "anywhere", "worldwide", "freelance", "online",
                "удалён", "удален", "онлайн", "фриланс",
            )
            if any(m in text for m in remote_markers):
                return True
        return True

    def _matches_filters(self, item: Dict[str, Any], filters: RadarFilterRequest) -> bool:
        if not self._is_online_only(item):
            return False

        country = (item.get("country") or "").upper()
        raw_haystack = f"{item.get('_raw_text', '')} {item['title']} {item.get('description', '')}"
        haystack = raw_haystack.lower()

        if country in CIS_COUNTRIES and _is_corporate_vacancy(raw_haystack):
            return False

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
                # Allow KZ-native KZT/Kaspi freelance tasks when no custom keywords restrict them
                if not (country == "KZ" and not filters.keywords and _is_kz_suitable_freelance(raw_haystack)):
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

        # Purge legacy corporate job channel rows from cache
        db.execute("DELETE FROM orders_cache WHERE source = ?", ("@it_kz_jobs",))

        async with httpx.AsyncClient(timeout=9.0, follow_redirects=True) as client:
            tasks = []
            if "KZ" in countries:
                tasks.append(_fetch_fl_rss(client, country="KZ", category=5, kz_filter=True))
                tasks.append(_fetch_fl_rss(client, country="KZ", category=2, kz_filter=True))
                tasks.append(_fetch_habr(client, country="KZ", kz_filter=True))
            if "RU" in countries:
                tasks.append(_fetch_habr(client, country="RU", kz_filter=False))
                tasks.append(_fetch_fl_rss(client, country="RU", category=5, kz_filter=False))
                tasks.append(_fetch_fl_rss(client, country="RU", category=2, kz_filter=False))
            if "GLOBAL" in countries:
                tasks.append(_fetch_remoteok(client))
                tasks.append(_fetch_weworkremotely_rss(client))
                tasks.append(_fetch_remotive(client))

            seen_ch = set()
            for c in countries:
                for ch in TELEGRAM_CHANNELS_BY_COUNTRY.get(c, []):
                    if (ch, c) not in seen_ch:
                        seen_ch.add((ch, c))
                        tasks.append(_fetch_telegram_channel(client, ch, c))

            for custom_ch in filters.telegram_channels:
                clean = custom_ch.lstrip("@").strip()
                if clean and (clean, countries[0]) not in seen_ch:
                    seen_ch.add((clean, countries[0]))
                    tasks.append(_fetch_telegram_channel(client, clean, countries[0]))

            results = await asyncio.gather(*tasks, return_exceptions=True)

        sources_status: List[Dict[str, Any]] = []
        matched: List[Dict[str, Any]] = []
        seen_ids = set()
        seen_urls = set()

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
                url_key = (norm_country, item.get("url", ""))
                if item["id"] in seen_ids or (item.get("url") and url_key in seen_urls):
                    continue
                if self._matches_filters(item, filters):
                    seen_ids.add(item["id"])
                    if item.get("url"):
                        seen_urls.add(url_key)
                    item.pop("_raw_text", None)
                    item["online"] = True
                    matched.append(item)

        # Refresh cached rows for scanned countries with clean verified freelance items
        for c in countries:
            c_items = [it for it in matched if it["country"] == c]
            if c_items:
                db.execute("DELETE FROM orders_cache WHERE country = ?", (c,))
            else:
                # Even if empty, purge any stale corporate items cached under this country
                existing = db.fetchall("SELECT id, title, description FROM orders_cache WHERE country = ?", (c,))
                for row in existing:
                    if c in CIS_COUNTRIES and _is_corporate_vacancy(f"{row.get('title', '')} {row.get('description', '')}"):
                        db.execute("DELETE FROM orders_cache WHERE id = ?", (row["id"],))

        for item in matched:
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

    def _sanitize_cached_rows(self, rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        clean_rows: List[Dict[str, Any]] = []
        for row in rows:
            norm = _normalize_country(str(row.get("country") or ""))
            if not norm:
                continue
            if norm in CIS_COUNTRIES:
                if row.get("source") == "@it_kz_jobs":
                    continue
                if _is_corporate_vacancy(f"{row.get('title', '')} {row.get('description', '')}"):
                    continue
            row["country"] = norm
            row["title"] = _clean_order_text(str(row.get("title") or ""), is_title=True, max_len=120) or str(row.get("title") or "")
            row["description"] = _clean_order_text(str(row.get("description") or ""), is_title=False, max_len=180)
            row["budget"] = _normalize_budget(
                str(row.get("budget") or ""),
                f"{row.get('title', '')} {row.get('description', '')}",
                country=norm,
            )
            clean_rows.append(row)
        return clean_rows

    def get_cached(self, country: Optional[str] = None) -> Dict[str, Any]:
        if country:
            norm = _normalize_country(country)
            if not norm:
                return {"orders": [], "sources": self.last_sources}
            rows = db.fetchall(
                "SELECT * FROM orders_cache WHERE country = ? ORDER BY created_at DESC LIMIT 60",
                (norm,),
            )
            return {"orders": self._sanitize_cached_rows(rows), "sources": self.last_sources}

        rows = db.fetchall("SELECT * FROM orders_cache ORDER BY created_at DESC LIMIT 80")
        return {"orders": self._sanitize_cached_rows(rows)[:60], "sources": self.last_sources}


radar_service = RadarService()


@router.get("/orders")
async def get_cached_orders(country: Optional[str] = None) -> Dict[str, Any]:
    return radar_service.get_cached(country=country)


@router.post("/scan")
async def scan_orders(filters: RadarFilterRequest) -> Dict[str, Any]:
    return await radar_service.scan(filters)
