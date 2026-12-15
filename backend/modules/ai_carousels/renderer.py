from __future__ import annotations

import html
import logging
import re
from pathlib import Path
from typing import Any

from playwright.async_api import async_playwright

logger = logging.getLogger("obhod.renderer")

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR.parent.parent / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
DEFAULT_OUT_DIR = DATA_DIR / "out_slides"
DEFAULT_OUT_DIR.mkdir(parents=True, exist_ok=True)

SLIDE_WIDTH = 1080
SLIDE_HEIGHT = 1350

LIME = "#B8FF00"
ORANGE = "#FF5E1A"

GOOGLE_FONTS_LINK = (
    "https://fonts.googleapis.com/css2?"
    "family=Inter:wght@500;600;700;800;900&"
    "family=JetBrains+Mono:wght@400;500;600;700;800&display=swap"
)


def _normalize_tag(tg_tag: str) -> tuple[str, str]:
    tag = (tg_tag or "@obhodpay").strip()
    if not tag.startswith("@"):
        tag = f"@{tag.lstrip('@')}"
    handle = tag.lstrip("@") or "obhodpay"
    return tag, handle


def _accent_for_theme(theme: str) -> tuple[str, str, str]:
    """Return (hex_color, soft_glow_rgba, subtle_border_rgba)."""
    if theme == "orange":
        return ORANGE, "rgba(255, 94, 26, 0.24)", "rgba(255, 94, 26, 0.38)"
    return LIME, "rgba(184, 255, 0, 0.22)", "rgba(184, 255, 0, 0.36)"


def _base_css(accent: str, glow_rgba: str, border_rgba: str) -> str:
    return f"""
    * {{
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }}

    html, body {{
      width: {SLIDE_WIDTH}px;
      height: {SLIDE_HEIGHT}px;
      overflow: hidden;
      background-color: #0D0E10;
      color: #F4F5F7;
      font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: geometricPrecision;
    }}

    .canvas {{
      position: relative;
      width: {SLIDE_WIDTH}px;
      height: {SLIDE_HEIGHT}px;
      padding: 52px 60px 44px 60px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      background-color: #0D0E10;
      background-image:
        radial-gradient(rgba(255, 255, 255, 0.085) 1.5px, transparent 1.5px);
      background-size: 28px 28px;
    }}

    .glow-tr {{
      position: absolute;
      top: -190px;
      right: -170px;
      width: 680px;
      height: 680px;
      border-radius: 50%;
      background: radial-gradient(circle, {glow_rgba} 0%, rgba(13, 14, 16, 0) 68%);
      pointer-events: none;
      z-index: 0;
    }}

    .glow-bl {{
      position: absolute;
      bottom: -260px;
      left: -220px;
      width: 560px;
      height: 560px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(255, 255, 255, 0.045) 0%, rgba(13, 14, 16, 0) 70%);
      pointer-events: none;
      z-index: 0;
    }}

    .layer {{
      position: relative;
      z-index: 2;
    }}

    /* Header */
    .header {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
    }}

    .brand {{
      display: flex;
      align-items: center;
      gap: 16px;
    }}

    .brand-badge {{
      width: 52px;
      height: 52px;
      border-radius: 14px;
      background: {LIME};
      color: #0D0E10;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 900;
      font-size: 22px;
      letter-spacing: -0.04em;
      box-shadow: 0 0 28px rgba(184, 255, 0, 0.25);
    }}

    .brand-name {{
      font-weight: 900;
      font-size: 25px;
      letter-spacing: 0.06em;
      color: #FFFFFF;
    }}

    .counter {{
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 21px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #E2E5EC;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12);
      padding: 10px 20px;
      border-radius: 999px;
    }}

    /* Footer */
    .footer {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding-top: 18px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }}

    .footer-left {{
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 18px;
      font-weight: 500;
      color: rgba(255, 255, 255, 0.45);
      letter-spacing: 0.03em;
    }}

    .watermark {{
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 20px;
      font-weight: 700;
      color: rgba(255, 255, 255, 0.72);
      letter-spacing: 0.02em;
    }}

    /* Accent Helpers */
    .accent-text {{
      color: {accent};
    }}

    .accent-border {{
      border-color: {border_rgba};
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
  <style>
    {css}
  </style>
</head>
<body>
  {body}
</body>
</html>"""


