"""
/chat 최소판 확인 — D-06 (증분 1).

check_llm.py 가 "제공자가 붙는가"를 보는 것처럼, 이 스크립트는 "/chat 계약이 지켜지는가"를 본다.
DB 없이 돈다 — 세션을 엔드포인트가 아니라 session.py 저장소에 직접 넣기 때문이다.
POST /sessions 는 고객 이름을 DB 에서 읽으므로 D-08 전에는 500 이 정상이고(D-02 API-006 주석),
그 때문에 화면으로는 증분 1 의 환각 재현을 아직 태울 수 없다. 이 스크립트가 그 공백을 메운다.

★ G-A0 — 측정 도구를 두 방향으로 확인한다.
    (a) 정상 케이스가 정상으로 판정되는가   meta -> delta -> done · 본문이 실제로 들어온다
    (b) 알려진 실패 케이스가 실패로 판정되는가  쿠키 없음 401 · 빈 입력 400 · 타인 세션 404
                                              제공자 불가 503 · 스트림 중단 error 이벤트
    한 방향만 본 측정은 실패를 통과시킨다.

실행:
    python src/backend/check_chat.py
    LLM_PROVIDER=ollama LLM_MODEL=qwen2.5:1.5b python src/backend/check_chat.py   # 키 없이 (a) 까지 확인

종료 코드: 0 = 전건 통과 · 1 = 실패 있음 · 2 = 환경 미비(기동 불가)
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Windows 콘솔 기본 코드페이지(cp949)가 일부 문자를 못 찍어 측정이 아니라 출력에서 죽는다.
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, OSError):  # pragma: no cover
    pass

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
except ImportError:
    pass

if not os.getenv("SESSION_SECRET", "").strip():
    print("SESSION_SECRET 이 비어 있다. 서버가 기동을 거부하는 상태다 (D-03 4.2절 · 설계대로다).")
    print('  생성: python -c "import secrets;print(secrets.token_urlsafe(32))"')
    print("  그 값을 .env 의 SESSION_SECRET= 에 넣고 다시 실행한다.")
    raise SystemExit(2)

try:
    from fastapi.testclient import TestClient
except ImportError:
    print("TestClient 를 쓸 수 없다. pip install -r src/backend/requirements.txt 로 httpx 를 맞춘다.")
    raise SystemExit(2)

import llm
import main
import session

client = TestClient(main.app)

# 증분 2 D-09 — /chat 이 매 턴 검색한다. 이 스크립트는 DB 없이 돌아야 하므로 검색을 가짜로 바꿔 끼운다.
# 실제 검색은 아래 "RAG 연결 (D-09)" 절에서 DATABASE_URL 이 있을 때만 따로 확인한다.
from rag.search import Hit  # noqa: E402

real_retrieve = main.retrieve


def fake_hit(rank: int, article: str, title: str | None, content: str, product: str = "FB-DEPOSIT-2026") -> Hit:
    doc_id = "약관_예금거래" if "DEPOSIT" in product else "약관_가계대출거래"
    return Hit(rank, doc_id, product, article, title, content, 0.0, rank, None, None, None, None, rank,
               effective_date="2026-07-01")


FAKE_HITS = [
    fake_hit(1, "제10조 제1항", "중도해지이율", "본문 {article} 중괄호가 그대로 남아야 한다"),
    fake_hit(2, "제5조 제1항", None, "조 제목이 NULL 인 행"),
]
main.retrieve = lambda message: FAKE_HITS

# [SKIP] 2026-12-14 임시 분기 — /chat 이 먼저 분류한다. 분류는 LLM 호출이므로 위 절들은 rag 고정으로 두고,
# 분기 자체는 아래 "임시 분기" 절에서 따로 확인한다.
import classify  # noqa: E402

main.classify_route = lambda message, history: classify.Classification("rag", 0)

results: list[tuple[str, bool, str]] = []


# ★ 컨텍스트 블록 판정은 '머리줄이 한 줄 전체로 있는가'로 한다. system.md 본문이 '[근거 자료]' 라는 낱말을
#   문장 안에서 언급하므로, 부분 문자열 검사는 컨텍스트가 빠져도 '있다'로, 붙어도 '없다'로 틀린다(2026-12-14 발견).
def rag_block(system: str) -> bool:
    return "[근거 자료]" in system.splitlines()


def tool_block(system: str) -> bool:
    return "[조회 결과]" in system.splitlines()


def record(name: str, passed: bool, note: str) -> None:
    results.append((name, passed, note))
    print(f"  [{'PASS' if passed else 'FAIL'}] {name} — {note}")


def new_cookie(customer_id: str = "C001", name: str = "확인용") -> tuple[str, str]:
    """세션을 저장소에 직접 만든다 — 엔드포인트를 우회하는 것이 아니라, DB 조회만 건너뛴다.

    주체는 여기서도 session.py 가 정한다. 요청 본문 · 쿼리에 식별자를 넣는 경로는 만들지 않는다(G-A3).
    """
    created = session.create(customer_id=customer_id, name=name)
    return created.session_id, session.cookie_value(created)


def read_stream(response) -> dict:
    """SSE 블록을 이벤트별로 모은다. 판정 기준을 명시적으로 둔다 —
    "응답이 왔는가"로 판정하면 빈 스트림도 통과한다(드라이런 측정 오류 2번과 같은 함정)."""
    events: dict[str, list[str]] = {}
    order: list[str] = []
    buffer = ""
    for chunk in response.iter_text():
        buffer += chunk
    for block in buffer.split("\n\n"):
        event = None
        data_lines = []
        for line in block.split("\n"):
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].lstrip())
        if event:
            events.setdefault(event, []).append("\n".join(data_lines))
            order.append(event)
    return {"events": events, "order": order}


print("\n== (a) 정상 케이스 ==")
session_id, cookie = new_cookie()
client.cookies.set(session.COOKIE_NAME, cookie)
with client.stream(
    "POST", "/chat", json={"message": "안녕하세요. 한 문장으로 인사해 주세요.", "sessionId": session_id}
) as response:
    if response.status_code != 200:
        response.read()
        record(
            "정상 스트림",
            False,
            f"HTTP {response.status_code} — 생성 LLM 이 붙어 있지 않으면 503 이다. "
            "LLM_PROVIDER=ollama 로 태우거나 ANTHROPIC_API_KEY 를 채운다",
        )
    else:
        collected = read_stream(response)
        body = "".join(collected["events"].get("delta", []))
        has_meta = collected["order"][:1] == ["meta"]
        has_done = collected["order"][-1:] == ["done"]
        ok = has_meta and has_done and len(body) > 0
        record(
            "정상 스트림",
            ok,
            f"순서 meta={has_meta} done={has_done} · delta {len(collected['events'].get('delta', []))}건 · 본문 {len(body)}자",
        )

print("\n== (b) 알려진 실패 케이스 ==")

client.cookies.clear()
r = client.post("/chat", json={"message": "안녕", "sessionId": "ses_nosuchsession"})
payload = r.json()
record(
    "쿠키 없음 -> 401 UNAUTHORIZED",
    r.status_code == 401 and payload.get("error", {}).get("code") == "UNAUTHORIZED",
    f"HTTP {r.status_code} · code={payload.get('error', {}).get('code')}",
)

session_id, cookie = new_cookie("C002", "확인용2")
client.cookies.set(session.COOKIE_NAME, cookie)

r = client.post("/chat", json={"message": "   ", "sessionId": session_id})
payload = r.json()
record(
    "빈 입력 -> 400 BAD_REQUEST",
    r.status_code == 400 and payload.get("error", {}).get("code") == "BAD_REQUEST",
    f"HTTP {r.status_code} · code={payload.get('error', {}).get('code')} · field={payload.get('error', {}).get('field')}",
)

r = client.post("/chat", json={"message": "안녕", "sessionId": "ses_" + "x" * 20})
payload = r.json()
record(
    "타인 · 없는 sessionId -> 404 NOT_FOUND",
    r.status_code == 404 and payload.get("error", {}).get("code") == "NOT_FOUND",
    f"HTTP {r.status_code} · code={payload.get('error', {}).get('code')} (차단 로그 1건이 서버 로그에 남는다)",
)

r = client.post("/chat", json={"message": "안녕", "sessionId": session_id, "history": "문자열"})
payload = r.json()
error = payload.get("error", {})
# 값이 아니라 필드 이름만 돌아와야 한다 — 기본 422 본문에는 입력값이 그대로 들어간다
record(
    "history 형식 위반 -> 422 VALIDATION_ERROR (봉투 고정 · 입력값 미반사)",
    r.status_code == 422 and error.get("code") == "VALIDATION_ERROR" and "detail" not in payload,
    f"HTTP {r.status_code} · code={error.get('code')} · field={error.get('field')}",
)

r = client.post(
    "/chat", content=b'{"message": "broken', headers={"Content-Type": "application/json"}
)
payload = r.json()
record(
    "본문 파싱 불가 -> 400 BAD_REQUEST (봉투 고정)",
    r.status_code == 400 and payload.get("error", {}).get("code") == "BAD_REQUEST",
    f"HTTP {r.status_code} · code={payload.get('error', {}).get('code')}",
)

# 제공자 불가 — llm.stream 을 실패시킨다. 측정하는 것은 제공자가 아니라 503 매핑이다.
original_stream = llm.stream


def broken_stream(messages, system=None):
    raise llm.LLMError("확인용 강제 실패")
    yield ""  # pragma: no cover


llm.stream = broken_stream
r = client.post("/chat", json={"message": "안녕", "sessionId": session_id})
payload = r.json()
record(
    "제공자 불가 -> 503 PROVIDER_UNAVAILABLE",
    r.status_code == 503 and payload.get("error", {}).get("code") == "PROVIDER_UNAVAILABLE",
    f"HTTP {r.status_code} · code={payload.get('error', {}).get('code')}",
)


def half_broken_stream(messages, system=None):
    yield "답변 앞부분"
    raise llm.LLMError("확인용 중간 끊김")


llm.stream = half_broken_stream
with client.stream("POST", "/chat", json={"message": "안녕", "sessionId": session_id}) as response:
    collected = read_stream(response) if response.status_code == 200 else {"events": {}, "order": []}
    has_error = "error" in collected["events"]
    no_done_after = "done" not in collected["order"]
    record(
        "스트림 중단 -> error 이벤트 (done 없음)",
        response.status_code == 200 and has_error and no_done_after,
        f"HTTP {response.status_code} · 순서 {' -> '.join(collected['order']) or '없음'}",
    )

llm.stream = original_stream

print("\n== RAG 연결 (D-09) ==")
captured: dict = {}


def capturing_stream(messages, system=None):
    captured["system"] = system
    captured["messages"] = messages
    yield "확인용 답변"


llm.stream = capturing_stream
with client.stream("POST", "/chat", json={"message": "중도해지하면 이자는?", "sessionId": session_id}) as response:
    read_stream(response)
system_text = captured.get("system") or ""
expected_rows = [
    "(1) [FB-DEPOSIT-2026 제10조 제1항 중도해지이율] 본문 {article} 중괄호가 그대로 남아야 한다",
    "(2) [FB-DEPOSIT-2026 제5조 제1항 ] 조 제목이 NULL 인 행",
]
record(
    "(a) 검색 결과가 템플릿 줄 형식으로 system 에 들어간다",
    all(row in system_text.splitlines() for row in expected_rows) and rag_block(system_text),
    f"system {len(system_text)}자 · 근거 줄 {sum(r in system_text.splitlines() for r in expected_rows)} / 2 "
    "(본문의 {article} 이중 치환 없음 · NULL 조 제목은 빈 칸)",
)
record(
    "(a) 질문은 user 메시지에 원문 그대로 (템플릿에 섞지 않는다)",
    (captured.get("messages") or [{}])[-1].get("content") == "중도해지하면 이자는?",
    f"마지막 user = {(captured.get('messages') or [{}])[-1].get('content')!r}",
)
record(
    "(a) 자리표시자가 남지 않는다 (줄 반복 대상)",
    "({순위})" not in system_text and "{content}" not in system_text,
    "({순위}) · {content} 잔존 0",
)

import json  # noqa: E402


def citations_for(answer: str, hits: list) -> tuple[list[dict], list[str]]:
    """가짜 LLM 이 `answer` 를 말할 때 나오는 citation 이벤트와 이벤트 순서."""
    def fixed_stream(messages, system=None):
        yield answer

    llm.stream = fixed_stream
    main.retrieve = lambda message: hits
    with client.stream("POST", "/chat", json={"message": "확인", "sessionId": session_id}) as response:
        got = read_stream(response)
    return [json.loads(x) for x in got["events"].get("citation", [])], got["order"]


cites, order = citations_for("중도해지이율은 50%입니다 [FB-DEPOSIT-2026 제10조 제1항].", FAKE_HITS)
c0 = cites[0] if cites else {}
record(
    "(a) 본문이 인용한 조항 -> citation 1건 (계약 6필드)",
    len(cites) == 1 and c0.get("docName") == "예금거래약관" and c0.get("article") == "제10조 제1항"
    and c0.get("effectiveDate") == "2026-07-01" and c0.get("articleTitle") == "중도해지이율"
    and c0.get("sourceUrl", "").startswith("/source/FB-DEPOSIT-2026/"),
    f"{len(cites)}건 · {c0}",
)
record(
    "(a) 순서 delta -> citation -> done",
    order[-2:] == ["citation", "done"] and order.index("citation") > order.index("delta"),
    " -> ".join(order),
)
cites, _ = citations_for("수수료는 800원입니다.", FAKE_HITS)
record(
    "(b) 인용 없는 답 -> citation 0건 (검색 결과를 출처로 지어내지 않는다)",
    cites == [],
    f"{len(cites)}건",
)
twin = [fake_hit(1, "제9조", "이자", "예금 제9조"), fake_hit(2, "제9조", "중도상환수수료", "대출 제9조", "FB-LOAN-2026")]
cites, _ = citations_for("제9조에 따라 계산합니다.", twin)
record(
    "(b) 약관명 없는 '제9조' (예금 · 대출 둘 다 검색됨) -> 고르지 않는다 (F-010)",
    cites == [],
    f"{len(cites)}건",
)
cites, _ = citations_for("대출 약관 [FB-LOAN-2026 제9조]에 따라 계산합니다.", twin)
record(
    "(a) 약관 코드까지 있으면 그 한 건만",
    [c["docCode"] for c in cites] == ["FB-LOAN-2026"],
    f"{[c['docCode'] for c in cites]}",
)
cites, _ = citations_for("제1조 제11항을 봅니다", [fake_hit(1, "제1조 제1항", "목적", "x")])
record(
    "(b) '제1조 제1항' 은 '제1조 제11항' 에 걸리지 않는다",
    cites == [],
    f"{len(cites)}건",
)
llm.stream = capturing_stream

main.retrieve = lambda message: []
captured.clear()
with client.stream("POST", "/chat", json={"message": "안녕", "sessionId": session_id}) as response:
    read_stream(response)
record(
    "(b) 검색 0건 -> 템플릿을 쓰지 않는다",
    not rag_block(captured.get("system") or ""),
    f"system={captured.get('system')!r}",
)


# 되묻기 선택지 (AB-08 · `clarify` 이벤트) — 양방향: (a) 선택지 줄 -> 이벤트 · 본문에서 빠짐 (b) 선택지 없는 답 -> 이벤트 0건
def clarify_for(pieces: list[str]) -> tuple[str, list[dict], list[str]]:
    def fixed_stream(messages, system=None):
        yield from pieces

    llm.stream = fixed_stream
    main.retrieve = lambda message: []
    with client.stream("POST", "/chat", json={"message": "확인", "sessionId": session_id}) as response:
        got = read_stream(response)
    text = "".join(json.loads(x)["text"] for x in got["events"].get("delta", []))
    return text, [json.loads(x) for x in got["events"].get("clarify", [])], got["order"]


text, ev, order = clarify_for(["어떤 항목을 말씀하시나요?\n[선", "택지] 대출 잔액 | 정기예금 만기"])
record(
    "(a) 되묻기 선택지 줄 -> clarify 1건 · 본문에서 빠진다 (조각이 표식 중간에서 끊겨도)",
    ev == [{"options": ["대출 잔액", "정기예금 만기"]}] and "[선택지]" not in text and "선" not in text.replace("선택", "")
    and order[-2:] == ["clarify", "done"],
    f"text={text!r} · clarify={ev} · 순서 {' -> '.join(order)}",
)
text, ev, _ = clarify_for(["대출 잔액은 확인할 수 없습니다 [FB-LOAN-2026 제9조].\n", "[참고] 영업점에 문의하세요."])
record(
    "(b) 선택지 없는 답 -> clarify 0건 · 대괄호 문장은 그대로",
    ev == [] and text.endswith("[참고] 영업점에 문의하세요.") and "[FB-LOAN-2026 제9조]" in text,
    f"text={text!r} · clarify={ev}",
)


def failing_retrieve(message):
    raise main.RetrievalError("확인용 강제 실패")


main.retrieve = failing_retrieve
r = client.post("/chat", json={"message": "안녕", "sessionId": session_id})
payload = r.json()
record(
    "(b) 검색 실패 -> 503 (맨 LLM 으로 조용히 넘어가지 않는다)",
    r.status_code == 503 and payload.get("error", {}).get("code") == "PROVIDER_UNAVAILABLE",
    f"HTTP {r.status_code} · code={payload.get('error', {}).get('code')}",
)

main.retrieve = lambda message: FAKE_HITS
original_path = main.CONTEXT_TMPL_PATH
main.CONTEXT_TMPL_PATH = original_path.with_name("no_such_tmpl.md")
r = client.post("/chat", json={"message": "안녕", "sessionId": session_id})
main.CONTEXT_TMPL_PATH = original_path
record(
    "(b) 템플릿 파일 없음 -> 500 (조용히 근거 없이 답하지 않는다)",
    r.status_code == 500,
    f"HTTP {r.status_code}",
)

# 실제 검색 — DB · 임베딩이 있을 때만. KB-01 은 벡터 단독 근거 1위가 예금 제5조 제1항이다(D-08 5.1.1절)
if os.getenv("DATABASE_URL", "").strip():
    try:
        real_hits = real_retrieve("ATM으로 밤 9시에 다른 은행 계좌로 보내면 수수료가 얼마 나와요?")
        top = f"{real_hits[0].product} {real_hits[0].article}" if real_hits else "없음"
        record(
            "실제 검색 KB-01 -> 상위 5 · 1위 예금 제5조 제1항",
            len(real_hits) == main.RAG_TOP_K and top == "FB-DEPOSIT-2026 제5조 제1항",
            f"{len(real_hits)}건 · 1위 {top}",
        )
    except main.RetrievalError as e:
        record("실제 검색 KB-01", False, f"검색 실패 — {e}")
else:
    print("  [SKIP] 실제 검색 — DATABASE_URL 미설정")

llm.stream = original_stream
main.retrieve = lambda message: FAKE_HITS

print("\n== 임시 분기 — classify 결과로 rag · db ([SKIP] · D-15에서 걷어낸다) ==")
# 분류기 파서 — G-A0: 맞는 출력은 인정하고, 규칙 밖 출력은 unclassified 로 떨어져야 한다
for raw, want in [
    ('{"route": "db"}', "db"),
    ('```json\n{"route": "rag"}\n```', "rag"),
    ('경로는 db 입니다', "unclassified"),
    ('{"route": "DB"}', "unclassified"),
    ('{"route": "handoff"}', "unclassified"),
    ('{"route": "db"} 입니다', "unclassified"),
    ('["db"]', "unclassified"),
]:
    got = classify.parse(raw)
    record(f"parse {raw[:24]!r}", got == want, f"기대 {want} · 실제 {got}")

calls: dict = {}
real_lookup = main.lookup_personal


def fake_lookup(current):
    calls["lookup"] = current.customer_id
    return [
        ("get_accounts", {"account_id": "AC-1001", "product": "FB-DEPOSIT-2026", "balance": 4870000,
                          "interest_rate": "0.10", "maturity_on": None}),
        ("get_loans", {"loan_id": "LN-2001", "interest_rate": "5.22"}),
    ]


def counting_retrieve(message):
    calls["retrieve"] = calls.get("retrieve", 0) + 1
    return FAKE_HITS


def run_routed(route: str, body_extra: dict | None = None) -> dict:
    calls.clear()
    captured.clear()
    main.classify_route = lambda message, history: classify.Classification(route, 1)
    with client.stream("POST", "/chat", json={"message": "제 계좌 알려주세요", "sessionId": sid, **(body_extra or {})}) as resp:
        status = resp.status_code
        got = read_stream(resp) if status == 200 else {"events": {}, "order": []}
        if status != 200:
            resp.read()
    return {"status": status, "system": captured.get("system") or "", **got}


sid, ck = new_cookie("C001", "확인용")
client.cookies.set(session.COOKIE_NAME, ck)
llm.stream = capturing_stream
main.lookup_personal = fake_lookup
main.retrieve = counting_retrieve

out = run_routed("db", {"customerId": "C002"})
record(
    "(a) route=db -> 조회 결과 템플릿 · 검색 안 함",
    out["status"] == 200 and tool_block(out["system"]) and not rag_block(out["system"])
    and "retrieve" not in calls,
    f"HTTP {out['status']} · 조회결과={'[조회 결과]' in out['system']} · 검색호출={calls.get('retrieve', 0)}",
)
record(
    "(a) route=db -> 주체는 세션(본문 customerId=C002 무시)",
    calls.get("lookup") == "C001",
    f"lookup 주체 {calls.get('lookup')}",
)
record(
    "(a) route=db -> 기준일 · 행 채움 · None 필드 제외",
    f"기준일: {main.AS_OF_DATE}" in out["system"] and "(1) [get_accounts] account_id=AC-1001" in out["system"]
    and "maturity_on" not in out["system"],
    "기준일 · 1행 형식 확인",
)
record(
    "(a) route=db -> 출처 칩 0건(약관 근거 아님)",
    not out["events"].get("citation"),
    f"citation {len(out['events'].get('citation', []))}건",
)

out = run_routed("rag")
record(
    "(a) route=rag -> 기존 검색 경로",
    out["status"] == 200 and rag_block(out["system"]) and not tool_block(out["system"]) and calls.get("retrieve") == 1 and "lookup" not in calls,
    f"검색호출={calls.get('retrieve')} · 조회호출={'lookup' in calls}",
)
for route in ("unclassified", "refuse", "compound", "faq", "oos"):
    out = run_routed(route)
    record(
        f"(b) route={route} -> 임시로 rag (db 로 새지 않는다)",
        calls.get("retrieve") == 1 and "lookup" not in calls,
        f"검색호출={calls.get('retrieve')} · 조회호출={'lookup' in calls}",
    )

main.lookup_personal = lambda current: []
out = run_routed("db")
record(
    "(b) route=db · 0건 -> '조회된 항목 없음' 을 알린다",
    "(조회된 항목 없음)" in out["system"],
    "빈 조회도 템플릿을 쓴다 — 기억으로 계좌를 채우지 않게",
)


def failing_lookup(current):
    raise main.LookupFailed("확인용 강제 실패")


main.lookup_personal = failing_lookup
out = run_routed("db")
record("(b) route=db · 조회 실패 -> 503", out["status"] == 503, f"HTTP {out['status']}")

main.lookup_personal = real_lookup
if os.getenv("DATABASE_URL", "").strip():
    s1 = session.create(customer_id="C001", name="확인용")
    try:
        rows = real_lookup(s1)
        keys = {k for _, r in rows for k in r}
        record(
            "실제 조회 C001 -> 계좌 3 · 대출 1 · 거래 3 · 계좌번호 없음",
            [t for t, _ in rows].count("get_accounts") == 3 and [t for t, _ in rows].count("get_loans") == 1
            and [t for t, _ in rows].count("get_transactions") == 3 and "account_no" not in keys and "memo" not in keys,
            f"{len(rows)}행 · account_no={'account_no' in keys} · memo={'memo' in keys}",
        )
    except main.LookupFailed as e:
        record("실제 조회 C001", False, str(e))
else:
    print("  [SKIP] 실제 조회 — DATABASE_URL 미설정")

llm.stream = original_stream
main.retrieve = lambda message: FAKE_HITS
main.classify_route = lambda message, history: classify.Classification("rag", 0)

print("\n== 세션 계약 ==")
session_id, cookie = new_cookie("C003", "확인용3")
client.cookies.set(session.COOKIE_NAME, cookie)
r = client.get(f"/sessions/{session_id}")
payload = r.json()
data = payload.get("data", {})
record(
    "GET /sessions/{id} -> 증분 1 계약 (turns 빈 배열)",
    r.status_code == 200 and data.get("turns") == [] and data.get("total") == 0,
    f"HTTP {r.status_code} · turns={data.get('turns')} · stateKeyMismatch={data.get('stateKeyMismatch')}",
)

r = client.get("/sessions/ses_" + "y" * 20)
record(
    "남의 세션 복원 -> 404",
    r.status_code == 404,
    f"HTTP {r.status_code} · 없는 세션과 타인 세션을 같은 404 로 끝낸다",
)

# 쿠키 헤더는 ASCII 만 담긴다 — 값에 한글을 쓰면 측정이 아니라 클라이언트가 죽는다
client.cookies.set(session.COOKIE_NAME, "ses_forged.0123456789abcdef0123456789abcdef")
r = client.get(f"/sessions/{session_id}")
record(
    "서명 위조 쿠키 -> 401",
    r.status_code == 401,
    f"HTTP {r.status_code} · HMAC 불일치",
)

failed = [name for name, passed, _ in results if not passed]
print(f"\n{len(results) - len(failed)} / {len(results)} 통과")
if failed:
    print("실패: " + " · ".join(failed))
raise SystemExit(1 if failed else 0)
