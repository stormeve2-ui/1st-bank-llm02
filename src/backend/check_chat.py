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

results: list[tuple[str, bool, str]] = []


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
