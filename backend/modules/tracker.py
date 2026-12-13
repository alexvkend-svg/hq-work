import asyncio
import ctypes
import ctypes.wintypes
import datetime
import json
import os
import time
import uuid
from typing import Any, Callable, Coroutine, Dict, List, Optional

from fastapi import APIRouter
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/tracker", tags=["tracker"])


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]


def get_active_window_info() -> Dict[str, Any]:
    if os.name != "nt":
        return {"process": "unknown", "title": "Non-Windows", "idle_sec": 0.0}

    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32

    hwnd = user32.GetForegroundWindow()
    title = ""
    process_name = "unknown"

    if hwnd:
        length = user32.GetWindowTextLengthW(hwnd)
        if length > 0:
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value

        pid = ctypes.wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value:
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            h_proc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
            if h_proc:
                try:
                    exe_buf = ctypes.create_unicode_buffer(512)
                    size = ctypes.wintypes.DWORD(512)
                    if kernel32.QueryFullProcessImageNameW(h_proc, 0, exe_buf, ctypes.byref(size)):
                        process_name = os.path.basename(exe_buf.value).replace(".exe", "").lower()
                finally:
                    kernel32.CloseHandle(h_proc)

    lii = LASTINPUTINFO()
    lii.cbSize = ctypes.sizeof(LASTINPUTINFO)
    idle_sec = 0.0
    if user32.GetLastInputInfo(ctypes.byref(lii)):
        tick = kernel32.GetTickCount64() & 0xFFFFFFFF
        elapsed_ms = (tick - lii.dwTime) & 0xFFFFFFFF
        idle_sec = elapsed_ms / 1000.0

    return {"process": process_name or "unknown", "title": title or "", "idle_sec": round(idle_sec, 1)}


class TrackerConfigPayload(BaseModel):
    work_apps: List[str]
    distraction_apps: List[str]
    afk_threshold_sec: int = 180


