"""임베딩 — 단일 이탈 지점 (D-03 3.1절).

★ 생성 LLM(`llm.py`)과 **같은 파일에 두지 않는다.** 전송 판정이 다르다 —
  생성은 발화를 보내므로 REG-010 조건부 허용(네 조건)이고, 임베딩은 **약관 원문**과
  **마스킹한 질의**만 보내므로 REG-011 이다(P-04 2절). 한 파일에 섞으면
  "무엇을 어디로 보냈는가"를 나중에 가릴 수 없다.

지금 범위 (D-08 DB · 임베딩 연결)
    embed(texts)    텍스트 -> 벡터. 차원을 검사한다
    info()          설정값 (호출하지 않는다)
    probe()         실제 1회 호출로 접속 · 차원 확인 (G-A0)

여기서 하지 않는 것: 청킹 · 적재 · 검색 (D-08 청킹 전략 비교 · D-09 `rag/`).

차원이 틀리면 **적재 시점이 아니라 검색 시점에** 틀린다 — 그래서 여기서 막는다.
`VECTOR(1024)` 와 다른 길이의 벡터는 INSERT 가 거부되지만, 그 에러는
"적재 스크립트가 깨졌다"로 읽히고 원인(모델 교체)에 도달하는 데 오래 걸린다.
"""

from __future__ import annotations

import os
import time

import httpx

# ★ 127.0.0.1 이다. Windows 에서 localhost 는 IPv6(::1)를 먼저 시도해 임베딩 1회가 2.2초 -> 0.12초로 갈린다(2026-12-15 실측).
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
MODEL = os.getenv("EMBED_MODEL", "bge-m3").strip()

# D-03 1절 확정값 · D-07 3.5절 `chunks.embedding VECTOR(1024)` 와 같은 값이어야 한다.
# 모델을 바꾸면 테이블 재생성 + 전량 재임베딩이다.
# ★ 환경변수로 받지 않는다. D-03 4절 환경변수 표(17건)에 없는 이름을 코드가 몰래 늘리면
#   .env.example 과 실제 설정이 갈린다. 모델 교체는 DDL 변경을 동반하므로 코드 변경이 맞다.
DIM = 1024

TIMEOUT = 120.0


class EmbedError(RuntimeError):
    """임베딩 실패. 호출하는 쪽은 이 하나만 잡는다 (llm.LLMError 와 같은 원칙)."""


def info() -> dict:
    return {"provider": "ollama", "model": MODEL, "dim": DIM, "baseUrl": OLLAMA_BASE_URL}


def embed(texts: list[str]) -> list[list[float]]:
    """텍스트 목록 -> 벡터 목록. 순서가 입력과 같다.

    ★ 빈 문자열을 조용히 넘기지 않는다. 빈 청크가 섞이면 벡터는 나오지만
      검색 결과에 의미 없는 상위 항목이 생기고, 적중률만 조용히 내려간다.
    """
    if not texts:
        return []
    for i, t in enumerate(texts):
        if not t or not t.strip():
            raise EmbedError(f"빈 텍스트가 {i}번에 있다 — 청킹 단계에서 걸러야 한다")

    try:
        r = httpx.post(
            f"{OLLAMA_BASE_URL}/api/embed",
            json={"model": MODEL, "input": texts},
            timeout=TIMEOUT,
        )
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise EmbedError(f"임베딩 호출 실패: {e}") from e

    vectors = r.json().get("embeddings")
    if not isinstance(vectors, list) or len(vectors) != len(texts):
        raise EmbedError(f"응답 개수가 입력과 다르다 — 입력 {len(texts)} · 응답 {vectors and len(vectors)}")
    for v in vectors:
        if len(v) != DIM:
            raise EmbedError(
                f"차원 불일치: 모델 출력 {len(v)} != 설정 {DIM}. "
                f"EMBED_MODEL={MODEL} 과 chunks.embedding VECTOR({DIM}) 중 하나가 틀렸다. "
                "모델을 바꿨다면 테이블 재생성 + 전량 재임베딩이다."
            )
    return vectors


def embed_one(text: str) -> list[float]:
    return embed([text])[0]


def probe() -> dict:
    """실제 1회 호출. /health 가 'configured' 대신 이것을 쓴다 (D-08 연결 확인 지점).

    ★ 설정값만 비추는 /health 는 "모델을 안 받은 상태"와 "정상"을 구분하지 못한다.
      임베딩은 생성과 달리 로컬 호출이고 과금이 없으므로 /health 에서 실제로 불러도 된다.
    """
    t0 = time.perf_counter()
    try:
        v = embed_one("접속 확인")
    except EmbedError as e:
        return {"ok": False, "error": str(e), **info()}
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}", **info()}
    return {"ok": True, "elapsedMs": round((time.perf_counter() - t0) * 1000), "dimMeasured": len(v), **info()}
