"""
에이전트 서버 — 진입점.

증분 1 D-06 까지의 엔드포인트가 들어 있다.

    GET  /health              서버 · DB · LLM provider 상태  (증분 1 에서는 db 가 "DATABASE_URL 미설정" — 정상)
    GET  /customers           시드 고객 목록        API-006  <- D-08 DB · 임베딩 연결 뒤에 응답한다 (기대 건수 확인)
    GET  /customers/{id}      고객 1건
    POST /sessions            세션 생성 · 주체 확립  API-003  <- customerId 를 받는 유일한 지점 (G-A3)
    GET  /sessions/{id}       대화 복원            API-004  <- 증분 1 은 계약만 (turns 빈 배열) · 증분 2 에 영속화
    POST /chat                대화 (SSE)           API-002  <- 증분 1 최소판 = 맨 LLM

나머지 엔드포인트(/search · /me/* · /rates · /admin/* 등)는 D-02 API스펙의 계약대로, 각자의 구현 증분에서 붙인다.
/chat 은 같은 엔드포인트에 기능을 덧붙인다(새로 만들지 않는다):
    증분 1 D-06  맨 LLM 응답                      meta · delta · done · error
    증분 2 D-09  검색 직결 (# D-15에서 걷어낸다 — 임시 직결)   + citation
    증분 3 D-15  그래프 배선                       + value · notice · followups · fallback

/chat 최소판의 범위 — 여기서 하지 않는 것을 적어 둔다 (증분을 섞지 않기 위해서다):
    하는 것     세션에서 주체 확인 · 세션 소유권 검증(404) · 입력 길이 검증 · llm.stream() 스트리밍 · 계측(firstTokenMs · totalMs)
    안 하는 것  RAG(D-09) · 툴(D-13) · 그래프 · 경로 분류(D-15) · 출구 검사 · 고지 · 출처 · 후속 질문 · 폴백
                발화 마스킹(F-017 · D-13) · 킬 스위치 안전 폴백(2.2절 · 증분 3) · 호출 빈도 상한(F-032 · 증분 3)
    ★ 증분 1 의 확인 지점은 "잘 답한다"가 아니라 **환각 재현**이다 — 약관에만 있는 내용을 지어내는 것을 기록한다

/chat 증분 2 (D-09 · 임시 직결 — D-15 그래프 배선에서 걷어낸다):
    매 턴 질문으로 약관을 검색(rag.search · 벡터 단독 · 상위 5)하고, 결과를 prompts/context_tmpl.md 에 채워
    **system 에 덧붙여** 질문과 같은 요청으로 보낸다. 코드는 프롬프트 문장을 짓지 않는다(템플릿이 D-11 산출물).
    스트림이 끝나면 **본문이 인용한 조각만** citation 이벤트로 낸다(cited_hits — 검색 5건 전부가 아니다).
    아직 안 하는 것: 경로 분류(모든 질문을 검색한다) · API-009 /sources(칩은 패널 내장 약관 뷰로 연다)

실행:
    uvicorn main:app --app-dir src/backend --port 8000
    ★ SESSION_SECRET 이 비어 있으면 기동을 거부한다 (D-03 4.2절 · session.py)
"""

from __future__ import annotations

import json
import os
import re
import secrets
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # python-dotenv 가 없어도 동작한다
    pass

import llm  # noqa: E402  (provider 추상화 — 손대지 않는 단일 지점)
import session  # noqa: E402  (주체는 여기서만 정해진다 — D-03 4.2절 · G-A3)
from rag import embed as embedder  # noqa: E402  (임베딩은 전송 판정이 달라 llm.py 와 분리한다 — D-03 3.1절)
import classify  # noqa: E402  (경로 분류 — [SKIP] 선행 구현 · D-15 에서 진입 노드로)
from tools import personal as personal_tools  # noqa: E402  (개인 조회 툴 — G-A3 · D-10 초판)

DATABASE_URL = os.getenv("DATABASE_URL", "")

# 기준일 — 날짜 계산(경과 기간 · 연체 일수 · 잔여 일수)의 "오늘".
# 툴이 돌려주지 않으면 LLM 이 지어낸다. 평가는 이 날짜 고정이다.
AS_OF_DATE = os.getenv("AS_OF_DATE", "2026-12-10")

# 임베딩은 llm.py 가 아니라 rag/embed.py 소관이다(D-03 3.1절) — 전송 판정이 다르다.
# ★ D-08: 설정값 비추기를 **실연결 확인**으로 바꿨다. 설정값만 보면 "모델을 안 받은 상태"와
#   "정상"이 /health 에서 구분되지 않는다. 임베딩은 로컬 호출이고 과금이 없으므로 실제로 부른다.
#   단 매 호출마다 부르지는 않는다 — 결과를 짧게 캐시한다(상태 확인이 추론 큐를 밀지 않게).
EMBED_MODEL = os.getenv("EMBED_MODEL", "bge-m3")
EMBED_DIM = embedder.DIM
EMBED_PROBE_TTL_SECONDS = 60.0
_embed_probe_cache: dict = {"at": 0.0, "value": None}


