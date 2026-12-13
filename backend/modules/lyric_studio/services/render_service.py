from __future__ import annotations

import json
import os
import re
import subprocess
import threading
import uuid
from pathlib import Path
from typing import Dict, Optional

from modules.lyric_studio.config import BACKEND_HOST, BACKEND_PORT, RENDERS_DIR, STUDIO_DIR, TEMP_DIR
from modules.lyric_studio.schemas import AspectRatio, RenderStatus, Scenario

_JOBS: Dict[str, RenderStatus] = {}
_JOBS_LOCK = threading.Lock()

FRAME_PROGRESS_RE = re.compile(r"(\d+)\s*/\s*(\d+)")
PERCENT_RE = re.compile(r"(\d{1,3})%")


def _absolutize_media_url(url: str) -> str:
    if not url:
        return ""
    if url.startswith("http://") or url.startswith("https://") or url.startswith("data:"):
        return url
    prefix = f"http://{BACKEND_HOST}:{BACKEND_PORT}"
    return f"{prefix}{url if url.startswith('/') else '/' + url}"


def _prepare_scenario_props(scenario: Scenario, aspect_ratio: AspectRatio) -> Dict[str, object]:
    data = scenario.model_dump()
    data["aspectRatio"] = aspect_ratio
    track = data.get("track") or {}
    track["audioUrl"] = _absolutize_media_url(track.get("audioUrl", ""))
    track["coverUrl"] = _absolutize_media_url(track.get("coverUrl", ""))
    if track.get("fullAudioUrl"):
        track["fullAudioUrl"] = _absolutize_media_url(track["fullAudioUrl"])
    bg = data.get("backgroundMedia") or {}
    if bg.get("url"):
        bg["url"] = _absolutize_media_url(bg["url"])
    return data


def _update_job(job_id: str, **kwargs: object) -> None:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
        if not job:
            return
        updated = job.model_copy(update=kwargs)
        _JOBS[job_id] = updated


def get_render_status(job_id: str) -> Optional[RenderStatus]:
    with _JOBS_LOCK:
        return _JOBS.get(job_id)


def start_render_job(
    scenario: Scenario,
    aspect_ratio: AspectRatio = "9:16",
    crf: int = 20,
    concurrency: Optional[int] = None,
) -> RenderStatus:
    job_id = uuid.uuid4().hex[:10]
    status = RenderStatus(
        jobId=job_id,
        status="queued",
        progress=0.0,
        stage="Подготовка рендера...",
    )
    with _JOBS_LOCK:
        _JOBS[job_id] = status

    t = threading.Thread(
        target=_run_render_worker,
        args=(job_id, scenario, aspect_ratio, crf, concurrency),
        daemon=True,
    )
    t.start()
    return status


def _run_render_worker(
    job_id: str,
    scenario: Scenario,
    aspect_ratio: AspectRatio,
    crf: int,
    concurrency: Optional[int],
) -> None:
    props_path = TEMP_DIR / f"props_{job_id}.json"
    safe_title = re.sub(r"[^\w\-]+", "_", scenario.track.title or "lyric_video")[:36]
    ratio_tag = "9x16" if aspect_ratio == "9:16" else "16x9"
    out_filename = f"{safe_title}_{ratio_tag}_{job_id}.mp4"
    out_path = RENDERS_DIR / out_filename

    try:
        props_data = _prepare_scenario_props(scenario, aspect_ratio)
        props_path.write_text(json.dumps(props_data, ensure_ascii=False), encoding="utf-8")

        comp_id = "LyricVertical" if aspect_ratio == "9:16" else "LyricHorizontal"
        cpu_count = os.cpu_count() or 4
        workers = max(1, min(cpu_count, concurrency or max(2, cpu_count // 2)))

        npx_cmd = "npx.cmd" if os.name == "nt" else "npx"
        cmd = [
            npx_cmd,
            "remotion",
            "render",
            "src/modules/lyric_studio/remotion/index.ts",
            comp_id,
            str(out_path),
            f"--props={props_path}",
            f"--concurrency={workers}",
            f"--crf={max(14, min(32, int(crf)))}",
            "--codec=h264",
            "--pixel-format=yuv420p",
            "--log=info",
            "--overwrite",
        ]

        _update_job(job_id, status="rendering", progress=2.0, stage="Запуск Remotion...")

        proc = subprocess.Popen(
            cmd,
            cwd=str(STUDIO_DIR),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        )

        last_lines = []
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            last_lines.append(line)
            if len(last_lines) > 25:
                last_lines.pop(0)

            low = line.lower()
            if "bundling" in low:
                _update_job(job_id, stage="Сборка бандла Remotion...", progress=8.0)
            elif "stitching" in low or "encoding" in low:
                m_pct = PERCENT_RE.search(line)
                pct = 85.0 + (float(m_pct.group(1)) * 0.14) if m_pct else 90.0
                _update_job(job_id, stage="Кодирование MP4 (FFmpeg)...", progress=min(99.0, round(pct, 1)))
            else:
                m_frames = FRAME_PROGRESS_RE.search(line)
                if m_frames:
                    cur, total = int(m_frames.group(1)), max(1, int(m_frames.group(2)))
                    if total >= 30 and cur <= total:
                        pct = 10.0 + (cur / total) * 75.0
                        _update_job(
                            job_id,
                            stage=f"Рендер кадров: {cur}/{total}",
                            progress=round(min(85.0, pct), 1),
                        )

        ret = proc.wait()
        if ret == 0 and out_path.exists():
            # Apply smooth 2.0s FFmpeg audio fade-out on final MP4
            dur_sec = max(3.0, (scenario.durationMs or 22000) / 1000.0)
            fade_st = max(0.0, dur_sec - 2.0)
            faded_path = TEMP_DIR / f"faded_{out_filename}"
            try:
                from modules.lyric_studio.config import FFMPEG_BIN
                f_res = subprocess.run(
                    [
                        FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                        "-i", str(out_path),
                        "-c:v", "copy",
                        "-af", f"afade=t=out:st={fade_st:.3f}:d=2.0",
                        "-c:a", "aac", "-b:a", "192k",
                        str(faded_path),
                    ],
                    capture_output=True,
                )
                if f_res.returncode == 0 and faded_path.exists():
                    faded_path.replace(out_path)
            except Exception:
                pass
            _update_job(
                job_id,
                status="done",
                progress=100.0,
                stage="Готово!",
                outputUrl=f"/media/renders/{out_filename}",
            )
        else:
            err_tail = "\n".join(last_lines[-8:]) or f"Remotion exited with code {ret}"
            _update_job(job_id, status="error", stage="Ошибка рендера", error=err_tail)
    except Exception as exc:
        _update_job(job_id, status="error", stage="Ошибка рендера", error=str(exc))
    finally:
        # Clean up temporary props file
        try:
            props_path.unlink(missing_ok=True)
        except Exception:
            pass
