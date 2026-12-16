from __future__ import annotations

import json
from typing import Any, Dict

# Official SimpleIcons Shazam compound path (from assets/ios/icons/shazam.svg)
OFFICIAL_SHAZAM_DISC_PATH = (
    "M12 0C5.373 0-.001 5.371-.001 12c0 6.625 5.374 12 12.001 12s12-5.375 12-12"
    "c0-6.629-5.373-12-12-12M9.872 16.736c-1.287 0-2.573-.426-3.561-1.281"
    "-1.214-1.049-1.934-2.479-2.029-4.024-.09-1.499.42-2.944 1.436-4.067"
    "C6.86 6.101 8.907 4.139 8.993 4.055c.555-.532 1.435-.511 1.966.045"
    ".53.557.512 1.439-.044 1.971-.021.02-2.061 1.976-3.137 3.164"
    "-.508.564-.764 1.283-.719 2.027.049.789.428 1.529 1.07 2.086"
    ".844.73 2.51.891 3.553-.043.619-.559 1.372-1.377 1.38-1.386"
    ".52-.567 1.4-.603 1.965-.081.565.52.603 1.402.083 1.969"
    "-.035.035-.852.924-1.572 1.572-1.005.902-2.336 1.357-3.666 1.357"
    "m8.41-.099c-1.143 1.262-3.189 3.225-3.276 3.309-.27.256-.615.385-.96.385"
    "-.368 0-.732-.145-1.006-.43-.531-.559-.512-1.439.044-1.971"
    ".021-.02 2.063-1.977 3.137-3.166.508-.563.764-1.283.719-2.027"
    "-.048-.789-.428-1.529-1.07-2.084-.844-.73-2.51-.893-3.552.044"
    "-.621.556-1.373 1.376-1.38 1.384-.521.566-1.399.604-1.966.084"
    "-.564-.521-.604-1.404-.082-1.971.034-.037.85-.926 1.571-1.573"
    " 1.979-1.778 5.221-1.813 7.227-.077 1.214 1.051 1.935 2.48 2.028 4.025"
    ".092 1.497-.419 2.945-1.434 4.068"
)

OFFICIAL_SHAZAM_GLYPH_PATH = (
    "M9.872 16.736c-1.287 0-2.573-.426-3.561-1.281-1.214-1.049-1.934-2.479-2.029-4.024"
    "-.09-1.499.42-2.944 1.436-4.067C6.86 6.101 8.907 4.139 8.993 4.055"
    "c.555-.532 1.435-.511 1.966.045.53.557.512 1.439-.044 1.971"
    "-.021.02-2.061 1.976-3.137 3.164-.508.564-.764 1.283-.719 2.027"
    ".049.789.428 1.529 1.07 2.086.844.73 2.51.891 3.553-.043"
    ".619-.559 1.372-1.377 1.38-1.386.52-.567 1.4-.603 1.965-.081"
    ".565.52.603 1.402.083 1.969-.035.035-.852.924-1.572 1.572"
    "-1.005.902-2.336 1.357-3.666 1.357M18.282 16.637c-1.143 1.262-3.189 3.225-3.276 3.309"
    "-.27.256-.615.385-.96.385-.368 0-.732-.145-1.006-.43-.531-.559-.512-1.439.044-1.971"
    ".021-.02 2.063-1.977 3.137-3.166.508-.563.764-1.283.719-2.027"
    "-.048-.789-.428-1.529-1.07-2.084-.844-.73-2.51-.893-3.552.044"
    "-.621.556-1.373 1.376-1.38 1.384-.521.566-1.399.604-1.966.084"
    "-.564-.521-.604-1.404-.082-1.971.034-.037.85-.926 1.571-1.573"
    " 1.979-1.778 5.221-1.813 7.227-.077 1.214 1.051 1.935 2.48 2.028 4.025"
    ".092 1.497-.419 2.945-1.434 4.068"
)

SVG_SHAZAM_WHITE = (
    f'<svg width="72" height="72" viewBox="0 0 24 24" fill="none" style="display:block;flex-shrink:0;">'
    f'<path d="{OFFICIAL_SHAZAM_GLYPH_PATH}" fill="#FFFFFF"/></svg>'
)

SVG_SHAZAM_MINI = (
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="display:block;flex-shrink:0;">'
    '<defs><linearGradient id="shz-mb" x1="12" y1="0" x2="12" y2="24" gradientUnits="userSpaceOnUse">'
    '<stop offset="0%" stop-color="#12A8FF"/><stop offset="100%" stop-color="#0066FF"/></linearGradient></defs>'
    f'<circle cx="12" cy="12" r="11.6" fill="#FFFFFF"/><path d="{OFFICIAL_SHAZAM_DISC_PATH}" fill="url(#shz-mb)"/></svg>'
)

SVG_PREV = (
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<rect x="4" y="5" width="2.6" height="14" rx="1.2" fill="rgba(255,255,255,0.78)"/>'
    '<path d="M19 6.3V17.7C19 18.6 18 19.2 17.2 18.7L8.6 13.1C7.9 12.6 7.9 11.4 8.6 10.9L17.2 5.3C18 4.8 19 5.4 19 6.3Z" fill="rgba(255,255,255,0.78)"/></svg>'
)

