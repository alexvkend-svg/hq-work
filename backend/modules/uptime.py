import asyncio
import time
from typing import Any, Dict, List

import httpx
from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api/uptime", tags=["uptime"])


class UptimeCheckRequest(BaseModel):
    urls: List[str]


async def _check_one(client: httpx.AsyncClient, url: str) -> Dict[str, Any]:
    target = url.strip()
    if not target.startswith(("http://", "https://")):
        target = f"https://{target}"
    t0 = time.perf_counter()
    try:
        r = await client.get(target)
        ms = int((time.perf_counter() - t0) * 1000)
        return {"url": url, "up": r.status_code < 500, "status_code": r.status_code, "latency_ms": ms}
    except Exception:
        ms = int((time.perf_counter() - t0) * 1000)
        return {"url": url, "up": False, "status_code": 0, "latency_ms": ms}


@router.post("/check")
async def check_uptime(req: UptimeCheckRequest) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=5.0, follow_redirects=True) as client:
        results = await asyncio.gather(*[_check_one(client, u) for u in req.urls if u.strip()])
    return {"results": results}
