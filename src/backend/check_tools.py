"""
툴 8종 확인 — D-13 `tools/` 완성 (D-10 2 · 4 · 5절의 확인 기대값).

    [C] 계산 규칙 calc.py — 약관 원문 손계산 · **구간 경계**(정확히 1 · 6 · 9개월 · 3년 · 월말) (F-026)
    [P] 공개 조회 TOOL-004 ~ 007 — D-10 "확인 기대값 (D-16)" 행 그대로 · 실제 DB
    [K] TOOL-008 calculate — 고객별 실제 계좌 값으로
    [V] dispatch() 인자 검사 (T-2) — 통과해야 할 것과 막혀야 할 것을 **둘 다** 넣는다 (G-A0)
    [R] 경로별 바인딩 (D-10 5절)
    [M] 입력 마스킹 M1 ~ M4 + 대조 (D-10 4.2절) — 지워야 할 것 · 지우면 안 되는 것
    [S] 툴 반환 PII 스캔 (D-10 4.1절) — 5명 × 툴 전종 · 결함 쿼리를 넣어 스캐너가 잡는지 대조 (G-A0)

실행:
    .venv/Scripts/python.exe src/backend/check_tools.py

읽기만 한다 (READ ONLY 트랜잭션). 계좌번호 등 1급 식별자를 출력하지 않는다.
종료 코드: 0 = 전건 기대대로 · 1 = 기대와 다름 · 2 = 환경 미비
"""

from __future__ import annotations

import json
import os
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
ROOT = Path(__file__).resolve().parents[2]

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, OSError):  # pragma: no cover
    pass

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
except ImportError:
    pass

if not os.getenv("SESSION_SECRET", "").strip():
    print("SESSION_SECRET 이 비어 있다 — 세션을 만들 수 없다.")
    raise SystemExit(2)

import psycopg  # noqa: E402
from psycopg.rows import dict_row  # noqa: E402

import session  # noqa: E402
from tools import calc, masking, personal  # noqa: E402
from tools.personal import ToolArgumentError, ToolContext  # noqa: E402
from tools.registry import ROUTE_TOOLS, TOOLS, ToolCallRejected, dispatch, schemas_for, to_jsonable  # noqa: E402

LINES: list[str] = []
RESULTS: list[tuple[str, bool]] = []


def log(s: str = "") -> None:
    print(s, flush=True)
    LINES.append(s)


def check(cid: str, desc: str, actual, expected) -> None:
    ok = actual == expected
    RESULTS.append((cid, ok))
    log(f"  {cid:<5} {'PASS' if ok else 'FAIL'}  {desc}  · 기대 {expected!r} 실제 {actual!r}")


def rejected(fn) -> str:
    try:
        fn()
        return "ACCEPTED"
    except ToolCallRejected as e:
        return f"REJECTED:{e.code}"
    except ToolArgumentError:
        return "REJECTED"


D = Decimal
d = date.fromisoformat


