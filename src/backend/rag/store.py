"""적재 — 청크 + 임베딩 -> `chunks` 테이블 (D-08 지식베이스설계서 2절 · D-07 3.5절).

실행 (src/backend 에서):
    ../../.venv/Scripts/python.exe -m rag.store                  # 전략 clause 재적재 + 검증
    ../../.venv/Scripts/python.exe -m rag.store fixed_120        # 전략 A 고정 길이 재적재 + 검증

무엇을 하는가
  1. data/raw/ 약관을 자른다 — clause: `rag.chunk` (설계서 2.1.1절 R1 ~ R10) · fixed_120: `rag.chunk_fixed` (2.1.2절 F1 ~ F5)
  2. `rag.embed` 로 임베딩한다 (bge-m3 · 1024)
  3. **한 트랜잭션**에서 `DELETE ... WHERE strategy = {고른 전략}` 후 INSERT — 다시 돌려도 중복이 생기지 않고,
     다른 전략의 행은 건드리지 않는다
  4. 적재 결과를 청커 출력과 행 단위로 대조한다 (G-A0 — 아래 verify)

접속은 소유자 롤(`DATABASE_URL`)이다. 에이전트 롤 `fb_agent_ro` 는 chunks 를 읽기만 한다 (sql/06 주석).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from rag import chunk, chunk_fixed
from rag.chunk import RAW_DIR, Chunk
from rag.embed import DIM, embed

ROOT = Path(__file__).resolve().parents[3]


def _url() -> str:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url:
        raise SystemExit("FAIL  .env 의 DATABASE_URL 이 비어 있다")
    return url


def _vec(v: list[float]) -> str:
    return "[" + ",".join(f"{x:.8f}" for x in v) + "]"


CHUNKERS = {chunk.STRATEGY: chunk.chunk_dir, chunk_fixed.STRATEGY: chunk_fixed.chunk_dir}


def load(conn, chunks: list[Chunk], strategy: str) -> int:
    vectors = embed([c.content for c in chunks])
    with conn.transaction():
        cur = conn.execute("DELETE FROM chunks WHERE strategy = %s", (strategy,))
        deleted = cur.rowcount
        for c, v in zip(chunks, vectors):
            conn.execute(
                "INSERT INTO chunks (doc_id, product, article, article_title, content, strategy, effective_date, embedding)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s::vector)",
                (c.doc_id, c.product, c.article, c.article_title, c.content, c.strategy, c.effective_date, _vec(v)),
            )
    return deleted


def verify(conn, expected: list[Chunk], strategy: str) -> list[str]:
    """적재 결과 대조. 문제 목록을 돌려준다 (빈 목록 = 통과)."""
    problems: list[str] = []
    rows = conn.execute(
        "SELECT doc_id, product, article, article_title, content, effective_date::text,"
        " vector_dims(embedding), embedding IS NULL"
        " FROM chunks WHERE strategy = %s ORDER BY chunk_id",
        (strategy,),
    ).fetchall()
    if len(rows) != len(expected):
        problems.append(f"행 수 {len(rows)} != 청커 출력 {len(expected)}")
    for i, (r, c) in enumerate(zip(rows, expected)):
        want = (c.doc_id, c.product, c.article, c.article_title, c.content, c.effective_date)
        if tuple(r[:6]) != want:
            problems.append(f"{i}번 행 불일치: DB {r[2]} {r[4][:30]!r} / 기대 {c.article} {c.content[:30]!r}")
        if r[7] or r[6] != DIM:
            problems.append(f"{i}번 행 임베딩 이상: NULL={r[7]} · 차원={r[6]}")
    # 2단 질의 연결 키 — accounts.product 가 가리키는 약관이 chunks 에 있어야 한다 (설계서 3.1절)
    missing = conn.execute(
        "SELECT DISTINCT a.product FROM accounts a"
        " WHERE NOT EXISTS (SELECT 1 FROM chunks c WHERE c.product = a.product AND c.strategy = %s)",
        (strategy,),
    ).fetchall()
    if missing:
        problems.append(f"accounts.product 중 chunks 에 없는 것: {[m[0] for m in missing]}")
    return problems


def main() -> int:
    import psycopg

    sys.stdout.reconfigure(encoding="utf-8")
    strategy = sys.argv[1] if len(sys.argv) > 1 else chunk.STRATEGY
    if strategy not in CHUNKERS:
        raise SystemExit(f"FAIL  알 수 없는 전략 {strategy!r} — {list(CHUNKERS)}")
    chunks = CHUNKERS[strategy](RAW_DIR)
    if any(c.strategy != strategy for c in chunks):
        raise SystemExit("FAIL  청커가 다른 전략 태그를 돌려줬다")
    print(f"청킹  {len(chunks)}청크 (strategy={strategy})")
    with psycopg.connect(_url(), connect_timeout=15) as conn:
        deleted = load(conn, chunks, strategy)
        print(f"적재  기존 {strategy} {deleted}행 삭제 -> {len(chunks)}행 삽입")

        # G-A0 (a) 정상: 실제 적재본이 청커 출력과 같다고 판정되는가
        ok = verify(conn, chunks, strategy)
        print("검증(a) 정상 대조  ", "PASS" if not ok else "FAIL " + "; ".join(ok))
        # G-A0 (b) 실패: 기대값을 한 곳 바꿨을 때 불일치로 잡는가 — 잡지 못하면 대조 도구가 무용하다
        tampered = list(chunks)
        t = tampered[5]
        tampered[5] = Chunk(t.doc_id, t.product, t.article, t.article_title, t.content + " ", t.effective_date, t.strategy)
        bad = verify(conn, tampered[:-1], strategy)
        print("검증(b) 변조 탐지  ", "PASS" if len(bad) >= 2 else f"FAIL (탐지 {len(bad)}건 — 도구가 틀렸다)")

        for doc, n, mn, mx, avg in conn.execute(
            "SELECT doc_id, count(*), min(length(content)), max(length(content)), round(avg(length(content)))"
            " FROM chunks WHERE strategy = %s GROUP BY doc_id ORDER BY doc_id",
            (strategy,),
        ):
            print(f"  {doc}: {n}행 · 평균 {avg}자 · {mn} ~ {mx}")
        others = conn.execute("SELECT strategy, count(*) FROM chunks GROUP BY strategy ORDER BY 1").fetchall()
        print(f"  전략별 행 수: {others}")
    return 0 if (not ok and len(bad) >= 2) else 1


if __name__ == "__main__":
    raise SystemExit(main())
