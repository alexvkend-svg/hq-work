import os
import subprocess
from typing import Any, Dict, List

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api/launcher", tags=["launcher"])


class LaunchSceneRequest(BaseModel):
    targets: List[str]


@router.post("/run")
async def run_launch_scene(req: LaunchSceneRequest) -> Dict[str, Any]:
    results = []
    for raw in req.targets:
        target = raw.strip().strip('"')
        if not target:
            continue
        try:
            if os.name == "nt":
                if target.startswith("http://") or target.startswith("https://"):
                    os.startfile(target)  # type: ignore[attr-defined]
                elif os.path.exists(target):
                    os.startfile(target)  # type: ignore[attr-defined]
                else:
                    subprocess.Popen(["cmd", "/c", "start", "", target], shell=False)
            results.append({"target": target, "ok": True})
        except Exception as exc:
            results.append({"target": target, "ok": False, "error": str(exc)[:80]})
    return {"ok": True, "launched": results}
