-- =====================================================================
-- 퍼스트뱅크 — 신설 3종 · app · agent GRANT + G-A0 추가 검사
-- D-07 데이터베이스설계서 11.4절
-- =====================================================================
-- 적용: 06_grants.sql **뒤** (D-07 14절 10번)
--   06 이 REVOKE ... ON ALL TABLES IN SCHEMA 를 쓰는데, 그것은 **그 시점에 존재하는 테이블에만**
--   적용된다. 그래서 신설 스키마(07 ~ 09)를 06 보다 먼저 만들고, 이 파일을 06 뒤에 둔다.
--   순서를 바꾸면 신설 테이블이 열린 채로 남는다.
--
-- ★ 전제: fb_host_ro · fb_agent_ro 그룹 롤은 06_grants.sql 이 만든다.
-- ★ 접속 계정(fb_agent_app · fb_host_app)은 아직 만들지 않았다 — 비밀값이 필요하고,
--   .env 의 AGENT_DATABASE_URL 신설이 D-03 v1.1 몫이다 (D-07 미결 D7-4).
--   그래서 이 파일은 **그룹 롤에 권한을 준다.** 접속 계정을 만들면 GRANT fb_*_ro TO fb_*_app 두 줄로 상속된다.
--   ★★ 그때까지 에이전트 서버는 소유자 롤(DATABASE_URL)로 붙으므로 **아래 REVOKE 는 런타임에 효력이 없다**
--      (D-07 11.2절 무효화 경로). D-16 이 "어느 롤로 붙었는가"를 확인한다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. public 신설 3종 — 4급 공개 상품 속성. 두 롤 모두 읽는다 (D-07 4.1절 B-2)
--    에이전트가 읽어야 INT-029 상품 비교가 성립하고, 호스트는 SCR-006 화면에 쓴다
-- ---------------------------------------------------------------------
GRANT SELECT ON catalog_products, product_benefits, benefit_achievements
  TO fb_agent_ro, fb_host_ro;

-- ---------------------------------------------------------------------
-- 2. app 스키마 — 에이전트만. 호스트 롤에는 USAGE 조차 주지 않는다
--    (쓰기가 있는 유일한 스키마다 — 호스트는 C-4 로 쓰기 0건이어야 한다)
-- ---------------------------------------------------------------------
REVOKE ALL ON SCHEMA app FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC;

GRANT USAGE ON SCHEMA app TO fb_agent_ro;
GRANT SELECT, INSERT ON
    app.conversation_turns, app.audit_logs, app.feedback,
    app.handoff_requests, app.flag_changes
  TO fb_agent_ro;

-- ops_flags 만 UPDATE 를 준다 — 킬 스위치 상태 1행. 나머지는 append-only 다
GRANT SELECT, INSERT, UPDATE ON app.ops_flags TO fb_agent_ro;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO fb_agent_ro;

-- 호스트 롤은 명시적으로 거둔다. 나중에 테이블이 늘어도 USAGE 가 없으므로 닫혀 있다
REVOKE ALL ON SCHEMA app               FROM fb_host_ro;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM fb_host_ro;

-- ★ ALTER DEFAULT PRIVILEGES 를 app · public 에 걸지 않는다 — 나중에 만든 테이블이 자동으로 열린다.
--   host 에만 둔 이유가 그것이다 (06_grants.sql 3절).

-- ---------------------------------------------------------------------
-- 3. agent 스키마 — LangGraph 체크포인터. 읽기 전용이 아닌 유일한 예외
--    테이블은 라이브러리가 setup() 으로 만든다 → DEFAULT PRIVILEGES 로 미래 테이블까지 준다
--    (이 한 곳만 예외다. 라이브러리가 언제 무엇을 만드는지 이 파일이 모른다)
-- ---------------------------------------------------------------------
REVOKE ALL ON SCHEMA agent FROM PUBLIC;

GRANT USAGE ON SCHEMA agent TO fb_agent_ro;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES    IN SCHEMA agent TO fb_agent_ro;
GRANT USAGE, SELECT                  ON ALL SEQUENCES IN SCHEMA agent TO fb_agent_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA agent
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO fb_agent_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA agent
    GRANT USAGE, SELECT ON SEQUENCES TO fb_agent_ro;

REVOKE ALL ON SCHEMA agent FROM fb_host_ro;