def embedding_status() -> dict:
    """임베딩 실연결 상태. 60초 캐시 — /health 를 연타해도 추론을 연타하지 않는다."""
    now = time.monotonic()
    cached = _embed_probe_cache["value"]
    if cached is not None and now - _embed_probe_cache["at"] < EMBED_PROBE_TTL_SECONDS:
        return cached
    p = embedder.probe()
    status = {
        "provider": "ollama",
        "model": EMBED_MODEL,
        "dim": EMBED_DIM,
        # ★ configured 는 D-02 API-001 계약의 칸이다. 증분 2 부터는 **실제로 붙는가**를 담는다
        "configured": bool(p.get("ok")),
    }
    if p.get("ok"):
        status["dimMeasured"] = p["dimMeasured"]
        status["elapsedMs"] = p["elapsedMs"]
    else:
        status["error"] = p.get("error")
    _embed_probe_cache.update(at=now, value=status)
    return status
KILLSWITCH_DEFAULT = os.getenv("KILLSWITCH_DEFAULT", "false").strip().lower() == "true"

# 기동 거부는 기능이다 — SESSION_SECRET 이 없으면 여기서 멈춘다 (D-03 4.2절).
# "미설정이면 아무나 통과"를 만들지 않기 위해 기본값을 두지 않는다.
session.assert_configured()

app = FastAPI(title="LLM Agent Server", version="0.1.0")

# 프론트는 /api/* 상대경로 프록시를 쓰므로 CORS 가 필요 없다.
# 로컬에서 포트를 직접 열어 확인할 때만 쓰라고 남겨 둔다.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# 공통 응답 봉투 (D-02 1.2절) — 성공은 data 안에만, 에러는 형태를 하나로 고정한다
# ---------------------------------------------------------------------------
KST = timezone(timedelta(hours=9))

#  status -> 에러 코드 기본 매핑 (D-02 2절). 엔드포인트가 코드를 지정하면 그것을 쓴다.
_ERROR_CODE_BY_STATUS = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    500: "INTERNAL_ERROR",
    503: "PROVIDER_UNAVAILABLE",
}


def request_id() -> str:
    return "req_" + secrets.token_hex(8)


def ok(data: dict, status_code: int = 200) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "status": "success",
            "data": data,
            "meta": {"requestId": request_id(), "asOfDate": AS_OF_DATE},
        },
    )


def fail(status: int, code: str, message: str, field: str | None = None) -> HTTPException:
    """에러는 전부 이 함수로 만든다 — detail 에 스택 · 쿼리 · 경로를 싣지 않는다 (D-02 1.2절)."""
    return HTTPException(status, {"code": code, "message": message, "field": field})


@app.exception_handler(RequestValidationError)
def validation_exception_handler(request: Request, exc: RequestValidationError):
    """요청 형식 위반도 같은 봉투로 낸다 (D-02 1.2절).

    ★ FastAPI 기본 422 응답은 {"detail": [...]} 이고, 그 안에 입력값이 그대로 들어간다 —
      발화 원문 · 식별자가 에러 본문으로 되돌아 나가는 경로다. 필드 이름만 남기고 값은 버린다.
    """
    first = (exc.errors() or [{}])[0]
    location = ".".join(str(part) for part in first.get("loc", ()) if part != "body") or None
    unparsable = first.get("type") in {"json_invalid", "value_error.jsondecode"}
    status_code = 400 if unparsable else 422
    return JSONResponse(
        status_code=status_code,
        content={
            "status": "error",
            "error": {
                "code": "BAD_REQUEST" if unparsable else "VALIDATION_ERROR",
                "message": "요청 형식이 올바르지 않습니다." if unparsable else "요청 값이 올바르지 않습니다.",
                "field": location,
            },
            "meta": {"requestId": request_id()},
        },
    )


@app.exception_handler(HTTPException)
def http_exception_handler(request: Request, exc: HTTPException):
    """HTTPException 을 D-02 1.2절 에러 봉투로 바꾼다.

    ★ FastAPI 기본값({"detail": ...})을 그대로 내보내면 화면이 error.code 를 못 읽는다 —
      프론트의 오류 말풍선 · 다시 시도 · 상담원 연결이 전부 code 로 갈린다(D-05 SSE 수신부).
    """
    detail = exc.detail
    if isinstance(detail, dict):
        code = detail.get("code") or _ERROR_CODE_BY_STATUS.get(exc.status_code, "INTERNAL_ERROR")
        message = detail.get("message") or ""
        field = detail.get("field")
    else:
        code = _ERROR_CODE_BY_STATUS.get(exc.status_code, "INTERNAL_ERROR")
        message = str(detail)
        field = None
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "status": "error",
            "error": {"code": code, "message": message, "field": field},
            "meta": {"requestId": request_id()},
        },
        headers=getattr(exc, "headers", None),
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
    """D-02 API-001 계약.

    ★ status: "ok" 가 "전부 정상"을 뜻하지 않는다. 증분 1 에서는 DB 미설정도 ok 다.
      구성 요소별 값을 각각 읽는다 — 루트 한 칸으로 판정하면
      증분 2 의 연결 실패가 증분 1 의 정상과 구분되지 않는다.
    ★ 여기서 LLM 을 실제로 호출하지 않는다. 접속 확인은 check_llm.py 가 한다.
    """
    status = {
        "status": "ok",
        "llm": llm.info(),
        "embedding": embedding_status(),
        "db": "unknown",
        "killswitch": KILLSWITCH_DEFAULT,
        "asOfDate": AS_OF_DATE,
        "increment": 2,
    }

    if not DATABASE_URL:
        status["db"] = "DATABASE_URL 미설정"
        return status

    try:
        with db_cursor() as cur:
            # ★ SELECT 1 로 끝내지 않는다. 그것은 "붙는가"만 알려 주고, D-08 의 확인 지점은
            #   "시드가 들어갔는가"다 (D-02 API-001 표: connected + customers 5).
            cur.execute("SELECT count(*) AS n FROM customers")
            status["customers"] = cur.fetchone()["n"]
            cur.execute("SELECT count(*) AS n FROM chunks")
            status["chunks"] = cur.fetchone()["n"]
        status["db"] = "connected"
    except HTTPException as e:
        status["db"] = f"error: {e.detail}"
        status["status"] = "degraded"

    return status


