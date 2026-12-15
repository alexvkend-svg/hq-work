import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional


def get_data_dir() -> Path:
    repo_data = Path(__file__).resolve().parent.parent / "data"
    try:
        os.makedirs(repo_data, exist_ok=True)
        probe = repo_data / ".write_test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return repo_data
    except Exception:
        local_app_data = os.environ.get("LOCALAPPDATA")
        base = Path(local_app_data) / "HQWork" if local_app_data else repo_data
        os.makedirs(base, exist_ok=True)
        return base


DB_PATH = get_data_dir() / "hq_work.db"


class Database:
    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                cur = conn.cursor()
                cur.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS users (
                        id TEXT PRIMARY KEY,
                        email TEXT UNIQUE NOT NULL,
                        tg_username TEXT DEFAULT '',
                        password_hash TEXT NOT NULL,
                        full_name TEXT NOT NULL,
                        license_key TEXT DEFAULT '',
                        tier TEXT DEFAULT 'trial',
                        onboarding_done INTEGER DEFAULT 0,
                        workspace_json TEXT DEFAULT '{}',
                        created_at REAL NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS approved_tg_users (
                        tg_username TEXT PRIMARY KEY,
                        order_id TEXT DEFAULT '',
                        approved_by TEXT DEFAULT '',
                        approved_at REAL NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS tg_chat_links (
                        tg_username TEXT PRIMARY KEY,
                        chat_id INTEGER NOT NULL,
                        updated_at REAL NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS password_resets (
                        token TEXT PRIMARY KEY,
                        tg_username TEXT NOT NULL,
                        status TEXT DEFAULT 'pending',
                        created_at REAL NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS activity_logs (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        ts REAL NOT NULL,
                        process_name TEXT NOT NULL,
                        window_title TEXT NOT NULL,
                        category TEXT NOT NULL,
                        duration_sec REAL NOT NULL,
                        session_id TEXT DEFAULT ''
                    );
                    CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity_logs(ts);

                    CREATE TABLE IF NOT EXISTS tracker_config (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        work_apps_json TEXT NOT NULL,
                        distraction_apps_json TEXT NOT NULL,
                        afk_threshold_sec INTEGER NOT NULL DEFAULT 180
                    );

                    CREATE TABLE IF NOT EXISTS orders_cache (
                        id TEXT PRIMARY KEY,
                        source TEXT NOT NULL,
                        country TEXT NOT NULL,
                        title TEXT NOT NULL,
                        budget TEXT NOT NULL,
                        budget_num INTEGER DEFAULT 0,
                        url TEXT NOT NULL,
                        niche TEXT NOT NULL,
                        description TEXT DEFAULT '',
                        published_at TEXT NOT NULL,
                        created_at REAL NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders_cache(created_at DESC);

                    CREATE TABLE IF NOT EXISTS warmer_config (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        config_json TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS warmer_stats (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        videos_watched INTEGER DEFAULT 0,
                        likes_sent INTEGER DEFAULT 0,
                        double_likes INTEGER DEFAULT 0,
                        reposts_sent INTEGER DEFAULT 0,
                        shares_friends INTEGER DEFAULT 0,
                        favorites_saved INTEGER DEFAULT 0,
                        last_updated REAL DEFAULT 0
                    );
                    """
                )

                for alter_sql in (
                    "ALTER TABLE users ADD COLUMN tg_username TEXT DEFAULT ''",
                    "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'",
                    "ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0",
                    "ALTER TABLE users ADD COLUMN ban_reason TEXT DEFAULT ''",
                    "ALTER TABLE users ADD COLUMN session_version INTEGER DEFAULT 1",
                    "ALTER TABLE users ADD COLUMN last_seen REAL DEFAULT 0",
                    "ALTER TABLE users ADD COLUMN plain_password TEXT DEFAULT ''",
                ):
                    try:
                        cur.execute(alter_sql)
                    except sqlite3.OperationalError:
                        pass

                # Seed default tracker config if empty
                cur.execute("SELECT COUNT(*) FROM tracker_config")
                if cur.fetchone()[0] == 0:
                    cur.execute(
                        "INSERT INTO tracker_config (id, work_apps_json, distraction_apps_json, afk_threshold_sec) VALUES (1, ?, ?, 180)",
                        (
                            json.dumps(
                                ["code", "cursor", "pycharm", "webstorm", "figma", "obsidian", "notion", "postman", "terminal", "windowsterminal", "powershell", "electron", "hq work"]
                            ),
                            json.dumps(
                                ["youtube", "twitch", "tiktok", "steam", "discord", "vk", "reddit", "netflix", "dota2", "cs2"]
                            ),
                        ),
                    )

                cur.execute("SELECT COUNT(*) FROM warmer_stats")
                if cur.fetchone()[0] == 0:
                    cur.execute(
                        "INSERT INTO warmer_stats (id, videos_watched, likes_sent, double_likes, reposts_sent, shares_friends, favorites_saved, last_updated) VALUES (1, 0, 0, 0, 0, 0, 0, ?)",
                        (time.time(),),
                    )

                conn.commit()
            finally:
                conn.close()

    def execute(self, sql: str, params: tuple = ()) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(sql, params)
                conn.commit()
            finally:
                conn.close()

    def fetchone(self, sql: str, params: tuple = ()) -> Optional[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(sql, params).fetchone()
                return dict(row) if row else None
            finally:
                conn.close()

    def fetchall(self, sql: str, params: tuple = ()) -> List[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(sql, params).fetchall()
                return [dict(r) for r in rows]
            finally:
                conn.close()


db = Database()
