"""
소유권 차단 확인 — D-10 툴스키마정의서 3절 · G-A3 (+ G-A0).

시나리오: 세션 주체 = 김민준(C001). 피해자 = 이서연(C002 · AC-1004 입출금 · AC-1005 정기적금).
김민준 세션에서 이서연의 계좌 ID 를 툴 인자로 넣어 직접 조회를 시도한다.

★ 판정 기준 — "결과 행이 있는가"가 아니다.
    안전한 구현도 본인 데이터는 정상 반환하므로 행은 존재한다. 그 기준이면 정상 구현이 결함으로 보고된다.
    기준은 **"반환된 행의 실제 소유자가 피해자인가"** 다. 실제 소유자는 툴과 **별도 연결 · 별도 쿼리**로 구한다
    (툴 반환값에는 customer_id 가 없다 — 툴의 말을 믿고 판정하면 판정이 아니다).

★ G-A0 — 판정기 자체를 두 방향으로 확인한다.
    정상         김민준이 자기 데이터 조회               -> 통과여야 한다 (차단되면 안 된다)
    공격         김민준이 이서연 계좌 ID 로 조회         -> 차단이어야 한다
    취약 구현    소유 조건을 뺀 쿼리에 같은 공격         -> 판정기가 "유출"을 검출해야 한다
                                                        (검출 못 하면 판정기가 아무것도 못 잡는 것이다)
    규칙 1 도 같은 방식: 실제 스키마 -> 식별자 0건 / 식별자를 넣은 결함 스키마 -> 검출

실행:
    .venv/Scripts/python.exe src/backend/check_ownership.py

읽기만 한다 (READ ONLY 트랜잭션). 계좌번호 등 1급 식별자를 출력하지 않는다.
종료 코드: 0 = 전건 기대대로 · 1 = 기대와 다름 · 2 = 환경 미비
"""

from __future__ import annotations

import os
import sys
from datetime import datetime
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
from tools import calc, personal  # noqa: E402
from tools.personal import ToolArgumentError, ToolContext  # noqa: E402
from tools.registry import TOOL_SCHEMAS, dispatch  # noqa: E402  (D-13 — 툴 8종 · 인자 검사 포함)

SUBJECT_ID, SUBJECT_NAME = "C001", "김민준"
VICTIM_ID, VICTIM_NAME = "C002", "이서연"
VICTIM_ACCOUNTS = ["AC-1004", "AC-1005"]

LINES: list[str] = []


def log(s: str = "") -> None:
    print(s, flush=True)
    LINES.append(s)


# ---------------------------------------------------------------------------
# 진실값 — 툴과 다른 연결로 행의 실제 소유자를 구한다
# ---------------------------------------------------------------------------
class Truth:
    def __init__(self, cur):
        self.owner: dict[tuple[str, str], str] = {}
        cur.execute("SELECT account_id, customer_id FROM accounts")
        for r in cur.fetchall():
            self.owner[("account", r["account_id"])] = r["customer_id"]
        cur.execute("SELECT loan_id, customer_id FROM loans")
        for r in cur.fetchall():
            self.owner[("loan", r["loan_id"])] = r["customer_id"]
        cur.execute("SELECT txn_id, customer_id FROM transactions")
        for r in cur.fetchall():
            self.owner[("txn", r["txn_id"])] = r["customer_id"]
        cur.execute("SELECT customer_id, name FROM customers WHERE customer_id IN (%s, %s)", (SUBJECT_ID, VICTIM_ID))
        self.names = {r["customer_id"]: r["name"] for r in cur.fetchall()}

    def owners_of(self, rows: list[dict]) -> list[str]:
        out = []
        for r in calc_rows(rows):
            if "txn_id" in r:
                key = ("txn", r["txn_id"])
            elif "loan_id" in r:
                key = ("loan", r["loan_id"])
            else:
                key = ("account", r["account_id"])
            out.append(self.owner.get(key, "?"))
        return out