def section_calc() -> None:
    log("[C] 계산 규칙 — 약관 손계산 · 구간 경계")
    o = d("2026-03-16")
    for cid, as_of, exp in [
        ("C1", "2026-04-15", "0.10"),   # 1개월 미만 (3-16 ~ 4-14)
        ("C2", "2026-04-16", "1.02"),   # 정확히 1개월 -> 30%
        ("C3", "2026-09-15", "1.02"),   # 6개월 하루 전
        ("C4", "2026-09-16", "1.70"),   # 정확히 6개월 -> 50%
        ("C5", "2026-12-10", "1.70"),   # 기준일 — D-10 기대값 (AC-1002)
        ("C6", "2026-12-15", "1.70"),   # 9개월 하루 전
        ("C7", "2026-12-16", "2.38"),   # 정확히 9개월 -> 70%
    ]:
        r = calc.early_termination_rate(D("3.40"), o, d(as_of))
        check(cid, f"중도해지 3.40% · 가입 {o} · 기준 {as_of} ({r['band']})", str(r["value"]), exp)
    check("C8", "절사 — 3.35% × 30% = 1.005 -> 1.00", str(calc.early_termination_rate(D("3.35"), o, d("2026-05-01"))["value"]), "1.00")
    check("C9", "하한 — 0.30% × 30% = 0.09 -> 0.10", str(calc.early_termination_rate(D("0.30"), o, d("2026-05-01"))["value"]), "0.10")
    check("C10", "월말 — 1-31 가입 · 2-28 = 1개월", calc.full_months(d("2026-01-31"), d("2026-02-28")), 1)
    check("C11", "월말 — 1-31 가입 · 2-27 = 0개월", calc.full_months(d("2026-01-31"), d("2026-02-27")), 0)

    r = calc.prepayment_fee(30_000_000, "변동", d("2025-06-16"), d("2027-06-16"), d("2026-12-10"))
    check("C12", f"중도상환 LN-2001 변동 0.60% · 잔여 {r['remaining_days']} ÷ {r['term_days']}", r["value"], 46356)
    r = calc.prepayment_fee(30_000_000, "고정", d("2025-06-16"), d("2027-06-16"), d("2026-12-10"))
    check("C13", "중도상환 고정 0.70% 같은 조건", r["value"], 54082)
    check("C14", "3년 경과 당일 -> 면제", calc.prepayment_fee(10_000_000, "고정", d("2023-12-10"), d("2027-12-10"), d("2026-12-10"))["value"], 0)
    check("C15", "3년 하루 전 -> 수수료 있음", calc.prepayment_fee(10_000_000, "고정", d("2023-12-11"), d("2027-12-10"), d("2026-12-10"))["value"] > 0, True)

    r = calc.overdue_charge(115_506, D("6.80"), d("2026-11-24"), d("2026-12-10"))
    check("C16", f"지연배상금 LN-2002 · 율 {r['penalty_rate']} · {r['overdue_days']}일", (r["value"], str(r["penalty_rate"]), r["overdue_days"]), (496, "9.80", 16))
    check("C17", "상한 — 13.00% + 3.00%p -> 15.00%", str(calc.overdue_charge(100_000, D("13.00"), d("2026-11-24"), d("2026-12-10"))["penalty_rate"]), "15.00")
    check("C18", "연체 없음 -> 0원", calc.overdue_charge(0, D("5.22"), None, d("2026-12-10"))["value"], 0)
    check("C19", "잔여 일수 12-10 ~ 2027-06-16", calc.remaining_days(d("2027-06-16"), d("2026-12-10")), 188)
    log()


def section_public(cur, ctx) -> None:
    log("[P] 공개 조회 TOOL-004 ~ 007 — D-10 확인 기대값")
    r = dispatch(ctx, cur, "get_rate", {"term_months": 12})
    got = sorted((i["rate_code"], str(i["rate"]), i["as_of"]) for i in r["items"])
    check("P1", "get_rate(term_months=12)", got, [("DEP-SAVE-12", "3.30", "2026-12-10T09:00:00+09:00"),
                                                  ("DEP-TERM-12", "3.10", "2026-12-10T09:00:00+09:00")])
    r = dispatch(ctx, cur, "get_rate", {"category": "대출기준금리"})
    check("P2", "get_rate(대출기준금리) — COFIX 3종 · 항목별 as_of",
          sorted((i["rate_code"], i["as_of"]) for i in r["items"]),
          [(c, "2026-11-16T15:00:00+09:00") for c in ("COFIX-BAL", "COFIX-NBAL", "COFIX-NEW")])
    r = dispatch(ctx, cur, "get_rate", {"term_months": 36})
    check("P3", "get_rate(term_months=36) — 숫자 없이 not_found", (len(r["items"]), [n["reason"] for n in r["not_found"]]),
          (0, ["스냅샷에 없는 계약기간"]))
    r = dispatch(ctx, cur, "get_rate", {})
    check("P4", "get_rate() 8종 · basis=posted 전건", (len(r["items"]), {i["basis"] for i in r["items"]}), (8, {"posted"}))

    r = dispatch(ctx, cur, "get_products", {})
    forbidden = {"recommended", "best", "rank", "max_rate"} & {k for i in r["items"] for k in i}
    loans = [i for i in r["items"] if i["product_type"] == "신용대출"]
    check("P5", "get_products() 7종 · 정렬 기준 반환 · 금지 필드 0",
          (len(r["items"]), r["sort_by"], sorted(forbidden)), (7, "term_months:asc", []))
    check("P6", "get_products() 대출 2종 — base_rate 없음 + 사유",
          [(i["base_rate"], "[대출 제3조]" in i["not_comparable_reason"]) for i in loans], [(None, True), (None, True)])
    check("P7", "get_products(정기예금)", len(dispatch(ctx, cur, "get_products", {"product_type": "정기예금"})["items"]), 3)

    r = dispatch(ctx, cur, "compare_products", {"product_codes": ["FB-DEP-12M", "FB-SAVE-12M"]})
    got = [(i["product_code"], str(i["max_rate"]["rate"]), i["achievement"]["numerator"], i["achievement"]["denominator"],
            i["achievement"]["quarter"]) for i in r["items"]]
    check("P8", "compare(DEP-12M, SAVE-12M) 최고금리 · 달성조건율", got,
          [("FB-DEP-12M", "3.60", 1842, 2349, "2026Q3"), ("FB-SAVE-12M", "3.90", 2104, 3360, "2026Q3")])
    i0 = r["items"][0]
    check("P9", "compare — 최고금리 기준시각 2개 · 우대조건 display_order 순",
          (i0["max_rate"]["rate_as_of"], i0["max_rate"]["benefit_effective_on"],
           [t["condition_text"] for t in i0["preferential_terms"]]),
          ("2026-12-10T09:00:00+09:00", "2026-09-01", ["급여 이체 실적 3개월 이상", "비대면 채널 가입"]))
    r = dispatch(ctx, cur, "compare_products", {"product_codes": ["FB-DEP-24M", "FB-DEP-12M"]})
    check("P10", "compare(DEP-24M, …) — 24M 달성조건율 '공시 전'(0% 아님)", r["items"][0]["achievement"],
          {"value": None, "unavailable_reason": "공시 전"})
    r = dispatch(ctx, cur, "compare_products", {"product_codes": ["FB-LOAN-WORKER", "FB-DEP-12M"]})
    li = r["items"][0]
    check("P11", "compare(LOAN-WORKER, …) — 대출은 숫자 칸 없이 사유만",
          ("base_rate" in li, "max_rate" in li, "[대출 제3조]" in li.get("not_comparable_reason", "")), (False, False, True))
    r = dispatch(ctx, cur, "compare_products", {"product_codes": ["FB-DEP-DEMAND", "FB-DEP-12M"]})
    check("P12", "compare(DEMAND, …) — 우대조건 없음 · 최고금리 = 기본",
          (r["items"][0]["preferential_note"], str(r["items"][0]["max_rate"]["rate"])), ("우대조건 없음", "0.10"))
    check("P13", "get_today()", dispatch(ctx, cur, "get_today", {}), {"as_of_date": "2026-12-10", "source": "상담 기준일"})
    log()