SVG_NEXT = (
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<rect x="17.4" y="5" width="2.6" height="14" rx="1.2" fill="rgba(255,255,255,0.78)"/>'
    '<path d="M5 6.3V17.7C5 18.6 6 19.2 6.8 18.7L15.4 13.1C16.1 12.6 16.1 11.4 15.4 10.9L6.8 5.3C6 4.8 5 5.4 5 6.3Z" fill="rgba(255,255,255,0.78)"/></svg>'
)

SVG_PAUSE_DARK = (
    '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<rect x="6" y="4.8" width="4.4" height="14.4" rx="1.8" fill="#121214"/>'
    '<rect x="13.6" y="4.8" width="4.4" height="14.4" rx="1.8" fill="#121214"/></svg>'
)

SVG_MOON = (
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="display:block;flex-shrink:0;">'
    '<path d="M19.4 14.8A8 8 0 0 1 9.2 4.6a8.2 8.2 0 1 0 10.2 10.2Z" fill="#818CF8"/></svg>'
)

SVG_SUN_DARK = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<circle cx="12" cy="12" r="4.3" fill="#18181B"/>'
    '<g stroke="#18181B" stroke-width="1.9" stroke-linecap="round">'
    '<path d="M12 2.8V5.1M12 18.9V21.2M2.8 12H5.1M18.9 12H21.2M5.5 5.5L7.1 7.1M16.9 16.9L18.5 18.5M18.5 5.5L16.9 7.1M7.1 16.9L5.5 18.5"/></g></svg>'
)

SVG_SUN_WHITE = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<circle cx="12" cy="12" r="4.3" fill="#FFFFFF"/>'
    '<g stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round">'
    '<path d="M12 2.8V5.1M12 18.9V21.2M2.8 12H5.1M18.9 12H21.2M5.5 5.5L7.1 7.1M16.9 16.9L18.5 18.5M18.5 5.5L16.9 7.1M7.1 16.9L5.5 18.5"/></g></svg>'
)

SVG_SPK_MUTE = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill="#FFFFFF"/>'
    '<path d="M15.5 9.5L20 14M20 9.5L15.5 14" stroke="#FFFFFF" stroke-width="2.0" stroke-linecap="round"/></svg>'
)

SVG_SPK_LOW = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill="#18181B"/>'
    '<path d="M15.4 9.2C16.5 10.4 16.5 13.6 15.4 14.8" stroke="#18181B" stroke-width="1.9" stroke-linecap="round"/></svg>'
)

SVG_SPK_HIGH = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="display:block;">'
    '<path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill="#18181B"/>'
    '<path d="M15.4 9.2C16.5 10.4 16.5 13.6 15.4 14.8" stroke="#18181B" stroke-width="1.9" stroke-linecap="round"/>'
    '<path d="M18.1 6.8C20.3 9.2 20.3 14.8 18.1 17.2" stroke="#18181B" stroke-width="1.9" stroke-linecap="round" opacity="0.72"/></svg>'
)


def build_clean_scene_html(scene_data: Dict[str, Any], tg_data: Dict[str, Any], font_css: str) -> str:
    """
    Full-bleed 360x640 (rendered at 3x = 1080x1920) Apple-inspired scene HTML.
    - Respects `cardScale` (default 82% for Month=Track, 88% for Shazam/DND)
    - Smooth 0.75s Shazam reveal cross-dissolve + ease-out spring
    - Compact dark frosted-glass OBHOD PAY circular avatar notification pill
    """
    payload_json = json.dumps({"scene": scene_data, "tg": tg_data}, ensure_ascii=False)
    svgs_json = json.dumps(
        {
            "sunDark": SVG_SUN_DARK,
            "sunWhite": SVG_SUN_WHITE,
            "spkMute": SVG_SPK_MUTE,
            "spkLow": SVG_SPK_LOW,
            "spkHigh": SVG_SPK_HIGH,
        },
        ensure_ascii=False,
    )

    return f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<style>
{font_css}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: 360px; height: 640px; overflow: hidden; background: #050609;
  color: #FFFFFF; font-family: 'SF Pro Text', -apple-system, 'Inter', sans-serif;
  -webkit-font-smoothing: antialiased;
}}
#stage {{ position: relative; width: 360px; height: 640px; overflow: hidden; background: #050609; }}

