from __future__ import annotations

import html
import logging
import re
from pathlib import Path
from typing import Any

from playwright.async_api import async_playwright

logger = logging.getLogger("obhod.renderer")

BASE_DIR = Path(__file__).resolve().parent
BACKEND_DIR = BASE_DIR.parent.parent
REPO_ROOT = BACKEND_DIR.parent
DATA_DIR = BACKEND_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
DEFAULT_OUT_DIR = DATA_DIR / "out_slides"
DEFAULT_OUT_DIR.mkdir(parents=True, exist_ok=True)
AI_LOGOS_DIR = REPO_ROOT / "assets" / "ai-logos"

SLIDE_WIDTH = 1080
SLIDE_HEIGHT = 1350

LIME = "#B8FF00"
ORANGE = "#FF5E1A"

GOOGLE_FONTS_LINK = (
    "https://fonts.googleapis.com/css2?"
    "family=Inter:wght@500;600;700;800;900&"
    "family=JetBrains+Mono:wght@400;500;600;700;800&display=swap"
)

_LOGO_CACHE: dict[str, str] = {}

BRAND_CATALOG: list[tuple[str, str, str, tuple[str, ...]]] = [
    ("sora", "Sora AI", "#38BDF8", ("sora",)),
    ("openai", "ChatGPT / OpenAI", "#10A37F", ("openai", "chatgpt", "gpt-", "gpt ", "gpt4", "gpt5", "astra", "o1", "o3")),
    ("claude", "Claude", "#D97757", ("claude", "anthropic", "sonnet", "opus", "haiku")),
    ("gemini", "Gemini", "#4285F4", ("gemini", "google ai", "google ", "veo", "deepmind")),
    ("deepseek", "DeepSeek", "#4D6BFE", ("deepseek",)),
    ("grok", "Grok xAI", "#E4E4E7", ("grok", "xai", "илон маск", "маска")),
    ("cursor", "Cursor", "#38BDF8", ("cursor",)),
    ("midjourney", "Midjourney", "#A855F7", ("midjourney",)),
    ("qwen", "Qwen", "#6366F1", ("qwen", "alibaba")),
    ("meta", "Meta Llama", "#0668E1", ("llama", "meta ")),
    ("perplexity", "Perplexity", "#20B2AA", ("perplexity",)),
    ("runway", "Runway", "#EC4899", ("runway", "gen-3", "gen-4")),
]

DEFAULT_SPARK_SVG = (
    '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">'
    '<path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" fill="currentColor"/></svg>'
)


def _load_brand_svg(brand_key: str, size_px: int = 34) -> str:
    if brand_key not in _LOGO_CACHE:
        p = AI_LOGOS_DIR / f"{brand_key}.svg"
        if p.exists():
            raw = p.read_text(encoding="utf-8", errors="replace").strip()
            # Ensure crisp sizing cleanly without changing aspect ratio
            raw = re.sub(r'\swidth="[^"]*"', "", raw, count=1)
            raw = re.sub(r'\sheight="[^"]*"', "", raw, count=1)
            raw = raw.replace("<svg", f'<svg width="{size_px}" height="{size_px}"', 1)
            _LOGO_CACHE[brand_key] = raw
        else:
            _LOGO_CACHE[brand_key] = DEFAULT_SPARK_SVG.replace("<svg", f'<svg width="{size_px}" height="{size_px}"', 1)
            return _LOGO_CACHE[brand_key]
    svg = _LOGO_CACHE[brand_key]
    if size_px != 34:
        svg = re.sub(r'width="\d+" height="\d+"', f'width="{size_px}" height="{size_px}"', svg, count=1)
    return svg


def _detect_ai_brand(card: dict[str, Any]) -> tuple[str, str, str, str]:
    """Return (brand_key, brand_label, glow_hex, inline_svg)."""
    blob = " ".join(
        [
            str(card.get("headline") or ""),
            str(card.get("summary") or ""),
            str(card.get("card_header") or ""),
            " ".join(str(x) for x in (card.get("card_lines") or [])),
        ]
    ).lower()
    for key, label, color, keywords in BRAND_CATALOG:
        if any(kw in blob for kw in keywords):
            return key, label, color, _load_brand_svg(key, 32)
    return "ai", "ОБХОД AI", LIME, DEFAULT_SPARK_SVG.replace("<svg", '<svg width="30" height="30"', 1)


