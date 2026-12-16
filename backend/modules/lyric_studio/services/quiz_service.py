from __future__ import annotations

import array
import difflib
import hashlib
import json
import math
import random
import re
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from modules.lyric_studio.config import BACKEND_DIR, FFMPEG_BIN, FFMPEG_DIR

QUIZ_CACHE_DIR = BACKEND_DIR / "generated_media" / "quiz_cache"
QUIZ_CACHE_DIR.mkdir(parents=True, exist_ok=True)

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/128.0.0.0 Safari/537.36"
)

ALLOWED_PROXY_SUFFIXES = (
    "mzstatic.com",
    "apple.com",
    "dzcdn.net",
    "deezer.com",
    "ytimg.com",
    "googleusercontent.com",
    "ggpht.com",
    "sndcdn.com",
    "soundcloud.com",
)

SNIPPET_WINDOW_SEC = 7.3
SNIPPET_SAFETY_MARGIN_SEC = 7.5
ITUNES_STOREFRONTS = ("RU", "KZ", "US")

DIFFICULTY_PROGRESSION = ["ЛЕГКО", "СРЕДНЕ", "СЛОЖНО", "СЛОЖНО", "ХАРД"]
SCENARIO_PROGRESSION = ["car", "metro", "wall", "phone", "mall"]
ACCENT_PALETTE = [
    "#EC4899",
    "#6366F1",
    "#14B8A6",
    "#3B82F6",
    "#8B5CF6",
    "#F43F5E",
    "#10B981",
    "#F59E0B",
    "#A855F7",
    "#F97316",
    "#06B6D4",
]

# Curated CIS / Russian <-> Latin artist aliases for non-literal spellings
ARTIST_ALIAS_GROUPS: List[Tuple[str, ...]] = [
    ("капсайз", "cupsize"),
    ("мадкид", "madk1d", "madkid"),
    ("жанулька", "zhanulka"),
    ("бейби мело", "бэйби мело", "baby melo"),
    ("макан", "macan"),
    ("моргенштерн", "morgenshtern", "morgenstern"),
    ("фараон", "pharaoh"),
    ("скриптонит", "skryptonite", "scriptonite"),
    ("инстасамка", "instasamka"),
    ("токсис", "toxis"),
    ("оджи буда", "ог буда", "og buda"),
    ("майот", "mayot"),
    ("сода лав", "soda luv"),
    ("платина", "platina"),
    ("кизару", "kizaru"),
    ("биг бейби тейп", "big baby tape"),
    ("френдли таг", "friendly thug 52 ngg"),
    ("алблак", "alblak 52"),
    ("айсгергерт", "icegergert"),
    ("кай ангел", "kai angel"),
    ("найнмайс", "9майс", "9mice"),
    ("пошлая молли", "poshlaya molly"),
    ("мейби бейби", "мэйби бэйби", "maybe baby"),
    ("дора", "dora"),
    ("кишлак", "kishlak"),
    ("мияги", "miyagi"),
    ("оксимирон", "oxxxymiron"),
    ("слава марлоу", "слава мерлоу", "slava marlow"),
    ("федук", "feduk"),
    ("яникс", "yanix"),
    ("херонвотер", "heronwater"),
    ("бушидо жо", "bushido zho"),
    ("аглистефан", "uglystephan"),
    ("скалли милано", "scally milano"),
    ("лав66", "lovv66"),
    ("рокет", "rocket"),
    ("трилл пилл", "thrill pill"),
    ("маркул", "markul"),
    ("обладает", "obladaet"),
    ("гон флад", "gone.fludd", "gone fludd"),
    ("три дня дождя", "tri dnya dozhdya"),
    ("сквор", "sqwore"),
    ("17 севентин", "17 seventeen"),
    ("лил кристал", "lil krystalll"),
    ("тёмный принц", "темный принц", "temnyy prints"),
]

_CYR_TO_LAT_MAP: Dict[str, str] = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}

_LAT_TO_CYR_MULTI: List[Tuple[str, str]] = [
    ("shch", "щ"),
    ("zh", "ж"),
    ("kh", "х"),
    ("ts", "ц"),
    ("ch", "ч"),
    ("sh", "ш"),
    ("yu", "ю"),
    ("ya", "я"),
    ("yo", "ё"),
    ("ye", "е"),
    ("ph", "ф"),
    ("ck", "к"),
    ("oo", "у"),
    ("ee", "и"),
    ("th", "т"),
]

_LAT_TO_CYR_SINGLE: Dict[str, str] = {
    "a": "а", "b": "б", "c": "к", "d": "д", "e": "е", "f": "ф", "g": "г",
    "h": "х", "i": "и", "j": "дж", "k": "к", "l": "л", "m": "м", "n": "н",
    "o": "о", "p": "п", "q": "к", "r": "р", "s": "с", "t": "т", "u": "у",
    "v": "в", "w": "в", "x": "кс", "y": "й", "z": "з",
}


