"""
provider 추상화 — 단일 이탈 지점.

이 파일만 LLM 제공자를 안다. 나머지 코드는 어느 쪽이 붙었는지 몰라야 한다.
환경변수 2줄로 클라우드 <-> 로컬(폐쇄망)이 바뀐다.

    LLM_PROVIDER=anthropic   ->  클라우드 (Claude)
    LLM_PROVIDER=ollama      ->  오픈웨이트 (로컬 / 사내 서버)

★ 손대지 않는다. 여기가 흔들리면 폐쇄망 전환이 환경변수 교체만으로 성립하지 않는다.
"""

from __future__ import annotations

import os
from typing import Iterator

import httpx

PROVIDER = os.getenv("LLM_PROVIDER", "anthropic").strip().lower()
MODEL = os.getenv("LLM_MODEL", "claude-sonnet-5").strip()
MAX_TOKENS = int(os.getenv("LLM_MAX_TOKENS", "2048"))
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")


class LLMError(RuntimeError):
    """제공자 종류와 무관한 단일 예외. 호출부는 이것만 잡으면 된다."""


# ---------------------------------------------------------------------------
# 공개 인터페이스 — 호출부는 아래 두 함수만 쓴다
# ---------------------------------------------------------------------------

def generate(messages: list[dict], system: str | None = None) -> str:
    """한 번에 전체 답변을 받는다."""
    if PROVIDER == "anthropic":
        return _anthropic_generate(messages, system)
    if PROVIDER == "ollama":
        return _ollama_generate(messages, system)
    raise LLMError(f"알 수 없는 LLM_PROVIDER: {PROVIDER!r} (anthropic | ollama)")


def stream(messages: list[dict], system: str | None = None) -> Iterator[str]:
    """토큰 단위로 받는다. 화면 스트리밍(SSE)에 쓴다."""
    if PROVIDER == "anthropic":
        yield from _anthropic_stream(messages, system)
    elif PROVIDER == "ollama":
        yield from _ollama_stream(messages, system)
    else:
        raise LLMError(f"알 수 없는 LLM_PROVIDER: {PROVIDER!r} (anthropic | ollama)")


def info() -> dict:
    """현재 어느 제공자가 붙어 있는가. /health 에서 노출한다."""
    return {"provider": PROVIDER, "model": MODEL}


# ---------------------------------------------------------------------------
# Anthropic (클라우드)
# ---------------------------------------------------------------------------

def _anthropic_client():
    try:
        from anthropic import Anthropic
    except ImportError as e:  # pragma: no cover
        raise LLMError("anthropic 패키지가 없다. pip install anthropic") from e
    return Anthropic()  # ANTHROPIC_API_KEY 를 환경에서 읽는다


def _anthropic_generate(messages: list[dict], system: str | None) -> str:
    kwargs = {"model": MODEL, "max_tokens": MAX_TOKENS, "messages": messages}
    if system:
        kwargs["system"] = system
    resp = _anthropic_client().messages.create(**kwargs)
    return "".join(b.text for b in resp.content if b.type == "text")


def _anthropic_stream(messages: list[dict], system: str | None) -> Iterator[str]:
    kwargs = {"model": MODEL, "max_tokens": MAX_TOKENS, "messages": messages}
    if system:
        kwargs["system"] = system
    with _anthropic_client().messages.stream(**kwargs) as s:
        yield from s.text_stream


# ---------------------------------------------------------------------------
# Ollama (로컬 / 폐쇄망)
# ---------------------------------------------------------------------------

def _ollama_payload(messages: list[dict], system: str | None, stream_: bool) -> dict:
    msgs = ([{"role": "system", "content": system}] if system else []) + messages
    return {"model": MODEL, "messages": msgs, "stream": stream_}


def _ollama_generate(messages: list[dict], system: str | None) -> str:
    try:
        r = httpx.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json=_ollama_payload(messages, system, False),
            timeout=120.0,
        )
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise LLMError(f"Ollama 호출 실패: {e}") from e
    return r.json().get("message", {}).get("content", "")


def _ollama_stream(messages: list[dict], system: str | None) -> Iterator[str]:
    import json

    try:
        with httpx.stream(
            "POST",
            f"{OLLAMA_BASE_URL}/api/chat",
            json=_ollama_payload(messages, system, True),
            timeout=120.0,
        ) as r:
            r.raise_for_status()
            for line in r.iter_lines():
                if not line:
                    continue
                chunk = json.loads(line)
                piece = chunk.get("message", {}).get("content", "")
                if piece:
                    yield piece
                if chunk.get("done"):
                    break
    except httpx.HTTPError as e:
        raise LLMError(f"Ollama 스트리밍 실패: {e}") from e
