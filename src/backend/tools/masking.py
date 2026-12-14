"""
입력 쪽 PII 마스킹 — F-017 · D-10 4.2절. 배치는 D-12 N-01 입력 가드(D-15)다.

    사용자가 스스로 친 1급 식별번호를 **유형 토큰**으로 바꾼다. 부분 노출(앞 6자리 · 뒷 4자리)은 쓰지 않는다 —
    1급은 마스킹 여부와 무관하게 전송 금지(정보보호정책 제3조 제4항)이고, 주민번호 앞 6자리는 생년월일 그 자체다.
    조회 주체는 세션에서 오므로(G-A3 규칙 1) 번호를 지워도 기능이 깨지지 않는다.

★ `\\b` 를 쓰지 않는다 — 파이썬 유니코드 정규식에서 숫자와 한글은 둘 다 \\w 라
  "502-101-284613이고" 에서 경계가 성립하지 않아 통과한다. (?<!\\d) · (?!\\d) 로 경계를 만든다.
★ 은행 계좌번호는 3-3-6 이다. 증권판 3-2-6 을 재사용하면 전부 통과한다(M-01 R-7 · R-18).
★ 순서: 주민번호(13) -> 연락처(11) -> 계좌번호(12). 하이픈 없는 긴 번호부터 지워 서로 겹치지 않게 한다.
"""

from __future__ import annotations

import re

PATTERNS: tuple[tuple[str, re.Pattern, str], ...] = (
    ("rrn", re.compile(r"(?<!\d)\d{6}-?[1-8]\d{6}(?!\d)"), "[주민등록번호]"),
    ("phone", re.compile(r"(?<!\d)01[016789]-?\d{3,4}-?\d{4}(?!\d)"), "[연락처]"),
    ("account_no", re.compile(r"(?<!\d)\d{3}-?\d{3}-?\d{6}(?!\d)"), "[계좌번호]"),
)


def mask(text: str) -> tuple[str, dict[str, int]]:
    """(마스킹본, 유형별 치환 건수). 감사 로그에는 건수만 남기고 원문은 남기지 않는다."""
    counts: dict[str, int] = {}
    out = text or ""
    for kind, pat, token in PATTERNS:
        out, n = pat.subn(token, out)
        if n:
            counts[kind] = n
    return out, counts


def find(text: str) -> dict[str, int]:
    """치환하지 않고 건수만 센다 — 잔존 검사(check_pii_payload · check_tools)용."""
    return {kind: len(pat.findall(text or "")) for kind, pat, _ in PATTERNS if pat.findall(text or "")}
