"""검색 — 벡터 · 키워드 두 축을 RRF 로 합친다 · D-08 지식베이스설계서 5절 (F-006 · F-007).

실행 (src/backend 에서 — 자기 검증만):
    ../../.venv/Scripts/python.exe -m rag.search

두 축
  벡터    `embedding <=> 질의벡터` 코사인 거리 오름차순 (bge-m3 · 1024)
  키워드  `to_tsvector('simple', content) @@ 질의 낱말 OR` (D-07 `idx_chunks_fts` 설계와 같은 식 — 색인 쪽은 그대로)
          질의를 같은 `simple` 파서로 낱말로 나눈 뒤
            1. **조사 떼기** (`strip_josa`) — 낱말 끝의 조사를 긴 것부터 한 번 뗀다. 떼고 남는 줄기가 2자 미만이면
               떼지 않는다("한도" 의 '도' · "결과" 의 '과' 를 조사로 오인하지 않게)
            2. 줄기가 2자 이상이면 **앞부분 일치**(`'이자':*`) — 본문 쪽 "이자는" · "이자를" 도 맞는다.
               색인(`simple`)은 조사를 떼지 않으므로 질의 쪽에서 앞부분 일치로 메운다. 1자 줄기는 일치 그대로(`'수'`)
          정렬 = **겹친 질의 낱말 수**(서로 다른 줄기 몇 개가 맞았나) 내림차순 → 동률이면 `ts_rank` 내림차순 → chunk_id.
          `ts_rank` 단독은 범용어 한 낱말이 여러 번 나오는 조각을 위로 올린다(설계서 5.1.2절 "대출 37행").
병합    RRF — score = W_VEC / (RRF_K + 벡터 순위) + W_KW / (RRF_K + 키워드 순위). 한 축에만 있으면 그 축 항만 더한다.

결과 한 행에 **두 축의 순위를 함께** 담는다(`vec_rank` · `kw_rank`). 하이브리드가 효과가 없을 때
"한쪽 축이 죽었는가"를 숫자로 보려면 융합 점수만으로는 안 된다(설계서 5.2절 아래 주의).

리랭킹 (선택 · `.env` `RAG_RERANK=true`) — 융합 결과 **상위 RERANK_N(5)개만** LLM(`llm.generate`)이 질문에 대한
          근거 적합도로 다시 줄 세운다. 6위 이하는 그대로다 → **Recall@5 는 구조적으로 바뀌지 않는다**(R@1 · MRR 만 움직인다).
          LLM 출력이 1 ~ N 의 순열이 아니거나 호출이 실패하면 **원래 순서를 그대로 쓰고** `rerank` 를 `"fallback"` 으로 남긴다
          — 검색이 LLM 장애로 멈추지 않게. 끈 상태(기본값)에서는 LLM 을 호출하지 않는다.
          ★ 질의가 외부 LLM 으로 나간다 — 생성과 같은 REG-010 판정을 따른다. 마스킹은 호출하는 쪽(D-09 `/chat`)의 몫이다.
          ★ 리랭킹 프롬프트는 `prompts/rerank.md` 에 있다(D-14 · 2026-12-14 이관 · 문장 무변경). 이력은 D-11 6절.

여기서 하지 않는 것: 프롬프트 조립 · `/chat` 연결 (D-09).
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Callable

# ── 조사 목록 — 긴 것부터 맞춘다("에서" 를 '서' 보다 먼저). 바꾸면 설계서 5.1절에 새 행으로 재측정 ──
JOSA = sorted({
    "에서는", "으로는", "에게서", "까지는", "부터는", "이라도", "이라고", "에서도", "으로도",
    "에서", "으로", "에게", "한테", "까지", "부터", "처럼", "보다", "마다", "이나", "이랑", "라도", "에는", "에도",
    "은", "는", "이", "가", "을", "를", "에", "의", "도", "로", "만", "와", "과", "나", "랑", "요",
}, key=len, reverse=True)
MIN_STEM = 2        # 조사를 떼고 남는 줄기의 최소 길이 · 앞부분 일치를 거는 최소 길이


def strip_josa(word: str) -> str:
    """낱말 끝 조사를 한 번 뗀다. 줄기가 MIN_STEM 자 미만이 되면 떼지 않는다."""
    for j in JOSA:
        if word.endswith(j) and len(word) - len(j) >= MIN_STEM:
            return word[: -len(j)]
    return word


def query_terms(conn, text: str) -> list[str]:
    """질의 -> `to_tsquery('simple', …)` 항 목록 (줄기 중복 제거 · 순서 유지)."""
    words = conn.execute(
        "SELECT unnest(lexemes) FROM ts_debug('simple', %s)", (text,)
    ).fetchall()
    out: list[str] = []
    for (w,) in words:
        stem = strip_josa(w)
        lit = "'" + stem.replace("\\", "\\\\").replace("'", "''") + "'"
        term = lit + (":*" if len(stem) >= MIN_STEM else "")
        if term not in out:
            out.append(term)
    return out

# ── 가중치 상수 — 바꾸면 설계서 5.1절에 새 행으로 재측정을 남긴다 ──
RRF_K = 60          # RRF 표준값. 순위 1 과 2 의 점수 차를 줄여 한 축의 1위가 독주하지 않게 한다
W_VEC = 1.0         # 벡터 축 가중치
W_KW = 1.0          # 키워드 축 가중치
CANDIDATES = 50     # 축마다 융합에 넣는 상위 후보 수 (clause 140행 기준 — 이보다 뒤는 융합에서 빠진다)
TOP_K = 5           # 기본 반환 개수

STRATEGY = "clause"  # 2.2절 G-A2 선택

# ── 리랭킹 — 바꾸면 설계서 5.1절에 새 행으로 재측정 ──
RERANK_N = 5        # LLM 이 다시 줄 세우는 상위 개수
RERANK_FAILURES: list[str] = []   # 최근 fallback-parse 원문(앞 200자 · 최대 20건) — 원인 진단용. 질의 본문은 담지 않는다


def rerank_enabled() -> bool:
    """`.env` `RAG_RERANK` — true/1/on/yes 면 켠다. 기본 끔. 호출 시점에 읽는다(평가에서 켜고 끄기 위해)."""
    return os.getenv("RAG_RERANK", "false").strip().lower() in ("1", "true", "on", "yes")


@dataclass(frozen=True)
class Hit:
    chunk_id: int
    doc_id: str
    product: str
    article: str | None
    article_title: str | None
    content: str
    score: float             # RRF 점수
    vec_rank: int | None     # 벡터 축 순위 (후보 밖이면 None)
    kw_rank: int | None      # 키워드 축 순위 (낱말이 하나도 안 겹치거나 후보 밖이면 None)
    similarity: float | None # 1 − 코사인 거리
    kw_score: float | None   # ts_rank (동률 깨기용)
    kw_overlap: int | None   # 겹친 질의 줄기 수 (키워드 축 정렬 기준)
    fused_rank: int = 0      # 리랭킹 전 융합 순위 (1부터)
    rerank: str = "off"      # off · ok · fallback-parse(출력이 순열 아님) · fallback-error(호출 실패)
    effective_date: str | None = None  # 약관 시행일 (ISO) — D-09 citation 이벤트 · 검색 순위와 무관


_SQL = """
WITH t AS (
  SELECT term, to_tsquery('simple', term) AS tq FROM unnest(%(terms)s::text[]) AS term
),
q AS (
  SELECT to_tsquery('simple', string_agg(term, ' | ')) AS tsq FROM t
),
base AS (
  SELECT * FROM chunks
  WHERE strategy = %(strategy)s AND (%(product)s::text IS NULL OR product = %(product)s)
),
v AS (
  SELECT chunk_id, 1 - (embedding <=> %(vec)s::vector) AS sim,
         row_number() OVER (ORDER BY embedding <=> %(vec)s::vector, chunk_id) AS r
  FROM base
  ORDER BY r LIMIT %(cand)s
),
km AS (
  SELECT b.chunk_id, count(*) AS ov, ts_rank(to_tsvector('simple', b.content), q.tsq) AS kws
  FROM base b JOIN t ON to_tsvector('simple', b.content) @@ t.tq, q
  GROUP BY b.chunk_id, b.content, q.tsq
),
k AS (
  SELECT chunk_id, ov, kws, row_number() OVER (ORDER BY ov DESC, kws DESC, chunk_id) AS r
  FROM km
  ORDER BY r LIMIT %(cand)s
)
SELECT b.chunk_id, b.doc_id, b.product, b.article, b.article_title, b.content,
       COALESCE(%(wv)s / (%(k)s + v.r), 0) + COALESCE(%(wk)s / (%(k)s + k.r), 0) AS score,
       v.r, k.r, v.sim, k.kws, k.ov, b.effective_date