def _normalize_text(text: str) -> str:
    s = (text or "").lower().strip().replace("ё", "е")
    # Strip parenthetical/bracketed suffixes like (feat. ...), [Official Video], etc.
    s = re.sub(r"\s*[\(\[].*?[\)\]]", "", s)
    s = re.sub(r"\b(feat\.?|ft\.?|prod\.?)\b.*$", "", s)
    s = re.sub(r"[^a-zа-я0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _cyrillic_to_latin(text: str) -> str:
    out: List[str] = []
    for ch in (text or "").lower():
        out.append(_CYR_TO_LAT_MAP.get(ch, ch))
    return re.sub(r"\s+", " ", "".join(out)).strip()


def _latin_to_cyrillic(text: str) -> str:
    s = (text or "").lower()
    out: List[str] = []
    i = 0
    n = len(s)
    while i < n:
        matched = False
        for token, cyr in _LAT_TO_CYR_MULTI:
            if s.startswith(token, i):
                out.append(cyr)
                i += len(token)
                matched = True
                break
        if matched:
            continue
        ch = s[i]
        out.append(_LAT_TO_CYR_SINGLE.get(ch, ch))
        i += 1
    return re.sub(r"\s+", " ", "".join(out)).strip()


def _unleet_latin(text: str) -> str:
    # Convert common leetspeak digits inside Latin words (e.g. madk1d -> madkid)
    s = (text or "").strip()
    if not re.search(r"[a-zA-Z]", s) or not re.search(r"[0134]", s):
        return ""
    table = str.maketrans({"1": "i", "0": "o", "3": "e", "4": "a"})
    converted = s.translate(table)
    return converted if converted.lower() != s.lower() else ""


def _has_cyrillic(text: str) -> bool:
    return bool(re.search(r"[а-яёА-ЯЁ]", text or ""))


def _has_latin(text: str) -> bool:
    return bool(re.search(r"[a-zA-Z]", text or ""))


def _generate_query_variants(query: str) -> Tuple[List[str], Set[str], str]:
    """
    Produces:
      - search_variants: prioritized list (up to 3) of distinct query strings for API searches
      - match_norms: full set of normalized spellings (original + aliases + transliterations)
      - preferred_ytdlp_term: best canonical spelling for YouTube/SoundCloud search
    """
    clean = (query or "").strip()
    norm_clean = _normalize_text(clean)
    search_variants: List[str] = []
    seen_lower: Set[str] = set()
    match_norms: Set[str] = set()

    def _add_match(val: str) -> None:
        nv = _normalize_text(val)
        if nv:
            match_norms.add(nv)
            compact = nv.replace(" ", "")
            if compact:
                match_norms.add(compact)

    def _add_variant(val: str) -> None:
        v = (val or "").strip()
        if not v:
            return
        _add_match(v)
        key = v.lower()
        if key not in seen_lower:
            seen_lower.add(key)
            search_variants.append(v)

    _add_variant(clean)

    # 1. Check curated CIS alias groups first
    alias_latin: Optional[str] = None
    matched_alias_group = False
    for group in ARTIST_ALIAS_GROUPS:
        group_norms = {_normalize_text(g) for g in group}
        group_compacts = {gn.replace(" ", "") for gn in group_norms}
        if norm_clean in group_norms or norm_clean.replace(" ", "") in group_compacts:
            matched_alias_group = True
            for alias in group:
                _add_variant(alias)
                if alias_latin is None and _has_latin(alias) and not _has_cyrillic(alias):
                    alias_latin = alias

    # 2. Automatic Cyrillic <-> Latin transliteration & leetspeak normalization
    if _has_cyrillic(clean):
        translit_lat = _cyrillic_to_latin(clean)
        _add_match(translit_lat)
        if not matched_alias_group and translit_lat and _normalize_text(translit_lat) != norm_clean:
            _add_variant(translit_lat)

    if _has_latin(clean):
        unleeted = _unleet_latin(clean)
        if unleeted:
            _add_variant(unleeted)
            _add_match(_latin_to_cyrillic(unleeted))
        translit_cyr = _latin_to_cyrillic(clean)
        _add_match(translit_cyr)
        if not matched_alias_group and translit_cyr and _normalize_text(translit_cyr) != norm_clean:
            _add_variant(translit_cyr)

    # Also add cross-transliterations of matched aliases into match_norms
    for v in list(search_variants):
        if _has_cyrillic(v):
            _add_match(_cyrillic_to_latin(v))
        if _has_latin(v):
            _add_match(_latin_to_cyrillic(v))
            ul = _unleet_latin(v)
            if ul:
                _add_match(ul)

    preferred_ytdlp = alias_latin if (_has_cyrillic(clean) and alias_latin) else clean
    return search_variants[:3], match_norms, preferred_ytdlp


def _clean_display_title(raw: str, artist: str = "") -> str:
    title = (raw or "").strip()
    if artist:
        for sep in (" - ", " — ", " – "):
            if sep in title:
                left, right = title.split(sep, 1)
                n_artist = _normalize_text(artist)
                n_left = _normalize_text(left)
                if n_artist and n_left and (n_artist in n_left or n_left in n_artist):
                    title = right.strip()
                    break
    title = re.sub(
        r"\s*[\(\[](official\s*(music\s*)?(video|audio|lyric\s*video)|music\s*video|lyric\s*video|official\s*audio|audio|visualizer|клип|премьера|сниппет|official)[\)\]]",
        "",
        title,
        flags=re.IGNORECASE,
    ).strip()
    return title or (raw or "Без названия").strip()


def _upgrade_itunes_artwork(url: str) -> str:
    if not url:
        return ""
    return re.sub(r"/\d+x\d+bb([^/]*)\.", r"/1000x1000bb\1.", url, flags=re.IGNORECASE)


def _http_get_json(url: str, timeout: float = 8.0) -> Optional[Dict[str, Any]]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)
    except Exception:
        return None


def _http_get_bytes(url: str, timeout: float = 12.0, max_bytes: int = 16 * 1024 * 1024) -> Tuple[bytes, str]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ctype = resp.headers.get("Content-Type", "application/octet-stream")
        chunks: List[bytes] = []
        total = 0
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError("Remote asset exceeds maximum allowed size")
            chunks.append(chunk)
        return b"".join(chunks), ctype


def is_allowed_proxy_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        host = (parsed.hostname or "").lower().strip(".")
        if not host:
            return False
        for suffix in ALLOWED_PROXY_SUFFIXES:
            if host == suffix or host.endswith(f".{suffix}"):
                return True
        return False
    except Exception:
        return False


def proxy_remote_asset(url: str) -> Tuple[bytes, str]:
    if not is_allowed_proxy_url(url):
        raise ValueError("URL host is not in allow-list")
    return _http_get_bytes(url, timeout=14.0)


def _make_proxy_url(remote_url: str) -> str:
    if not remote_url:
        return ""
    if is_allowed_proxy_url(remote_url):
        return f"/api/music-quiz/proxy?url={urllib.parse.quote(remote_url, safe='')}"
    return remote_url


def _search_itunes(query: str, country: str = "RU", limit: int = 40) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = (
        f"https://itunes.apple.com/search?term={encoded}"
        f"&entity=song&country={urllib.parse.quote(country)}&limit={limit}"
    )
    data = _http_get_json(url, timeout=6.5)
    if not data:
        return []
    out: List[Dict[str, Any]] = []
    for item in data.get("results", []):
        title = (item.get("trackName") or "").strip()
        artist = (item.get("artistName") or "").strip()
        preview = (item.get("previewUrl") or "").strip()
        cover = _upgrade_itunes_artwork(item.get("artworkUrl100") or item.get("artworkUrl60") or "")
        if not title:
            continue
        dur_ms = item.get("trackTimeMillis") or 30000
        out.append(
            {
                "id": f"itunes_{item.get('trackId') or hashlib.md5((artist + title).encode()).hexdigest()[:10]}",
                "title": title,
                "artist": artist or query,
                "genre": (item.get("primaryGenreName") or "").strip(),
                "coverUrl": cover,
                "previewUrl": preview,
                "webpageUrl": item.get("trackViewUrl") or "",
                "durationSec": round(max(10.0, float(dur_ms) / 1000.0), 1),
                "source": "itunes",
                "_storefront": country,
            }
        )
    return out


