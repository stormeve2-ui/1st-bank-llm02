-- =====================================================================
-- 퍼스트뱅크 금융정보 상담 에이전트 — 스키마
-- LLM-Agent-Framework V0.2 / EDU-200 2기
-- =====================================================================
-- 적용: psql "$DATABASE_URL" -f sql/01_schema.sql
-- 주의: DATABASE_URL 은 Session pooler(:5432) 를 쓴다.
--       Transaction pooler(:6543) 는 prepared statement 미지원이라
--       W4 LangGraph 체크포인터가 깨진다.
--
-- 103(증권)과 다른 점
--   accounts   -> accounts      (예금 계좌와 대출 계좌가 한 테이블에 있다.
--                                product 가 약관과 이어지는 키)
--   holdings   -> loans         (대출 약정 상세. 금리 구성 · 변동일 · 연체)
--   orders     -> transactions  (거래 내역. 이체 수수료 · 이자 납입)
--   quotes     -> rates         (모의 고시 금리 스냅샷. as_of 필수)
--   customers.risk_profile -> customers.suitability
--                               (적합성 확인 여부. '미확인' 고객이 적합성 사례)
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS vector;

DROP TABLE IF EXISTS transactions CASCADE;
DROP TABLE IF EXISTS loans        CASCADE;
DROP TABLE IF EXISTS accounts     CASCADE;
DROP TABLE IF EXISTS customers    CASCADE;
DROP TABLE IF EXISTS rates        CASCADE;
DROP TABLE IF EXISTS chunks       CASCADE;

