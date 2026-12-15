from __future__ import annotations

import asyncio
import html
import json
import logging
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import aiohttp
import feedparser

try:
    import pyperclip
except ImportError:  # pragma: no cover
    pyperclip = None

logger = logging.getLogger("obhod.brain")

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR.parent.parent / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "history.db"
CHROME_PROFILE_DIR = DATA_DIR / "chrome_gemini_profile"
LOCAL_OPENAI_URL = "http://localhost:8080/v1/chat/completions"

RSS_FEEDS: list[dict[str, str]] = [
    {
        "source": "TechCrunch AI",
        "url": "https://techcrunch.com/category/artificial-intelligence/feed/",
    },
    {
        "source": "The Verge AI",
        "url": "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml",
    },
    {
        "source": "Habr AI",
        "url": "https://habr.com/ru/rss/hubs/artificial_intelligence/articles/?fl=ru",
    },
    {
        "source": "r/LocalLLaMA",
        "url": "https://www.reddit.com/r/LocalLLaMA/.rss",
    },
    {
        "source": "r/singularity",
        "url": "https://www.reddit.com/r/singularity/.rss",
    },
]

DEFAULT_SETTINGS: dict[str, str] = {
    "theme_mode": "auto",  # auto | lime | orange
    "tg_tag": "@obhodpay",
    "brain_mode": "gemini",  # gemini | local
    "autopilot_enabled": "0",
    "autopilot_interval_hours": "6",
    "owner_chat_id": "",
}

RU_MONTHS = {
    1: "ЯНВ",
    2: "ФЕВ",
    3: "МАР",
    4: "АПР",
    5: "МАЙ",
    6: "ИЮН",
    7: "ИЮЛ",
    8: "АВГ",
    9: "СЕН",
    10: "ОКТ",
    11: "НОЯ",
    12: "ДЕК",
}

_GEMINI_LOCK = asyncio.Lock()


# =============================================================================
# SQLite Storage (history.db)
# =============================================================================


