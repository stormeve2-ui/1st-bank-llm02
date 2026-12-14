"""
경로 분류 — prompts/classify.md 를 LLM 에 보내 P-03 경로 6종 중 하나를 받는다.

    D-11 4절 · P-03 3절 · 3.2절. [SKIP] 2026-12-14 사용자 지시 — D-11 미완료 상태의 선행 구현.
    # D-15에서 graph/ 진입 노드로 옮긴다 (이 파일의 parse() 는 그대로 쓸 수 있다)

★ 라벨은 엄격하게 읽는다. JSON 객체 하나 + route 가 6종 중 하나일 때만 인정한다.
  모델이 설명을 붙이거나 다른 낱말을 쓰면 `unclassified` 다 — 비슷한 낱말을 추측해 맞추지 않는다
  (P-03 3.2절 "분류 실패를 임의의 경로로 추측 배정하지 않는다").
  허용하는 관용은 앞뒤 공백과 ```json 코드 울타리 하나뿐이다.

★ llm.py 에는 구조화 출력(스키마 강제)이 없다. 손대지 않는 파일이므로(D-03 3.1절) 여기서 파싱으로 대신한다.
  D-11 4절의 "스키마 강제"는 미충족이며, unclassified 비율로 그 대가를 잰다(check_classify.py).

★ 분류 입력에 고객 식별자 · 이름을 넣지 않는다. 발화와 직전 맥락만 보낸다.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from pathlib import Path

import llm

ROUTES = ("faq", "rag", "db", "compound", "refuse", "oos")
UNCLASSIFIED = "unclassified"  # 경로가 아니라 로그 값 (P-03 3.2절)

CLASSIFY_PROMPT_PATH = Path(__file__).resolve().parents[2] / "prompts" / "classify.md"

# 직전 맥락 — 발화 2턴(질문 + 답변 = 메시지 4개)까지. 지시어("그거", "제 것")를 풀기 위한 최소치
HISTORY_MESSAGES = 4
# 직전 답변은 길다 — 분류에는 앞부분만 있으면 된다(비용 · 지연)
HISTORY_CHARS = 300

_FENCE = re.compile(r"^```(?:json)?\s*(.*?)\s*```$", re.DOTALL)


@dataclass
class Classification:
    route: str          # ROUTES 중 하나 또는 UNCLASSIFIED
    ms: int             # 분류 호출 지연
    raw: str = ""       # 모델 원문 (서버 로그용 · 응답에 싣지 않는다)
    error: str = ""     # 실패 사유


def parse(raw: str) -> str:
    """모델 출력 -> 경로. 규칙 밖이면 UNCLASSIFIED."""
    text = (raw or "").strip()
    fenced = _FENCE.match(text)
    if fenced:
        text = fenced.group(1).strip()
    try:
        data = json.loads(text)
    except (json.JSONDecodeError, TypeError):
        return UNCLASSIFIED
    if not isinstance(data, dict):
        return UNCLASSIFIED
    route = data.get("route")
    return route if isinstance(route, str) and route in ROUTES else UNCLASSIFIED


def _load_prompt() -> str:
    # 없으면 예외 — 빈 지시문으로 분류하면 "에러 없이" 엉뚱한 라벨이 나온다
    return CLASSIFY_PROMPT_PATH.read_text(encoding="utf-8").strip()


def classify(message: str, history: list[dict] | None = None) -> Classification:
    """발화 1건을 분류한다. LLM 실패 · 파싱 실패는 예외가 아니라 UNCLASSIFIED 로 돌려준다."""
    started = time.perf_counter()
    context = []
    for m in (history or [])[-HISTORY_MESSAGES:]:
        who = "고객" if m.get("role") == "user" else "상담 안내"
        context.append(f"{who}: {str(m.get('content', ''))[:HISTORY_CHARS]}")
    user = (
        ("[직전 대화]\n" + "\n".join(context) + "\n\n" if context else "")
        + "[분류할 발화]\n" + message
    )
    try:
        system = _load_prompt()
    except OSError as e:
        return Classification(UNCLASSIFIED, 0, error=f"classify.md 없음: {e}")
    try:
        raw = llm.generate([{"role": "user", "content": user}], system=system)
    except llm.LLMError as e:
        return Classification(UNCLASSIFIED, round((time.perf_counter() - started) * 1000), error=str(e))
    route = parse(raw)
    return Classification(
        route,
        round((time.perf_counter() - started) * 1000),
        raw=raw,
        error="" if route != UNCLASSIFIED else "라벨 규칙 밖 출력",
    )