def _header_html(slide_num: int) -> str:
    return f"""
    <header class="header layer">
      <div class="brand">
        <div class="brand-badge">OB</div>
        <div class="brand-name">ОБХОД AI</div>
      </div>
      <div class="counter">{slide_num:02d} / 08</div>
    </header>
    """


def _footer_html(tg_tag: str, left_text: str = "OBHOD AI // DAILY BRIEF") -> str:
    return f"""
    <footer class="footer layer">
      <div class="footer-left">{html.escape(left_text)}</div>
      <div class="watermark">♪ {html.escape(tg_tag)}</div>
    </footer>
    """


def _style_cover_headline(raw_title: str) -> str:
    """Safely render cover_title preserving <br> and <span>...</span> highlights."""
    text = (raw_title or "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>").strip()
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


def build_cover_html(payload: dict[str, Any], tg_tag: str, accent_theme: str = "lime") -> str:
    tag, _ = _normalize_tag(tg_tag)
    accent, glow, border = _accent_for_theme(accent_theme)
    base = _base_css(accent, glow, border)

    logs = payload.get("terminal_logs") or []
    logs_html = "\n".join(
        f'<div class="bg-log-line">{html.escape(str(line))}</div>' for line in logs[:4]
    )
    cover_title = str(payload.get("cover_title") or "ЧТО СЛУЧИЛОСЬ<br><span>В ИИ ЗА СУТКИ?</span>")
    cover_subtitle = str(payload.get("cover_subtitle") or "6 главных новостей от ОБХОД")

    plain_title_len = len(re.sub(r"<[^>]+>", "", cover_title))
    title_size = "82px" if plain_title_len <= 34 else ("72px" if plain_title_len <= 48 else "62px")

    extra_css = f"""
    .bg-news-word {{
      position: absolute;
      top: 130px;
      left: -26px;
      right: -26px;
      font-family: 'Inter', sans-serif;
      font-weight: 900;
      font-size: 318px;
      line-height: 0.88;
      letter-spacing: -0.04em;
      color: transparent;
      -webkit-text-stroke: 2.5px rgba(255, 255, 255, 0.08);
      user-select: none;
      pointer-events: none;
      z-index: 1;
      text-align: center;
    }}

    .bg-logs {{
      position: absolute;
      top: 165px;
      left: 60px;
      right: 60px;
      z-index: 1;
      display: flex;
      flex-direction: column;
      gap: 12px;
      pointer-events: none;
    }}

    .bg-log-line {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 19px;
      font-weight: 500;
      color: rgba(184, 255, 0, 0.24);
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}

    .cover-center {{
      display: flex;
      flex-direction: column;
      gap: 44px;
      margin-top: auto;
      margin-bottom: auto;
      padding-top: 120px;
    }}

    .icon-row {{
      display: flex;
      align-items: center;
      gap: 18px;
    }}

    .icon-tile {{
      width: 92px;
      height: 92px;
      border-radius: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'JetBrains Mono', monospace;
      font-weight: 800;
      font-size: 30px;
      background: rgba(22, 24, 29, 0.92);
      border: 1.5px solid rgba(255, 255, 255, 0.14);
      color: #FFFFFF;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    }}

    .icon-tile.tile-ai {{
      border-color: rgba(184, 255, 0, 0.48);
      color: {LIME};
    }}

    .icon-tile.tile-gpt {{
      color: #F4F5F7;
      font-size: 27px;
    }}

    .icon-tile.tile-star {{
      background: rgba(184, 255, 0, 0.12);
      border-color: rgba(184, 255, 0, 0.45);
      color: {LIME};
      font-size: 40px;
    }}

    .icon-tile.tile-alert {{
      background: {ORANGE};
      border-color: {ORANGE};
      color: #0D0E10;
      font-size: 46px;
      font-weight: 900;
      box-shadow: 0 12px 36px rgba(255, 94, 26, 0.42);
    }}

    .cover-title {{
      font-size: {title_size};
      font-weight: 900;
      line-height: 1.04;
      letter-spacing: -0.03em;
      color: #FFFFFF;
      text-transform: uppercase;
      word-break: break-word;
    }}

    .cover-accent {{
      color: {accent};
    }}

    .cover-cta-bar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 24px;
      padding: 24px 30px;
      border-radius: 24px;
      background: rgba(255, 255, 255, 0.045);
      border: 1px solid rgba(255, 255, 255, 0.12);
    }}

    .cover-sub {{
      font-size: 27px;
      font-weight: 700;
      color: #E5E7EB;
    }}

    .swipe-pill {{
      font-family: 'Inter', sans-serif;
      font-size: 26px;
      font-weight: 900;
      color: #0D0E10;
      background: {accent};
      padding: 14px 30px;
      border-radius: 999px;
      white-space: nowrap;
      box-shadow: 0 8px 28px {glow};
    }}
    """

    body = f"""
    <div class="canvas">
      <div class="glow-tr"></div>
      <div class="glow-bl"></div>
      <div class="bg-news-word">NEWS</div>
      <div class="bg-logs">{logs_html}</div>

      {_header_html(1)}

      <main class="cover-center layer">
        <div class="icon-row">
          <div class="icon-tile tile-ai">AI</div>
          <div class="icon-tile tile-gpt">GPT</div>
          <div class="icon-tile tile-star">✦</div>
          <div class="icon-tile tile-alert">!</div>
        </div>
        <h1 class="cover-title">{_style_cover_headline(cover_title)}</h1>
      </main>

      <div class="layer">
        <div class="cover-cta-bar">
          <div class="cover-sub">{html.escape(cover_subtitle)}</div>
          <div class="swipe-pill">Листай →</div>
        </div>
        {_footer_html(tag, left_text="SWIPE // AI DIGEST")}
      </div>
    </div>
    """
    return _wrap_document("Slide 01 - Cover", base + extra_css, body)