# ---------------------------------------------------------------------------
# GET /customers — 고객 선택 목록 (API-006)
#
# ★ D-08 연결의 확인 지점이다. total: 5 가 보이는 것으로 적재를 판정한다.
# ★ 계약(D-02 API-006): items[] = { customerId, name, holdingsSummary } · total.
#   연락처 · 생년월일 · 적합성 · 계좌번호를 싣지 않는다 — 화면이 필요로 하지 않고,
#   suitability 는 **답변을 분기하지 않는 값**이라 밖으로 내보낼 이유가 없다 (CLAUDE.md 도메인 용어).
# ★ 보유 요약은 account_type 으로만 만든다. 금액 · 금리 · 계좌번호를 넣지 않는다.
# ---------------------------------------------------------------------------
@app.get("/customers")
def list_customers():
    with db_cursor() as cur:
        cur.execute(
            """
            SELECT c.customer_id,
                   c.name,
                   -- 정상 계좌의 종류만 모은다. status 를 거르지 않으면 C005 의 해지(완제) 대출이
                   -- 보유 상품으로 보이고, 선택 화면이 사실과 다른 상태를 보여 준다
                   array_remove(array_agg(DISTINCT a.account_type)
                                FILTER (WHERE a.status = '정상'), NULL) AS types
              FROM customers c
              LEFT JOIN accounts a ON a.customer_id = c.customer_id
             GROUP BY c.customer_id, c.name
             ORDER BY c.customer_id
            """
        )
        rows = cur.fetchall()

    # 나열 순서를 고정한다 — DISTINCT 집계 순서는 보장되지 않는다
    order = ["입출금", "정기예금", "정기적금", "신용대출"]
    items = []
    for r in rows:
        types = sorted(r["types"] or [], key=lambda x: order.index(x) if x in order else 99)
        items.append(
            {
                "customerId": r["customer_id"],
                "name": r["name"],
                # 정상 계좌가 없는 고객(전부 해지)은 빈 문자열이 아니라 그 사실을 적는다
                "holdingsSummary": " · ".join(types) if types else "정상 계좌 없음",
            }
        )

    return ok({"items": items, "total": len(items)})


# ---------------------------------------------------------------------------
# GET /customers/{customer_id} — 고객 1건 (운영 · 확인용)
#
# ★ 세션 확립에 쓰지 않는다. 주체는 POST /sessions 한 곳에서만 정해진다 (G-A3).
# ★ 계좌번호 · 잔액 · 금리를 싣지 않는다. 그 값들은 세션이 확립된 뒤 /me/* (증분 3)로만 나간다.
# ---------------------------------------------------------------------------
@app.get("/customers/{customer_id}")
def get_customer(customer_id: str):
    with db_cursor() as cur:
        cur.execute("SELECT customer_id, name FROM customers WHERE customer_id = %s", (customer_id,))
        row = cur.fetchone()
        if not row:
            raise fail(404, "NOT_FOUND", "고객을 찾을 수 없습니다.")

        cur.execute(
            """SELECT account_id, product, product_name, account_type, status
                 FROM accounts WHERE customer_id = %s ORDER BY account_id""",
            (customer_id,),
        )
        accounts = cur.fetchall()

    return ok(
        {
            "customerId": row["customer_id"],
            "name": row["name"],
            # account_no 가 아니라 account_id 만 내보낸다 (PII 1급 — 정보보호정책 제3조 제4항)
            "accounts": [
                {
                    "accountId": a["account_id"],
                    "docCode": a["product"],          # = chunks.product (2단 질의 연결 키)
                    "productName": a["product_name"],
                    "accountType": a["account_type"],
                    "status": a["status"],
                }
                for a in accounts
            ],
        }
    )


# ---------------------------------------------------------------------------
# GET /sources/{docCode}/{articleNo} — 출처 원문 열람 (API-009 · 증분 2)
#
# ★ 인증 없음 — 공시 약관이고 개인 데이터가 없다 (D-02 API-009 · SCR-004).
# ★ 답변 근거와 **같은 행**(chunks · clause)을 낸다. 화면 픽스처 문장을 원문으로 보여 주면
#   근거와 원문이 서로 다른 글이 된다(REG-022 근거 확인 가능).
# articleNo 는 조("제12조") 또는 항("제12조 제1항"). 조로 부르면 그 조의 항 전부를 순서대로 낸다.
#   `clauses[]` 는 D-02 계약 밖 확장 — 팝업이 인용된 항을 강조하는 데 쓴다. `content` 는 계약대로 전문이다.
# 인용은 있는데 404 가 나오면 출처 귀속 오류다(F-010) — 서버 로그에 남긴다.
# ---------------------------------------------------------------------------
_CLAUSE_HEADER = re.compile(r"^[^\n]* > [^\n]*\n")  # clause 조각 첫 줄 머리말 "{관} > {article} ({제목})"