/* Shared Ambient Backdrop */
.bg-wrap {{ position: absolute; inset: 0; z-index: 1; overflow: hidden; }}
.bg-img {{
  width: 100%; height: 100%; object-fit: cover;
  filter: blur(54px) saturate(145%) brightness(0.40);
  transform: scale(1.28);
}}
.bg-fallback {{
  width: 100%; height: 100%;
  background: radial-gradient(circle at 50% 35%, rgba(48, 32, 74, 0.55), #07080C 72%);
}}
.bg-vignette {{
  position: absolute; inset: 0;
  background: radial-gradient(ellipse at 50% 42%, rgba(0,0,0,0.08) 0%, rgba(5,6,10,0.72) 100%);
}}

/* Shared Apple Frosted Track Card */
.apple-card {{
  width: 100%; border-radius: 28px; padding: 20px 20px 22px;
  background: rgba(22, 22, 26, 0.72);
  backdrop-filter: blur(28px) saturate(180%);
  -webkit-backdrop-filter: blur(28px) saturate(180%);
  border: 1px solid rgba(255,255,255,0.14);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.16), 0 26px 56px rgba(0,0,0,0.52);
  display: flex; flex-direction: column; align-items: center;
}}
.art-box {{
  border-radius: 18px; overflow: hidden;
  background: linear-gradient(135deg, #272238 0%, #15141E 100%);
  border: 1px solid rgba(255,255,255,0.12);
  box-shadow: 0 20px 44px rgba(0,0,0,0.52);
  flex-shrink: 0;
}}
.art-box img {{ width: 100%; height: 100%; object-fit: cover; display: block; }}
.track-row {{
  width: 100%; margin-top: 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
}}
.track-meta {{ min-width: 0; flex: 1; }}
.track-title-row {{ display: flex; align-items: center; gap: 6px; }}
.track-title {{
  font-family: 'SF Pro Display', -apple-system, sans-serif;
  font-weight: 700; font-size: 19px; line-height: 1.2; letter-spacing: -0.02em;
  color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}}
.e-badge {{
  font-size: 9.5px; font-weight: 700; color: rgba(255,255,255,0.78);
  background: rgba(255,255,255,0.16); border-radius: 4px; padding: 1px 4px; line-height: 1.25; flex-shrink: 0;
}}
.track-artist {{
  margin-top: 3px; font-weight: 500; font-size: 14px; line-height: 1.25;
  color: rgba(255,255,255,0.68); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}}
.eq-bars {{ display: flex; align-items: flex-end; gap: 2.5px; height: 14px; flex-shrink: 0; }}
.eq-bars span {{ width: 2.5px; border-radius: 99px; background: rgba(255,255,255,0.88); display: block; }}

.prog-wrap {{ width: 100%; margin-top: 16px; }}
.prog-track {{ width: 100%; height: 4px; border-radius: 999px; background: rgba(255,255,255,0.18); overflow: hidden; }}
.prog-fill {{ height: 100%; border-radius: 999px; background: #FFFFFF; }}
.prog-times {{
  margin-top: 6px; display: flex; justify-content: space-between;
  font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; color: rgba(255,255,255,0.56);
}}
.controls-row {{ margin-top: 12px; display: flex; align-items: center; justify-content: center; gap: 32px; }}
.pause-btn {{
  width: 48px; height: 48px; border-radius: 50%; background: #FFFFFF;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 8px 20px rgba(0,0,0,0.34); flex-shrink: 0;
}}

/* Mode 1: Month = Track */
#month-intro {{
  position: absolute; inset: 0; z-index: 15;
  display: none; flex-direction: column; align-items: center; justify-content: center;
  padding: 0 28px; text-align: center;
}}
.intro-pill {{
  padding: 6px 14px; border-radius: 999px; background: rgba(255,255,255,0.1);
  border: 1px solid rgba(255,255,255,0.18); font-size: 11px; font-weight: 600;
  letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255,255,255,0.84); margin-bottom: 16px;
}}
.intro-title {{
  font-family: 'SF Pro Display', -apple-system, sans-serif;
  font-weight: 700; font-size: 27px; line-height: 1.2; letter-spacing: -0.025em;
  text-shadow: 0 8px 30px rgba(0,0,0,0.65);
}}
#month-stage {{
  position: absolute; inset: 0; z-index: 15;
  display: none; flex-direction: column; align-items: center; justify-content: center;
  padding: 28px 24px 36px; gap: 12px;
}}
.month-top-title {{
  text-align: center; font-family: 'SF Pro Display', -apple-system, sans-serif;
  font-weight: 700; font-size: 17px; line-height: 1.24; letter-spacing: -0.02em;
  text-shadow: 0 4px 18px rgba(0,0,0,0.55); padding: 0 10px;
}}
.month-pill {{
  padding: 6px 18px; border-radius: 999px; background: rgba(255,255,255,0.14);
  backdrop-filter: blur(20px); border: 1px solid rgba(255,255,255,0.24);
  font-family: 'SF Pro Display', -apple-system, sans-serif;
  font-weight: 700; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase;
}}

