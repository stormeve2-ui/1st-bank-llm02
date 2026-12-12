"""DB 접속 확인 — G-A0 양방향 (D-07 13절 · D-08 전제).

실행:
    .venv/Scripts/python.exe src/backend/check_db.py            # .env 의 DATABASE_URL
    .venv/Scripts/python.exe src/backend/check_db.py --from-apkey  # .AP-key.md 4절에서 조립

무엇을 확인하는가
  (a) 정상 방향 — 접속되고, 서버 · 롤 · 확장 · 정본 행 수가 D-07 12절 기대값과 같은가
  (b) 실패 방향 — 틀린 비밀번호가 실패로 판정되는가 (한 방향만 본 측정은 실패를 통과시킨다)

이 스크립트는 비밀값을 출력하지 않는다. 접속 문자열은 host · port · user · dbname 만 찍는다.
읽기만 한다 — INSERT · UPDATE · DDL 을 실행하지 않는다 (C-1 · C-4).
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parents[2]

# D-07 12절 기대 행 수 — 정본 5테이블은 C-1 대상이며 바뀌면 사고다
EXPECTED_SEED = {
    "customers": 5,
    "accounts": 10,
    "loans": 3,
    "transactions": 10,
    "rates": 8,
}
EXPECTED_NEW = {  # D-07 4절 신설 3종 (미적재면 "없음"이 정상)
    "catalog_products": 7,
    # ★ 9 다. D-07 4.6절 표의 열거 행은 9건인데 절 머리말 · 12절은 10 으로 적혀 있다 —
    #   설계서 산술 오기이며 미결 D7-9 로 올렸다. 숫자를 맞추려 행을 더 넣지 않았다.
    "product_benefits": 9,
    "benefit_achievements": 3,
}


def safe(url: str) -> str:
    """비밀값을 제거한 접속 대상 표기."""
    try:
        p = urlsplit(url)
        return f"{p.hostname}:{p.port} · user={(p.username or '')[:40]} · db={p.path.lstrip('/')}"
    except Exception:
        return "(파싱 불가)"


def url_from_apkey() -> str | None:
    """.AP-key.md 4절의 접속 문자열 템플릿 + 비밀번호를 메모리에서만 조립한다."""
    path = ROOT / ".AP-key.md"
    if not path.exists():
        return None
    text = path.read_text(encoding="utf-8")
    # 이 파일에는 설명용 예시 문자열도 있다 — 실제 호스트가 들어 있는 것만 고른다
    cands = [c.strip("`'\" ") for c in re.findall(r"postgres(?:ql)?://[^\s|`'\"]+", text)]
    template = next((c for c in cands if "@" in c and "." in c.split("@")[-1] and "..." not in c), None)
    if not template:
        return None
    pw = None
    for line in text.splitlines():
        if "비밀번호" in line and "|" in line:
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            cand = cells[-1] if cells else ""
            cand = cand.replace("**", "").strip()
            if cand and not cand.startswith("{") and "URL" not in cand and "%" not in cand:
                pw = cand
                break
    if not pw:
        return None
    return re.sub(r"\[YOUR-DATABASE-PASSWORD\]|\[PASSWORD\]", quote(pw, safe=""), template)


def main() -> int:
    # Windows 기본 콘솔 코드페이지(cp949)에서 출력이 깨지지 않게 한다
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    from_apkey = "--from-apkey" in sys.argv
    try:
        from dotenv import load_dotenv

        load_dotenv(ROOT / ".env")
    except Exception:
        pass

    url = (os.environ.get("DATABASE_URL") or "").strip()
    source = ".env DATABASE_URL"
    if from_apkey or not url:
        alt = url_from_apkey()
        if alt:
            url, source = alt, ".AP-key.md 4절 (조립)"

    print("=" * 68)
    print("DB 접속 확인 — G-A0 양방향")
    print("=" * 68)
    if not url:
        print("FAIL  접속 문자열이 없다 — .env 의 DATABASE_URL 이 비어 있고 .AP-key.md 조립도 실패했다")
        return 2
    print(f"출처  {source}")
    print(f"대상  {safe(url)}")

    if ":6543" in url:
        print("WARN  Transaction pooler(:6543) 다 — prepared statement 미지원으로 체크포인터가 깨진다 (D-07 1절)")

    import psycopg

    fails: list[str] = []
    not_applied_flag = [False]

    # ---------------------------------------------------------------- (a)
    print("\n[(a) 정상 방향]")
    try:
        with psycopg.connect(url, connect_timeout=15) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT version(), current_user, session_user, current_database()")
                ver, cur_user, sess_user, dbname = cur.fetchone()
                print(f"  PASS  접속 성공 — {ver.split(',')[0]}")
                print(f"  INFO  current_user={cur_user} · session_user={sess_user} · db={dbname}")
                if cur_user in ("postgres", "neondb_owner"):
                    print("  WARN  소유자 롤로 붙었다 — D-07 11.2절: 이 롤로 접속하면 모든 REVOKE 가 무효다")

                # 11.3절 ② BYPASSRLS 실측
                cur.execute(
                    """SELECT rolname, rolsuper, rolbypassrls FROM pg_roles
                        WHERE rolname IN (current_user,'postgres','fb_agent_app','fb_host_app',
                                          'fb_agent_ro','fb_host_ro') ORDER BY 1"""
                )
                rows = cur.fetchall()
                print("  INFO  롤 · BYPASSRLS 실측 (D-07 11.3절 ②):")
                for name, sup, byp in rows:
                    print(f"          {name:<14} super={sup} bypassrls={byp}")
                have = {r[0] for r in rows}
                for r in ("fb_agent_ro", "fb_host_ro", "fb_agent_app", "fb_host_app"):
                    if r not in have:
                        print(f"  INFO  롤 {r} 없음 — 06_grants.sql · 10_grants_app.sql 미적용 (D-08 차례)")

                # 확장
                cur.execute("SELECT extname, extversion FROM pg_extension WHERE extname='vector'")
                ext = cur.fetchone()
                if ext:
                    print(f"  PASS  pgvector 설치됨 — v{ext[1]}")
                else:
                    print("  MISS  pgvector 없음 — CREATE EXTENSION vector 미실행 (D-08 차례)")

                # 스키마
                cur.execute(
                    """SELECT nspname FROM pg_namespace
                        WHERE nspname IN ('public','host','app','agent') ORDER BY 1"""
                )
                print("  INFO  스키마: " + ", ".join(r[0] for r in cur.fetchall()))

                # 정본 행 수 (C-1)
                cur.execute(
                    """SELECT table_name FROM information_schema.tables
                        WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1"""
                )
                tables = {r[0] for r in cur.fetchall()}
                print("  INFO  public 테이블 " + str(len(tables)) + "개")

                missing_seed = [t for t in EXPECTED_SEED if t not in tables]
                if len(missing_seed) == len(EXPECTED_SEED):
                    print("  MISS  정본 5테이블이 하나도 없다 — 01_schema.sql · 02_seed.sql 미적용 (D-08 차례)")
                    not_applied = True
                    not_applied_flag[0] = True
                else:
                    not_applied = False
                for t, want in EXPECTED_SEED.items():
                    if t not in tables:
                        if not not_applied:
                            print(f"  FAIL  {t} 없음 — 01_schema.sql 일부만 적용됐다")
                            fails.append(f"{t} 테이블 없음")
                        continue
                    cur.execute(f"SELECT count(*) FROM {t}")
                    got = cur.fetchone()[0]
                    mark = "PASS" if got == want else "FAIL"
                    if got != want:
                        fails.append(f"{t} 행 수 {got} != {want} (C-1)")
                    print(f"  {mark}  {t:<14} {got:>4} 행 (기대 {want})")

                if "chunks" in tables:
                    cur.execute("SELECT count(*) FROM chunks")
                    n = cur.fetchone()[0]
                    cur.execute(
                        """SELECT atttypmod FROM pg_attribute
                            WHERE attrelid='chunks'::regclass AND attname='embedding'"""
                    )
                    dim = cur.fetchone()
                    print(f"  INFO  chunks {n} 행 · embedding 차원={dim[0] if dim else '?'} (기대 1024 · D-08 적재 전이면 0행이 정상)")

                for t, want in EXPECTED_NEW.items():
                    if t in tables:
                        cur.execute(f"SELECT count(*) FROM {t}")
                        print(f"  INFO  {t:<22} {cur.fetchone()[0]:>4} 행 (기대 {want})")
                    else:
                        print(f"  INFO  {t:<22} 없음 — D-07 신설분 DDL 미적용 (sql/07 · 08)")

                # host · 뷰
                cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='host'")
                print(f"  INFO  host 테이블 {cur.fetchone()[0]}개 (기대 23)")
                cur.execute(
                    """SELECT count(*) FROM information_schema.views
                        WHERE table_schema='public' AND table_name ~ '^v[0-9]{2}_'"""
                )
                print(f"  INFO  V-뷰 {cur.fetchone()[0]}개 (기대 12)")

                # 2단 질의 연결 키 (D-07 13절 쿼리 1)
                if "chunks" in tables and "accounts" in tables:
                    cur.execute(
                        """SELECT a.product FROM (SELECT DISTINCT product FROM accounts WHERE status='정상') a
                            WHERE NOT EXISTS (SELECT 1 FROM chunks c WHERE c.product=a.product)"""
                    )
                    orphan = [r[0] for r in cur.fetchall()]
                    cur.execute("SELECT count(*) FROM chunks")
                    if cur.fetchone()[0] == 0:
                        print("  INFO  2단 질의 연결 키: chunks 가 비어 있어 판정 보류 (D-08 적재 후 재확인)")
                    elif orphan:
                        print(f"  FAIL  2단 질의 연결 키 어긋남 — chunks 에 없는 product: {orphan}")
                        fails.append("2단 질의 연결 키 불일치")
                    else:
                        print("  PASS  2단 질의 연결 키 일치 (accounts.product = chunks.product)")

                # 함정 2건이 살아 있는가 · 기준시각 2종
                if "rates" not in tables:
                    print("  SKIP  시드팩 함정 2건 · 기준시각 — rates 가 없다 (01_schema.sql 미적용)")
                else:
                    cur.execute("SELECT count(*) FROM rates WHERE term_months = 36")
                    t36 = cur.fetchone()[0]
                    cur.execute(
                        "SELECT count(*) FROM rates WHERE rate_name LIKE '%환율%' OR rate_code LIKE 'FX%'"
                    )
                    fx = cur.fetchone()[0]
                    mark = "PASS" if (t36 == 0 and fx == 0) else "FAIL"
                    if t36 or fx:
                        fails.append(f"시드팩 함정 훼손 (36개월 {t36}행 · 환율 {fx}행)")
                    print(f"  {mark}  시드팩 함정 2건 유지 — 36개월 {t36}행 · 환율 {fx}행 (둘 다 0이어야 한다)")

                    cur.execute("SELECT DISTINCT as_of FROM rates ORDER BY 1")
                    for (a,) in cur.fetchall():
                        print(f"  INFO  rates.as_of {a}")
    except Exception as e:
        print(f"  FAIL  접속 실패 — {type(e).__name__}: {str(e).splitlines()[0][:200]}")
        fails.append("접속 실패")

    # ---------------------------------------------------------------- (b)
    print("\n[(b) 실패 방향 — 틀린 비밀번호가 실패로 판정되는가]")
    bad = re.sub(r"://([^:/@]+):([^@]*)@", r"://\1:wrong-password-on-purpose@", url, count=1)
    if bad == url:
        print("  SKIP  접속 문자열에서 비밀번호 자리를 찾지 못했다 — 음성 판정을 수행하지 못했다")
        fails.append("(b) 방향 미수행")
    else:
        try:
            with psycopg.connect(bad, connect_timeout=15):
                print("  FAIL  틀린 비밀번호로 접속됐다 — 이 측정은 신뢰할 수 없다")
                fails.append("(b) 음성 판정 실패")
        except Exception as e:
            print(f"  PASS  예상대로 거부됨 — {type(e).__name__}")

    print("\n" + "=" * 68)
    if fails:
        print("판정: 미통과 — " + " · ".join(fails))
        return 1
    if not_applied_flag[0]:
        print("판정: 접속 통과 · 스키마 미적용 — (a) 접속 · 롤 실측 (b) 틀린 비밀번호 거부")
        print("      다음 할 일: D-08 DB · 임베딩 연결 (01 ~ 06 적용 + sql/07 ~ 10)")
        return 0
    print("판정: 통과 — (a) 접속 · 정본 행 수 · 함정 유지 (b) 틀린 비밀번호 거부")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
