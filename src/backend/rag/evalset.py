"""청킹 전략 적중률 측정용 질의 10건 · D-08 지식베이스설계서 2.2절 (G-A2).

실행 (src/backend 에서 — DB · 임베딩 없이 정답 자체를 원문과 대조):
    ../../.venv/Scripts/python.exe -m rag.evalset

★ Q-02 평가셋(`EV-NNN` · 답변 품질 · 경로 분류)이 아니다. 이것은 **검색 적중** 전용이라 ID 를 `KB-NN` 으로 따로 쓴다.

정답은 두 가지 형태로 둔다 — 2.1.2절 미결 D8-2(적중 판정 기준)를 아직 정하지 않았으므로 세 판정을 모두 할 수 있게 한다.
  article      항 단위 정답 (`제5조 제1항`). 조 단위가 필요하면 `jo` 속성
  answer_text  원문(`**` 제거 후)에 **딱 한 번** 나오는 정답 문구. 조각이 이 문구를 통째로 담아야 "답을 읽을 수 있다".
               **조건과 값만 담은 최소 구간**으로 잡는다 — 길게 잡으면 답과 무관한 꼬리("…경우", "…이율")가
               경계에서 잘려 답을 담은 조각도 오답이 된다(측정 도구 오류 · 2026-12-14 KB-04 · 07 · 08 에서 실제로 났다)

질의 작성 원칙
  - 고객 말투로 쓰고 조항 문구를 그대로 옮기지 않는다 (옮기면 키워드 겹침만으로 적중한다)
  - 상품(예금 · 대출)이 질의에서 드러나게 쓴다 — 두 약관에 답이 둘인 질문은 넣지 않는다(시드팩 README "상품을 지정하지 않으면 답이 둘")
  - 약관에 숫자가 없는 질문(현재 금리 · 예금자보호 금액)은 넣지 않는다 — 검색 대상이 아니다
  - 하위 목록 안쪽 값 · 예외 조건처럼 **고정 길이 경계에 잘리기 쉬운 자리**를 일부러 포함한다(`stress`)
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from rag.chunk import RAW_DIR

DEPOSIT = "약관_예금거래"
LOAN = "약관_가계대출거래"


@dataclass(frozen=True)
class EvalItem:
    id: str
    query: str
    doc_id: str
    article: str        # 항 단위 정답
    answer_text: str    # 원문에 1회만 나오는 정답 문구 (`**` 제거)
    stress: str         # 이 문항이 무엇을 시험하는가

    @property
    def jo(self) -> str:
        return self.article.split(" ")[0]


ITEMS: list[EvalItem] = [
    # ── 예금거래 ──
    EvalItem("KB-01", "ATM으로 밤 9시에 다른 은행 계좌로 보내면 수수료가 얼마 나와요?",
             DEPOSIT, "제5조 제1항", "아닌 시간에는 800원",
             "하위 목록 3번째 줄 안의 단서(시간대) — 목록이 잘리면 500원만 남는다(패턴 3)"),
    EvalItem("KB-02", "영업점 창구에서 다른 은행으로 200만원 보내면 수수료가 얼마예요?",
             DEPOSIT, "제5조 제1항", "100만원 초과이면 3,000원",
             "하위 목록 마지막 줄의 금액 구간 — fixed_120 은 이 줄의 '10만원 이하이면 500원, 1' 뒤에서 자른다. "
             "정답 문구는 다음 조각에 온전히 남지만 그 조각에는 '영업점 타행'이라는 말이 없다"),
    EvalItem("KB-03", "정기예금 넣은 지 7개월 됐는데 지금 깨면 이자를 얼마나 쳐줘요?",
             DEPOSIT, "제10조 제1항", "6개월 이상 9개월 미만: 약정이율의 50%",
             "구간표의 가운데 줄 — 제11조(만기 후 50%)와 숫자가 같아 조 구분이 필요하다"),
    EvalItem("KB-04", "적금 만기 지나고 두 달 뒤에 찾으면 이율이 어떻게 돼요?",
             DEPOSIT, "제11조 제1항", "1개월 초과: 연 0.10%",
             "제10조(중도해지 0.10%)와 혼동 — 만기 '전'과 '후'를 가른다"),
    EvalItem("KB-05", "통장이 하루 100만원으로 묶여 있는데 이걸 풀려면 어디로 가야 해요?",
             DEPOSIT, "제6조 제4항", "해제 신청은 영업점 또는 모바일뱅킹",
             "질의에 '한도제한'이라는 말이 없다 — 같은 조 제3항(한도 숫자)에 끌려가기 쉽다"),
    # ── 가계대출거래 ──
    EvalItem("KB-06", "변동금리 신용대출을 일찍 갚으면 수수료율이 몇 퍼센트예요?",
             LOAN, "제9조 제2항", "변동금리 대출: 0.60%",
             "산식(제1항)이 아니라 요율표(제2항) — 항 단위 경계"),
    EvalItem("KB-07", "대출 받은 지 4년 됐는데 지금 다 갚아도 수수료를 내야 하나요?",
             LOAN, "제9조 제4항", "3년이 지난 뒤에 상환",
             "면제 예외 조건 — 본문에서 떨어지면 '수수료 있음'으로 답한다(패턴 1 계열)"),
    EvalItem("KB-08", "대출 이자를 밀리면 연체 이자는 몇 프로 붙어요?",
             LOAN, "제11조 제2항", "대출 금리에 연 3.00%포인트",
             "'연체 이자'는 약관 용어(지연배상금)와 다르다 — 의미 검색이 메워야 한다"),
    EvalItem("KB-09", "대출 이자를 한 달 넘게 못 내면 남은 돈을 한꺼번에 갚아야 해요?",
             LOAN, "제12조 제1항", "1개월간 계속하여 내지 아니한 때",
             "하위 목록 첫 줄의 사유 — '기한의 이익'이라는 말을 질의에 쓰지 않았다"),
    EvalItem("KB-10", "월급이 올랐는데 대출 금리 좀 낮춰 달라고 할 수 있어요?",
             LOAN, "제13조 제1항", "대출 금리의 인하를 요구할 수 있습니다",
             "'금리인하요구권'이라는 말을 쓰지 않은 질의 — 제4조(금리 구성)에 끌려가기 쉽다"),
]


# ── 적중 판정 — 미결 D8-2 를 정할 때까지 세 방식을 모두 제공한다 ──

def is_hit(item: EvalItem, doc_id: str, article: str | None, content: str, mode: str) -> bool:
    """조각 하나가 정답인가.

    mode
      hang  항 일치 — `article` 이 정답 항과 같다 (fixed_120 은 항을 모르므로 구조적으로 0점 → 비교용 아님)
      jo    조 일치 — `article` 의 조 번호가 정답 조와 같다 (fixed_120 은 시작 조만 적혀 있어 불리)
      text  문구 포함 — 같은 문서의 조각이 `answer_text` 를 통째로 담는다 (메타데이터와 무관 · 두 전략에 공정)
    """
    if doc_id != item.doc_id:
        return False
    if mode == "hang":
        return article == item.article
    if mode == "jo":
        return (article or "").split(" ")[0] == item.jo
    if mode == "text":
        return item.answer_text in content
    raise ValueError(f"알 수 없는 판정 방식 {mode!r}")


# ── 자기 검증 (G-A0) — 정답이 틀리면 적중률 전체가 틀린다 ──

def _clean_lines(doc_id: str, raw_dir: Path) -> list[str]:
    return [l.replace("**", "").rstrip() for l in (raw_dir / f"{doc_id}.md").read_text(encoding="utf-8").splitlines()]


def locate(doc_id: str, answer_text: str, raw_dir: Path = RAW_DIR) -> list[str]:
    """원문에서 answer_text 가 나오는 위치를 `제N조 제M항` 으로 돌려준다 (청커를 쓰지 않는 독립 판정)."""
    found: list[str] = []
    jo = hang = None
    for line in _clean_lines(doc_id, raw_dir):
        if m := re.match(r"^### (제\d+조) ", line):
            jo, hang = m.group(1), None
        elif line.startswith("## "):
            jo, hang = ("부칙" if line.startswith("## 부칙") else None), None
        elif m := re.match(r"^(\d+)\. ", line):
            hang = m.group(1)
        if answer_text in line:
            found.append(jo if hang is None or jo == "부칙" else f"{jo} 제{hang}항")
    return found


def check(items: list[EvalItem], raw_dir: Path = RAW_DIR) -> list[str]:
    """문제 목록 (빈 목록 = 통과)."""
    problems: list[str] = []
    ids = [i.id for i in items]
    if len(set(ids)) != len(ids):
        problems.append("ID 중복")
    if len({i.query for i in items}) != len(items):
        problems.append("질의 중복")
    for it in items:
        where = locate(it.doc_id, it.answer_text, raw_dir)
        if len(where) != 1:
            problems.append(f"{it.id}: 정답 문구가 원문에 {len(where)}회 나온다 (1회여야 한다) {where}")
        elif where[0] != it.article:
            problems.append(f"{it.id}: 정답 문구는 {where[0]} 에 있는데 정답 조항이 {it.article}")
    return problems


if __name__ == "__main__":
    import sys
    from dataclasses import replace

    sys.stdout.reconfigure(encoding="utf-8")
    for it in ITEMS:
        print(f"{it.id}  {it.doc_id[3:]:<8} {it.article:<12} {it.query}")
    ok = check(ITEMS)
    print("\n(a) 정답 대조   ", "PASS" if not ok else "FAIL " + "; ".join(ok))
    # (b) 알려진 결함을 넣으면 잡아야 한다 — 잡지 못하면 정답 대조기가 무용하다
    bad = {
        "조항 오기(제10조 → 제11조)": [replace(ITEMS[2], article="제11조 제1항")] + ITEMS[3:],
        "항 오기(제9조 제2항 → 제1항)": [replace(ITEMS[5], article="제9조 제1항")],
        "원문에 없는 문구": [replace(ITEMS[0], answer_text="야간에는 900원")],
        "두 번 나오는 문구": [replace(ITEMS[3], answer_text="연 0.10%")],
        "ID 중복": ITEMS + [ITEMS[0]],
    }
    misses = [name for name, items in bad.items() if not check(items)]
    print("(b) 결함 탐지   ", "PASS 5/5" if not misses else f"FAIL — 놓침 {misses}")
    raise SystemExit(0 if not ok and not misses else 1)