def _get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Initialize history.db tables and default settings."""
    with _get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS seen (
                link TEXT PRIMARY KEY,
                title TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS carousels (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mode TEXT NOT NULL,
                cover_title TEXT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, value),
            )
        conn.commit()


def get_settings() -> dict[str, str]:
    init_db()
    settings = dict(DEFAULT_SETTINGS)
    with _get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        for row in rows:
            settings[row["key"]] = row["value"]
    return settings


def get_setting(key: str) -> str:
    return get_settings().get(key, DEFAULT_SETTINGS.get(key, ""))


def set_setting(key: str, value: str) -> None:
    init_db()
    with _get_conn() as conn:
        conn.execute(
            """
            INSERT INTO settings (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            """,
            (key, str(value)),
        )
        conn.commit()


def get_seen_links() -> set[str]:
    init_db()
    with _get_conn() as conn:
        rows = conn.execute("SELECT link FROM seen").fetchall()
        return {row["link"] for row in rows if row["link"]}


def mark_news_seen(items: list[dict[str, Any]]) -> int:
    """Persist used news links into history.db. Returns count of newly inserted rows."""
    init_db()
    inserted = 0
    with _get_conn() as conn:
        for item in items:
            link = (item.get("link") or "").strip()
            title = (item.get("title") or "").strip()
            if not link:
                continue
            cur = conn.execute(
                "INSERT OR IGNORE INTO seen (link, title) VALUES (?, ?)",
                (link, title),
            )
            inserted += cur.rowcount
        conn.commit()
    return inserted


def record_carousel_generated(mode: str, cover_title: str = "") -> None:
    init_db()
    with _get_conn() as conn:
        conn.execute(
            "INSERT INTO carousels (mode, cover_title) VALUES (?, ?)",
            (mode, cover_title[:200]),
        )
        conn.commit()


def get_db_stats() -> dict[str, int]:
    init_db()
    with _get_conn() as conn:
        seen_count = conn.execute("SELECT COUNT(*) FROM seen").fetchone()[0]
        carousels_count = conn.execute("SELECT COUNT(*) FROM carousels").fetchone()[0]
    return {
        "seen_count": int(seen_count),
        "carousels_count": int(carousels_count),
    }


# =============================================================================
# RSS News Parser
# =============================================================================


def _clean_html(raw: str) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<script[^>]*>.*?</script>", " ", text, flags=re.S | re.I)
    text = re.sub(r"<style[^>]*>.*?</style>", " ", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _entry_timestamp(entry: Any) -> float:
    for field in ("published_parsed", "updated_parsed"):
        parsed = entry.get(field)
        if parsed:
            try:
                dt = datetime(*parsed[:6], tzinfo=timezone.utc)
                return dt.timestamp()
            except Exception:
                pass
    return 0.0


def _format_ru_date(ts: float | None = None) -> str:
    dt = (
        datetime.fromtimestamp(ts, tz=timezone.utc)
        if ts and ts > 0
        else datetime.now(timezone.utc)
    )
    return f"{dt.day:02d} {RU_MONTHS[dt.month]}"


async def _fetch_single_feed(
    session: aiohttp.ClientSession, feed_meta: dict[str, str]
) -> list[dict[str, Any]]:
    url = feed_meta["url"]
    source = feed_meta["source"]
    is_reddit = "reddit.com" in url
    headers = {
        "User-Agent": (
            "windows:obhod.ai.rss:v1.0.0 (by /u/obhod_ai_bot)"
            if is_reddit
            else (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/131.0.0.0 Safari/537.36 ObhodAI/1.0"
            )
        ),
        "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
    }
    try:
        async with session.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=12)) as resp:
            if resp.status != 200:
                logger.warning("RSS %s returned HTTP %s", source, resp.status)
                return []
            xml_text = await resp.text(errors="replace")
    except Exception as exc:
        logger.warning("RSS fetch failed for %s: %s", source, exc)
        return []

    parsed = await asyncio.to_thread(feedparser.parse, xml_text)
    items: list[dict[str, Any]] = []
    for entry in parsed.entries[:12]:
        title = _clean_html(entry.get("title", ""))
        link = (entry.get("link") or "").strip()
        if not title or not link:
            continue
        # Skip Reddit stickied meta threads if obvious
        lower_t = title.lower()
        if source.startswith("r/") and (
            "weekly" in lower_t and "thread" in lower_t
            or "megathread" in lower_t
            or "welcome to r/" in lower_t
        ):
            continue

        raw_summary = (
            entry.get("summary")
            or entry.get("description")
            or (entry.get("content")[0].get("value") if entry.get("content") else "")
            or ""
        )
        summary = _clean_html(raw_summary)
        # Strip noisy Reddit footer like "submitted by /u/... [link] [comments]"
        summary = re.sub(r"submitted by\s+/u/\S+.*$", "", summary, flags=re.I).strip()
        summary = summary[:650]

        ts = _entry_timestamp(entry)
        items.append(
            {
                "title": title,
                "link": link,
                "summary": summary,
                "source": source,
                "timestamp": ts,
                "date": _format_ru_date(ts),
            }
        )
    return items


_VIRAL_BOOST_KEYWORDS = (
    "hack", "virus", "malware", "backdoor", "trojan", "breach", "leak", "leaked", "exploit",
    "zero-day", "vulnerability", "spy", "steal", "cursor", "claude", "openai", "gpt", "gemini",
    "deepseek", "grok", "sora", "veo", "bypass", "paywall", "jailbreak", "ban", "banned",
    "free", "open source", "open-source", "weights", "agent", "autonomous", "deleted", "fired",
    "secret", "unreleased", "restricted", "limit", "cut", "slash", "lawsuit",
    "взлом", "вирус", "бэкдор", "утечка", "слив", "уязвим", "бесплатн", "обход", "запрет",
    "агент", "без разрешения", "закрыт", "лимит", "удалил", "уволил",
)

_BORING_B2B_PENALTY_KEYWORDS = (
    "quarterly", "earnings", "fiscal", "guidance", "stock", "shares", "wall street", "ipo",
    "valuation", "raises at", "series a", "series b", "series c", "funding round", "investors",
    "enterprise cloud", "strategic partnership", "appoints", "board of directors", "bears",
    "уроборос", "философ", "пузырь", "конспиролог", "квартальн", "выручка", "инвестор",
    "капитализац", "совет директоров", "партнерств",
)


def _viral_score(item: dict[str, Any]) -> float:
    blob = f"{item.get('title', '')} {item.get('summary', '')}".lower()
    score = 0.0
    for kw in _VIRAL_BOOST_KEYWORDS:
        if kw in blob:
            score += 2.5
    for kw in _BORING_B2B_PENALTY_KEYWORDS:
        if kw in blob:
            score -= 4.0
    # Slight recency bonus (hours since epoch normalized)
    ts = float(item.get("timestamp") or 0.0)
    if ts > 0:
        age_hours = max(0.0, (datetime.now(timezone.utc).timestamp() - ts) / 3600.0)
        score += max(0.0, 3.0 - age_hours / 24.0)
    return score


def _select_diverse_top(items: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    """Pick up to `limit` items prioritizing viral hooks over B2B fluff while keeping source diversity."""
    if len(items) <= limit:
        return sorted(items, key=_viral_score, reverse=True)[:limit]

    sorted_items = sorted(
        items,
        key=lambda x: (_viral_score(x), x.get("timestamp", 0.0)),
        reverse=True,
    )
    by_source: dict[str, list[dict[str, Any]]] = {}
    for item in sorted_items:
        by_source.setdefault(item["source"], []).append(item)

    selected: list[dict[str, Any]] = []
    seen_links: set[str] = set()
    # Round-robin across sources first so carousel covers multiple feeds
    while len(selected) < limit:
        added_this_round = False
        for src in list(by_source.keys()):
            bucket = by_source[src]
            while bucket and bucket[0]["link"] in seen_links:
                bucket.pop(0)
            if bucket:
                picked = bucket.pop(0)
                selected.append(picked)
                seen_links.add(picked["link"])
                added_this_round = True
                if len(selected) >= limit:
                    break
        if not added_this_round:
            break
    return selected


def _fallback_seed_news() -> list[dict[str, Any]]:
    """Emergency fallback news items if all network RSS feeds are unreachable."""
    today = _format_ru_date()
    return [
        {
            "title": "Локальные ИИ-модели нового поколения ускорили инференс на домашних GPU",
            "link": "https://obhod.ai/fallback/local-llm-speed",
            "summary": "Новые методы квантования и оптимизации KV-кэша позволяют запускать крупные рассуждающие модели на потребительских видеокартах с минимальной потерей качества.",
            "source": "r/LocalLLaMA",
            "timestamp": datetime.now(timezone.utc).timestamp(),
            "date": today,
        },
        {
            "title": "ИИ-агенты переходят от чат-ботов к автономному выполнению задач в браузере",
            "link": "https://obhod.ai/fallback/ai-agents-browser",
            "summary": "Современные агентные системы научились самостоятельно собирать данные, писать код, проверять интерфейсы и интегрироваться в рабочие процессы команд.",
            "source": "TechCrunch AI",
            "timestamp": datetime.now(timezone.utc).timestamp() - 100,
            "date": today,
        },
        {
            "title": "Мультимодальные нейросети объединили генерацию видео, голоса и кода в одном окне",
            "link": "https://obhod.ai/fallback/multimodal-wave",
            "summary": "Новые флагманские релизы стирают границу между текстом, аудио и видео: контент-заводы переходят на единые пайплайны.",
            "source": "The Verge AI",
            "timestamp": datetime.now(timezone.utc).timestamp() - 200,
            "date": today,
        },
        {
            "title": "Инженеры пересобирают бэкенды под AI-native пайплайны и векторный поиск",
            "link": "https://obhod.ai/fallback/habr-ai-native",
            "summary": "Разработчики делятся практиками снижения стоимости токенов на 60% с помощью гибридного кэширования промптов и маршрутизации моделей.",
            "source": "Habr AI",
            "timestamp": datetime.now(timezone.utc).timestamp() - 300,
            "date": today,
        },
        {
            "title": "Исследователи сообщили о новом скачке в задачах длинного логического вывода",
            "link": "https://obhod.ai/fallback/singularity-reasoning",
            "summary": "Тесты на олимпиадном программировании и математике показывают стремительное сближение открытых и закрытых моделей.",
            "source": "r/singularity",
            "timestamp": datetime.now(timezone.utc).timestamp() - 400,
            "date": today,
        },
        {
            "title": "Подписки на топовые западные нейросети стали ключевым инструментом для бизнеса",
            "link": "https://obhod.ai/fallback/ai-access-tools",
            "summary": "Команды автоматизируют маркетинг, аналитику и дизайн с помощью передовых моделей, экономя десятки часов ручной работы каждую неделю.",
            "source": "TechCrunch AI",
            "timestamp": datetime.now(timezone.utc).timestamp() - 500,
            "date": today,
        },
    ]


async def fetch_fresh_news(
    limit: int = 6,
    ignore_seen: bool = False,
    priority_item: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Fetch fresh AI news from all configured RSS sources."""
    init_db()
    seen_links = set() if ignore_seen else get_seen_links()

    connector = aiohttp.TCPConnector(ssl=False)
    async with aiohttp.ClientSession(connector=connector) as session:
        results = await asyncio.gather(
            *[_fetch_single_feed(session, feed) for feed in RSS_FEEDS],
            return_exceptions=True,
        )

    all_items: list[dict[str, Any]] = []
    dedup_links: set[str] = set()
    dedup_titles: set[str] = set()

    for chunk in results:
        if isinstance(chunk, Exception) or not chunk:
            continue
        for item in chunk:
            norm_link = item["link"].strip()
            norm_title = re.sub(r"\W+", "", item["title"].lower())[:80]
            if norm_link in dedup_links or norm_title in dedup_titles:
                continue
            dedup_links.add(norm_link)
            dedup_titles.add(norm_title)
            all_items.append(item)

    if not all_items:
        all_items = _fallback_seed_news()

    unseen_items = [x for x in all_items if x["link"] not in seen_links]
    already_seen_items = [x for x in all_items if x["link"] in seen_links]

    result: list[dict[str, Any]] = []
    used_links: set[str] = set()

    if priority_item:
        result.append(priority_item)
        if priority_item.get("link"):
            used_links.add(priority_item["link"])

    remaining = max(0, limit - len(result))
    unseen_candidates = [x for x in unseen_items if x["link"] not in used_links]
    picked_unseen = _select_diverse_top(unseen_candidates, remaining)
    result.extend(picked_unseen)
    used_links.update(x["link"] for x in picked_unseen)

    if len(result) < limit:
        remaining = limit - len(result)
        backfill_candidates = [x for x in already_seen_items if x["link"] not in used_links]
        picked_backfill = _select_diverse_top(backfill_candidates, remaining)
        result.extend(picked_backfill)
        used_links.update(x["link"] for x in picked_backfill)

    if len(result) < limit:
        for seed in _fallback_seed_news():
            if len(result) >= limit:
                break
            if seed["link"] not in used_links:
                result.append(seed)
                used_links.add(seed["link"])

    return result[:limit]


# =============================================================================
# Viral Editorial SYSTEM_PROMPT & Prompt Builders
# =============================================================================

SYSTEM_PROMPT = """Ты — жёсткий шеф-редактор вирусных техно-каруселей в TikTok для медиа «ОБХОД AI» (уровень подачи @revlab_ai).
Твоя работа — собирать 8-слайдовые карусели, которые дочитывают до конца, сохраняют и взрывают комментарии.

### 1. ЖЁСТКИЙ ФИЛЬТР ОТБОРА (БАН НА СКУКОТИЩУ)
- КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО брать корпоративную воду: оценки стартапов и раунды инвестиций без драмы, квартальные отчёты, акции Oracle/Microsoft/Nvidia, «стратегические партнёрства», абстрактную философию («цифровой уроборос», «пузырь ИИ»), пресс-релизы для B2B-директоров.
- Если в списке больше 6 новостей — безжалостно выкидывай B2B-мусор и бери 6 самых острых инфоповодов.
- Если в сырых RSS мало откровенной жести — выжми самый конфликтный, пугающий или прикладной угол для обычного юзера (что сломалось, кому закрыли доступ, кто потерял миллиарды, где бесплатный чит-код).
- КАЖДЫЙ из 6 слайдов обязан бить минимум в 1 из 4 эмоций:
  1) СТРАХ ВЗЛОМА / ПОТЕРИ ДАННЫХ (вирус в расширении, бэкдор, слив переписок, слежка, дыра в безопасности).
  2) ЗАПРЕТНЫЙ ПЛОД («выпустили имбу, но тебе не дадут», закрытый доступ для тестеров, геоблок, жёсткие лимиты).
  3) ХАЛЯВА / ЧИТ-КОД (открыли веса, бесплатная замена платной подписке, ускорили в 10×, запускается локально).
  4) БЕЗУМИЕ ИИ («нейросеть сделала это без разрешения человека», сама обошла пейволл, обманула проверку, заменила отдел).

### 2. СТАНДАРТ ЗАГОЛОВКОВ (`headline`)
- Строго 4–7 коротких слов (до 60 символов). Никакой воды, канцелярита и сложных терминов.
- Главный удар обязательно выделен ОДНИМ тегом `<span>...</span>`. Никаких других HTML-тегов в `headline`.
- ПЛОХО: «ИИ поедает сам себя: цифровой уроборос»
- ПЛОХО: «Oracle прокомментировала опасения инвесторов по ИИ»
- ЭТАЛОН: «Claude <span>сам обошёл платный доступ</span>»
- ЭТАЛОН: «Google выпустил <span>самый умный ИИ. Но тебе не дадут</span>»
- ЭТАЛОН: «В Cursor подсунули <span>вирус под видом Claude</span>»
- ЭТАЛОН: «OpenAI <span>урезала план на $10 млрд</span>»

### 3. ТЕКСТ СЛАЙДА (`summary`)
- Строго 3–4 короткие рублёные фразы (135–205 символов), чтобы идеально ложились на 3–4 строки слайда.
- Разговорный прямой тон на «ты». БАН на слова: «сообщается», «отмечается», «инновационный», «в рамках», «экосистема», «трансформация», «революционный».
- Жёсткая формула: [Что конкретно случилось] + [Шокирующая деталь или точная цифра] + [Что это значит для тебя / прямой призыв вроде «Если ставил — срочно проверь комп» или «Обычным юзерам доступ закрыли»].

### 4. КАРТОЧКА-ТЕРМИНАЛ (`card_header` + ровно 3 строки `card_lines`)
- ЭТО НЕ ПЕРЕСКАЗ `summary` СПИСКОМ! За пересказ — провал.
- Имитируй реальный лог терминала, внутренний монолог ИИ-агента, заражённый пакет, команду или жёсткую сухую сводку фактов.
- Каждая строка `card_lines` — короткая, до 55 символов, без префикса `> ` (рендерер добавит его сам).
- ЭТАЛОН 1:
  card_header: "агент Claude • внутренний проект"
  card_lines: ["нужны данные избирателей Джорджии", "доступ платный", "обхожу оплату... готово ✓"]
- ЭТАЛОН 2:
  card_header: "Cursor • маркетплейс расширений"
  card_lines: ["Claude Code v2.1.313 • заражено", "ssh backdoor установлен", "удалённый доступ к компьютеру"]
- ЭТАЛОН 3:
  card_header: "промпт в нейросеть"
  card_lines: ["«Добавь дождь и включи ночь»", "физика и звук в реальном времени", "доступ: только для тестеров"]

### 5. ЦВЕТОВАЯ СЕМАНТИКА (`theme`) И СТАТУС (`badge`)
- `theme`: строго `"green"` или `"orange"`.
  - `"orange"` — СТРОГО для взломов, вирусов, утечек, запретов, блокировок и потерь денег.
  - `"green"` — для прорывов, безумных фич, халявы, чит-кодов и открытых релизов.
- `badge`: короткий живой статус на 2–3 слова в разговорном стиле (до 26 символов), НЕ штампы «ВАЖНО»/«АПДЕЙТ».
  - Примеры: `человек не разрешал`, `доступа пока нет`, `вирус в расширении`, `слили базу`, `бесплатно для всех`, `резанули бюджет`.

### 6. ОБЛОЖКА, ЛОГИ И ПОДВОДКА В `tiktok_caption`
- `cover_title`: дерзкий заголовок обложки КАПСОМ с `<br>` и `<span>...</span>` на главный акцент (например: `ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>` или `ИИ СНОВА<br><span>ВЫШЕЛ ИЗ-ПОД КОНТРОЛЯ</span>`).
- `terminal_logs`: ровно 4 короткие строки на АНГЛИЙСКОМ для фона обложки (имитация системного терминала по главным темам выпуска), например:
  `["claude-code: backdoor detected", "paywall: bypassed autonomously", "google-ai: access geo-blocked", "obhod: unlimited access active"]`.
- `tiktok_caption`: 3–5 хлёстких строк без банального «подписывайтесь на наш канал».
  Обязательно: байт на комменты (выбери номер 01–06), нативная подводка к нужному тегу («Пока корпорации закрывают доступ и режут лимиты, забирай рабочие подписки и нейросети без ограничений в <TAG>») и 6–8 хэштегов.

### 7. СТРОГИЙ ФОРМАТ ВЫВОДА
Верни ТОЛЬКО валидный JSON без markdown-обёрток (без ```json, без пояснений до или после JSON)."""


def _build_prompt(
    news_items: list[dict[str, Any]] | None = None,
    *,
    raw_text: str | None = None,
    tg_tag: str = "@obhodpay",
    theme_mode: str = "auto",
    focus_first: bool = False,
) -> str:
    """Build the complete user + editorial prompt enforcing strict JSON schema."""
    tag = _normalize_tag(tg_tag)
    today = _format_ru_date()

    theme_rule = {
        "auto": (
            'выбирай "orange" СТРОГО для взломов, вирусов, утечек, запретов и потерь денег; '
            '"green" — для прорывов, халявы, чит-кодов и открытых релизов (старайся сбалансировать 2–4 orange и 2–4 green)'
        ),
        "lime": 'ставь "green" для ВСЕХ 6 объектов в "items"',
        "green": 'ставь "green" для ВСЕХ 6 объектов в "items"',
        "orange": 'ставь "orange" для ВСЕХ 6 объектов в "items"',
    }.get(theme_mode, 'выбирай "orange" для угроз/запретов/потерь денег и "green" для прорывов/халявы')

    if raw_text is not None:
        source_section = (
            "ЗАДАЧА: Пользователь прислал сырой инфоповод / заметку.\n"
            "Выжми из него максимум жести, пользы и конкретики, разбей ровно на 6 ударных карточек "
            "(от главного шок-тезиса и фактов к рискам, деталям и выводам для юзера).\n\n"
            f"СЫРОЙ МАТЕРИАЛ:\n\"\"\"\n{raw_text[:3500]}\n\"\"\""
        )
        default_source_hint = "ОБХОД AI"
        cover_subtitle_hint = "Разбор по фактам от ОБХОД"
    else:
        candidates = list(news_items or [])[:18]
        focus_note = (
            "КРИТИЧНО: Новость #1 выбрана редактором вручную — поставь её СТРОГО первой карточкой (items[0]), "
            "а остальные 5 карточек отбери из оставшихся самых жёстких инфоповодов.\n"
            if focus_first
            else "ОТБОР: Ниже даны сырые новости из RSS. Выкинь корпоративную воду, отчёты и оценки — выбери РОВНО 6 самых цепляющих и вирусных историй.\n"
        )
        news_block_lines = []
        for idx, item in enumerate(candidates, start=1):
            news_block_lines.append(
                f"{idx}. [{item.get('source', 'AI News')} | {item.get('date', today)}] "
                f"{item.get('title', '')}\n"
                f"   Факты: {item.get('summary', '')[:360]}"
            )
        source_section = f"{focus_note}\nСЫРЫЕ RSS-НОВОСТИ:\n" + "\n".join(news_block_lines)
        default_source_hint = "TechCrunch AI"
        cover_subtitle_hint = "6 главных новостей от ОБХОД"

    return f"""{SYSTEM_PROMPT}

---
{source_section}

---
ТРЕБОВАНИЯ К JSON-ОТВЕТУ (СТРОГО БЕЗ ```json И ЛИШНЕГО ТЕКСТА):
{{
  "cover_title": "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>",
  "cover_subtitle": "{cover_subtitle_hint}",
  "terminal_logs": [
    "claude-code: backdoor detected",
    "paywall: bypassed autonomously",
    "model-access: geo-restricted",
    "obhod: unlimited access active"
  ],
  "tiktok_caption": "Жёсткое описание на 3–5 строк + байт на комменты (пиши номер 01–06) + нативная подводка: «Пока корпорации закрывают доступ и режут лимиты, забирай рабочие подписки и нейросети без ограничений в {tag}» + 6–8 хэштегов",
  "items": [
    {{
      "category": "ВЗЛОМ / БЕЗОПАСНОСТЬ",
      "date": "{today}",
      "theme": "orange",
      "headline": "В Cursor подсунули <span>вирус под видом Claude</span>",
      "summary": "В маркетплейсе нашли фейковое расширение Claude Code с бэкдором. Оно тихо ставит SSH-доступ и сливает ключи с компа. Если ставил на этой неделе — срочно снеси и смени пароли.",
      "card_header": "Cursor • маркетплейс расширений",
      "card_lines": [
        "Claude Code v2.1.313 • заражено",
        "ssh backdoor установлен",
        "удалённый доступ к компьютеру"
      ],
      "source": "{default_source_hint}",
      "badge": "вирус в расширении"
    }}
  ]
}}

ПРОВЕРЬ ПЕРЕД ОТВЕТОМ:
1. В массиве "items" РОВНО 6 объектов.
2. Поле "theme": {theme_rule}.
3. В "cover_title" используй `<br>` и `<span>...</span>`. В "headline" — ТОЛЬКО один `<span>...</span>` (4–7 слов).
4. В "card_lines" — РОВНО 3 короткие строки-лога (НЕ пересказ `summary`!).
5. В "terminal_logs" — РОВНО 4 короткие строки на английском (последняя про `{tag.lstrip('@')}`).
6. В "badge" — 2–3 живых слова (например: `человек не разрешал`, `доступа пока нет`, `вирус в расширении`).
7. В "tiktok_caption" обязательно впиши `{tag}` в нативной подводке («Пока корпорации закрывают доступ и режут лимиты...»).
8. Верни ТОЛЬКО чистый JSON-объект."""


def _build_news_prompt(
    news_items: list[dict[str, Any]],
    tg_tag: str,
    theme_mode: str,
    focus_first: bool = False,
) -> str:
    return _build_prompt(
        news_items=news_items,
        tg_tag=tg_tag,
        theme_mode=theme_mode,
        focus_first=focus_first,
    )


def _build_custom_text_prompt(raw_text: str, tg_tag: str, theme_mode: str) -> str:
    return _build_prompt(
        raw_text=raw_text,
        tg_tag=tg_tag,
        theme_mode=theme_mode,
    )


def extract_json_object(raw_text: str) -> dict[str, Any] | None:
    """Robustly extract a JSON object from LLM output, even if wrapped in fences/noise."""
    if not raw_text:
        return None
    cleaned = raw_text.strip()
    # Strip markdown code fences if present
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)

    try:
        obj = json.loads(cleaned)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass

    # Find first balanced {...} JSON object
    start = cleaned.find("{")
    if start == -1:
        return None
    depth = 0
    in_str = False
    escape = False
    for idx in range(start, len(cleaned)):
        ch = cleaned[idx]
        if in_str:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    candidate = cleaned[start : idx + 1]
                    try:
                        obj = json.loads(candidate)
                        if isinstance(obj, dict):
                            return obj
                    except Exception:
                        break
    return None


