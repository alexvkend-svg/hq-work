from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional, Tuple

from modules.lyric_studio.config import (
    AI_PROVIDER,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    OPENAI_API_KEY,
    OPENAI_BASE_URL,
    OPENAI_MODEL,
)
from modules.lyric_studio.schemas import LyricWord, PromoSlot, PushNotification, ThemeConfig, WidgetEvent

AVAILABLE_WIDGETS = [
    "breathing",
    "heartbeat",
    "notes",
    "altitude",
    "calendar",
    "battery",
    "call",
    "imessage",
    "location",
    "ticket",
    "weather",
    "promo",
]

KEYWORD_WIDGET_RULES: List[Tuple[str, List[str], Dict[str, Any], Optional[Dict[str, str]]]] = [
    (
        "breathing",
        ["дыш", "вдох", "выдох", "воздух", "задых", "тревог", "паник", "breath", "air", "inhale", "exhale", "anxiety"],
        {"phaseLabel": "Вдох / Выдох", "bpm": 6, "subtitle": "Осознанное дыхание"},
        {"app": "Health", "title": "Дыхание", "body": "Сделай глубокий вдох на 4 секунды"},
    ),
    (
        "heartbeat",
        ["сердц", "пульс", "бьёт", "бьет", "кров", "ритм", "heart", "pulse", "beat", "blood", "alive"],
        {"bpm": 124, "peakBpm": 148, "label": "Пульс сейчас"},
        {"app": "Apple Watch", "title": "Высокий пульс", "body": "142 уд/мин в состоянии покоя"},
    ),
    (
        "call",
        ["звон", "трубк", "гудк", "номер", "перезвон", "алло", "call", "ring", "phone", "dial", "missed"],
        {"caller": "Неизвестный", "status": "missed", "subtitle": "Пропущенный • только что"},
        {"app": "Телефон", "title": "Пропущенный вызов", "body": "Неизвестный (2) • 03:00"},
    ),
    (
        "imessage",
        ["пиш", "сообщ", "чат", "текст", "ответь", "смс", "печата", "text", "message", "typing", "reply", "dm"],
        {"sender": "Она", "preview": "я не сплю...", "typing": True},
        {"app": "Сообщения", "title": "Она", "body": "Ты ещё не спишь?"},
    ),
    (
        "battery",
        ["разряд", "сел", "сил нет", "пуст", "устал", "выгор", "ноль", "battery", "dead", "empty", "tired", "low", "1%"],
        {"startLevel": 14, "endLevel": 1, "label": "Режим энергосбережения"},
        {"app": "iOS", "title": "Низкий заряд", "body": "Осталось 1% заряда аккумулятора"},
    ),
    (
        "weather",
        ["дожд", "снег", "холод", "ветер", "гроз", "туман", "мороз", "зима", "rain", "snow", "cold", "storm", "wind", "ice"],
        {"condition": "rain", "temp": "-4°", "city": "Ночной город"},
        {"app": "Погода", "title": "Штормовое предупреждение", "body": "Ожидается ливень до утра"},
    ),
    (
        "location",
        ["город", "улиц", "дом", "далек", "рядом", "адрес", "карт", "москв", "питер", "city", "street", "home", "far", "map", "lost"],
        {"place": "Центр • 3.2 км", "coords": "55.7558° N, 37.6173° E"},
        {"app": "Локатор", "title": "Геопозиция обновлена", "body": "Последняя точка: Ночной проспект"},
    ),
    (
        "ticket",
        ["билет", "рейс", "самолет", "самолёт", "улет", "поезд", "уед", "аэропорт", "ticket", "flight", "plane", "one way", "leave", "run"],
        {"from": "MOW", "to": "NOWHERE", "gate": "G07", "seat": "14A"},
        {"app": "Wallet", "title": "Посадка открыта", "body": "Рейс в один конец • Выход G07"},
    ),
    (
        "altitude",
        ["высот", "пада", "вниз", "верх", "неб", "крыш", "лечу", "пропаст", "fall", "high", "sky", "roof", "fly", "drop"],
        {"startMeters": 420, "endMeters": 12, "trend": "down", "label": "Высота падения"},
        None,
    ),
    (
        "calendar",
        ["день", "дней", "ночь", "утро", "вчера", "завтра", "год", "время", "часы", "day", "night", "tomorrow", "yesterday", "time", "month"],
        {"day": "13", "month": "ДЕК", "events": "0 встреч", "counter": "365 дней"},
        {"app": "Календарь", "title": "Напоминание", "body": "0 встреч на сегодня"},
    ),
    (
        "notes",
        ["мысл", "памят", "забы", "помн", "слов", "чернов", "стих", "голос", "thought", "memory", "forget", "remember", "mind", "notes"],
        {"count": 47, "title": "Заметки • 03:14", "snippet": "не отправлять это сообщение..."},
        None,
    ),
]