def _parse_deezer_track(
    item: Dict[str, Any],
    fallback_artist: str,
    from_artist_top: bool = False,
) -> Optional[Dict[str, Any]]:
    title = (item.get("title_short") or item.get("title") or "").strip()
    if not title:
        return None
    artist_obj = item.get("artist") or {}
    album_obj = item.get("album") or {}
    artist = (artist_obj.get("name") or "").strip()
    preview = (item.get("preview") or "").strip()
    cover = (
        album_obj.get("cover_xl")
        or album_obj.get("cover_big")
        or album_obj.get("cover_medium")
        or ""
    )
    return {
        "id": f"deezer_{item.get('id') or hashlib.md5((artist + title).encode()).hexdigest()[:10]}",
        "title": title,
        "artist": artist or fallback_artist,
        "genre": "",
        "coverUrl": cover,
        "previewUrl": preview,
        "webpageUrl": item.get("link") or "",
        "durationSec": float(item.get("duration") or 30),
        "source": "deezer",
        "_from_artist_top": from_artist_top,
    }


def _search_deezer(query: str, limit: int = 35) -> List[Dict[str, Any]]:
    encoded = urllib.parse.quote(query)
    url = f"https://api.deezer.com/search?q={encoded}&limit={limit}"
    data = _http_get_json(url, timeout=6.5)
    if not data:
        return []
    out: List[Dict[str, Any]] = []
    for item in data.get("data", []):
        parsed = _parse_deezer_track(item, fallback_artist=query, from_artist_top=False)
        if parsed:
            out.append(parsed)
    return out


def _artist_matches_norms(artist_name: str, match_norms: Set[str]) -> float:
    """Returns a match confidence score in [0.0, 1.0] for an artist name against match_norms."""
    norm_a = _normalize_text(artist_name)
    if not norm_a or not match_norms:
        return 0.0
    compact_a = norm_a.replace(" ", "")
    if norm_a in match_norms or compact_a in match_norms:
        return 1.0
    best = 0.0
    for m in match_norms:
        if len(m) < 2:
            continue
        if m == norm_a or m == compact_a:
            return 1.0
        if len(m) >= 3 and (m in norm_a or norm_a in m):
            best = max(best, 0.85)
        else:
            ratio = difflib.SequenceMatcher(None, norm_a, m).ratio()
            if ratio >= 0.78:
                best = max(best, ratio)
    return best


def _search_deezer_artist_top(query: str, match_norms: Set[str], limit: int = 25) -> List[Dict[str, Any]]:
    """
    Looks up artist ID via Deezer `/search/artist?q=...` and fetches `/artist/{id}/top?limit=25`
    for high-res `cover_xl` covers and clean 30s MP3 previews of the artist's verified top tracks.
    """
    encoded = urllib.parse.quote(query)
    artist_data = _http_get_json(f"https://api.deezer.com/search/artist?q={encoded}&limit=5", timeout=6.0)
    if not artist_data:
        return []

    candidates: List[Tuple[float, int, str]] = []
    for item in artist_data.get("data", []):
        aid = item.get("id")
        aname = (item.get("name") or "").strip()
        if not aid or not aname:
            continue
        conf = _artist_matches_norms(aname, match_norms)
        if conf >= 0.78:
            candidates.append((conf, int(aid), aname))

    if not candidates:
        return []

    candidates.sort(key=lambda x: x[0], reverse=True)
    selected = candidates[:2]
    out: List[Dict[str, Any]] = []

    def _fetch_top(aid: int, aname: str) -> List[Dict[str, Any]]:
        top_data = _http_get_json(f"https://api.deezer.com/artist/{aid}/top?limit={limit}", timeout=6.0)
        if not top_data:
            return []
        res: List[Dict[str, Any]] = []
        for t in top_data.get("data", []):
            parsed = _parse_deezer_track(t, fallback_artist=aname, from_artist_top=True)
            if parsed:
                res.append(parsed)
        return res

    if len(selected) == 1:
        return _fetch_top(selected[0][1], selected[0][2])

    with ThreadPoolExecutor(max_workers=2) as pool:
        futs = [pool.submit(_fetch_top, aid, aname) for _, aid, aname in selected]
        for fut in futs:
            try:
                out.extend(fut.result())
            except Exception:
                pass
    return out


def _is_junk_yt_title(raw_title: str) -> bool:
    low = (raw_title or "").lower()
    junk_markers = (
        "сборник",
        "плейлист",
        "топ 10",
        "топ-10",
        "топ 5",
        "лучшие песни",
        "все песни",
        "best songs",
        "full album",
        "весь альбом",
        "type beat",
        "тайп бит",
        "реакция",
        "reaction",
        "разбор",
        "интервью",
        "interview",
        "караоке",
        "karaoke",
        "1 hour",
        "1 час",
        "megamix",
        "мегамикс",
        "подкаст",
        "podcast",
    )
    return any(m in low for m in junk_markers)


def _pick_best_thumbnail(entry: Dict[str, Any], source: str, vid: str = "") -> str:
    thumbs = entry.get("thumbnails") or []
    best = ""
    if thumbs and isinstance(thumbs, list):
        if source == "soundcloud":
            for pref in ("original", "t500x500", "t300x300", "crop"):
                for th in thumbs:
                    u = (th.get("url") or "") if isinstance(th, dict) else ""
                    if u and pref in u:
                        best = u
                        break
                if best:
                    break
        if not best:
            for th in reversed(thumbs):
                if isinstance(th, dict) and th.get("url"):
                    best = str(th["url"]).strip()
                    break
    if not best:
        best = (entry.get("thumbnail") or "").strip()
    if source == "soundcloud" and best:
        best = re.sub(r"-(?:large|t200x200|t300x300)\.(jpg|jpeg|png|webp)", r"-t500x500.\1", best, flags=re.IGNORECASE)
    if source == "youtube" and not best and vid:
        best = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    return best


def _extract_ytdlp_artist_and_title(
    raw_title: str,
    uploader: str,
    fallback_query: str,
    match_norms: Set[str],
) -> Tuple[str, str]:
    clean_uploader = re.sub(r"\s*-\s*Topic$", "", (uploader or "").strip(), flags=re.IGNORECASE).strip()

    for sep in (" - ", " — ", " – "):
        if sep in raw_title:
            left, right = raw_title.split(sep, 1)
            if _artist_matches_norms(left, match_norms) >= 0.78:
                artist = left.strip()
                return artist, _clean_display_title(right.strip(), artist)

    if clean_uploader and _artist_matches_norms(clean_uploader, match_norms) >= 0.78:
        return clean_uploader, _clean_display_title(raw_title, clean_uploader)

    artist = clean_uploader or fallback_query
    return artist, _clean_display_title(raw_title, fallback_query)


