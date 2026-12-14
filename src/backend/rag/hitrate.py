"""청킹 전략 적중률 실측 — Recall@1 · Recall@5 · MRR · D-08 지식베이스설계서 2.2절 · 5.1절 (G-A2).

실행 (src/backend 에서 — DB · 로컬 Ollama bge-m3 필요):
    ../../.venv/Scripts/python.exe -m rag.hitrate

무엇을 하는가
  1. `rag.evalset.ITEMS` (KB-01 ~ KB-10) 질의를 임베딩한다
  2. 전략별(`clause` · `fixed_120`)로 **벡터 단독** 검색 — `chunks` 의 해당 전략 행 **전부**를 코사인 거리 순으로 정렬
     (LIMIT 없이 전 순위를 받으므로 MRR 이 상위 k 에서 잘리지 않는다 · 근사 인덱스를 거치지 않도록 seqscan 강제)
  3. 판정 3종(`evalset.is_hit` — hang · jo · text)마다 첫 정답 순위 -> Recall@1 · Recall@5 · MRR

지표
  Recall@k  첫 정답 순위 <= k 인 문항 비율
  MRR       문항마다 1 / 첫 정답 순위 (정답 조각이 하나도 없으면 0) 의 평균

★ 판정 방식 선택(미결 D8-2)은 여기서 하지 않는다 — 세 방식을 모두 출력한다.
  `hang` 은 fixed_120 이 항을 모르므로 구조적으로 0 이다(비교용 아님).
"""

from __future__ import annotations

import sys

from rag.evalset import ITEMS, EvalItem, is_hit

STRATEGIES = ("fixed_120", "clause")
MODES = ("text", "jo", "hang")
KS = (1, 5)

Row = tuple[int, str, str | None, str]  # (chunk_id, doc_id, article, content)


def first_hit_rank(item: EvalItem, ranked: list[Row], mode: str) -> int | None:
    for i, (_cid, doc_id, article, content) in enumerate(ranked, 1):
        if is_hit(item, doc_id, article, content, mode):
            return i
    return None


def metrics(ranks: list[int | None]) -> dict[str, float]:
    n = len(ranks)
    out = {f"R@{k}": sum(1 for r in ranks if r is not None and r <= k) / n for k in KS}
    out["MRR"] = sum(1 / r for r in ranks if r is not None) / n
    return out


# ── 자기 검증 (G-A0) — 지표 계산기와 판정기가 틀리면 표 전체가 틀린다 ──

def self_check() -> list[str]:
    problems: list[str] = []
    # (a) 손으로 계산한 정답과 같은가: 순위 1 · 2 · 5 · 6 · 없음
    m = metrics([1, 2, 5, 6, None])
    want = {"R@1": 0.2, "R@5": 0.6, "MRR": (1 + 1 / 2 + 1 / 5 + 1 / 6) / 5}
    for k, v in want.items():
        if abs(m[k] - v) > 1e-9:
            problems.append(f"지표 {k} = {m[k]} != 기대 {v}")
    # (b) 알려진 정답 위치를 찾는가 / 오답만 있으면 못 찾는가
    it = ITEMS[0]
    wrong_doc = (1, "약관_가계대출거래", it.article, it.answer_text)   # 문구는 맞지만 다른 문서
    wrong_txt = (2, it.doc_id, it.article, "무관한 본문")                  # 문서 · 조항은 맞지만 문구 없음
    right = (3, it.doc_id, it.article, "앞 " + it.answer_text + " 뒤")
    if first_hit_rank(it, [wrong_doc, wrong_txt, right], "text") != 3:
        problems.append("text 판정이 3순위 정답을 못 찾았다")
    if first_hit_rank(it, [wrong_doc, wrong_txt], "text") is not None:
        problems.append("text 판정이 오답만 있는 목록에서 정답을 냈다")
    if first_hit_rank(it, [wrong_doc, wrong_txt], "jo") != 2:
        problems.append("jo 판정이 2순위(같은 문서 · 같은 조)를 못 찾았다")
    return problems


def search_all(conn, qvec: str, strategy: str) -> list[Row]:
    with conn.transaction():
        conn.execute("SET LOCAL enable_indexscan = off")
        conn.execute("SET LOCAL enable_bitmapscan = off")
        return conn.execute(
            "SELECT chunk_id, doc_id, article, content FROM chunks WHERE strategy = %s"
            " ORDER BY embedding <=> %s::vector, chunk_id",
            (strategy, qvec),
        ).fetchall()


