-- =====================================================================
-- 퍼스트뱅크 — public 스키마 RLS 정책 (읽기 전용 롤이 정본을 실제로 읽게 한다)
-- =====================================================================
-- 적용: 10_grants_app.sql 뒤 · **적용 순서의 맨 끝** (D-07 14절에 11번으로 추가 — 미결 D7-10)
-- ★ 재실행 가능하다 (DROP POLICY IF EXISTS → CREATE). public 에 테이블을 새로 만들면 다시 돌린다.
--
-- 왜 이 파일이 생겼는가 — D-08 실측에서 나온 사실이다
--   Supabase 프로젝트에는 `ensure_rls` 이벤트 트리거가 있고, `public` 에 테이블이 생기면
--   **RLS 를 자동으로 켠다.** 측정값:
--       public  9 / 9 테이블 RLS ON      host  0 / 23      app  0 / 6
--       pg_policies(public) = **0건**   ← 켜졌는데 정책이 없다
--
--   그래서 다음 상태가 됐다 — **권한은 있는데 행만 0으로 비고, 에러가 나지 않는다.**
--       postgres     (BYPASSRLS=true)   SELECT count(*) FROM rates  -> 8
--       fb_agent_ro  (SELECT 권한 있음)  SELECT count(*) FROM rates  -> 0   ← 에러 없음
--
--   이것이 가장 위험한 모양이다. get_rate 툴이 빈손으로 오고, LLM 은 빈손일 때
--   **기억으로 숫자를 채운다**(G-A6 방향 ②). 화면도 로그도 정상으로 보인다.
--
-- D-07 11.3절과의 차이 — ★ 설계 이탈이며 근거를 남긴다
--   D-07 은 "RLS 를 켜지 않는다"로 판정했다(측정 시점에 테이블이 0개였다).
--   이 파일은 **RLS 를 켠 채로 두고 롤별 정책을 명시한다.** 바꾼 이유:
--     ① 해제는 ensure_rls 때문에 **지속되지 않는다** — public 에 테이블이 생기면 다시 켜진다
--     ② 정책을 명시하면 새 테이블은 **닫힌 채로 시작한다** — 열려 있는 쪽으로 기울지 않는다
--     ③ 그래도 **방어선이 아니다**: 소유자 롤은 rolbypassrls = true 이고, V-뷰는 소유자 권한으로
--        실행된다(security_invoker = false). RLS 는 여기서 **"읽히게 만드는 장치"**이고,
--        소유권 검증의 방어선은 여전히 **애플리케이션 코드 하나**다 (D-10 G-A3).
--   → D-07 11.3절 · 14절 개정 대상 (미결 D7-10)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 에이전트 롤 — 정본 5 + chunks + 신설 3종. 전행 읽기 (소유권 필터는 코드가 건다)
--    ★ 여기에 customer_id 조건을 걸지 않는다. 롤 하나를 전 고객이 공유하므로
--      DB 가 주체를 모른다 — 주체는 세션에서만 나온다 (G-A3). 걸면 "DB 가 막아 준다"는
--      착각이 생기고, 그 착각이 코드의 WHERE 를 빠뜨리게 만든다
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['customers','accounts','loans','transactions','rates','chunks',
                             'catalog_products','product_benefits','benefit_achievements']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS p_agent_read ON public.%I', t);
        EXECUTE format('CREATE POLICY p_agent_read ON public.%I FOR SELECT TO fb_agent_ro USING (true)', t);
    END LOOP;
    RAISE NOTICE '에이전트 읽기 정책 9건 생성 (정본 5 · chunks · 신설 3)';
END $$;

-- ---------------------------------------------------------------------
-- 2. 호스트 롤 — 신설 3종만 (4급 공개 상품 속성 · D-07 4.1절 B-2)
--    정본 5테이블에는 정책을 만들지 않는다. GRANT 도 없고 정책도 없다 — 두 겹으로 닫는다 (C-3)
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['catalog_products','product_benefits','benefit_achievements']
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS p_host_read ON public.%I', t);
        EXECUTE format('CREATE POLICY p_host_read ON public.%I FOR SELECT TO fb_host_ro USING (true)', t);
    END LOOP;
    RAISE NOTICE '호스트 읽기 정책 3건 생성 (신설 3종)';
