-- =====================================================================
-- 퍼스트뱅크 — public 신설 3종 (상품 비교 데이터)
-- D-07 데이터베이스설계서 4절 (P-03 미결 R-8 판정 B-1 ~ B-4)
-- =====================================================================
-- 적용: 01 ~ 05 적용 뒤 · 06_grants.sql 보다 먼저 (D-07 14절 6번)
--
-- ★ 이 파일은 프로젝트가 만든 것이다. 104.은행시드데이터/sql/ (지급 자료)와 섞지 않는다.
--   번호만 이어 붙인다 — 적용 순서가 파일명으로 읽혀야 한다.
--
-- 왜 host 가 아니라 public 인가 (B-2)
--   우대조건 · 달성조건율은 **에이전트가 답하는 주제**(INT-029)다. host 에 두면 툴이 읽을 수 없어
--   상품 비교 기능 자체가 성립하지 않는다. 전부 4급(공개) 상품 속성이며 개인 데이터가 아니다.
--
-- 저장하지 않는 것 (B-4)
--   최고금리. 기본금리(rates 최신) + SUM(bonus_pp) 로 **유도한다**.
--   저장하면 고시 금리가 바뀔 때 최고금리만 옛값으로 남고, 에러는 나지 않는다.
-- =====================================================================

DROP TABLE IF EXISTS benefit_achievements CASCADE;
DROP TABLE IF EXISTS product_benefits     CASCADE;
DROP TABLE IF EXISTS catalog_products     CASCADE;

-- ---------------------------------------------------------------------
-- 비교 가능 상품의 식별 정본 (7행)
-- ---------------------------------------------------------------------
CREATE TABLE catalog_products (
    product_code          TEXT PRIMARY KEY,
    product_name          TEXT NOT NULL,          -- host.deposit_products.product_name 과 글자 일치
    doc_code              TEXT NOT NULL,          -- chunks.product 와 같은 집합
    product_type          TEXT NOT NULL
        CHECK (product_type IN ('입출금', '정기예금', '정기적금', '신용대출')),
    term_months           INTEGER,                -- 입출금 · 대출은 NULL
    rate_code             TEXT NOT NULL,          -- rates.rate_code (FK 미설정 — 3.5절과 같은 이유)
    has_preferential      BOOLEAN NOT NULL DEFAULT true,
    comparable            BOOLEAN NOT NULL DEFAULT true,
    not_comparable_reason TEXT,
    basis_articles        TEXT NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (comparable OR not_comparable_reason IS NOT NULL)
);

-- ★ 전체 UNIQUE 를 걸지 않는다 — 대출 2종이 둘 다 COFIX-NEW 를 쓴다 (D-07 4.2.1절).
--   전체 UNIQUE 면 그 2행이 적재되지 않고, 적재 시점에 "시드가 틀렸나 스키마가 틀렸나"로 시간을 쓴다.
--   UNIQUE 가 필요한 이유는 host.deposit_products 와의 1:1 조인이고, 그것은 예금에만 필요하다.
CREATE UNIQUE INDEX uq_catalog_rate_code
    ON catalog_products(rate_code)
 WHERE product_type <> '신용대출';

COMMENT ON COLUMN catalog_products.rate_code IS
  '기본금리와 as_of 는 rates 조인으로만 가져온다. 이 테이블에 금리 값을 복제하지 않는다. '
  'NOT NULL 이므로 rates 에 없는 코드(DEP-TERM-36)는 스키마가 막는다 — 36개월 함정 유지.';
COMMENT ON COLUMN catalog_products.has_preferential IS
  '★ "우대조건 해당 없음"과 "분기 공시 전"을 가른다 (D-07 4.5절). '
  '구분하지 않으면 둘 다 0% 로 수렴하고, 0% 는 "아무도 못 받았다"는 사실 주장이 된다.';
COMMENT ON COLUMN catalog_products.not_comparable_reason IS
  'comparable = false 일 때 숫자 대신 내보내는 문장. 비어서 빈칸이 아니라 REG-031 이 숫자를 금지한 자리다.';

-- ---------------------------------------------------------------------
-- 우대조건 원문 · 조건별 가산폭 (10행)
-- ---------------------------------------------------------------------
CREATE TABLE product_benefits (
    benefit_id     BIGSERIAL PRIMARY KEY,
    product_code   TEXT NOT NULL REFERENCES catalog_products(product_code) ON DELETE CASCADE,
    condition_text TEXT NOT NULL,
    bonus_pp       NUMERIC(4,2) NOT NULL CHECK (bonus_pp > 0),
    effective_on   DATE NOT NULL,
    display_order  INTEGER NOT NULL,
    UNIQUE (product_code, condition_text, effective_on)
);

CREATE INDEX idx_benefits_product ON product_benefits(product_code, display_order);

COMMENT ON COLUMN product_benefits.condition_text IS
  '우대조건 원문. 요약하지 않는다 — 응답이 조건을 바꿔 적으면 설명의무 위반이 된다.';
COMMENT ON COLUMN product_benefits.effective_on IS
  '우대조건 시행일 = 이 값들의 기준시각. 금리 고시 시각(rates.as_of)과 다르다. '
  '최고금리에는 기준시각이 2개 붙는다.';
COMMENT ON COLUMN product_benefits.display_order IS
  '화면 · 응답의 나열 순서. bonus_pp 내림차순 정렬을 쓰지 않는다 — '
  '정렬이 "유리한 순"으로 읽히면 권유에 가까워진다 (REG-042).';

-- ---------------------------------------------------------------------
-- 분기 달성조건율 (3행) — 비율 컬럼을 두지 않는다
-- ---------------------------------------------------------------------
CREATE TABLE benefit_achievements (
    product_code TEXT NOT NULL REFERENCES catalog_products(product_code) ON DELETE CASCADE,
    quarter      TEXT NOT NULL CHECK (quarter ~ '^20[0-9]{2}Q[1-4]$'),
    numerator    INTEGER NOT NULL CHECK (numerator >= 0),
    denominator  INTEGER NOT NULL CHECK (denominator > 0),
    as_of        TIMESTAMPTZ NOT NULL,
    source       TEXT NOT NULL DEFAULT '모의 공시',
    PRIMARY KEY (product_code, quarter)
);

COMMENT ON TABLE benefit_achievements IS
  '비율 컬럼을 두지 않는다. numerator / denominator 로 유도하고, 응답은 분모 · 분자 · 기준 분기를 함께 낸다. '
  '비율만 저장하면 "78.4%" 가 "당신도 78% 확률" 로 읽혀 금소법 단정적 판단이 된다.';
COMMENT ON COLUMN benefit_achievements.as_of IS
  '★ 분기 공시 시각. 예금 고시(매 영업일) · COFIX(월 1회)와 또 다른 세 번째 기준시각이다.';
