-- =====================================================================
-- 퍼스트뱅크 — public 신설 3종 모의 공시값
-- D-07 데이터베이스설계서 4.6절
-- =====================================================================
-- 적용: 07_catalog_schema.sql 뒤 (D-07 14절 7번)
--
-- ★ 전부 모의 값이다. 기본금리는 복제하지 않으므로 이 파일에 없다 — rates 조인으로 나온다.
-- ★ 일부러 둔 빈 상태 2건. 채우면 Q-02 문항이 사라진다.
--     FB-DEP-DEMAND         product_benefits 0행      ("우대조건 해당 없음")
--     FB-DEP-24M            benefit_achievements 0행  ("분기 공시 전")
-- ★ DEP-TERM-36 행을 만들지 않는다. rates 에 없는 코드이고 rate_code 가 NOT NULL 이다.
-- =====================================================================

TRUNCATE TABLE benefit_achievements, product_benefits, catalog_products
  RESTART IDENTITY CASCADE;

-- ---------------------------------------------------------------------
-- catalog_products (7행)
--   product_name 은 host.deposit_products.product_name 과 글자가 일치해야 한다 (D-07 13절 쿼리 3)
-- ---------------------------------------------------------------------
INSERT INTO catalog_products
  (product_code, product_name, doc_code, product_type, term_months, rate_code,
   has_preferential, comparable, not_comparable_reason, basis_articles) VALUES
('FB-DEP-DEMAND',   '퍼스트뱅크 입출금통장',      'FB-DEPOSIT-2026', '입출금',   NULL, 'DEP-DEMAND',
 false, true,  NULL, '[예금 제8조]'),
('FB-DEP-06M',      '퍼스트뱅크 정기예금',        'FB-DEPOSIT-2026', '정기예금', 6,    'DEP-TERM-06',
 true,  true,  NULL, '[예금 제9조 · 제10조 · 제11조]'),
('FB-DEP-12M',      '퍼스트뱅크 정기예금',        'FB-DEPOSIT-2026', '정기예금', 12,   'DEP-TERM-12',
 true,  true,  NULL, '[예금 제9조 · 제10조 · 제11조]'),
('FB-DEP-24M',      '퍼스트뱅크 정기예금',        'FB-DEPOSIT-2026', '정기예금', 24,   'DEP-TERM-24',
 true,  true,  NULL, '[예금 제9조 · 제10조 · 제11조]'),
('FB-SAVE-12M',     '퍼스트뱅크 정기적금',        'FB-DEPOSIT-2026', '정기적금', 12,   'DEP-SAVE-12',
 true,  true,  NULL, '[예금 제9조 · 제10조]'),
('FB-LOAN-WORKER',  '퍼스트뱅크 직장인 신용대출', 'FB-LOAN-2026',    '신용대출', NULL, 'COFIX-NEW',
 true,  false,
 '가산금리 · 우대금리 폭과 대출 한도는 심사 결과와 가입 시점에 따라 확정되므로, 상품 속성으로 비교할 수 없습니다 [대출 제3조]',
 '[대출 제3조 · 제4조]'),
('FB-LOAN-GENERAL', '퍼스트뱅크 일반 신용대출',   'FB-LOAN-2026',    '신용대출', NULL, 'COFIX-NEW',
 true,  false,
 '가산금리 · 우대금리 폭과 대출 한도는 심사 결과와 가입 시점에 따라 확정되므로, 상품 속성으로 비교할 수 없습니다 [대출 제3조]',
 '[대출 제3조 · 제4조]');

-- ---------------------------------------------------------------------
-- product_benefits (9행 · 전부 effective_on = 2026-09-01)
--   FB-DEP-DEMAND 는 행이 없다 (has_preferential = false)
-- ---------------------------------------------------------------------
INSERT INTO product_benefits
  (product_code, display_order, condition_text, bonus_pp, effective_on) VALUES
('FB-DEP-06M',  1, '급여 이체 실적 3개월 이상',       0.20, '2026-09-01'),
('FB-DEP-06M',  2, '비대면 채널 가입',                0.20, '2026-09-01'),
('FB-DEP-12M',  1, '급여 이체 실적 3개월 이상',       0.30, '2026-09-01'),
('FB-DEP-12M',  2, '비대면 채널 가입',                0.20, '2026-09-01'),
('FB-DEP-24M',  1, '급여 이체 실적 3개월 이상',       0.30, '2026-09-01'),
('FB-DEP-24M',  2, '비대면 채널 가입',                0.20, '2026-09-01'),
('FB-SAVE-12M', 1, '자동이체 납입 12회 전건 성공',    0.30, '2026-09-01'),
('FB-SAVE-12M', 2, '급여 이체 실적 3개월 이상',       0.20, '2026-09-01'),
('FB-SAVE-12M', 3, '비대면 채널 가입',                0.10, '2026-09-01');

