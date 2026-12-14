import hashlib
import json
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthRegisterRequest(BaseModel):
    tg_username: Optional[str] = None
    email: Optional[str] = None
    password: str
    full_name: str
    license_key: Optional[str] = ""


class AuthLoginRequest(BaseModel):
    tg_username: Optional[str] = None
    email: Optional[str] = None
    password: str


class ApproveTgRequest(BaseModel):
    tg_username: str
    order_id: Optional[str] = ""
    approved_by: Optional[str] = ""


OPERATOR_USERNAMES = {"jesplo", "sizhqa"}


def normalize_tg_username(raw: str) -> str:
    return (raw or "").strip().lstrip("@").lower()


def is_operator_username(raw: str) -> bool:
    return normalize_tg_username(raw) in OPERATOR_USERNAMES


class RevokeSubRequest(BaseModel):
    operator: str
    tg_username: str


class ForgotPasswordRequest(BaseModel):
    tg_username: str


def _read_tg_bot_token() -> str:
    env_tok = os.environ.get("BOT_TOKEN", "").strip()
    if env_tok:
        return env_tok
    tg_env = Path(__file__).resolve().parent.parent.parent / "tg_bot" / ".env"
    if tg_env.exists():
        for line in tg_env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("BOT_TOKEN="):
                return line.split("=", 1)[1].strip()
    return ""


def _lookup_tg_chat_id(uname: str) -> Optional[int]:
    row = db.fetchone("SELECT chat_id FROM tg_chat_links WHERE tg_username = ?", (uname,))
    if row and row.get("chat_id"):
        return int(row["chat_id"])
    state_file = Path(__file__).resolve().parent.parent.parent / "tg_bot" / "bot_state.json"
    if state_file.exists():
        try:
            data = json.loads(state_file.read_text(encoding="utf-8"))
            for section in ("users", "admins"):
                cid = (data.get(section) or {}).get(uname)
                if isinstance(cid, int):
                    return cid
        except Exception:
            pass
    return None


class LicenseActivateRequest(BaseModel):
    user_id: str
    license_key: str


class WorkspaceSaveRequest(BaseModel):
    user_id: str
    onboarding_done: bool = True
    workspace: Dict[str, Any]


def _hash_password(password: str) -> str:
    salt = "hq-work-commercial-v1"
    return hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()


def parse_license_tier(key: str) -> str:
    clean = (key or "").strip().upper()
    if re.match(r"^HQW-TEAM-[A-Z0-9]{4}-[A-Z0-9]{4}$", clean):
        return "team"
    if re.match(r"^HQW-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$", clean) or clean == "HQW-PRO-DEMO":
        return "pro"
    if clean.startswith("HQW-"):
        return "pro"
    return "trial"


async def _try_supabase_auth(action: str, email: str, password: str) -> Optional[Dict[str, Any]]:
    supa_url = os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL")
    supa_key = os.environ.get("SUPABASE_ANON_KEY") or os.environ.get("VITE_SUPABASE_ANON_KEY")
    if not supa_url or not supa_key:
        return None
    endpoint = (
        f"{supa_url.rstrip('/')}/auth/v1/signup"
        if action == "register"
        else f"{supa_url.rstrip('/')}/auth/v1/token?grant_type=password"
    )
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(
                endpoint,
                headers={"apikey": supa_key, "Content-Type": "application/json"},
                json={"email": email, "password": password},
            )
            if resp.status_code in (200, 201):
                return resp.json()
    except Exception:
        return None
    return None


def _serialize_user(row: Dict[str, Any]) -> Dict[str, Any]:
    workspace = {}
    try:
        workspace = json.loads(row.get("workspace_json") or "{}")
    except Exception:
        workspace = {}
    uname = normalize_tg_username(row.get("tg_username") or row["email"])
    return {
        "id": row["id"],
        "email": row["email"],
        "tg_username": uname,
        "full_name": row["full_name"],
        "license_key": row.get("license_key") or "",
        "tier": row.get("tier") or "trial",
        "is_operator": uname in OPERATOR_USERNAMES,
        "onboarding_done": bool(row.get("onboarding_done", 0)),
        "workspace": workspace,
        "created_at": row["created_at"],
    }


@router.post("/approve-tg")
async def approve_tg_user(payload: ApproveTgRequest) -> Dict[str, Any]:
    uname = normalize_tg_username(payload.tg_username)
    if not uname or len(uname) < 3 or " " in uname:
        raise HTTPException(status_code=400, detail="Некорректный юзернейм Telegram")
    now = time.time()
    db.execute(
        """
        INSERT OR REPLACE INTO approved_tg_users (tg_username, order_id, approved_by, approved_at)
        VALUES (?, ?, ?, ?)
        """,
        (uname, (payload.order_id or "").strip(), (payload.approved_by or "").strip(), now),
    )
    return {"ok": True, "tg_username": uname}