def main() -> int:
    import psycopg

    from rag.embed import embed
    from rag.store import _url, _vec

    sys.stdout.reconfigure(encoding="utf-8")
    sc = self_check()
    print("G-A0 지표 · 판정기", "PASS" if not sc else "FAIL " + "; ".join(sc))
    if sc:
        return 1

    qvecs = [_vec(v) for v in embed([it.query for it in ITEMS])]
    table: dict[tuple[str, str], list[int | None]] = {}
    with psycopg.connect(_url(), connect_timeout=15) as conn:
        counts = dict(conn.execute("SELECT strategy, count(*) FROM chunks GROUP BY strategy").fetchall())
        print(f"전략별 행 수 {counts}")
        for s in STRATEGIES:
            if not counts.get(s):
                # 2026-12-14 G-A2 에서 fixed_120 을 채택하지 않아 삭제했다 (설계서 2.2절).
                # 재측정하려면 먼저 `python -m rag.store fixed_120` 으로 재적재한다.
                print(f"  {s:<9} 미적재 — 건너뜀 (재측정: python -m rag.store {s})")
                continue
            for it, qv in zip(ITEMS, qvecs):
                ranked = search_all(conn, qv, s)
                if len(ranked) != counts[s]:
                    print(f"FAIL  {s} {it.id}: 정렬 결과 {len(ranked)}행 != 전체 {counts[s]}행")
                    return 1
                for mode in MODES:
                    table.setdefault((s, mode), []).append(first_hit_rank(it, ranked, mode))
                top = ranked[0]
                print(f"  {s:<9} {it.id}  1위 {top[2] or '-':<12} 첫정답 "
                      + " · ".join(f"{m}={table[(s, m)][-1]}" for m in MODES))

    print("\n전략       판정   R@1   R@5   MRR    (문항별 첫 정답 순위)")
    for s in STRATEGIES:
        for mode in MODES:
            if (s, mode) not in table:
                continue
            ranks = table[(s, mode)]
            m = metrics(ranks)
            print(f"{s:<10} {mode:<5} {m['R@1']:.2f}  {m['R@5']:.2f}  {m['MRR']:.3f}  {ranks}")

    if counts.get("clause"):
        hybrid(qvecs)
    return 0


def hybrid(qvecs: list[str]) -> None:
    """clause + RRF 하이브리드 (`rag.search` 상수 그대로). 문항마다 첫 정답 조각의 벡터 · 키워드 · 융합 순위를 함께 낸다."""
    import psycopg

    from rag import search as S
    from rag.store import _url

    rr = S.rerank_enabled()
    print(f"\n── clause + 하이브리드 RRF (K={S.RRF_K} · W_VEC={S.W_VEC} · W_KW={S.W_KW} · 후보 {S.CANDIDATES})"
          f" · 리랭킹 {'ON 상위 ' + str(S.RERANK_N) if rr else 'OFF'} ──")
    print("문항   키워드적중행  1위(벡터/키워드)          근거 첫정답: 융합(벡터/키워드)   조항 첫정답   [리랭킹: 근거 융합순위 -> 최종 · 상태]")
    fallbacks = 0
    hy: dict[str, list[int | None]] = {m: [] for m in MODES}
    with psycopg.connect(_url(), connect_timeout=15) as conn:
        for it, qv in zip(ITEMS, qvecs):
            hits = S.search_with_vector(conn, it.query, qv, limit=10_000)
            ranked = [(h.chunk_id, h.doc_id, h.article, h.content) for h in hits]
            for mode in MODES:
                hy[mode].append(first_hit_rank(it, ranked, mode))
            kw_n = sum(1 for h in hits if h.kw_rank is not None)
            top = hits[0]
            r = hy["text"][-1]
            ans = hits[r - 1] if r else None
            fallbacks += hits[0].rerank.startswith("fallback")
            extra = f"   [{ans.fused_rank if ans else '-'} -> {r} · {hits[0].rerank}]" if rr else ""
            print(f"{it.id}  {kw_n:>4}       {top.article or '-':<12}({top.vec_rank}/{top.kw_rank})"
                  f"      {r}({ans.vec_rank if ans else '-'}/{ans.kw_rank if ans else '-'})"
                  f"                  {hy['jo'][-1]}{extra}")
    if rr:
        print(f"리랭킹 fallback {fallbacks} / {len(ITEMS)} (0 이 아니면 그 문항은 리랭킹 전 순서로 채점됐다)")
        for raw in S.RERANK_FAILURES:
            print(f"  fallback-parse 원문: {raw!r}")
    for mode in MODES:
        m = metrics(hy[mode])
        print(f"hybrid     {mode:<5} {m['R@1']:.2f}  {m['R@5']:.2f}  {m['MRR']:.3f}  {hy[mode]}")


def latency(rounds: int = 2) -> int:
    """`search()` 1회(질의 임베딩 + DB 하이브리드 + [리랭킹]) 의 벽시계 시간 — 리랭킹 끔 / 켬 평균.

    evalset 10 질의 × rounds 회. 끔 · 켬을 문항마다 번갈아 돌려 시간대 차이(네트워크 · 캐시)를 양쪽에 고르게 나눈다.
    첫 1회는 예열(임베딩 모델 적재 · 커넥션)로 버린다. limit = TOP_K (실제 `/chat` 이 받을 개수).
    """
    import statistics
    import time

    import psycopg

    from rag import search as S
    from rag.store import _url

    sys.stdout.reconfigure(encoding="utf-8")
    t: dict[bool, list[float]] = {False: [], True: []}
    fb = 0
    with psycopg.connect(_url(), connect_timeout=15) as conn:
        S.search(conn, ITEMS[0].query, rerank=False)  # 예열
        for _ in range(rounds):
            for it in ITEMS:
                for flag in (False, True):
                    t0 = time.perf_counter()
                    hits = S.search(conn, it.query, rerank=flag)
                    t[flag].append((time.perf_counter() - t0) * 1000)
                    fb += flag and hits[0].rerank.startswith("fallback")
    for flag in (False, True):
        v = t[flag]
        print(f"리랭킹 {'켬' if flag else '끔'}  n={len(v)}  평균 {statistics.mean(v):,.0f} ms  "
              f"중앙값 {statistics.median(v):,.0f} ms  최소 {min(v):,.0f}  최대 {max(v):,.0f}")
    print(f"켬 상태 fallback {fb} / {len(t[True])}")
    for raw in S.RERANK_FAILURES:
        print(f"  fallback-parse 원문: {raw!r}")
    return 0


if __name__ == "__main__":
    raise SystemExit(latency() if sys.argv[1:] == ["latency"] else main())
