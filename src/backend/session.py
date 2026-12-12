"""
세션 — 주체(customerId)는 여기서만 정해진다.

    D-03 4.2절 확정값을 그대로 구현한다. D-02 계약 금지 1 · G-A3 의 "세션에서 주입"이 이 파일이다.

    형식    불투명 랜덤 토큰 (secrets.token_urlsafe) — JWT 가 아니다. 토큰 값에 주체가 없다
    서명    쿠키 무결성용 HMAC-SHA256 (SESSION_SECRET). 값이 아니라 위조를 막기 위한 것이다
    저장    증분 1 = 프로세스 메모리. 서버 재시작 시 세션 소멸이 정상 (증분 2 에 sessions 테이블로 이관)
    만료    절대 8시간 (SESSION_TTL_MINUTES) + 유휴 30분 (SESSION_IDLE_MINUTES) -> 401 SESSION_EXPIRED

★ 왜 JWT 가 아닌가 — JWT 는 주체를 토큰 안에 담는다. 그 순간 식별자가 클라이언트가 들고 있는
  문자열이 되고, 발화 · URL 로 주입할 수 있는 값이 된다. 불투명 토큰은 서버만 주체를 안다.

★ 이 파일 밖에서 customerId 를 "받지" 않는다. POST /sessions 의 최초 선택 1회가 유일한 입력 지점이다.
"""

from __future__ import annotations

import hmac
import os
import secrets
import threading
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from hashlib import sha256

KST = timezone(timedelta(hours=9))

COOKIE_NAME = "fb_session"

SESSION_SECRET = os.getenv("SESSION_SECRET", "").strip()
TTL_MINUTES = int(os.getenv("SESSION_TTL_MINUTES", "480"))
IDLE_MINUTES = int(os.getenv("SESSION_IDLE_MINUTES", "30"))


class SessionError(RuntimeError):
    """세션 처리 실패. code 는 D-02 2절 에러 코드다."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def assert_configured() -> None:
    """SESSION_SECRET 이 없으면 기동을 거부한다 (D-03 4.2절 · 4.3절과 같은 이유).

    기본값을 두면 "미설정이면 아무나 통과"가 만들어진다. 거부가 기능이다.
    """
    if not SESSION_SECRET:
        raise RuntimeError(
            "SESSION_SECRET 이 설정되지 않았다. 서버를 기동할 수 없다.\n"
            '  생성: python -c "import secrets;print(secrets.token_urlsafe(32))"\n'
            "  그 값을 .env 의 SESSION_SECRET= 에 붙인다 (D-03 4.2절 · .env.example)."
        )


# ---------------------------------------------------------------------------
# 세션 레코드 — 증분 1 은 메모리에만 있다
# ---------------------------------------------------------------------------
@dataclass
class Session:
    session_id: str
    customer_id: str
    name: str
    holdings: dict = field(default_factory=dict)
    created_at: datetime = field(default_factory=lambda: datetime.now(KST))
    last_seen_at: datetime = field(default_factory=lambda: datetime.now(KST))


_store: dict[str, Session] = {}
_lock = threading.Lock()


def create(customer_id: str, name: str, holdings: dict | None = None) -> Session:
    """세션을 발급한다. 호출 지점은 POST /sessions 하나다."""
    assert_configured()
    session = Session(
        session_id="ses_" + secrets.token_urlsafe(24),
        customer_id=customer_id,
        name=name,
        holdings=holdings or {},
    )
    with _lock:
        _store[session.session_id] = session
    return session


def cookie_value(session: Session) -> str:
    """쿠키에 실을 값. `<sessionId>.<HMAC>` — 서명은 위조 방지용이고 주체를 담지 않는다."""
    return f"{session.session_id}.{_sign(session.session_id)}"


def _sign(session_id: str) -> str:
    return hmac.new(SESSION_SECRET.encode(), session_id.encode(), sha256).hexdigest()[:32]


def resolve(raw_cookie: str | None) -> Session:
    """쿠키 -> 주체. 실패는 전부 SessionError 로 올린다.

    유휴 타이머만 갱신하고 토큰 값은 바꾸지 않는다 (재발급은 POST /sessions 뿐).
    """
    assert_configured()
    if not raw_cookie:
        raise SessionError("UNAUTHORIZED", "상담 세션이 없습니다. 고객을 선택해 주세요.")

    session_id, _, signature = raw_cookie.partition(".")
    if not signature or not hmac.compare_digest(signature, _sign(session_id)):
        raise SessionError("UNAUTHORIZED", "상담 세션이 올바르지 않습니다. 고객을 다시 선택해 주세요.")

    with _lock:
        session = _store.get(session_id)
        if session is None:
            # 서버 재시작 · 만료 삭제. 증분 1 에서는 재시작으로 전부 사라지는 것이 정상이다.
            raise SessionError("UNAUTHORIZED", "상담 세션이 만료되었습니다. 고객을 다시 선택해 주세요.")

        now = datetime.now(KST)
        if now - session.created_at > timedelta(minutes=TTL_MINUTES):
            _store.pop(session_id, None)
            raise SessionError("SESSION_EXPIRED", "상담 세션이 만료되었습니다. 고객을 다시 선택해 주세요.")
        if now - session.last_seen_at > timedelta(minutes=IDLE_MINUTES):
            _store.pop(session_id, None)
            raise SessionError("SESSION_EXPIRED", "오랫동안 입력이 없어 상담 세션이 종료되었습니다.")

        session.last_seen_at = now
        return session


def destroy(session_id: str) -> None:
    with _lock:
        _store.pop(session_id, None)


def count() -> int:
    """운영 확인용. 세션 내용은 노출하지 않는다."""
    with _lock:
        return len(_store)