@app.get("/sources/{doc_code}/{article_no:path}")
def get_source(doc_code: str, article_no: str):
    article_no = re.sub(r"\s+", " ", article_no).strip()
    if not re.fullmatch(r"FB-[A-Z]+-\d{4}", doc_code) or not re.fullmatch(r"제\d+조(의\d+)?( 제\d+항)?", article_no):
        raise fail(400, "BAD_REQUEST", "문서 코드 또는 조항 번호 형식이 올바르지 않습니다.")

    with db_cursor() as cur:
        cur.execute(
            """SELECT doc_id, article, article_title, content, effective_date
                 FROM chunks
                WHERE strategy = 'clause' AND product = %s
                  AND (article = %s OR article LIKE %s)
                ORDER BY chunk_id""",
            (doc_code, article_no, article_no + " %"),
        )
        rows = cur.fetchall()

    if not rows:
        print(f"[sources] not found doc={doc_code} article={article_no}", flush=True)
        raise fail(404, "NOT_FOUND", "해당 조항을 찾을 수 없습니다.")

    clauses = [
        {"article": r["article"], "articleTitle": r["article_title"] or "", "content": _CLAUSE_HEADER.sub("", r["content"], count=1).strip()}
        for r in rows
    ]
    first = rows[0]
    return ok(
        {
            "docCode": doc_code,
            "docName": doc_name_of(first["doc_id"]),
            "article": article_no,
            "articleTitle": next((c["articleTitle"] for c in clauses if c["articleTitle"]), ""),
            "effectiveDate": first["effective_date"].isoformat() if first["effective_date"] else "",
            "content": "\n".join(c["content"] for c in clauses),
            "isLatest": True,  # 판 관리 없음 — 적재된 약관이 한 판뿐이다(D-08 6절 원문 개정 시 재적재)
            "clauses": clauses,
        }
    )


# ---------------------------------------------------------------------------
# POST /sessions — 세션 생성 · 주체 확립 (API-003)
#
# ★ customerId 를 받는 유일한 지점이다. 이후 어떤 요청도 주체를 바꾸지 못한다 (D-02 1.1절 금지 1 · G-A3).
# ★ 증분 1 에 DB 가 없으면 500 INTERNAL_ERROR 다 — 고객 목록을 코드 상수로 대체하지 않는다.
#   대체하면 D-08 연결의 확인 지점이 사라진다 (D-02 API-006 주석).
# ---------------------------------------------------------------------------
class SessionCreateRequest(BaseModel):
    customerId: str = Field(min_length=2, max_length=20)


@app.post("/sessions")
def create_session(body: SessionCreateRequest):
    customer_id = body.customerId.strip().upper()
    if not re.fullmatch(r"C\d{3}", customer_id):
        raise fail(400, "BAD_REQUEST", "고객 식별자 형식이 올바르지 않습니다.", "customerId")

    with db_cursor() as cur:
        cur.execute("SELECT customer_id, name FROM customers WHERE customer_id = %s", (customer_id,))
        row = cur.fetchone()
        if not row:
            raise fail(404, "NOT_FOUND", "고객을 찾을 수 없습니다.")
        # 보유 상품 플래그 — 예시 프롬프트 필터(F-004)의 입력이다. 금액 · 계좌번호는 담지 않는다.
        # ★ status = '정상' 으로 거른다. C005 는 대출이 해지(완제)이므로 loan = false 여야 하고,
        #   거르지 않으면 이미 갚은 대출의 중도상환수수료를 안내하는 예시가 뜬다 (D-07 3.5절).
        cur.execute(
            """SELECT
                   bool_or(account_type IN ('입출금','정기예금') AND status = '정상') AS deposit,
                   bool_or(account_type = '정기적금'            AND status = '정상') AS savings,
                   bool_or(account_type = '신용대출'            AND status = '정상') AS loan,
                   count(*) > 0 AND count(*) FILTER (WHERE status = '정상') = 0 AS closed_only
                 FROM accounts WHERE customer_id = %s""",
            (customer_id,),
        )
        h = cur.fetchone() or {}
        holdings = {
            "deposit": bool(h.get("deposit")),
            "savings": bool(h.get("savings")),
            "loan": bool(h.get("loan")),
            "closedOnly": bool(h.get("closed_only")),
        }

    created = session.create(customer_id=row["customer_id"], name=row["name"], holdings=holdings)

    payload = ok(
        {
            "sessionId": created.session_id,
            # PII 미노출: accountNo · 생년월일 · 연락처 · 이메일 · suitability 를 싣지 않는다 (D-02 1.1절 금지 2)
            "subject": {"customerId": created.customer_id, "name": created.name},
            "holdings": created.holdings,
            "createdAt": created.created_at.isoformat(timespec="seconds"),
        },
        status_code=201,
    )
    # HttpOnly 쿠키. 브라우저 JS 가 읽지 못한다 — 식별자가 발화로 주입될 경로를 만들지 않는다.
    # ★ 반환할 응답 객체에 직접 건다. 주입받은 Response 에 걸면 Response 를 직접 반환하는 경로에서 버려진다
    #   (쿠키가 조용히 사라지고, 다음 요청이 401 로 떨어진다 — "에러 없이 반쪽으로" 동작하는 전형이다).
    payload.set_cookie(
        session.COOKIE_NAME,
        session.cookie_value(created),
        httponly=True,
        samesite="lax",
        path="/",
        secure=False,  # 로컬 HTTP. 공개 배포(HTTPS)에서는 True — M-04 배포 후 검수 항목
        max_age=session.TTL_MINUTES * 60,
    )
    return payload


