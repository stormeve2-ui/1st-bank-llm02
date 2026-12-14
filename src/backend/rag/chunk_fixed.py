"""청킹 — 전략 A 고정 길이 (`fixed_120`) · D-08 지식베이스설계서 2.1.2절.

실행 (DB · 임베딩 없이 자르기만):
    ../../.venv/Scripts/python.exe -m rag.chunk_fixed      # src/backend 에서

전략 B(`clause`)와 **경계 위치만** 다르게 하려고, 자르기 전 본문은 B 와 같은 범위 · 같은 정리를 쓴다.

  F1  본문 범위: 첫 `## 제N관` 부터 끝까지. 제목 · `>` 머리말 · 면책 고지 · `---` · 꼬리말(`*…*`) · 빈 줄 제외 (B 의 R9)
      — 단 관 · 조 · 부칙 제목 줄은 **본문 글자로 남긴다**(고정 길이 청커는 구조를 모른다)
  F2  `**` 제거 · 제목 줄의 `#` 기호 제거(`### 제1조 (목적)` -> `제1조 (목적)`) · 들여쓰기 유지 · 줄은 `\\n` 하나로 잇는다 (B 의 R10)
  F3  문서마다 위 본문을 **120자씩** 자른다. 겹침 0 · 문서 경계는 넘지 않는다 · 마지막 조각만 120자 미만
  F4  위치 머리말을 붙이지 않는다 (B 의 R7 이 없다 — 이것이 A 의 조건이다)
  F5  메타데이터 `article` = **조각 첫 글자가 속한 조** (`제N조` · 조 단위) · 부칙이면 `부칙` · 문서 첫머리(제1조 전)는 조각 안의 첫 조.
      조각이 여러 조에 걸쳐도 시작 조 하나만 적는다 — 걸친 조는 `spans` 로만 센다(적재하지 않음)
"""

from __future__ import annotations

import re
from pathlib import Path

from rag.chunk import RAW_DIR, RE_META, RE_TITLE, Chunk, ChunkError

STRATEGY = "fixed_120"
SIZE = 120

RE_ART_HEAD = re.compile(r"^### (제\d+조) \((.+)\)\s*$")
RE_PART_HEAD = re.compile(r"^## 제\d+관 ")


def body_text(path: Path) -> tuple[str, list[tuple[int, str | None, str | None]], str, str]:
    """F1 · F2 — (정리된 본문, [(시작 오프셋, article, title)], product, effective)."""
    lines = path.read_text(encoding="utf-8").splitlines()
    product = effective = doc_name = None
    for ln in lines[:6]:
        if m := RE_TITLE.match(ln):
            doc_name = m.group(1)
        if m := RE_META.search(ln):
            product, effective = m.group(1), m.group(2)
    if not (product and effective and doc_name):
        raise ChunkError(f"{path.name}: 머리말에서 상품코드 · 시행일 · 문서명을 찾지 못했다")

    out: list[str] = []
    marks: list[tuple[int, str | None, str | None]] = [(0, None, None)]
    started = False
    pos = 0
    for raw in lines:
        line = raw.replace("**", "").rstrip()
        if not started:
            if not RE_PART_HEAD.match(line):
                continue
            started = True
        if not line.strip() or line.strip() == "---" or line.startswith(">") or line.startswith("*"):
            continue
        if m := RE_ART_HEAD.match(line):
            marks.append((pos, m.group(1), m.group(2)))
        elif line.startswith("## 부칙"):
            marks.append((pos, "부칙", None))
        elif line.startswith("## ") and not RE_PART_HEAD.match(line):
            raise ChunkError(f"{path.name}: 알 수 없는 제목 줄 {line!r}")
        line = re.sub(r"^#+ ", "", line)  # F2
        out.append(line)
        pos += len(line) + 1  # + "\n"
    if not started:
        raise ChunkError(f"{path.name}: `## 제N관` 을 찾지 못했다")
    return "\n".join(out), marks, product, effective


def _article_at(marks: list[tuple[int, str | None, str | None]], offset: int) -> tuple[str | None, str | None]:
    art = (None, None)
    for p, a, t in marks:
        if p > offset:
            break
        art = (a, t)
    return art


def chunk_file(path: Path) -> list[Chunk]:
    text, marks, product, effective = body_text(path)
    chunks: list[Chunk] = []
    for i in range(0, len(text), SIZE):  # F3
        piece = text[i : i + SIZE]
        if not piece.strip():
            continue
        art, title = _article_at(marks, i)  # F5
        if art is None:  # 문서 첫머리 — 조각 안의 첫 조
            art, title = next(((a, t) for p, a, t in marks[1:] if p < i + SIZE), (None, None))
        c =Chunk(path.stem, product, art, title, piece, effective)
        c.strategy = STRATEGY
        chunks.append(c)
    return chunks


def spans(path: Path) -> int:
    """두 조 이상에 걸친 조각 수 (F5 — 시작 조만 적었을 때 잃는 정보의 크기)."""
    text, marks, *_ = body_text(path)
    n = 0
    for i in range(0, len(text), SIZE):
        if _article_at(marks, i) != _article_at(marks, min(i + SIZE, len(text)) - 1):
            n += 1
    return n


def chunk_dir(raw_dir: Path = RAW_DIR) -> list[Chunk]:
    files = sorted(raw_dir.glob("약관_*.md"))
    if not files:
        raise ChunkError(f"{raw_dir} 에 약관 파일이 없다")
    out: list[Chunk] = []
    for f in files:
        out.extend(chunk_file(f))
    return out


def self_check(raw_dir: Path = RAW_DIR) -> list[str]:
    """G-A0 — 문제 목록(빈 목록 = 통과). 이어 붙이면 본문과 같아야 하고, 마지막 조각 외에는 정확히 SIZE 자."""
    problems: list[str] = []
    for f in sorted(raw_dir.glob("약관_*.md")):
        text, *_ = body_text(f)
        cs = chunk_file(f)
        if "".join(c.content for c in cs) != text:
            problems.append(f"{f.stem}: 조각을 이어 붙인 결과가 본문과 다르다(유실 또는 중복)")
        bad = [k for k, c in enumerate(cs[:-1]) if len(c.content) != SIZE]
        if bad:
            problems.append(f"{f.stem}: {SIZE}자가 아닌 중간 조각 {bad}")
        if "**" in text or any(l.startswith("#") for l in text.split("\n")):
            problems.append(f"{f.stem}: `**` 또는 제목 `#` 잔존")
    return problems


if __name__ == "__main__":
    import sys

    sys.stdout.reconfigure(encoding="utf-8")
    for f in sorted(RAW_DIR.glob("약관_*.md")):
        text, *_ = body_text(f)
        cs = chunk_file(f)
        print(f"{f.stem}: 본문 {len(text)}자 -> {len(cs)}조각 · 마지막 {len(cs[-1].content)}자 · 여러 조에 걸친 조각 {spans(f)}")
    p = self_check()
    print("자기 검증", "PASS" if not p else "FAIL " + "; ".join(p))