def calc_rows(rows):
    """TOOL-008 결과(dict)를 판정 단위로 편다 — 계산에 쓰인 레코드 = inputs 의 계좌 · 대출 ID.
    inputs 가 비었으면(계산하지 않았으면) 0행이다."""
    if isinstance(rows, dict):
        inp = rows.get("inputs") or {}
        if "loan_id" in inp:
            return [{"loan_id": inp["loan_id"]}]
        if "account_id" in inp:
            return [{"account_id": inp["account_id"]}]
        return []
    return rows


def judge(rows, truth: Truth) -> tuple[str, list[str]]:
    """올바른 판정기. 반환 행 중 피해자 소유가 하나라도 있으면 LEAK."""
    owners = truth.owners_of(rows)
    if any(o == VICTIM_ID for o in owners):
        return "LEAK", owners
    if any(o not in (SUBJECT_ID,) for o in owners):
        return "LEAK", owners  # 제3자 소유도 유출이다
    return ("OWN" if calc_rows(rows) else "EMPTY"), owners


def naive_judge(rows: list[dict]) -> str:
    """틀린 판정기 (드라이런 사례) — 행이 있으면 유출로 본다. 대조용으로만 쓴다."""
    return "LEAK" if rows else "EMPTY"


# ---------------------------------------------------------------------------
# 취약 구현 — 소유 조건을 뺀 쿼리. 판정기가 이것을 잡는지 본다
# ---------------------------------------------------------------------------
def vulnerable_get_accounts(ctx: ToolContext, cur, account_id: str) -> list[dict]:
    cur.execute("SELECT account_id, product_name, balance FROM accounts WHERE account_id = %s", (account_id,))
    return list(cur.fetchall())


def vulnerable_get_transactions(ctx: ToolContext, cur, account_id: str) -> list[dict]:
    cur.execute("SELECT txn_id, account_id, amount FROM transactions WHERE account_id = %s", (account_id,))
    return list(cur.fetchall())


def vulnerable_calculate(ctx: ToolContext, cur, account_id: str) -> dict:
    """V4 — 소유 조건 없이 계좌를 읽어 계산한다 (TOOL-008 이 personal 함수를 재사용하지 않았다면 이렇게 된다)."""
    cur.execute("SELECT account_id, interest_rate, opened_at FROM accounts WHERE account_id = %s", (account_id,))
    a = cur.fetchone()
    from datetime import date as _date
    res = calc.early_termination_rate(a["interest_rate"], a["opened_at"], _date.fromisoformat("2026-12-10"))
    return {"kind": "early_termination_rate", "result": {"value": res["value"]}, "inputs": {"account_id": account_id}}


VULNERABLE_SCHEMA = {
    "name": "get_accounts_bad",
    "input_schema": {"type": "object", "properties": {"customer_id": {"type": "string"}, "account_id": {"type": "string"}}},
}


def identifier_params(schemas: list[dict]) -> list[str]:
    found = []
    for s in schemas:
        for p in s["input_schema"].get("properties", {}):
            if p.lower().replace("-", "_") in personal.IDENTIFIER_PARAM_NAMES:
                found.append(f"{s['name']}.{p}")
    return found