/* Mode 2: Shazam POV */
#shazam-listen {{
  position: absolute; inset: 0; z-index: 12; display: none;
  flex-direction: column; align-items: center; justify-content: center; padding: 0 28px;
  background: radial-gradient(circle at 50% 42%, rgba(0,122,255,0.22) 0%, #050910 56%, #030509 100%);
}}
.orb-box {{ position: relative; width: 240px; height: 240px; display: flex; align-items: center; justify-content: center; }}
.sonar-ring {{
  position: absolute; width: 196px; height: 196px; border-radius: 50%;
  border: 1.5px solid rgba(18,168,255,0.55); background: rgba(0,122,255,0.06);
}}
.shazam-orb {{
  width: 124px; height: 124px; border-radius: 50%;
  background: linear-gradient(180deg, #16A7FF 0%, #0066FF 100%);
  box-shadow: 0 0 0 1px rgba(255,255,255,0.22), 0 18px 46px rgba(0,102,255,0.52);
  display: flex; align-items: center; justify-content: center;
}}
.shz-listen-title {{
  font-family: 'SF Pro Display', -apple-system, sans-serif;
  font-weight: 700; font-size: 22px; letter-spacing: -0.02em; text-align: center;
}}
.shz-listen-sub {{
  margin-top: 8px; font-size: 13.5px; line-height: 1.35;
  color: rgba(255,255,255,0.58); text-align: center; max-width: 260px;
}}

#shazam-result-wrap {{
  position: absolute; inset: 0; z-index: 18; display: none;
  flex-direction: column; align-items: center; justify-content: center;
  padding: 28px 24px 36px;
}}
.shz-result-card {{
  width: 100%; border-radius: 28px; padding: 18px 20px 22px;
  background: linear-gradient(180deg, rgba(140,62,24,0.44) 0%, rgba(16,17,22,0.88) 62%, rgba(12,13,18,0.94) 100%);
  backdrop-filter: blur(28px) saturate(180%);
  border: 1px solid rgba(255,255,255,0.16);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.2), 0 28px 60px rgba(0,0,0,0.58);
  display: flex; flex-direction: column; align-items: center;
}}
.shz-hdr {{ width: 100%; display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }}
.shz-brand {{ display: flex; align-items: center; gap: 7px; font-size: 11.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(255,255,255,0.88); }}
.shz-live-pill {{
  display: flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  background: rgba(255,255,255,0.12); border: 0.5px solid rgba(255,255,255,0.16);
  font-size: 10.5px; font-weight: 600; color: rgba(255,255,255,0.9);
}}
.shz-meta-foot {{
  width: 100%; margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.1);
  display: flex; align-items: center; justify-content: space-between;
  font-size: 11.5px; color: rgba(255,255,255,0.62);
}}

/* Mode 3: Do Not Disturb */
#dnd-pill {{
  position: absolute; top: 30px; left: 50%; z-index: 28; display: none;
  padding: 8px 16px; border-radius: 999px;
  background: rgba(28, 28, 34, 0.82); backdrop-filter: blur(24px) saturate(180%);
  border: 1px solid rgba(255,255,255,0.16); box-shadow: 0 14px 32px rgba(0,0,0,0.45);
  align-items: center; gap: 8px; white-space: nowrap;
}}
#dnd-stage {{
  position: absolute; inset: 0; z-index: 14; display: none;
  align-items: center; justify-content: center; padding: 64px 24px 36px;
}}
#dnd-dim {{ position: absolute; inset: 0; background: #000000; opacity: 0; z-index: 20; pointer-events: none; }}
#dnd-sliders {{
  position: absolute; inset: 0; z-index: 30; display: none;
  align-items: center; justify-content: center; gap: 22px; pointer-events: none;
}}
.apple-slider {{
  position: relative; width: 72px; height: 208px; border-radius: 24px;
  background: rgba(34,34,40,0.72); border: 1px solid rgba(255,255,255,0.18);
  box-shadow: 0 24px 48px rgba(0,0,0,0.55); overflow: hidden;
}}
.apple-slider-fill {{ position: absolute; left: 0; right: 0; bottom: 0; background: rgba(255,255,255,0.94); }}
.apple-slider-ic {{ position: absolute; bottom: 18px; left: 0; right: 0; display: flex; justify-content: center; align-items: center; }}