def require_session(request: Request) -> session.Session:
    """쿠키 -> 주체. 모든 보호 구간의 단일 진입 지점이다."""
    try:
        return session.resolve(request.cookies.get(session.COOKIE_NAME))
    except session.SessionError as e:
        raise fail(401, e.code, e.message) from e


# ---------------------------------------------------------------------------
# GET /sessions/{sessionId} — 대화 복원 (API-004)
#
# 증분 1 은 계약만 세운다: turns 는 항상 빈 배열이다 (영속화는 증분 2 · D-07 sessions 테이블).
# ★ 없는 세션과 타인의 세션을 같은 404 로 끝낸다 — 응답 차이가 존재 여부를 알려 주면 그것이 유출이다.
# ---------------------------------------------------------------------------
@app.get("/sessions/{session_id}")
def get_session(session_id: str, request: Request):
    current = require_session(request)
    if session_id != current.session_id:
        _log_blocked(current.customer_id, "session_restore", session_id)
        raise fail(404, "NOT_FOUND", "이 대화를 찾을 수 없습니다.")
    return ok(
        {
            "sessionId": current.session_id,
            "subject": {"customerId": current.customer_id, "name": current.name},
            "turns": [],  # 증분 1: 서버가 턴을 저장하지 않는다. 비어 있는 것이 정상이다
            "total": 0,
            # 저장 · 복원 시 키 집합 불일치를 응답으로 드러낸다. 저장이 없는 증분 1 은 항상 false 다
            "stateKeyMismatch": False,
        }
    )


def _log_blocked(customer_id: str, where: str, target: str) -> None:
    """차단 로그 1건 (D-02 2.1절). 식별자 원문 · 쿼리를 응답에 싣지 않고 서버 로그에만 남긴다.

    증분 3 에 감사 로그(F-023)로 이관한다.
    """
    print(f"[blocked] subject={customer_id} where={where} target={target}", flush=True)


# ---------------------------------------------------------------------------
# POST /chat — 대화 (API-002) · 증분 1 최소판
#
# 계약: meta -> delta* -> done   (실패 시 error). 출처 · 값 · 고지 · 후속 질문 · 폴백은 증분 2 · 3.
# ---------------------------------------------------------------------------
SYSTEM_PROMPT_PATH = Path(__file__).resolve().parents[2] / "prompts" / "system.md"

# 증분 1 한정 — history 는 클라이언트 보관 맥락이다. 증분 2 에서 서버 복원으로 대체하고 무시한다.
HISTORY_MAX_TURNS = 10


class ChatHistoryItem(BaseModel):
    role: str
    text: str


class ChatRequest(BaseModel):
    message: str
    sessionId: str
    clientTurnId: str | None = None
    history: list[ChatHistoryItem] | None = None
    # debug 는 관리자 세션에서만 허용한다(증분 3). 고객 세션이 보내면 무시한다 — 경로를 노출하지 않는다.
    debug: bool | None = None


def load_system_prompt() -> str:
    """prompts/system.md 를 읽는다. 없으면 빈 값이다 — D-14 가 생성한다.

    ★ 빈 값일 때 코드가 프롬프트를 지어내지 않는다. 프롬프트는 D-11 명세의 산출물이고,
      코드에 문장을 박으면 변경 이력이 두 곳으로 갈린다(CLAUDE.md Version Management).
    """
    try:
        return SYSTEM_PROMPT_PATH.read_text(encoding="utf-8").strip()
    except OSError:
        return ""


# ---------------------------------------------------------------------------
# 증분 2 D-09 — 검색 직결 (# D-15에서 걷어낸다 — 임시 직결)
# ---------------------------------------------------------------------------
CONTEXT_TMPL_PATH = Path(__file__).resolve().parents[2] / "prompts" / "context_tmpl.md"

RAG_TOP_K = 5
# 키워드 축 가중치 0 = 벡터 단독(융합 순서 = 벡터 순서 — search.self_check 140 / 140).
# ★ D-08 5.1.3절: 하이브리드(근거 R@1 0.60)를 벡터 단독(0.80)보다 낮은 채로 /chat 에 연결하지 않는다.
#   리랭킹은 .env RAG_RERANK=off (5.1 표 아래 결정). 구성 선택은 D-08 5.1.4절 결정 필요 2 — 바꾸면 여기 한 곳.
RAG_W_KW = 0.0

# 템플릿에서 결과 1건마다 반복하는 줄 — D-11 5절
_CONTEXT_ROW_PREFIX = "({순위})"
_CONTEXT_SLOT = re.compile(r"\{(순위|product|article|article_title|content)\}")


class RetrievalError(Exception):
    """검색 단계 실패(DB · 임베딩). 스트림 시작 전이므로 HTTP 오류로 끝난다."""


def retrieve(message: str) -> list:
    """질문 -> 약관 조각 상위 RAG_TOP_K (rag.search.Hit). check_chat.py 가 가짜로 바꿔 끼운다."""
    if not DATABASE_URL:
        raise RetrievalError("DATABASE_URL 미설정")
    try:
        import psycopg

        from rag.search import search

        # search 는 튜플 행을 읽는다 — db_cursor()(dict_row)를 쓰지 않는다
        with psycopg.connect(DATABASE_URL) as conn:
            return search(conn, message, limit=RAG_TOP_K, w_kw=RAG_W_KW)
    except Exception as e:  # 임베딩 · DB 어느 쪽이든 "근거를 못 가져왔다"로 묶는다
        raise RetrievalError(f"{type(e).__name__}: {e}") from e


