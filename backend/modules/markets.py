import time
from typing import Any, Dict

import httpx
from fastapi import APIRouter

router = APIRouter(prefix="/api/markets", tags=["markets"])

_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}
CACHE_TTL = 45.0

FALLBACK_FIAT = {
    "USD": 1.0,
    "EUR": 0.92,
    "KZT": 502.0,
    "RUB": 97.5,
    "UAH": 41.6,
    "BYN": 3.28,
}

FALLBACK_CRYPTO = {
    "BTC": {"price": 96500.0, "change24h": 1.4},
    "ETH": {"price": 3420.0, "change24h": 0.9},
    "TON": {"price": 5.85, "change24h": 2.1},
    "SOL": {"price": 218.0, "change24h": -0.6},
    "USDT": {"price": 1.0, "change24h": 0.01},
}


@router.get("/rates")
async def get_market_rates() -> Dict[str, Any]:
    now = time.time()
    if _CACHE["data"] and (now - _CACHE["ts"] < CACHE_TTL):
        return _CACHE["data"]

    fiat = dict(FALLBACK_FIAT)
    crypto = {k: dict(v) for k, v in FALLBACK_CRYPTO.items()}
    live = False

    async with httpx.AsyncClient(timeout=6.0) as client:
        # 1. Open fiat rates (USD base)
        try:
            rf = await client.get("https://open.er-api.com/v6/latest/USD")
            if rf.status_code == 200:
                rates = rf.json().get("rates", {})
                for code in ("USD", "EUR", "KZT", "RUB", "UAH", "BYN"):
                    if code in rates:
                        fiat[code] = round(float(rates[code]), 4)
                live = True
        except Exception:
            pass

        # 2. Crypto via Binance 24hr ticker (fast, no key)
        try:
            symbols = '["BTCUSDT","ETHUSDT","TONUSDT","SOLUSDT"]'
            rc = await client.get(f"https://api.binance.com/api/v3/ticker/24hr?symbols={symbols}")
            if rc.status_code == 200:
                for row in rc.json():
                    sym = row.get("symbol", "").replace("USDT", "")
                    if sym in crypto:
                        crypto[sym] = {
                            "price": round(float(row["lastPrice"]), 4),
                            "change24h": round(float(row["priceChangePercent"]), 2),
                        }
                live = True
        except Exception:
            # CoinGecko fallback
            try:
                cg = await client.get(
                    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,the-open-network,solana,tether&vs_currencies=usd&include_24hr_change=true"
                )
                if cg.status_code == 200:
                    d = cg.json()
                    mapping = {
                        "bitcoin": "BTC",
                        "ethereum": "ETH",
                        "the-open-network": "TON",
                        "solana": "SOL",
                        "tether": "USDT",
                    }
                    for cg_id, sym in mapping.items():
                        if cg_id in d:
                            crypto[sym] = {
                                "price": round(float(d[cg_id]["usd"]), 4),
                                "change24h": round(float(d[cg_id].get("usd_24h_change", 0.0)), 2),
                            }
                    live = True
            except Exception:
                pass

    payload = {
        "live": live,
        "updated_at": now,
        "fiat": fiat,      # 1 USD = X currency
        "crypto": crypto,  # price in USD + 24h change %
    }
    _CACHE["ts"] = now
    _CACHE["data"] = payload
    return payload