def _normalize_tag(tg_tag: str) -> tuple[str, str]:
    tag = (tg_tag or "@obhodpay").strip()
    if not tag.startswith("@"):
        tag = f"@{tag.lstrip('@')}"
    handle = tag.lstrip("@") or "obhodpay"
    return tag, handle


def _accent_for_theme(theme: str) -> tuple[str, str, str]:
    if theme == "orange":
        return ORANGE, "rgba(255, 94, 26, 0.24)", "rgba(255, 94, 26, 0.38)"
    return LIME, "rgba(184, 255, 0, 0.22)", "rgba(184, 255, 0, 0.36)"


def _base_css(accent: str, glow_rgba: str, border_rgba: str) -> str:
    return f"""
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    html, body {{
      width: {SLIDE_WIDTH}px; height: {SLIDE_HEIGHT}px; overflow: hidden;
      background-color: #0D0E10; color: #F4F5F7;
      font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;
    }}
    .canvas {{
      position: relative; width: {SLIDE_WIDTH}px; height: {SLIDE_HEIGHT}px;
      padding: 48px 58px 42px 58px; display: flex; flex-direction: column;
      justify-content: space-between; overflow: hidden; background-color: #0D0E10;
      background-image: radial-gradient(rgba(255, 255, 255, 0.08) 1.5px, transparent 1.5px);
      background-size: 28px 28px;
    }}
    .glow-tr {{
      position: absolute; top: -190px; right: -170px; width: 680px; height: 680px;
      border-radius: 50%; background: radial-gradient(circle, {glow_rgba} 0%, rgba(13, 14, 16, 0) 68%);
      pointer-events: none; z-index: 0;
    }}
    .glow-bl {{
      position: absolute; bottom: -260px; left: -220px; width: 560px; height: 560px;
      border-radius: 50%; background: radial-gradient(circle, rgba(255, 255, 255, 0.045) 0%, rgba(13, 14, 16, 0) 70%);
      pointer-events: none; z-index: 0;
    }}
    .layer {{ position: relative; z-index: 2; }}
    .header {{ display: flex; align-items: center; justify-content: space-between; width: 100%; }}
    .brand {{ display: flex; align-items: center; gap: 16px; }}
    .brand-badge {{
      width: 50px; height: 50px; border-radius: 14px; background: {LIME}; color: #0D0E10;
      display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 21px;
      letter-spacing: -0.04em; box-shadow: 0 0 28px rgba(184, 255, 0, 0.25);
    }}
    .brand-name {{ font-weight: 900; font-size: 24px; letter-spacing: 0.06em; color: #FFFFFF; }}
    .counter {{
      font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 21px; font-weight: 700;
      letter-spacing: 0.08em; color: #E2E5EC; background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12); padding: 10px 20px; border-radius: 999px;
    }}
    .footer {{
      display: flex; align-items: center; justify-content: space-between; width: 100%;
      padding-top: 16px; border-top: 1px solid rgba(255, 255, 255, 0.08);
    }}
    .footer-left {{
      font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 17px; font-weight: 500;
      color: rgba(255, 255, 255, 0.45); letter-spacing: 0.03em;
    }}
    .watermark {{
      font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 20px; font-weight: 700;
      color: rgba(255, 255, 255, 0.78); letter-spacing: 0.02em;
    }}
    """