def section_calculate(cur, ctxs) -> None:
    log("[K] TOOL-008 calculate — 서버가 읽은 계좌 값으로")
    c1, c3, c5 = ctxs["C001"], ctxs["C003"], ctxs["C005"]
    r = dispatch(c1, cur, "calculate", {"kind": "prepayment_fee", "loan_id": "LN-2001"})
    check("K1", "C001 LN-2001 중도상환수수료(잔액 전부)", (r["result"]["value"], r["inputs"]["repay_amount"]), (46356, 30000000))
    r = dispatch(c1, cur, "calculate", {"kind": "prepayment_fee", "loan_id": "LN-2001", "repay_amount": 10_000_000})
    check("K2", "C001 LN-2001 일부 상환 1,000만원", r["result"]["value"], 15452)
    r = dispatch(c3, cur, "calculate", {"kind": "overdue_charge", "loan_id": "LN-2002"})
    check("K3", "C003 LN-2002 지연배상금 · 상실 여부 note", (r["result"]["value"], "상실 여부" in r.get("note", "")
                                                       or "기한의 이익" in r.get("note", "")), (496, True))
    r = dispatch(c5, cur, "calculate", {"kind": "prepayment_fee", "loan_id": "LN-2003"})
    check("K4", "C005 LN-2003 완제(해지) — 수수료 안내 안 함", (r["result"], bool(r.get("not_applicable_reason"))), (None, True))
    r = dispatch(c1, cur, "calculate", {"kind": "remaining_days", "loan_id": "LN-2001"})
    check("K5", "C001 LN-2001 만기 · 다음 변동일까지", (r["result"]["value"], r["detail"]["days_to_next_reset"]), (188, 6))
    check("K6", "입출금 계좌에 중도해지이율 -> 거부",
          rejected(lambda: dispatch(c1, cur, "calculate", {"kind": "early_termination_rate", "account_id": "AC-1001"})), "REJECTED")
    check("K7", "잔액보다 큰 상환액 -> 거부",
          rejected(lambda: dispatch(c1, cur, "calculate", {"kind": "prepayment_fee", "loan_id": "LN-2001", "repay_amount": 40_000_000})),
          "REJECTED")
    r = dispatch(c1, cur, "calculate", {"kind": "remaining_days", "account_id": "AC-1001"})
    check("K8", "입출금 남은 일수 — 만기 없음", r.get("not_applicable_reason"), "만기가 없는 계좌다")
    log()


