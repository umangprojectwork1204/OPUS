"""Minimal local-LLM client (Ollama). Optional: everything has a deterministic fallback."""

import json

import httpx

from .config import get_settings


class LlmUnavailable(RuntimeError):
    pass


def enabled() -> bool:
    return get_settings().llm_provider == "ollama"


def chat(system: str, user: str, schema: dict | None = None, client: httpx.Client | None = None) -> str:
    s = get_settings()
    if not enabled():
        raise LlmUnavailable("LLM provider disabled")
    body = {"model": s.ollama_model, "stream": False, "options": {"temperature": 0},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    if schema:
        body["format"] = schema
    try:
        c = client or httpx.Client(timeout=s.llm_timeout_seconds)
        r = c.post(f"{s.ollama_url.rstrip('/')}/api/chat", json=body)
        r.raise_for_status()
        return r.json()["message"]["content"]
    except (httpx.HTTPError, KeyError, json.JSONDecodeError) as e:
        raise LlmUnavailable(str(e)) from e