FROM base b
LEFT JOIN v USING (chunk_id)
LEFT JOIN k USING (chunk_id)
WHERE v.r IS NOT NULL OR k.r IS NOT NULL
ORDER BY score DESC, v.r NULLS LAST, b.chunk_id
LIMIT %(limit)s
"""


def search_with_vector(conn, text: str, qvec: str, *, limit: int = TOP_K, product: str | None = None,
                       strategy: str = STRATEGY, w_vec: float = W_VEC, w_kw: float = W_KW,
                       candidates: int = CANDIDATES, rerank: bool | None = None) -> list[Hit]:
    """질의 벡터를 이미 가진 경우(평가 · 일괄). `qvec` 은 `rag.store._vec` 형식 문자열.
    `rerank` None 이면 `.env` `RAG_RERANK` 를 따른다."""
    rows = conn.execute(_SQL, {
        "terms": query_terms(conn, text), "vec": qvec, "strategy": strategy, "product": product,
        "cand": candidates, "limit": limit, "k": float(RRF_K), "wv": float(w_vec), "wk": float(w_kw),
    }).fetchall()
    hits = [Hit(r[0], r[1], r[2], r[3], r[4], r[5], float(r[6]), r[7], r[8],
                None if r[9] is None else float(r[9]), None if r[10] is None else float(r[10]),
                r[11], i, effective_date=None if r[12] is None else r[12].isoformat())
            for i, r in enumerate(rows, 1)]
    if rerank_enabled() if rerank is None else rerank:
        hits = rerank_hits(text, hits)
    return hits


# ── 리랭킹 ──

# 리랭킹 프롬프트는 prompts/rerank.md (D-14 · D-11 5.3절). 문장을 여기 두지 않는다 — 변경 이력이 두 곳으로 갈린다.
RERANK_PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "rerank.md"


def load_rerank_system() -> str:
    """prompts/rerank.md 를 읽는다. 없으면 OSError — 호출 쪽(rerank_hits)이 원래 순서로 되돌린다."""
    return RERANK_PROMPT_PATH.read_text(encoding="utf-8").strip()


def _rerank_prompt(question: str, hits: list[Hit]) -> str:
    parts = [f"질문: {question}", ""]
    for i, h in enumerate(hits, 1):
        parts.append(f"[{i}] {h.content}")
    return "\n".join(parts)


def parse_order(raw: str, n: int) -> list[int] | None:
    """LLM 출력에서 1 ~ n 순열을 꺼낸다. 순열이 아니면 None (원래 순서로 되돌린다)."""
    m = re.search(r"\[[^\[\]]*\]", raw or "")
    if not m:
        return None
    try:
        order = json.loads(m.group(0))
    except ValueError:
        return None
    if not isinstance(order, list):
        return None
    # 숫자 문자열("5")은 받는다 — 2026-12-14 실측에서 같은 순서를 절반은 문자열로 냈다(5.1.4절 측정 도구 오류)
    order = [int(x) if isinstance(x, str) and x.strip().isdigit() else x for x in order]
    if not all(type(x) is int for x in order):
        return None
    return order if sorted(order) == list(range(1, n + 1)) else None


def rerank_hits(question: str, hits: list[Hit], gen: Callable[[list[dict], str], str] | None = None) -> list[Hit]:
    """상위 RERANK_N 개를 LLM 순서로 바꾼다. `gen` 은 자기 검증에서 가짜 LLM 을 넣기 위한 자리(기본 `llm.generate`)."""
    head, tail = hits[:RERANK_N], hits[RERANK_N:]
    if len(head) < 2:
        return [replace(h, rerank="ok") for h in head] + tail
    if gen is None:
        from llm import generate as gen
    try:
        raw = gen([{"role": "user", "content": _rerank_prompt(question, head)}], load_rerank_system())
    except Exception:  # LLM 장애 · rerank.md 없음으로 검색을 멈추지 않는다 — 원래 순서
        return [replace(h, rerank="fallback-error") for h in head] + tail
    order = parse_order(raw, len(head))
    if order is None:
        RERANK_FAILURES[:] = (RERANK_FAILURES + [(raw or "")[:200]])[-20:]
        return [replace(h, rerank="fallback-parse") for h in head] + tail
    return [replace(head[i - 1], rerank="ok") for i in order] + tail


def search(conn, text: str, **kw) -> list[Hit]:
    """하이브리드 검색. 질의를 임베딩해 `search_with_vector` 로 넘긴다."""
    from rag.embed import embed_one
    from rag.store import _vec

    return search_with_vector(conn, text, _vec(embed_one(text)), **kw)


# ── 자기 검증 (G-A0) — 융합 식 · 두 축이 각각 맞게 도는가 ──

def self_check(conn) -> list[str]:
    from rag.embed import embed_one
    from rag.store import _vec

    problems: list[str] = []
    n = conn.execute("SELECT count(*) FROM chunks WHERE strategy = %s", (STRATEGY,)).fetchone()[0]

    # (a-1) 키워드 축이 산다: 조 제목에만 있는 낱말("금리인하요구권")은 그 조 조각을 키워드 1위로 올린다
    t = "금리인하요구권"
    hits = search_with_vector(conn, t, _vec(embed_one(t)), limit=n, candidates=n, rerank=False)
    kw1 = [h for h in hits if h.kw_rank == 1]
    if not kw1 or not (kw1[0].article or "").startswith("제13조"):
        problems.append(f"키워드 축 1위가 제13조가 아니다: {[(h.article, h.kw_rank) for h in kw1]}")

    # (a-2) W_KW = 0 이면 융합 순서 == 벡터 순서 (융합 식이 축 가중치를 따른다)
    t = "대출 이자를 밀리면 연체 이자는 몇 프로 붙어요?"
    qv = _vec(embed_one(t))
    only_v = search_with_vector(conn, t, qv, limit=n, candidates=n, w_kw=0.0, rerank=False)
    if [h.vec_rank for h in only_v] != list(range(1, n + 1)):
        problems.append("W_KW=0 인데 융합 순서가 벡터 순위와 다르다")

    # (a-3) RRF 점수 손 계산 대조
    both = search_with_vector(conn, t, qv, limit=n, candidates=n, rerank=False)
    for h in both:
        want = (W_VEC / (RRF_K + h.vec_rank) if h.vec_rank else 0) + (W_KW / (RRF_K + h.kw_rank) if h.kw_rank else 0)
        if abs(h.score - want) > 1e-9:
            problems.append(f"#{h.chunk_id} RRF 점수 {h.score} != 손 계산 {want}")
            break

    # (b-1) 알려진 실패: 약관에 없는 낱말만 넣으면 키워드 축은 0건이어야 한다
    t = "zzqx qqzz"
    hits = search_with_vector(conn, t, _vec(embed_one(t)), limit=n, candidates=n, rerank=False)
    if any(h.kw_rank is not None for h in hits):
        problems.append("약관에 없는 낱말인데 키워드 축이 적중을 냈다")

    # 조사 떼기 — (a) 뗄 것은 뗀다 (b) 조사처럼 보이는 낱말 끝은 남긴다
    want = {"이자를": "이자", "통장이": "통장", "계좌로": "계좌", "은행에서": "은행", "금리인하요구권을": "금리인하요구권",
            "수수료는": "수수료",
            "한도": "한도", "결과": "결과", "이자": "이자", "할": "할", "수": "수", "만기": "만기", "은행": "은행"}
    for w, s in want.items():
        if strip_josa(w) != s:
            problems.append(f"strip_josa({w!r}) = {strip_josa(w)!r} != {s!r}")

    # (a-4) 조사 붙은 낱말도 키워드로 맞는다 — 이전(조사 떼기 전)에는 0건이었다
    t = "금리인하요구권을"
    hits = search_with_vector(conn, t, _vec(embed_one(t)), limit=n, candidates=n, rerank=False)
    kw1 = [h for h in hits if h.kw_rank == 1]
    if not kw1 or not (kw1[0].article or "").startswith("제13조"):
        problems.append(f"'금리인하요구권을' 키워드 1위가 제13조가 아니다: {[(h.article, h.kw_rank) for h in kw1]}")

    # (a-5) 키워드 순위는 겹친 줄기 수의 내림차순이다 + 겹친 수 손 계산 대조 (2개 이상 겹친 행이 실제로 있어야 의미가 있다)
    t = "대출 이자를 밀리면 연체 이자는 몇 프로 붙어요?"
    hits = [h for h in search_with_vector(conn, t, qv, limit=n, candidates=n, rerank=False) if h.kw_rank is not None]
    hits.sort(key=lambda h: h.kw_rank)
    ovs = [h.kw_overlap for h in hits]
    if ovs != sorted(ovs, reverse=True):
        problems.append(f"키워드 순위가 겹친 수 내림차순이 아니다: {ovs[:10]}")
    if not ovs or ovs[0] < 2:
        problems.append("겹친 수 2 이상인 행이 없다 — 정렬 검사가 무의미하다")
    terms = query_terms(conn, t)
    for h in hits[:3] + hits[-3:]:
        hand = sum(conn.execute("SELECT to_tsvector('simple', %s) @@ to_tsquery('simple', %s)", (h.content, tm)).fetchone()[0]
                   for tm in terms)
        if hand != h.kw_overlap:
            problems.append(f"#{h.chunk_id} 겹친 수 {h.kw_overlap} != 손 계산 {hand}")
    return problems


def self_check_rerank() -> list[str]:
    """리랭킹 자기 검증 — 가짜 LLM 으로 (a) 올바른 순열이면 그대로 바꾸는가 (b) 잘못된 출력 · 장애면 원래 순서인가. DB · LLM 불필요."""
    problems: list[str] = []
    hits = [Hit(i, "d", "p", f"제{i}조", None, f"조각{i}", 0.0, i, None, None, None, None, i) for i in range(1, 8)]

    def fake(out):
        def g(_m, _s):
            if isinstance(out, Exception):
                raise out
            return out
        return g

    # (a) 정상 — 설명이 섞여도 배열만 꺼낸다 · 6위 이하는 그대로 · fused_rank 보존
    got = rerank_hits("q", hits, fake("순서: [3, 1, 2, 5, 4]"))
    if [h.chunk_id for h in got] != [3, 1, 2, 5, 4, 6, 7]:
        problems.append(f"정상 순열을 반영하지 못했다: {[h.chunk_id for h in got]}")
    got = rerank_hits("q", hits, fake('["3", "1", "2", "5", "4"]'))  # 실측에서 나온 꼴
    if [h.chunk_id for h in got] != [3, 1, 2, 5, 4, 6, 7]:
        problems.append(f"숫자 문자열 순열을 받지 못했다: {[h.chunk_id for h in got]}")
    if [h.fused_rank for h in got[:2]] != [3, 1] or {h.rerank for h in got[:5]} != {"ok"} or got[5].rerank != "off":
        problems.append("fused_rank · rerank 표시가 틀렸다")
    # (b) 알려진 실패 — 전부 원래 순서 + fallback
    for name, out in {"중복": "[1, 1, 2, 3, 4]", "누락": "[1, 2, 3, 4]", "범위 밖": "[1, 2, 3, 4, 6]",
                      "배열 없음": "1번이 제일 적합합니다", "깨진 JSON": "[1, 2, 3,, 4, 5]", "숫자 아닌 문자열": '["a","b","c","d","e"]', "실수": "[1.0, 2, 3, 4, 5]", "불리언": "[true, 2, 3, 4, 5]",
                      "빈 출력": "", "LLM 장애": RuntimeError("down")}.items():
        try:
            got = rerank_hits("q", hits, fake(out))
        except Exception as e:
            problems.append(f"{name}: 예외로 멈췄다 {type(e).__name__}")
            continue
        want = "fallback-error" if name == "LLM 장애" else "fallback-parse"
        if [h.chunk_id for h in got] != list(range(1, 8)) or got[0].rerank != want:
            problems.append(f"{name}: 원래 순서로 되돌리지 않았다 {[h.chunk_id for h in got]}")
    # 끈 상태 기본값
    if os.getenv("RAG_RERANK") is None and rerank_enabled():
        problems.append("RAG_RERANK 미설정인데 켜져 있다")
    return problems


if __name__ == "__main__":
    import sys

    import psycopg

    from rag.store import _url

    sys.stdout.reconfigure(encoding="utf-8")
    print(f"상수  RRF_K={RRF_K} · W_VEC={W_VEC} · W_KW={W_KW} · CANDIDATES={CANDIDATES} · TOP_K={TOP_K}")
    with psycopg.connect(_url(), connect_timeout=15) as conn:
        p = self_check(conn)
    print("G-A0 검색", "PASS" if not p else "FAIL " + "; ".join(p))
    r = self_check_rerank()
    print(f"G-A0 리랭킹 (가짜 LLM) RAG_RERANK={'on' if rerank_enabled() else 'off'}", "PASS" if not r else "FAIL " + "; ".join(r))
    p += r
    raise SystemExit(0 if not p else 1)