def _wrap_document(title: str, css: str, body: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width={SLIDE_WIDTH}, initial-scale=1.0" />
  <title>{html.escape(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="{GOOGLE_FONTS_LINK}" rel="stylesheet" />
  <style>{css}</style>
</head>
<body>{body}</body>
</html>"""


def _header_html(slide_num: int, total_slides: int) -> str:
    return f"""
    <header class="header layer">
      <div class="brand">
        <div class="brand-badge">OB</div>
        <div class="brand-name">ОБХОД AI</div>
      </div>
      <div class="counter">{slide_num:02d} / {total_slides:02d}</div>
    </header>
    """


def _footer_html(tg_tag: str, left_text: str = "OBHOD AI // VERIFIED DIGEST") -> str:
    return f"""
    <footer class="footer layer">
      <div class="footer-left">{html.escape(left_text)}</div>
      <div class="watermark">{html.escape(tg_tag)}</div>
    </footer>
    """


def _style_cover_headline(raw_title: str) -> str:
    text = (raw_title or "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА НЕДЕЛЮ?</span>").strip()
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
            temp = temp.replace(f"@@CSPAN_{i}@@", f'<span class="cover-accent">{inner}</span>')
        return temp

    if "В ИИ" in temp.upper():
        return re.sub(r"(В ИИ[^<]*)", r'<span class="cover-accent">\1</span>', temp, count=1, flags=re.I)
    words = temp.split()
    if len(words) >= 3:
        return " ".join(words[:-2]) + f' <span class="cover-accent">{" ".join(words[-2:])}</span>'
    return f'<span class="cover-accent">{temp}</span>'


def build_cover_html(payload: dict[str, Any], tg_tag: str, accent_theme: str = "lime", total_slides: int = 8) -> str:
    tag, _ = _normalize_tag(tg_tag)
    accent, glow, border = _accent_for_theme(accent_theme)
    base = _base_css(accent, glow, border)

    logs = payload.get("terminal_logs") or []
    logs_html = "\n".join(f'<div class="bg-log-line">{html.escape(str(line))}</div>' for line in logs[:4])
    cover_title = str(payload.get("cover_title") or "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА НЕДЕЛЮ?</span>")
    cover_subtitle = str(payload.get("cover_subtitle") or "Главные события от ОБХОД")

    plain_title_len = len(re.sub(r"<[^>]+>", "", cover_title))
    title_size = "80px" if plain_title_len <= 34 else ("70px" if plain_title_len <= 48 else "60px")

    # Official AI Brand Logos row on cover
    cover_logos = [
        ("openai", "#10A37F", _load_brand_svg("openai", 44)),
        ("claude", "#D97757", _load_brand_svg("claude", 44)),
        ("gemini", "#4285F4", _load_brand_svg("gemini", 44)),
        ("deepseek", "#4D6BFE", _load_brand_svg("deepseek", 44)),
    ]
    logo_tiles_html = "\n".join(
        f'<div class="icon-tile" style="color:#FFFFFF;border-color:{c}66;box-shadow:0 12px 34px {c}33;">{svg}</div>'
        for _, c, svg in cover_logos
    )

    extra_css = f"""
    .bg-news-word {{
      position: absolute; top: 130px; left: -26px; right: -26px;
      font-family: 'Inter', sans-serif; font-weight: 900; font-size: 318px; line-height: 0.88;
      letter-spacing: -0.04em; color: transparent; -webkit-text-stroke: 2.5px rgba(255, 255, 255, 0.08);
      user-select: none; pointer-events: none; z-index: 1; text-align: center;
    }}
    .bg-logs {{
      position: absolute; top: 165px; left: 60px; right: 60px; z-index: 1;
      display: flex; flex-direction: column; gap: 12px; pointer-events: none;
    }}
    .bg-log-line {{
      font-family: 'JetBrains Mono', monospace; font-size: 19px; font-weight: 500;
      color: rgba(184, 255, 0, 0.24); letter-spacing: 0.02em; white-space: nowrap;
      overflow: hidden; text-overflow: ellipsis;
    }}
    .cover-center {{
      display: flex; flex-direction: column; gap: 40px;
      margin-top: auto; margin-bottom: auto; padding-top: 110px;
    }}
    .icon-row {{ display: flex; align-items: center; gap: 18px; }}
    .icon-tile {{
      width: 92px; height: 92px; border-radius: 24px;
      display: flex; align-items: center; justify-content: center;
      background: rgba(20, 22, 28, 0.94); border: 1.5px solid rgba(255, 255, 255, 0.16);
    }}
    .cover-title {{
      font-size: {title_size}; font-weight: 900; line-height: 1.05;
      letter-spacing: -0.03em; color: #FFFFFF; text-transform: uppercase; word-break: break-word;
    }}
    .cover-accent {{ color: {accent}; }}
    .cover-cta-bar {{
      display: flex; align-items: center; justify-content: space-between; gap: 20px;
      margin-bottom: 22px; padding: 24px 28px; border-radius: 24px;
      background: rgba(255, 255, 255, 0.045); border: 1px solid rgba(255, 255, 255, 0.12);
    }}
    .cover-sub {{ font-size: 26px; font-weight: 700; color: #E5E7EB; }}
    .swipe-pill {{
      font-family: 'Inter', sans-serif; font-size: 25px; font-weight: 900; color: #0D0E10;
      background: {accent}; padding: 14px 28px; border-radius: 999px; white-space: nowrap;
      box-shadow: 0 8px 28px {glow};
    }}
    """

    body = f"""
    <div class="canvas">
      <div class="glow-tr"></div>
      <div class="glow-bl"></div>
      <div class="bg-news-word">AI</div>
      <div class="bg-logs">{logs_html}</div>

      {_header_html(1, total_slides)}

      <main class="cover-center layer">
        <div class="icon-row">{logo_tiles_html}</div>
        <h1 class="cover-title">{_style_cover_headline(cover_title)}</h1>
      </main>

      <div class="layer">
        <div class="cover-cta-bar">
          <div class="cover-sub">{html.escape(cover_subtitle)}</div>
          <div class="swipe-pill">Листай →</div>
        </div>
        {_footer_html(tag, left_text=f"SWIPE // {tag.upper()}")}
      </div>
    </div>
    """
    return _wrap_document("Slide 01 - Cover", base + extra_css, body)


def build_card_html(card: dict[str, Any], card_index: int, tg_tag: str, total_slides: int = 8) -> str:
    tag, _ = _normalize_tag(tg_tag)
    slide_num = card_index + 1
    theme = str(card.get("theme") or "lime").lower()
    accent, glow, border = _accent_for_theme(theme)
    base = _base_css(accent, glow, border)

    _, brand_label, brand_color, brand_svg = _detect_ai_brand(card)

    category = html.escape(str(card.get("category") or "ИИ-РАДАР"))
    date_str = html.escape(str(card.get("date") or ""))
    headline_html = str(card.get("headline") or "Событие в мире ИИ")
    plain_headline_len = len(re.sub(r"<[^>]+>", "", headline_html))
    headline_size = "54px" if plain_headline_len <= 44 else ("48px" if plain_headline_len <= 64 else "42px")

    summary = html.escape(str(card.get("summary") or ""))
    card_header = html.escape(str(card.get("card_header") or "ДЕТАЛИ"))
    lines = card.get("card_lines") or []

    term_rows: list[str] = []
    for raw_line in lines[:3]:
        line_str = str(raw_line).strip()
        m_prefix = re.match(r"^(Суть:|Эффект:|Вывод:)\s*(.+)$", line_str, flags=re.I)
        if m_prefix:
            kw_html = f'<span class="term-kw">{html.escape(m_prefix.group(1))}</span> '
            body_txt = html.escape(m_prefix.group(2))
        else:
            kw_html = ""
            body_txt = html.escape(line_str)
        term_rows.append(
            f"""
            <div class="term-line">
              <span class="term-prompt">&gt;</span>
              <span class="term-text">{kw_html}{body_txt}</span>
            </div>
            """
        )
    lines_html = "\n".join(term_rows)
    badge = html.escape(str(card.get("badge") or "разбор"))

    extra_css = f"""
    .card-body {{
      display: flex; flex-direction: column; gap: 24px;
      margin-top: 22px; margin-bottom: auto;
    }}
    .meta-row {{
      display: flex; align-items: center; justify-content: space-between; gap: 18px;
    }}
    .left-meta {{ display: flex; align-items: center; gap: 20px; }}
    .big-num {{
      font-family: 'JetBrains Mono', monospace; font-weight: 800; font-size: 98px;
      line-height: 0.86; letter-spacing: -0.05em; color: {accent};
      text-shadow: 0 0 38px {glow};
    }}
    .brand-chip {{
      display: inline-flex; align-items: center; gap: 12px; padding: 12px 20px;
      border-radius: 18px; background: rgba(255, 255, 255, 0.06);
      border: 1.5px solid {brand_color}55;
      box-shadow: 0 10px 28px {brand_color}29;
      color: #FFFFFF;
    }}
    .brand-chip-name {{
      font-family: 'Inter', sans-serif; font-size: 21px; font-weight: 800;
      letter-spacing: -0.01em; color: #FFFFFF;
    }}
    .meta-tags {{ display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }}
    .cat-pill {{
      font-family: 'JetBrains Mono', monospace; font-size: 18px; font-weight: 700;
      letter-spacing: 0.08em; color: {accent}; background: rgba(255, 255, 255, 0.045);
      border: 1px solid {border}; padding: 8px 16px; border-radius: 12px; text-transform: uppercase;
    }}
    .date-label {{
      font-family: 'JetBrains Mono', monospace; font-size: 18px; font-weight: 600;
      color: rgba(255, 255, 255, 0.55); letter-spacing: 0.06em;
    }}
    .headline {{
      font-size: {headline_size}; font-weight: 900; line-height: 1.1;
      letter-spacing: -0.03em; color: #FFFFFF;
    }}
    .headline span {{ color: {accent}; }}
    .summary {{
      font-size: 27px; font-weight: 500; line-height: 1.42; color: #D4D9E2;
    }}
    .terminal-card {{
      margin-top: 4px; background: linear-gradient(180deg, #15181E 0%, #111318 100%);
      border: 1.5px solid rgba(255, 255, 255, 0.11); border-top: 2px solid {border};
      border-radius: 24px; overflow: hidden; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }}
    .term-bar {{
      display: flex; align-items: center; justify-content: space-between;
      padding: 16px 24px; background: rgba(255, 255, 255, 0.035);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }}
    .term-dots {{ display: flex; gap: 8px; }}
    .term-dot {{ width: 11px; height: 11px; border-radius: 50%; background: rgba(255, 255, 255, 0.22); }}
    .term-dot.active {{ background: {accent}; }}
    .term-title {{
      font-family: 'JetBrains Mono', monospace; font-size: 18px; font-weight: 600;
      color: rgba(255, 255, 255, 0.72); letter-spacing: 0.02em;
    }}
    .term-body {{ padding: 22px 26px 26px 26px; display: flex; flex-direction: column; gap: 16px; }}
    .term-line {{
      display: flex; align-items: flex-start; gap: 14px;
      font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 500;
      line-height: 1.38; color: #EFF2F7;
    }}
    .term-prompt {{ color: {accent}; font-weight: 800; flex-shrink: 0; }}
    .term-kw {{ color: {accent}; font-weight: 700; }}
    .pills-row {{
      display: flex; align-items: center; justify-content: space-between;
      gap: 18px; margin-bottom: 20px;
    }}
    .source-pill {{
      font-family: 'JetBrains Mono', monospace; font-size: 21px; font-weight: 700;
      color: #FFFFFF; background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.16); padding: 13px 24px; border-radius: 999px;
      white-space: nowrap;
    }}
    .source-pill b {{ color: rgba(255, 255, 255, 0.5); font-weight: 500; margin-right: 8px; }}
    .status-pill {{
      font-family: 'Inter', sans-serif; font-size: 20px; font-weight: 900;
      color: #0D0E10; background: {accent}; padding: 13px 24px; border-radius: 999px;
      box-shadow: 0 8px 26px {glow}; white-space: nowrap;
    }}
    """

    body = f"""
    <div class="canvas">
      <div class="glow-tr"></div>
      <div class="glow-bl"></div>

      {_header_html(slide_num, total_slides)}

      <main class="card-body layer">
        <div class="meta-row">
          <div class="left-meta">
            <div class="big-num">{card_index:02d}</div>
            <div class="brand-chip">
              {brand_svg}
              <span class="brand-chip-name">{html.escape(brand_label)}</span>
            </div>
          </div>
          <div class="meta-tags">
            <div class="cat-pill">{category}</div>
            <div class="date-label">{date_str}</div>
          </div>
        </div>

        <h1 class="headline">{headline_html}</h1>
        <p class="summary">{summary}</p>

        <section class="terminal-card">
          <div class="term-bar">
            <div class="term-dots">
              <span class="term-dot active"></span>
              <span class="term-dot"></span>
              <span class="term-dot"></span>
            </div>
            <div class="term-title">{card_header}</div>
          </div>
          <div class="term-body">{lines_html}</div>
        </section>
      </main>

      <div class="layer">
        <div class="pills-row">
          <div class="source-pill"><b>ТГК:</b>{html.escape(tag)}</div>
          <div class="status-pill">{badge}</div>
        </div>
        {_footer_html(tag, left_text=f"CARD {card_index:02d} // {category}")}
      </div>
    </div>
    """
    return _wrap_document(f"Slide {slide_num:02d} - Card {card_index:02d}", base + extra_css, body)


def build_outro_html(
    payload: dict[str, Any],
    tg_tag: str,
    accent_theme: str = "lime",
    card_count: int = 6,
    total_slides: int = 8,
) -> str:
    tag, handle = _normalize_tag(tg_tag)
    accent, glow, border = _accent_for_theme(accent_theme)
    base = _base_css(accent, glow, border)

    cards = payload.get("items") or payload.get("cards") or []
    top_takeaway = str(payload.get("top_takeaway") or "").strip()
    cols = 3 if card_count in (3, 6) else 4
    tile_items = []
    for idx in range(1, card_count + 1):
        c_theme = (
            str(cards[idx - 1].get("theme", "green")).lower()
            if idx - 1 < len(cards)
            else ("green" if idx % 2 == 1 else "orange")
        )
        tile_accent = ORANGE if c_theme == "orange" else LIME
        tile_items.append(
            f"""
            <div class="num-tile" style="--tile-accent: {tile_accent};">
              <div class="tile-dot"></div>
              <div class="tile-num">{idx:02d}</div>
            </div>
            """
        )
    tiles_html = "\n".join(tile_items)

    takeaway_html = (
        f"""
        <div class="takeaway-box">
          <div class="takeaway-lbl">ГЛАВНЫЙ ВЫВОД ВЫПУСКА</div>
          <div class="takeaway-txt">{html.escape(top_takeaway)}</div>
        </div>
        """
        if top_takeaway
        else ""
    )

    extra_css = f"""
    .outro-main {{
      display: flex; flex-direction: column; align-items: center; text-align: center;
      gap: 28px; margin-top: auto; margin-bottom: auto;
    }}
    .outro-title {{
      font-size: 62px; font-weight: 900; line-height: 1.05;
      letter-spacing: -0.03em; text-transform: uppercase; color: #FFFFFF;
    }}
    .outro-title span {{ color: {LIME}; }}
    .takeaway-box {{
      width: 100%; text-align: left; padding: 22px 26px; border-radius: 22px;
      background: rgba(255, 255, 255, 0.045); border: 1.5px solid {border};
    }}
    .takeaway-lbl {{
      font-family: 'JetBrains Mono', monospace; font-size: 16px; font-weight: 700;
      letter-spacing: 0.08em; color: {accent}; margin-bottom: 8px;
    }}
    .takeaway-txt {{ font-size: 24px; font-weight: 600; line-height: 1.38; color: #EFF2F7; }}
    .grid-nums {{
      display: grid; grid-template-columns: repeat({cols}, 1fr);
      gap: 18px; width: 100%; max-width: 820px;
    }}
    .num-tile {{
      position: relative; height: 140px; border-radius: 24px;
      background: linear-gradient(180deg, #171A21 0%, #111318 100%);
      border: 1.5px solid rgba(255, 255, 255, 0.12);
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.42); overflow: hidden;
    }}
    .num-tile::before {{
      content: ""; position: absolute; top: 0; left: 0; right: 0; height: 4px;
      background: var(--tile-accent); opacity: 0.85;
    }}
    .tile-dot {{
      position: absolute; top: 16px; right: 18px; width: 9px; height: 9px;
      border-radius: 50%; background: var(--tile-accent); box-shadow: 0 0 12px var(--tile-accent);
    }}
    .tile-num {{
      font-family: 'JetBrains Mono', monospace; font-size: 56px; font-weight: 800;
      letter-spacing: -0.04em; color: #FFFFFF;
    }}
    .comment-bait {{ font-size: 30px; font-weight: 800; color: #E5E7EB; letter-spacing: -0.01em; }}
    .cta-box {{
      width: 100%; display: flex; flex-direction: column; align-items: center;
      gap: 14px; margin-bottom: 16px;
    }}
    .lime-cta-btn {{
      width: 100%; padding: 26px 34px; border-radius: 24px; background: {LIME};
      color: #0D0E10; font-size: 31px; font-weight: 900; letter-spacing: -0.02em;
      text-align: center; box-shadow: 0 16px 46px rgba(184, 255, 0, 0.30);
    }}
    .tg-link {{
      font-family: 'JetBrains Mono', monospace; font-size: 24px; font-weight: 700;
      color: rgba(255, 255, 255, 0.78); letter-spacing: 0.04em;
    }}
    """

    body = f"""
    <div class="canvas">
      <div class="glow-tr"></div>
      <div class="glow-bl"></div>

      {_header_html(total_slides, total_slides)}

      <main class="outro-main layer">
        <h1 class="outro-title">КАКАЯ ФИШКА<br /><span>УДИВИЛА БОЛЬШЕ?</span></h1>
        {takeaway_html}
        <div class="grid-nums">{tiles_html}</div>
        <div class="comment-bait">Пиши цифру в комментарии 👇</div>
      </main>

      <div class="layer">
        <div class="cta-box">
          <div class="lime-cta-btn">Все нейросети без границ → {html.escape(tag)}</div>
          <div class="tg-link">t.me/{html.escape(handle)}</div>
        </div>
        {_footer_html(tag, left_text=f"OBHOD AI // {tag.upper()}")}
      </div>
    </div>
    """
    return _wrap_document(f"Slide {total_slides:02d} - Outro", base + extra_css, body)


async def render_carousel_slides(
    payload: dict[str, Any],
    *,
    tg_tag: str = "@obhodpay",
    theme_mode: str = "auto",
    output_dir: Path | str | None = None,
) -> list[Path]:
    out_path = Path(output_dir) if output_dir else DEFAULT_OUT_DIR
    out_path.mkdir(parents=True, exist_ok=True)

    cover_accent = "orange" if theme_mode == "orange" else "green"
    cards = payload.get("items") or payload.get("cards") or []
    card_count = len(cards) or int(payload.get("card_count") or 6)
    total_slides = card_count + 2

    slide_docs: list[tuple[str, str]] = [
        ("slide_01.png", build_cover_html(payload, tg_tag=tg_tag, accent_theme=cover_accent, total_slides=total_slides)),
    ]
    for idx in range(card_count):
        card = cards[idx] if idx < len(cards) else {}
        slide_docs.append(
            (f"slide_{idx + 2:02d}.png", build_card_html(card, card_index=idx + 1, tg_tag=tg_tag, total_slides=total_slides))
        )
    slide_docs.append(
        (
            f"slide_{total_slides:02d}.png",
            build_outro_html(payload, tg_tag=tg_tag, accent_theme=cover_accent, card_count=card_count, total_slides=total_slides),
        )
    )

    rendered_paths: list[Path] = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            context = await browser.new_context(
                viewport={"width": SLIDE_WIDTH, "height": SLIDE_HEIGHT},
                device_scale_factor=1,
            )
            page = await context.new_page()
            for filename, doc_html in slide_docs:
                file_path = out_path / filename
                try:
                    await page.set_content(doc_html, wait_until="networkidle", timeout=12000)
                except Exception:
                    await page.set_content(doc_html, wait_until="load", timeout=12000)
                try:
                    await page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
                except Exception:
                    pass
                await page.screenshot(
                    path=str(file_path),
                    type="png",
                    clip={"x": 0, "y": 0, "width": SLIDE_WIDTH, "height": SLIDE_HEIGHT},
                )
                rendered_paths.append(file_path)
            await context.close()
        finally:
            await browser.close()

    return rendered_paths
