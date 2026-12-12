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
#
# 예외는 LLMError 하나다 (D-03 3.1절). 제공자 SDK 고유 예외는 이 파일 안에서 감싼다 —
# 호출부가 anthropic.AuthenticationError 를 알아야 하면 추상화가 이미 샌 것이고,
# D-02 API-002 의 503 PROVIDER_UNAVAILABLE 매핑이 제공자마다 갈린다.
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
    """현재 어느 제공자가 붙어 있는가. /health 에서 노출한다.

    configured 는 "호출에 필요한 설정이 갖춰졌는가"일 뿐 "실제로 붙는가"가 아니다.
    실제 접속은 probe() 가 1회 호출로 확인한다 — 둘을 섞으면 틀린 키로도 /health 가 통과한다.
    """
    return {"provider": PROVIDER, "model": MODEL, "configured": _configured()}


def _configured() -> bool:
    if PROVIDER == "anthropic":
        return bool(os.getenv("ANTHROPIC_API_KEY", "").strip())
    if PROVIDER == "ollama":
        return bool(OLLAMA_BASE_URL)
    return False


def probe() -> dict:
    """실제로 1회 호출해 접속을 확인한다. D-04 의 접속 확인 · M-04 배포 후 검수에서 쓴다.

    /health 에 넣지 않는다 — 상태 확인마다 과금되고, 폭주 시 호출을 더 늘린다.
    """
    import time

    t0 = time.perf_counter()
    try:
        text = generate([{"role": "user", "content": "ping. 한 단어로만 답하라."}])
    except LLMError as e:
        return {"ok": False, "error": str(e), **info()}
    except Exception as e:  # provider SDK 고유 예외를 LLMError 밖으로 내보내지 않는다
        return {"ok": False, "error": f"{type(e).__name__}: {e}", **info()}
    return {
        "ok": True,
        "elapsedMs": round((time.perf_counter() - t0) * 1000),
        "sample": text.strip()[:60],
        **info(),
    }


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
    try:
        resp = _anthropic_client().messages.create(**kwargs)
    except LLMError:
        raise
    except Exception as e:  # SDK 고유 예외를 이 파일 밖으로 내보내지 않는다
        raise LLMError(f"Anthropic 호출 실패: {type(e).__name__}: {e}") from e
    return "".join(b.text for b in resp.content if b.type == "text")


def _anthropic_stream(messages: list[dict], system: str | None) -> Iterator[str]:
    kwargs = {"model": MODEL, "max_tokens": MAX_TOKENS, "messages": messages}
    if system:
        kwargs["system"] = system
    try:
        with _anthropic_client().messages.stream(**kwargs) as s:
            yield from s.text_stream
    except LLMError:
        raise
    except Exception as e:  # 스트림 도중 끊긴 경우도 같은 예외로 올린다
        raise LLMError(f"Anthropic 스트리밍 실패: {type(e).__name__}: {e}") from e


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
