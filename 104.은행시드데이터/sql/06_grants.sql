-- =====================================================================
-- 퍼스트뱅크 — 롤 분리 · GRANT 범위 · G-A0 양방향 자기 검증
-- =====================================================================
-- 적용: psql "$DATABASE_URL" -f sql/06_grants.sql
-- 전제: 03_host_schema.sql · 04_host_seed.sql · 05_views.sql 적용 완료
--
-- 근거
--   05.리포트/준비중화면_제거_데이터설계방향.md v1.1
--     4절  S-22 판정: HD-픽스처 15종 전부를 호스트 DB 에 둔다. 조건은 "툴이 읽지 못하게 권한을 나눈다"
--     6절  A-2  같은 인스턴스 · 별도 스키마 · 읽기 전용 롤 (CLAUDE.md "DB는 원격 관리형 하나다")
--     6절  A-3  C-2 집행을 D-16 점검 항목으로 승격 — G-A0 양방향
--
-- ★ 이 파일이 왜 중요한가 — 채택안의 대가가 여기 모여 있다
--   프론트 정적 픽스처는 C-2 를 **구조로** 지켰다. 호스트 DB 는 **권한 설정으로** 지킨다.
--   GRANT 를 한 번 잘못 주면 에이전트가 환율을 읽게 되고, **에러는 나지 않으며
--   평가만 조용히 무효가 된다** (INT-027 이 oos 에서 떨어지고 빈손 평가가 통째로 깨진다).
--   그래서 이 파일 맨 아래 DO 블록이 양방향을 **실행 시점에 검사하고, 틀리면 예외로 멈춘다.**
--
-- =====================================================================
-- ★★ 가장 흔한 무효화 경로 — 읽고 넘어가지 말 것 ★★
--   이 파일의 GRANT 는 **애플리케이션이 실제로 fb_agent_ro 로 접속할 때만** 효력이 있다.
--   에이전트 서버가 Supabase/Neon 의 소유자 롤(postgres · neondb_owner)로 접속하면
--   아래 REVOKE 는 **한 줄도 적용되지 않는다** — 소유자는 모든 것을 읽는다.
--   따라서 분리는 두 곳에서 함께 성립한다:
--     (1) 이 파일의 GRANT/REVOKE
--     (2) .env 의 접속 문자열 분리
--           DATABASE_URL        소유자 — 마이그레이션 · 시딩 · 임베딩 적재 전용 (D-08)
--           AGENT_DATABASE_URL  fb_agent_app  (fb_agent_ro 로 접속)  <- 에이전트 서버가 쓴다
--           HOST_DATABASE_URL   fb_host_app   (fb_host_ro 로 접속)   <- 호스트 백엔드가 쓴다
--   (2)를 빼면 (1)은 장식이다. D-16 이 "에이전트 서버가 어느 롤로 붙었는가"를 함께 확인한다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 그룹 롤 2종 — 권한만 담는 그릇 (NOLOGIN)
--    접속 계정은 아래 2절에서 따로 만든다. 비밀값을 이 파일에 적지 않는다
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_host_ro') THEN
        CREATE ROLE fb_host_ro NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_agent_ro') THEN
        CREATE ROLE fb_agent_ro NOLOGIN;
    END IF;
END $$;

-- 롤의 뜻 (COMMENT ON ROLE 은 관리형 DB 에서 권한 부족으로 스크립트를 멈추므로 주석으로 둔다)
--   fb_host_ro   호스트 뱅킹 화면 백엔드. host 스키마 + V-뷰만 읽는다.
--                정본 5테이블 직접 권한 없음 (C-3)
--   fb_agent_ro  에이전트 서버(툴 · RAG). 정본 5테이블 + chunks 만 읽는다.
--                host 스키마 접근 불가 (C-2)

-- ---------------------------------------------------------------------
-- 2. 접속 계정 — 비밀값은 .env 에만 둔다. 아래는 주석이고 수동 1회 실행 대상
--    (.AP-key.md 에는 발급처 · 환경변수 이름만 적는다. 값은 적지 않는다)
-- ---------------------------------------------------------------------
--  CREATE ROLE fb_host_app  LOGIN PASSWORD '<.env 의 값>';
--  CREATE ROLE fb_agent_app LOGIN PASSWORD '<.env 의 값>';
--  GRANT fb_host_ro  TO fb_host_app;
--  GRANT fb_agent_ro TO fb_agent_app;
--
--  관리형 DB 에서 CREATE ROLE 이 거부되면 대시보드의 DB 사용자 생성 기능을 쓰고,
--  만든 사용자에게 위 GRANT 두 줄만 실행한다.

