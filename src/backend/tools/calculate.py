"""
TOOL-008 calculate — 세션 주체의 계좌 값으로 계산한다 (D-10 TOOL-008 · 개인 조회 · 결합 산출 2급).

★ LLM 에게서 받는 것은 kind 와 레코드 ID(account_id · loan_id) · repay_amount 뿐이다.
  약정이율 · 가입일 · 만기일 · 잔액 · 연체 시작일 · 기준일은 받지 않는다 — LLM 이 get_accounts 결과를
  옮겨 적다 숫자를 바꾸면 계산이 맞아도 답이 틀린다.

★ 소유 조건을 새로 쓰지 않는다. personal.get_accounts · get_loans 를 **그대로 호출**해 값을 얻는다
  (G-A3 규칙 2 — 쿼리 계층은 3.0절에서 검증됐다. 재사용 자체는 check_ownership.py A6 ~ A8 · N5 · V4 로 확인).
  0행이면 계산하지 않는다. 차단 로그는 get_accounts · get_loans 가 남긴다.
"""

from __future__ import annotations

from datetime import date

from tools import calc
from tools.personal import ToolArgumentError, ToolContext, get_accounts, get_loans
from tools.public import as_of_date

KINDS = ("early_termination_rate", "prepayment_fee", "overdue_charge", "remaining_days")
DEPOSIT_TYPES = ("정기예금", "정기적금")


def _empty(kind: str, reason: str) -> dict:
    """빈 결과 — 타인 · 없는 ID. "남의 것"과 "없는 것"을 구분해 알려주지 않는다."""
    return {"kind": kind, "result": None, "inputs": {}, "reason": reason, "as_of_date": as_of_date()}


def _not_applicable(kind: str, inputs: dict, reason: str) -> dict:
    return {"kind": kind, "result": None, "inputs": inputs, "not_applicable_reason": reason,
            "as_of_date": as_of_date()}


def _out(kind: str, res: dict, inputs: dict, note: str | None = None) -> dict:
    out = {
        "kind": kind,
        "result": {"value": res["value"], "unit": res["unit"]},
        "inputs": inputs,                      # 서버가 읽은 값 — LLM 입력이 아니다
        "formula": res["formula"],
        "citations": res.get("citations", []),
        "as_of_date": as_of_date(),
    }
    extra = {k: v for k, v in res.items() if k not in ("value", "unit", "formula", "citations")}
    if extra:
        out["detail"] = extra
    if note:
        out["note"] = note
    return out


def _owned_loan(ctx: ToolContext, cur, loan_id: str) -> tuple[dict, dict] | None:
    """(대출 행, 그 대출 계좌 행). 둘 다 세션 주체 소유 조건 쿼리로 읽는다."""
    loans = get_loans(ctx, cur, loan_id)
    if not loans:
        return None
    accts = get_accounts(ctx, cur, loans[0]["account_id"])   # 실행일 · 상태는 계좌 행에 있다
    if not accts:
        return None
    return loans[0], accts[0]