@router.post("/register")
async def register(payload: AuthRegisterRequest) -> Dict[str, Any]:
    raw_ident = payload.tg_username or payload.email or ""
    uname = normalize_tg_username(raw_ident)
    if not uname or len(uname) < 3 or " " in uname:
        raise HTTPException(status_code=400, detail="Введите корректный юзернейм Telegram (без пробелов)")
    if len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Пароль должен быть не короче 6 символов")

    approved = db.fetchone("SELECT * FROM approved_tg_users WHERE tg_username = ?", (uname,))
    if not approved and not is_operator_username(uname):
        raise HTTPException(status_code=403, detail="Упс! Кажется ваш ЮЗ не найден 😢")

    existing = db.fetchone(
        "SELECT * FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    if existing:
        raise HTTPException(status_code=409, detail="Аккаунт с этим юзернеймом уже зарегистрирован")

    user_id = str(uuid.uuid4())
    tier = parse_license_tier(payload.license_key or "")
    if tier == "trial" and not (payload.license_key or "").strip():
        tier = "pro"
    now = time.time()

    db.execute(
        """
        INSERT INTO users (id, email, tg_username, password_hash, full_name, license_key, tier, onboarding_done, workspace_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, '{}', ?)
        """,
        (
            user_id,
            uname,
            uname,
            _hash_password(payload.password),
            payload.full_name.strip() or uname,
            (payload.license_key or "").strip().upper(),
            tier,
            now,
        ),
    )
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    return {"ok": True, "user": _serialize_user(user), "cloud_synced": False}


@router.post("/login")
async def login(payload: AuthLoginRequest) -> Dict[str, Any]:
    raw_ident = payload.tg_username or payload.email or ""
    uname = normalize_tg_username(raw_ident)
    if not uname:
        raise HTTPException(status_code=400, detail="Введите юзернейм Telegram")

    user = db.fetchone(
        "SELECT * FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    if user:
        if user["password_hash"] != _hash_password(payload.password):
            raise HTTPException(status_code=401, detail="Неверный юзернейм или пароль")
        if (user.get("tier") or "").lower() == "revoked" and not is_operator_username(uname):
            raise HTTPException(status_code=403, detail="Подписка была отозвана оператором")
        return {"ok": True, "user": _serialize_user(user), "cloud_synced": False}

    raise HTTPException(status_code=401, detail="Неверный юзернейм или пароль")


@router.post("/license")
async def activate_license(payload: LicenseActivateRequest) -> Dict[str, Any]:
    tier = parse_license_tier(payload.license_key)
    if tier == "trial" and payload.license_key.strip():
        raise HTTPException(status_code=400, detail="Invalid license key format (expected HQW-PRO-XXXX-XXXX)")
    db.execute(
        "UPDATE users SET license_key = ?, tier = ? WHERE id = ?",
        (payload.license_key.strip().upper(), tier, payload.user_id),
    )
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (payload.user_id,))
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True, "user": _serialize_user(user)}


@router.post("/workspace")
async def save_workspace(payload: WorkspaceSaveRequest) -> Dict[str, Any]:
    db.execute(
        "UPDATE users SET onboarding_done = ?, workspace_json = ? WHERE id = ?",
        (1 if payload.onboarding_done else 0, json.dumps(payload.workspace), payload.user_id),
    )
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (payload.user_id,))
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True, "user": _serialize_user(user)}


@router.get("/me")
async def get_me(user_id: Optional[str] = None) -> Dict[str, Any]:
    if user_id:
        user = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    else:
        user = db.fetchone("SELECT * FROM users ORDER BY created_at DESC LIMIT 1")
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True, "user": _serialize_user(user)}


@router.get("/user/{user_id}")
async def get_user(user_id: str) -> Dict[str, Any]:
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    uname = normalize_tg_username(user.get("tg_username") or user["email"])
    if (user.get("tier") or "").lower() == "revoked" and not is_operator_username(uname):
        raise HTTPException(status_code=403, detail="Подписка была отозвана оператором")
    return {"ok": True, "user": _serialize_user(user)}