def build_card_html(card: dict[str, Any], card_index: int, tg_tag: str) -> str:
    """card_index: 1..6 (renders as Slide 02..07)."""
    tag, _ = _normalize_tag(tg_tag)
    slide_num = card_index + 1
    theme = str(card.get("theme") or "lime").lower()
    accent, glow, border = _accent_for_theme(theme)
    base = _base_css(accent, glow, border)

    category = html.escape(str(card.get("category") or "ИИ-РАДАР"))
    date_str = html.escape(str(card.get("date") or ""))
    # headline already sanitized to only allow <span>...</span>
    headline_html = str(card.get("headline") or "Новость в мире ИИ")
    plain_headline_len = len(re.sub(r"<[^>]+>", "", headline_html))
    headline_size = "56px" if plain_headline_len <= 48 else ("50px" if plain_headline_len <= 68 else "44px")

    summary = html.escape(str(card.get("summary") or ""))
    card_header = html.escape(str(card.get("card_header") or "TERMINAL // DETAILS"))
    lines = card.get("card_lines") or []
    lines_html = "\n".join(
        f"""
        <div class="term-line">
          <span class="term-prompt">&gt;</span>
          <span class="term-text">{html.escape(str(line))}</span>
        </div>
        """
        for line in lines[:3]
    )
    source = html.escape(str(card.get("source") or "AI News"))
    badge = html.escape(str(card.get("badge") or "ВАЖНО"))

    extra_css = f"""
    .card-body {{
      display: flex;
      flex-direction: column;
      gap: 28px;
      margin-top: 26px;
      margin-bottom: auto;
    }}

    .meta-row {{
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 24px;
    }}

    .big-num {{
      font-family: 'JetBrains Mono', monospace;
      font-weight: 800;
      font-size: 112px;
      line-height: 0.86;
      letter-spacing: -0.05em;
      color: {accent};
      text-shadow: 0 0 42px {glow};
    }}

    .meta-tags {{
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 10px;
      padding-bottom: 6px;
    }}

    .cat-pill {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: {accent};
      background: rgba(255, 255, 255, 0.045);
      border: 1px solid {border};
      padding: 8px 18px;
      border-radius: 12px;
      text-transform: uppercase;
    }}

    .date-label {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 19px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.55);
      letter-spacing: 0.06em;
    }}

    .headline {{
      font-size: {headline_size};
      font-weight: 900;
      line-height: 1.09;
      letter-spacing: -0.03em;
      color: #FFFFFF;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }}

    .headline span {{
      color: {accent};
    }}

    .summary {{
      font-size: 29px;
      font-weight: 500;
      line-height: 1.42;
      color: #CFD4DC;
      display: -webkit-box;
      -webkit-line-clamp: 4;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }}

    .terminal-card {{
      margin-top: 6px;
      background: linear-gradient(180deg, #15181E 0%, #111318 100%);
      border: 1.5px solid rgba(255, 255, 255, 0.11);
      border-top: 2px solid {border};
      border-radius: 26px;
      overflow: hidden;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }}

    .term-bar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 18px 26px;
      background: rgba(255, 255, 255, 0.035);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }}

    .term-dots {{
      display: flex;
      gap: 9px;
    }}

    .term-dot {{
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.22);
    }}

    .term-dot.active {{
      background: {accent};
    }}

    .term-title {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 19px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.68);
      letter-spacing: 0.02em;
    }}

    .term-body {{
      padding: 26px 28px 30px 28px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }}

    .term-line {{
      display: flex;
      align-items: flex-start;
      gap: 16px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 24px;
      font-weight: 500;
      line-height: 1.38;
      color: #EFF2F7;
    }}

    .term-prompt {{
      color: {accent};
      font-weight: 800;
      flex-shrink: 0;
    }}

    .term-text {{
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }}

    .pills-row {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 18px;
      margin-bottom: 22px;
    }}

    .source-pill {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 21px;
      font-weight: 600;
      color: #D5D9E2;
      background: rgba(255, 255, 255, 0.055);
      border: 1px solid rgba(255, 255, 255, 0.14);
      padding: 14px 24px;
      border-radius: 999px;
      max-width: 66%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}

    .source-pill b {{
      color: rgba(255, 255, 255, 0.45);
      font-weight: 500;
      margin-right: 8px;
    }}

    .status-pill {{
      font-family: 'Inter', sans-serif;
      font-size: 21px;
      font-weight: 900;
      letter-spacing: 0.01em;
      color: #0D0E10;
      background: {accent};
      padding: 14px 26px;
      border-radius: 999px;
      box-shadow: 0 8px 26px {glow};
      white-space: nowrap;
    }}
    """

    body = f"""
    <div class="canvas">
      <div class="glow-tr"></div>
      <div class="glow-bl"></div>

      {_header_html(slide_num)}

      <main class="card-body layer">
        <div class="meta-row">
          <div class="big-num">{card_index:02d}</div>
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
          <div class="term-body">
            {lines_html}
          </div>
        </section>
      </main>

      <div class="layer">
        <div class="pills-row">
          <div class="source-pill"><b>источник</b>{source}</div>
          <div class="status-pill">{badge}</div>
        </div>
        {_footer_html(tag, left_text=f"CARD {card_index:02d} // {category}")}
      </div>
    </div>
    """
    return _wrap_document(f"Slide {slide_num:02d} - Card {card_index:02d}", base + extra_css, body)