class ActivityTrackerService:
    def __init__(self) -> None:
        self.running = False
        self.session_id = ""
        self.work_seconds = 0.0
        self.distraction_seconds = 0.0
        self.neutral_seconds = 0.0
        self.afk_seconds = 0.0
        self.current_window: Dict[str, Any] = {
            "process": "idle",
            "title": "Silent telemetry",
            "category": "neutral",
            "idle_sec": 0.0,
        }
        self._task: Optional[asyncio.Task] = None
        self._broadcaster: Optional[Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]] = None

    def set_broadcaster(self, fn: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]]) -> None:
        self._broadcaster = fn

    def get_config(self) -> Dict[str, Any]:
        row = db.fetchone("SELECT * FROM tracker_config WHERE id = 1")
        if not row:
            return {"work_apps": [], "distraction_apps": [], "afk_threshold_sec": 180}
        return {
            "work_apps": json.loads(row["work_apps_json"]),
            "distraction_apps": json.loads(row["distraction_apps_json"]),
            "afk_threshold_sec": row["afk_threshold_sec"],
        }

    def update_config(self, cfg: TrackerConfigPayload) -> Dict[str, Any]:
        db.execute(
            "UPDATE tracker_config SET work_apps_json = ?, distraction_apps_json = ?, afk_threshold_sec = ? WHERE id = 1",
            (
                json.dumps([w.strip().lower() for w in cfg.work_apps if w.strip()]),
                json.dumps([d.strip().lower() for d in cfg.distraction_apps if d.strip()]),
                max(30, cfg.afk_threshold_sec),
            ),
        )
        return self.get_config()

    def _classify(self, process_name: str, title: str, idle_sec: float, cfg: Dict[str, Any]) -> str:
        if idle_sec >= cfg["afk_threshold_sec"]:
            return "afk"
        haystack = f"{process_name} {title}".lower()
        for w in cfg["work_apps"]:
            if w and w in haystack:
                return "work"
        for d in cfg["distraction_apps"]:
            if d and d in haystack:
                return "distraction"
        return "neutral"

    def get_state(self) -> Dict[str, Any]:
        return {
            "running": self.running,
            "session_id": self.session_id,
            "work_seconds": int(self.work_seconds),
            "distraction_seconds": int(self.distraction_seconds),
            "neutral_seconds": int(self.neutral_seconds),
            "afk_seconds": int(self.afk_seconds),
            "current_window": self.current_window,
            "config": self.get_config(),
        }

    async def start(self) -> Dict[str, Any]:
        if self.running:
            return self.get_state()
        self.running = True
        if not self.session_id:
            self.session_id = str(uuid.uuid4())[:8]
        self._task = asyncio.create_task(self._loop())
        return self.get_state()

    async def pause(self) -> Dict[str, Any]:
        self.running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        return self.get_state()

    async def _loop(self) -> None:
        interval = 3.0
        persist_acc = 0.0
        last_proc = ""
        last_title = ""
        last_cat = "neutral"

        try:
            while self.running:
                cfg = self.get_config()
                info = await asyncio.to_thread(get_active_window_info)
                cat = self._classify(info["process"], info["title"], info["idle_sec"], cfg)

                self.current_window = {**info, "category": cat}
                if cat == "work":
                    self.work_seconds += interval
                elif cat == "distraction":
                    self.distraction_seconds += interval
                elif cat == "afk":
                    self.afk_seconds += interval
                else:
                    self.neutral_seconds += interval

                persist_acc += interval
                if persist_acc >= 9.0 or (info["process"] != last_proc and persist_acc >= 3.0):
                    db.execute(
                        "INSERT INTO activity_logs (ts, process_name, window_title, category, duration_sec, session_id) VALUES (?, ?, ?, ?, ?, ?)",
                        (time.time(), info["process"], info["title"][:160], cat, persist_acc, self.session_id),
                    )
                    persist_acc = 0.0

                last_proc = info["process"]
                last_title = info["title"]
                last_cat = cat
                await asyncio.sleep(interval)
        except asyncio.CancelledError:
            if persist_acc > 0:
                db.execute(
                    "INSERT INTO activity_logs (ts, process_name, window_title, category, duration_sec, session_id) VALUES (?, ?, ?, ?, ?, ?)",
                    (time.time(), last_proc or "unknown", last_title[:160], last_cat, persist_acc, self.session_id),
                )
            raise

    def build_weekly_review(self) -> Dict[str, Any]:
        now = time.time()
        cutoff_curr = now - 7 * 86400
        cutoff_prev = now - 14 * 86400

        rows = db.fetchall("SELECT * FROM activity_logs WHERE ts >= ? ORDER BY ts ASC", (cutoff_curr,))
        prev_rows = db.fetchall(
            "SELECT * FROM activity_logs WHERE ts >= ? AND ts < ?", (cutoff_prev, cutoff_curr)
        )

        work_sec = 0.0
        wasted_sec = 0.0
        afk_sec = 0.0
        neutral_sec = 0.0
        app_totals: Dict[str, Dict[str, Any]] = {}
        hourly_work = [0.0] * 24
        hourly_waste = [0.0] * 24
        daily_work = [0.0] * 7
        daily_waste = [0.0] * 7

        for r in rows:
            dur = float(r["duration_sec"])
            cat = r["category"]
            proc = r["process_name"]
            dt = datetime.datetime.fromtimestamp(r["ts"])
            hour = dt.hour
            wday = dt.weekday()  # 0=Mon..6=Sun

            if cat == "work":
                work_sec += dur
                hourly_work[hour] += dur
                daily_work[wday] += dur
            elif cat == "distraction":
                wasted_sec += dur
                hourly_waste[hour] += dur
                daily_waste[wday] += dur
            elif cat == "afk":
                afk_sec += dur
            else:
                neutral_sec += dur

            if proc not in app_totals:
                app_totals[proc] = {"process": proc, "category": cat, "seconds": 0.0}
            app_totals[proc]["seconds"] += dur

        total_active = work_sec + wasted_sec
        focus_score = round((work_sec / total_active) * 100) if total_active > 0 else 0

        # Previous week comparison
        prev_work = sum(float(r["duration_sec"]) for r in prev_rows if r["category"] == "work")
        prev_waste = sum(float(r["duration_sec"]) for r in prev_rows if r["category"] == "distraction")
        prev_total = prev_work + prev_waste
        prev_score = round((prev_work / prev_total) * 100) if prev_total > 0 else focus_score
        prev_week_delta = focus_score - prev_score

        apps_sorted = sorted(app_totals.values(), key=lambda x: x["seconds"], reverse=True)[:8]
        for a in apps_sorted:
            a["minutes"] = round(a["seconds"] / 60.0, 1)

        peak_hour = max(range(24), key=lambda h: hourly_work[h]) if any(hourly_work) else 10
        peak_window = f"{peak_hour:02d}:00 - {(peak_hour + 2) % 24:02d}:00"
        worst_waste_hour = max(range(24), key=lambda h: hourly_waste[h]) if any(hourly_waste) else None

        day_names = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
        daily_breakdown = [
            {
                "day": day_names[i],
                "work_hours": round(daily_work[i] / 3600.0, 2),
                "wasted_hours": round(daily_waste[i] / 3600.0, 2),
            }
            for i in range(7)
        ]

        # Honest verdict without fluff
        if total_active < 60:
            verdict = "Пока мало фоновой телеметрии — оставь HQ Work работать в фоне пару дней, и здесь появится честный разбор."
        elif focus_score >= 80:
            verdict = f"Сильная неделя: {focus_score}% времени ушло в реальную работу. Темп высокий, держи планку."
        elif focus_score >= 60:
            verdict = f"Нормальный рабочий ритм ({focus_score}%), но заметная доля времени утекает в отвлечения. Есть куда сжать потери."
        else:
            verdict = f"Просадка по фокусу ({focus_score}%). Отвлекающие приложения съедают слишком много ресурса — пора резать триггеры."

        weak_spots: List[str] = []
        top_waste_app = next((a for a in apps_sorted if a["category"] == "distraction"), None)
        if top_waste_app:
            weak_spots.append(
                f"Главный пожиратель времени — «{top_waste_app['process']}» ({top_waste_app['minutes']} мин за неделю)."
            )
        if worst_waste_hour is not None and hourly_waste[worst_waste_hour] > 60:
            weak_spots.append(
                f"Провал концентрации около {worst_waste_hour:02d}:00 — в этот час чаще всего открываются отвлечения."
            )
        if not weak_spots:
            weak_spots.append(f"Закрепи глубокие задачи в своё пиковое окно {peak_window} и минимизируй переключения.")

        now_dt = datetime.datetime.now()
        is_sunday_evening = now_dt.weekday() == 6 and now_dt.hour >= 18
        should_prompt = is_sunday_evening or (total_active >= 1800)

        return {
            "period": "Last 7 days",
            "work_hours": round(work_sec / 3600.0, 2),
            "wasted_hours": round(wasted_sec / 3600.0, 2),
            "afk_hours": round(afk_sec / 3600.0, 2),
            "neutral_hours": round(neutral_sec / 3600.0, 2),
            "focus_score": focus_score,
            "prev_week_delta": prev_week_delta,
            "peak_hours": peak_window,
            "verdict": verdict,
            "daily_breakdown": daily_breakdown,
            "top_apps": apps_sorted,
            "weak_spots": weak_spots,
            "recommendations": weak_spots,
            "should_prompt": should_prompt,
            "generated_at": now_dt.strftime("%Y-%m-%d %H:%M"),
        }


tracker_service = ActivityTrackerService()


@router.get("/state")
async def get_tracker_state() -> Dict[str, Any]:
    return tracker_service.get_state()


@router.post("/config")
async def set_tracker_config(payload: TrackerConfigPayload) -> Dict[str, Any]:
    cfg = tracker_service.update_config(payload)
    return {"ok": True, "config": cfg}


@router.get("/weekly-review")
async def get_weekly_review() -> Dict[str, Any]:
    return tracker_service.build_weekly_review()