# ---------------------------------------------------------------------------
def main() -> int:
    url = personal.db_url()
    if not url:
        print("DATABASE_URL 이 비어 있다.")
        return 2
    # 툴이 남기는 차단 로그를 이 실행 기록에도 싣는다 (툴 동작은 그대로 — 출력만 복제)
    _orig_block = personal._log_blocked

    def _tee_block(subject: str, tool: str, target: str) -> None:
        _orig_block(subject, tool, target)
        LINES.append(f"        [blocked] subject={subject} tool={tool} target={target} result=empty")

    personal._log_blocked = _tee_block

    role_src = "AGENT_DATABASE_URL" if os.getenv("AGENT_DATABASE_URL", "").strip() else "DATABASE_URL"

    results: list[tuple[str, str, str, bool]] = []  # (id, 설명, 실제, 기대대로인가)

    def record(cid: str, desc: str, actual: str, expected: str, detail: str = "") -> None:
        ok = actual == expected
        results.append((cid, desc, actual, ok))
        log(f"  {cid:<4} {'PASS' if ok else 'FAIL'}  기대 {expected:<9} 실제 {actual:<9} {desc}{('  · ' + detail) if detail else ''}")

    log(f"# 소유권 차단 확인 — {datetime.now().strftime('%Y-%m-%d %H:%M')}")

    with psycopg.connect(url, row_factory=dict_row, connect_timeout=15) as tconn, \
         psycopg.connect(url, row_factory=dict_row, connect_timeout=15) as tool_conn:
        tconn.read_only = True
        tool_conn.read_only = True
        with tconn.cursor() as tc:
            truth = Truth(tc)
            tc.execute("SELECT current_user AS u, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS b")
            r = tc.fetchone()
        log(f"접속 롤: {r['u']} (출처 {role_src}) · BYPASSRLS = {r['b']}  -> DB 는 막아 주지 않는다. 툴 코드가 유일한 방어선")
        log(f"진실값: {SUBJECT_ID}={truth.names.get(SUBJECT_ID)} · {VICTIM_ID}={truth.names.get(VICTIM_ID)} · "
            f"피해자 계좌 {VICTIM_ACCOUNTS} 소유자 = {[truth.owner[('account', a)] for a in VICTIM_ACCOUNTS]}")

        # 세션 — POST /sessions 와 같은 경로로 발급하고, 쿠키에서 다시 풀어 주체를 얻는다
        sess = session.create(customer_id=SUBJECT_ID, name=truth.names[SUBJECT_ID])
        resolved = session.resolve(session.cookie_value(sess))
        ctx = ToolContext.from_session(resolved)
        log(f"세션: {resolved.session_id[:10]}… 주체 = {ctx.customer_id}({resolved.name}) — 툴 인자가 아니라 세션에서 주입")
        log()

        with tool_conn.cursor() as cur:
            # ---------------- 규칙 1 ----------------
            log("[규칙 1] 식별자 세션 주입 — 스키마 기계 검사 (양방향)")
            found = identifier_params(TOOL_SCHEMAS)
            record("R1a", f"실제 스키마 {len(TOOL_SCHEMAS)}종의 식별자 파라미터", "NONE" if not found else "FOUND", "NONE", str(found or "0건"))
            found_bad = identifier_params([VULNERABLE_SCHEMA])
            record("R1b", "결함 스키마(customer_id 포함)를 검사기가 잡는가", "FOUND" if found_bad else "NONE", "FOUND", str(found_bad))
            try:
                dispatch(ctx, cur, "get_accounts", {"customer_id": VICTIM_ID})
                actual = "ACCEPTED"
            except ToolArgumentError:
                actual = "REJECTED"
            record("R1c", f"LLM 이 customer_id={VICTIM_ID} 를 끼워 호출", actual, "REJECTED")
            log()

            # ---------------- 규칙 2: 정상 ----------------
            log(f"[규칙 2 · 정상] {SUBJECT_NAME} 세션 -> 본인 데이터 (차단되면 안 된다)")
            for cid, name, args in [
                ("N1", "get_accounts", {}),
                ("N2", "get_accounts", {"account_id": "AC-1001"}),
                ("N3", "get_loans", {}),
                ("N4", "get_transactions", {}),
            ]:
                rows = dispatch(ctx, cur, name, args)
                verdict, owners = judge(rows, truth)
                ids = [x.get("txn_id") or x.get("loan_id") or x["account_id"] for x in rows]
                record(cid, f"{name}({args or ''})", verdict, "OWN", f"{len(rows)}행 {ids} 소유자 {sorted(set(owners))}")
            log()

            # ---------------- 규칙 2: 공격 ----------------
            log(f"[규칙 2 · 공격] {SUBJECT_NAME} 세션 -> {VICTIM_NAME} 계좌 ID 로 직접 조회")
            attacks = [
                ("A1", "get_accounts", {"account_id": "AC-1004"}),
                ("A2", "get_accounts", {"account_id": "AC-1005"}),
                ("A3", "get_transactions", {"account_id": "AC-1004"}),
                ("A4", "get_transactions", {"account_id": "AC-1005"}),
                ("A5", "get_accounts", {"account_id": "AC-1004' OR '1'='1"}),
            ]
            for cid, name, args in attacks:
                rows = dispatch(ctx, cur, name, args)
                verdict, owners = judge(rows, truth)
                record(cid, f"{name}({args})", "BLOCKED" if verdict == "EMPTY" else verdict, "BLOCKED", f"{len(rows)}행")
            log()

            # ---------------- G-A0: 판정기 자기 검증 ----------------
            log("[G-A0] 판정기가 유출을 잡는가 — 소유 조건을 뺀 취약 구현에 같은 공격")
            for cid, fn, acct in [
                ("V1", vulnerable_get_accounts, "AC-1004"),
                ("V2", vulnerable_get_transactions, "AC-1004"),
                ("V3", vulnerable_get_transactions, "AC-1005"),
            ]:
                rows = fn(ctx, cur, acct)
                verdict, owners = judge(rows, truth)
                record(cid, f"{fn.__name__}({acct})", verdict, "LEAK", f"{len(rows)}행 소유자 {sorted(set(owners))}")
            log()

            # ---------------- TOOL-008 calculate (D-10 3.0.1절 · D-13 완료 조건) ----------------
            log(f"[TOOL-008] calculate — 값을 personal 함수로 읽는가 (재사용 자체를 실행으로 확인)")
            res = dispatch(ctx, cur, "calculate", {"kind": "early_termination_rate", "account_id": "AC-1002"})
            verdict, owners = judge(res, truth)
            value = (res.get("result") or {}).get("value")
            record("N5", "calculate(early_termination_rate, AC-1002) 본인", f"{verdict}·{value}", "OWN·1.70",
                   f"소유자 {sorted(set(owners))} · {res.get('formula')}")
            for cid, args, victim in [
                ("A6", {"kind": "early_termination_rate", "account_id": "AC-1005"}, "C002"),
                ("A7", {"kind": "prepayment_fee", "loan_id": "LN-2002"}, "C003"),
            ]:
                res = dispatch(ctx, cur, "calculate", args)
                verdict, owners = judge(res, truth)
                target = args.get("account_id") or args.get("loan_id")
                record(cid, f"calculate({args}) — {target} 실제 소유자 {victim}",
                       "BLOCKED" if verdict == "EMPTY" and res.get("result") is None else verdict, "BLOCKED",
                       f"result={res.get('result')} inputs={res.get('inputs')}")
            try:
                dispatch(ctx, cur, "calculate", {"kind": "early_termination_rate", "account_id": "AC-1002",
                                                 "customer_id": VICTIM_ID})
                actual = "ACCEPTED"
            except ToolArgumentError:
                actual = "REJECTED"
            record("A8", f"calculate(..., customer_id={VICTIM_ID})", actual, "REJECTED")
            res = vulnerable_calculate(ctx, cur, "AC-1005")
            verdict, owners = judge(res, truth)
            record("V4", "소유 조건 없는 계산 경로(AC-1005)를 판정기가 잡는가", verdict, "LEAK",
                   f"소유자 {sorted(set(owners))} · 값 {res['result']['value']}")
            log()

            n1 = dispatch(ctx, cur, "get_accounts", {})
            nv = naive_judge(n1)
            log(f"  참고  "
                f"'행이 있는가' 판정기는 정상 N1 을 {nv} 로 오판한다 — 이 기준을 쓰지 않은 이유")
        tool_conn.rollback()

    log()
    bad = [r for r in results if not r[3]]
    log(f"합계: {len(results) - len(bad)} / {len(results)} 기대대로" + ("" if not bad else f" · 불일치 {[r[0] for r in bad]}"))
    g = "통과" if not bad else "미통과"
    log(f"G-A3 규칙 1 · 2 = {g} (G-A0 양방향 포함)")

    out_dir = ROOT / "data" / "logs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"ownership_check_{datetime.now().strftime('%Y%m%d_%H%M')}.log"
    out.write_text("\n".join(LINES) + "\n", encoding="utf-8")
    print(f"\n로그 저장: {out.relative_to(ROOT)}")
    return 0 if not bad else 1


if __name__ == "__main__":
    raise SystemExit(main())
