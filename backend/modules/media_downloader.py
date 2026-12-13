import asyncio
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any, Callable, Coroutine, Dict, Optional

import httpx
import yt_dlp
from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api/media", tags=["media"])

BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "*/*",
}


def default_download_dir() -> str:
    dl = Path.home() / "Downloads" / "HQWork"
    dl.mkdir(parents=True, exist_ok=True)
    return str(dl)


class MediaDownloadRequest(BaseModel):
    url: str
    fmt: str = "mp4"  # mp4 | mp3
    output_dir: Optional[str] = None


class OpenFolderRequest(BaseModel):
    output_dir: Optional[str] = None


class MediaDownloaderService:
    def __init__(self) -> None:
        self.job_id = ""
        self.status = "idle"  # idle | downloading | done | error
        self.percent = 0.0
        self.speed = ""
        self.downloaded_mb = 0.0
        self.total_mb = 0.0
        self.filename = ""
        self.error = ""
        self.output_dir = default_download_dir()
        self._jobs: Dict[str, Dict[str, Any]] = {}
        self._broadcaster: Optional[Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    def set_broadcaster(self, fn: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]) -> None:
        self._broadcaster = fn

    def get_state(self) -> Dict[str, Any]:
        st = {
            "job_id": self.job_id,
            "status": self.status,
            "percent": round(self.percent, 1),
            "speed": self.speed,
            "downloaded_mb": round(self.downloaded_mb, 2),
            "total_mb": round(self.total_mb, 2),
            "filename": self.filename,
            "error": self.error,
            "output_dir": self.output_dir,
        }
        if self.job_id:
            self._jobs[self.job_id] = st
        return st

    def get_job(self, job_id: str) -> Dict[str, Any]:
        return self._jobs.get(job_id) or self.get_state()

    def _emit_sync(self) -> None:
        st = self.get_state()
        if self._broadcaster and self._loop and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(
                self._broadcaster({"type": "media:progress", "data": st}),
                self._loop,
            )

    async def _emit(self) -> None:
        st = self.get_state()
        if self._broadcaster:
            await self._broadcaster({"type": "media:progress", "data": st})

    async def _resolve_short_url(self, url: str) -> str:
        """Expand ONLY short TikTok links (vt.tiktok.com / vm.tiktok.com / /t/) with browser UA."""
        low = url.lower()
        if not ("vt.tiktok.com" in low or "vm.tiktok.com" in low or "tiktok.com/t/" in low):
            return url
        try:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
                r = await client.head(url)
                final = str(r.url)
                if "tiktok.com" in final and final != url:
                    return final
                r2 = await client.get(url)
                return str(r2.url) or url
        except Exception:
            return url

    async def _download_tiktok_tikwm(self, url: str, fmt: str, out_dir: str) -> bool:
        """Watermark-free TikTok via tikwm.com API (hdplay -> play / music) with >50KB check."""
        Path(out_dir).mkdir(parents=True, exist_ok=True)
        final_url = await self._resolve_short_url(url)
        try:
            async with httpx.AsyncClient(timeout=25.0, follow_redirects=True, headers=BROWSER_HEADERS) as client:
                r = await client.post(
                    "https://www.tikwm.com/api/",
                    data={"url": final_url, "hd": "1"},
                )
                r.raise_for_status()
                body = r.json()
                data = body.get("data") or {}
                if not data:
                    return False

                media_url = data.get("music") if fmt == "mp3" else (data.get("hdplay") or data.get("play"))
                if not media_url:
                    return False
                if media_url.startswith("/"):
                    media_url = f"https://www.tikwm.com{media_url}"

                raw_title = (data.get("title") or data.get("id") or f"tiktok_{int(time.time())}").strip()
                safe_name = re.sub(r"[^\w\s\-]+", "", raw_title)[:54].strip() or f"tiktok_{int(time.time())}"
                ext = "mp3" if fmt == "mp3" else "mp4"
                out_path = Path(out_dir) / f"{safe_name}.{ext}"
                self.filename = out_path.name
                self.percent = 4.0
                await self._emit()

                t0 = time.perf_counter()
                downloaded = 0
                async with client.stream("GET", media_url) as resp:
                    resp.raise_for_status()
                    total = int(resp.headers.get("content-length") or 0)
                    self.total_mb = total / (1024 * 1024) if total > 0 else 0.0
                    with open(out_path, "wb") as fh:
                        last_emit = 0.0
                        async for chunk in resp.aiter_bytes(chunk_size=65536):
                            fh.write(chunk)
                            downloaded += len(chunk)
                            now = time.perf_counter()
                            if now - last_emit >= 0.12:
                                last_emit = now
                                dt = max(0.05, now - t0)
                                self.downloaded_mb = downloaded / (1024 * 1024)
                                self.speed = f"{self.downloaded_mb / dt:.1f} MB/s"
                                if total > 0:
                                    self.percent = min(99.0, (downloaded / total) * 100.0)
                                else:
                                    self.percent = min(95.0, self.percent + 4.0)
                                await self._emit()

                # Verify real media size (>= 50 KB), otherwise reject and fallback to yt-dlp
                if not out_path.exists() or out_path.stat().st_size < 50 * 1024:
                    out_path.unlink(missing_ok=True)
                    return False

                self.downloaded_mb = out_path.stat().st_size / (1024 * 1024)
                self.total_mb = self.downloaded_mb
                self.status = "done"
                self.percent = 100.0
                self.error = ""
                await self._emit()
                return True
        except Exception:
            return False

    def _run_ydl(self, url: str, fmt: str, out_dir: str) -> None:
        Path(out_dir).mkdir(parents=True, exist_ok=True)

        def hook(d: Dict[str, Any]) -> None:
            st = d.get("status")
            if st == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                done = d.get("downloaded_bytes") or 0
                self.downloaded_mb = done / (1024 * 1024)
                self.total_mb = total / (1024 * 1024) if total > 0 else 0.0
                if total > 0:
                    self.percent = min(99.0, (done / total) * 100.0)
                spd = d.get("speed")
                if spd:
                    self.speed = f"{spd / (1024 * 1024):.1f} MB/s"
                fn = d.get("filename")
                if fn:
                    self.filename = os.path.basename(fn)
                self._emit_sync()
            elif st == "finished":
                self.percent = 99.0
                fn = d.get("filename")
                if fn:
                    self.filename = os.path.basename(fn)
                self._emit_sync()

        opts: Dict[str, Any] = {
            "outtmpl": os.path.join(out_dir, "%(title).68s.%(ext)s"),
            "progress_hooks": [hook],
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "http_headers": BROWSER_HEADERS,
        }
        try:
            from modules.lyric_studio.config import FFMPEG_DIR
            if FFMPEG_DIR:
                opts["ffmpeg_location"] = FFMPEG_DIR
        except Exception:
            pass

        if fmt == "mp3":
            opts["format"] = "bestaudio/best"
            opts["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": "192",
                }
            ]
        else:
            opts["format"] = "bv*+ba/b"
            opts["merge_output_format"] = "mp4"

        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
                if info:
                    prepared = Path(ydl.prepare_filename(info))
                    if fmt == "mp3":
                        mp3_path = prepared.with_suffix(".mp3")
                        if mp3_path.exists():
                            self.filename = mp3_path.name
                    elif prepared.with_suffix(".mp4").exists():
                        self.filename = prepared.with_suffix(".mp4").name
                    elif prepared.exists():
                        self.filename = prepared.name
            self.status = "done"
            self.percent = 100.0
            self.error = ""
        except Exception as exc:
            self.status = "error"
            self.error = f"Не удалось скачать: {str(exc)[:115]}"
        finally:
            self._emit_sync()

    async def _download_pipeline(self, url: str, fmt: str, out_dir: str) -> None:
        if "tiktok.com" in url.lower():
            ok = await self._download_tiktok_tikwm(url, fmt, out_dir)
            if ok:
                return
        await asyncio.to_thread(self._run_ydl, url, fmt, out_dir)

    async def start_download(self, req: MediaDownloadRequest) -> Dict[str, Any]:
        url = req.url.strip()
        if not url or not url.startswith(("http://", "https://")):
            self.status = "error"
            self.error = "Вставь корректную http(s) ссылку"
            return self.get_state()

        self._loop = asyncio.get_running_loop()
        self.job_id = uuid.uuid4().hex[:10]
        self.output_dir = (req.output_dir or self.output_dir or default_download_dir()).strip()
        self.status = "downloading"
        self.percent = 2.0
        self.speed = ""
        self.downloaded_mb = 0.0
        self.total_mb = 0.0
        self.filename = ""
        self.error = ""
        await self._emit()

        asyncio.create_task(self._download_pipeline(url, req.fmt, self.output_dir))
        return self.get_state()


media_service = MediaDownloaderService()


@router.get("/state")
async def get_media_state() -> Dict[str, Any]:
    return media_service.get_state()


@router.get("/status/{job_id}")
async def get_media_job_status(job_id: str) -> Dict[str, Any]:
    return media_service.get_job(job_id)


@router.post("/download")
async def download_media(req: MediaDownloadRequest) -> Dict[str, Any]:
    return await media_service.start_download(req)


@router.post("/open-folder")
async def open_download_folder(req: OpenFolderRequest) -> Dict[str, Any]:
    folder = (req.output_dir or media_service.output_dir or default_download_dir()).strip()
    Path(folder).mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        os.startfile(folder)  # type: ignore[attr-defined]
    return {"ok": True, "folder": folder}