def _search_ytdlp_platform(
    expr: str,
    source: str,
    query: str,
    match_norms: Set[str],
    timeout_sec: float = 8.0,
) -> List[Dict[str, Any]]:
    """
    Runs `yt-dlp --dump-json --flat-playlist` with a hard subprocess timeout so YouTube
    and SoundCloud deep catalog searches return reliably without hanging.
    Salvages partial stdout JSON lines if a timeout occurs mid-playlist.
    """
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--dump-json",
        "--flat-playlist",
        "--no-warnings",
        "--ignore-errors",
        expr,
    ]
    raw_stdout = ""
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            stdin=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout_sec,
        )
        raw_stdout = proc.stdout or ""
    except subprocess.TimeoutExpired as exc:
        if isinstance(exc.stdout, bytes):
            raw_stdout = exc.stdout.decode("utf-8", errors="replace")
        elif isinstance(exc.stdout, str):
            raw_stdout = exc.stdout
    except Exception:
        return []

    if not raw_stdout:
        return []

    out: List[Dict[str, Any]] = []
    for line in raw_stdout.splitlines():
        line = line.strip()
        if not line or not line.startswith("{"):
            continue
        try:
            entry = json.loads(line)
        except Exception:
            continue
        if not isinstance(entry, dict):
            continue

        vid = str(entry.get("id") or "").strip()
        raw_title = (entry.get("title") or "").strip()
        if not vid or not raw_title or _is_junk_yt_title(raw_title):
            continue

        duration = float(entry.get("duration") or 0)
        # Skip mixes / 1-hour compilations and tiny non-song clips
        if duration > 480 or (0 < duration < 25):
            continue

        uploader = (entry.get("channel") or entry.get("uploader") or "").strip()
        artist, clean_title = _extract_ytdlp_artist_and_title(raw_title, uploader, query, match_norms)
        thumb = _pick_best_thumbnail(entry, source, vid)

        if source == "soundcloud":
            webpage = (entry.get("webpage_url") or "").strip()
            if not webpage or "soundcloud.com" not in webpage.lower():
                raw_url = (entry.get("url") or "").strip()
                webpage = raw_url if raw_url.startswith("http") else ""
            if not webpage:
                continue
            track_id = f"sc_{vid}"
        else:
            webpage = (entry.get("webpage_url") or entry.get("url") or "").strip()
            if not webpage.startswith("http"):
                webpage = f"https://www.youtube.com/watch?v={vid}"
            track_id = f"yt_{vid}"

        out.append(
            {
                "id": track_id,
                "title": clean_title,
                "artist": artist,
                "genre": "",
                "coverUrl": thumb,
                "previewUrl": "",
                "webpageUrl": webpage,
                "durationSec": round(duration, 1) if duration > 0 else 150.0,
                "source": source,
            }
        )
    return out


def _is_high_res_cover(url: str) -> bool:
    low = (url or "").lower()
    return any(
        token in low
        for token in ("600x600", "1000x1000", "cover_xl", "cover_big", "t500x500", "original", "hq720", "maxres")
    )


def _score_track_relevance(track: Dict[str, Any], match_norms: Set[str]) -> float:
    score = 0.0
    raw_artist = track.get("artist") or ""
    raw_title = track.get("title") or ""
    norm_artist = _normalize_text(raw_artist)
    compact_artist = norm_artist.replace(" ", "")
    norm_title = _normalize_text(raw_title)

    artist_score = 0.0
    if match_norms and norm_artist:
        if norm_artist in match_norms or compact_artist in match_norms:
            artist_score = 110.0
        else:
            # Split collaboration strings like "madk1d & CUPSIZE", "greyrock, tewiq & madk1d"
            collab_parts = [
                _normalize_text(p)
                for p in re.split(r"[,&/×+]|(?:\bfeat\.?\b|\bft\.?\b|\bx\b)", raw_artist, flags=re.IGNORECASE)
                if p.strip()
            ]
            if any(p in match_norms or p.replace(" ", "") in match_norms for p in collab_parts):
                artist_score = 88.0
            else:
                for m in match_norms:
                    if len(m) < 2:
                        continue
                    if len(m) >= 3 and (m in norm_artist or norm_artist in m):
                        artist_score = max(artist_score, 68.0)
                    else:
                        ratio = difflib.SequenceMatcher(None, norm_artist, m).ratio()
                        if ratio >= 0.78:
                            artist_score = max(artist_score, 58.0)
                        else:
                            q_words = set(m.split())
                            a_words = set(norm_artist.split())
                            if q_words and q_words.intersection(a_words):
                                artist_score = max(artist_score, 38.0)
    score += artist_score

    if artist_score == 0.0 and any(len(m) >= 3 and m in norm_title for m in match_norms):
        score += 8.0

    # Playability & cover quality
    if track.get("previewUrl"):
        score += 36.0
    elif track.get("webpageUrl") and track.get("source") in ("soundcloud", "youtube"):
        score += 16.0

    cover_url = track.get("coverUrl") or ""
    if cover_url:
        score += 12.0
        if _is_high_res_cover(cover_url):
            score += 4.0

    # Platform quality & curated top-track signals
    src = track.get("source") or ""
    if track.get("_from_artist_top"):
        score += 12.0
    if src == "itunes":
        score += 7.0
        if track.get("_storefront") == "RU":
            score += 3.0
    elif src == "deezer":
        score += 6.0
    elif src == "soundcloud":
        score += 5.0
    elif src == "youtube":
        score += 3.0

    # Slight preference for original studio versions over slowed/sped-up/remix/live edits
    low_title = raw_title.lower()
    if any(
        tag in low_title
        for tag in ("slowed", "reverb", "sped up", "speed up", "nightcore", "remix", "instrumental", "минус", "acoustic", "live")
    ):
        score -= 12.0

    return score