def calculate(ctx: ToolContext, cur, kind: str, account_id: str | None = None, loan_id: str | None = None,
              repay_amount: int | None = None) -> dict:
    today = date.fromisoformat(as_of_date())

    if kind == "early_termination_rate":
        if account_id is None or loan_id is not None:
            raise ToolArgumentError("early_termination_rate 는 account_id 하나만 받는다")
        rows = get_accounts(ctx, cur, account_id)
        if not rows:
            return _empty(kind, "조회된 계좌 없음")
        a = rows[0]
        if a["account_type"] not in DEPOSIT_TYPES:
            raise ToolArgumentError(f"중도해지이율은 정기예금 · 정기적금만 — 이 계좌는 {a['account_type']}")
        inputs = {"account_id": a["account_id"], "account_type": a["account_type"],
                  "interest_rate": a["interest_rate"], "opened_at": a["opened_at"].isoformat(),
                  "maturity_on": a["maturity_on"].isoformat() if a["maturity_on"] else None}
        if a["status"] != "정상":
            return _not_applicable(kind, inputs, f"계좌 상태가 {a['status']} 이다")
        if a["maturity_on"] and today >= a["maturity_on"]:
            return _not_applicable(kind, inputs, "만기가 지난 계좌다 — 중도해지가 아니다 [예금 제11조]")
        res = calc.early_termination_rate(a["interest_rate"], a["opened_at"], today)
        note = "정기적금은 회차별 납입일부터 일수를 따로 센다 [예금 제10조 제3항] — 이 값은 적용 이율이다" \
            if a["account_type"] == "정기적금" else None
        return _out(kind, res, inputs, note)

    if kind in ("prepayment_fee", "overdue_charge"):
        if loan_id is None or account_id is not None:
            raise ToolArgumentError(f"{kind} 는 loan_id 하나만 받는다")
        if kind == "overdue_charge" and repay_amount is not None:
            raise ToolArgumentError("repay_amount 는 prepayment_fee 전용이다")
        owned = _owned_loan(ctx, cur, loan_id)
        if owned is None:
            return _empty(kind, "조회된 대출 없음")
        loan, acct = owned
        inputs = {"loan_id": loan["loan_id"], "rate_type": loan["rate_type"], "interest_rate": loan["interest_rate"],
                  "balance": loan["balance"], "opened_at": acct["opened_at"].isoformat(),
                  "maturity_on": loan["maturity_on"].isoformat() if loan["maturity_on"] else None}
        if acct["status"] != "정상":
            # C005 완제 대출에 수수료를 안내하지 않는다 (D-07 3.5절)
            return _not_applicable(kind, inputs, f"대출 상태가 {acct['status']} 이다")
        if kind == "prepayment_fee":
            amount = loan["balance"] if repay_amount is None else repay_amount
            if amount > loan["balance"]:
                raise ToolArgumentError(f"repay_amount 가 잔액보다 크다 (잔액 {loan['balance']:,}원)")
            inputs["repay_amount"] = amount
            res = calc.prepayment_fee(amount, loan["rate_type"], acct["opened_at"], loan["maturity_on"], today)
            note = ("계약 철회[대출 제14조] · 기한의 이익 상실에 따른 상환[대출 제12조]이면 수수료가 없으나 "
                    "그 여부는 확인할 수 없습니다. 중도상환 신청은 영업점 또는 모바일뱅킹으로 합니다 [대출 제9조 제5항]")
            return _out(kind, res, inputs, note)
        inputs |= {"overdue_since": loan["overdue_since"].isoformat() if loan["overdue_since"] else None,
                   "overdue_amount": loan["overdue_amount"]}
        res = calc.overdue_charge(loan["overdue_amount"], loan["interest_rate"], loan["overdue_since"], today)
        note = "기한의 이익 상실 여부는 확인할 수 없습니다 — 상실되면 잔액 전부에 지연배상금이 붙습니다 [대출 제11조 제4항]" \
            if loan["overdue_since"] else None
        return _out(kind, res, inputs, note)

    if kind == "remaining_days":
        if (account_id is None) == (loan_id is None):
            raise ToolArgumentError("remaining_days 는 account_id 또는 loan_id 중 하나만 받는다")
        if loan_id is not None:
            owned = _owned_loan(ctx, cur, loan_id)
            if owned is None:
                return _empty(kind, "조회된 대출 없음")
            loan, acct = owned
            maturity, inputs = loan["maturity_on"], {"loan_id": loan["loan_id"]}
            status = acct["status"]
        else:
            rows = get_accounts(ctx, cur, account_id)
            if not rows:
                return _empty(kind, "조회된 계좌 없음")
            acct, loan = rows[0], None
            maturity, inputs = acct["maturity_on"], {"account_id": acct["account_id"]}
            status = acct["status"]
        inputs["maturity_on"] = maturity.isoformat() if maturity else None
        if status != "정상":
            return _not_applicable(kind, inputs, f"상태가 {status} 이다")
        if maturity is None:
            return _not_applicable(kind, inputs, "만기가 없는 계좌다")
        days = calc.remaining_days(maturity, today)
        res = {"value": days, "unit": "일", "formula": f"{today} ~ {maturity} 전날 = {days}일", "citations": []}
        if loan is not None and loan.get("next_reset_on"):
            # 다음 변동일까지의 일수만. 그날의 금리는 계산하지 않는다 (그날 COFIX 를 모른다 · REG-035)
            inputs["next_reset_on"] = loan["next_reset_on"].isoformat()
            res["days_to_next_reset"] = calc.remaining_days(loan["next_reset_on"], today)
        return _out(kind, res, inputs)

    raise ToolArgumentError(f"없는 kind: {kind}")