/* Compact Frosted-Glass OBHOD PAY Notification Pill */
#tg-push {{
  position: absolute; top: 28px; left: 50%; z-index: 60;
  width: max-content; max-width: 90%;
  border-radius: 28px; padding: 9px 13px;
  background: rgba(38, 38, 42, 0.78); backdrop-filter: blur(26px) saturate(160%);
  border: 1px solid rgba(255,255,255,0.18);
  box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.22), 0 16px 36px rgba(0,0,0,0.48);
  display: flex; align-items: center; gap: 11px; opacity: 0; pointer-events: none;
}}
.tg-avatar {{
  width: 36px; height: 36px; border-radius: 50%; overflow: hidden;
  background: #09090B; border: 1px solid rgba(255,255,255,0.16);
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}}
.tg-avatar img {{ width: 100%; height: 100%; object-fit: cover; display: block; }}
.tg-body {{ flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1.5px; }}
.tg-sender {{ font-weight: 700; font-size: 13.5px; color: #FFFFFF; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
.tg-msg {{ font-size: 11.4px; line-height: 1.24; letter-spacing: -0.015em; color: rgba(255,255,255,0.88); white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }}
</style>
</head>
<body>
<div id="stage">
  <div class="bg-wrap" id="bg-wrap">
    <img id="bg-img" class="bg-img" style="display:none;" />
    <div id="bg-fallback" class="bg-fallback"></div>
    <div class="bg-vignette"></div>
  </div>

  <!-- MODE 1: MONTH -->
  <div id="month-intro">
    <div class="intro-pill" id="m-intro-pill">ARTIST · 12 МЕСЯЦЕВ</div>
    <div class="intro-title" id="m-intro-title"></div>
  </div>
  <div id="month-stage">
    <div class="month-top-title" id="m-top-title"></div>
    <div class="month-pill" id="m-pill">ЯНВАРЬ</div>
    <div id="m-card-wrap" style="width:100%;transform-origin:center center;">
      <div class="apple-card">
        <div class="art-box" style="width:232px;height:232px;"><img id="m-art" style="display:none;" /></div>
        <div class="track-row">
          <div class="track-meta">
            <div class="track-title-row"><span class="track-title" id="m-title"></span></div>
            <div class="track-artist" id="m-artist"></div>
          </div>
          <div class="eq-bars" id="m-eq"><span></span><span></span><span></span><span></span></div>
        </div>
        <div class="prog-wrap">
          <div class="prog-track"><div class="prog-fill" id="m-prog" style="width:20%;"></div></div>
          <div class="prog-times"><span id="m-t-cur">0:30</span><span id="m-t-rem">-2:26</span></div>
        </div>
        <div class="controls-row">
          {SVG_PREV}<div class="pause-btn">{SVG_PAUSE_DARK}</div>{SVG_NEXT}
        </div>
      </div>
    </div>
  </div>

  <!-- MODE 2: SHAZAM POV -->
  <div id="shazam-listen">
    <div class="orb-box">
      <div class="sonar-ring" id="sr0"></div>
      <div class="sonar-ring" id="sr1"></div>
      <div class="sonar-ring" id="sr2"></div>
      <div class="shazam-orb" id="shz-orb">{SVG_SHAZAM_WHITE}</div>
    </div>
    <div class="eq-bars" id="shz-listen-eq" style="margin-top:22px;margin-bottom:14px;height:16px;">
      <span></span><span></span><span></span><span></span>
    </div>
    <div class="shz-listen-title" id="shz-l-title">Слушаю музыку</div>
    <div class="shz-listen-sub" id="shz-l-sub">Убедитесь, что устройство слышит песню</div>
  </div>

  <div id="shazam-result-wrap">
    <div class="shz-result-card" id="shz-card">
      <div class="shz-hdr">
        <div class="shz-brand">{SVG_SHAZAM_MINI}<span>Shazam Match</span></div>
        <div class="shz-live-pill">
          <div class="eq-bars" id="shz-live-eq" style="height:10px;">
            <span style="background:#38BDF8;"></span><span style="background:#38BDF8;"></span><span style="background:#38BDF8;"></span><span style="background:#38BDF8;"></span>
          </div>
          <span>Играет</span>
        </div>
      </div>
      <div class="art-box" style="width:248px;height:248px;"><img id="shz-art" style="display:none;" /></div>
      <div class="track-row">
        <div class="track-meta">
          <div class="track-title-row">
            <span class="track-title" id="shz-title" style="font-size:21px;"></span>
            <span class="e-badge" id="shz-e" style="display:none;">E</span>
          </div>
          <div class="track-artist" id="shz-artist" style="font-size:14.5px;"></div>
        </div>
        <div class="pause-btn" style="width:46px;height:46px;">{SVG_PAUSE_DARK}</div>
      </div>
      <div class="prog-wrap">
        <div class="prog-track"><div class="prog-fill" id="shz-prog" style="width:22%;"></div></div>
        <div class="prog-times"><span id="shz-t-cur">0:25</span><span id="shz-t-rem">-2:33</span></div>
      </div>
      <div class="shz-meta-foot" id="shz-foot">
        <span id="shz-genre" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
        <span id="shz-cta" style="font-weight:600;color:rgba(255,255,255,0.82);flex-shrink:0;margin-left:8px;"></span>
      </div>
    </div>
  </div>

  <!-- MODE 3: DO NOT DISTURB -->
  <div id="dnd-pill">
    {SVG_MOON}
    <span id="dnd-pill-title" style="font-weight:600;font-size:13px;letter-spacing:-0.01em;color:#FFFFFF;">Не беспокоить</span>
    <span id="dnd-pill-sub" style="font-weight:500;font-size:12px;color:rgba(255,255,255,0.56);">· Вкл.</span>
  </div>
  <div id="dnd-stage">
    <div class="apple-card" id="dnd-card-wrap" style="transform-origin:center center;">
      <div class="art-box" style="width:248px;height:248px;"><img id="dnd-art" style="display:none;" /></div>
      <div class="track-row">
        <div class="track-meta">
          <div class="track-title-row">
            <span class="track-title" id="dnd-title"></span>
            <span class="e-badge" id="dnd-e" style="display:none;">E</span>
          </div>
          <div class="track-artist" id="dnd-artist"></div>
        </div>
        <div class="eq-bars" id="dnd-eq"><span></span><span></span><span></span><span></span></div>
      </div>
      <div class="prog-wrap">
        <div class="prog-track"><div class="prog-fill" id="dnd-prog" style="width:20%;"></div></div>
        <div class="prog-times"><span id="dnd-t-cur">0:20</span><span id="dnd-t-rem">-2:36</span></div>
      </div>
      <div class="controls-row">
        {SVG_PREV}<div class="pause-btn">{SVG_PAUSE_DARK}</div>{SVG_NEXT}
      </div>
    </div>
  </div>
  <div id="dnd-dim"></div>
  <div id="dnd-sliders">
    <div class="apple-slider">
      <div class="apple-slider-fill" id="dnd-br-fill" style="height:90%;"></div>
      <div class="apple-slider-ic" id="dnd-br-ic">{SVG_SUN_DARK}</div>
    </div>
    <div class="apple-slider">
      <div class="apple-slider-fill" id="dnd-vol-fill" style="height:20%;"></div>
      <div class="apple-slider-ic" id="dnd-vol-ic">{SVG_SPK_MUTE}</div>
    </div>
  </div>

  <!-- COMPACT OBHOD PAY NOTIFICATION PILL -->
  <div id="tg-push">
    <div class="tg-avatar" id="tg-av-box">
      <img id="tg-av-img" style="display:none;" />
    </div>
    <div class="tg-body">
      <div class="tg-sender" id="tg-sender"></div>
      <div class="tg-msg" id="tg-msg"></div>
    </div>
  </div>
</div>

<script>
const DATA = {payload_json};
const SVGS = {svgs_json};
const S = DATA.scene;
const TG = DATA.tg;

function clamp01(v) {{ return Math.max(0, Math.min(1, v)); }}
function easeAppleOut(t) {{ const x = clamp01(t); return 1 - Math.pow(1 - x, 3.2); }}
function easeAppleSheet(t) {{ const x = clamp01(t); return x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x+2, 3)/2; }}
function appleSpring(tSec, stiffness = 240, damping = 22) {{
  if (tSec <= 0) return 0;
  const w0 = Math.sqrt(stiffness), zeta = damping / (2 * w0);
  if (zeta >= 1) return clamp01(1 - Math.exp(-w0 * tSec) * (1 + w0 * tSec));
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * w0 * tSec) * (Math.cos(wd * tSec) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * tSec));
}}
function fmtMinSec(sec) {{
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}}
function updateEq(el, t, maxH) {{
  if (!el) return;
  const bars = el.children;
  for (let i = 0; i < bars.length; i++) {{
    const w = 0.28 + 0.72 * Math.abs(Math.sin(t * (5.2 + i * 1.1) + i * 1.45));
    bars[i].style.height = Math.max(3, Math.round(maxH * w)) + 'px';
  }}
}}
function setBgCover(uri) {{
  const img = document.getElementById('bg-img');
  const fb = document.getElementById('bg-fallback');
  if (uri) {{
    if (img.src !== uri) img.src = uri;
    img.style.display = 'block';
    fb.style.display = 'none';
  }} else {{
    img.style.display = 'none';
    fb.style.display = 'block';
  }}
}}

