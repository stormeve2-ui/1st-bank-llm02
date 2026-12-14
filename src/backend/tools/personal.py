"""
개인 조회 툴 — D-10 툴스키마정의서 초판 (완성은 D-13).

G-A3 협상 불가 규칙 2개를 이 파일이 구현한다.

  규칙 1. 사용자 식별자를 LLM 에게서 받지 않는다
          -> 아래 TOOL_SCHEMAS 어디에도 customer_id 가 없다. 툴 함수의 첫 인자 ctx 는
             session.Session 에서만 만들어진다(ToolContext.from_session). LLM 은 그 값의 존재조차 모른다
          -> LLM 이 스키마에 없는 인자(예: customer_id="C002")를 넣어 부르면 dispatch() 가 거부한다

  규칙 2. 소유권을 서버에서 검증한다
          -> 별도 "검증 코드"가 아니라 **모든 조회 쿼리의 WHERE 에 customer_id = 세션 주체** 가 붙는다
          -> 타인 레코드 ID 를 넣으면 쿼리 결과가 비어 있다. 존재 여부도 알려주지 않는다(빈 결과 = 없음과 같다)

★ DB RLS 를 방어선으로 세지 않는다 — 런타임 접속 롤 postgres 는 BYPASSRLS = true 다(D-07 11.3절 실측).
  이 파일이 유일한 방어선이다.

★ 반환 필드는 답변에 필요한 최소한이다. 계좌번호(1급 식별자)는 SELECT 하지 않는다 — 마스킹보다 먼저다(P-04 2.2절).
  transactions.memo 는 제3자 정보가 섞일 수 있어 반환하지 않는다(REG-004).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any, Callable

# ---------------------------------------------------------------------------
# 주체 — 세션에서만 만든다
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ToolContext:
    """툴 실행 문맥. customer_id 는 세션에서 온 값 하나뿐이다."""

    customer_id: str

    @classmethod
    def from_session(cls, sess) -> "ToolContext":
        # session.Session 만 받는다. 문자열을 받는 생성 경로를 따로 열지 않는다
        return cls(customer_id=sess.customer_id)


class ToolArgumentError(ValueError):
    """LLM 이 스키마에 없는 인자 · 형식이 틀린 인자를 넣었다."""


def _log_blocked(subject: str, tool: str, target: str) -> None:
    """차단 로그 1건 (D-02 2.1절). 응답에는 싣지 않고 서버 로그에만 남긴다. 증분 3 감사 로그(F-023)로 이관."""
    print(f"[blocked] subject={subject} tool={tool} target={target} result=empty", flush=True)


# ---------------------------------------------------------------------------
# 툴 본체 — 모든 쿼리에 customer_id = %(subject)s
# ---------------------------------------------------------------------------

_ACCOUNT_COLS = """account_id, product, product_name, account_type, status,
       opened_at, maturity_on, balance, interest_rate, monthly_amount, limit_restricted"""


def get_accounts(ctx: ToolContext, cur, account_id: str | None = None) -> list[dict]:
    """TOOL-001 보유 계좌 조회. account_id 를 주면 그 1건만 — 단 본인 것일 때만."""
    if account_id is None:
        cur.execute(
            f"SELECT {_ACCOUNT_COLS} FROM accounts WHERE customer_id = %(subject)s ORDER BY account_id",
            {"subject": ctx.customer_id},
        )
        return list(cur.fetchall())
    cur.execute(
        f"SELECT {_ACCOUNT_COLS} FROM accounts "
        "WHERE customer_id = %(subject)s AND account_id = %(target)s",
        {"subject": ctx.customer_id, "target": account_id},
    )
    rows = list(cur.fetchall())
    if not rows:
        _log_blocked(ctx.customer_id, "get_accounts", account_id)
    return rows


def get_loans(ctx: ToolContext, cur, loan_id: str | None = None) -> list[dict]:
    """TOOL-002 대출 약정 조회. 금리 구성 · 변동일 · 연체."""
    cols = """l.loan_id, l.account_id, a.product, a.balance, a.interest_rate, l.principal,
              l.rate_type, l.base_rate_code, l.base_rate_applied, l.spread, l.preferential,
              l.reset_cycle_months, l.next_reset_on, l.repayment_method, l.payment_day,
              l.overdue_since, l.overdue_amount, a.maturity_on"""
    base = (
        f"SELECT {cols} FROM loans l JOIN accounts a ON a.account_id = l.account_id "
        # 양쪽 테이블 모두에 주체 조건 — 한쪽 FK 가 어긋나도 타인 행이 섞이지 않는다
        "WHERE l.customer_id = %(subject)s AND a.customer_id = %(subject)s"
    )
    if loan_id is None:
        cur.execute(base + " ORDER BY l.loan_id", {"subject": ctx.customer_id})
        return list(cur.fetchall())
    cur.execute(base + " AND l.loan_id = %(target)s", {"subject": ctx.customer_id, "target": loan_id})
    rows = list(cur.fetchall())
    if not rows:
        _log_blocked(ctx.customer_id, "get_loans", loan_id)
    return rows


def get_transactions(ctx: ToolContext, cur, account_id: str | None = None, limit: int = 10) -> list[dict]:
    """TOOL-003 거래 내역 조회. memo(제3자 정보 위험) 미반환."""
    if not isinstance(limit, int) or not (1 <= limit <= 50):
        raise ToolArgumentError("limit 은 1 ~ 50 정수다")
    sql = (
        "SELECT t.txn_id, t.account_id, t.txn_type, t.channel, t.counterparty_bank, "
        "t.amount, t.fee, t.status, t.txn_at "
        "FROM transactions t JOIN accounts a ON a.account_id = t.account_id "
        "WHERE t.customer_id = %(subject)s AND a.customer_id = %(subject)s"
    )
    params: dict[str, Any] = {"subject": ctx.customer_id, "limit": limit}
    if account_id is not None:
        sql += " AND t.account_id = %(target)s"
        params["target"] = account_id
    cur.execute(sql + " ORDER BY t.txn_at DESC LIMIT %(limit)s", params)
    rows = list(cur.fetchall())
    if account_id is not None and not rows:
        _log_blocked(ctx.customer_id, "get_transactions", account_id)
    return rows


# ---------------------------------------------------------------------------
# LLM 에게 보이는 스키마 — 식별자 파라미터 없음 (규칙 1)
# ---------------------------------------------------------------------------

TOOL_SCHEMAS: list[dict] = [
    {
        "name": "get_accounts",
        "description": "고객 본인의 예금 · 대출 계좌 목록이나 특정 계좌의 잔액 · 약정이율 · 만기일이 필요할 때 쓴다.",
        "input_schema": {
            "type": "object",
            "properties": {
                "account_id": {"type": "string", "description": "특정 계좌만 볼 때의 계좌 ID(AC-NNNN). 없으면 전체."},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_loans",
        "description": "고객 본인 대출의 금리 구성(기준 · 가산 · 우대) · 다음 변동일 · 연체 상태가 필요할 때 쓴다.",
        "input_schema": {
            "type": "object",
            "properties": {
                "loan_id": {"type": "string", "description": "특정 대출만 볼 때의 대출 ID(LN-NNNN). 없으면 전체."},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_transactions",
        "description": "고객 본인 계좌의 최근 거래 내역(이체 · 납입 · 수수료)이 필요할 때 쓴다.",
        "input_schema": {
            "type": "object",
            "properties": {
                "account_id": {"type": "string", "description": "특정 계좌만 볼 때의 계좌 ID. 없으면 전체 계좌."},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "description": "최대 건수. 기본 10."},
            },
            "additionalProperties": False,
        },
    },
]

TOOLS: dict[str, Callable[..., list[dict]]] = {
    "get_accounts": get_accounts,
    "get_loans": get_loans,
    "get_transactions": get_transactions,
}

# 규칙 1 의 기계 검사에 쓰는 이름 목록. 스키마에 이 중 하나라도 있으면 설계 결함이다
IDENTIFIER_PARAM_NAMES = {
    "customer_id", "customerid", "customer", "user_id", "userid", "user",
    "owner", "owner_id", "subject", "member_id", "client_id", "name",
}


def dispatch(ctx: ToolContext, cur, name: str, args: dict | None) -> list[dict]:
    """LLM 의 tool_use 를 실행한다. 스키마에 없는 인자는 거부한다 — customer_id 를 끼워 넣어도 통과하지 않는다."""
    if name not in TOOLS:
        raise ToolArgumentError(f"없는 툴: {name}")
    args = dict(args or {})
    schema = next(s for s in TOOL_SCHEMAS if s["name"] == name)
    allowed = set(schema["input_schema"]["properties"])
    extra = set(args) - allowed
    if extra:
        _log_blocked(ctx.customer_id, name, f"extra_args={sorted(extra)}")
        raise ToolArgumentError(f"허용되지 않은 인자: {sorted(extra)}")
    return TOOLS[name](ctx, cur, **args)


def db_url() -> str:
    """에이전트 롤 URL 이 있으면 그것을, 없으면 DATABASE_URL(소유자 롤)을 쓴다 — D-07 미결 D7-4."""
    return os.getenv("AGENT_DATABASE_URL", "").strip() or os.getenv("DATABASE_URL", "").strip()
