"""OpenAI-compatible chat client. Uses /v1/chat/completions with response_format=json_object.

Falls back gracefully when no API key is set — callers should check `is_active()`.
"""
from __future__ import annotations

import json
import logging
from typing import Any

import httpx

from app.config import get_settings

logger = logging.getLogger("nyayasetu.llm")


class LlmError(RuntimeError):
    pass


def is_active() -> bool:
    return get_settings().llm_active


def chat_json(system: str, user: str, *, temperature: float | None = None) -> dict[str, Any]:
    """Send one chat request, expect a JSON object back. Raises LlmError on
    transport / parsing failure so callers can fall back."""
    settings = get_settings()
    if not settings.llm_active:
        raise LlmError("LLM not configured (OPENAI_API_KEY missing)")

    payload = {
        "model": settings.llm_model,
        "temperature": settings.llm_temperature if temperature is None else temperature,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    }
    headers = {
        "Authorization": f"Bearer {settings.openai_api_key}",
        "Content-Type": "application/json",
    }
    url = f"{settings.llm_base_url.rstrip('/')}/chat/completions"

    try:
        with httpx.Client(timeout=settings.llm_timeout_s) as client:
            r = client.post(url, json=payload, headers=headers)
    except httpx.HTTPError as exc:
        raise LlmError(f"LLM transport error: {exc}") from exc

    if r.status_code >= 400:
        raise LlmError(f"LLM HTTP {r.status_code}: {r.text[:300]}")

    try:
        body = r.json()
        content = body["choices"][0]["message"]["content"]
        return json.loads(content)
    except (KeyError, IndexError, json.JSONDecodeError, ValueError) as exc:
        raise LlmError(f"LLM response parse error: {exc}") from exc