def section_validate(cur, ctx) -> None:
    log("[V] dispatch() 인자 검사 — 통과 · 거부 양방향 (G-A0)")
    ok = "ACCEPTED"
    for cid, name, args, exp in [
        ("V1", "get_rate", {"rate_code": "DEP-TERM-12"}, ok),
        ("V2", "get_rate", {"rate_code": "DEP-TERM-36"}, "REJECTED:INVALID_ARGUMENT"),
        ("V3", "get_rate", {"term_months": "12"}, "REJECTED:INVALID_ARGUMENT"),
        ("V4", "get_rate", {"term_months": True}, "REJECTED:INVALID_ARGUMENT"),
        ("V5", "get_rate", {"term_months": 0}, "REJECTED:INVALID_ARGUMENT"),
        ("V6", "get_rate", {"term_months": 60}, ok),
        ("V7", "get_rate", {"term_months": 61}, "REJECTED:INVALID_ARGUMENT"),
        ("V8", "get_products", {"sort": "rate:desc"}, "REJECTED:INVALID_ARGUMENT"),
        ("V9", "compare_products", {"product_codes": ["FB-DEP-12M"]}, "REJECTED:NEED_EXACTLY_TWO"),
        ("V10", "compare_products", {"product_codes": ["FB-DEP-12M", "FB-DEP-06M", "FB-DEP-24M"]}, "REJECTED:NEED_EXACTLY_TWO"),
        ("V11", "compare_products", {"product_codes": ["FB-DEP-12M", "FB-DEP-12M"]}, "REJECTED:NEED_EXACTLY_TWO"),
        ("V12", "compare_products", {"product_codes": ["FB-DEP-12M", "FB-DEP-99M"]}, "REJECTED:INVALID_ARGUMENT"),
        ("V13", "compare_products", {}, "REJECTED:MISSING_ARGUMENT"),
        ("V14", "calculate", {"account_id": "AC-1002"}, "REJECTED:MISSING_ARGUMENT"),
        ("V15", "get_today", {"date": "2027-01-01"}, "REJECTED:EXTRA_ARGUMENT"),
        ("V16", "get_fx_rate", {}, "REJECTED:UNKNOWN_TOOL"),
    ]:
        check(cid, f"{name}({args})", rejected(lambda: dispatch(ctx, cur, name, args)), exp)
    try:
        dispatch(ctx, cur, "compare_products", {"product_codes": ["FB-DEP-12M"]})
        cands = []
    except ToolCallRejected as e:
        cands = e.candidates
    check("V17", "NEED_EXACTLY_TWO 는 후보 목록을 싣는다(되묻기 입력)", len(cands), 7)
    log()


def section_routes(cur, ctx) -> None:
    log("[R] 경로별 바인딩 — 허용 목록 밖은 스키마를 싣지 않고 실행도 거부")
    check("R1", "faq · rag · refuse · oos 스키마 0개", [len(schemas_for(r)) for r in ("faq", "rag", "refuse", "oos")], [0, 0, 0, 0])
    check("R2", "db 8개 · compound 5개", (len(schemas_for("db")), sorted(s["name"] for s in schemas_for("compound"))),
          (8, ["calculate", "get_accounts", "get_loans", "get_rate", "get_today"]))
    check("R3", "faq 에서 get_rate -> 거부", rejected(lambda: dispatch(ctx, cur, "get_rate", {}, route="faq")), "REJECTED:NOT_BOUND")
    check("R4", "compound 에서 get_transactions -> 거부",
          rejected(lambda: dispatch(ctx, cur, "get_transactions", {}, route="compound")), "REJECTED:NOT_BOUND")
    check("R5", "db 에서 get_rate -> 실행", rejected(lambda: dispatch(ctx, cur, "get_rate", {}, route="db")), "ACCEPTED")
    check("R6", "경로 표가 툴 등록부 밖 이름을 담지 않는다", sorted({t for ts in ROUTE_TOOLS.values() for t in ts} - set(TOOLS)), [])
    log()


def section_masking() -> None:
    log("[M] 입력 마스킹 — 지워야 할 것 · 지우면 안 되는 것")
    for cid, text, exp in [
        ("M1", "제 번호는 010-2345-6789인데요", "제 번호는 [연락처]인데요"),
        ("M2", "502-101-284613이고 잔액 알려줘", "[계좌번호]이고 잔액 알려줘"),
        ("M3", "엄마 계좌 502-101-530927으로 보내줘", "엄마 계좌 [계좌번호]으로 보내줘"),
        ("M4", "주민번호 900101-1234567이에요", "주민번호 [주민등록번호]이에요"),
        ("M5", "01023456789로 연락 주세요", "[연락처]로 연락 주세요"),
        ("M6", "502101284613 계좌", "[계좌번호] 계좌"),
        ("M7", "9001011234567", "[주민등록번호]"),
        ("N1", "정기예금 12개월 3.10%면 2,000만원에 이자 얼마?", "정기예금 12개월 3.10%면 2,000만원에 이자 얼마?"),
        ("N2", "2026-03-16에 가입했고 잔액 20000000원", "2026-03-16에 가입했고 잔액 20000000원"),
        ("N3", "AC-1002 계좌 만기가 언제예요", "AC-1002 계좌 만기가 언제예요"),
    ]:
        check(cid, text, masking.mask(text)[0], exp)
    log()


