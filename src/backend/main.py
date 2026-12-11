"""
에이전트 서버 — 진입점.

지금은 기동 확인용 엔드포인트 2개만 있다.

    GET /health      서버·DB·LLM provider 상태   (증분 1 에서는 db 가 "DATABASE_URL 미설정" — 정상)
    GET /customers   시드 고객 목록             <- D-08 DB · 임베딩 연결 뒤에 응답한다 (기대 건수 확인)

나머지 엔드포인트(/chat · /search 등)는 D-02 API스펙의 계약대로, 각자의 구현 증분에서 붙인다.
/chat 은 증분 1 D-06 에서 최소판으로 만들고, 같은 엔드포인트에 기능을 덧붙인다(새로 만들지 않는다):
    증분 1 D-06  맨 LLM 응답
    증분 2 D-09  검색 직결 (# D-15에서 걷어낸다 — 임시 직결)
    증분 3 D-15  그래프 배선

/chat 최소판 사양 — "D-06 실행해줘" 또는 "main.py 설명문대로 /chat 최소판 추가해줘" 를 받으면:
    POST /chat   요청 {message, history}   응답 텍스트 스트리밍 (StreamingResponse)
    llm.stream() 을 그대로 쓴다.  llm.py 는 수정하지 않는다
    시스템 프롬프트는 prompts/system.md 를 읽어 넣는다 (파일이 없으면 빈 값)
    요청 · 응답 형태는 D-02 의 /chat 계약을 따른다
    RAG · 툴 · 그래프는 넣지 않는다 — D-09 · D-13 · D-15 에서 붙인다

실행:
    uvicorn main:app --app-dir src/backend --port 8000
"""

from __future__ import annotations

import os
from contextlib import contextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # python-dotenv 가 없어도 동작한다
    pass

import llm  # noqa: E402  (provider 추상화 — 손대지 않는 단일 지점)

DATABASE_URL = os.getenv("DATABASE_URL", "")

app = FastAPI(title="LLM Agent Server", version="0.1.0")

# 프론트는 /api/* 상대경로 프록시를 쓰므로 CORS 가 필요 없다.
# 로컬에서 포트를 직접 열어 확인할 때만 쓰라고 남겨 둔다.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@contextmanager
def db_cursor():
    """psycopg3 커서. DATABASE_URL 이 없으면 명확한 에러를 낸다."""
    if not DATABASE_URL:
        raise HTTPException(500, "DATABASE_URL 이 설정되지 않았다. .env 를 확인한다.")
    try:
        import psycopg
        from psycopg.rows import dict_row
    except ImportError as e:
        raise HTTPException(500, "psycopg 가 설치되지 않았다. pip install 'psycopg[binary]'") from e

    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
            with conn.cursor() as cur:
                yield cur
    except Exception as e:
        # 연결 문자열 함정 2건을 여기서 바로 알려준다
        raise HTTPException(
            500,
            f"DB 연결 실패: {e}  "
            "① 비밀번호의 % 는 %25 로 인코딩했는가  "
            "② Session pooler(:5432) 를 쓰고 있는가 (Transaction pooler :6543 아님)",
        ) from e


# ---------------------------------------------------------------------------
# GET /health — 서버가 떴는가
# ---------------------------------------------------------------------------
@app.get("/health")
def health():
    status = {"status": "ok", "llm": llm.info(), "db": "unknown"}

    if not DATABASE_URL:
        status["db"] = "DATABASE_URL 미설정"
        return status

    try:
        with db_cursor() as cur:
            cur.execute("SELECT 1 AS ok")
            cur.fetchone()
        status["db"] = "connected"
    except HTTPException as e:
        status["db"] = f"error: {e.detail}"
        status["status"] = "degraded"

    return status


# ---------------------------------------------------------------------------
# GET /customers — 시드 고객 (D-08 시드 적재 뒤: 시드 README 기대 건수가 나와야 한다)
# ---------------------------------------------------------------------------
@app.get("/customers")
def list_customers():
    with db_cursor() as cur:
        cur.execute(
            """
            SELECT c.customer_id,
                   c.name,
                   c.birth_date,
                   c.gender,
                   c.job,
                   count(ct.contract_id) FILTER (WHERE ct.status = '유효') AS active_contracts
              FROM customers c
              LEFT JOIN contracts ct ON ct.customer_id = c.customer_id
             GROUP BY c.customer_id, c.name, c.birth_date, c.gender, c.job
             ORDER BY c.customer_id
            """
        )
        rows = cur.fetchall()

    # 전화번호·이메일은 내보내지 않는다 (PII — D-13 마스킹 전까지 노출 금지)
    return {"count": len(rows), "customers": rows}


# ---------------------------------------------------------------------------
# GET /customers/{customer_id} — 세션 확립용
# ---------------------------------------------------------------------------
@app.get("/customers/{customer_id}")
def get_customer(customer_id: str):
    with db_cursor() as cur:
        cur.execute(
            "SELECT customer_id, name, birth_date, gender, job FROM customers WHERE customer_id = %s",
            (customer_id,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(404, f"고객을 찾을 수 없다: {customer_id}")

        cur.execute(
            """SELECT contract_id, product, product_name, status, start_date, monthly_fee
                 FROM contracts WHERE customer_id = %s ORDER BY contract_id""",
            (customer_id,),
        )
        row["contracts"] = cur.fetchall()

    return row