def search_artist_tracks(query: str, limit: int = 15) -> Dict[str, Any]:
    clean_query = (query or "").strip()
    if not clean_query:
        return {"artist": "", "tracks": []}

    search_variants, match_norms, preferred_ytdlp = _generate_query_variants(clean_query)

    # Query ALL 3 platforms concurrently:
    #   1) iTunes multi-storefront (RU, KZ, US) across query + transliteration/alias variants
    #   2) Deezer artist top tracks (/search/artist -> /artist/{id}/top?limit=25) + /search?limit=35
    #   3) SoundCloud (scsearch10) + YouTube (ytsearch15) via yt-dlp with clean ~8s hard timeout
    tasks: List[Tuple[str, Any]] = []
    with ThreadPoolExecutor(max_workers=12) as pool:
        # Platform A: iTunes Multi-Storefront (RU, KZ, US)
        for v_idx, variant in enumerate(search_variants):
            storefronts = ITUNES_STOREFRONTS if v_idx < 2 else ("RU", "US")
            for country in storefronts:
                tasks.append(
                    (f"itunes:{country}:{variant}", pool.submit(_search_itunes, variant, country, 40))
                )

        # Platform B: Deezer Artist Top Tracks + Deezer Track Search
        for variant in search_variants[:2]:
            tasks.append(
                (f"deezer_top:{variant}", pool.submit(_search_deezer_artist_top, variant, match_norms, 25))
            )
            tasks.append(
                (f"deezer_search:{variant}", pool.submit(_search_deezer, variant, 35))
            )

        # Platform C: YouTube + SoundCloud deep catalog via yt-dlp (--dump-json --flat-playlist)
        tasks.append(
            (
                "youtube",
                pool.submit(
                    _search_ytdlp_platform,
                    f"ytsearch15:{preferred_ytdlp} audio",
                    "youtube",
                    preferred_ytdlp,
                    match_norms,
                    8.0,
                ),
            )
        )
        tasks.append(
            (
                "soundcloud",
                pool.submit(
                    _search_ytdlp_platform,
                    f"scsearch10:{preferred_ytdlp}",
                    "soundcloud",
                    preferred_ytdlp,
                    match_norms,
                    8.0,
                ),
            )
        )

        combined: List[Dict[str, Any]] = []
        for _, fut in tasks:
            try:
                res = fut.result()
                if res:
                    combined.extend(res)
            except Exception:
                pass

    # Deduplicate by normalized track title, keeping highest-scored candidate & merging missing assets
    dedup: Dict[str, Dict[str, Any]] = {}
    for item in combined:
        norm_title = _normalize_text(item.get("title") or "")
        if not norm_title:
            continue
        score = _score_track_relevance(item, match_norms)
        existing = dedup.get(norm_title)
        if existing is None or score > existing["_score"]:
            enriched = dict(item)
            enriched["_score"] = score
            if existing is not None:
                # Preserve useful fields from previous lower-scored duplicate
                if not enriched.get("previewUrl") and existing.get("previewUrl"):
                    enriched["previewUrl"] = existing["previewUrl"]
                if not enriched.get("coverUrl") and existing.get("coverUrl"):
                    enriched["coverUrl"] = existing["coverUrl"]
                elif (
                    existing.get("coverUrl")
                    and not _is_high_res_cover(enriched.get("coverUrl") or "")
                    and _is_high_res_cover(existing.get("coverUrl") or "")
                ):
                    enriched["coverUrl"] = existing["coverUrl"]
                if not enriched.get("genre") and existing.get("genre"):
                    enriched["genre"] = existing["genre"]
                if not enriched.get("webpageUrl") and existing.get("webpageUrl"):
                    enriched["webpageUrl"] = existing["webpageUrl"]
            dedup[norm_title] = enriched
        else:
            if not existing.get("previewUrl") and item.get("previewUrl"):
                existing["previewUrl"] = item["previewUrl"]
                existing["_score"] += 25.0
            if not existing.get("coverUrl") and item.get("coverUrl"):
                existing["coverUrl"] = item["coverUrl"]
            elif (
                item.get("coverUrl")
                and not _is_high_res_cover(existing.get("coverUrl") or "")
                and _is_high_res_cover(item.get("coverUrl") or "")
            ):
                existing["coverUrl"] = item["coverUrl"]
            if not existing.get("genre") and item.get("genre"):
                existing["genre"] = item["genre"]

    ranked = sorted(dedup.values(), key=lambda x: x["_score"], reverse=True)

    # Pick canonical display artist name from top exact-matching hit if available
    canonical_artist = clean_query
    for cand in ranked[:10]:
        cand_artist = (cand.get("artist") or "").strip()
        if not cand_artist:
            continue
        norm_ca = _normalize_text(cand_artist)
        if norm_ca in match_norms or norm_ca.replace(" ", "") in match_norms:
            canonical_artist = cand_artist
            break
    else:
        if ranked:
            top_artist = (ranked[0].get("artist") or "").strip()
            if top_artist and _artist_matches_norms(top_artist, match_norms) >= 0.78:
                canonical_artist = top_artist

    final_tracks: List[Dict[str, Any]] = []
    for item in ranked[: max(5, min(limit, 50))]:
        t = {k: v for k, v in item.items() if not k.startswith("_")}
        t["proxyCoverUrl"] = _make_proxy_url(t.get("coverUrl") or "")
        t["proxyPreviewUrl"] = _make_proxy_url(t.get("previewUrl") or "")
        final_tracks.append(t)

    return {
        "artist": canonical_artist,
        "tracks": final_tracks,
    }


