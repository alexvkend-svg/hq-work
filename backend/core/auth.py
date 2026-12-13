import hashlib
import json
import os
import re
import time
import uuid
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthRegisterRequest(BaseModel):
    email: str
    password: str
    full_name: str
    license_key: Optional[str] = ""


class AuthLoginRequest(BaseModel):
    email: str
    password: str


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
    return {
        "id": row["id"],
        "email": row["email"],
        "full_name": row["full_name"],
        "license_key": row.get("license_key") or "",
        "tier": row.get("tier") or "trial",
        "onboarding_done": bool(row.get("onboarding_done", 0)),
        "workspace": workspace,
        "created_at": row["created_at"],
    }


@router.post("/register")
async def register(payload: AuthRegisterRequest) -> Dict[str, Any]:
    email = payload.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Invalid email address")
    if len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    existing = db.fetchone("SELECT * FROM users WHERE email = ?", (email,))
    if existing:
        raise HTTPException(status_code=409, detail="Account with this email already exists")

    supa_res = await _try_supabase_auth("register", email, payload.password)
    user_id = (supa_res or {}).get("user", {}).get("id") or str(uuid.uuid4())
    tier = parse_license_tier(payload.license_key or "")
    now = time.time()

    db.execute(
        """
        INSERT INTO users (id, email, password_hash, full_name, license_key, tier, onboarding_done, workspace_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, '{}', ?)
        """,
        (
            user_id,
            email,
            _hash_password(payload.password),
            payload.full_name.strip() or email.split("@")[0],
            (payload.license_key or "").strip().upper(),
            tier,
            now,
        ),
    )
    user = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    return {"ok": True, "user": _serialize_user(user), "cloud_synced": supa_res is not None}


@router.post("/login")
async def login(payload: AuthLoginRequest) -> Dict[str, Any]:
    email = payload.email.strip().lower()
    user = db.fetchone("SELECT * FROM users WHERE email = ?", (email,))
    supa_res = await _try_supabase_auth("login", email, payload.password)

    if user:
        if user["password_hash"] != _hash_password(payload.password) and supa_res is None:
            raise HTTPException(status_code=401, detail="Invalid email or password")
        return {"ok": True, "user": _serialize_user(user), "cloud_synced": supa_res is not None}

    if supa_res and supa_res.get("user"):
        uid = supa_res["user"]["id"]
        now = time.time()
        db.execute(
            """
            INSERT INTO users (id, email, password_hash, full_name, license_key, tier, onboarding_done, workspace_json, created_at)
            VALUES (?, ?, ?, ?, '', 'trial', 0, '{}', ?)
            """,
            (uid, email, _hash_password(payload.password), email.split("@")[0], now),
        )
        created = db.fetchone("SELECT * FROM users WHERE id = ?", (uid,))
        return {"ok": True, "user": _serialize_user(created), "cloud_synced": True}

    raise HTTPException(status_code=401, detail="Invalid email or password")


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
    return {"ok": True, "user": _serialize_user(user)}
