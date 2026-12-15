import asyncio
import time
import urllib.parse
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/gifts", tags=["gifts"])

PORTAL_COLLECTIONS_URL = "https://portal-market.com/api/collections?limit=150"
CHANGES_ID_MAP_URL = "https://cdn.changes.tg/gifts/id-to-name.json"
CHANGES_BACKDROPS_URL = "https://api.changes.tg/backdrops"

_CACHE: Dict[str, Any] = {
    "items": [],
    "fetched_at": 0.0,
    "id_by_name": {},
    "backdrops": [],
    "rates": {"USD": 1.0, "RUB": 83.0, "KZT": 470.0, "BYN": 3.03},
    "rates_at": 0.0,
}


def _to_float(val: Any) -> float:
    try:
        return float(val or 0)
    except (TypeError, ValueError):
        return 0.0


def _to_int(val: Any) -> int:
    try:
        return int(val or 0)
    except (TypeError, ValueError):
        return 0


async def _load_id_map(client: httpx.AsyncClient) -> Dict[str, str]:
    if _CACHE["id_by_name"]:
        return _CACHE["id_by_name"]
    try:
        r = await client.get(CHANGES_ID_MAP_URL, timeout=6.0)
        if r.status_code == 200:
            raw = r.json()
            if isinstance(raw, dict):
                _CACHE["id_by_name"] = {str(v).strip().lower(): str(k) for k, v in raw.items()}
    except Exception:
        pass
    return _CACHE["id_by_name"]


async def _load_backdrops(client: httpx.AsyncClient) -> List[str]:
    if _CACHE["backdrops"]:
        return _CACHE["backdrops"]
    try:
        r = await client.get(CHANGES_BACKDROPS_URL, timeout=6.0)
        if r.status_code == 200:
            raw = r.json()
            if isinstance(raw, list):
                colors = [
                    f"#{int(b['centerColor']):06x}"
                    for b in raw
                    if isinstance(b.get("centerColor"), int) and str(b.get("name", "")).lower() != "black"
                ]
                if colors:
                    _CACHE["backdrops"] = colors
    except Exception:
        pass
    return _CACHE["backdrops"]


async def _fetch_live_gifts() -> List[Dict[str, Any]]:
    async with httpx.AsyncClient(
        timeout=10.0,
        follow_redirects=True,
        headers={"User-Agent": "HQWork/2.4"},
    ) as client:
        portal_task = client.get(PORTAL_COLLECTIONS_URL)
        id_map_task = _load_id_map(client)
        backdrops_task = _load_backdrops(client)
        portal_resp, id_by_name, tg_backdrops = await asyncio.gather(
            portal_task, id_map_task, backdrops_task
        )
        portal_resp.raise_for_status()
        raw_cols = portal_resp.json().get("collections", [])

    items: List[Dict[str, Any]] = []
    for c in raw_cols:
        name = str(c.get("name") or "").strip()
        if not name:
            continue
        short_name = str(c.get("short_name") or name.lower().replace(" ", "")).strip()
        portal_photo = str(c.get("photo_url") or "").strip()
        tg_id = id_by_name.get(name.lower(), "")
        if tg_id:
            photo_url = f"https://cdn.changes.tg/gifts/originals/{tg_id}/Original.png"
        elif portal_photo:
            photo_url = portal_photo
        else:
            photo_url = f"https://nft.fragment.com/gift/{short_name}-1.medium.jpg"

        backdrop_hex = ""
        if tg_backdrops:
            idx = sum(ord(ch) for ch in name) % len(tg_backdrops)
            backdrop_hex = tg_backdrops[idx]

        items.append(
            {
                "id": str(c.get("id") or short_name),
                "tg_id": tg_id,
                "name": name,
                "short_name": short_name,
                "photo_url": photo_url,
                "backdrop_hex": backdrop_hex,
                "floor_price": round(_to_float(c.get("floor_price")), 2),
                "day_volume": round(_to_float(c.get("day_volume")), 2),
                "volume": round(_to_float(c.get("volume")), 2),
                "market_cap": round(_to_float(c.get("market_cap")), 2),
                "supply": _to_int(c.get("supply")),
                "listed_count": _to_int(c.get("listed_count")),
                "sales_24h_count": _to_int(c.get("sales_24h_count")),
                "is_new": bool(c.get("is_new")),
                "is_premarket": bool(c.get("is_premarket")),
                "is_crafted": bool(c.get("is_crafted")),
                "fragment_url": f"https://fragment.com/gifts/{short_name}",
            }
        )

    return items


