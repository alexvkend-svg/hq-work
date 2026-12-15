import hashlib
import json
import os
import re
import secrets
import string
import time
import uuid
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/auth", tags=["auth"])

_broadcaster: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None


def set_auth_broadcaster(fn: Callable[[Dict[str, Any]], Awaitable[None]]) -> None:
    global _broadcaster
    _broadcaster = fn


async def _broadcast_event(event_type: str, data: Dict[str, Any]) -> None:
    if _broadcaster:
        try:
            await _broadcaster({"type": event_type, "data": data})
        except Exception:
            pass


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
    uname = normalize_tg_username(raw)
    if uname in OPERATOR_USERNAMES:
        return True
    row = db.fetchone(
        "SELECT role FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    return bool(row and (row.get("role") or "").lower() == "op")


def is_root_owner(raw: str) -> bool:
    return normalize_tg_username(raw) in OPERATOR_USERNAMES


class RevokeSubRequest(BaseModel):
    operator: str
    tg_username: str


class ForgotPasswordRequest(BaseModel):
    tg_username: str


class SessionPingRequest(BaseModel):
    user_id: str
    session_token: Optional[str] = ""


class OperatorResetPasswordRequest(BaseModel):
    operator: str
    user_id: Optional[str] = ""
    tg_username: Optional[str] = ""
    new_password: Optional[str] = ""


class OperatorSetPlanRequest(BaseModel):
    operator: str
    user_id: Optional[str] = ""
    tg_username: Optional[str] = ""
    tier: Optional[str] = None
    role: Optional[str] = None


class OperatorTargetRequest(BaseModel):
    operator: str
    user_id: Optional[str] = ""
    tg_username: Optional[str] = ""


class OperatorBanRequest(BaseModel):
    operator: str
    user_id: Optional[str] = ""
    tg_username: Optional[str] = ""
    banned: bool
    reason: Optional[str] = ""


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


def _generate_password(length: int = 10) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"
    raw = "".join(secrets.choice(alphabet) for _ in range(length))
    return f"obh-{raw[:4]}-{raw[4:8]}"


def parse_license_tier(key: str) -> str:
    clean = (key or "").strip().upper()
    if re.match(r"^HQW-TEAM-[A-Z0-9]{4}-[A-Z0-9]{4}$", clean):
        return "team"
    if re.match(r"^HQW-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$", clean) or clean == "HQW-PRO-DEMO":
        return "pro"
    if clean.startswith("HQW-"):
        return "pro"
    return "trial"


def _make_session_token(row: Dict[str, Any]) -> str:
    ver = int(row.get("session_version") or 1)
    return f"{row['id']}:v{ver}"


def _serialize_user(row: Dict[str, Any], include_admin_fields: bool = False) -> Dict[str, Any]:
    workspace = {}
    try:
        workspace = json.loads(row.get("workspace_json") or "{}")
    except Exception:
        workspace = {}
    uname = normalize_tg_username(row.get("tg_username") or row["email"])
    role_val = "op" if uname in OPERATOR_USERNAMES else (row.get("role") or "user").lower()
    is_op = role_val == "op"
    is_banned = bool(row.get("is_banned", 0)) and not is_root_owner(uname)
    last_seen = float(row.get("last_seen") or 0)
    online = (time.time() - last_seen) < 45.0 if last_seen > 0 else False

    out: Dict[str, Any] = {
        "id": row["id"],
        "email": row["email"],
        "tg_username": uname,
        "full_name": row["full_name"],
        "license_key": row.get("license_key") or "",
        "tier": "banned" if is_banned else (row.get("tier") or "trial"),
        "role": role_val,
        "is_operator": is_op,
        "is_banned": is_banned,
        "ban_reason": row.get("ban_reason") or "",
        "online": online,
        "last_seen": last_seen,
        "session_token": _make_session_token(row),
        "onboarding_done": bool(row.get("onboarding_done", 0)),
        "workspace": workspace,
        "created_at": row["created_at"],
    }
    if include_admin_fields:
        out["plain_password"] = row.get("plain_password") or ""
        out["session_version"] = int(row.get("session_version") or 1)
        out["raw_tier"] = (row.get("tier") or "trial").lower()
    return out


def _find_target_user(user_id: Optional[str], tg_username: Optional[str]) -> Optional[Dict[str, Any]]:
    if user_id and not user_id.startswith("tg:"):
        row = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
        if row:
            return row
    uname = normalize_tg_username(tg_username or (user_id[3:] if user_id and user_id.startswith("tg:") else ""))
    if uname:
        return db.fetchone(
            "SELECT * FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
            (uname, uname),
        )
    return None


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
    if not approved and not is_root_owner(uname):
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
    role = "op" if is_root_owner(uname) else "user"
    now = time.time()

    db.execute(
        """
        INSERT INTO users (
            id, email, tg_username, password_hash, plain_password, full_name,
            license_key, tier, role, is_banned, ban_reason, session_version, last_seen,
            onboarding_done, workspace_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 1, ?, 0, '{}', ?)
        """,
        (
            user_id,
            uname,
            uname,
            _hash_password(payload.password),
            payload.password,
            payload.full_name.strip() or uname,
            (payload.license_key or "").strip().upper(),
            tier,
            role,
            now,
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
        if bool(user.get("is_banned", 0)) and not is_root_owner(uname):
            reason = (user.get("ban_reason") or "").strip()
            msg = f"Аккаунт заблокирован: {reason}" if reason else "Аккаунт заблокирован владельцем"
            raise HTTPException(status_code=403, detail=msg)
        if (user.get("tier") or "").lower() == "revoked" and not is_root_owner(uname):
            raise HTTPException(status_code=403, detail="Подписка была отозвана оператором")
        now = time.time()
        db.execute(
            "UPDATE users SET last_seen = ?, plain_password = ? WHERE id = ?",
            (now, payload.password, user["id"]),
        )
        user = db.fetchone("SELECT * FROM users WHERE id = ?", (user["id"],))
        return {"ok": True, "user": _serialize_user(user), "cloud_synced": False}

    raise HTTPException(status_code=401, detail="Неверный юзернейм или пароль")


@router.post("/ping")
async def session_ping(payload: SessionPingRequest) -> Dict[str, Any]:
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (payload.user_id,))
    if not user:
        raise HTTPException(status_code=401, detail="Аккаунт не найден или был удалён")

    uname = normalize_tg_username(user.get("tg_username") or user["email"])
    if bool(user.get("is_banned", 0)) and not is_root_owner(uname):
        reason = (user.get("ban_reason") or "").strip()
        msg = f"Аккаунт заблокирован: {reason}" if reason else "Аккаунт заблокирован владельцем"
        raise HTTPException(status_code=403, detail=msg)
    if (user.get("tier") or "").lower() == "revoked" and not is_root_owner(uname):
        raise HTTPException(status_code=403, detail="Подписка была отозвана оператором")

    expected_token = _make_session_token(user)
    if payload.session_token and payload.session_token != expected_token:
        raise HTTPException(status_code=401, detail="Сессия принудительно завершена владельцем")

    now = time.time()
    db.execute("UPDATE users SET last_seen = ? WHERE id = ?", (now, user["id"]))
    user["last_seen"] = now
    return {"ok": True, "user": _serialize_user(user)}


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
        "UPDATE users SET onboarding_done = ?, workspace_json = ?, last_seen = ? WHERE id = ?",
        (1 if payload.onboarding_done else 0, json.dumps(payload.workspace), time.time(), payload.user_id),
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
async def get_user(user_id: str, session_token: Optional[str] = None) -> Dict[str, Any]:
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    uname = normalize_tg_username(user.get("tg_username") or user["email"])
    if bool(user.get("is_banned", 0)) and not is_root_owner(uname):
        reason = (user.get("ban_reason") or "").strip()
        msg = f"Аккаунт заблокирован: {reason}" if reason else "Аккаунт заблокирован владельцем"
        raise HTTPException(status_code=403, detail=msg)
    if (user.get("tier") or "").lower() == "revoked" and not is_root_owner(uname):
        raise HTTPException(status_code=403, detail="Подписка была отозвана оператором")
    if session_token and session_token != _make_session_token(user):
        raise HTTPException(status_code=401, detail="Сессия принудительно завершена владельцем")
    db.execute("UPDATE users SET last_seen = ? WHERE id = ?", (time.time(), user["id"]))
    user["last_seen"] = time.time()
    return {"ok": True, "user": _serialize_user(user)}


def _require_operator(operator: str) -> None:
    if not is_operator_username(operator):
        raise HTTPException(status_code=403, detail="Доступ только для владельцев (OWNER MENU)")


def _is_dummy_test_account(email: str, uname: str, full_name: str) -> bool:
    e = (email or "").lower()
    u = (uname or "").lower()
    n = (full_name or "").lower()
    if e.endswith("@hqwork.dev") or e.endswith("@hqwork.local") or u.endswith("@hqwork.dev") or u.endswith("@hqwork.local"):
        return True
    if n in ("v3 tester", "audio qa", "dev tester", "verify user"):
        return True
    if u.startswith("v3-") or u.startswith("qa-") or u.startswith("test-"):
        return True
    return False


def _read_bot_state_usernames() -> Dict[str, int]:
    state_file = Path(__file__).resolve().parent.parent.parent / "tg_bot" / "bot_state.json"
    out: Dict[str, int] = {}
    if state_file.exists():
        try:
            data = json.loads(state_file.read_text(encoding="utf-8"))
            for section in ("admins", "users"):
                for k, v in (data.get(section) or {}).items():
                    un = normalize_tg_username(str(k))
                    if un:
                        out[un] = int(v) if isinstance(v, int) else 0
        except Exception:
            pass
    return out


@router.get("/operator/accounts")
async def operator_list_accounts(operator: str = "", hide_test: bool = False) -> Dict[str, Any]:
    _require_operator(operator)
    rows = db.fetchall("SELECT * FROM users ORDER BY last_seen DESC, created_at DESC")
    approved_rows = db.fetchall(
        "SELECT tg_username, order_id, approved_by, approved_at FROM approved_tg_users ORDER BY approved_at DESC"
    )
    approved_set = {normalize_tg_username(r["tg_username"]) for r in approved_rows}
    bot_state_users = _read_bot_state_usernames()

    accounts = []
    seen_unames = set()
    now = time.time()
    for r in rows:
        uname = normalize_tg_username(r.get("tg_username") or r["email"])
        email_val = r.get("email") or uname
        full_name = r["full_name"] or uname
        is_test = _is_dummy_test_account(email_val, uname, full_name)
        if hide_test and is_test:
            continue
        tier = (r.get("tier") or "trial").lower()
        role_val = "op" if uname in OPERATOR_USERNAMES else (r.get("role") or "user").lower()
        is_op = role_val == "op"
        is_banned = bool(r.get("is_banned", 0)) and not is_root_owner(uname)
        last_seen = float(r.get("last_seen") or 0)
        seen_unames.add(uname)
        accounts.append(
            {
                "id": r["id"],
                "email": email_val,
                "tg_username": uname,
                "full_name": full_name,
                "tier": tier,
                "role": role_val,
                "is_operator": is_op,
                "is_root_owner": is_root_owner(uname),
                "is_banned": is_banned,
                "ban_reason": r.get("ban_reason") or "",
                "has_subscription": (not is_banned) and (uname in approved_set or is_op or tier in ("pro", "team")),
                "online": (now - last_seen) < 45.0 if last_seen > 0 else False,
                "last_seen": last_seen,
                "plain_password": r.get("plain_password") or "",
                "session_version": int(r.get("session_version") or 1),
                "registered": True,
                "is_test_account": is_test,
                "created_at": r["created_at"],
            }
        )

    extra_unames: list[tuple[str, str, float]] = []
    for ar in approved_rows:
        un = normalize_tg_username(ar["tg_username"])
        if un:
            extra_unames.append((un, "Одобрен в боте (TG)", float(ar.get("approved_at") or now)))
    for un in bot_state_users.keys():
        if un:
            extra_unames.append((un, "Пользователь Telegram-бота", now))
    for op_u in sorted(OPERATOR_USERNAMES):
        extra_unames.append((op_u, "Совладелец OBHOD SPACE", now))

    for uname, label, ts_val in extra_unames:
        if not uname or uname in seen_unames:
            continue
        seen_unames.add(uname)
        is_op = uname in OPERATOR_USERNAMES
        accounts.append(
            {
                "id": f"tg:{uname}",
                "email": uname,
                "tg_username": uname,
                "full_name": label,
                "tier": "pro",
                "role": "op" if is_op else "user",
                "is_operator": is_op,
                "is_root_owner": is_root_owner(uname),
                "is_banned": False,
                "ban_reason": "",
                "has_subscription": True,
                "online": False,
                "last_seen": 0,
                "plain_password": "",
                "session_version": 1,
                "registered": False,
                "is_test_account": False,
                "created_at": ts_val,
            }
        )

    accounts.sort(
        key=lambda a: (
            0 if a.get("online") else 1,
            1 if a.get("is_test_account") else 0,
            0 if a.get("is_root_owner") else 1,
            -(float(a.get("last_seen") or 0)),
            -(float(a.get("created_at") or 0)),
        )
    )
    return {"ok": True, "accounts": accounts}


@router.post("/operator/purge-test-accounts")
async def operator_purge_test_accounts(payload: OperatorTargetRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    rows = db.fetchall("SELECT id, email, tg_username, full_name FROM users")
    removed = 0
    for r in rows:
        if _is_dummy_test_account(r.get("email") or "", r.get("tg_username") or "", r.get("full_name") or ""):
            db.execute("DELETE FROM users WHERE id = ?", (r["id"],))
            removed += 1
    return {"ok": True, "removed": removed}


@router.get("/operator/user-weekly/{target_user_id}")
async def operator_user_weekly(target_user_id: str, operator: str = "") -> Dict[str, Any]:
    _require_operator(operator)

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
            "role": "op" if uname in OPERATOR_USERNAMES else "user",
            "is_operator": uname in OPERATOR_USERNAMES,
            "is_banned": False,
            "ban_reason": "",
            "online": False,
            "plain_password": "",
            "registered": False,
        }
        return {"ok": True, "account": account, "review": tracker_service.build_weekly_review()}

    user = db.fetchone("SELECT * FROM users WHERE id = ?", (target_user_id,))
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    return {
        "ok": True,
        "account": _serialize_user(user, include_admin_fields=True),
        "review": tracker_service.build_weekly_review(),
    }


@router.post("/operator/reset-password")
async def operator_reset_password(payload: OperatorResetPasswordRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    user = _find_target_user(payload.user_id, payload.tg_username)
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь ещё не зарегистрирован в приложении")

    new_pwd = (payload.new_password or "").strip() or _generate_password()
    if len(new_pwd) < 6:
        raise HTTPException(status_code=400, detail="Пароль должен быть не короче 6 символов")

    db.execute(
        "UPDATE users SET password_hash = ?, plain_password = ? WHERE id = ?",
        (_hash_password(new_pwd), new_pwd, user["id"]),
    )
    updated = db.fetchone("SELECT * FROM users WHERE id = ?", (user["id"],))
    return {
        "ok": True,
        "new_password": new_pwd,
        "account": _serialize_user(updated, include_admin_fields=True),
    }


@router.post("/operator/set-plan")
async def operator_set_plan(payload: OperatorSetPlanRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    uname = normalize_tg_username(payload.tg_username or (payload.user_id[3:] if payload.user_id and payload.user_id.startswith("tg:") else ""))
    user = _find_target_user(payload.user_id, payload.tg_username)

    if user:
        uname = normalize_tg_username(user.get("tg_username") or user["email"])

    if not uname:
        raise HTTPException(status_code=400, detail="Не указан пользователь")

    next_tier = (payload.tier or "").strip().lower() or None
    next_role = (payload.role or "").strip().lower() or None

    if next_tier and next_tier not in ("pro", "trial", "free", "team"):
        raise HTTPException(status_code=400, detail="Недопустимый тариф")
    if next_role and next_role not in ("op", "user"):
        raise HTTPException(status_code=400, detail="Недопустимая роль")
    if next_role == "user" and is_root_owner(uname):
        raise HTTPException(status_code=400, detail="Нельзя снять роль OP у главного владельца")

    if next_tier in ("pro", "team", "trial"):
        db.execute(
            "INSERT OR REPLACE INTO approved_tg_users (tg_username, order_id, approved_by, approved_at) VALUES (?, 'owner-menu', ?, ?)",
            (uname, normalize_tg_username(payload.operator), time.time()),
        )
    elif next_tier == "free":
        db.execute("DELETE FROM approved_tg_users WHERE tg_username = ?", (uname,))

    if user:
        fields = []
        vals = []
        if next_tier:
            fields.append("tier = ?")
            vals.append(next_tier)
        if next_role:
            fields.append("role = ?")
            vals.append(next_role)
        if fields:
            vals.append(user["id"])
            db.execute(f"UPDATE users SET {', '.join(fields)} WHERE id = ?", tuple(vals))
        updated = db.fetchone("SELECT * FROM users WHERE id = ?", (user["id"],))
        return {"ok": True, "account": _serialize_user(updated, include_admin_fields=True)}

    return {"ok": True, "tg_username": uname, "tier": next_tier or "free", "role": next_role or "user"}


@router.post("/operator/force-logout")
async def operator_force_logout(payload: OperatorTargetRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    user = _find_target_user(payload.user_id, payload.tg_username)
    if not user:
        raise HTTPException(status_code=404, detail="Аккаунт не найден в БД")

    uname = normalize_tg_username(user.get("tg_username") or user["email"])
    next_ver = int(user.get("session_version") or 1) + 1
    db.execute(
        "UPDATE users SET session_version = ?, last_seen = 0 WHERE id = ?",
        (next_ver, user["id"]),
    )
    await _broadcast_event(
        "auth:force_logout",
        {
            "user_id": user["id"],
            "tg_username": uname,
            "reason": "Сессия завершена владельцем (Force Logout)",
        },
    )
    updated = db.fetchone("SELECT * FROM users WHERE id = ?", (user["id"],))
    return {"ok": True, "session_version": next_ver, "account": _serialize_user(updated, include_admin_fields=True)}


@router.post("/operator/reset-account")
async def operator_reset_account(payload: OperatorTargetRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    user = _find_target_user(payload.user_id, payload.tg_username)
    if not user:
        raise HTTPException(status_code=404, detail="Аккаунт не найден в БД")

    uname = normalize_tg_username(user.get("tg_username") or user["email"])
    db.execute(
        "UPDATE users SET workspace_json = '{}', onboarding_done = 0 WHERE id = ?",
        (user["id"],),
    )
    # Clear local telemetry & caches associated with the workspace
    db.execute("DELETE FROM activity_logs")
    db.execute(
        "UPDATE warmer_stats SET videos_watched = 0, likes_sent = 0, double_likes = 0, reposts_sent = 0, shares_friends = 0, favorites_saved = 0, last_updated = ? WHERE id = 1",
        (time.time(),),
    )
    await _broadcast_event(
        "auth:account_reset",
        {"user_id": user["id"], "tg_username": uname},
    )
    updated = db.fetchone("SELECT * FROM users WHERE id = ?", (user["id"],))
    return {"ok": True, "account": _serialize_user(updated, include_admin_fields=True)}


@router.post("/operator/ban")
async def operator_ban_user(payload: OperatorBanRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    user = _find_target_user(payload.user_id, payload.tg_username)
    uname = normalize_tg_username(
        (user.get("tg_username") or user["email"]) if user else (payload.tg_username or "")
    )
    if not uname:
        raise HTTPException(status_code=400, detail="Не указан пользователь")
    if is_root_owner(uname) and payload.banned:
        raise HTTPException(status_code=400, detail="Нельзя забанить главного владельца")

    reason = (payload.reason or "").strip() if payload.banned else ""
    if payload.banned:
        db.execute("DELETE FROM approved_tg_users WHERE tg_username = ?", (uname,))

    if user:
        next_ver = int(user.get("session_version") or 1) + (1 if payload.banned else 0)
        db.execute(
            "UPDATE users SET is_banned = ?, ban_reason = ?, session_version = ?, last_seen = ? WHERE id = ?",
            (1 if payload.banned else 0, reason, next_ver, 0 if payload.banned else user.get("last_seen", 0), user["id"]),
        )
        if payload.banned:
            await _broadcast_event(
                "auth:force_logout",
                {
                    "user_id": user["id"],
                    "tg_username": uname,
                    "reason": f"Аккаунт заблокирован: {reason}" if reason else "Аккаунт заблокирован владельцем",
                },
            )
        updated = db.fetchone("SELECT * FROM users WHERE id = ?", (user["id"],))
        return {"ok": True, "account": _serialize_user(updated, include_admin_fields=True)}

    return {"ok": True, "tg_username": uname, "is_banned": payload.banned, "ban_reason": reason}


@router.post("/operator/revoke")
async def operator_revoke_subscription(payload: RevokeSubRequest) -> Dict[str, Any]:
    _require_operator(payload.operator)
    uname = normalize_tg_username(payload.tg_username)
    if not uname:
        raise HTTPException(status_code=400, detail="Некорректный юзернейм")
    if is_root_owner(uname):
        raise HTTPException(status_code=400, detail="Нельзя лишить подписки владельца")

    existing = db.fetchone(
        "SELECT id FROM users WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    db.execute("DELETE FROM approved_tg_users WHERE tg_username = ?", (uname,))
    db.execute(
        "UPDATE users SET tier = 'free', session_version = COALESCE(session_version, 1) + 1 WHERE lower(tg_username) = ? OR lower(email) = ?",
        (uname, uname),
    )
    if existing:
        await _broadcast_event(
            "auth:force_logout",
            {"user_id": existing["id"], "tg_username": uname, "reason": "Подписка снята владельцем"},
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
