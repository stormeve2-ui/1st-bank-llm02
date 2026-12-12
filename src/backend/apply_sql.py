"""SQL 적용기 — D-07 14절 적용 순서 그대로 (D-08 DB · 임베딩 연결).

실행:
    .venv/Scripts/python.exe src/backend/apply_sql.py            # 전체 (1 ~ 10)
    .venv/Scripts/python.exe src/backend/apply_sql.py 06 10      # 지정 파일만

왜 psql 이 아닌가
  로컬에 psql 이 없다. 설치를 전제로 하면 "환경이 없어서 적용을 건너뛰고 파일 기준 정적 검증으로
  우회"하는 길이 열린다 — 시드팩 README 가 경고한 그 경로다. psycopg 로 같은 파일을 그대로 태운다.

무엇을 하는가
  파일 하나를 **한 트랜잭션**으로 실행하고, RAISE NOTICE 를 그대로 보여준다.
  06 · 08 · 09 · 10 의 DO 블록이 G-A0 양방향을 적용 시점에 검사하므로,
  예외가 나면 그 파일은 **통째로 롤백되고 여기서 멈춘다** — 반쯤 적용된 상태를 만들지 않는다.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "104.은행시드데이터" / "sql"
OWN = ROOT / "sql"

# D-07 14절 적용 순서. 신설분(07 ~ 10)은 루트 sql/ 에 있고 번호만 이어 붙였다.
ORDER: list[tuple[str, Path]] = [
    ("01", SEED / "01_schema.sql"),
    ("02", SEED / "02_seed.sql"),
    ("03", SEED / "03_host_schema.sql"),
    ("04", SEED / "04_host_seed.sql"),
    ("05", SEED / "05_views.sql"),
    ("07", OWN / "07_catalog_schema.sql"),
    ("08", OWN / "08_catalog_seed.sql"),
    ("09", OWN / "09_app_schema.sql"),
    ("06", SEED / "06_grants.sql"),      # ★ 신설 스키마보다 뒤다 (ALL TABLES 가 그 시점 테이블에만 적용된다)
    ("10", OWN / "10_grants_app.sql"),
    # ★ 맨 끝이다. Supabase 의 ensure_rls 이벤트 트리거가 public 의 새 테이블에 RLS 를 켜고,
    #   켜진 채로 정책이 0건이면 에이전트 롤에는 **에러 없이 0행**으로 보인다 (sql/11 머리말).
    ("11", OWN / "11_rls_policies.sql"),
]


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    try:
        from dotenv import load_dotenv

        load_dotenv(ROOT / ".env")
    except Exception:
        pass

    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url:
        print("FAIL  DATABASE_URL 이 비어 있다 — 접속 수단 없이 시드만 넣을 수는 없다")
        return 2
    if ":6543" in url:
        print("FAIL  Transaction pooler(:6543) 다 — Session pooler(:5432) 를 쓴다")
        return 2

    picked = [a for a in sys.argv[1:] if not a.startswith("-")]
    plan = [(k, p) for k, p in ORDER if not picked or k in picked]

    p = urlsplit(url)
    print(f"대상  {p.hostname}:{p.port} · db={p.path.lstrip('/')}")
    print("순서  " + " → ".join(k for k, _ in plan))

    import psycopg

    with psycopg.connect(url, connect_timeout=20, autocommit=False) as conn:
        conn.add_notice_handler(lambda d: print(f"        NOTICE  {d.message_primary}"))
        for key, path in plan:
            if not path.exists():
                print(f"\n[{key}] FAIL  파일이 없다: {path}")
                return 1
            sql = path.read_text(encoding="utf-8")
            print(f"\n[{key}] {path.relative_to(ROOT)} ({len(sql):,}자)")
            try:
                with conn.cursor() as cur:
                    cur.execute(sql)
                conn.commit()
                print(f"        OK      커밋")
            except Exception as e:
                conn.rollback()
                print(f"        FAIL    {type(e).__name__}: {e}")
                print("        이 파일은 롤백됐다. 여기서 멈춘다 — 반쯤 적용된 상태를 만들지 않는다.")
                return 1

    print("\n적용 완료 — 다음: check_db.py 로 행 수 · 함정 · 양방향 재확인")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
