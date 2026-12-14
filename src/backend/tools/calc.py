"""
계산 엔진 — 약관 규칙만 담은 순수 함수. DB · 세션 · LLM 을 모른다.

    D-10 TOOL-008 `calculate` 와 D-02 API-016 `/calc` 가 이 모듈 하나를 공유한다(D-03 3.2절 R-3 — 계산은 한 곳).
    값을 어디서 읽는지(소유 조건)는 호출하는 쪽의 일이다 — TOOL-008 은 tools/calculate.py 가 세션 주체의 계좌에서 읽는다.

규칙은 약관 원문 그대로다 (104.은행시드데이터/문서/).

    [예금 제10조]  경과 기간 = 가입일 ~ 해지일 전날.
                   1개월 미만 연 0.10% / 1 ~ 6개월 미만 약정 × 30% / 6 ~ 9개월 미만 × 50% / 9개월 이상 × 70%
                   소수점 셋째 자리 이하 절사 · 연 0.10% 미만이면 0.10%
    [대출 제9조]   수수료 = 상환액 × 수수료율 × (잔여 일수 ÷ 대출 기간 일수)
                   잔여 일수 = 상환일 ~ 만기일 전날 · 대출 기간 일수 = 실행일 ~ 만기일 전날
                   고정 0.70% · 변동 0.60% · 원 미만 절사 · 실행일부터 3년이 지난 뒤 상환이면 0원
    [대출 제11조]  지연배상금 = 미납액 × (대출 금리 + 3.00%p, 상한 15.00%) × 연체 일수 ÷ 365 · 원 미만 절사
                   연체 일수 = 납입일 다음 날 ~ 실제 납입한 날

★ "해지일 · 상환일 · 실제 납입한 날" 은 전부 기준일(as_of)로 놓는다 — "오늘 하면" 의 값이다.
★ 하는 일이 아닌 것: 기한의 이익 상실 판정 · 다음 변동일 금리 · 계약 철회 여부(D-10 TOOL-008 "하지 않는 것").
"""

from __future__ import annotations

import calendar
from datetime import date
from decimal import ROUND_DOWN, Decimal

DEPOSIT_DOC = "FB-DEPOSIT-2026"
LOAN_DOC = "FB-LOAN-2026"

EARLY_FLOOR = Decimal("0.10")             # [예금 제10조 제1항 · 제2항]
EARLY_BANDS = (                           # (경과 개월 하한, 약정이율 비율) — 1개월 미만은 비율이 아니라 고정 0.10%
    (9, Decimal("0.70")),
    (6, Decimal("0.50")),
    (1, Decimal("0.30")),
)
EARLY_BAND_LABEL = {9: "9개월 이상", 6: "6개월 이상 9개월 미만", 1: "1개월 이상 6개월 미만"}
PREPAY_FEE_RATE = {"고정": Decimal("0.70"), "변동": Decimal("0.60")}   # [대출 제9조 제2항]
PREPAY_FREE_YEARS = 3                                                   # [대출 제9조 제4항]
OVERDUE_ADD_PP = Decimal("3.00")                                        # [대출 제11조 제2항]
OVERDUE_CAP = Decimal("15.00")


class CalcError(ValueError):
    """계산 입력이 규칙의 전제를 벗어났다 (예: 기준일이 가입일보다 앞)."""


def add_months(d: date, n: int) -> date:
    """d 에서 n 개월 뒤 같은 날. 그 달에 그날이 없으면 말일 (1월 31일 + 1개월 = 2월 28/29일)."""
    y, m = divmod(d.month - 1 + n, 12)
    year, month = d.year + y, m + 1
    return date(year, month, min(d.day, calendar.monthrange(year, month)[1]))


def full_months(start: date, as_of: date) -> int:
    """start ~ as_of 전날 구간이 채운 개월 수. 경과 기간 "N개월 이상" 판정은 add_months(start, N) <= as_of 다.
    예: 가입 3-16 · 기준일 9-16 -> 3-16 ~ 9-15 = 정확히 6개월 -> 6."""
    if as_of < start:
        raise CalcError(f"기준일 {as_of} 이 시작일 {start} 보다 앞이다")
    n = (as_of.year - start.year) * 12 + (as_of.month - start.month)
    while n > 0 and add_months(start, n) > as_of:
        n -= 1
    return n


