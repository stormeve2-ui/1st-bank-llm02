"""임베딩 접속 확인 — G-A0 양방향 (D-08 DB · 임베딩 연결).

실행:
    .venv/Scripts/python.exe src/backend/check_embed.py

(a) 정상: 모델이 응답하고 차원이 chunks.embedding 과 같은가 · 같은 문장이 같은 벡터인가
(b) 실패: 없는 모델 · 틀린 주소 · 빈 텍스트 · 차원 불일치가 **실패로 판정되는가**

★ (b) 가 이 파일의 이유다. "임베딩이 돌았다"만 확인하면 **차원이 다른 모델로 바꿔도 통과한다** —
  그러면 적재는 되고 검색만 조용히 나빠진다.
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))


def main() -> int:
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    try:
        from dotenv import load_dotenv

        load_dotenv(ROOT / ".env")
    except Exception:
        pass

    from rag import embed as E

    fails: list[str] = []
    print("=" * 68)
    print("임베딩 접속 확인 — G-A0 양방향")
    print("=" * 68)
    print(f"대상  {E.OLLAMA_BASE_URL} · model={E.MODEL} · 설정 차원={E.DIM}")

    # ---------------------------------------------------------------- (a)
    print("\n[(a) 정상 방향]")
    p = E.probe()
    if not p.get("ok"):
        print(f"  FAIL  호출 실패 — {p.get('error')}")
        fails.append("접속 실패")
    else:
        print(f"  PASS  응답 — {p['elapsedMs']}ms · 실측 차원 {p['dimMeasured']}")
        if p["dimMeasured"] != E.DIM:
            fails.append(f"차원 {p['dimMeasured']} != {E.DIM}")

    # 약관 실제 문장으로 — 한국어 조항이 통과하는가 (ASCII 로만 확인하면 놓친다)
    try:
        texts = [
            "제5조 (이체 수수료) 당행 계좌 간 이체는 수수료를 면제한다.",
            "제10조 (중도해지이율) 만기 전에 해지하는 경우 경과 기간에 따라 약정이율의 일부를 적용한다.",
        ]
        vs = E.embed(texts)
        print(f"  PASS  약관 문장 2건 임베딩 — 각 {len(vs[0])} · {len(vs[1])} 차원")
        same = E.embed_one(texts[0])
        drift = max(abs(a - b) for a, b in zip(vs[0], same))
        mark = "PASS" if drift < 1e-6 else "WARN"
        print(f"  {mark}  같은 문장 재호출 최대 편차 {drift:.2e} (결정적이어야 적중률 비교가 성립한다)")

        def cos(a, b):
            na = math.sqrt(sum(x * x for x in a))
            nb = math.sqrt(sum(x * x for x in b))
            return sum(x * y for x, y in zip(a, b)) / (na * nb)

        near = cos(vs[0], E.embed_one("타행 이체 수수료가 얼마인가요?"))
        far = cos(vs[0], E.embed_one("화성에 지점이 있나요?"))
        mark = "PASS" if near > far else "FAIL"
        if near <= far:
            fails.append(f"유사도 순서가 뒤집혔다 (가까운 {near:.3f} <= 먼 {far:.3f})")
        print(f"  {mark}  유사도 방향 — 관련 질문 {near:.3f} > 무관 질문 {far:.3f}")
    except E.EmbedError as e:
        print(f"  FAIL  한국어 문장 임베딩 실패 — {e}")
        fails.append("한국어 임베딩 실패")

    # DB 컬럼 차원과 대조 — 설정값끼리 맞춰 봐도 의미가 없다
    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url:
        print("  SKIP  DATABASE_URL 이 없어 chunks 차원 대조를 못 했다")
        fails.append("DB 차원 대조 미수행")
    else:
        try:
            import psycopg

            with psycopg.connect(url, connect_timeout=15) as conn, conn.cursor() as cur:
                cur.execute(
                    """SELECT atttypmod FROM pg_attribute
                        WHERE attrelid='chunks'::regclass AND attname='embedding'"""
                )
                dim_db = cur.fetchone()[0]
            mark = "PASS" if dim_db == E.DIM else "FAIL"
            if dim_db != E.DIM:
                fails.append(f"chunks.embedding {dim_db} != 모델 {E.DIM}")
            print(f"  {mark}  chunks.embedding VECTOR({dim_db}) == 모델 출력 {E.DIM}")
        except Exception as e:
            print(f"  FAIL  chunks 차원 조회 실패 — {type(e).__name__}: {e}")
            fails.append("chunks 차원 조회 실패")

    # ---------------------------------------------------------------- (b)
    print("\n[(b) 실패 방향 — 알려진 실패가 실패로 판정되는가]")

    def expect_fail(label: str, fn) -> None:
        try:
            fn()
        except E.EmbedError as e:
            print(f"  PASS  {label} — 거부됨: {str(e).splitlines()[0][:80]}")
        except Exception as e:
            print(f"  WARN  {label} — EmbedError 밖의 예외: {type(e).__name__}. 호출부가 못 잡는다")
            fails.append(f"{label}: 예외 단일화 실패")
        else:
            print(f"  FAIL  {label} — 통과했다. 이 측정은 신뢰할 수 없다")
            fails.append(f"{label} 음성 판정 실패")

    expect_fail("빈 텍스트", lambda: E.embed([""]))
    expect_fail("없는 모델", lambda: _with(E, MODEL="no-such-model-xyz", fn=lambda: E.embed_one("x")))
    expect_fail("틀린 주소", lambda: _with(E, OLLAMA_BASE_URL="http://127.0.0.1:1", fn=lambda: E.embed_one("x")))
    expect_fail("차원 불일치(1024 모델에 512 기대)", lambda: _with(E, DIM=512, fn=lambda: E.embed_one("x")))

    print("\n" + "=" * 68)
    if fails:
        print("판정: 미통과")
        for f in fails:
            print("  - " + f)
        return 1
    print("판정: 통과 — (a) 접속 · 차원 · 한국어 · 유사도 방향 (b) 실패 4종 전건 거부")
    return 0


def _with(module, fn, **overrides):
    """모듈 상수를 일시 교체한다 — (b) 방향을 .env 를 건드리지 않고 재현하기 위해서다."""
    saved = {k: getattr(module, k) for k in overrides}
    for k, v in overrides.items():
        setattr(module, k, v)
    try:
        return fn()
    finally:
        for k, v in saved.items():
            setattr(module, k, v)


if __name__ == "__main__":
    raise SystemExit(main())