def build_context(hits: list) -> str:
    """검색 결과를 prompts/context_tmpl.md 에 채운다. 결과가 0건이면 빈 값(템플릿을 쓰지 않는다 — D-11 5절).

    ★ 자리표시자는 한 번에(정규식 1회) 바꾼다. 하나씩 replace 하면 약관 본문에 `{article}` 같은 글자가
      있을 때 두 번 치환된다.
    ★ 템플릿이 없으면 예외다. 조용히 맨 질문만 보내면 증분 1 로 되돌아간 채 "에러 없이" 답한다.
    """
    if not hits:
        return ""
    template = CONTEXT_TMPL_PATH.read_text(encoding="utf-8").strip()
    out: list[str] = []
    for line in template.splitlines():
        if not line.startswith(_CONTEXT_ROW_PREFIX):
            out.append(line)
            continue
        for rank, h in enumerate(hits, 1):
            values = {
                "순위": str(rank),
                "product": h.product or "",
                "article": h.article or "",
                "article_title": h.article_title or "",  # 약관별 1행 NULL (D-11 5절)
                "content": h.content or "",
            }
            out.append(_CONTEXT_SLOT.sub(lambda m: values[m.group(1)], line))
    return "\n".join(out)


# ---------------------------------------------------------------------------
# [SKIP] 2026-12-14 임시 분기 — 분류 결과로 rag · db 를 나눈다 (# D-15에서 걷어낸다 — graph/ 로 이관)
#
#   classify.route == "db"  ->  개인 조회 툴 3종(세션 주체) -> prompts/tool_context_tmpl.md
#   그 밖 전부              ->  기존 D-09 검색(rag)
#
# ★ faq · compound · refuse · oos · unclassified 도 아직 rag 로 간다. 경로 6종 분기는 D-15 다.
#   특히 refuse 가 검색을 타므로 금지 요청 방어는 지금 system.md 문장 하나뿐이다(출구 검사 D-12 전).
# ★ db 는 지금 "고객 본인 데이터 전부"를 넣는다 — LLM 이 툴을 고르는 tool_use 는 D-15 다.
#   공개 조회(get_rate) 가 없으므로 고시 금리 질문(INT-012 · 013)은 db 로 와도 숫자를 낼 수 없다 — 템플릿이 막는다.
# ---------------------------------------------------------------------------
TOOL_CONTEXT_TMPL_PATH = Path(__file__).resolve().parents[2] / "prompts" / "tool_context_tmpl.md"
_TOOL_ROW_PREFIX = "({순위})"
_TOOL_SLOT = re.compile(r"\{(순위|tool|row|기준일)\}")

# check_chat.py 가 가짜로 바꿔 끼우는 두 지점
classify_route = classify.classify


class LookupFailed(Exception):
    """개인 조회 실패(DB). 스트림 시작 전이므로 HTTP 오류로 끝난다."""


def lookup_personal(current: session.Session) -> list[tuple[str, dict]]:
    """세션 주체의 계좌 · 대출 · 최근 거래 10건. 주체는 세션에서만 온다(G-A3 규칙 1)."""
    if not DATABASE_URL:
        raise LookupFailed("DATABASE_URL 미설정")
    ctx = personal_tools.ToolContext.from_session(current)
    try:
        import psycopg
        from psycopg.rows import dict_row

        with psycopg.connect(personal_tools.db_url(), row_factory=dict_row) as conn:
            conn.read_only = True
            with conn.cursor() as cur:
                out: list[tuple[str, dict]] = []
                for name in ("get_accounts", "get_loans", "get_transactions"):
                    out += [(name, r) for r in personal_tools.dispatch(ctx, cur, name, {})]
                return out
    except Exception as e:
        raise LookupFailed(f"{type(e).__name__}: {e}") from e


def _fmt_value(v) -> str:
    return v.isoformat() if hasattr(v, "isoformat") else str(v)


def build_tool_context(rows: list[tuple[str, dict]]) -> str:
    """조회 결과를 prompts/tool_context_tmpl.md 에 채운다. 0건이어도 템플릿을 쓴다 —
    "조회했고 없다"를 알려야 LLM 이 기억으로 계좌를 지어내지 않는다(0건 줄은 빈 채로 빠진다)."""
    template = TOOL_CONTEXT_TMPL_PATH.read_text(encoding="utf-8").strip()
    out: list[str] = []
    for line in template.splitlines():
        if not line.startswith(_TOOL_ROW_PREFIX):
            out.append(_TOOL_SLOT.sub(lambda m: AS_OF_DATE if m.group(1) == "기준일" else m.group(0), line))
            continue
        if not rows:
            out.append("(조회된 항목 없음)")
        for rank, (tool, row) in enumerate(rows, 1):
            values = {
                "순위": str(rank),
                "tool": tool,
                "row": " · ".join(f"{k}={_fmt_value(v)}" for k, v in row.items() if v is not None),
                "기준일": AS_OF_DATE,
            }
            out.append(_TOOL_SLOT.sub(lambda m: values[m.group(1)], line))
    return "\n".join(out)


def doc_name_of(doc_id: str) -> str:
    """`chunks.doc_id`(원문 파일명 `약관_예금거래`) -> 표시 문서명 `예금거래약관`.
    문서명 테이블이 없어 파일명 규칙에서 만든다 — 규칙 밖 이름은 그대로 낸다(지어내지 않는다)."""
    return doc_id[len("약관_"):] + "약관" if doc_id.startswith("약관_") else doc_id