// Init compact OBHOD PAY notification
document.getElementById('tg-sender').innerHTML = TG.senderHtml || 'OBHOD PAY';
document.getElementById('tg-msg').innerHTML = TG.messageHtml || '';
if (TG.avatarUri) {{
  const av = document.getElementById('tg-av-img');
  av.src = TG.avatarUri;
  av.style.display = 'block';
}}

if (S.mode === 'month') {{
  document.getElementById('m-intro-pill').textContent = (S.artistName || 'ARTIST') + ' · 12 МЕСЯЦЕВ';
  document.getElementById('m-intro-title').innerHTML = S.topTitleHtml;
  document.getElementById('m-top-title').innerHTML = S.topTitleHtml;
}} else if (S.mode === 'shazam') {{
  setBgCover(S.coverUri);
  if (S.coverUri) {{
    const a = document.getElementById('shz-art');
    a.src = S.coverUri; a.style.display = 'block';
  }}
  document.getElementById('shz-title').innerHTML = S.titleHtml;
  document.getElementById('shz-artist').innerHTML = S.artistHtml;
  document.getElementById('shz-e').style.display = S.explicit ? 'inline-block' : 'none';
  document.getElementById('shz-genre').textContent = S.shazamGenreYear || '';
  document.getElementById('shz-cta').textContent = S.shazamCtaText || 'Shazam';
  if (!S.shazamGenreYear) document.getElementById('shz-foot').style.display = 'none';
}} else if (S.mode === 'dnd') {{
  setBgCover(S.coverUri);
  if (S.coverUri) {{
    const a = document.getElementById('dnd-art');
    a.src = S.coverUri; a.style.display = 'block';
  }}
  document.getElementById('dnd-title').innerHTML = S.titleHtml;
  document.getElementById('dnd-artist').innerHTML = S.artistHtml;
  document.getElementById('dnd-e').style.display = S.explicit ? 'inline-block' : 'none';
  document.getElementById('dnd-pill-title').innerHTML = S.dndTitleHtml || 'Не беспокоить';
  if (S.dndSubHtml) {{
    document.getElementById('dnd-pill-sub').innerHTML = '· ' + S.dndSubHtml;
  }} else {{
    document.getElementById('dnd-pill-sub').style.display = 'none';
  }}
}}

let lastMonthIdx = -1;

