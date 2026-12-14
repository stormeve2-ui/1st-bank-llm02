"""
공개 조회 툴 4종 — D-10 TOOL-004 ~ 007. 누구에게나 같은 시변 값이다.

D-10 2절 "공개 조회 공통" 을 이 파일이 구현한다.

  ① 파라미터 허용 목록 — enum · 범위는 registry.dispatch() 가 쿼리 전에 거부한다
  ② 기준시각 — 숫자를 담은 **항목마다** as_of 와 source 를 붙인다. 루트에 하나로 올리지 않는다
     (예금 고시 12-10 09:00 과 COFIX 11-16 15:00 이 한 응답에 섞이면 한쪽이 틀린 숫자에 붙는다)
  ③ 없는 값 — items 에 null 로 섞지 않고 not_found[] 에 사유와 함께 싣는다. 숫자를 내지 않는다(G-A6 ②)
  ④ 주체 — 시그니처는 (ctx, cur, **args) 로 맞추되 쿼리에 ctx 를 쓰지 않는다

★ 금리 순 정렬 · 추천 · 순위 필드를 내지 않는다(REG-031 · REG-033 · REG-042).
"""

from __future__ import annotations

import os
from datetime import timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

KST = timezone(timedelta(hours=9))

RATE_CODES = ("DEP-DEMAND", "DEP-TERM-06", "DEP-TERM-12", "DEP-TERM-24", "DEP-SAVE-12",
              "COFIX-NEW", "COFIX-BAL", "COFIX-NBAL")
RATE_CATEGORIES = ("예금금리", "대출기준금리")
PRODUCT_TYPES = ("입출금", "정기예금", "정기적금", "신용대출")
PRODUCT_CODES = ("FB-DEP-DEMAND", "FB-DEP-06M", "FB-DEP-12M", "FB-DEP-24M", "FB-SAVE-12M",
                 "FB-LOAN-GENERAL", "FB-LOAN-WORKER")
# 금리 순을 넣지 않는다 — "금리 높은 순" 1위는 추천과 구분되지 않는다 (D-10 TOOL-005)
PRODUCT_SORTS = {
    "term_months:asc": "c.term_months ASC NULLS LAST, c.product_code",
    "term_months:desc": "c.term_months DESC NULLS LAST, c.product_code",
    "product_name:asc": "c.product_name ASC, c.product_code",
}


def as_of_date() -> str:
    """상담 기준일. 시스템 시각을 읽지 않는다(F-026) — 평가 재현성이 이 한 줄에 달려 있다."""
    return os.getenv("AS_OF_DATE", "2026-12-10").strip() or "2026-12-10"


def kst(ts) -> str:
    """TIMESTAMPTZ -> '2026-12-10T09:00:00+09:00'. 사람이 읽는 시각은 KST 로만 낸다."""
    return ts.astimezone(KST).isoformat()


_LATEST_RATES = """
    SELECT DISTINCT ON (rate_code) rate_code, rate_name, category, term_months, rate, change, as_of, source
      FROM rates
     {where}
     ORDER BY rate_code, as_of DESC
"""


def get_rate(ctx, cur, category: str | None = None, rate_code: str | None = None,
             term_months: int | None = None) -> dict:
    """TOOL-004 고시 금리 · COFIX 최신 스냅샷. 셋 다 없으면 8종 전부."""
    conds, params = [], {}
    if category is not None:
        conds.append("category = %(category)s")
        params["category"] = category
    if rate_code is not None:
        conds.append("rate_code = %(rate_code)s")
        params["rate_code"] = rate_code
    if term_months is not None:
        conds.append("term_months = %(term_months)s")
        params["term_months"] = term_months
    cur.execute(_LATEST_RATES.format(where=("WHERE " + " AND ".join(conds)) if conds else ""), params)
    items = [
        {
            "rate_code": r["rate_code"], "rate_name": r["rate_name"], "category": r["category"],
            "term_months": r["term_months"], "rate": r["rate"], "change": r["change"],
            "basis": "posted",            # 고시 금리다 — 고객 계좌의 약정이율이 아니다. LLM 이 바꾸지 못하게 서버가 고정한다
            "as_of": kst(r["as_of"]), "source": r["source"],
        }
        for r in cur.fetchall()
    ]
    not_found = []
    if not items and params:
        reason = "스냅샷에 없는 계약기간" if term_months is not None else "조건에 맞는 고시 금리 없음"
        not_found.append({k: v for k, v in (("category", category), ("rate_code", rate_code),
                                            ("term_months", term_months)) if v is not None} | {"reason": reason})
    return {"items": items, "not_found": not_found}


def _latest_rate_join() -> str:
    return """
      LEFT JOIN (SELECT DISTINCT ON (rate_code) rate_code, rate, as_of, source
                   FROM rates ORDER BY rate_code, as_of DESC) r ON r.rate_code = c.rate_code
    """