HIGHLIGHT_KEYWORDS = [
    "любов", "сердц", "ночь", "кров", "огон", "боль", "крик", "пуст", "один", "дожд", "снег",
    "небо", "жизн", "смерт", "время", "навсегда", "никогда", "love", "heart", "night", "fire",
    "pain", "alone", "rain", "sky", "forever", "never", "die", "burn", "cold", "fall",
]


def _group_lines(lyrics: List[LyricWord]) -> List[Dict[str, Any]]:
    lines_map: Dict[int, List[LyricWord]] = {}
    for w in lyrics:
        lines_map.setdefault(w.lineIndex, []).append(w)

    lines: List[Dict[str, Any]] = []
    for idx in sorted(lines_map.keys()):
        ws = lines_map[idx]
        lines.append(
            {
                "lineIndex": idx,
                "startMs": min(w.startMs for w in ws),
                "endMs": max(w.endMs for w in ws),
                "text": " ".join(w.word for w in ws),
            }
        )
    return lines


def _local_rule_director(
    title: str,
    artist: str,
    lyrics: List[LyricWord],
    duration_ms: int,
    watermark: Optional[str] = None,
) -> Dict[str, Any]:
    lines = _group_lines(lyrics)
    full_text_lower = " ".join(w.word.lower() for w in lyrics)

    # Pick mood palette
    if any(k in full_text_lower for k in ("огон", "кров", "боль", "крик", "fire", "burn", "rage", "blood")):
        theme = ThemeConfig(
            accent="#fb7185",
            secondaryAccent="#f97316",
            backgroundStart="#12060b",
            backgroundEnd="#1f0a12",
            statusTime="02:47",
            watermark=watermark or "@ios.lyrics",
        )
    elif any(k in full_text_lower for k in ("дожд", "снег", "холод", "ночь", "пуст", "rain", "cold", "night", "alone")):
        theme = ThemeConfig(
            accent="#38bdf8",
            secondaryAccent="#818cf8",
            backgroundStart="#050814",
            backgroundEnd="#0f172a",
            statusTime="03:00",
            watermark=watermark or "@ios.lyrics",
        )
    else:
        theme = ThemeConfig(
            accent="#a855f7",
            secondaryAccent="#38bdf8",
            backgroundStart="#090714",
            backgroundEnd="#151029",
            statusTime="00:00",
            watermark=watermark or "@ios.lyrics",
        )

    # Highlight key words & mark stretched words (>1200ms)
    styled_lyrics: List[LyricWord] = []
    for i, w in enumerate(lyrics):
        lw = w.word.lower()
        is_long = (w.endMs - w.startMs) > 1200
        is_kw = any(k in lw for k in HIGHLIGHT_KEYWORDS)
        highlight = is_kw or is_long or (len(w.word) >= 7 and i % 5 == 0)
        styled_lyrics.append(
            LyricWord(
                word=w.word,
                startMs=w.startMs,
                endMs=w.endMs,
                lineIndex=w.lineIndex,
                highlight=highlight,
                color=theme.accent if highlight else None,
                stretch=is_long,
            )
        )

    # Map lines to widgets & pushes
    widgets: List[WidgetEvent] = []
    pushes: List[PushNotification] = []
    used_types: List[str] = []

    fallback_cycle = [
        ("heartbeat", {"bpm": 118, "peakBpm": 144, "label": "Ритм трека"}),
        ("notes", {"count": 24, "title": "Заметки", "snippet": title}),
        ("breathing", {"phaseLabel": "Вдох / Выдох", "bpm": 6, "subtitle": artist}),
        ("imessage", {"sender": artist[:16], "preview": "печатает...", "typing": True}),
        ("battery", {"startLevel": 18, "endLevel": 1, "label": "Низкий заряд"}),
    ]

    if not lines:
        # Demo/instrumental fallback widgets
        seg = max(4000, duration_ms // 4)
        for idx in range(4):
            w_type, w_props = fallback_cycle[idx % len(fallback_cycle)]
            widgets.append(
                WidgetEvent(
                    id=f"w_{idx}",
                    startMs=idx * seg,
                    endMs=min(duration_ms, (idx + 1) * seg),
                    type=w_type,  # type: ignore[arg-type]
                    props=w_props,
                )
            )
    else:
        for idx, ln in enumerate(lines):
            text_low = ln["text"].lower()
            matched_rule = None
            for rule in KEYWORD_WIDGET_RULES:
                if any(k in text_low for k in rule[1]):
                    matched_rule = rule
                    break

            if matched_rule:
                w_type, w_props, push_tpl = matched_rule[0], dict(matched_rule[2]), matched_rule[3]
                if push_tpl and len(pushes) < 3:
                    if not pushes or ln["startMs"] - pushes[-1].startMs >= 5000:
                        pushes.append(
                            PushNotification(
                                id=f"p_{len(pushes)}",
                                startMs=ln["startMs"],
                                durationMs=3600,
                                app=push_tpl["app"],
                                title=push_tpl["title"],
                                body=push_tpl["body"],
                            )
                        )
            else:
                # Pick a fresh widget from fallback_cycle
                pick_idx = idx % len(fallback_cycle)
                w_type, w_props = fallback_cycle[pick_idx][0], dict(fallback_cycle[pick_idx][1])

            # Merge consecutive identical widget types to avoid jitter
            if widgets and widgets[-1].type == w_type and ln["startMs"] - widgets[-1].endMs < 1500:
                widgets[-1].endMs = max(widgets[-1].endMs, ln["endMs"])
            else:
                start_ms = ln["startMs"]
                end_ms = max(start_ms + 2400, ln["endMs"])
                if widgets and start_ms < widgets[-1].endMs:
                    widgets[-1].endMs = start_ms
                widgets.append(
                    WidgetEvent(
                        id=f"w_{len(widgets)}",
                        startMs=start_ms,
                        endMs=min(duration_ms, end_ms),
                        type=w_type,  # type: ignore[arg-type]
                        props=w_props,
                    )
                )
                used_types.append(w_type)

    # Ensure at least 1 push notification for iOS feel
    if not pushes and duration_ms >= 6000:
        pushes.append(
            PushNotification(
                id="p_0",
                startMs=min(3500, duration_ms // 4),
                durationMs=3800,
                app="Apple Music",
                title=title,
                body=f"{artist} • Сейчас играет",
            )
        )

    promo_start = int(duration_ms * 0.58)
    promo_end = min(duration_ms - 800, promo_start + 5500)
    promo = PromoSlot(
        enabled=True,
        startMs=max(0, promo_start),
        endMs=max(promo_start + 2500, promo_end),
        badge="TELEGRAM",
        title="Здесь могла быть ваша реклама",
        subtitle="t.me/your_channel • Новые треки каждый день",
        accent=theme.accent,
    )

    return {
        "directorUsed": "local-rules",
        "theme": theme.model_dump(),
        "lyrics": [w.model_dump() for w in styled_lyrics],
        "widgets": [w.model_dump() for w in widgets],
        "pushes": [p.model_dump() for p in pushes],
        "promoSlot": promo.model_dump(),
    }


def _build_director_prompt(title: str, artist: str, lyrics: List[LyricWord], duration_ms: int) -> str:
    compact_words = [
        {"i": idx, "w": w.word, "s": w.startMs, "e": w.endMs, "l": w.lineIndex}
        for idx, w in enumerate(lyrics)
    ]
    return f"""You are an elite TikTok/Reels kinetic lyric-video director designing an iOS Glassmorphism dashboard video.
Track: "{title}" by "{artist}". Total clip duration: {duration_ms} ms.

Input words (index i, word w, startMs s, endMs e, lineIndex l):
{json.dumps(compact_words, ensure_ascii=False)}

Available widget types (ONLY use these exact strings):
{json.dumps(AVAILABLE_WIDGETS)}

Return STRICT valid JSON with this exact schema:
{{
  "theme": {{
    "accent": "#38bdf8",
    "secondaryAccent": "#a855f7",
    "backgroundStart": "#070912",
    "backgroundEnd": "#111827",
    "statusTime": "03:00",
    "watermark": "@ios.lyrics",
    "typographyMode": "word"
  }},
  "highlights": [
    {{"i": 0, "highlight": true, "color": "#38bdf8", "stretch": false}}
  ],
  "widgets": [
    {{"startMs": 0, "endMs": 4500, "type": "heartbeat", "props": {{"bpm": 128, "peakBpm": 152, "label": "Пульс"}}}}
  ],
  "pushes": [
    {{"startMs": 2500, "durationMs": 3600, "app": "Сообщения", "title": "Она", "body": "короткий эмоциональный текст в тему строки"}}
  ],
  "promoSlot": {{
    "enabled": true,
    "startMs": {int(duration_ms * 0.6)},
    "endMs": {min(duration_ms - 500, int(duration_ms * 0.6) + 5000)},
    "badge": "TELEGRAM",
    "title": "Здесь могла быть ваша реклама",
    "subtitle": "t.me/your_channel"
  }}
}}

Rules:
- Match every widget to the emotional meaning of the lyric lines in that time window.
- Never overlap widget startMs/endMs; cover most of the clip with 3 to 6 smooth widget transitions.
- Generate 2 to 3 punchy iOS push notifications timed to impactful moments.
- Pick 15-30% of emotionally strong words for "highlights". Set stretch:true if (e - s) > 1200.
- Use Russian text for widget labels/pushes if the lyrics are in Russian, otherwise match the song language.
- Output ONLY JSON, no markdown fences."""


def _merge_llm_result(
    raw: Dict[str, Any],
    lyrics: List[LyricWord],
    duration_ms: int,
    watermark: Optional[str],
    director_name: str,
) -> Dict[str, Any]:
    theme_raw = raw.get("theme") or {}
    if watermark:
        theme_raw["watermark"] = watermark
    theme = ThemeConfig(**{k: v for k, v in theme_raw.items() if k in ThemeConfig.model_fields})

    hl_map: Dict[int, Dict[str, Any]] = {}
    for h in raw.get("highlights") or []:
        if isinstance(h, dict) and "i" in h:
            hl_map[int(h["i"])] = h

    styled_lyrics: List[LyricWord] = []
    for idx, w in enumerate(lyrics):
        h = hl_map.get(idx, {})
        is_long = (w.endMs - w.startMs) > 1200
        styled_lyrics.append(
            LyricWord(
                word=w.word,
                startMs=w.startMs,
                endMs=w.endMs,
                lineIndex=w.lineIndex,
                highlight=bool(h.get("highlight", False)),
                color=h.get("color") or (theme.accent if h.get("highlight") else None),
                stretch=bool(h.get("stretch", False)) or is_long,
            )
        )

    widgets: List[WidgetEvent] = []
    for idx, item in enumerate(raw.get("widgets") or []):
        if not isinstance(item, dict):
            continue
        w_type = item.get("type")
        if w_type not in AVAILABLE_WIDGETS:
            continue
        s_ms = max(0, int(item.get("startMs", 0)))
        e_ms = min(duration_ms, max(s_ms + 1200, int(item.get("endMs", s_ms + 3000))))
        widgets.append(
            WidgetEvent(
                id=f"w_{idx}",
                startMs=s_ms,
                endMs=e_ms,
                type=w_type,
                props=item.get("props") if isinstance(item.get("props"), dict) else {},
            )
        )
    widgets.sort(key=lambda x: x.startMs)

    pushes: List[PushNotification] = []
    for idx, p in enumerate(raw.get("pushes") or []):
        if not isinstance(p, dict):
            continue
        pushes.append(
            PushNotification(
                id=f"p_{idx}",
                startMs=max(0, int(p.get("startMs", 1000))),
                durationMs=max(1800, min(6000, int(p.get("durationMs", 3600)))),
                app=str(p.get("app") or "Messages"),
                title=str(p.get("title") or "Уведомление"),
                body=str(p.get("body") or ""),
            )
        )

    promo_raw = raw.get("promoSlot") or {}
    promo = PromoSlot(
        enabled=bool(promo_raw.get("enabled", True)),
        startMs=max(0, int(promo_raw.get("startMs", int(duration_ms * 0.6)))),
        endMs=min(duration_ms, int(promo_raw.get("endMs", int(duration_ms * 0.85)))),
        badge=str(promo_raw.get("badge") or "TELEGRAM"),
        title=str(promo_raw.get("title") or "Здесь могла быть ваша реклама"),
        subtitle=str(promo_raw.get("subtitle") or "t.me/your_channel"),
        accent=str(promo_raw.get("accent") or theme.accent),
    )

    return {
        "directorUsed": director_name,
        "theme": theme.model_dump(),
        "lyrics": [w.model_dump() for w in styled_lyrics],
        "widgets": [w.model_dump() for w in widgets],
        "pushes": [p.model_dump() for p in pushes],
        "promoSlot": promo.model_dump(),
    }


def _extract_json_obj(text: str) -> Dict[str, Any]:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


def direct_scenario(
    title: str,
    artist: str,
    lyrics: List[LyricWord],
    duration_ms: int,
    provider: Optional[str] = None,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
    watermark: Optional[str] = None,
) -> Dict[str, Any]:
    chosen = (provider or AI_PROVIDER or "local").strip().lower()

    if chosen == "openai":
        key = (api_key or OPENAI_API_KEY).strip()
        if key:
            try:
                from openai import OpenAI

                client = OpenAI(api_key=key, base_url=(base_url or OPENAI_BASE_URL).strip())
                mdl = (model or OPENAI_MODEL).strip()
                resp = client.chat.completions.create(
                    model=mdl,
                    temperature=0.6,
                    response_format={"type": "json_object"},
                    messages=[
                        {"role": "system", "content": "You return only valid JSON matching the requested schema."},
                        {"role": "user", "content": _build_director_prompt(title, artist, lyrics, duration_ms)},
                    ],
                )
                content = resp.choices[0].message.content or "{}"
                parsed = _extract_json_obj(content)
                return _merge_llm_result(parsed, lyrics, duration_ms, watermark, f"openai:{mdl}")
            except Exception:
                pass

    if chosen == "gemini":
        key = (api_key or GEMINI_API_KEY).strip()
        if key:
            try:
                from google import genai
                from google.genai import types

                client = genai.Client(api_key=key)
                mdl = (model or GEMINI_MODEL).strip()
                resp = client.models.generate_content(
                    model=mdl,
                    contents=_build_director_prompt(title, artist, lyrics, duration_ms),
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.6,
                    ),
                )
                parsed = _extract_json_obj(resp.text or "{}")
                return _merge_llm_result(parsed, lyrics, duration_ms, watermark, f"gemini:{mdl}")
            except Exception:
                pass

    return _local_rule_director(title, artist, lyrics, duration_ms, watermark=watermark)