window.renderFrameAtTime = function(t) {{
  if (S.mode === 'month') {{
    const intro = Math.max(0, S.introDurationSec || 0);
    const clip = Math.max(1.2, S.clipDurationSec || 2.6);
    const inIntro = intro > 0 && t < intro;
    const introEl = document.getElementById('month-intro');
    const stageEl = document.getElementById('month-stage');
    const uScale = Math.max(0.65, Math.min(1.10, S.cardScale || 0.82));
    if (inIntro) {{
      const slot0 = (S.months && S.months[0]) || {{}};
      setBgCover(slot0.coverUri || '');
      introEl.style.display = 'flex';
      stageEl.style.display = 'none';
      const en = easeAppleOut(t / 0.55);
      const ex = intro > 0.5 ? clamp01((intro - t) / 0.38) : 1;
      introEl.style.opacity = (en * ex).toFixed(4);
      introEl.style.transform = `translate3d(0, ${{(1 - en) * 18}}px, 0) scale(${{(0.94 + 0.06 * en).toFixed(4)}})`;
    }} else {{
      introEl.style.display = 'none';
      stageEl.style.display = 'flex';
      const elapsed = Math.max(0, t - intro);
      const idx = Math.min((S.months.length || 1) - 1, Math.floor(elapsed / clip));
      const localT = elapsed - idx * clip;
      const slot = S.months[idx] || {{}};
      if (idx !== lastMonthIdx) {{
        lastMonthIdx = idx;
        setBgCover(slot.coverUri || '');
        const art = document.getElementById('m-art');
        if (slot.coverUri) {{ art.src = slot.coverUri; art.style.display = 'block'; }} else {{ art.style.display = 'none'; }}
        document.getElementById('m-pill').innerHTML = (slot.monthHtml || 'ЯНВАРЬ').toUpperCase();
        document.getElementById('m-title').innerHTML = slot.titleHtml || 'Track';
        document.getElementById('m-artist').innerHTML = slot.artistHtml || '';
      }}
      const sIn = easeAppleOut(localT / 0.42);
      const sOut = clamp01((clip - localT) / 0.32);
      const cw = document.getElementById('m-card-wrap');
      cw.style.opacity = Math.min(sIn, sOut).toFixed(4);
      cw.style.transform = `scale(${{((0.95 + 0.05 * sIn) * uScale).toFixed(4)}})`;
      const pSp = appleSpring(localT, 240, 22);
      const pill = document.getElementById('m-pill');
      pill.style.transform = `scale(${{(0.88 + 0.12 * pSp).toFixed(4)}})`;
      pill.style.opacity = clamp01(localT / 0.22).toFixed(4);
      const cur = (slot.startSec || 25) + localT;
      document.getElementById('m-prog').style.width = (clamp01(cur / 176) * 100).toFixed(2) + '%';
      document.getElementById('m-t-cur').textContent = fmtMinSec(cur);
      document.getElementById('m-t-rem').textContent = '-' + fmtMinSec(Math.max(0, 176 - cur));
      updateEq(document.getElementById('m-eq'), t, 14);
    }}
  }} else if (S.mode === 'shazam') {{
    const revealT = Math.max(1.8, S.revealTimeSec || 4.0);
    const searchT = Math.min(revealT - 0.5, Math.max(1.2, S.searchingStartSec || 3.0));
    const dissolveDur = 0.75;
    const afterReveal = t - revealT;
    const isSearching = t >= searchT && t < revealT;
    const uScale = Math.max(0.65, Math.min(1.10, S.cardScale || 0.88));

    const orbOutP = t < revealT ? 0 : easeAppleOut(afterReveal / 0.58);
    const listeningOpacity = t < revealT ? 1 : clamp01(1 - orbOutP);
    const listeningShrink = 1 - 0.12 * orbOutP;

    const cardInP = t < revealT ? 0 : easeAppleOut(afterReveal / dissolveDur);
    document.getElementById('bg-wrap').style.opacity = t < revealT ? '0' : clamp01(cardInP).toFixed(4);

    const listenEl = document.getElementById('shazam-listen');
    const resEl = document.getElementById('shazam-result-wrap');

    if (listeningOpacity > 0.01) {{
      listenEl.style.display = 'flex';
      listenEl.style.opacity = listeningOpacity.toFixed(4);
      listenEl.style.zIndex = t >= revealT ? '16' : '12';
      const tap = t < 0.35 ? 1 - 0.08 * Math.sin(clamp01(t / 0.35) * Math.PI) : 1;
      const orbS = tap * (1 + 0.045 * Math.sin(t * 4.4)) * listeningShrink;
      document.getElementById('shz-orb').style.transform = `scale(${{orbS.toFixed(4)}})`;
      for (let i = 0; i < 3; i++) {{
        const ph = (t * 0.52 + i / 3) % 1;
        const r = document.getElementById('sr' + i);
        r.style.transform = `scale(${{(0.56 + ph * 1.15).toFixed(4)}})`;
        r.style.opacity = ((1 - ph) * (isSearching ? 0.42 : 0.32)).toFixed(4);
      }}
      updateEq(document.getElementById('shz-listen-eq'), t, 16);
      document.getElementById('shz-l-title').innerHTML = isSearching ? S.searchingHtml : S.listeningHtml;
      const subEl = document.getElementById('shz-l-sub');
      if (S.showSubLabel) {{
        subEl.style.display = 'block';
        subEl.innerHTML = isSearching ? S.searchingSubHtml : S.subLabelHtml;
      }} else {{
        subEl.style.display = 'none';
      }}
    }} else {{
      listenEl.style.display = 'none';
    }}

    if (t >= revealT) {{
      resEl.style.display = 'flex';
      const cardScaleNorm = 0.93 + 0.07 * cardInP;
      const finalScale = cardScaleNorm * uScale;
      const ty = (1 - cardInP) * 26;
      resEl.style.opacity = clamp01(cardInP).toFixed(4);
      resEl.style.transform = `translate3d(0, ${{ty.toFixed(2)}}px, 0) scale(${{finalScale.toFixed(4)}})`;
      const cur = (S.audioStartSec || 25) + Math.max(0, afterReveal);
      document.getElementById('shz-prog').style.width = (clamp01(cur / 178) * 100).toFixed(2) + '%';
      document.getElementById('shz-t-cur').textContent = fmtMinSec(cur);
      document.getElementById('shz-t-rem').textContent = '-' + fmtMinSec(Math.max(0, 178 - cur));
      updateEq(document.getElementById('shz-live-eq'), t, 10);
    }} else {{
      resEl.style.display = 'none';
    }}
  }} else if (S.mode === 'dnd') {{
    document.getElementById('dnd-stage').style.display = 'flex';
    const uScale = Math.max(0.65, Math.min(1.10, S.cardScale || 0.88));
    document.getElementById('dnd-card-wrap').style.transform = `scale(${{uScale.toFixed(4)}})`;
    const cur = (S.audioStartSec || 20) + t;
    document.getElementById('dnd-prog').style.width = (clamp01(cur / 176) * 100).toFixed(2) + '%';
    document.getElementById('dnd-t-cur').textContent = fmtMinSec(cur);
    document.getElementById('dnd-t-rem').textContent = '-' + fmtMinSec(Math.max(0, 176 - cur));
    updateEq(document.getElementById('dnd-eq'), t, 14);

    const dndTrig = S.dndTriggerSec || 0.8;
    const pillEl = document.getElementById('dnd-pill');
    if (t >= dndTrig) {{
      pillEl.style.display = 'flex';
      const sp = appleSpring(t - dndTrig, 260, 22);
      pillEl.style.opacity = clamp01((t - dndTrig) / 0.2).toFixed(4);
      pillEl.style.transform = `translate3d(-50%, ${{((1 - sp) * -28).toFixed(2)}}px, 0) scale(${{(0.9 + 0.1 * sp).toFixed(4)}})`;
    }} else {{
      pillEl.style.display = 'none';
    }}

    const rs = S.rampStartSec || 1.8;
    const re = Math.max(rs + 0.3, S.rampEndSec || 5.2);
    const rp = t <= rs ? 0 : t >= re ? 1 : easeAppleSheet((t - rs) / (re - rs));
    const maxDim = Math.min(0.42, Math.max(0.1, (S.targetDimPct || 40) / 100));
    document.getElementById('dnd-dim').style.opacity = (maxDim * rp).toFixed(4);

    const brPct = 90 - 65 * rp;
    const v0 = Math.max(5, Math.min(90, S.startVolumePct || 20));
    const v1 = Math.max(v0 + 5, Math.min(100, S.targetVolumePct || 100));
    const volPct = v0 + (v1 - v0) * rp;

    const inAt = Math.max(0.2, rs - 0.35);
    const outAt = Math.max(re + 0.75, S.ccDismissSec || re + 0.8);
    const inP = t < inAt ? 0 : easeAppleOut((t - inAt) / 0.36);
    const outP = t <= outAt ? 0 : easeAppleOut((t - outAt) / 0.48);
    const slOp = clamp01(inP * (1 - outP));
    const slWrap = document.getElementById('dnd-sliders');
    if (slOp > 0.01) {{
      slWrap.style.display = 'flex';
      slWrap.style.opacity = slOp.toFixed(4);
      slWrap.style.background = `rgba(6,7,11,${{(0.34 * slOp).toFixed(3)}})`;
      slWrap.style.backdropFilter = `blur(${{(14 * slOp).toFixed(1)}}px)`;
      slWrap.style.transform = `scale(${{(0.92 + 0.08 * inP - 0.04 * outP).toFixed(4)}})`;
      document.getElementById('dnd-br-fill').style.height = brPct.toFixed(2) + '%';
      document.getElementById('dnd-br-ic').innerHTML = brPct > 22 ? SVGS.sunDark : SVGS.sunWhite;
      document.getElementById('dnd-vol-fill').style.height = volPct.toFixed(2) + '%';
      document.getElementById('dnd-vol-ic').innerHTML = volPct <= 22 ? SVGS.spkMute : (volPct >= 60 ? SVGS.spkHigh : SVGS.spkLow);
    }} else {{
      slWrap.style.display = 'none';
    }}
  }}

  // Compact Dark Frosted-Glass OBHOD PAY Notification Pill
  const tgEl = document.getElementById('tg-push');
  const tgScale = Math.max(0.75, Math.min(1.10, (TG.scalePct || 92) / 100));
  if (TG.enabled && t >= TG.triggerSec - 0.02 && t <= TG.triggerSec + TG.durationSec + 0.38) {{
    const endT = TG.triggerSec + TG.durationSec;
    if (t < TG.triggerSec + 0.48) {{
      const dt = Math.max(0, t - TG.triggerSec);
      const sp = appleSpring(dt, 260, 22);
      tgEl.style.opacity = clamp01(dt / 0.16).toFixed(4);
      tgEl.style.transform = `translate3d(-50%, ${{(-96 * (1 - sp)).toFixed(2)}}px, 0) scale(${{tgScale.toFixed(3)}})`;
    }} else if (t > endT) {{
      const p = easeAppleOut((t - endT) / 0.36);
      tgEl.style.opacity = clamp01(1 - p * 1.15).toFixed(4);
      tgEl.style.transform = `translate3d(-50%, ${{(-96 * p).toFixed(2)}}px, 0) scale(${{tgScale.toFixed(3)}})`;
    }} else {{
      tgEl.style.opacity = '1';
      tgEl.style.transform = `translate3d(-50%, 0px, 0) scale(${{tgScale.toFixed(3)}})`;
    }}
  }} else {{
    tgEl.style.opacity = '0';
  }}
}};

window.renderFrameAtTime(0);
</script>
</body>
</html>"""
