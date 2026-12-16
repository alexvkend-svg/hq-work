from __future__ import annotations

import os
import shutil
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = BACKEND_DIR.parent
STUDIO_DIR = ROOT_DIR / "frontend"

load_dotenv(ROOT_DIR / ".env")

STORAGE_DIR = BACKEND_DIR / "storage" / "lyric_studio"
CACHE_DIR = STORAGE_DIR / "cache"
UPLOADS_DIR = STORAGE_DIR / "uploads"
RENDERS_DIR = STORAGE_DIR / "renders"
TEMP_DIR = STORAGE_DIR / "tmp"

for _d in (STORAGE_DIR, CACHE_DIR, UPLOADS_DIR, RENDERS_DIR, TEMP_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def resolve_ffmpeg_bin() -> str:
    env_bin = os.getenv("FFMPEG_PATH")
    if env_bin and Path(env_bin).exists():
        return env_bin

    found = shutil.which("ffmpeg")
    if found:
        return found

    local_app_data = os.getenv("LOCALAPPDATA", "")
    if local_app_data:
        winget_link = Path(local_app_data) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe"
        if winget_link.exists():
            return str(winget_link)
        winget_pkgs = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_pkgs.exists():
            for exe in winget_pkgs.rglob("ffmpeg.exe"):
                return str(exe)

    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


FFMPEG_BIN = resolve_ffmpeg_bin()
FFMPEG_DIR = str(Path(FFMPEG_BIN).parent) if Path(FFMPEG_BIN).exists() else ""

if Path(FFMPEG_BIN).exists():
    _bin_path = Path(FFMPEG_BIN)
    if _bin_path.name.lower() != "ffmpeg.exe":
        _alias_dir = STORAGE_DIR / "bin"
        _alias_dir.mkdir(parents=True, exist_ok=True)
        _alias_exe = _alias_dir / "ffmpeg.exe"
        try:
            if not _alias_exe.exists() or _alias_exe.stat().st_size != _bin_path.stat().st_size:
                if _alias_exe.exists():
                    _alias_exe.unlink(missing_ok=True)
                try:
                    os.link(str(_bin_path), str(_alias_exe))
                except OSError:
                    shutil.copy2(str(_bin_path), str(_alias_exe))
            FFMPEG_BIN = str(_alias_exe)
            FFMPEG_DIR = str(_alias_dir)
        except Exception:
            pass
    if FFMPEG_DIR and FFMPEG_DIR not in os.environ.get("PATH", ""):
        os.environ["PATH"] = FFMPEG_DIR + os.pathsep + os.environ.get("PATH", "")

AI_PROVIDER = os.getenv("AI_PROVIDER", "local").strip().lower()
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").strip()
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
GENIUS_ACCESS_TOKEN = os.getenv("GENIUS_ACCESS_TOKEN", "").strip()

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small").strip()
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu").strip()
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8").strip()

BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = 8765
