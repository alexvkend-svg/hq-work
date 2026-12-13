import asyncio
import ctypes
import os
import re
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/vault", tags=["vault"])

db.execute(
    """
    CREATE TABLE IF NOT EXISTS vault_items (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        pinned INTEGER DEFAULT 0,
        label TEXT DEFAULT '',
        created_at REAL NOT NULL
    )
    """
)


def read_windows_clipboard() -> Optional[str]:
    if os.name != "nt":
        return None
    CF_UNICODETEXT = 13
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    user32.GetClipboardData.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]

    if not user32.OpenClipboard(None):
        return None
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return None
        ptr = kernel32.GlobalLock(handle)
        if not ptr:
            return None
        try:
            return ctypes.wstring_at(ptr)
        finally:
            kernel32.GlobalUnlock(handle)
    except Exception:
        return None
    finally:
        user32.CloseClipboard()


class VaultSnippetRequest(BaseModel):
    text: str
    label: str = ""
    pinned: bool = True


SECRET_PATTERNS = [
    re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{20,}\b"),
    re.compile(r"\bAIza[0-9A-Za-z\-_]{25,}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
    re.compile(r"(?:password|passwd|secret|api_key|token)\s*[:=]\s*\S+", re.IGNORECASE),
]


def _is_sensitive_clipboard(text: str) -> bool:
    for pat in SECRET_PATTERNS:
        if pat.search(text):
            return True
    return False


class ClipboardWatcher:
    def __init__(self) -> None:
        self._last_text = ""
        self._task: Optional[asyncio.Task] = None

    def start(self) -> None:
        if not self._task or self._task.done():
            self._task = asyncio.create_task(self._loop())

    async def _loop(self) -> None:
        while True:
            try:
                txt = await asyncio.to_thread(read_windows_clipboard)
                if txt:
                    clean = txt.strip()
                    if clean and len(clean) <= 4000 and clean != self._last_text and not _is_sensitive_clipboard(clean):
                        self._last_text = clean
                        existing = db.fetchone("SELECT id FROM vault_items WHERE text = ? AND pinned = 0", (clean,))
                        if existing:
                            db.execute("UPDATE vault_items SET created_at = ? WHERE id = ?", (time.time(), existing["id"]))
                        else:
                            db.execute(
                                "INSERT INTO vault_items (id, text, pinned, label, created_at) VALUES (?, ?, 0, '', ?)",
                                (str(uuid.uuid4())[:10], clean, time.time()),
                            )
                            # Keep only last 25 unpinned items
                            db.execute(
                                """
                                DELETE FROM vault_items
                                WHERE pinned = 0 AND id NOT IN (
                                    SELECT id FROM vault_items WHERE pinned = 0 ORDER BY created_at DESC LIMIT 25
                                )
                                """
                            )
            except Exception:
                pass
            await asyncio.sleep(1.5)


clipboard_watcher = ClipboardWatcher()


@router.get("/items")
async def list_vault_items() -> Dict[str, Any]:
    pinned = db.fetchall("SELECT * FROM vault_items WHERE pinned = 1 ORDER BY created_at DESC")
    history = db.fetchall("SELECT * FROM vault_items WHERE pinned = 0 ORDER BY created_at DESC LIMIT 25")
    return {"pinned": pinned, "history": history}


@router.post("/pin")
async def add_pinned_snippet(req: VaultSnippetRequest) -> Dict[str, Any]:
    item_id = str(uuid.uuid4())[:10]
    db.execute(
        "INSERT INTO vault_items (id, text, pinned, label, created_at) VALUES (?, ?, ?, ?, ?)",
        (item_id, req.text.strip(), 1 if req.pinned else 0, req.label.strip(), time.time()),
    )
    return await list_vault_items()


@router.delete("/item/{item_id}")
async def delete_vault_item(item_id: str) -> Dict[str, Any]:
    db.execute("DELETE FROM vault_items WHERE id = ?", (item_id,))
    return await list_vault_items()
