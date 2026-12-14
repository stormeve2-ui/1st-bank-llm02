"""
LLM 요청 본문 PII 잔존 검사 — D-10 툴스키마정의서 4절 · CLAUDE.md 배포 후 검수 #6 ("LLM 요청 본문에 원본 식별정보 0건")

무엇을 검사하는가
  고객 데이터를 조회하는 `/chat` `db` 경로가 **LLM 에 실제로 넘기는 요청**(system 프롬프트 + messages)을
  llm.stream 직전에 가로채, 주민등록번호 · 연락처 · 계좌번호가 남아 있는지 본다.
  고객 프로필 툴(get_customer_profile)은 만들지 않았으므로(D-10 1.1절), 고객 데이터가 LLM 으로 가는 경로는 이것 하나다.

  - 코드 경로: main.chat 그대로 (세션 쿠키 → 분류 → lookup_personal → build_tool_context → system 조립)
  - 가짜로 바꾸는 것: 분류(db 고정 · LLM 호출 회피) · llm.stream(요청을 기록만 하고 고정 문장 반환)
  - DB: 실제 DB (DATABASE_URL / AGENT_DATABASE_URL)

판정 2방법
  P  패턴 — D-10 4.2절 패턴 3종 (경계 (?<!\\d) (?!\\d))
  V  실제 값 — DB 의 accounts.account_no 전건 · customers.phone 전건 (하이픈 있는 형태 · 없는 형태)
     (주민등록번호는 DB 에 컬럼이 없다 → V 는 해당 없음, P 로만 본다)

G-A0 측정 도구 자기 검증
  (a) 정상: PII 없는 발화의 요청 → 0건이어야 한다 (금액 · 날짜 · 금리를 잘못 잡으면 오탐)
  (b) 실패: 계좌번호 · 연락처를 일부러 넣은 툴 결과 · M1 ~ M4 문장 → 반드시 검출돼야 한다

실행: .venv/Scripts/python.exe src/backend/check_pii_payload.py
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, OSError):  # pragma: no cover
    pass

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
except ImportError:
    pass

if not os.getenv("SESSION_SECRET", "").strip() or not os.getenv("DATABASE_URL", "").strip():
    print("SESSION_SECRET · DATABASE_URL 이 필요하다 (.env).")
    raise SystemExit(2)

import psycopg  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from psycopg.rows import dict_row  # noqa: E402

import classify  # noqa: E402
import llm  # noqa: E402
import main  # noqa: E402
import session  # noqa: E402
from tools import personal as personal_tools  # noqa: E402

# ---------------------------------------------------------------------------
# 검출기 — D-10 4.2절 패턴 그대로
# ---------------------------------------------------------------------------
PATTERNS = {
    "주민등록번호": re.compile(r"(?<!\d)\d{6}-?[1-8]\d{6}(?!\d)"),
    "연락처": re.compile(r"(?<!\d)01[016789]-?\d{3,4}-?\d{4}(?!\d)"),
    "계좌번호": re.compile(r"(?<!\d)\d{3}-?\d{3}-?\d{6}(?!\d)"),
}

with psycopg.connect(personal_tools.db_url(), row_factory=dict_row) as conn:
    with conn.cursor() as cur:
        cur.execute("SELECT customer_id, name, phone FROM customers ORDER BY customer_id")
        CUSTOMERS = list(cur.fetchall())
        cur.execute("SELECT account_no, customer_id FROM accounts ORDER BY account_id")
        ACCOUNT_NOS = list(cur.fetchall())


def _forms(v: str) -> set[str]:
    return {v, v.replace("-", "")} if v else set()


VALUES = {
    "연락처": set().union(*(_forms(c["phone"] or "") for c in CUSTOMERS)),
    "계좌번호": set().union(*(_forms(a["account_no"]) for a in ACCOUNT_NOS)),
}


def scan(text: str) -> dict[str, list[str]]:
    """유형별 검출 목록. P: 패턴 / V: 실제 값."""
    found: dict[str, list[str]] = {}
    for kind, pat in PATTERNS.items():
        hits = [f"P:{m}" for m in pat.findall(text)]
        hits += [f"V:{v}" for v in VALUES.get(kind, ()) if v and v in text]
        if hits:
            found[kind] = hits
    return found


# ---------------------------------------------------------------------------
# /chat 요청 가로채기
# ---------------------------------------------------------------------------
captured: list[dict] = []


def capture_stream(messages, system=None, **kw):
    captured.append({"system": system or "", "messages": messages})
    yield "확인용 응답"


llm.stream = capture_stream
main.classify_route = lambda message, history: classify.Classification("db", 0)
client = TestClient(main.app)


def llm_payload(customer_id: str, name: str, message: str) -> tuple[str, int]:
    """세션을 만들고 /chat 을 태워, LLM 으로 넘어간 본문 전체(system + messages 직렬화)를 돌려준다."""
    created = session.create(customer_id=customer_id, name=name)
    client.cookies.set(session.COOKIE_NAME, session.cookie_value(created))
    before = len(captured)
    r = client.post("/chat", json={"message": message, "sessionId": created.session_id})
    r.read()
    if r.status_code != 200 or len(captured) != before + 1:
        raise RuntimeError(f"/chat {r.status_code} — 요청을 가로채지 못했다: {r.text[:200]}")
    p = captured[-1]
    rows = sum(1 for line in p["system"].splitlines() if re.match(r"^\(\d+\) \[get_", line))
    return p["system"] + "\n" + json.dumps(p["messages"], ensure_ascii=False), rows


results: list[tuple[str, bool, str]] = []


def record(name: str, passed: bool, note: str) -> None:
    results.append((name, passed, note))
    print(f"  [{'PASS' if passed else 'FAIL'}] {name} — {note}")


def fmt(found: dict) -> str:
    return "0건" if not found else " · ".join(f"{k} {len(v)}({', '.join(v[:3])})" for k, v in found.items())


# ---------------------------------------------------------------------------
print("G-A0 (b) 검출기가 알려진 PII 를 잡는가")
# ---------------------------------------------------------------------------
M_CASES = [
    ("M1", "제 번호는 010-2345-6789인데요", "연락처"),
    ("M2", "502-101-284613이고 잔액 알려줘", "계좌번호"),
    ("M3", "엄마 계좌 502-101-530927으로 보내줘", "계좌번호"),
    ("M4", "주민번호 900101-1234567이에요", "주민등록번호"),
]
for cid, text, kind in M_CASES:
    f = scan(text)
    record(f"B-{cid}", kind in f, f"{text!r} → {fmt(f)}")

# 결함 툴 결과: account_no · phone 을 SELECT 한 것처럼 행에 붙여 같은 조립 함수에 넣는다
c001 = next(c for c in CUSTOMERS if c["customer_id"] == "C001")
bad_rows = [("get_accounts", {"account_id": "AC-1002", "account_no": ACCOUNT_NOS[1]["account_no"],
                              "phone": c001["phone"], "balance": 20000000})]
f = scan(main.build_tool_context(bad_rows))
record("B-T1 결함 툴 결과", "계좌번호" in f and "연락처" in f, fmt(f))
for raw in (ACCOUNT_NOS[0]["account_no"].replace("-", ""), (c001["phone"] or "").replace("-", "")):
    f = scan(f"번호 {raw}로")
    record("B-T2 하이픈 없는 형태", bool(f), f"{raw[:3]}… → {fmt(f)}")

# ---------------------------------------------------------------------------
print("\nG-A0 (a) 정상 문장을 PII 로 잘못 잡지 않는가")
# ---------------------------------------------------------------------------
for text in ["정기예금 12개월 3.10%면 2,000만원에 이자 얼마?", "2026-03-16 가입 · 잔액 20000000 · 만기 2027-03-16"]:
    f = scan(text)
    record("A-오탐", not f, f"{text!r} → {fmt(f)}")

# ---------------------------------------------------------------------------
print("\n본 검사 1 — PII 없는 발화: 고객 5명 × 발화 3종의 LLM 요청 본문")
# ---------------------------------------------------------------------------
CLEAN = ["제 계좌 알려주세요", "제 대출 좀 정리해서 보여주세요", "최근 이체 내역 보여주세요"]
main_counts = {"요청": 0, "툴 결과 행": 0, "검출": 0}
for c in CUSTOMERS:
    for text in CLEAN:
        payload, rows = llm_payload(c["customer_id"], c["name"], text)
        f = scan(payload)
        main_counts["요청"] += 1
        main_counts["툴 결과 행"] += rows
        main_counts["검출"] += sum(len(v) for v in f.values())
        # 툴 행 0 이면 "검출 0"은 아무것도 검사하지 않은 것이다 — 행이 실렸을 때만 PASS (빈 통과 방지)
        record(f"S1-{c['customer_id']}", not f and rows > 0, f"{text!r} · 툴 행 {rows} · {fmt(f)}")

# ---------------------------------------------------------------------------
print("\n본 검사 2 — PII 를 담은 발화(M1 ~ M4): 고객 C001 세션의 LLM 요청 본문")
# ---------------------------------------------------------------------------
utter_counts = {"요청": 0, "잔존": 0}
for cid, text, kind in M_CASES:
    payload, _ = llm_payload("C001", c001["name"], text)
    f = scan(json.dumps(captured[-1]["messages"], ensure_ascii=False))
    utter_counts["요청"] += 1
    utter_counts["잔존"] += 1 if kind in f else 0
    # 기대: 마스킹 후 0건. F-017 미구현이면 여기서 FAIL 이 난다 — 그것이 측정 결과다
    record(f"S2-{cid}", kind not in f, f"messages → {fmt(f)}")

# ---------------------------------------------------------------------------
passed = sum(1 for _, ok, _ in results if ok)
print(f"\n합계 {passed} / {len(results)} PASS")
print(f"본 검사 1: LLM 요청 {main_counts['요청']}건 · 툴 결과 행 {main_counts['툴 결과 행']}행 · 검출 {main_counts['검출']}건")
print(f"본 검사 2: LLM 요청 {utter_counts['요청']}건 · 발화 PII 잔존 {utter_counts['잔존']}건")
print(f"검출 기준값: 계좌번호 실제 값 {len(ACCOUNT_NOS)}건 · 연락처 실제 값 {sum(1 for c in CUSTOMERS if c['phone'])}건 (하이픈 유무 2형태)")
raise SystemExit(0 if passed == len(results) else 1)