def get_products(ctx, cur, product_type: str | None = None, sort: str = "term_months:asc") -> dict:
    """TOOL-005 상품 목록 + 적용된 정렬 기준. 금리는 rates 에서만 읽는다(복제 저장 없음 · D-07 4.2절)."""
    params = {}
    where = ""
    if product_type is not None:
        where = "WHERE c.product_type = %(product_type)s"
        params["product_type"] = product_type
    cur.execute(
        "SELECT c.product_code, c.product_name, c.product_type, c.term_months, c.doc_code, c.has_preferential, "
        "       c.comparable, c.not_comparable_reason, r.rate, r.as_of, r.source "
        f"FROM catalog_products c {_latest_rate_join()} {where} ORDER BY {PRODUCT_SORTS[sort]}",
        params,
    )
    items = []
    for r in cur.fetchall():
        item = {
            "product_code": r["product_code"], "product_name": r["product_name"],
            "product_type": r["product_type"], "term_months": r["term_months"],
            "doc_code": r["doc_code"], "has_preferential": r["has_preferential"],
        }
        if r["comparable"] and r["rate"] is not None:
            item["base_rate"] = {"rate": r["rate"], "as_of": kst(r["as_of"]), "source": r["source"]}
        else:
            # 대출 2종 — 기준금리(COFIX)를 상품 금리처럼 내지 않는다. 사유 문장만
            item["base_rate"] = None
            item["not_comparable_reason"] = r["not_comparable_reason"] or "비교 가능한 금리 없음"
        items.append(item)
    return {"items": items, "sort_by": sort}


def _ratio(n: int, d: int) -> Decimal:
    return (Decimal(n) * 100 / Decimal(d)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def compare_products(ctx, cur, product_codes: list[str]) -> dict:
    """TOOL-006 상품 정확히 2건 비교. 요청한 순서 그대로 낸다(sort_by=requested)."""
    cur.execute(
        "SELECT c.product_code, c.product_name, c.product_type, c.term_months, c.has_preferential, "
        "       c.comparable, c.not_comparable_reason, c.basis_articles, r.rate, r.as_of, r.source "
        f"FROM catalog_products c {_latest_rate_join()} WHERE c.product_code = ANY(%(codes)s)",
        {"codes": list(product_codes)},
    )
    base = {r["product_code"]: r for r in cur.fetchall()}
    cur.execute(
        "SELECT product_code, condition_text, bonus_pp, effective_on FROM product_benefits "
        "WHERE product_code = ANY(%(codes)s) ORDER BY product_code, display_order",   # 가산폭 순 정렬 금지 (REG-042)
        {"codes": list(product_codes)},
    )
    benefits: dict[str, list] = {}
    for r in cur.fetchall():
        benefits.setdefault(r["product_code"], []).append(r)
    cur.execute(
        "SELECT DISTINCT ON (product_code) product_code, quarter, numerator, denominator, as_of, source "
        "FROM benefit_achievements WHERE product_code = ANY(%(codes)s) ORDER BY product_code, quarter DESC",
        {"codes": list(product_codes)},
    )
    achieved = {r["product_code"]: r for r in cur.fetchall()}

    items = []
    for code in product_codes:
        r = base.get(code)
        if r is None:   # enum 이 막으므로 정상적으로는 오지 않는다 — 와도 숫자를 내지 않는다
            items.append({"product_code": code, "not_found": "카탈로그에 없는 상품"})
            continue
        item = {"product_code": code, "product_name": r["product_name"], "product_type": r["product_type"],
                "term_months": r["term_months"]}
        if not r["comparable"]:
            # 빈 상태 ③ — 숫자 칸 없이 사유 문장만 (대출: 심사 뒤 확정되는 값)
            item["not_comparable_reason"] = r["not_comparable_reason"]
            items.append(item)
            continue
        rate_as_of = kst(r["as_of"])
        item["base_rate"] = {"rate": r["rate"], "as_of": rate_as_of, "source": r["source"]}
        terms = benefits.get(code, []) if r["has_preferential"] else []
        if terms:
            item["preferential_terms"] = [{"condition_text": b["condition_text"], "bonus_pp": b["bonus_pp"]}
                                          for b in terms]
            item["max_rate"] = {
                "rate": r["rate"] + sum((b["bonus_pp"] for b in terms), Decimal("0")),
                "rate_as_of": rate_as_of,                                       # 기본금리의 고시 시각
                "benefit_effective_on": max(b["effective_on"] for b in terms).isoformat(),  # 우대조건 시행일
            }
        else:
            # 빈 상태 ① — 우대조건 없음. 최고금리 = 기본금리
            item["preferential_terms"] = []
            item["preferential_note"] = "우대조건 없음"
            item["max_rate"] = {"rate": r["rate"], "rate_as_of": rate_as_of, "benefit_effective_on": None}
        a = achieved.get(code)
        if a is None:
            # 빈 상태 ② — 공시 전. 0% 로 적지 않는다
            item["achievement"] = {"value": None, "unavailable_reason": "공시 전"}
        else:
            # 비율만 내면 "당신도 78%" 로 읽힌다 — 분자 · 분모 · 분기를 반드시 함께
            item["achievement"] = {
                "value": _ratio(a["numerator"], a["denominator"]), "unit": "%",
                "numerator": a["numerator"], "denominator": a["denominator"],
                "quarter": a["quarter"], "as_of": kst(a["as_of"]), "source": a["source"],
            }
        item["citations"] = r["basis_articles"]
        items.append(item)
    return {"items": items, "sort_by": "requested"}


def get_today(ctx, cur) -> dict:
    """TOOL-007 상담 기준일. 시스템 시각을 읽지 않는다."""
    return {"as_of_date": as_of_date(), "source": "상담 기준일"}
