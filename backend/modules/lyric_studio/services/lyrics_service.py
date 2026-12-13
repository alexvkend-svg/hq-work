from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

import httpx
from bs4 import BeautifulSoup

from modules.lyric_studio.config import GENIUS_ACCESS_TOKEN
from modules.lyric_studio.services.audio_service import get_track_dir

LRC_LINE_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:[\.:](\d{1,3}))?\]\s*(.*)")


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
                        "plainText": data.get("plainLyrics") or "",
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
                            "plainText": item.get("plainLyrics") or "",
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
            plain = "\n".join(parts).strip()
            # Clean section headers like [Chorus], [Verse 1]
            cleaned_lines = [
                ln.strip()
                for ln in plain.splitlines()
                if ln.strip() and not re.match(r"^\[.*\]$", ln.strip())
            ]
            if not cleaned_lines:
                return None

            return {
                "source": "genius",
                "syncedLines": [],
                "plainText": "\n".join(cleaned_lines),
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
        return json.loads(cache_path.read_text(encoding="utf-8"))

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