# ---------------------------------------------------------------------------
# 되묻기 선택지 (AB-08 칩 · `clarify` 이벤트) — [SKIP] 2026-12-15 사용자 지시로 D-15 전에 선행
#
#   system.md "되묻기" 절: 되물을 때 마지막 줄에 `[선택지] A | B | C` 를 쓴다.
#   서버는 그 줄을 delta 로 흘리지 않고 떼어 내 `clarify` 이벤트 { options } 로 보낸다.
#   화면은 본문을 파싱하지 않는다 — 선택지는 이벤트로만 받는다(답변블록 AB-M1).
# ★ 되묻기 판단은 아직 LLM 이 한다(확률적). D-15 N-05 가 결정적으로 정하면 이 필터는 N-05 출력으로 바뀐다.
# ---------------------------------------------------------------------------
CLARIFY_MARK = "[선택지]"
CLARIFY_MAX = 4


def _chain(first: str, rest):
    """당겨 본 첫 조각 + 나머지 스트림. 빈 조각은 건너뛴다."""
    if first:
        yield first
    for piece in rest:
        if piece:
            yield piece


class ClarifyFilter:
    """스트림 조각에서 `[선택지]` 줄을 걸러 낸다. 그 줄이 될 수 있는 미완성 줄은 줄이 끝날 때까지 붙잡는다."""

    def __init__(self) -> None:
        self.line = ""          # 아직 줄바꿈을 못 만난 마지막 줄
        self.options: list[str] = []

    def _take(self, line: str) -> bool:
        body = line.strip()
        if not body.startswith(CLARIFY_MARK):
            return False
        items = [x.strip() for x in body[len(CLARIFY_MARK):].split("|")]
        self.options = [x for x in dict.fromkeys(items) if x][:CLARIFY_MAX]
        return True

    def _maybe_mark(self, text: str) -> bool:
        head = text.lstrip()
        return CLARIFY_MARK.startswith(head) or head.startswith(CLARIFY_MARK)

    def feed(self, piece: str) -> str:
        out = ""
        self.line += piece
        while "\n" in self.line:
            line, self.line = self.line.split("\n", 1)
            if not self._take(line):
                out += line + "\n"
        if self.line and not self._maybe_mark(self.line):
            out += self.line
            self.line = ""
        return out

    def flush(self) -> str:
        rest, self.line = self.line, ""
        return "" if self._take(rest) else rest


def cited_hits(answer: str, hits: list) -> list:
    """답변 본문이 **실제로 인용한** 조각만 고른다 (D-02 F-010 · 출처 귀속).

    인용 판정 — 둘 중 하나:
      ① `{product} {article}` 가 본문에 있다 (템플릿의 인용 형식)
      ② `{article}` 만 있고, 검색 결과 중 **다른 약관에 같은 조항 번호가 없다**
         — 예금 제9조와 대출 제9조가 함께 검색됐으면 "제9조" 만으로는 고르지 않는다
    ★ 검색 결과 전부를 출처로 내지 않는다. 답과 무관한 조항이 출처 칩으로 붙으면 그것이 출처 귀속 오류다.
    """
    text = re.sub(r"\s+", " ", answer or "")
    chosen, seen = [], set()
    for h in hits:
        if not h.article or (h.product, h.article) in seen:
            continue
        full = f"{h.product} {h.article}" in text
        ambiguous = any(o.article == h.article and o.product != h.product for o in hits)
        bare = not ambiguous and re.search(re.escape(h.article) + r"(?!\d)", text) is not None
        if full or bare:
            chosen.append(h)
            seen.add((h.product, h.article))
    return chosen