-- ---------------------------------------------------------------------
-- 고객 — 세션 확립의 대상
-- ---------------------------------------------------------------------
CREATE TABLE customers (
    customer_id            TEXT PRIMARY KEY,
    name                   TEXT        NOT NULL,
    birth_date             DATE        NOT NULL,
    gender                 CHAR(1)     NOT NULL CHECK (gender IN ('M', 'F')),
    job                    TEXT,
    phone                  TEXT,                   -- PII: W4 마스킹 대상
    email                  TEXT,
    suitability            TEXT        NOT NULL DEFAULT '미확인'
                                       CHECK (suitability IN ('확인완료', '미확인')),
    suitability_checked_at DATE,                   -- 적합성 확인일. 미확인이면 NULL
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON COLUMN customers.phone IS 'PII — 응답에 그대로 나가면 안 된다 (W4 마스킹 실습 대상)';
COMMENT ON COLUMN customers.suitability IS
  '대출 상담 전 적합성 확인(소득 · 재산 · 부채 · 신용 등 금융소비자 정보 확인) 여부. '
  '이 에이전트는 가입 권유와 대출 가부 판단을 하지 않으므로 답변 분기에 쓰지 않는다. '
  '''미확인'' 고객(C004)은 "미확인이라서 다르게 답하면 왜 안 되는가"를 보이는 사례다. '
  '★ 소득 · 신용점수 값 자체는 일부러 두지 않았다 — 칸이 있으면 툴이 싣고, 실으면 LLM 으로 나간다.';

-- ---------------------------------------------------------------------
-- 계좌 — accounts.product 가 chunks.product 와 일치해야 2단 질의가 성립
--        예금 계좌와 대출 계좌가 함께 들어 있다
-- ---------------------------------------------------------------------
CREATE TABLE accounts (
    account_id       TEXT PRIMARY KEY,
    account_no       TEXT        NOT NULL UNIQUE,   -- PII(1급): 응답·로그에 원문 금지
    customer_id      TEXT        NOT NULL REFERENCES customers(customer_id),
    product          TEXT        NOT NULL,          -- ★ chunks.product 와 집합이 일치해야 한다
    product_name     TEXT        NOT NULL,
    account_type     TEXT        NOT NULL
                                 CHECK (account_type IN ('입출금', '정기예금', '정기적금', '신용대출')),
    status           TEXT        NOT NULL DEFAULT '정상'
                                 CHECK (status IN ('정상', '휴면', '해지')),
    opened_at        DATE        NOT NULL,          -- 예금: 개설·가입일 / 대출: 실행일
    closed_at        DATE,                          -- 예금: 해지일 / 대출: 완제일
    maturity_on      DATE,                          -- 만기일. 입출금은 NULL
    balance          BIGINT      NOT NULL DEFAULT 0, -- ★ 예금: 잔액 / 대출: 대출 잔액(갚을 원금)
    interest_rate    NUMERIC(5,2) NOT NULL,         -- ★ 예금: 약정이율 / 대출: 현재 적용 금리 (연 %)
    monthly_amount   BIGINT,                        -- 정기적금 월 납입액. 그 외 NULL
    limit_restricted BOOLEAN     NOT NULL DEFAULT false, -- 한도제한계좌 여부 (입출금)
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_accounts_customer ON accounts(customer_id);
CREATE INDEX idx_accounts_product  ON accounts(product);

COMMENT ON COLUMN accounts.product IS
  '★ W4 2단 질의의 연결고리. chunks.product 와 문자열이 정확히 일치해야 한다. '
  '어긋나면 DB 조회는 되는데 약관 검색이 빈손으로 오고, 에러는 나지 않는다. '
  '상품명이 아니라 "적용 약관 코드"다 — 입출금 · 정기예금 · 정기적금이 같은 코드를 쓴다. '
  '한 고객이 같은 코드의 계좌를 여럿 가질 수 있으므로 2단 질의 1단은 DISTINCT 로 거른다.';
COMMENT ON COLUMN accounts.account_no IS
  'PII 1급 — 마스킹 여부와 무관하게 외부 LLM 전송 금지(정보보호정책 제3조 제4항). '
  '툴 반환값에는 account_id 만 싣는다.';
COMMENT ON COLUMN accounts.balance IS
  '★ 방향이 다르다. 예금 계좌는 고객이 맡긴 돈, 대출 계좌는 고객이 갚을 돈이다. '
  'account_type 을 보지 않고 합산하면 "총 잔액"이 에러 없이 틀린다.';
COMMENT ON COLUMN accounts.interest_rate IS
  '예금: 가입일에 확정된 약정이율 — 고시 금리(rates)가 바뀌어도 만기까지 바뀌지 않는다. '
  '대출: 마지막 금리 변동일에 정해진 현재 적용 금리. 변동금리 대출은 loans 의 '
  'base_rate_applied + spread - preferential 과 같다. '
  '"금리 얼마예요?"는 rates(신규 가입 기준 고시)와 이 칸(내 계좌) 두 곳에서 답이 나온다.';

-- ---------------------------------------------------------------------
-- 대출 약정 상세 — "제 대출 좀 정리해서 보여주세요" 인텐트용
-- ---------------------------------------------------------------------
CREATE TABLE loans (
    loan_id            TEXT PRIMARY KEY,
    account_id         TEXT        NOT NULL UNIQUE REFERENCES accounts(account_id),
    customer_id        TEXT        NOT NULL REFERENCES customers(customer_id),
    principal          BIGINT      NOT NULL CHECK (principal > 0),  -- 최초 대출금
    rate_type          TEXT        NOT NULL CHECK (rate_type IN ('고정', '변동')),
    base_rate_code     TEXT,                    -- 변동금리의 기준금리. rates.rate_code 와 같은 값
    base_rate_applied  NUMERIC(5,2),            -- 마지막 변동일에 적용된 기준금리 (연 %)
    spread             NUMERIC(5,2),            -- 가산금리 (%p)
    preferential       NUMERIC(5,2),            -- 우대금리 (%p)
    reset_cycle_months INTEGER,                 -- 금리 변동 주기(개월)
    next_reset_on      DATE,                    -- 다음 금리 변동일
    repayment_method   TEXT        NOT NULL CHECK (repayment_method IN ('만기일시', '원리금균등')),
    payment_day        INTEGER     NOT NULL CHECK (payment_day BETWEEN 1 AND 28),  -- 매월 이자 납입일
    overdue_since      DATE,                    -- 연체가 시작된 납입기일. 연체 아니면 NULL
    overdue_amount     BIGINT      NOT NULL DEFAULT 0,  -- 미납 이자(원)
    CHECK (rate_type = '고정' OR base_rate_code IS NOT NULL)
);

CREATE INDEX idx_loans_customer ON loans(customer_id);

COMMENT ON TABLE loans IS
  '다음 변동일의 금리 · 연체일수 · 중도상환수수료는 저장하지 않는다. '
  '기준금리(rates)나 "오늘 날짜"와 계산해야 나오는 값이고, 둘 다 시간이 지나면 바뀐다 — '
  '계산 결과는 계산에 쓴 기준시각 · 기준일을 달고 나가야 한다.';
COMMENT ON COLUMN loans.base_rate_applied IS
  '마지막 변동일에 "그때" 공시돼 있던 기준금리다. rates 의 현재 스냅샷과 다른 것이 정상이다. '
  '현재 적용 금리를 rates 값으로 다시 계산하면 틀린다.';
COMMENT ON COLUMN loans.overdue_since IS
  '연체일수는 저장하지 않는다. "오늘 - overdue_since" 로 계산하는 시변 값이다. '
  '툴이 기준일을 함께 반환하지 않으면 LLM 이 오늘 날짜를 지어낸다.';

-- ---------------------------------------------------------------------
-- 거래 내역 — 과거 거래의 기록. 조회 전용 (★ 이체 · 해지 · 상환 툴은 만들지 않는다)
-- ---------------------------------------------------------------------
CREATE TABLE transactions (
    txn_id            TEXT PRIMARY KEY,
    account_id        TEXT        NOT NULL REFERENCES accounts(account_id),
    customer_id       TEXT        NOT NULL REFERENCES customers(customer_id),
    txn_type          TEXT        NOT NULL
                                  CHECK (txn_type IN ('입금', '이체출금', '적금납입', '대출이자납입')),
    channel           TEXT        NOT NULL CHECK (channel IN ('온라인', 'ATM', '영업점', '자동이체')),
    counterparty_bank TEXT        CHECK (counterparty_bank IN ('당행', '타행')),  -- 이체가 아니면 NULL
    amount            BIGINT      NOT NULL CHECK (amount > 0),
    fee               BIGINT      NOT NULL DEFAULT 0,   -- 이체 수수료 (예금거래약관 제5조 기준)
    status            TEXT        NOT NULL CHECK (status IN ('완료', '취소', '실패')),
    txn_at            TIMESTAMPTZ NOT NULL,
    memo              TEXT
);

CREATE INDEX idx_transactions_customer ON transactions(customer_id);

COMMENT ON TABLE transactions IS
  '상대방의 성명 · 계좌번호는 일부러 두지 않았다. 거래 상대방은 세션 주체가 아닌 제3자이고, '
  '그 정보는 본인 소유권 검증으로도 보호되지 않는다. 당행 · 타행 구분(수수료 판정용)만 남긴다.';
COMMENT ON COLUMN transactions.fee IS
  '예금거래약관 제5조 금액과 맞춰 둔 값이다. 온라인 면제 · ATM 타행 500원(영업시간 외 800원) · '
  '영업점 타행 500원 / 2,000원 / 3,000원(이체 금액 구간별). 취소 · 실패 건은 0.';

-- ---------------------------------------------------------------------
-- 금리 스냅샷 — 모의 고시 금리. 공개 정보 (개인 데이터가 아니다)
-- ---------------------------------------------------------------------
CREATE TABLE rates (
    rate_code        TEXT        NOT NULL,
    rate_name        TEXT        NOT NULL,
    category         TEXT        NOT NULL CHECK (category IN ('예금금리', '대출기준금리')),
    term_months      INTEGER,                         -- 예금 계약기간(개월). 해당 없으면 NULL
    rate             NUMERIC(5,2) NOT NULL,           -- 연 %
    change           NUMERIC(5,2) NOT NULL,           -- 직전 고시 대비 (%p)
    as_of            TIMESTAMPTZ NOT NULL,            -- ★ 기준시각(고시 · 공시 시각). 응답에 반드시 함께 나간다
    source           TEXT        NOT NULL DEFAULT '모의 금리',
    PRIMARY KEY (rate_code, as_of)
);

COMMENT ON TABLE rates IS
  '★ 실제 고시 금리가 아니라 고정 스냅샷이다. 평가셋 정답을 고정하려고 일부러 시간을 멈춰 둔 값이다. '
  '금리는 문서가 아니므로 chunks 에 적재하지 않는다 — 검색하지 않고 조회한다. '
  '예금금리는 "신규 가입 기준"이다. 이미 가입한 계좌의 이율은 accounts.interest_rate 에 있다.';
COMMENT ON COLUMN rates.as_of IS
  '기준시각. get_rate 툴은 이 값을 반드시 반환하고, 답변은 숫자 옆에 이 값을 붙인다. '
  '기준시각 없는 금리는 맞는 숫자여도 틀린 답이다. '
  '예금금리(매 영업일 고시)와 대출기준금리(월 1회 공시)는 기준시각이 다르다.';

-- ---------------------------------------------------------------------
-- 약관 청크 — W3 에서 채운다. 지금은 빈 테이블
-- ---------------------------------------------------------------------
CREATE TABLE chunks (
    chunk_id       BIGSERIAL PRIMARY KEY,
    doc_id         TEXT NOT NULL,             -- 어느 문서에서 왔는가
    product        TEXT NOT NULL,             -- ★ accounts.product 와 일치
    article        TEXT,                      -- '제5조' — 인용 형식 · 평가셋 정답
    article_title  TEXT,                      -- '이체 수수료'
    content        TEXT NOT NULL,
    strategy       TEXT NOT NULL,             -- 'fixed_120' / 'clause' — 전략별로 공존
    effective_date DATE,                      -- 약관 시행일. 개정 시 구판과 구분
    embedding      VECTOR(1024),              -- bge-m3 출력 차원과 반드시 일치
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_chunks_product  ON chunks(product);
CREATE INDEX idx_chunks_strategy ON chunks(strategy);

COMMENT ON COLUMN chunks.strategy IS
  '청킹 전략 태그. 전략이 다른 벡터를 같은 인덱스에서 섞어 검색하면 '
  '에러 없이 결과만 나빠진다. 검색 시 반드시 WHERE strategy = ? 로 거른다.';

COMMENT ON COLUMN chunks.embedding IS
  'VECTOR(n) 의 n 은 임베딩 모델 출력 차원과 같아야 한다. 모델을 바꾸면 '
  '테이블 재생성 + 전량 재임베딩이다.';

COMMENT ON COLUMN chunks.effective_date IS
  '약관 머리말의 시행일. 수수료 · 이율 기준이 개정되면 구판 청크가 남아 옛 기준으로 답한다 — '
  '적재 시 채우고, 검색 시 최신 시행일만 쓰도록 거른다.';

-- 전략별 부분 인덱스 — W3 적재 후 생성 (지금 만들면 빈 테이블이라 의미 없음)
-- CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops) WHERE strategy = 'clause';
-- CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops) WHERE strategy = 'fixed_120';
