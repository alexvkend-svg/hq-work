import asyncio
import json
import os
import re
import urllib.parse
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from core.database import db, get_data_dir

router = APIRouter(prefix="/api/ai", tags=["ai"])

AI_KEYS_PATH = get_data_dir() / "ai_keys.json"
MCP_SERVERS_PATH = get_data_dir() / "mcp_servers.json"

DEFAULT_AI_KEYS: Dict[str, Any] = {
    "openai": {"apiKey": "", "model": "gpt-4o-mini"},
    "anthropic": {"apiKey": "", "model": "claude-3-5-sonnet-latest"},
    "gemini": {"apiKey": "", "model": "gemini-2.0-flash"},
    "openrouter": {"apiKey": "", "model": "openai/gpt-4o-mini"},
    "deepseek": {"apiKey": "", "model": "deepseek-chat"},
    "custom": {"endpoint": "", "apiKey": "", "model": ""},
}


def _load_json_file(path: Path, default: Any) -> Any:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def _save_json_file(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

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


class MCPServerPayload(BaseModel):
    name: str
    transport: str = "stdio"  # stdio | sse
    command: str = ""
    args: List[str] = []
    url: str = ""


@router.get("/keys")
async def get_ai_keys() -> Dict[str, Any]:
    saved = _load_json_file(AI_KEYS_PATH, {})
    merged = {k: {**v, **(saved.get(k) or {})} for k, v in DEFAULT_AI_KEYS.items()}
    return {"ok": True, "keys": merged}


@router.post("/keys")
async def save_ai_keys(payload: Dict[str, Any]) -> Dict[str, Any]:
    current = _load_json_file(AI_KEYS_PATH, DEFAULT_AI_KEYS)
    for k, v in (payload.get("keys") or payload).items():
        if k in DEFAULT_AI_KEYS and isinstance(v, dict):
            current[k] = {**DEFAULT_AI_KEYS[k], **v}
    _save_json_file(AI_KEYS_PATH, current)
    return {"ok": True, "keys": current}


@router.get("/mcp")
async def list_mcp_servers() -> Dict[str, Any]:
    servers = _load_json_file(MCP_SERVERS_PATH, [])
    return {"ok": True, "servers": servers}


@router.post("/mcp")
async def add_mcp_server(req: MCPServerPayload) -> Dict[str, Any]:
    servers = _load_json_file(MCP_SERVERS_PATH, [])
    item = {
        "id": str(uuid.uuid4())[:8],
        "name": req.name.strip() or "MCP Server",
        "transport": req.transport,
        "command": req.command.strip(),
        "args": req.args,
        "url": req.url.strip(),
        "tools": [],
    }
    servers.append(item)
    _save_json_file(MCP_SERVERS_PATH, servers)
    return {"ok": True, "server": item, "servers": servers}


@router.delete("/mcp/{server_id}")
async def delete_mcp_server(server_id: str) -> Dict[str, Any]:
    servers = [s for s in _load_json_file(MCP_SERVERS_PATH, []) if s.get("id") != server_id]
    _save_json_file(MCP_SERVERS_PATH, servers)
    return {"ok": True, "servers": servers}


@router.post("/mcp/{server_id}/tools")
async def probe_mcp_tools(server_id: str) -> Dict[str, Any]:
    servers = _load_json_file(MCP_SERVERS_PATH, [])
    srv = next((s for s in servers if s.get("id") == server_id), None)
    if not srv:
        raise HTTPException(status_code=404, detail="MCP server not found")

    tools: List[Dict[str, Any]] = []
    if srv.get("transport") == "stdio" and srv.get("command"):
        try:
            proc = await asyncio.create_subprocess_exec(
                srv["command"],
                *(srv.get("args") or []),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            init_req = json.dumps({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "hq-work", "version": "3.0"}},
            }) + "\n"
            list_req = json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}) + "\n"
            assert proc.stdin and proc.stdout
            proc.stdin.write((init_req + list_req).encode("utf-8"))
            await proc.stdin.drain()
            for _ in range(4):
                line = await asyncio.wait_for(proc.stdout.readline(), timeout=4.0)
                if not line:
                    break
                try:
                    msg = json.loads(line.decode("utf-8", errors="ignore"))
                    if msg.get("id") == 2 and "result" in msg:
                        tools = msg["result"].get("tools", [])
                        break
                except Exception:
                    continue
            proc.terminate()
        except Exception as exc:
            return {"ok": False, "error": str(exc)[:140], "tools": []}
    elif srv.get("url"):
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                r = await client.post(
                    srv["url"],
                    json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
                )
                if r.status_code == 200:
                    tools = (r.json().get("result") or {}).get("tools", [])
        except Exception as exc:
            return {"ok": False, "error": str(exc)[:140], "tools": []}

    for s in servers:
        if s.get("id") == server_id:
            s["tools"] = [{"name": t.get("name", ""), "description": t.get("description", "")} for t in tools]
    _save_json_file(MCP_SERVERS_PATH, servers)
    return {"ok": True, "tools": tools, "servers": servers}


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

    keys_store = _load_json_file(AI_KEYS_PATH, {})
    if not api_key and provider in keys_store and isinstance(keys_store[provider], dict):
        api_key = (keys_store[provider].get("apiKey") or "").strip()
        if not custom_model:
            custom_model = (keys_store[provider].get("model") or "").strip()

    if api_key and provider in ("openrouter", "openai", "gemini", "anthropic", "deepseek", "custom"):
        try:
            async with httpx.AsyncClient(timeout=28.0) as client:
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
                elif provider == "anthropic":
                    ant_model = custom_model or "claude-3-5-sonnet-latest"
                    r = await client.post(
                        "https://api.anthropic.com/v1/messages",
                        headers={
                            "x-api-key": api_key,
                            "anthropic-version": "2023-06-01",
                            "Content-Type": "application/json",
                        },
                        json={
                            "model": ant_model,
                            "max_tokens": 1024,
                            "system": sys_content,
                            "messages": [m for m in msgs if m["role"] != "system"],
                        },
                    )
                    r.raise_for_status()
                    reply = _validate_clean_reply(r.json()["content"][0]["text"])
                    return {"ok": True, "reply": reply, "provider": "anthropic", "model": ant_model}
                else:
                    endpoint_map = {
                        "openrouter": "https://openrouter.ai/api/v1/chat/completions",
                        "openai": "https://api.openai.com/v1/chat/completions",
                        "deepseek": "https://api.deepseek.com/chat/completions",
                        "custom": (keys_store.get("custom", {}).get("endpoint") or "").strip(),
                    }
                    url = endpoint_map.get(provider, "")
                    if url:
                        default_m = "deepseek-chat" if provider == "deepseek" else "gpt-4o-mini"
                        r = await client.post(
                            url,
                            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                            json={"model": custom_model or default_m, "messages": msgs},
                        )
                        r.raise_for_status()
                        reply = _validate_clean_reply(r.json()["choices"][0]["message"]["content"])
                        return {"ok": True, "reply": reply, "provider": provider, "model": custom_model or default_m}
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


@router.post("/chat/stream")
async def ai_chat_stream(req: AIChatRequest) -> StreamingResponse:
    """Chunked SSE streaming wrapper for responsive token-by-token UI output."""
    result = await ai_chat(req)
    text = result.get("reply", "")

    async def _gen():
        words = text.split(" ")
        for idx, w in enumerate(words):
            chunk = w if idx == 0 else f" {w}"
            yield f"data: {json.dumps({'delta': chunk, 'provider': result.get('provider', '')}, ensure_ascii=False)}\n\n"
            await asyncio.sleep(0.015)
        yield f"data: {json.dumps({'done': True, 'provider': result.get('provider', '')})}\n\n"

    return StreamingResponse(_gen(), media_type="text/event-stream")