-- ---------------------------------------------------------------------
-- 4. 정본 5테이블 · chunks 쓰기 재확인 — 07 ~ 09 적용으로 06 의 REVOKE 범위가 변하지 않았는지
--    (06 이 ALL TABLES 로 거뒀고, 그 뒤 public 에 테이블이 늘지 않았다. 그래도 명시한다)
-- ---------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
    ON catalog_products, product_benefits, benefit_achievements
  FROM fb_host_ro, fb_agent_ro;

-- =====================================================================
-- 5. G-A0 양방향 추가 검사 — 틀리면 여기서 멈춘다
-- =====================================================================
DO $$
BEGIN
    -- (a) 정상 방향 — 에이전트가 상품 비교 데이터를 읽을 수 있어야 한다 (INT-029 성립 조건)
    IF NOT has_table_privilege('fb_agent_ro', 'public.catalog_products', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 catalog_products 를 읽지 못한다 — INT-029 가 빈칸이 된다';
    END IF;
    IF NOT has_table_privilege('fb_host_ro', 'public.benefit_achievements', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_host_ro 가 benefit_achievements 를 읽지 못한다 — SCR-006 이 빈손이 된다';
    END IF;
    IF NOT has_table_privilege('fb_agent_ro', 'app.audit_logs', 'INSERT') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 app.audit_logs 에 INSERT 가 없다 — 감사 로그가 전량 기록되지 않는다 (F-023)';
    END IF;
    IF NOT has_schema_privilege('fb_agent_ro', 'agent', 'USAGE') THEN
        RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 agent 스키마에 USAGE 가 없다 — 멀티턴 복원만 조용히 실패한다';
    END IF;

    -- (b) 실패 방향 — 호스트 롤은 로그 · 턴을 보지 못해야 한다 (마스킹본이라도 대화 내용이다)
    IF has_schema_privilege('fb_host_ro', 'app', 'USAGE') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_host_ro 가 app 스키마에 USAGE 가 있다 — 호스트 백엔드가 대화 로그를 읽는다';
    END IF;
    IF has_table_privilege('fb_host_ro', 'app.conversation_turns', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_host_ro 가 conversation_turns 에 SELECT 가 있다';
    END IF;

    -- (b) 실패 방향 — 신설 3종에 쓰기가 남아 있지 않은가 (C-4)
    IF has_table_privilege('fb_agent_ro', 'public.catalog_products', 'INSERT')
    OR has_table_privilege('fb_agent_ro', 'public.product_benefits', 'UPDATE')
    OR has_table_privilege('fb_host_ro',  'public.catalog_products', 'INSERT') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: 신설 3종에 쓰기 권한이 남아 있다 — C-4 위반';
    END IF;

    -- (b) 실패 방향 — 에이전트 롤이 host 를 여전히 못 읽는가 (07 ~ 09 적용이 C-2 를 흔들지 않았는지)
    IF has_schema_privilege('fb_agent_ro', 'host', 'USAGE') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_agent_ro 가 host 스키마에 USAGE 가 있다 — C-2 위반 (환율이 샌다)';
    END IF;

    RAISE NOTICE 'G-A0 추가 확인 통과 — (a) 신설 3종 · app INSERT · agent USAGE (b) 호스트의 app 차단 · 쓰기 0건 · C-2 유지';
END $$;

-- =====================================================================
-- 6. 사람이 직접 돌리는 확인 (D-16 구현점검서에 붙인다)
-- =====================================================================
--  (a) SET ROLE fb_agent_ro;
--      SELECT count(*) FROM catalog_products;                 -> 7
--      SELECT count(*) FROM app.audit_logs;                    -> 0 (읽기는 된다)
--      RESET ROLE;
--  (b) SET ROLE fb_host_ro;
--      SELECT count(*) FROM app.conversation_turns;
--        -> ERROR:  permission denied for schema app           <- 이 에러가 통과 증거다
--      RESET ROLE;
--  (c) SELECT grantee, table_schema, table_name, privilege_type
--        FROM information_schema.role_table_grants
--       WHERE grantee IN ('fb_host_ro','fb_agent_ro')
--         AND privilege_type <> 'SELECT'
--       ORDER BY 1,2,3,4;
--        -> app 스키마의 INSERT · ops_flags UPDATE · agent 스키마 DML 만 나와야 한다
