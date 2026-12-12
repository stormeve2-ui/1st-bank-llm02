"""스키마 정합성 · 권한 양방향 확인 — D-07 13절 쿼리 1 ~ 9 + SET ROLE (a)/(b).

실행:
    .venv/Scripts/python.exe src/backend/check_schema.py

check_db.py 와 나눈 이유
    check_db.py  = 접속과 행 수 (연결이 되는가)
    이 파일      = 설계가 데이터에 성립하는가 (FK 를 걸지 않은 자리 · 권한 경계)

★ 소유자 롤로 접속하므로 (b) 방향은 SET ROLE 로 재현한다. 권한 부여 상태를 보는 것이
  목적이고, 런타임이 실제로 어느 롤로 붙는가는 D-16 이 따로 확인한다 (D-07 11.2절).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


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

    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url:
        print("FAIL  DATABASE_URL 이 없다")
        return 2

    import psycopg

    fails: list[str] = []

    def q(cur, label: str, sql: str, expect_rows: int | None, note: str = "") -> None:
        cur.execute(sql)
        rows = cur.fetchall()
        if expect_rows is None:
            print(f"  INFO  {label}: {rows}")
            return
        mark = "PASS" if len(rows) == expect_rows else "FAIL"
        if len(rows) != expect_rows:
            fails.append(f"{label} {len(rows)}행 != {expect_rows}행 {rows[:5]}")
        print(f"  {mark}  {label} — {len(rows)}행 (기대 {expect_rows}) {note}")

    with psycopg.connect(url, connect_timeout=20, autocommit=True) as conn:
        with conn.cursor() as cur:
            print("=" * 68)
            print("[D-07 13절 정합성 — FK 를 걸지 않은 자리를 쿼리로 본다]")
            print("=" * 68)

            # 1) 2단 질의 연결 키 — chunks 적재 전이면 판정 보류다 (0행이 '정합'이 아니다)
            cur.execute("SELECT count(*) FROM chunks")
            n_chunks = cur.fetchone()[0]
            if n_chunks == 0:
                print("  HOLD  쿼리1 2단 질의 연결 키 — chunks 0행. 적재(D-08 청킹 · D-09) 후 재판정")
            else:
                q(cur, "쿼리1 2단 질의 연결 키 어긋남", """
                    SELECT 'accounts에만' , a.product
                      FROM (SELECT DISTINCT product FROM accounts WHERE status='정상') a
                     WHERE NOT EXISTS (SELECT 1 FROM chunks c WHERE c.product=a.product)
                    UNION ALL
                    SELECT 'chunks에만', c.product
                      FROM (SELECT DISTINCT product FROM chunks) c
                     WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.product=c.product)
                """, 0)

            q(cur, "쿼리2 신설 rate_code 가 rates 에 없음", """
                SELECT product_code, rate_code FROM catalog_products
                 WHERE rate_code NOT IN (SELECT rate_code FROM rates)
            """, 0, "— 36개월이 끼어들지 않았는가")

            q(cur, "쿼리3 상품명이 host 카탈로그와 불일치", """
                SELECT c.product_code, c.product_name, d.product_name
                  FROM catalog_products c JOIN host.deposit_products d USING (rate_code)
                 WHERE c.product_name <> d.product_name
            """, 0)

            print("  INFO  쿼리4 최고금리 유도식 (저장하지 않은 값의 검산 · D-07 4.6절 표와 대조)")
            cur.execute("""
                SELECT c.product_code, r.rate, COALESCE(SUM(b.bonus_pp),0),
                       r.rate + COALESCE(SUM(b.bonus_pp),0), r.as_of
                  FROM catalog_products c
                  JOIN (SELECT DISTINCT ON (rate_code) rate_code, rate, as_of
                          FROM rates ORDER BY rate_code, as_of DESC) r USING (rate_code)
                  LEFT JOIN product_benefits b ON b.product_code = c.product_code
                 GROUP BY c.product_code, r.rate, r.as_of ORDER BY 1
            """)
            want = {  # D-07 4.6절 "유도되는 최고금리" 표
                "FB-DEP-06M": 3.25, "FB-DEP-12M": 3.60, "FB-DEP-24M": 3.50,
                "FB-SAVE-12M": 3.90, "FB-DEP-DEMAND": 0.10,
            }
            for code, base, bonus, mx, as_of in cur.fetchall():
                exp = want.get(code)
                mark = "    " if exp is None else ("PASS" if float(mx) == exp else "FAIL")
                if exp is not None and float(mx) != exp:
                    fails.append(f"최고금리 {code} {mx} != {exp}")
                print(f"        {mark}  {code:<16} 기본 {base} + 가산 {bonus} = {mx}"
                      f"{'' if exp is None else f' (기대 {exp})'} · as_of {as_of:%Y-%m-%d %H:%M%z}")

            q(cur, "쿼리5 계좌번호가 V-뷰에 노출", """
                SELECT table_name, column_name FROM information_schema.columns
                 WHERE table_schema='public' AND column_name='account_no'
                   AND table_name LIKE 'v%'
            """, 0, "— PII 1급")

            q(cur, "쿼리6 host.customer_id 가 정본에 없음", """
                SELECT 'coupons', customer_id FROM host.coupons
                 WHERE customer_id NOT IN (SELECT customer_id FROM customers)
                UNION ALL SELECT 'turns', customer_id FROM app.conversation_turns
                 WHERE customer_id NOT IN (SELECT customer_id FROM customers)
            """, 0)

            cur.execute("""SELECT atttypmod FROM pg_attribute
                            WHERE attrelid='chunks'::regclass AND attname='embedding'""")
            dim = cur.fetchone()[0]
            mark = "PASS" if dim == 1024 else "FAIL"
            if dim != 1024:
                fails.append(f"chunks.embedding 차원 {dim} != 1024")
            print(f"  {mark}  쿼리7 chunks.embedding 차원 = {dim} (기대 1024 · bge-m3 공표)")

            print("  INFO  쿼리9 rate_code 중복 — 예금 0건 · 대출 2건(COFIX-NEW 공유)이 기대값")
            cur.execute("""SELECT product_type, rate_code, count(*) FROM catalog_products
                            GROUP BY 1,2 HAVING count(*) > 1 ORDER BY 1""")
            dup = cur.fetchall()
            ok9 = dup == [("신용대출", "COFIX-NEW", 2)]
            if not ok9:
                fails.append(f"쿼리9 중복 패턴 다름: {dup}")
            print(f"  {'PASS' if ok9 else 'FAIL'}  쿼리9 결과 {dup}")

            # ---------------------------------------------------------
            print("\n" + "=" * 68)
            print("[권한 양방향 — SET ROLE (D-07 13절 (a)/(b))]")
            print("=" * 68)

            def role_query(role: str, sql: str, label: str, expect: int | None) -> None:
                """expect=None 이면 '실패해야 한다' — 에러가 통과 증거다."""
                try:
                    cur.execute(f"SET ROLE {role}")
                    cur.execute(sql)
                    got = cur.fetchone()[0]
                except Exception as e:
                    conn.rollback() if not conn.autocommit else None
                    cur.execute("RESET ROLE")
                    msg = str(e).splitlines()[0]
                    # ★ G-A0 — 측정 도구의 자기 검증.
                    #   "permission denied to set role" 은 **경계가 막은 것이 아니라 측정을 못 한 것**이다.
                    #   이것을 (b) 통과로 세면 권한이 통째로 열려 있어도 전건 PASS 가 나온다.
                    #   실제로 1차 실행에서 (b) 4건이 그렇게 거짓 PASS 를 냈다 — 접속 롤이
                    #   fb_*_ro 의 멤버가 아니어서 SET ROLE 자체가 거부됐다.
                    if "set role" in msg.lower():
                        fails.append(f"{label}: SET ROLE 불가 — 측정 미수행 ({msg[:60]})")
                        print(f"  MEAS  {label} — 측정 불가(SET ROLE 거부). "
                              f"GRANT fb_agent_ro, fb_host_ro TO <접속롤> 이 필요하다")
                        return
                    if expect is None:
                        print(f"  PASS  (b) {label} — 차단됨: {msg[:70]}")
                    else:
                        fails.append(f"(a) {label} 실패: {e}")
                        print(f"  FAIL  (a) {label} — {type(e).__name__}: {str(e).splitlines()[0][:70]}")
                    return
                cur.execute("RESET ROLE")
                if expect is None:
                    fails.append(f"(b) {label} 가 통과했다 (값 {got}) — 경계가 열려 있다")
                    print(f"  FAIL  (b) {label} — 읽혔다: {got}. 이 롤은 이걸 읽지 못해야 한다")
                else:
                    mark = "PASS" if got == expect else "FAIL"
                    if got != expect:
                        fails.append(f"(a) {label} {got} != {expect}")
                    print(f"  {mark}  (a) {label} = {got} (기대 {expect})")

            role_query("fb_host_ro", "SELECT count(*) FROM host.fx_rates", "fb_host_ro → host.fx_rates", 6)
            role_query("fb_host_ro", "SELECT count(*) FROM v01_accounts", "fb_host_ro → v01_accounts", 9)
            role_query("fb_agent_ro", "SELECT count(*) FROM rates", "fb_agent_ro → rates", 8)
            role_query("fb_agent_ro", "SELECT count(*) FROM catalog_products", "fb_agent_ro → catalog_products", 7)
            role_query("fb_agent_ro", "SELECT count(*) FROM app.audit_logs", "fb_agent_ro → app.audit_logs", 0)
            role_query("fb_agent_ro", "SELECT count(*) FROM host.fx_rates", "fb_agent_ro → host.fx_rates (C-2)", None)
            role_query("fb_host_ro", "SELECT count(*) FROM customers", "fb_host_ro → customers (C-3)", None)
            role_query("fb_host_ro", "SELECT count(*) FROM app.conversation_turns", "fb_host_ro → app.turns", None)
            role_query("fb_agent_ro",
                       "INSERT INTO transactions (txn_id, account_id, customer_id, txn_type, channel, amount, status, txn_at) "
                       "VALUES ('X','AC-1001','C001','입금','온라인',1,'완료', now()) RETURNING 1",
                       "fb_agent_ro → transactions INSERT (C-4)", None)

            # (c) 전수 — SELECT 외 권한이 어디에 있는가
            cur.execute("""
                SELECT grantee, table_schema, table_name, privilege_type
                  FROM information_schema.role_table_grants
                 WHERE grantee IN ('fb_host_ro','fb_agent_ro') AND privilege_type <> 'SELECT'
                 ORDER BY 1,2,3,4
            """)
            extra = cur.fetchall()
            bad = [r for r in extra if r[1] not in ("app", "agent")]
            print(f"\n  {'PASS' if not bad else 'FAIL'}  (c) SELECT 외 권한 {len(extra)}건 — "
                  f"app · agent 밖에 있는 것 {len(bad)}건 (기대 0)")
            if bad:
                fails.append(f"(c) public · host 에 쓰기 권한 {len(bad)}건: {bad[:5]}")
            for r in extra:
                print(f"          {r[0]:<13} {r[1]}.{r[2]:<22} {r[3]}")

            # (d) 런타임 접속 롤
            cur.execute("SELECT current_user")
            who = cur.fetchone()[0]
            print(f"\n  INFO  (d) 이 접속의 롤 = {who}"
                  + ("  ← 소유자 롤이다. 런타임이 이 롤로 붙는 한 위 REVOKE 는 효력이 없다"
                     " (D-07 11.2절 · 미결 D7-4 AGENT_DATABASE_URL)" if who.startswith("postgres") else ""))

    print("\n" + "=" * 68)
    if fails:
        print("판정: 미통과")
        for f in fails:
            print("  - " + f)
        return 1
    print("판정: 통과 — 정합성 쿼리 전건 · 권한 (a) 정상 5 / (b) 차단 4 / (c) 전수")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