@router.get("/list")
async def list_gifts(refresh: bool = Query(default=False)) -> Dict[str, Any]:
    now = time.time()
    if not refresh and _CACHE["items"] and (now - _CACHE["fetched_at"] < 60.0):
        return {
            "ok": True,
            "items": _CACHE["items"],
            "updated_at": _CACHE["fetched_at"],
            "cached": True,
        }

    try:
        items = await _fetch_live_gifts()
        _CACHE["items"] = items
        _CACHE["fetched_at"] = now
        return {
            "ok": True,
            "items": items,
            "updated_at": now,
            "cached": False,
        }
    except Exception as exc:
        if _CACHE["items"]:
            return {
                "ok": True,
                "items": _CACHE["items"],
                "updated_at": _CACHE["fetched_at"],
                "cached": True,
                "warning": str(exc)[:100],
            }
        raise HTTPException(status_code=502, detail=f"Не удалось загрузить рынок подарков: {str(exc)[:100]}")


@router.get("/details/{gift_name}")
async def gift_details(gift_name: str) -> Dict[str, Any]:
    clean_name = gift_name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Пустое название подарка")
    encoded = urllib.parse.quote(clean_name)

    async def _safe_get(client: httpx.AsyncClient, url: str) -> List[Dict[str, Any]]:
        try:
            r = await client.get(url, timeout=6.0)
            if r.status_code == 200:
                data = r.json()
                return data if isinstance(data, list) else []
        except Exception:
            pass
        return []

    async with httpx.AsyncClient(headers={"User-Agent": "HQWork/2.4"}) as client:
        models, backdrops, symbols = await asyncio.gather(
            _safe_get(client, f"https://api.changes.tg/models/{encoded}"),
            _safe_get(client, f"https://api.changes.tg/backdrops/{encoded}"),
            _safe_get(client, f"https://api.changes.tg/symbols/{encoded}"),
        )

    def _fmt_rarity(raw: Dict[str, Any]) -> Optional[float]:
        if isinstance(raw.get("rarity"), (int, float)):
            return round(float(raw["rarity"]), 2)
        if isinstance(raw.get("rarityPermille"), (int, float)):
            return round(float(raw["rarityPermille"]) / 10.0, 2)
        return None

    return {
        "ok": True,
        "name": clean_name,
        "models": [
            {"name": m.get("name", ""), "rarity": _fmt_rarity(m)}
            for m in models[:24]
            if m.get("name")
        ],
        "backdrops": [
            {
                "name": b.get("name", ""),
                "rarity": _fmt_rarity(b),
                "center_hex": f"#{int(b['centerColor']):06x}" if isinstance(b.get("centerColor"), int) else None,
            }
            for b in backdrops[:24]
            if b.get("name")
        ],
        "symbols": [
            {"name": s.get("name", ""), "rarity": _fmt_rarity(s)}
            for s in symbols[:24]
            if s.get("name")
        ],
    }


@router.get("/rates")
async def get_ton_rates() -> Dict[str, Any]:
    now = time.time()
    if now - _CACHE["rates_at"] < 120.0 and _CACHE["rates_at"] > 0:
        return {"ok": True, "rates": _CACHE["rates"], "cached": True}

    rates = dict(_CACHE["rates"])
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            cg_task = client.get(
                "https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd,rub,kzt"
            )
            er_task = client.get("https://open.er-api.com/v6/latest/USD")
            cg_resp, er_resp = await asyncio.gather(cg_task, er_task, return_exceptions=True)

            ton_usd = 0.0
            if not isinstance(cg_resp, Exception) and cg_resp.status_code == 200:
                ton_data = cg_resp.json().get("the-open-network", {})
                ton_usd = _to_float(ton_data.get("usd"))
                if ton_usd > 0:
                    rates["USD"] = round(ton_usd, 4)
                if _to_float(ton_data.get("rub")) > 0:
                    rates["RUB"] = round(_to_float(ton_data.get("rub")), 2)
                if _to_float(ton_data.get("kzt")) > 0:
                    rates["KZT"] = round(_to_float(ton_data.get("kzt")), 2)

            if not isinstance(er_resp, Exception) and er_resp.status_code == 200 and ton_usd > 0:
                byn_per_usd = _to_float(er_resp.json().get("rates", {}).get("BYN"))
                if byn_per_usd > 0:
                    rates["BYN"] = round(ton_usd * byn_per_usd, 2)

        _CACHE["rates"] = rates
        _CACHE["rates_at"] = now
    except Exception:
        pass

    return {"ok": True, "rates": rates, "cached": False}