def build_outro_html(payload: dict[str, Any], tg_tag: str, accent_theme: str = "lime") -> str:
    tag, handle = _normalize_tag(tg_tag)
    accent, glow, border = _accent_for_theme(accent_theme)
    base = _base_css(accent, glow, border)

    cards = payload.get("items") or payload.get("cards") or []
    tile_items = []
    for idx in range(1, 7):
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

    extra_css = f"""
    .outro-main {{
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 38px;
      margin-top: auto;
      margin-bottom: auto;
    }}

    .outro-title {{
      font-size: 72px;
      font-weight: 900;
      line-height: 1.04;
      letter-spacing: -0.03em;
      text-transform: uppercase;
      color: #FFFFFF;
    }}

    .outro-title span {{
      color: {LIME};
    }}

    .grid-6 {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 22px;
      width: 100%;
      max-width: 780px;
      margin-top: 4px;
    }}

    .num-tile {{
      position: relative;
      height: 196px;
      border-radius: 28px;
      background: linear-gradient(180deg, #171A21 0%, #111318 100%);
      border: 1.5px solid rgba(255, 255, 255, 0.12);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.42);
      overflow: hidden;
    }}

    .num-tile::before {{
      content: "";
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 4px;
      background: var(--tile-accent);
      opacity: 0.85;
    }}

    .tile-dot {{
      position: absolute;
      top: 20px;
      right: 22px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--tile-accent);
      box-shadow: 0 0 12px var(--tile-accent);
    }}

    .tile-num {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 76px;
      font-weight: 800;
      letter-spacing: -0.04em;
      color: #FFFFFF;
    }}

    .comment-bait {{
      font-size: 36px;
      font-weight: 800;
      color: #E5E7EB;
      letter-spacing: -0.01em;
    }}

    .cta-box {{
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 18px;
      margin-bottom: 18px;
    }}

    .lime-cta-btn {{
      width: 100%;
      padding: 30px 36px;
      border-radius: 26px;
      background: {LIME};
      color: #0D0E10;
      font-size: 34px;
      font-weight: 900;
      letter-spacing: -0.02em;
      text-align: center;
      box-shadow: 0 16px 46px rgba(184, 255, 0, 0.30);
    }}

    .tg-link {{
      font-family: 'JetBrains Mono', monospace;
      font-size: 26px;
      font-weight: 700;
      color: rgba(255, 255, 255, 0.78);
      letter-spacing: 0.04em;
    }}
    """

    body = f"""
    <div class="canvas">
      <div class="glow-tr"></div>
      <div class="glow-bl"></div>

      {_header_html(8)}

      <main class="outro-main layer">
        <h1 class="outro-title">КАКАЯ НОВОСТЬ<br /><span>УДИВИЛА БОЛЬШЕ?</span></h1>

        <div class="grid-6">
          {tiles_html}
        </div>

        <div class="comment-bait">Пиши номер в комментариях 👇</div>
      </main>

      <div class="layer">
        <div class="cta-box">
          <div class="lime-cta-btn">Доступ к ИИ без границ → {html.escape(tag)}</div>
          <div class="tg-link">t.me/{html.escape(handle)}</div>
        </div>
        {_footer_html(tag, left_text="OBHOD AI // JOIN THE CHANNEL")}
      </div>
    </div>
    """
    return _wrap_document("Slide 08 - Outro", base + extra_css, body)