def compute_loudest_hook_start_sec(
    audio_path: Path,
    window_sec: float = SNIPPET_WINDOW_SEC,
) -> Tuple[float, float]:
    """
    Decodes audio_path to 16kHz mono s16le PCM via ffmpeg and scans sliding RMS energy windows
    to locate the loudest 7.3s chorus/hook start timestamp (4.5s muffled guess + 2.8s clean reveal).
    Clamps best_start_sec strictly to [0, max(0, total_duration - 7.5)].
    Returns (best_start_sec, total_duration_sec).
    """
    sample_rate = 16000
    cmd = [
        FFMPEG_BIN,
        "-nostdin",
        "-v",
        "error",
        "-i",
        str(audio_path),
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "s16le",
        "pipe:1",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, stdin=subprocess.DEVNULL, timeout=20)
        if proc.returncode != 0 or not proc.stdout:
            return 5.0, 30.0

        pcm = array.array("h")
        pcm.frombytes(proc.stdout[: len(proc.stdout) - (len(proc.stdout) % 2)])
        total_samples = len(pcm)
        if total_samples < sample_rate:
            return 0.0, max(1.0, total_samples / sample_rate)

        total_dur = total_samples / float(sample_rate)
        # Keep room for the full 7.3s quiz round (4.5s guess + 2.8s reveal) with 7.5s safety clamp
        min_tail = max(window_sec + 0.2, SNIPPET_SAFETY_MARGIN_SEC)
        max_start = max(0.0, total_dur - min_tail)
        if max_start <= 0.5:
            return 0.0, round(total_dur, 2)

        frame_sec = 0.25
        frame_samples = int(sample_rate * frame_sec)
        n_frames = total_samples // frame_samples
        if n_frames < 6:
            return 0.0, round(total_dur, 2)

        # Compute RMS energy per 0.25s frame
        frame_rms: List[float] = []
        for idx in range(n_frames):
            start_i = idx * frame_samples
            end_i = start_i + frame_samples
            chunk = pcm[start_i:end_i]
            sq_sum = 0.0
            for s in chunk:
                sq_sum += float(s) * float(s)
            frame_rms.append(math.sqrt(sq_sum / max(1, len(chunk))) / 32768.0)

        win_frames = max(1, int(round(window_sec / frame_sec)))
        max_frame_start = min(n_frames - win_frames, int(math.floor(max_start / frame_sec)))
        min_frame_start = 4 if total_dur > 16.0 and max_frame_start > 6 else 0

        if max_frame_start <= min_frame_start:
            clamped = min(max(0.0, round(min_frame_start * frame_sec, 2)), round(max_start, 2))
            return clamped, round(total_dur, 2)

        # Prefix sum for O(N) sliding window
        prefix = [0.0] * (n_frames + 1)
        for i, val in enumerate(frame_rms):
            prefix[i + 1] = prefix[i] + val

        best_idx = min_frame_start
        best_score = -1.0
        for i in range(min_frame_start, max_frame_start + 1):
            mean_rms = (prefix[i + win_frames] - prefix[i]) / float(win_frames)
            pos_ratio = (i * frame_sec) / max(1.0, total_dur)
            # Subtle chorus preference in the middle 20%..72% of the track
            chorus_weight = 1.08 if 0.20 <= pos_ratio <= 0.72 else 1.0
            score = mean_rms * chorus_weight
            if score > best_score:
                best_score = score
                best_idx = i

        best_start = min(max(0.0, round(best_idx * frame_sec, 2)), round(max_start, 2))
        return best_start, round(total_dur, 2)
    except Exception:
        return 5.0, 30.0


def _cache_cover_image(cover_url: str) -> Optional[str]:
    if not cover_url:
        return None
    digest = hashlib.sha1(cover_url.encode("utf-8")).hexdigest()[:16]
    # Check existing cached cover
    for ext in ("jpg", "png", "webp"):
        existing = QUIZ_CACHE_DIR / f"cover_{digest}.{ext}"
        if existing.exists() and existing.stat().st_size > 256:
            return f"/api/music-quiz/cache/{existing.name}"

    try:
        data, ctype = _http_get_bytes(cover_url, timeout=10.0, max_bytes=8 * 1024 * 1024)
        if len(data) < 256:
            return None
        ext = "jpg"
        if "png" in ctype.lower():
            ext = "png"
        elif "webp" in ctype.lower():
            ext = "webp"
        out_path = QUIZ_CACHE_DIR / f"cover_{digest}.{ext}"
        out_path.write_bytes(data)
        return f"/api/music-quiz/cache/{out_path.name}"
    except Exception:
        return None


def _cache_track_audio(track: Dict[str, Any]) -> Tuple[Optional[Path], Optional[str]]:
    preview_url = (track.get("previewUrl") or "").strip()
    webpage_url = (track.get("webpageUrl") or "").strip()
    key_src = preview_url or webpage_url or str(track.get("id") or "")
    if not key_src:
        return None, None

    digest = hashlib.sha1(key_src.encode("utf-8")).hexdigest()[:16]
    for ext in ("m4a", "mp3", "ogg"):
        existing = QUIZ_CACHE_DIR / f"audio_{digest}.{ext}"
        if existing.exists() and existing.stat().st_size > 2048:
            return existing, f"/api/music-quiz/cache/{existing.name}"

    # Path 1: Direct fast preview download (iTunes m4a / Deezer mp3)
    if preview_url:
        try:
            data, ctype = _http_get_bytes(preview_url, timeout=14.0, max_bytes=12 * 1024 * 1024)
            if len(data) > 2048:
                ext = "mp3"
                if "mp4" in ctype.lower() or "m4a" in preview_url.lower() or "aac" in ctype.lower():
                    ext = "m4a"
                elif "ogg" in ctype.lower():
                    ext = "ogg"
                out_path = QUIZ_CACHE_DIR / f"audio_{digest}.{ext}"
                out_path.write_bytes(data)
                return out_path, f"/api/music-quiz/cache/{out_path.name}"
        except Exception:
            pass

    # Path 2: yt-dlp audio snippet download for YouTube / SoundCloud / underground tracks
    if webpage_url and any(
        host in webpage_url.lower()
        for host in ("youtube.com", "youtu.be", "soundcloud.com")
    ):
        try:
            import yt_dlp

            raw_template = str(QUIZ_CACHE_DIR / f"yt_raw_{digest}.%(ext)s")
            final_mp3 = QUIZ_CACHE_DIR / f"audio_{digest}.mp3"

            opts: Dict[str, Any] = {
                "quiet": True,
                "no_warnings": True,
                "format": "bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best",
                "outtmpl": raw_template,
                "noplaylist": True,
                "max_filesize": 20 * 1024 * 1024,
            }
            if FFMPEG_DIR:
                opts["ffmpeg_location"] = FFMPEG_DIR

            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(webpage_url, download=True)
                downloaded = Path(ydl.prepare_filename(info))

            if not downloaded.exists():
                matches = list(QUIZ_CACHE_DIR.glob(f"yt_raw_{digest}.*"))
                if matches:
                    downloaded = matches[0]

            if downloaded.exists() and downloaded.stat().st_size > 2048:
                # Trim/transcode a clean 45s snippet (starting at 20s if long) into compact mp3
                dur = float((info or {}).get("duration") or 0)
                seek_sec = 20 if dur > 75 else 0
                cmd = [
                    FFMPEG_BIN,
                    "-y",
                    "-nostdin",
                    "-v",
                    "error",
                    "-ss",
                    str(seek_sec),
                    "-i",
                    str(downloaded),
                    "-t",
                    "45",
                    "-vn",
                    "-acodec",
                    "libmp3lame",
                    "-b:a",
                    "160k",
                    str(final_mp3),
                ]
                proc = subprocess.run(cmd, capture_output=True, stdin=subprocess.DEVNULL, timeout=30)
                try:
                    downloaded.unlink(missing_ok=True)
                except Exception:
                    pass
                if proc.returncode == 0 and final_mp3.exists() and final_mp3.stat().st_size > 2048:
                    return final_mp3, f"/api/music-quiz/cache/{final_mp3.name}"
        except Exception:
            pass

    return None, None


