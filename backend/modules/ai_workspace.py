import asyncio
import re
import urllib.parse
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.database import db

router = APIRouter(prefix="/api/ai", tags=["ai"])

CJK_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf]")
STRICT_LANG_SYSTEM = (
    "Отвечай строго на том же языке, на котором написал пользователь (русский или английский). "
    "КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО использовать китайские иероглифы (CJK). "
    "Пиши чётко, по делу, без воды и пустых вступлений."
)

db.execute(
    """
    CREATE TABLE IF NOT EXISTS ai_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        provider TEXT DEFAULT 'free',
        api_key TEXT DEFAULT '',
        model TEXT DEFAULT 'gemini',
        ollama_url TEXT DEFAULT 'http://127.0.0.1:11434'
    )
    """
)
if not db.fetchone("SELECT id FROM ai_config WHERE id = 1"):
    db.execute(
        "INSERT INTO ai_config (id, provider, api_key, model, ollama_url) VALUES (1, 'free', '', 'gemini', 'http://127.0.0.1:11434')"
    )
else:
    db.execute(
        "UPDATE ai_config SET provider = 'free', model = 'gemini' WHERE id = 1 AND (api_key IS NULL OR api_key = '') AND provider != 'ollama'"
    )


class AIConfigPayload(BaseModel):
    provider: str = "free"
    api_key: str = ""
    model: str = "gemini"
    ollama_url: str = "http://127.0.0.1:11434"


class ChatMessage(BaseModel):
    role: str
    content: str


class AIChatRequest(BaseModel):
    messages: List[ChatMessage]
    system_prompt: Optional[str] = None
    model_preset: Optional[str] = "gemini"  # gemini | gpt4o | deepseek | claude
    provider: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None


PRESET_ROUTES = {
    "gemini": [
        ("g4f", "DuckDuckGo", "tinfoil/gemma4-31b"),
        ("pollinations", "openai-fast", "openai-fast"),
        ("g4f", "DuckDuckGo", "gpt-5.4-mini"),
        ("g4f", "LLM7", "default"),
    ],
    "gpt4o": [
        ("g4f", "DuckDuckGo", "gpt-5.4-mini"),
        ("pollinations", "openai-fast", "openai-fast"),
        ("g4f", "DuckDuckGo", "mistral-small-2603"),
        ("g4f", "LLM7", "default"),
    ],
    "gpt-4o": [
        ("g4f", "DuckDuckGo", "gpt-5.4-mini"),
        ("pollinations", "openai-fast", "openai-fast"),
        ("g4f", "DuckDuckGo", "mistral-small-2603"),
        ("g4f", "LLM7", "default"),
    ],
    "deepseek": [
        ("g4f", "DuckDuckGo", "tinfoil/gpt-oss-120b"),
        ("g4f", "DuckDuckGo", "mistral-small-2603"),
        ("pollinations", "openai-fast", "openai-fast"),
        ("g4f", "LLM7", "default"),
    ],
    "claude": [
        ("g4f", "DuckDuckGo", "claude-haiku-5-5"),
        ("g4f", "DuckDuckGo", "claude-sonnet-5-5"),
        ("pollinations", "openai-fast", "openai-fast"),
        ("g4f", "LLM7", "default"),
    ],
}


def _validate_clean_reply(text: str) -> str:
    clean = (text or "").strip()
    if not clean:
        raise RuntimeError("Empty reply")
    if CJK_RE.search(clean):
        raise RuntimeError("Reply contained banned CJK characters")
    return clean


def get_ai_config() -> Dict[str, Any]:
    row = db.fetchone("SELECT * FROM ai_config WHERE id = 1")
    return row or {
        "provider": "free",
        "api_key": "",
        "model": "gemini",
        "ollama_url": "http://127.0.0.1:11434",
    }


async def _call_pollinations_openai(msgs: List[Dict[str, str]], model_name: str) -> str:
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        r = await client.post(
            "https://text.pollinations.ai/openai",
            headers={"Content-Type": "application/json", "User-Agent": "HQWork/2.4"},
            json={"model": model_name, "messages": msgs},
        )
        r.raise_for_status()
        data = r.json()
        return _validate_clean_reply(data.get("choices", [{}])[0].get("message", {}).get("content", ""))


async def _call_pollinations_simple(msgs: List[Dict[str, str]], model_name: str) -> str:
    prompt_parts = [f"{m['role']}: {m['content']}" for m in msgs[-6:]]
    prompt = "\n".join(prompt_parts)
    encoded = urllib.parse.quote(prompt[:1600], safe="")
    url = f"https://text.pollinations.ai/{encoded}?model={urllib.parse.quote(model_name)}"
    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
        r = await client.get(url, headers={"User-Agent": "HQWork/2.4"})
        r.raise_for_status()
        txt = r.text.strip()
        if "<html" in txt.lower()[:120]:
            raise RuntimeError("Invalid Pollinations text response")
        return _validate_clean_reply(txt)