async def render_carousel_slides(
    payload: dict[str, Any],
    *,
    tg_tag: str = "@obhodpay",
    theme_mode: str = "auto",
    output_dir: Path | str | None = None,
) -> list[Path]:
    """
    Render all 8 slides (1080x1350 PNG) into `out_slides/slide_01.png` ... `slide_08.png`.
    Returns sorted list of 8 Path objects.
    """
    out_path = Path(output_dir) if output_dir else DEFAULT_OUT_DIR
    out_path.mkdir(parents=True, exist_ok=True)

    cover_accent = "orange" if theme_mode == "orange" else "green"
    cards = payload.get("items") or payload.get("cards") or []

    slide_docs: list[tuple[str, str]] = [
        ("slide_01.png", build_cover_html(payload, tg_tag=tg_tag, accent_theme=cover_accent)),
    ]
    for idx in range(6):
        card = cards[idx] if idx < len(cards) else {}
        slide_docs.append(
            (f"slide_{idx + 2:02d}.png", build_card_html(card, card_index=idx + 1, tg_tag=tg_tag))
        )
    slide_docs.append(
        ("slide_08.png", build_outro_html(payload, tg_tag=tg_tag, accent_theme=cover_accent))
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
                    await page.set_content(doc_html, wait_until="networkidle", timeout=15000)
                except Exception:
                    # Fallback if Google Fonts CDN is slow/offline
                    await page.set_content(doc_html, wait_until="load", timeout=15000)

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
                logger.info("Rendered %s (%dx%d)", file_path.name, SLIDE_WIDTH, SLIDE_HEIGHT)

            await context.close()
        finally:
            await browser.close()

    return rendered_paths
