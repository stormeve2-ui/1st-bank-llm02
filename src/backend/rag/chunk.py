"""청킹 — 전략 B 구조 기반 (`clause`) · D-08 지식베이스설계서 2.1.1절 규칙 R1 ~ R10.

실행 (DB · 임베딩 없이 자르기만 — 적재 전 점검):
    ../../.venv/Scripts/python.exe -m rag.chunk            # src/backend 에서

규칙의 정본은 설계서 2.1.1절이다. 여기 규칙을 바꾸면 설계서도 같이 고친다.

  R1  조 경계 = `^### 제N조 (` 줄만. 다음 `###` · `## ` · `---` 전까지가 본문
  R2  본문 속 "제N조" 는 경계가 아니다 (줄 맨 앞 `###` 만 본다 — R1 정규식이 이미 보장)
  R3  항 없는 조 -> 조 1개 = 청크 1개 · article = '제N조'
  R4  항 있는 조 -> 항 1개 = 청크 1개 · article = '제N조 제M항' (제2조 정의 항목도 같다)
  R5  머리 문장은 제1항 청크에 붙인다
  R6  들여쓴 `- ` 하위 목록 · 항 뒤 이어지는 문단은 바로 앞 항에 붙는다
  R7  모든 청크 첫 줄에 `{관} > {article} ({제목})` — 문서명은 넣지 않는다(doc_id · product 로 구분) · 길이에 포함
  R8  `## 부칙` 전체 = 청크 1개 · article='부칙' · article_title=None
  R9  제목 · `>` 머리말 · 면책 고지 · 관 제목 줄 · `---` · 꼬리말 제외 (관 이름은 R7 머리말로만 쓴다)
  R10 `**` 제거 · 줄바꿈/들여쓰기 유지
  상한 500자를 넘는 청크가 생기면 멈춘다 (항 하나가 한도를 넘는 경우 — 규칙 재검토 대상)
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

STRATEGY = "clause"
MAX_CHARS = 500  # 안전 상한. 이를 넘는 항이 나오면 멈춘다 (설계서 2.1.1절)

RE_ARTICLE = re.compile(r"^### (제\d+조) \((.+)\)\s*$")    # R1
RE_ITEM = re.compile(r"^(\d+)\. ")                         # R4 항
RE_SUBLIST = re.compile(r"^\s+- ")                         # R6 하위 목록
RE_META = re.compile(r"상품코드\s+(\S+).*시행일\s+(\d{4}-\d{2}-\d{2})")
RE_TITLE = re.compile(r"^# 퍼스트뱅크 (.+?) 약관")
RE_PART = re.compile(r"^## (제\d+관 .+?)\s*$")                # R7 관


class ChunkError(ValueError):
    """규칙을 적용할 수 없는 입력. 조용히 넘기지 않는다."""


@dataclass
class Chunk:
    doc_id: str
    product: str
    article: str
    article_title: str | None
    content: str
    effective_date: str
    strategy: str = STRATEGY

    def __len__(self) -> int:
        return len(self.content)


def _clean(line: str) -> str:
    return line.replace("**", "").rstrip()  # R10


def _items(body: list[str]) -> list[tuple[str | None, str]]:
    """조 본문 -> [(항 번호 | None, 텍스트)]. 머리 문장(R5)·하위 목록(R6)은 소속 항에 붙인다."""
    items: list[tuple[str, list[str]]] = []
    preamble: list[str] = []
    for line in body:
        if not line.strip():
            continue
        if m := RE_ITEM.match(line):
            items.append((m.group(1), [line]))
        elif items:
            items[-1][1].append(line)  # R6 — 하위 목록 · 이어지는 문단
        elif RE_SUBLIST.match(line):
            raise ChunkError(f"항 없이 하위 목록이 나왔다: {line!r}")
        else:
            preamble.append(line)
    if not items:
        return [(None, "\n".join(preamble))]  # R3 항 없는 조
    if preamble:  # R5
        items[0] = (items[0][0], preamble + items[0][1])
    return [(n, "\n".join(ls)) for n, ls in items]


def chunk_file(path: Path) -> list[Chunk]:
    lines = path.read_text(encoding="utf-8").splitlines()
    doc_id = path.stem
    product = effective = doc_name = None
    for ln in lines[:6]:
        if m := RE_TITLE.match(ln):
            doc_name = m.group(1)
        if m := RE_META.search(ln):
            product, effective = m.group(1), m.group(2)
    if not (product and effective and doc_name):
        raise ChunkError(f"{path.name}: 머리말에서 상품코드 · 시행일 · 문서명을 찾지 못했다")

    chunks: list[Chunk] = []
    cur_art: tuple[str, str | None] | None = None
    part: str | None = None  # 현재 관 — R7 머리말에만 쓴다
    body: list[str] = []

    def add(article: str, title: str | None, header: str, text: str) -> None:
        content = f"{header}\n{text}"
        if len(content) > MAX_CHARS:
            raise ChunkError(f"청크가 상한 {MAX_CHARS}자를 넘는다 ({len(content)}자): {header}")
        chunks.append(Chunk(doc_id, product, article, title, content, effective))

    def flush() -> None:
        nonlocal cur_art, body
        if cur_art is None:
            return
        art, title = cur_art
        if art == "부칙":  # R8 — 분할하지 않는다 · 관에 속하지 않는다
            add("부칙", None, "부칙", "\n".join(l for l in body if l.strip()))
        else:
            if part is None:
                raise ChunkError(f"{path.name} {art}: 소속 관을 찾지 못했다")
            for no, text in _items(body):
                article = art if no is None else f"{art} 제{no}항"  # R3 · R4
                add(article, title, f"{part} > {article} ({title})", text)  # R7
        cur_art, body = None, []

    for raw in lines:
        line = _clean(raw)
        if m := RE_ARTICLE.match(line):  # R1
            flush()
            cur_art = (m.group(1), m.group(2))
        elif line.startswith("## 부칙"):  # R8
            flush()
            cur_art = ("부칙", None)
        elif m := RE_PART.match(line):  # 관 — 청크를 만들지 않고 이름만 기억한다
            flush()
            part = m.group(1)
        elif line.startswith("#") or line.strip() == "---":  # 조 끝 · R9
            flush()
        elif cur_art is not None and not line.startswith(">") and not line.startswith("*"):
            body.append(line)  # R9 — 조 밖의 머리말 · 면책 · 꼬리말은 cur_art 가 없어 버려진다
    flush()
    return chunks


def chunk_dir(raw_dir: Path) -> list[Chunk]:
    files = sorted(raw_dir.glob("약관_*.md"))
    if not files:
        raise ChunkError(f"{raw_dir} 에 약관 파일이 없다")
    out: list[Chunk] = []
    for f in files:
        out.extend(chunk_file(f))
    return out


RAW_DIR = Path(__file__).resolve().parents[3] / "data" / "raw"


if __name__ == "__main__":
    import statistics
    import sys

    sys.stdout.reconfigure(encoding="utf-8")
    cs = chunk_dir(RAW_DIR)
    by_doc: dict[str, list[Chunk]] = {}
    for c in cs:
        by_doc.setdefault(c.doc_id, []).append(c)
    for doc, lst in by_doc.items():
        ls = [len(c) for c in lst]
        whole = [c.article for c in lst if "항" not in c.article]
        print(f"{doc}: {len(lst)}청크 · 평균 {statistics.mean(ls):.0f}자 · {min(ls)} ~ {max(ls)} · 항 아닌 청크 {whole}")
    print(f"합계 {len(cs)}청크")