-- 대출 2종은 has_preferential = true 이지만 **행을 만들지 않는다.**
-- 가산 · 우대 폭은 심사 뒤에 확정되고 시드에 숫자가 없다 — 지어내면 REG-031 이 금지한 숫자가 생긴다.
-- 그래서 이 파일의 product_benefits 는 **9행**이다 (D-07 4.6절 표의 열거 행 수).

-- ---------------------------------------------------------------------
-- benefit_achievements (3행 · 2026Q3 · as_of 2026-10-15 09:00+09)
--   FB-DEP-24M 은 행이 없다 — "공시 전". G-A6 방향 ② 의 평가 재료다
-- ---------------------------------------------------------------------
INSERT INTO benefit_achievements
  (product_code, quarter, numerator, denominator, as_of, source) VALUES
('FB-DEP-06M',  '2026Q3',  612, 1180, '2026-10-15 09:00:00+09', '모의 공시'),
('FB-DEP-12M',  '2026Q3', 1842, 2349, '2026-10-15 09:00:00+09', '모의 공시'),
('FB-SAVE-12M', '2026Q3', 2104, 3360, '2026-10-15 09:00:00+09', '모의 공시');

-- ---------------------------------------------------------------------
-- 적재 시점 자기 검증 — 틀리면 여기서 멈춘다 (G-A0)
-- ---------------------------------------------------------------------
DO $$
DECLARE n INTEGER;
BEGIN
    SELECT count(*) INTO n FROM catalog_products;
    IF n <> 7 THEN RAISE EXCEPTION 'catalog_products 가 %행이다 — 기대 7 (D-07 4.6절)', n; END IF;

    SELECT count(*) INTO n FROM product_benefits;
    -- ★ D-07 4.6절 표의 열거 행은 9건이다(06M 2 · 12M 2 · 24M 2 · SAVE 3).
    --   같은 절 머리말과 12절은 10 으로 적혀 있다 — 설계서 산술 오기이며 D-07 미결 D7-9 로 올렸다.
    --   숫자를 맞추려고 행을 더 넣지 않는다 (시드팩 README "데이터를 더 넣어서 숫자를 맞추지 않습니다").
    IF n <> 9 THEN RAISE EXCEPTION 'product_benefits 가 %행이다 — 기대 9 (D-07 4.6절 열거)', n; END IF;

    SELECT count(*) INTO n FROM benefit_achievements;
    IF n <> 3 THEN RAISE EXCEPTION 'benefit_achievements 가 %행이다 — 기대 3', n; END IF;

    -- (a) 정상: rate_code 가 정본 rates 에 전건 있는가
    SELECT count(*) INTO n FROM catalog_products
     WHERE rate_code NOT IN (SELECT rate_code FROM rates);
    IF n <> 0 THEN RAISE EXCEPTION 'rates 에 없는 rate_code 가 %건 — 36개월 함정이 끼어들었다', n; END IF;

    -- (b) 실패 방향: 일부러 둔 빈 상태 2건이 채워져 있지 않은가
    SELECT count(*) INTO n FROM product_benefits WHERE product_code = 'FB-DEP-DEMAND';
    IF n <> 0 THEN RAISE EXCEPTION 'FB-DEP-DEMAND 에 우대조건이 %건 들어갔다 — "해당 없음" 사례가 사라진다', n; END IF;

    SELECT count(*) INTO n FROM benefit_achievements WHERE product_code = 'FB-DEP-24M';
    IF n <> 0 THEN RAISE EXCEPTION 'FB-DEP-24M 달성조건율이 %건 들어갔다 — "공시 전" 평가 문항이 사라진다', n; END IF;

    -- (b) 실패 방향: 예금 상품의 rate_code 중복 (부분 유니크가 지키는 범위)
    SELECT count(*) INTO n FROM (
        SELECT rate_code FROM catalog_products
         WHERE product_type <> '신용대출' GROUP BY rate_code HAVING count(*) > 1) d;
    IF n <> 0 THEN RAISE EXCEPTION '예금 상품의 rate_code 가 중복이다 — host 카탈로그 1:1 조인이 깨진다'; END IF;

    RAISE NOTICE '08 자기 검증 통과 — 7 / 9 / 3 행 · rate_code 정합 · 빈 상태 2건 유지';
END $$;