def citation_of(h) -> dict:
    """D-02 2.3절 `citation` 이벤트 한 건. sourceUrl 은 조 단위(SCR-004 · API-009 경로)."""
    jo = re.match(r"제\d+조(?:의\d+)?", h.article or "")
    return {
        "docCode": h.product,
        "docName": doc_name_of(h.doc_id),
        "article": h.article,
        "articleTitle": h.article_title or "",
        "effectiveDate": h.effective_date or "",
        "sourceUrl": f"/source/{h.product}/{quote(jo.group(0) if jo else h.article)}",
    }


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.post("/chat")
def chat(body: ChatRequest, request: Request):
    current = require_session(request)

    message = body.message.strip()
    if not message:
        raise fail(400, "BAD_REQUEST", "질문을 입력해 주세요.", "message")
    if len(message) > 2000:
        raise fail(400, "BAD_REQUEST", "질문은 2000자까지 보낼 수 있습니다.", "message")

    # 소유권 검증 — 주체의 세션이 아니면 404 + 차단 로그 1건 (D-02 2.1절)
    if body.sessionId != current.session_id:
        _log_blocked(current.customer_id, "chat", body.sessionId)
        raise fail(404, "NOT_FOUND", "이 대화를 찾을 수 없습니다.")

    messages: list[dict] = []
    for item in (body.history or [])[-HISTORY_MAX_TURNS:]:
        role = "assistant" if item.role == "assistant" else "user"
        text = (item.text or "").strip()
        if text:
            messages.append({"role": role, "content": text})
    messages.append({"role": "user", "content": message})

    turn_id = "trn_" + secrets.token_urlsafe(16)
    started = time.perf_counter()

    # [SKIP] 임시 분기 — 분류 → db 면 개인 조회, 그 밖은 검색 (# D-15에서 걷어낸다)
    # 경로는 서버 로그에만 남긴다. meta 에 route 를 싣지 않는다(D-02 2.3절).
    cls = classify_route(message, messages[:-1])
    branch = "db" if cls.route == "db" else "rag"
    print(
        f"[chat] route={cls.route} branch={branch} classify_ms={cls.ms}"
        + (f" error={cls.error} raw={cls.raw[:80]!r}" if cls.error else ""),
        flush=True,
    )

    hits: list = []
    if branch == "db":
        try:
            rows = lookup_personal(current)
            context = build_tool_context(rows)
        except LookupFailed as e:
            print(f"[chat] lookup failed: {e}", flush=True)
            raise fail(503, "PROVIDER_UNAVAILABLE", "지금은 답변을 만들 수 없습니다. 잠시 후 다시 시도해 주세요.") from e
        except OSError as e:
            print(f"[chat] tool context template unreadable: {e}", flush=True)
            raise fail(500, "INTERNAL_ERROR", "답변을 준비하지 못했습니다.") from e
        print(
            f"[chat] db rows={len(rows)} ms={round((time.perf_counter() - started) * 1000)} tools="
            + ",".join(sorted({t for t, _ in rows})),
            flush=True,
        )
    else:
        # 증분 2 D-09 — 검색 → 템플릿 → system 에 덧붙인다 (# D-15에서 걷어낸다 — 임시 직결)
        try:
            hits = retrieve(message)
            context = build_context(hits)
        except RetrievalError as e:
            print(f"[chat] retrieval failed: {e}", flush=True)
            raise fail(503, "PROVIDER_UNAVAILABLE", "지금은 답변을 만들 수 없습니다. 잠시 후 다시 시도해 주세요.") from e
        except OSError as e:
            print(f"[chat] context template unreadable: {e}", flush=True)
            raise fail(500, "INTERNAL_ERROR", "답변을 준비하지 못했습니다.") from e
        rag_ms = round((time.perf_counter() - started) * 1000)
        # 질문 원문은 남기지 않는다 — 어떤 조각이 들어갔는지만 (발화 마스킹은 D-13 전)
        print(
            f"[chat] rag hits={len(hits)} ms={rag_ms} top="
            + " | ".join(f"{h.product} {h.article}" for h in hits),
            flush=True,
        )

    system_prompt = "\n\n".join(part for part in (load_system_prompt(), context) if part)

    # 첫 조각을 여기서 당겨 본다 — 스트림 시작 전 실패는 HTTP 503 이고, 시작 후 실패는 error 이벤트다
    # (D-02 API-002 에러 표). 응답을 내보낸 뒤에 503 을 낼 방법은 없으므로 순서가 계약의 일부다.
    stream = llm.stream(messages, system=system_prompt or None)
    try:
        first_piece = next(stream, "")
    except llm.LLMError as e:
        print(f"[chat] provider unavailable: {e}", flush=True)
        raise fail(503, "PROVIDER_UNAVAILABLE", "지금은 답변을 만들 수 없습니다. 잠시 후 다시 시도해 주세요.") from e
    first_token_ms = round((time.perf_counter() - started) * 1000)

    def events():
        # killswitch 는 상태만 알린다. ON 일 때의 안전 폴백(200 + fallback)은 증분 3 D-15 다 —
        # 증분 1 에 문구를 지어 넣지 않는다(고정 문구는 P-06 8절 T-10 의 산출물이다).
        yield _sse("meta", {"turnId": turn_id, "sessionId": current.session_id, "killswitch": KILLSWITCH_DEFAULT})

        truncated = False
        answer: list[str] = []
        clarify = ClarifyFilter()
        try:
            # ★ 증분 1 은 제공자 조각을 그대로 흘린다. 출구 검사를 통과한 세그먼트 단위로 끊는 규칙은
            #   D-12 가 정한다(D-02 미결 A-1). 증분 3 에서 이 지점에 검사가 들어간다.
            #   지금 거르는 것은 되묻기 선택지 줄 하나뿐이다.
            for piece in _chain(first_piece, stream):
                text = clarify.feed(piece)
                if text:
                    answer.append(text)
                    yield _sse("delta", {"text": text})
            text = clarify.flush()
            if text:
                answer.append(text)
                yield _sse("delta", {"text": text})
        except llm.LLMError as e:
            print(f"[chat] stream broken: {e}", flush=True)
            yield _sse("error", {"code": "PROVIDER_UNAVAILABLE", "message": "답변이 중간에 끊겼습니다. 다시 시도해 주세요."})
            return  # error 이후에는 done 을 보내지 않는다 (D-02 2.3절)

        # 증분 2 D-09 — 본문이 인용한 조각만 출처로 낸다 (D-02 2.3절 순서: delta 다음 · done 앞)
        cited = cited_hits("".join(answer), hits)
        print(
            f"[chat] citations={len(cited)} / hits={len(hits)} "
            + " | ".join(f"{h.product} {h.article}" for h in cited),
            flush=True,
        )
        for h in cited:
            yield _sse("citation", citation_of(h))

        if clarify.options:
            print(f"[chat] clarify options={len(clarify.options)}", flush=True)
            yield _sse("clarify", {"options": clarify.options})

        yield _sse(
            "done",
            {
                "turnId": turn_id,
                "firstTokenMs": first_token_ms,
                "totalMs": round((time.perf_counter() - started) * 1000),
                "truncated": truncated,
            },
        )

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # 프록시 버퍼링이 스트리밍을 통째로 삼키는 것을 막는다
        },
    )