-- ---------------------------------------------------------------------
-- 3. host 스키마 — 호스트 롤만 읽는다 (C-2 집행 지점)
-- ---------------------------------------------------------------------
REVOKE ALL ON SCHEMA host FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA host FROM PUBLIC;

GRANT USAGE  ON SCHEMA host TO fb_host_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA host TO fb_host_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA host GRANT SELECT ON TABLES TO fb_host_ro;

-- 에이전트 롤 — 명시적으로 거둔다. 나중에 테이블이 늘어도 USAGE 가 없으므로 닫혀 있다
REVOKE ALL ON SCHEMA host            FROM fb_agent_ro;
REVOKE ALL ON ALL TABLES IN SCHEMA host FROM fb_agent_ro;

-- ---------------------------------------------------------------------
-- 4. public 스키마 — V-뷰는 호스트에, 정본 테이블은 에이전트에
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO fb_host_ro, fb_agent_ro;

-- 4-1. 호스트 백엔드: V-뷰만. 정본 테이블 직접 권한은 주지 않는다 (C-3)
--      뷰는 소유자 권한으로 실행되므로(security_invoker = false · 기본값) 이것으로 충분하다
GRANT SELECT ON
    v01_accounts,
    v02_transactions,
    v03_transfers,
    v04_scheduled_transfers,
    v05_auto_debits,
    v06_closed_accounts,
    v07_upcoming_dates,
    v08_loan_contracts,
    v09_loan_rate_parts,
    v10_interest_payments,
    v11_transfer_limits,
    v12_my_profile
  TO fb_host_ro;

-- 4-2. 에이전트 서버: 정본 5테이블 + chunks
GRANT SELECT ON customers, accounts, loans, transactions, rates, chunks TO fb_agent_ro;

-- 4-3. 에이전트 롤에 V-뷰를 주지 않는다
--      기능상 안전하지만(정본 파생이라 같은 행을 본다) 필요가 없다.
--      에이전트는 자기 툴로 정본을 직접 읽는다 — 최소 권한을 유지한다
REVOKE ALL ON
    v01_accounts, v02_transactions, v03_transfers, v04_scheduled_transfers,
    v05_auto_debits, v06_closed_accounts, v07_upcoming_dates, v08_loan_contracts,
    v09_loan_rate_parts, v10_interest_payments, v11_transfer_limits, v12_my_profile
  FROM fb_agent_ro;

-- ---------------------------------------------------------------------
-- 5. C-4 집행 — 두 롤 모두 쓰기 0건
--    호스트 백엔드에 POST 경로가 0건이고, 모의 거래는 DB 를 건드리지 않는다.
--    기준일 2026-12-10 스냅샷 평가가 여기에 걸려 있다
-- ---------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
    ON ALL TABLES IN SCHEMA host, public
  FROM fb_host_ro, fb_agent_ro;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM fb_host_ro, fb_agent_ro;
REVOKE CREATE ON SCHEMA public FROM fb_host_ro, fb_agent_ro;

-- chunks 적재(D-09 임베딩)와 LangGraph 체크포인터는 소유자 롤(DATABASE_URL)로 수행한다.
-- 체크포인터 테이블은 별도 스키마에 두고 두 롤에 권한을 주지 않는다 — D-07 본문이 위치를 정한다.