@router.get("/operator/accounts")
async def operator_list_accounts(operator: str = "") -> Dict[str, Any]:
    if not is_operator_username(operator):
        raise HTTPException(status_code=403, detail="Доступ только для операторов (@jesplo, @sizhqa)")
    rows = db.fetchall(
        "SELECT id, email, tg_username, full_name, tier, created_at FROM users ORDER BY created_at DESC"
    )
    approved_rows = db.fetchall(
        "SELECT tg_username, order_id, approved_by, approved_at FROM approved_tg_users ORDER BY approved_at DESC"
    )
    approved_set = {normalize_tg_username(r["tg_username"]) for r in approved_rows}

    accounts = []
    seen_unames = set()
    for r in rows:
        uname = normalize_tg_username(r.get("tg_username") or r["email"])
        tier = (r.get("tier") or "trial").lower()
        if tier == "revoked":
            continue
        seen_unames.add(uname)
        accounts.append(
            {
                "id": r["id"],
                "tg_username": uname,
                "full_name": r["full_name"],
                "tier": tier,
                "is_operator": uname in OPERATOR_USERNAMES,
                "has_subscription": uname in approved_set or uname in OPERATOR_USERNAMES or tier in ("pro", "team"),
                "created_at": r["created_at"],
            }
        )

    for ar in approved_rows:
        uname = normalize_tg_username(ar["tg_username"])
        if not uname or uname in seen_unames:
            continue
        seen_unames.add(uname)
        accounts.append(
            {
                "id": f"tg:{uname}",
                "tg_username": uname,
                "full_name": "Одобрен в боте (TG)",
                "tier": "pro",
                "is_operator": uname in OPERATOR_USERNAMES,
                "has_subscription": True,
                "created_at": ar.get("approved_at") or 0,
            }
        )

    accounts.sort(key=lambda a: a.get("created_at") or 0, reverse=True)
    return {"ok": True, "accounts": accounts}


@router.get("/operator/user-weekly/{target_user_id}")
async def operator_user_weekly(target_user_id: str, operator: str = "") -> Dict[str, Any]:
    if not is_operator_username(operator):
        raise HTTPException(status_code=403, detail="Доступ только для операторов")

    from modules.tracker import tracker_service

    if target_user_id.startswith("tg:"):
        uname = normalize_tg_username(target_user_id[3:])
        approved = db.fetchone("SELECT * FROM approved_tg_users WHERE tg_username = ?", (uname,))
        if not approved:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        account = {
            "id": target_user_id,
            "email": uname,
            "tg_username": uname,
            "full_name": "Одобрен в боте (TG)",
            "tier": "pro",
            "is_operator": uname in OPERATOR_USERNAMES,
        }
        return {"ok": True, "account": account, "review": tracker_service.build_weekly_review()}

    user = db.fetchone("SELECT * FROM users WHERE id = ?", (target_user_id,))
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    return {
        "ok": True,
        "account": _serialize_user(user),
        "review": tracker_service.build_weekly_review(),
    }


@router.post("/operator/revoke")
async def operator_revoke_subscription(payload: RevokeSubRequest) -> Dict[str, Any]:
    if not is_operator_username(payload.operator):
        raise HTTPException(status_code=403, detail="Доступ только для операторов")
    uname = normalize_tg_username(payload.tg_username)
    if not uname:
        raise HTTPException(status_code=400, detail="Некорректный юзернейм")
    if is_operator_username(uname):
        raise HTTPException(status_code=400, detail="Нельзя лишить подписки оператора")

    db.execute("DELETE FROM approved_tg_users WHERE tg_username = ?", (uname,))
    db.execute(
        "DELETE FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    return {"ok": True, "revoked": uname}


@router.post("/forgot-password")
async def forgot_password(payload: ForgotPasswordRequest) -> Dict[str, Any]:
    uname = normalize_tg_username(payload.tg_username)
    if not uname or len(uname) < 3 or " " in uname:
        raise HTTPException(status_code=400, detail="Введите корректный юзернейм Telegram")

    user = db.fetchone(
        "SELECT * FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    if not user:
        raise HTTPException(status_code=404, detail="Аккаунт с таким юзернеймом не найден")

    chat_id = _lookup_tg_chat_id(uname)
    if not chat_id:
        raise HTTPException(
            status_code=400,
            detail="Сначала напишите /start боту @obhodpaybot в Telegram, чтобы получать уведомления",
        )

    bot_token = _read_tg_bot_token()
    if not bot_token:
        raise HTTPException(status_code=500, detail="BOT_TOKEN не настроен")

    token = uuid.uuid4().hex[:12]
    db.execute(
        "INSERT OR REPLACE INTO password_resets (token, tg_username, status, created_at) VALUES (?, ?, 'pending', ?)",
        (token, uname, time.time()),
    )

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.post(
                f"https://api.telegram.org/bot{bot_token}/sendMessage",
                json={
                    "chat_id": chat_id,
                    "text": (
                        f"🔐 Вы забыли пароль от аккаунта @{uname} в OBHOD SPACE?\n"
                        f"Нажмите кнопку ниже, чтобы задать новый пароль:"
                    ),
                    "reply_markup": {
                        "inline_keyboard": [
                            [{"text": "🔑 Изменить пароль", "callback_data": f"pwdreset:{token}"}]
                        ]
                    },
                },
            )
            r.raise_for_status()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Не удалось отправить уведомление в Telegram: {str(exc)[:80]}")

    return {"ok": True, "message": "Уведомление отправлено в Telegram (@obhodpaybot)"}