def _fetch_related_genre_tracks(genre: str, exclude_titles: set[str], needed: int) -> List[Dict[str, Any]]:
    """
    Fetches additional unique distractors from a similar genre when an artist's own discography
    has fewer than roundCount * 3 distinct tracks.
    """
    queries: List[str] = []
    clean_genre = (genre or "").strip()
    if clean_genre:
        queries.append(clean_genre)
    queries.extend(["russian pop", "russian rap", "indie rock", "hip-hop"])

    extras: List[Dict[str, Any]] = []
    seen = set(exclude_titles)
    for q in queries:
        if len(extras) >= needed:
            break
        hits = _search_itunes(q, country="RU", limit=40)
        if not hits:
            hits = _search_itunes(q, country="US", limit=40)
        if not hits:
            hits = _search_deezer(q, limit=35)
        for t in hits:
            nt = _normalize_text(t.get("title") or "")
            if not nt or nt in seen:
                continue
            seen.add(nt)
            extras.append(t)
            if len(extras) >= needed:
                break
    return extras


def prepare_quiz_rounds(
    artist: str,
    round_count: int = 3,
    selected_tracks: Optional[List[Dict[str, Any]]] = None,
    tracks: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    count = max(3, min(5, int(round_count or 3)))
    required_total = count * 3
    clean_artist = (artist or "").strip()

    pool_tracks: List[Dict[str, Any]] = []
    seen_pool_norms: set[str] = set()
    for t in list(tracks or []):
        nt = _normalize_text(t.get("title") or "")
        if nt and nt not in seen_pool_norms:
            seen_pool_norms.add(nt)
            pool_tracks.append(t)

    canonical_artist = clean_artist
    # Always ensure we have at least roundCount * 3 unique tracks in the pool
    if len(pool_tracks) < required_total:
        search_res = search_artist_tracks(clean_artist, limit=50)
        canonical_artist = search_res.get("artist") or clean_artist
        for t in search_res.get("tracks", []):
            nt = _normalize_text(t.get("title") or "")
            if nt and nt not in seen_pool_norms:
                seen_pool_norms.add(nt)
                pool_tracks.append(t)

    if not pool_tracks:
        raise ValueError(f"Не удалось найти треки для артиста «{clean_artist}»")

    # Strict cross-round uniqueness registry (normalized titles AND track IDs)
    used_track_keys: set[str] = set()
    used_track_ids: set[str] = set()

    def _is_used(t: Dict[str, Any]) -> bool:
        nt = _normalize_text(t.get("title") or "")
        tid = str(t.get("id") or "").strip()
        if not nt or nt in used_track_keys:
            return True
        if tid and tid in used_track_ids:
            return True
        return False

    def _mark_used(t: Dict[str, Any]) -> None:
        nt = _normalize_text(t.get("title") or "")
        tid = str(t.get("id") or "").strip()
        if nt:
            used_track_keys.add(nt)
        if tid:
            used_track_ids.add(tid)

    # 1. Reserve `count` unique winning tracks first so NO winner can appear as a distractor
    winners: List[Dict[str, Any]] = []

    for t in list(selected_tracks or []):
        if not _is_used(t):
            _mark_used(t)
            winners.append(t)
        if len(winners) >= count:
            break

    if len(winners) < count:
        for t in pool_tracks:
            if not t.get("previewUrl") and t.get("source") not in ("youtube", "soundcloud"):
                continue
            if not _is_used(t):
                _mark_used(t)
                winners.append(t)
            if len(winners) >= count:
                break

    if len(winners) < count:
        for t in pool_tracks:
            if not _is_used(t):
                _mark_used(t)
                winners.append(t)
            if len(winners) >= count:
                break

    if len(winners) < count:
        detected_genre = next((t.get("genre") for t in pool_tracks if t.get("genre")), "")
        related_w = _fetch_related_genre_tracks(detected_genre, set(used_track_keys), count - len(winners) + 4)
        for rt in related_w:
            if not _is_used(rt):
                _mark_used(rt)
                winners.append(rt)
            if len(winners) >= count:
                break

    # 2. Gather strictly unique distractor pool (count * 2 distractors needed)
    distractor_pool: List[Dict[str, Any]] = [t for t in pool_tracks if not _is_used(t)]
    needed_distractors = count * 2

    if len(distractor_pool) < needed_distractors:
        detected_genre = next((t.get("genre") for t in winners if t.get("genre")), "") or next(
            (t.get("genre") for t in pool_tracks if t.get("genre")), ""
        )
        exclude_set = set(used_track_keys) | {_normalize_text(t.get("title") or "") for t in distractor_pool}
        related = _fetch_related_genre_tracks(
            detected_genre,
            exclude_set,
            needed_distractors - len(distractor_pool) + 4,
        )
        for rt in related:
            if not _is_used(rt):
                distractor_pool.append(rt)

    # Shuffle distractor pool deterministically and allocate 2 unique distractors per round
    rng = random.Random(f"{canonical_artist}:{len(winners)}:{winners[0].get('title', '')}")
    rng.shuffle(distractor_pool)

    fallback_titles = [
        "Ночной рейс",
        "Тёмный свет",
        "Последний кадр",
        "Без тебя",
        "Эхо улиц",
        "Не звони",
        "Холодный ветер",
        "Огни квартала",
        "Пустой вокзал",
        "Северный мост",
        "Белый шум",
        "До рассвета",
        "Тишина в зале",
        "Линия горизонта",
        "Зеркала",
    ]
    fb_cursor = 0

    round_distractors: List[List[Dict[str, Any]]] = []
    d_idx = 0
    for idx, win in enumerate(winners):
        pair: List[Dict[str, Any]] = []
        while d_idx < len(distractor_pool) and len(pair) < 2:
            cand = distractor_pool[d_idx]
            d_idx += 1
            if not _is_used(cand):
                _mark_used(cand)
                pair.append(cand)
        while len(pair) < 2:
            fb_title = fallback_titles[fb_cursor % len(fallback_titles)]
            fb_cursor += 1
            if _normalize_text(fb_title) in used_track_keys:
                fb_title = f"{fb_title} #{fb_cursor}"
            fb_obj = {
                "id": f"fb_d_{idx}_{len(pair)}_{fb_cursor}",
                "title": fb_title,
                "coverUrl": "",
            }
            _mark_used(fb_obj)
            pair.append(fb_obj)
        round_distractors.append(pair)

    # 3. Concurrently cache winner audio + cover art and chosen distractor cover art
    all_cover_urls: set[str] = set()
    for t in winners:
        if t.get("coverUrl"):
            all_cover_urls.add(t["coverUrl"])
    for pair in round_distractors:
        for d in pair:
            if d.get("coverUrl"):
                all_cover_urls.add(d["coverUrl"])

    cached_covers: Dict[str, str] = {}
    cached_audio_results: Dict[int, Tuple[Optional[str], float, float]] = {}

    def _process_winner(idx: int, track: Dict[str, Any]) -> Tuple[int, Optional[str], float, float]:
        audio_path, audio_url = _cache_track_audio(track)
        if audio_path and audio_url:
            best_start, dur = compute_loudest_hook_start_sec(audio_path, window_sec=SNIPPET_WINDOW_SEC)
            return idx, audio_url, best_start, dur
        fallback_url = _make_proxy_url(track.get("previewUrl") or "") if track.get("previewUrl") else None
        est_dur = float(track.get("durationSec") or 30.0)
        clamped_fb = round(max(0.0, min(6.0, max(0.0, est_dur - SNIPPET_SAFETY_MARGIN_SEC))), 2)
        return idx, fallback_url, clamped_fb, est_dur

    with ThreadPoolExecutor(max_workers=6) as pool:
        cover_futures = {pool.submit(_cache_cover_image, u): u for u in all_cover_urls}
        audio_futures = [pool.submit(_process_winner, idx, w) for idx, w in enumerate(winners)]

        for fut in as_completed(cover_futures):
            orig_url = cover_futures[fut]
            try:
                local_url = fut.result()
                if local_url:
                    cached_covers[orig_url] = local_url
            except Exception:
                pass

        for fut in as_completed(audio_futures):
            try:
                idx, a_url, best_start, dur = fut.result()
                cached_audio_results[idx] = (a_url, best_start, dur)
            except Exception:
                pass

    def _resolve_cover(track: Dict[str, Any]) -> Optional[str]:
        raw = (track.get("coverUrl") or "").strip()
        if not raw:
            return None
        return cached_covers.get(raw) or _make_proxy_url(raw)

    rounds_out: List[Dict[str, Any]] = []
    for idx, win in enumerate(winners):
        distractors = round_distractors[idx]

        # Deterministic varied slot placement so correct answer isn't always option 0
        correct_slot = (idx * 2 + 1) % 3
        raw_options: List[Optional[Dict[str, Any]]] = [None, None, None]
        raw_options[correct_slot] = win
        d_iter = iter(distractors)
        for slot in range(3):
            if raw_options[slot] is None:
                raw_options[slot] = next(d_iter)

        audio_url, best_start, audio_dur = cached_audio_results.get(idx, (None, 6.0, 30.0))
        clamped_start = round(
            max(0.0, min(float(best_start), max(0.0, float(audio_dur) - SNIPPET_SAFETY_MARGIN_SEC))),
            2,
        )
        uid = f"auto_r{idx + 1}_{hashlib.md5((win.get('title', '') + str(idx)).encode()).hexdigest()[:6]}"

        options_payload = []
        for o_idx, opt in enumerate(raw_options):
            assert opt is not None
            options_payload.append(
                {
                    "id": f"{uid}_o{o_idx}",
                    "title": (opt.get("title") or f"Трек {o_idx + 1}").strip(),
                    "coverUrl": _resolve_cover(opt),
                    "accentHex": ACCENT_PALETTE[(idx * 3 + o_idx) % len(ACCENT_PALETTE)],
                }
            )

        rounds_out.append(
            {
                "id": uid,
                "difficulty": DIFFICULTY_PROGRESSION[idx % len(DIFFICULTY_PROGRESSION)],
                "scenarioId": SCENARIO_PROGRESSION[idx % len(SCENARIO_PROGRESSION)],
                "audioUrl": audio_url,
                "audioFileName": f"{win.get('title', 'track')} ({win.get('source', 'api')})",
                "audioDurationSec": round(audio_dur, 2),
                "startSec": clamped_start,
                "bestStartSec": clamped_start,
                "roundCoverUrl": _resolve_cover(win),
                "correctIndex": correct_slot,
                "options": options_payload,
            }
        )

    return {
        "artist": canonical_artist,
        "rounds": rounds_out,
        "tracksCount": len(pool_tracks),
    }


def transcode_blob_to_mp4(raw_bytes: bytes, input_ext: str = "webm") -> bytes:
    """
    Transcodes a recorded MediaRecorder video blob (WebM/MP4) into a 100% genuine,
    Windows Media Player / QuickTime / Telegram / TikTok compatible H.264 + AAC MP4
    with faststart moov atom.
    """
    if not raw_bytes or len(raw_bytes) < 128:
        raise ValueError("Uploaded video payload is empty or too small")

    safe_ext = re.sub(r"[^a-z0-9]", "", (input_ext or "webm").lower()) or "webm"
    with tempfile.TemporaryDirectory(prefix="obhod_quiz_mp4_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        in_file = tmp_path / f"input.{safe_ext}"
        out_file = tmp_path / "output.mp4"
        in_file.write_bytes(raw_bytes)

        cmd = [
            FFMPEG_BIN,
            "-y",
            "-nostdin",
            "-v",
            "error",
            "-i",
            str(in_file),
            "-vf",
            "scale=1080:1920:flags=lanczos,setsar=1",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-profile:v",
            "high",
            "-preset",
            "slow",
            "-crf",
            "16",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-movflags",
            "+faststart",
            str(out_file),
        ]
        proc = subprocess.run(cmd, capture_output=True, timeout=180)
        if proc.returncode != 0 or not out_file.exists() or out_file.stat().st_size < 256:
            stderr_msg = (proc.stderr or b"").decode("utf-8", errors="replace").strip()
            raise RuntimeError(f"ffmpeg MP4 transcode failed: {stderr_msg or proc.returncode}")

        mp4_bytes = out_file.read_bytes()
        if b"ftyp" not in mp4_bytes[:32]:
            raise RuntimeError("Transcoded output does not contain valid MP4 ftyp header")
        return mp4_bytes


def resolve_cached_file(filename: str) -> Optional[Path]:
    # Strict basename sanitization to prevent path traversal
    safe_name = Path(filename).name
    if not safe_name or safe_name != filename or ".." in safe_name:
        return None
    target = (QUIZ_CACHE_DIR / safe_name).resolve()
    if target.parent != QUIZ_CACHE_DIR.resolve():
        return None
    if not target.exists() or not target.is_file():
        return None
    return target