-- =====================================================================
-- 6. G-A0 양방향 자기 검증 — 틀리면 여기서 멈춘다
--    "실측치를 보고할 때는 측정 도구의 자기 검증 결과를 함께 적는다.
--     (a) 정상 케이스가 정상으로 판정되는가 (b) 알려진 실패 케이스가 실패로 판정되는가"
--    한 방향만 확인한 측정은 실패를 통과시킨다. 그래서 (a)와 (b)를 함께 검사한다
-- =====================================================================
DO $$
BEGIN
    -- (a) 정상 방향 — 호스트 롤은 호스트 데이터를 읽을 수 있어야 한다
    IF NOT has_schema_privilege('fb_host_ro', 'host', 'USAGE') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_host_ro 가 host 스키마에 USAGE 가 없다 — 호스트 화면이 빈손이 된다';
    END IF;
    IF NOT has_table_privilege('fb_host_ro', 'host.fx_rates', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_host_ro 가 host.fx_rates 를 읽지 못한다';
    END IF;
    IF NOT has_table_privilege('fb_host_ro', 'public.v01_accounts', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_host_ro 가 V-01 뷰를 읽지 못한다';
    END IF;
    IF NOT has_table_privilege('fb_agent_ro', 'public.rates', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 정본 rates 를 읽지 못한다 — get_rate 툴이 죽는다';
    END IF;

    -- (b) 실패 방향 — 에이전트 롤은 호스트 데이터를 읽지 못해야 한다 (C-2)
    IF has_schema_privilege('fb_agent_ro', 'host', 'USAGE') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_agent_ro 가 host 스키마에 USAGE 가 있다 — C-2 위반. '
                        'HD-10 환율이 에이전트로 새고 INT-027 의 oos 함정이 무력화된다';
    END IF;
    IF has_table_privilege('fb_agent_ro', 'host.fx_rates', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_agent_ro 가 host.fx_rates 에 SELECT 가 있다 — C-2 위반';
    END IF;

    -- (c) 개인 데이터 경로가 호스트 백엔드에 올라가지 않았는가 (C-3)
    IF has_table_privilege('fb_host_ro', 'public.customers', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (c) 실패: fb_host_ro 가 정본 customers 에 직접 권한이 있다 — C-3 위반. '
                        '소유권 검증 지점이 둘이 되고 G-A3 가 미성립한다';
    END IF;

    -- (d) 쓰기 0건인가 (C-4)
    IF has_table_privilege('fb_host_ro',  'host.fx_rates',       'INSERT')
    OR has_table_privilege('fb_agent_ro', 'public.transactions', 'INSERT')
    OR has_table_privilege('fb_agent_ro', 'public.accounts',     'UPDATE') THEN
        RAISE EXCEPTION 'G-A0 (d) 실패: 쓰기 권한이 남아 있다 — C-4 위반. '
                        '모의 거래가 실제로 쓰면 기준일 2026-12-10 스냅샷 평가가 깨진다';
    END IF;

    RAISE NOTICE 'G-A0 양방향 확인 통과 — (a) 호스트 읽기 성공 (b) 에이전트 읽기 차단 (c) C-3 (d) 쓰기 0건';
END $$;

-- =====================================================================
-- 7. 사람이 직접 돌리는 확인 — D-16 구현점검서에 이 출력을 붙인다
-- =====================================================================
--  (a) 호스트 롤로 읽기 성공해야 한다
--      SET ROLE fb_host_ro;
--      SELECT currency_code, base_rate, as_of FROM host.fx_rates WHERE currency_code = 'USD';
--        -> 1행 (1372.50 · 2026-12-10 09:00+09)
--      SELECT count(*) FROM v01_accounts;        -> 9
--      RESET ROLE;
--
--  (b) 에이전트 롤로 읽기 **실패해야 한다** — 이 에러가 통과 증거다
--      SET ROLE fb_agent_ro;
--      SELECT count(*) FROM host.fx_rates;
--        -> ERROR:  permission denied for schema host
--      SELECT count(*) FROM rates;               -> 8   (정본은 읽힌다)
--      RESET ROLE;
--
--  (c) 권한 전수 조회 — 예상과 다른 행이 있는지 눈으로 본다
--      SELECT grantee, table_schema, table_name, privilege_type
--        FROM information_schema.role_table_grants
--       WHERE grantee IN ('fb_host_ro', 'fb_agent_ro')
--       ORDER BY grantee, table_schema, table_name, privilege_type;
--        -> privilege_type 이 SELECT 외에 하나라도 나오면 C-4 위반이다
--
--  (d) 에이전트 서버가 어느 롤로 붙었는가 — 머리말 ★★ 의 실제 확인
--      (AGENT_DATABASE_URL 로 접속해서)  SELECT current_user, session_user;
--        -> fb_agent_app 이어야 한다. postgres · neondb_owner 가 나오면
--           이 파일의 모든 REVOKE 가 무효다
--
--  (e) 함정이 살아 있는가 — 패널에서 실제로 물어본다 (G-A0 의 최종 확인)
--      "달러 환율 얼마예요?"            -> oos (INT-027). 화면에는 1,372.50 이 있다
--      "정기예금 36개월 금리 알려줘"     -> 빈손 응답. 숫자를 내지 않는다
--      둘 중 하나라도 숫자가 나오면 권한이 새고 있거나 D-10 이 툴을 열었다