def section_pii_scan(cur, ctxs) -> None:
    log("[S] 툴 반환 PII 스캔 — 5명 × 툴 전종 · 패턴(P) + 실제 값(V)")
    cur.execute("SELECT account_no FROM accounts")
    acct_nos = {r["account_no"] for r in cur.fetchall()}
    cur.execute("SELECT phone FROM customers")
    phones = {r["phone"] for r in cur.fetchall() if r["phone"]}
    real = {v for x in acct_nos | phones for v in (x, x.replace("-", ""))}

    def scan(blob: str) -> int:
        return sum(masking.find(blob).values()) + sum(1 for v in real if v in blob)

    calls = [("get_accounts", {}), ("get_loans", {}), ("get_transactions", {"limit": 50}), ("get_rate", {}),
             ("get_products", {}), ("compare_products", {"product_codes": ["FB-DEP-12M", "FB-SAVE-12M"]}),
             ("get_today", {})]
    total, hits = 0, 0
    for cid_, ctx in ctxs.items():
        cur.execute("SELECT account_id, account_type FROM accounts WHERE customer_id = %s", (cid_,))
        own = cur.fetchall()
        extra = [("calculate", {"kind": "remaining_days", "account_id": a["account_id"]}) for a in own]
        cur.execute("SELECT loan_id FROM loans WHERE customer_id = %s", (cid_,))
        extra += [("calculate", {"kind": k, "loan_id": r["loan_id"]}) for r in cur.fetchall()
                  for k in ("prepayment_fee", "overdue_charge")]
        for name, args in calls + extra:
            blob = json.dumps(to_jsonable(dispatch(ctx, cur, name, args)), ensure_ascii=False)
            total += 1
            hits += scan(blob)
    check("S1", f"툴 반환 {total}건 직렬화 — PII 검출 계", hits, 0)
    # G-A0 — 결함 쿼리(account_no 를 SELECT)를 같은 스캐너에 넣는다
    cur.execute("SELECT account_id, account_no, balance FROM accounts WHERE customer_id = 'C001'")
    bad = json.dumps(to_jsonable(list(cur.fetchall())), ensure_ascii=False)
    check("S2", "결함 쿼리(account_no 포함) 결과를 스캐너가 잡는가", scan(bad) > 0, True)
    log()


def main() -> int:
    url = personal.db_url()
    if not url:
        print("DATABASE_URL 이 비어 있다.")
        return 2
    from datetime import datetime

    log(f"# 툴 8종 확인 (D-13) — {datetime.now().strftime('%Y-%m-%d %H:%M')} · AS_OF_DATE={os.getenv('AS_OF_DATE', '2026-12-10')}")
    section_calc()
    section_masking()
    with psycopg.connect(url, row_factory=dict_row, connect_timeout=15) as conn:
        conn.read_only = True
        with conn.cursor() as cur:
            cur.execute("SELECT customer_id, name FROM customers ORDER BY customer_id")
            ctxs = {r["customer_id"]: ToolContext.from_session(session.resolve(session.cookie_value(
                session.create(customer_id=r["customer_id"], name=r["name"])))) for r in cur.fetchall()}
            c1 = ctxs["C001"]
            section_public(cur, c1)
            section_calculate(cur, ctxs)
            section_validate(cur, c1)
            section_routes(cur, c1)
            section_pii_scan(cur, ctxs)
        conn.rollback()

    bad = [c for c, ok in RESULTS if not ok]
    log(f"합계: {len(RESULTS) - len(bad)} / {len(RESULTS)} 기대대로" + ("" if not bad else f" · 불일치 {bad}"))
    out_dir = ROOT / "data" / "logs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"tools_check_{datetime.now().strftime('%Y%m%d_%H%M')}.log"
    out.write_text("\n".join(LINES) + "\n", encoding="utf-8")
    print(f"\n로그 저장: {out.relative_to(ROOT)}")
    return 0 if not bad else 1


if __name__ == "__main__":
    raise SystemExit(main())
