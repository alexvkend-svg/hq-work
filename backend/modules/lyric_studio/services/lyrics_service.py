from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

import httpx
from bs4 import BeautifulSoup

from modules.lyric_studio.config import GENIUS_ACCESS_TOKEN
from modules.lyric_studio.services.audio_service import get_track_dir

LRC_LINE_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:[\.:](\d{1,3}))?\]\s*(.*)")

SECTION_TAG_RE = re.compile(
    r"^\[(?:куплет|припев|бридж|интро|аутро|преприпев|постприпев|интерлюдия|аут|verse|chorus|bridge|intro|outro|pre-chorus|post-chorus|hook|refrain|текст\s+песни)[^\]]*\]$",
    re.IGNORECASE,
)
GARBAGE_LINE_RE = re.compile(
    r"(?:contributors?|translations?|you might also like|see .* live|get tickets as low as|embed$|текст\s+песни\s*«?)",
    re.IGNORECASE,
)


def sanitize_lyrics(raw: str) -> str:
    """
    Stage 1 Lyrics Sanitizer:
    Removes Genius/web header junk (Contributors, Translations, Lyrics, [Текст песни...]),
    trailing Embed / You might also like noise, and [Куплет]/[Chorus] structural tags.
    """
    if not raw:
        return ""

    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    # Drop everything before "Lyrics[" or "Текст песни" header if present
    text = re.sub(r"^.*?Lyrics\s*(?:\[[^\]]*\])?", "", text, count=1, flags=re.IGNORECASE | re.DOTALL) if re.search(r"Contributors|Translations", text[:400], re.IGNORECASE) else text
    text = re.sub(r"\d*Embed\s*$", "", text, flags=re.IGNORECASE)

    cleaned: List[str] = []
    for line in text.splitlines():
        ln = line.strip()
        if not ln:
            continue
        # Remove inline [Куплет 1] / [Chorus] tags
        ln = re.sub(r"\[[^\]]{1,40}\]", "", ln).strip()
        if not ln:
            continue
        if SECTION_TAG_RE.match(ln) or GARBAGE_LINE_RE.search(ln):
            continue
        if ln.lower() in {"lyrics", "english", "русский"}:
            continue
        cleaned.append(ln)
    return "\n".join(cleaned)


def parse_lrc(synced_lyrics: str) -> List[Dict[str, Any]]:
    lines: List[Dict[str, Any]] = []
    for raw in (synced_lyrics or "").splitlines():
        m = LRC_LINE_RE.match(raw.strip())
        if not m:
            continue
        mins = int(m.group(1))
        secs = int(m.group(2))
        frac = m.group(3) or "0"
        ms_part = int(frac.ljust(3, "0")[:3])
        text = m.group(4).strip()
        if not text:
            continue
        start_ms = (mins * 60 + secs) * 1000 + ms_part
        lines.append({"startMs": start_ms, "text": text})

    lines.sort(key=lambda x: x["startMs"])
    for i, item in enumerate(lines):
        if i + 1 < len(lines):
            item["endMs"] = max(item["startMs"] + 600, lines[i + 1]["startMs"])
        else:
            item["endMs"] = item["startMs"] + 3500
    return lines


def _fetch_lrclib(artist: str, title: str) -> Optional[Dict[str, Any]]:
    headers = {"User-Agent": "iOSLyricStudio/1.0 (local-app)"}
    try:
        with httpx.Client(timeout=12.0, headers=headers) as client:
            # 1) Exact match
            r = client.get(
                "https://lrclib.net/api/get",
                params={"artist_name": artist, "track_name": title},
            )
            if r.status_code == 200:
                data = r.json()
                if data.get("syncedLyrics") or data.get("plainLyrics"):
                    return {
                        "source": "lrclib",
                        "syncedLines": parse_lrc(data.get("syncedLyrics") or ""),
                        "plainText": sanitize_lyrics(data.get("plainLyrics") or ""),
                    }

            # 2) Search fallback
            r = client.get(
                "https://lrclib.net/api/search",
                params={"q": f"{artist} {title}".strip()},
            )
            if r.status_code == 200:
                items = r.json() or []
                # Prefer items with syncedLyrics
                items.sort(key=lambda x: 0 if x.get("syncedLyrics") else 1)
                for item in items:
                    if item.get("syncedLyrics") or item.get("plainLyrics"):
                        return {
                            "source": "lrclib",
                            "syncedLines": parse_lrc(item.get("syncedLyrics") or ""),
                            "plainText": sanitize_lyrics(item.get("plainLyrics") or ""),
                        }
    except Exception:
        return None
    return None


def _fetch_genius(artist: str, title: str) -> Optional[Dict[str, Any]]:
    query = f"{artist} {title}".strip()
    if not query:
        return None

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
    }
    song_url = None
    try:
        with httpx.Client(timeout=12.0, headers=headers, follow_redirects=True) as client:
            if GENIUS_ACCESS_TOKEN:
                resp = client.get(
                    "https://api.genius.com/search",
                    params={"q": query},
                    headers={**headers, "Authorization": f"Bearer {GENIUS_ACCESS_TOKEN}"},
                )
                if resp.status_code == 200:
                    hits = resp.json().get("response", {}).get("hits", [])
                    if hits:
                        song_url = hits[0].get("result", {}).get("url")
            else:
                # Public Genius web search endpoint
                resp = client.get(
                    "https://genius.com/api/search/multi",
                    params={"q": query},
                )
                if resp.status_code == 200:
                    sections = resp.json().get("response", {}).get("sections", [])
                    for sec in sections:
                        if sec.get("type") in {"top_hit", "song"} and sec.get("hits"):
                            for h in sec["hits"]:
                                res = h.get("result", {})
                                if res.get("url") and "lyrics" in res.get("url", ""):
                                    song_url = res["url"]
                                    break
                        if song_url:
                            break

            if not song_url:
                return None

            page = client.get(song_url)
            if page.status_code != 200:
                return None

            soup = BeautifulSoup(page.text, "html.parser")
            containers = soup.select('[data-lyrics-container="true"]')
            if not containers:
                return None

            parts: List[str] = []
            for c in containers:
                for br in c.find_all("br"):
                    br.replace_with("\n")
                text = c.get_text(separator="")
                parts.append(text)
            plain = sanitize_lyrics("\n".join(parts).strip())
            if not plain:
                return None

            return {
                "source": "genius",
                "syncedLines": [],
                "plainText": plain,
            }
    except Exception:
        return None


def fetch_lyrics_cascade(track_id: str, artist: str, title: str) -> Dict[str, Any]:
    """
    Cascade: 1) LRCLIB API -> 2) Genius scraping -> 3) fallback marker for faster-whisper.
    Cached per trackId.
    """
    track_dir = get_track_dir(track_id)
    cache_path = track_dir / "lyrics.json"
    if cache_path.exists():
        cached_data = json.loads(cache_path.read_text(encoding="utf-8"))
        if cached_data.get("plainText"):
            cached_data["plainText"] = sanitize_lyrics(cached_data["plainText"])
        return cached_data

    res = _fetch_lrclib(artist, title)
    if not res:
        res = _fetch_genius(artist, title)
    if not res:
        res = {
            "source": "whisper_fallback",
            "syncedLines": [],
            "plainText": "",
        }

    cache_path.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    return res
