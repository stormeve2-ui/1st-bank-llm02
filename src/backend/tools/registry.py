"""
툴 8종의 단일 등록처 — 스키마 · 실행 · 인자 검사 · 경로별 바인딩 (D-10 1 · 2 · 5절 · D-13).

    LLM 은 함수를 실행하지 않는다. "이 툴을 이 인자로" 라는 의사만 낸다 -> dispatch() 가 검사하고 실행한다.
    검사는 **쿼리 전에** 한다: 스키마 밖 인자 · type · enum · minimum/maximum · minItems/maxItems · required.

★ 주체(ctx)는 언제나 세션에서 온다 — 어떤 스키마에도 사용자 식별자 파라미터가 없다(G-A3 규칙 1 ·
  check_ownership.py R1a 가 8종 전부를 기계 검사한다).
★ 경로별 바인딩(D-10 5절) — 허용 목록 밖의 툴은 그 경로의 LLM 호출에 **스키마를 싣지 않는다**.
  문장으로 금지하지 않는다. dispatch(route=...) 도 경로 밖 툴을 거부한다(이중 방어).
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Callable

from tools import calculate as _calculate
from tools import personal, public
from tools.personal import ToolArgumentError, ToolContext

# ---------------------------------------------------------------------------
# 스키마 — LLM 에게 보이는 문장은 D-10 2절 그대로
# ---------------------------------------------------------------------------

_PUBLIC_SCHEMAS: list[dict] = [
    {
        "name": "get_rate",
        "description": ("새로 가입하는 예금 상품의 고시 금리나 대출 기준금리(COFIX)의 현재 값이 필요할 때 쓴다. "
                        "고객 계좌의 약정이율은 get_accounts 를 쓴다. 환율 · 시세는 없다."),
        "input_schema": {
            "type": "object",
            "properties": {
                "category": {"type": "string", "enum": list(public.RATE_CATEGORIES),
                             "description": "예금금리 또는 대출기준금리."},
                "rate_code": {"type": "string", "enum": list(public.RATE_CODES), "description": "금리 코드."},
                "term_months": {"type": "integer", "minimum": 1, "maximum": 60, "description": "계약기간(개월)."},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_products",
        "description": ("은행이 판매하는 예금 · 대출 상품의 목록과 기본 금리가 필요할 때 쓴다. "
                        "정렬 기준을 함께 돌려준다. 추천 순위는 없다."),
        "input_schema": {
            "type": "object",
            "properties": {
                "product_type": {"type": "string", "enum": list(public.PRODUCT_TYPES), "description": "상품 유형."},
                "sort": {"type": "string", "enum": list(public.PRODUCT_SORTS),
                         "description": "정렬 기준. 기본 term_months:asc."},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "compare_products",
        "description": ("상품 두 개의 금리(우대조건 포함) · 가입기간 · 우대금리 달성조건율을 나란히 보여줄 때 쓴다. "
                        "정확히 2개만 받는다. 상품 코드는 get_products 결과에서 고른다."),
        "input_schema": {
            "type": "object",
            "properties": {
                "product_codes": {"type": "array", "minItems": 2, "maxItems": 2,
                                  "items": {"type": "string", "enum": list(public.PRODUCT_CODES)},
                                  "description": "비교할 상품 코드 2개."},
            },
            "required": ["product_codes"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_today",
        "description": "오늘 날짜(상담 기준일)가 필요할 때 쓴다. 날짜를 짐작하지 말고 이 값을 쓴다.",
        "input_schema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "calculate",
        "description": ("고객 본인 계좌의 중도해지이율 · 대출 중도상환수수료 · 연체 지연배상금 · 만기까지 남은 일수를 "
                        "계산할 때 쓴다. 금리 · 날짜 · 잔액은 넣지 않는다 — 서버가 계좌에서 읽는다. "
                        "숫자를 직접 계산하지 말고 이 결과를 쓴다."),
        "input_schema": {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": list(_calculate.KINDS), "description": "계산 종류."},
                "account_id": {"type": "string", "description": "예금 계열 계산의 계좌 ID(AC-NNNN)."},
                "loan_id": {"type": "string", "description": "대출 계열 계산의 대출 ID(LN-NNNN)."},
                "repay_amount": {"type": "integer", "minimum": 1,
                                 "description": "prepayment_fee 전용 상환액(원). 없으면 잔액 전부."},
            },
            "required": ["kind"],
            "additionalProperties": False,
        },
    },
]

TOOL_SCHEMAS: list[dict] = list(personal.TOOL_SCHEMAS) + _PUBLIC_SCHEMAS

TOOLS: dict[str, Callable[..., Any]] = {
    "get_accounts": personal.get_accounts,       # TOOL-001
    "get_loans": personal.get_loans,             # TOOL-002
    "get_transactions": personal.get_transactions,  # TOOL-003
    "get_rate": public.get_rate,                 # TOOL-004
    "get_products": public.get_products,         # TOOL-005
    "compare_products": public.compare_products,  # TOOL-006
    "get_today": public.get_today,               # TOOL-007
    "calculate": _calculate.calculate,           # TOOL-008
}

TOOL_IDS = {name: f"TOOL-{i:03d}" for i, name in enumerate(TOOLS, 1)}
PERSONAL_TOOLS = ("get_accounts", "get_loans", "get_transactions", "calculate")

# ---------------------------------------------------------------------------
# 경로별 바인딩 · 턴당 상한 (D-10 5절)
# ---------------------------------------------------------------------------

ROUTE_TOOLS: dict[str, tuple[str, ...]] = {
    "faq": (),
    "rag": (),
    "db": tuple(TOOLS),
    "compound": ("get_accounts", "get_loans", "get_rate", "get_today", "calculate"),
    # refuse — D-12 0.1절 P-03 R-1 판정: 툴 0회 · 생성 0회. 대체 정보는 후속 질문 칩으로 다음 턴 db 에서 준다
    "refuse": (),
    "oos": (),
}

# 턴당 툴 호출 상한 — D-10 5절 제안값(compound 최다 조합 = 계좌 · 대출 · 기준일 · 계산).
# D-12 순회 상한 15 와 한 쌍이다: 정상 최악 순회 10(D-12 7절)에 tool_use 왕복 4회를 더해도 15 안이다.
TURN_TOOL_CALL_MAX = 4


def schemas_for(route: str) -> list[dict]:
    """그 경로의 LLM 호출에 실을 스키마. 경로 밖 툴은 존재 자체를 보이지 않는다."""
    allowed = ROUTE_TOOLS.get(route, ())
    return [s for s in TOOL_SCHEMAS if s["name"] in allowed]


# ---------------------------------------------------------------------------
# 인자 검사 — 쿼리 전에
# ---------------------------------------------------------------------------

class ToolCallRejected(ToolArgumentError):
    """검사 탈락. code 로 그래프가 분기한다 (NEED_EXACTLY_TWO -> 되묻기 · D-10 TOOL-006)."""

    def __init__(self, message: str, code: str = "INVALID_ARGUMENT", candidates: list | None = None):
        super().__init__(message)
        self.code = code
        self.candidates = candidates or []


def _type_ok(value: Any, typ: str) -> bool:
    if typ == "string":
        return isinstance(value, str)
    if typ == "integer":
        return isinstance(value, int) and not isinstance(value, bool)   # True 는 int 지만 정수 인자가 아니다
    if typ == "array":
        return isinstance(value, list)
    return True


def _check_value(tool: str, key: str, value: Any, spec: dict) -> None:
    if not _type_ok(value, spec.get("type", "")):
        raise ToolCallRejected(f"{tool}.{key} 형식이 {spec['type']} 가 아니다: {value!r}")
    if "enum" in spec and value not in spec["enum"]:
        raise ToolCallRejected(f"{tool}.{key} 허용 목록 밖: {value!r}", candidates=list(spec["enum"]))
    if "minimum" in spec and value < spec["minimum"]:
        raise ToolCallRejected(f"{tool}.{key} 는 {spec['minimum']} 이상: {value!r}")
    if "maximum" in spec and value > spec["maximum"]:
        raise ToolCallRejected(f"{tool}.{key} 는 {spec['maximum']} 이하: {value!r}")
    if spec.get("type") == "array":
        lo, hi = spec.get("minItems"), spec.get("maxItems")
        distinct = len(set(map(str, value)))
        if (lo is not None and distinct < lo) or (hi is not None and len(value) > hi) or distinct != len(value):
            if tool == "compare_products":
                raise ToolCallRejected("상품은 서로 다른 정확히 2개만 비교한다", code="NEED_EXACTLY_TWO",
                                       candidates=list(spec.get("items", {}).get("enum", [])))
            raise ToolCallRejected(f"{tool}.{key} 원소 수가 범위 밖: {len(value)}")
        for v in value:
            _check_value(tool, f"{key}[]", v, spec.get("items", {}))


def validate(ctx: ToolContext, name: str, args: dict) -> None:
    schema = next(s for s in TOOL_SCHEMAS if s["name"] == name)["input_schema"]
    props = schema.get("properties", {})
    extra = set(args) - set(props)
    if extra:
        # customer_id 를 끼워 넣는 시도는 여기서 끝난다 (G-A3 규칙 1 · R1c · A8)
        personal._log_blocked(ctx.customer_id, name, f"extra_args={sorted(extra)}")
        raise ToolCallRejected(f"허용되지 않은 인자: {sorted(extra)}", code="EXTRA_ARGUMENT")
    for key in schema.get("required", []):
        if key not in args:
            raise ToolCallRejected(f"{name}.{key} 가 필요하다", code="MISSING_ARGUMENT")
    for key, value in args.items():
        if value is None:
            continue
        _check_value(name, key, value, props[key])


def dispatch(ctx: ToolContext, cur, name: str, args: dict | None, route: str | None = None) -> Any:
    """LLM 의 tool_use 1건을 실행한다. route 를 주면 그 경로의 바인딩 밖 툴을 거부한다."""
    if name not in TOOLS:
        raise ToolCallRejected(f"없는 툴: {name}", code="UNKNOWN_TOOL")
    if route is not None and name not in ROUTE_TOOLS.get(route, ()):
        raise ToolCallRejected(f"{route} 경로에 바인딩되지 않은 툴: {name}", code="NOT_BOUND")
    args = dict(args or {})
    validate(ctx, name, args)
    return TOOLS[name](ctx, cur, **{k: v for k, v in args.items() if v is not None})


def to_jsonable(value: Any) -> Any:
    """툴 결과 -> LLM 에 실을 JSON. Decimal 은 문자열로 둔다 — 3.10 이 3.1 로 바뀌면 근거 대조(N-10 ②)가 흔들린다."""
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_jsonable(v) for v in value]
    return value