async def _call_g4f_provider(msgs: List[Dict[str, str]], provider_name: str, model: str = "") -> str:
    from g4f import Provider  # type: ignore
    from g4f.client import AsyncClient  # type: ignore

    prov = getattr(Provider, provider_name, None)
    if prov is None:
        raise RuntimeError(f"Provider {provider_name} not available")
    client = AsyncClient(provider=prov)
    resp = await asyncio.wait_for(
        client.chat.completions.create(model=model, messages=msgs),
        timeout=12.0,
    )
    content = resp.choices[0].message.content
    if not isinstance(content, str):
        raise RuntimeError(f"Non-text reply from {provider_name}")
    return _validate_clean_reply(content)


@router.get("/config")
async def read_ai_config() -> Dict[str, Any]:
    return get_ai_config()


@router.post("/config")
async def save_ai_config(payload: AIConfigPayload) -> Dict[str, Any]:
    db.execute(
        "UPDATE ai_config SET provider = ?, api_key = ?, model = ?, ollama_url = ? WHERE id = 1",
        (payload.provider, payload.api_key.strip(), payload.model.strip(), payload.ollama_url.strip()),
    )
    return {"ok": True, "config": get_ai_config()}


@router.post("/chat")
async def ai_chat(req: AIChatRequest) -> Dict[str, Any]:
    cfg = get_ai_config()
    preset = (req.model_preset or "gemini").lower()
    raw_provider = req.provider if req.provider is not None else cfg.get("provider", "free")
    provider = (raw_provider or "free").strip().lower()
    api_key = (req.api_key if req.api_key is not None else cfg.get("api_key", "")).strip()
    custom_model = (req.model or cfg.get("model", "")).strip()
    ollama_url = cfg.get("ollama_url", "http://127.0.0.1:11434").rstrip("/")

    sys_content = f"{STRICT_LANG_SYSTEM} {req.system_prompt or ''}".strip()
    msgs: List[Dict[str, str]] = [{"role": "system", "content": sys_content}]
    for m in req.messages:
        msgs.append({"role": m.role, "content": m.content})

    if provider == "ollama":
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                r = await client.post(
                    f"{ollama_url}/api/chat",
                    json={"model": custom_model or "llama3.1", "messages": msgs, "stream": False},
                )
                r.raise_for_status()
                reply = _validate_clean_reply(r.json().get("message", {}).get("content", ""))
                return {"ok": True, "reply": reply, "provider": "ollama", "model": custom_model or "llama3.1"}
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Ollama error: {str(exc)[:120]}")

    if api_key and provider in ("openrouter", "openai", "gemini"):
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                if provider == "gemini":
                    gem_model = custom_model or "gemini-2.0-flash"
                    contents = [
                        {"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                        for m in msgs
                    ]
                    r = await client.post(
                        f"https://generativelanguage.googleapis.com/v1beta/models/{gem_model}:generateContent?key={api_key}",
                        json={"contents": contents},
                    )
                    r.raise_for_status()
                    reply = _validate_clean_reply(r.json()["candidates"][0]["content"]["parts"][0]["text"])
                    return {"ok": True, "reply": reply, "provider": "gemini", "model": gem_model}
                else:
                    url = (
                        "https://openrouter.ai/api/v1/chat/completions"
                        if provider == "openrouter"
                        else "https://api.openai.com/v1/chat/completions"
                    )
                    r = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                        json={"model": custom_model or "openai/gpt-4o-mini", "messages": msgs},
                    )
                    r.raise_for_status()
                    reply = _validate_clean_reply(r.json()["choices"][0]["message"]["content"])
                    return {"ok": True, "reply": reply, "provider": provider, "model": custom_model}
        except Exception:
            pass

    routes = PRESET_ROUTES.get(preset, PRESET_ROUTES["gpt4o"])
    errors: List[str] = []

    for kind, prov_name, m_name in routes:
        try:
            if kind == "pollinations":
                reply = await _call_pollinations_openai(msgs, m_name)
                return {"ok": True, "reply": reply, "provider": f"pollinations:{m_name}", "model": preset}
            else:
                reply = await _call_g4f_provider(msgs, prov_name, m_name)
                return {"ok": True, "reply": reply, "provider": f"{prov_name}:{m_name}", "model": preset}
        except Exception as exc:
            errors.append(f"{prov_name}({m_name}): {str(exc)[:55]}")

    raise HTTPException(status_code=502, detail="AI временно недоступен: " + " | ".join(errors))