def _trunc2(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"), rounding=ROUND_DOWN)


def _won(x: Decimal) -> int:
    return int(x.to_integral_value(rounding=ROUND_DOWN))


def early_termination_rate(contract_rate: Decimal, opened: date, as_of: date) -> dict:
    """[예금 제10조] 오늘 해지하면 적용될 중도해지이율(연 %)."""
    contract_rate = Decimal(str(contract_rate))
    months = full_months(opened, as_of)
    elapsed_days = (as_of - opened).days
    for lower, ratio in EARLY_BANDS:
        if months >= lower:
            raw = contract_rate * ratio
            rate = max(_trunc2(raw), EARLY_FLOOR)
            band = EARLY_BAND_LABEL[lower]
            formula = f"약정 {contract_rate}% × {int(ratio * 100)}% = {raw.normalize()}% -> 절사 {rate}%"
            if rate == EARLY_FLOOR and _trunc2(raw) < EARLY_FLOOR:
                formula += f" (하한 {EARLY_FLOOR}% 적용)"
            break
    else:
        rate, band, ratio = EARLY_FLOOR, "1개월 미만", None
        formula = f"경과 1개월 미만 -> 연 {EARLY_FLOOR}%"
    return {
        "value": rate, "unit": "연 %",
        "elapsed_months": months, "elapsed_days": elapsed_days, "band": band,
        "ratio": ratio, "formula": formula,
        "citations": [{"doc_code": DEPOSIT_DOC, "article": "제10조"}],
    }


def prepayment_fee(amount: int, rate_type: str, opened: date, maturity: date, as_of: date) -> dict:
    """[대출 제9조] 오늘 amount 원을 중도상환할 때의 수수료(원)."""
    if rate_type not in PREPAY_FEE_RATE:
        raise CalcError(f"금리 유형 {rate_type!r} 은 고정 · 변동이 아니다")
    if as_of < opened:
        raise CalcError(f"기준일 {as_of} 이 실행일 {opened} 보다 앞이다")
    cit = [{"doc_code": LOAN_DOC, "article": "제9조"}]
    fee_rate = PREPAY_FEE_RATE[rate_type]
    free_from = add_months(opened, 12 * PREPAY_FREE_YEARS)
    remaining = (maturity - as_of).days          # 상환일 ~ 만기일 전날
    term = (maturity - opened).days              # 실행일 ~ 만기일 전날
    base = {"unit": "원", "fee_rate": fee_rate, "remaining_days": max(remaining, 0), "term_days": term,
            "free_from": free_from, "citations": cit}
    if as_of >= free_from:
        return {**base, "value": 0, "formula": f"실행일 {opened} 부터 {PREPAY_FREE_YEARS}년 경과({free_from}) -> 면제"}
    if remaining <= 0:
        return {**base, "value": 0, "formula": f"만기일 {maturity} 도래 -> 중도상환이 아니다"}
    raw = Decimal(amount) * fee_rate / 100 * remaining / term
    return {
        **base, "value": _won(raw),
        "formula": f"{amount:,} × {fee_rate}% × {remaining} ÷ {term} = {raw.quantize(Decimal('0.01'))} -> 원 미만 절사",
    }


def overdue_charge(unpaid: int, loan_rate: Decimal, overdue_since: date | None, as_of: date) -> dict:
    """[대출 제11조 제1항 ~ 제3항] 오늘까지의 지연배상금(원). 제4항(상실 후 잔액 전부)은 계산하지 않는다."""
    cit = [{"doc_code": LOAN_DOC, "article": "제11조"}]
    loan_rate = Decimal(str(loan_rate))
    penalty = min(loan_rate + OVERDUE_ADD_PP, OVERDUE_CAP)
    if overdue_since is None or not unpaid:
        return {"value": 0, "unit": "원", "penalty_rate": penalty, "overdue_days": 0,
                "formula": "연체 기록 없음", "citations": cit}
    days = (as_of - overdue_since).days          # 납입일 다음 날 ~ 기준일
    if days <= 0:
        return {"value": 0, "unit": "원", "penalty_rate": penalty, "overdue_days": 0,
                "formula": f"납입일 {overdue_since} 이 기준일 {as_of} 이후 -> 연체 아님", "citations": cit}
    raw = Decimal(unpaid) * penalty / 100 * days / 365
    capped = " (상한 15.00% 적용)" if loan_rate + OVERDUE_ADD_PP > OVERDUE_CAP else ""
    return {
        "value": _won(raw), "unit": "원", "penalty_rate": penalty, "overdue_days": days,
        "formula": f"{unpaid:,} × {penalty}%{capped} × {days} ÷ 365 = {raw.quantize(Decimal('0.01'))} -> 원 미만 절사",
        "citations": cit,
    }


def remaining_days(target: date, as_of: date) -> int:
    """기준일 ~ target 일수 (target 당일은 세지 않는다 — 만기일 전날까지와 같은 규칙)."""
    return (target - as_of).days