END $$;

-- V-뷰는 테이블이 아니므로 RLS 대상이 아니다. 소유자 권한으로 실행되며
-- 호스트 롤의 접근은 06_grants.sql 의 GRANT SELECT 로만 결정된다.

-- =====================================================================
-- 3. G-A0 양방향 — "읽히는가"와 "경계가 그대로인가"를 함께 본다
--    ★ (a) 만 보면 정책을 너무 넓게 준 것을 놓친다. (b) 만 보면 0행 함정을 놓친다
-- =====================================================================
DO $$
DECLARE n INTEGER; leaked TEXT;
BEGIN
    -- (a) 정상 방향 — 에이전트 롤이 정본을 실제로 읽는가 (이 파일을 만든 이유)
    SET LOCAL ROLE fb_agent_ro;
    SELECT count(*) INTO n FROM rates;
    IF n <> 8 THEN RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 rates 를 %행 본다 — 기대 8', n; END IF;
    SELECT count(*) INTO n FROM customers;
    IF n <> 5 THEN RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 customers 를 %행 본다 — 기대 5', n; END IF;
    SELECT count(*) INTO n FROM accounts;
    IF n <> 10 THEN RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 accounts 를 %행 본다 — 기대 10', n; END IF;
    SELECT count(*) INTO n FROM catalog_products;
    IF n <> 7 THEN RAISE EXCEPTION 'G-A0 (a) 실패: fb_agent_ro 가 catalog_products 를 %행 본다 — 기대 7', n; END IF;
    RESET ROLE;

    -- (a) 정상 방향 — 호스트 롤이 신설 3종을 읽는가 (SCR-006 상품 비교 화면)
    SET LOCAL ROLE fb_host_ro;
    SELECT count(*) INTO n FROM catalog_products;
    IF n <> 7 THEN RAISE EXCEPTION 'G-A0 (a) 실패: fb_host_ro 가 catalog_products 를 %행 본다 — 기대 7', n; END IF;
    RESET ROLE;

    -- (b) 실패 방향 — 정책이 경계를 넘지 않았는가
    IF has_schema_privilege('fb_agent_ro', 'host', 'USAGE')
    OR has_table_privilege('fb_agent_ro', 'host.fx_rates', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_agent_ro 가 host 를 읽는다 — C-2 위반 (환율이 샌다)';
    END IF;
    IF has_table_privilege('fb_host_ro', 'public.customers', 'SELECT') THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: fb_host_ro 가 정본 customers 를 읽는다 — C-3 위반';
    END IF;
    SELECT string_agg(tablename, ', ') INTO leaked FROM pg_policies
     WHERE schemaname = 'public' AND policyname = 'p_host_read'
       AND tablename IN ('customers','accounts','loans','transactions','rates','chunks');
    IF leaked IS NOT NULL THEN
        RAISE EXCEPTION 'G-A0 (b) 실패: 호스트 정책이 정본 테이블(%)에 걸렸다 — C-3 위반', leaked;
    END IF;

    -- (b) 실패 방향 — 정책 없는 public 테이블이 남아 있지 않은가 (다음 0행 함정의 씨앗)
    SELECT string_agg(c.relname, ', ') INTO leaked
      FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
       AND NOT EXISTS (SELECT 1 FROM pg_policies p
                        WHERE p.schemaname = 'public' AND p.tablename = c.relname);
    IF leaked IS NOT NULL THEN
        RAISE EXCEPTION 'RLS 는 켜졌는데 정책이 없는 테이블: % — 그 테이블은 에이전트에게 0행으로 보이고 에러는 나지 않는다', leaked;
    END IF;

    RAISE NOTICE 'G-A0 통과 — (a) 에이전트 8/5/10/7 · 호스트 7 (b) C-2 · C-3 유지 · 정책 없는 테이블 0건';
END $$;