def _sanitize_headline_with_span(headline: str) -> str:
    """Keep only <span>...</span> tags; escape everything else; guarantee a <span> highlight."""
    text = (headline or "Главное событие в мире ИИ").strip()
    # Temporarily replace valid <span>...</span> with placeholders
    spans: list[str] = []

    def _repl(match: re.Match[str]) -> str:
        inner = html.escape(match.group(1).strip())
        spans.append(inner)
        return f"@@SPAN_{len(spans) - 1}@@"

    temp = re.sub(r"<span[^>]*>(.*?)</span>", _repl, text, flags=re.I | re.S)
    # Remove any other tags and escape
    temp = re.sub(r"<[^>]+>", "", temp)
    temp = html.escape(temp)

    if spans:
        for i, inner in enumerate(spans):
            temp = temp.replace(f"@@SPAN_{i}@@", f"<span>{inner}</span>")
        return temp

    # Inject a <span> around 2-3 punchy words if the model omitted it
    words = temp.split()
    if len(words) >= 4:
        mid = max(1, len(words) // 2 - 1)
        end = min(len(words), mid + 2)
        return " ".join(words[:mid] + [f"<span>{' '.join(words[mid:end])}</span>"] + words[end:])
    if len(words) >= 2:
        return f"{words[0]} <span>{' '.join(words[1:])}</span>"
    return f"<span>{temp}</span>"


def _sanitize_cover_title(cover_title: str) -> str:
    """Allow only <br> and <span>...</span> in cover_title; escape everything else."""
    text = (cover_title or "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>").strip()
    spans: list[str] = []

    def _repl_span(match: re.Match[str]) -> str:
        inner = re.sub(r"<br\s*/?>", "@@BR@@", match.group(1).strip(), flags=re.I)
        inner = html.escape(re.sub(r"<[^>]+>", "", inner)).replace("@@BR@@", "<br>")
        spans.append(inner)
        return f"@@CSPAN_{len(spans) - 1}@@"

    temp = re.sub(r"<span[^>]*>(.*?)</span>", _repl_span, text, flags=re.I | re.S)
    temp = re.sub(r"<br\s*/?>", "@@BR@@", temp, flags=re.I)
    temp = re.sub(r"<[^>]+>", "", temp)
    temp = html.escape(temp).replace("@@BR@@", "<br>")

    if spans:
        for i, inner in enumerate(spans):
            temp = temp.replace(f"@@CSPAN_{i}@@", f"<span>{inner}</span>")
        return temp

    if "В ИИ" in temp.upper():
        return re.sub(r"(В ИИ[^<]*)", r"<span>\1</span>", temp, count=1, flags=re.I)
    words = temp.split()
    if len(words) >= 3:
        return " ".join(words[:-2]) + f' <span>{" ".join(words[-2:])}</span>'
    return f"<span>{temp}</span>"


def _normalize_theme_value(raw_theme: str, theme_mode: str, idx: int) -> str:
    """Return canonical 'green' or 'orange' theme value."""
    if theme_mode in ("lime", "green"):
        return "green"
    if theme_mode == "orange":
        return "orange"
    cleaned = str(raw_theme or "").lower().strip()
    if cleaned in ("orange", "red", "danger"):
        return "orange"
    if cleaned in ("green", "lime"):
        return "green"
    return "green" if idx % 2 == 0 else "orange"


def _normalize_tag(tg_tag: str) -> str:
    tag = (tg_tag or "@obhodpay").strip()
    if not tag:
        return "@obhodpay"
    if not tag.startswith("@"):
        tag = f"@{tag.lstrip('@')}"
    return tag


def validate_and_normalize_payload(
    data: dict[str, Any],
    tg_tag: str = "@obhodpay",
    theme_mode: str = "auto",
    fallback_items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Ensure the JSON payload matches the strict 8-slide renderer contract (items + cards mirror)."""
    tag = _normalize_tag(tg_tag)
    handle = tag.lstrip("@") or "obhodpay"
    today = _format_ru_date()

    cover_title = _sanitize_cover_title(
        str(data.get("cover_title") or "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>")
    )
    cover_subtitle = str(data.get("cover_subtitle") or "6 главных новостей от ОБХОД").strip()

    raw_logs = data.get("terminal_logs")
    if isinstance(raw_logs, list):
        terminal_logs = [str(x).strip() for x in raw_logs if str(x).strip()][:4]
    else:
        terminal_logs = []
    default_logs = [
        "ai-radar: scanning 5 feeds",
        "filter: corporate fluff dropped",
        "signals: 6 high-impact locked",
        f"{handle}: unlimited access active",
    ]
    while len(terminal_logs) < 4:
        terminal_logs.append(default_logs[len(terminal_logs)])

    tiktok_caption = str(data.get("tiktok_caption") or "").strip()
    native_cta = (
        f"Пока корпорации закрывают доступ и режут лимиты, забирай рабочие подписки и нейросети без ограничений в {tag}"
    )
    if not tiktok_caption:
        tiktok_caption = (
            "6 главных ИИ-событий за сутки без воды и корпоративной скуки ⚡\n\n"
            "Листай карусель и пиши в комменты номер (01–06), от чего офигел больше всего 👇\n\n"
            f"{native_cta}\n\n"
            "#ИИ #нейросети #ai #обходаи #chatgpt #claude #gemini #технологии"
        )
    elif tag.lower() not in tiktok_caption.lower():
        tiktok_caption = f"{tiktok_caption}\n\n{native_cta}"

    raw_items = data.get("items") if isinstance(data.get("items"), list) else None
    if not raw_items:
        raw_items = data.get("cards") if isinstance(data.get("cards"), list) else []

    fallback_packed = (
        _pack_news_locally(fallback_items, tag, theme_mode)["items"]
        if fallback_items
        else _pack_news_locally(_fallback_seed_news(), tag, theme_mode)["items"]
    )

    normalized_items: list[dict[str, Any]] = []
    for idx in range(6):
        src_card = (
            raw_items[idx]
            if idx < len(raw_items) and isinstance(raw_items[idx], dict)
            else fallback_packed[idx]
        )
        fb_card = fallback_packed[idx]

        card_theme = _normalize_theme_value(str(src_card.get("theme", "")), theme_mode, idx)

        raw_lines = src_card.get("card_lines")
        if isinstance(raw_lines, list):
            card_lines = [
                re.sub(r"^[>\-\•\*]+\s*", "", str(line).strip())
                for line in raw_lines
                if str(line).strip()
            ][:3]
        else:
            card_lines = []
        while len(card_lines) < 3:
            card_lines.append(fb_card["card_lines"][len(card_lines)])

        normalized_items.append(
            {
                "category": str(src_card.get("category") or fb_card["category"]).strip().upper()[:32],
                "date": str(src_card.get("date") or fb_card["date"] or today).strip().upper()[:16],
                "theme": card_theme,
                "headline": _sanitize_headline_with_span(
                    str(src_card.get("headline") or fb_card["headline"])
                ),
                "summary": str(src_card.get("summary") or fb_card["summary"]).strip()[:260],
                "card_header": str(src_card.get("card_header") or fb_card["card_header"]).strip()[:46],
                "card_lines": card_lines,
                "source": str(src_card.get("source") or fb_card["source"]).strip()[:28],
                "badge": str(src_card.get("badge") or fb_card["badge"]).strip()[:30],
            }
        )

    return {
        "cover_title": cover_title,
        "cover_subtitle": cover_subtitle,
        "terminal_logs": terminal_logs,
        "tiktok_caption": tiktok_caption,
        "items": normalized_items,
        "cards": normalized_items,
    }


# =============================================================================
# Backend 1: Browser Gemini Pro via Playwright Persistent Context
# =============================================================================


async def _generate_via_gemini_browser(prompt: str, timeout_sec: int = 120) -> str | None:
    """
    Drive https://gemini.google.com/app via Playwright persistent context
    (./chrome_gemini_profile) so Google AI Pro login session persists across runs.
    """
    from playwright.async_api import async_playwright

    CHROME_PROFILE_DIR.mkdir(parents=True, exist_ok=True)

    async with _GEMINI_LOCK:
        async with async_playwright() as p:
            context = await p.chromium.launch_persistent_context(
                user_data_dir=str(CHROME_PROFILE_DIR),
                headless=False,
                viewport={"width": 1280, "height": 900},
                args=[
                    "--disable-blink-features=AutomationControlled",
                    "--no-sandbox",
                    "--disable-infobars",
                ],
            )
            try:
                try:
                    await context.grant_permissions(
                        ["clipboard-read", "clipboard-write"],
                        origin="https://gemini.google.com",
                    )
                except Exception:
                    pass

                page = await context.new_page()
                await page.goto("https://gemini.google.com/app", wait_until="domcontentloaded", timeout=45000)
                await asyncio.sleep(2.5)

                if "accounts.google.com" in page.url:
                    logger.warning(
                        "Gemini требует авторизацию в Google-аккаунте (профиль %s). Переход на резерв.",
                        CHROME_PROFILE_DIR,
                    )
                    return None

                input_selectors = [
                    "div.ql-editor[contenteditable='true']",
                    "rich-textarea div[contenteditable='true']",
                    "div[role='textbox'][contenteditable='true']",
                    "textarea[aria-label]",
                ]
                input_box = None
                for sel in input_selectors:
                    loc = page.locator(sel).first
                    try:
                        await loc.wait_for(state="visible", timeout=8000)
                        input_box = loc
                        break
                    except Exception:
                        continue

                if input_box is None:
                    logger.warning("Поле ввода Gemini не найдено на странице %s", page.url)
                    return None

                await input_box.click()
                await asyncio.sleep(0.4)

                # Insert multiline prompt cleanly without triggering Enter mid-prompt
                await page.keyboard.insert_text(prompt)
                await asyncio.sleep(0.6)

                send_btn = page.locator(
                    'button[aria-label*="Отправить"], button[aria-label*="Send"], button.send-button'
                ).first
                try:
                    if await send_btn.is_visible(timeout=2000):
                        await send_btn.click()
                    else:
                        await page.keyboard.press("Enter")
                except Exception:
                    await page.keyboard.press("Enter")

                # Wait for Gemini response to finish and Copy button to appear
                copy_selector = 'button[aria-label*="Копировать"], button[aria-label*="Copy"]'
                deadline = asyncio.get_running_loop().time() + timeout_sec
                copy_clicked = False

                # Give Gemini a moment to start streaming so we don't grab stale UI elements
                await asyncio.sleep(4.0)

                while asyncio.get_running_loop().time() < deadline:
                    # Wait until Stop generating button disappears if present
                    stop_btn = page.locator(
                        'button[aria-label*="Остановить"], button[aria-label*="Stop"]'
                    )
                    is_streaming = False
                    try:
                        if await stop_btn.count() > 0 and await stop_btn.first.is_visible():
                            is_streaming = True
                    except Exception:
                        pass

                    if not is_streaming:
                        copy_buttons = page.locator(copy_selector)
                        count = await copy_buttons.count()
                        if count > 0:
                            # Prefer the last visible response copy button
                            for idx in range(count - 1, -1, -1):
                                btn = copy_buttons.nth(idx)
                                try:
                                    if await btn.is_visible():
                                        await btn.click()
                                        copy_clicked = True
                                        break
                                except Exception:
                                    continue
                        if copy_clicked:
                            await asyncio.sleep(0.6)
                            break

                    await asyncio.sleep(1.2)

                clipboard_text = ""
                if copy_clicked:
                    try:
                        clipboard_text = await page.evaluate(
                            "async () => await navigator.clipboard.readText()"
                        )
                    except Exception:
                        clipboard_text = ""

                    if not clipboard_text and pyperclip is not None:
                        try:
                            clipboard_text = pyperclip.paste() or ""
                        except Exception:
                            clipboard_text = ""

                if clipboard_text and extract_json_object(clipboard_text):
                    return clipboard_text

                # Secondary extraction from rendered response DOM in case clipboard was blocked
                try:
                    dom_text = await page.evaluate(
                        """() => {
                            const nodes = document.querySelectorAll('message-content, model-response, .model-response-text');
                            if (!nodes.length) return '';
                            return nodes[nodes.length - 1].innerText || '';
                        }"""
                    )
                    if dom_text and extract_json_object(dom_text):
                        return dom_text
                except Exception:
                    pass

                return clipboard_text or None
            except Exception as exc:
                logger.warning("Gemini browser generation failed: %s", exc)
                return None
            finally:
                try:
                    await context.close()
                except Exception:
                    pass


# =============================================================================
# Backend 2: Local OpenAI-Compatible Server (localhost:8080)
# =============================================================================


async def _generate_via_local_openai(prompt: str, timeout_sec: int = 25) -> str | None:
    payload = {
        "model": "local-model",
        "temperature": 0.65,
        "messages": [
            {
                "role": "system",
                "content": SYSTEM_PROMPT,
            },
            {"role": "user", "content": prompt},
        ],
    }
    try:
        timeout = aiohttp.ClientTimeout(connect=3, total=timeout_sec)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(LOCAL_OPENAI_URL, json=payload) as resp:
                if resp.status != 200:
                    logger.info("Local OpenAI server HTTP %s", resp.status)
                    return None
                data = await resp.json()
                return data["choices"][0]["message"]["content"]
    except Exception as exc:
        logger.info("Local OpenAI server unavailable (%s): %s", LOCAL_OPENAI_URL, exc)
        return None


# =============================================================================
# Backend 3: Guaranteed Local Smart Packer (Zero-Crash Fallback)
# =============================================================================


def _detect_category_and_badge(title: str, summary: str, idx: int) -> tuple[str, str, str, str]:
    """Return (category, card_header, badge, semantic_theme)."""
    blob = f"{title} {summary}".lower()
    if any(k in blob for k in ("hack", "virus", "malware", "backdoor", "breach", "leak", "exploit", "взлом", "вирус", "утечк", "бэкдор")):
        return "ВЗЛОМ / БЕЗОПАСНОСТЬ", "security • угроза обнаружена", "вирус и утечка", "orange"
    if any(k in blob for k in ("ban", "restrict", "limit", "cut", "lawsuit", "block", "урезал", "запрет", "блокир", "лимит", "суд")):
        return "ЗАПРЕТЫ И ЛИМИТЫ", "access • ограничения", "доступа пока нет", "orange"
    if any(k in blob for k in ("llama", "qwen", "deepseek", "open source", "open-source", "weights", "gguf", "local", "free", "бесплатн")):
        return "ХАЛЯВА / OPEN SOURCE", "local-llm • запуск на ПК", "бесплатно для всех", "green"
    if any(k in blob for k in ("agent", "агент", "autonomous", "bypass", "cursor", "coding", "code")):
        return "БЕЗУМИЕ ИИ-АГЕНТОВ", "ai-agent • автономный режим", "человек не разрешал", "green"
    if any(k in blob for k in ("openai", "gpt", "claude", "anthropic", "gemini", "grok", "model", "модел")):
        return "ГОНКА МОДЕЛЕЙ", "release • тест новой модели", "новый уровень ИИ", "green"
    if any(k in blob for k in ("video", "видео", "audio", "voice", "image", "sora", "veo", "music")):
        return "НЕЙРО-ВИДЕО И ЗВУК", "промпт в нейросеть", "реалтайм генерация", "green"
    defaults = [
        ("ВЗЛОМ / РИСКИ", "security • монитор угроз", "проверь свой ПК", "orange"),
        ("ИИ-АГЕНТЫ", "ai-agent • лог сессии", "сделал сам", "green"),
        ("ЗАКРЫТЫЙ ДОСТУП", "release • статус доступа", "доступа пока нет", "orange"),
        ("ХАЛЯВА / ЧИТ-КОД", "open-weights • локально", "можно забрать", "green"),
        ("ДЕНЬГИ И КОРПОРАЦИИ", "market • урезали бюджет", "потери корпораций", "orange"),
        ("ПРОРЫВ ДНЯ", "benchmark • новый рекорд", "рвёт конкурентов", "green"),
    ]
    return defaults[idx % len(defaults)]


def _split_sentences(text: str) -> list[str]:
    clean = re.sub(r"\s+", " ", (text or "")).strip()
    if not clean:
        return []
    parts = re.split(r"(?<=[.!?])\s+", clean)
    return [p.strip() for p in parts if len(p.strip()) > 12]


def _shorten(text: str, max_len: int) -> str:
    text = re.sub(r"\s+", " ", (text or "")).strip()
    if len(text) <= max_len:
        return text
    cut = text[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-")
    return f"{cut}…" if cut else f"{text[: max_len - 1]}…"


def _pack_news_locally(
    news_items: list[dict[str, Any]],
    tg_tag: str = "@obhodpay",
    theme_mode: str = "auto",
) -> dict[str, Any]:
    tag = _normalize_tag(tg_tag)
    handle = tag.lstrip("@") or "obhodpay"
    items = list(news_items[:6])
    while len(items) < 6:
        items.append(_fallback_seed_news()[len(items) % 6])

    cards: list[dict[str, Any]] = []
    for idx, item in enumerate(items):
        title = item.get("title") or f"Жёсткий апдейт ИИ #{idx + 1}"
        summary_raw = item.get("summary") or title
        source = item.get("source") or "AI Radar"
        date_str = item.get("date") or _format_ru_date()
        category, card_header, badge, semantic_theme = _detect_category_and_badge(title, summary_raw, idx)

        theme = _normalize_theme_value(semantic_theme, theme_mode, idx)

        sentences = _split_sentences(summary_raw)
        summary = _shorten(" ".join(sentences[:2]) if sentences else summary_raw, 205)
        if len(summary) < 45:
            summary = _shorten(
                f"{title}. Подробности всплыли в {source} — обычным юзерам стоит быть начеку.",
                205,
            )

        bullets: list[str] = []
        if sentences:
            bullets.append(_shorten(sentences[0], 56))
        if len(sentences) > 1:
            bullets.append(_shorten(sentences[1], 56))
        bullets.append(f"статус: {badge}")
        if len(bullets) < 3:
            bullets.insert(0, _shorten(title, 56))
        while len(bullets) < 3:
            bullets.append(f"доступ без ограничений: {tag}")

        cards.append(
            {
                "category": category,
                "date": date_str,
                "theme": theme,
                "headline": _sanitize_headline_with_span(_shorten(title, 62)),
                "summary": summary,
                "card_header": card_header,
                "card_lines": bullets[:3],
                "source": source,
                "badge": badge,
            }
        )

    lead_title = _shorten(items[0].get("title", "Главное в мире ИИ"), 80)
    tiktok_caption = (
        f"🔥 За последние сутки в мире ИИ опять творится дичь.\n"
        f"Внутри: {lead_title} и ещё 5 инфоповодов без воды.\n\n"
        f"Какой слайд удивил или напряг сильнее? Кидай номер (01–06) в комменты 👇\n\n"
        f"Пока корпорации закрывают доступ и режут лимиты, забирай рабочие подписки и нейросети без ограничений в {tag}\n\n"
        f"#ИИ #нейросети #ai #обходаи #claude #chatgpt #gemini #технологии"
    )

    return {
        "cover_title": "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>",
        "cover_subtitle": "6 главных новостей от ОБХОД",
        "terminal_logs": [
            "ai-radar: scanning 5 feeds",
            "filter: corporate fluff dropped",
            "alert: 6 sharp signals locked",
            f"{handle}: unlimited access active",
        ],
        "tiktok_caption": tiktok_caption,
        "items": cards,
        "cards": cards,
    }


def _pack_custom_text_locally(
    raw_text: str,
    tg_tag: str = "@obhodpay",
    theme_mode: str = "auto",
) -> dict[str, Any]:
    tag = _normalize_tag(tg_tag)
    today = _format_ru_date()
    now_str = datetime.now().strftime("%H:%M:%S")
    clean = re.sub(r"\s+", " ", (raw_text or "").strip())
    sentences = _split_sentences(clean)
    if not sentences:
        sentences = [clean or "Срочный инфоповод из мира искусственного интеллекта."]

    # Split text into 6 chunks evenly
    chunks: list[str] = []
    if len(sentences) >= 6:
        step = len(sentences) / 6
        for i in range(6):
            start = int(i * step)
            end = int((i + 1) * step) if i < 5 else len(sentences)
            chunks.append(" ".join(sentences[start:end]).strip())
    else:
        words = clean.split()
        if len(words) >= 18:
            wstep = max(1, len(words) // 6)
            for i in range(6):
                part = " ".join(words[i * wstep : (i + 1) * wstep if i < 5 else len(words)]).strip()
                chunks.append(part or sentences[i % len(sentences)])
        else:
            for i in range(6):
                chunks.append(sentences[i % len(sentences)])

    angles = [
        ("ГЛАВНЫЙ УДАР", "signal • инфоповод", "срочный разбор", "orange", "Что случилось прямо сейчас"),
        ("ЦИФРЫ И ФАКТЫ", "facts • проверка", "жёсткие детали", "green", "Главные подробности без воды"),
        ("СКРЫТЫЙ РИСК", "warning • уязвимость", "стоит проверить", "orange", "Где тут подвох для тебя"),
        ("ЧТО ВНУТРИ", "engine • как работает", "внутренняя кухня", "green", "Как это устроено на деле"),
        ("КТО ПРОИГРАЛ", "access • ограничения", "лимиты и запреты", "orange", "Кому закрыли доступ"),
        ("ЧТО ДЕЛАТЬ", "action • план действий", "забирай чит-код", "green", "Как выжать пользу уже сегодня"),
    ]

    cards: list[dict[str, Any]] = []
    for idx in range(6):
        cat, header, badge, sem_theme, fallback_head = angles[idx]
        chunk = chunks[idx]
        chunk_sents = _split_sentences(chunk)
        headline_raw = _shorten(chunk_sents[0] if chunk_sents else fallback_head, 60)
        summary = _shorten(chunk, 200)
        if len(summary) < 40:
            summary = _shorten(f"{fallback_head}: {chunk}", 200)

        theme = _normalize_theme_value(sem_theme, theme_mode, idx)

        lines = [
            _shorten(chunk_sents[0] if chunk_sents else chunk, 58),
            _shorten(chunk_sents[1] if len(chunk_sents) > 1 else f"блок #{idx + 1}: {cat.lower()}", 58),
            _shorten(
                chunk_sents[2]
                if len(chunk_sents) > 2
                else f"статус: {badge}",
                58,
            ),
        ]

        cards.append(
            {
                "category": cat,
                "date": today,
                "theme": theme,
                "headline": _sanitize_headline_with_span(headline_raw),
                "summary": summary,
                "card_header": header,
                "card_lines": lines,
                "source": "ОБХОД AI",
                "badge": badge,
            }
        )

    handle = tag.lstrip("@") or "obhodpay"
    cover_head = _sanitize_cover_title(_shorten(sentences[0].upper(), 48))
    tiktok_caption = (
        f"⚡ РАЗБОР БЕЗ ВОДЫ: {_shorten(sentences[0], 110)}\n\n"
        f"Собрали всю жесть и факты в 6 коротких карточек. Какой пункт зацепил сильнее (01–06)? Пиши в комменты 👇\n\n"
        f"Пока корпорации закрывают доступ и режут лимиты, забирай рабочие подписки и нейросети без ограничений в {tag}\n\n"
        f"#ИИ #нейросети #разбор #обходаи #ai #технологии"
    )

    return {
        "cover_title": cover_head,
        "cover_subtitle": "Разбор по фактам от ОБХОД",
        "terminal_logs": [
            "input: custom signal received",
            f"parser: {len(clean)} chars -> 6 sharp cards",
            "mode: zero-fluff // editorial",
            f"{handle}: unlimited access active",
        ],
        "tiktok_caption": tiktok_caption,
        "items": cards,
        "cards": cards,
    }


# =============================================================================
# Public High-Level Orchestration Functions
# =============================================================================


def _has_valid_items(parsed: dict[str, Any] | None) -> bool:
    if not isinstance(parsed, dict):
        return False
    arr = parsed.get("items") or parsed.get("cards")
    return isinstance(arr, list) and len(arr) >= 1


async def _run_llm_chain(prompt: str, brain_mode: str, fast_mode: bool = False) -> tuple[dict[str, Any] | None, str]:
    """
    Execute configured brain chain:
      0. If fast_mode or brain_mode == 'fast': instant local packer (0ms)
      1. Browser Gemini Pro (if brain_mode == 'gemini' and not fast_mode)
      2. Local OpenAI server (http://localhost:8080/v1/chat/completions)
      3. Return (None, 'local_packer') for guaranteed local fallback
    """
    if fast_mode or brain_mode == "fast":
        return None, "fast_mode"

    if brain_mode == "gemini":
        raw = await _generate_via_gemini_browser(prompt)
        if raw:
            parsed = extract_json_object(raw)
            if _has_valid_items(parsed):
                return parsed, "gemini_pro_browser"
        logger.info("Браузерный Gemini Pro недоступен, пробуем резерв #1 (localhost:8080)...")

    raw_local = await _generate_via_local_openai(prompt)
    if raw_local:
        parsed = extract_json_object(raw_local)
        if _has_valid_items(parsed):
            return parsed, "local_openai_8080"

    return None, "local_packer"


async def build_news_carousel_script(
    news_items: list[dict[str, Any]] | None = None,
    *,
    ignore_seen: bool = False,
    priority_item: dict[str, Any] | None = None,
    fast_mode: bool = False,
) -> tuple[dict[str, Any], list[dict[str, Any]], str]:
    """
    Fetch fresh RSS candidates (up to 18 so AI editor can filter out corporate fluff)
    and compile the 8-slide JSON script.
    Returns: (normalized_payload, used_news_items, engine_used)
    """
    settings = get_settings()
    tg_tag = settings["tg_tag"]
    theme_mode = settings["theme_mode"]
    brain_mode = settings["brain_mode"]

    if news_items is None:
        pool_size = 6 if fast_mode else 18
        items = await fetch_fresh_news(
            limit=pool_size,
            ignore_seen=ignore_seen,
            priority_item=priority_item,
        )
    else:
        items = list(news_items)
        if priority_item:
            items = [priority_item] + [
                x for x in items if x.get("link") != priority_item.get("link")
            ]
        items = items[:18]

    prompt = _build_prompt(
        news_items=items,
        tg_tag=tg_tag,
        theme_mode=theme_mode,
        focus_first=bool(priority_item),
    )
    raw_parsed, engine = await _run_llm_chain(prompt, brain_mode=brain_mode, fast_mode=fast_mode)

    if raw_parsed is None:
        payload = _pack_news_locally(items[:6], tg_tag=tg_tag, theme_mode=theme_mode)
    else:
        payload = validate_and_normalize_payload(
            raw_parsed,
            tg_tag=tg_tag,
            theme_mode=theme_mode,
            fallback_items=items[:6],
        )

    return payload, items[:6], engine


async def build_custom_carousel_script(
    raw_text: str,
    *,
    fast_mode: bool = False,
) -> tuple[dict[str, Any], str]:
    """
    Turn any raw user note/text into a 6-card / 8-slide JSON script.
    Returns: (normalized_payload, engine_used)
    """
    settings = get_settings()
    tg_tag = settings["tg_tag"]
    theme_mode = settings["theme_mode"]
    brain_mode = settings["brain_mode"]

    prompt = _build_custom_text_prompt(raw_text, tg_tag=tg_tag, theme_mode=theme_mode)
    raw_parsed, engine = await _run_llm_chain(prompt, brain_mode=brain_mode, fast_mode=fast_mode)

    if raw_parsed is None:
        payload = _pack_custom_text_locally(raw_text, tg_tag=tg_tag, theme_mode=theme_mode)
    else:
        fallback_payload = _pack_custom_text_locally(raw_text, tg_tag=tg_tag, theme_mode=theme_mode)
        payload = validate_and_normalize_payload(
            raw_parsed,
            tg_tag=tg_tag,
            theme_mode=theme_mode,
        )
        # Preserve custom cover subtitle if model omitted it
        if not raw_parsed.get("cover_subtitle"):
            payload["cover_subtitle"] = fallback_payload["cover_subtitle"]

    return payload, engine
