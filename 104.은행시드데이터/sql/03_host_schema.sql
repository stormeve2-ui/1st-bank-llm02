-- =====================================================================
-- 퍼스트뱅크 — 호스트 표시 데이터 스키마 (host)
-- LLM-Agent-Framework V0.2 / 계층 2 · HD-픽스처
-- =====================================================================
-- 적용: psql "$DATABASE_URL" -f sql/03_host_schema.sql
--
-- 근거
--   05.리포트/준비중화면_제거_데이터설계방향.md v1.1  4절 (미결 S-22 판정 · 계층 2)
--   02.기획문서/화면설계서.md (P-06) 12.5절 (HD-01 ~ HD-16 · HD-08 결번 · 15종)
--
-- 이 스키마가 무엇인가
--   호스트 뱅킹 화면(SCR-200 ~ SCR-210)이 그리는 **공개 콘텐츠 · 카탈로그**다.
--   전부 합성이며 정본이 아니다. 에이전트가 답하지 않는 주제만 들어온다 (P-06 12.2절 원칙 3).
--
-- 협상 불가 제약 4건 — 이 파일과 06_grants.sql 이 함께 집행한다
--   C-1  정본 5테이블(customers · accounts · loans · transactions · rates)과 chunks 를
--        한 행도 더하거나 고치지 않는다. 이 파일은 그 테이블을 건드리지 않는다
--   C-2  이 스키마를 **에이전트 롤이 읽지 못한다.** 06_grants.sql 의 G-A0 양방향 확인이 집행한다
--        -> HD-10 환율이 최전선이다. 여기에 있고 rates 에는 없다. INT-027 은 계속 oos 여야 한다
--   C-4  **읽기 전용.** 호스트 백엔드에 POST 경로 0건. 거래 화면은 모의이고 DB 쓰기 0건
--   C-5  범위 밖 상품(신탁 · 퇴직연금 · 보험)의 **개인 보유를 만들지 않는다.**
--        host.wealth_holdings 는 테이블만 있고 0행이다 — "채우지 못한 것"이 아니라 채우지 않기로 한 것
--
-- 왜 FOREIGN KEY 를 public.customers 로 걸지 않는가  ★ 중요
--   02_seed.sql 첫 줄이 `TRUNCATE ... customers ... CASCADE` 다.
--   FK 가 있으면 시드를 다시 적재할 때 **CASCADE 가 이 스키마까지 비운다 — 에러도 없이.**
--   그래서 customer_id 는 참조 없는 TEXT 로 두고, 정합성은 05_views.sql 맨 아래
--   고아 행 검증 쿼리로 확인한다. 참조 무결성보다 정본 재적재 안전성을 택했다.
--
-- 기준일 · 기준시각
--   날짜 계산의 기준일 2026-12-10 고정. 시변 값(환율)은 행마다 as_of 와 '모의' 를 갖는다
--   (P-06 12.2절 원칙 5)
-- =====================================================================

DROP SCHEMA IF EXISTS host CASCADE;
CREATE SCHEMA host;

COMMENT ON SCHEMA host IS
  '호스트 뱅킹 화면 표시용 합성 데이터(HD-픽스처 15종). 정본이 아니다. '
  '에이전트 롤은 이 스키마에 USAGE 권한이 없어야 한다 — 06_grants.sql 참조. '
  '권한이 한 번 잘못 열리면 시드팩 함정 2건(환율 없음 · 정기예금 36개월 없음)이 무력화되고, '
  '에러는 나지 않으며 평가만 조용히 무효가 된다.';

-- =====================================================================
-- HD-01  홈 안내 슬라이드 — SCR-000 [A] · 3장 · 자동 넘김
-- =====================================================================
CREATE TABLE host.home_slides (
    slot          INTEGER PRIMARY KEY,
    badge         TEXT NOT NULL,              -- 말머리: 안내 / 공지
    title         TEXT NOT NULL,
    subtitle      TEXT,                       -- 보조 문구 (해시태그)
    button_label  TEXT NOT NULL,
    target        TEXT NOT NULL               -- 이동 대상 (메뉴 ID · 화면 ID · HD 참조)
);

COMMENT ON TABLE host.home_slides IS
  '상품 광고 · 이벤트 · 경품 슬라이드를 만들지 않는다 (REG-042 · REG-033). '
  '"3분이면 한도조회 OK" 류의 한도 · 가부 암시 문구도 금지다 (REG-031).';

-- =====================================================================
-- HD-02  새소식 — SCR-000 [E] · 최신순 3건 노출 + 더보기
-- =====================================================================
CREATE TABLE host.notices (
    notice_no  INTEGER PRIMARY KEY,
    posted_on  DATE NOT NULL,
    title      TEXT NOT NULL,
    summary    TEXT NOT NULL                  -- 본문 요지. 조항 번호는 본문에 함께 적는다
);

-- =====================================================================
-- HD-03  홈 빠른 메뉴 · 바로가기
-- =====================================================================
CREATE TABLE host.quick_links (
    link_id   TEXT PRIMARY KEY,
    area      TEXT    NOT NULL CHECK (area IN ('큰타일', '아이콘', '상품바로가기', '격자')),
    position  INTEGER NOT NULL,
    label     TEXT    NOT NULL,
    target    TEXT    NOT NULL,
    caption   TEXT,                            -- 보조 문구
    UNIQUE (area, position)
);

COMMENT ON COLUMN host.quick_links.caption IS
  '보조 문구는 메뉴 설명만 쓴다("고시 금리 보기" · "상품 목록" · "환율 보기"). '
  '권유 · 추천 표현을 쓰지 않는다 (REG-042 · REG-033).';

-- =====================================================================
-- HD-04  수수료 · 한도 · 이율 규칙
--        픽스처가 아니라 **약관 2종의 숫자를 표로 옮긴 것**이다.
--        화면은 반드시 basis(조항 번호)를 함께 싣는다.
-- =====================================================================
CREATE TABLE host.rule_values (
    rule_id   TEXT PRIMARY KEY,
    category  TEXT NOT NULL,                  -- 이체 수수료 / 이체 한도 / 예금 이율 / 대출 / 영업시간
    item      TEXT NOT NULL,
    value     TEXT NOT NULL,
    basis     TEXT NOT NULL                   -- '[예금 제5조]' 형식
);

COMMENT ON TABLE host.rule_values IS
  '에이전트는 같은 질문에 약관(chunks)으로 답한다. 이 표의 값이 약관과 어긋나면 '
  '**약관대로 답한 에이전트가 틀린 것처럼 보인다.** 약관 개정 시 함께 고친다.';

-- =====================================================================
-- HD-05  공과금 납부 항목 + 납부 내역(설계상 0행)
-- =====================================================================
CREATE TABLE host.bill_categories (
    category             TEXT PRIMARY KEY,
    items                TEXT    NOT NULL,     -- 세부 항목 (· 구분)
    lookup_method        TEXT    NOT NULL,
    payable_hours        TEXT    NOT NULL,     -- 모의 값
    reservation_allowed  BOOLEAN NOT NULL
);

CREATE TABLE host.bill_payments (
    payment_id   TEXT PRIMARY KEY,
    customer_id  TEXT NOT NULL,                -- public.customers 참조 없음 (머리말 참조)
    category     TEXT NOT NULL REFERENCES host.bill_categories(category),
    amount       BIGINT NOT NULL CHECK (amount > 0),
    paid_on      DATE NOT NULL,
    is_reserved  BOOLEAN NOT NULL DEFAULT false,
    status       TEXT NOT NULL CHECK (status IN ('완료', '예약', '취소'))
);

COMMENT ON TABLE host.bill_payments IS
  '★ 고객 5명 전원 0행이다. 설계된 빈 상태이며 미구현이 아니다. '
  '정본 거래 내역(V-02)에 공과금 출금이 한 건도 없다 — 납부 내역을 지어내면 '
  '거래내역조회 화면과 어긋나고, 에이전트 답과도 어긋난다. '
  '화면은 T-24(빈 상태 문구) + host.bill_categories 항목 표로 채운다.';

-- =====================================================================
-- HD-06  예금 상품 카탈로그
--        ★ 금리 값을 여기에 복제하지 않는다. rate_code 로 public.rates 를 조인한다
-- =====================================================================
CREATE TABLE host.deposit_products (
    deposit_id      TEXT    PRIMARY KEY,       -- 대리키. (product_name, term_months) 는 term_months 가
                                               -- NULL(입출금)이라 기본키가 될 수 없다
    product_code    TEXT    NOT NULL,          -- 'FB-DEPOSIT-2026' (약관 코드)
    product_name    TEXT    NOT NULL,
    account_type    TEXT    NOT NULL CHECK (account_type IN ('입출금', '정기예금', '정기적금')),
    term_months     INTEGER,                   -- 입출금은 NULL
    rate_code       TEXT    NOT NULL,          -- public.rates.rate_code
    basis_articles  TEXT    NOT NULL,
    UNIQUE (product_name, term_months)
);

COMMENT ON TABLE host.deposit_products IS
  '★ 계약기간 36개월 행을 만들지 않는다. rates 에 없다 — 선택지에 36개월이 보이면 '
  '값을 채워야 하고, 그 값은 지어낸 것이다. 시드팩 함정 2번이 여기서 유지된다.';
COMMENT ON COLUMN host.deposit_products.rate_code IS
  '고시 금리는 이 테이블이 갖지 않는다. public.rates 를 rate_code 로 조인해 '
  'rate 와 as_of 를 함께 가져온다 — 기준시각 없는 금리는 맞는 숫자여도 틀린 답이다. '
  '화면의 직전 대비 칸에 화살표 · 색을 쓰지 않는다 (REG-042) — 부호가 있는 숫자로만 적는다.';

-- =====================================================================
-- HD-07  대출 상품 카탈로그
--        ★ 개인별 금리 · 한도 숫자를 싣지 않는다 (REG-031)
--        ★ 대출 기준금리(COFIX) 3종도 public.rates 조회값이다 — 복제하지 않는다
-- =====================================================================
CREATE TABLE host.loan_products (
    product_name        TEXT PRIMARY KEY,
    product_code        TEXT NOT NULL,         -- 'FB-LOAN-2026'
    target              TEXT NOT NULL,
    rate_type_options   TEXT NOT NULL,
    repayment_options   TEXT NOT NULL,
    screen_items        TEXT NOT NULL,         -- 화면에 싣는 것 (조항 번호 포함)
    base_rate_codes     TEXT NOT NULL          -- 조인할 rates.rate_code 목록
);

COMMENT ON TABLE host.loan_products IS
  '★ "최저 연 N%" · "최대 N원"을 쓰지 않는다. 가산금리 · 우대금리 폭과 한도는 시드에 없고 '
  '(P-03 미결 R-8 · 설계방향 A-1로 범위 분리), 있더라도 개인에게 적용될 값은 심사 뒤에 '
  '확정된다 [대출 제3조]. 표 아래에 GL-05(T-03)를 붙인다. '
  '예금 고시 금리(매 영업일)와 COFIX(월 1회)의 기준시각이 다르다 — 한 화면에 함께 나오면 '
  '**각 표에 각자의 기준시각**을 붙인다.';

-- =====================================================================
-- HD-09  신탁 · 연금 · 보험 상품 안내 + 개인 보유(설계상 0행 · C-5)
-- =====================================================================
CREATE TABLE host.wealth_products (
    product_name              TEXT PRIMARY KEY,
    category                  TEXT    NOT NULL CHECK (category IN ('신탁', '퇴직연금/IRP', '보험')),
    description               TEXT    NOT NULL,
    screen_items              TEXT    NOT NULL,
    new_subscription_allowed  BOOLEAN NOT NULL DEFAULT true
);

COMMENT ON TABLE host.wealth_products IS
  '전부 가상이다. 세제 한도 숫자를 싣지 않는다 — "관계 법령에 따릅니다". '
  '에이전트 범위(예금 · 가계 신용대출) 밖이므로 패널에 물으면 oos 다.';

CREATE TABLE host.wealth_holdings (
    holding_id    TEXT PRIMARY KEY,
    customer_id   TEXT NOT NULL,
    product_name  TEXT NOT NULL REFERENCES host.wealth_products(product_name),
    balance       BIGINT NOT NULL,
    opened_at     DATE NOT NULL
);

COMMENT ON TABLE host.wealth_holdings IS
  '★ C-5 집행 테이블. 고객 5명 전원 0행이며, 채우지 않기로 한 것이다 (P-06 12.1절 C-4 · 사용자 재확인 2026-12-12). '
  '화면에 신탁 잔고가 있는데 에이전트는 "예금 2건 · 대출 1건"이라고 답한다 — **화면과 답이 어긋난다.** '
  '테이블을 둔 이유는 화면이 "보유 내역 없음"을 조회로 확인하게 하려는 것이다: '
  '행이 0인 것과 테이블이 없는 것은 화면에서 구분되지 않으면 "미구현"으로 읽힌다.';

-- =====================================================================
-- HD-10  환율 — ★ C-2 의 최전선. rates 에 넣지 않는다
-- =====================================================================
CREATE TABLE host.fx_rates (
    currency_code  TEXT        NOT NULL,
    currency_name  TEXT        NOT NULL,
    unit           INTEGER     NOT NULL DEFAULT 1,     -- JPY 는 100
    base_rate      NUMERIC(10,2) NOT NULL,             -- 매매기준율
    cash_buy       NUMERIC(10,2) NOT NULL,             -- 현찰 살 때
    cash_sell      NUMERIC(10,2) NOT NULL,             -- 현찰 팔 때
    send           NUMERIC(10,2) NOT NULL,             -- 송금 보낼 때
    receive        NUMERIC(10,2) NOT NULL,             -- 송금 받을 때
    as_of          TIMESTAMPTZ NOT NULL,               -- 기준시각. 화면에 반드시 함께 나간다
    source         TEXT        NOT NULL DEFAULT '모의 환율',
    PRIMARY KEY (currency_code, as_of)
);

COMMENT ON TABLE host.fx_rates IS
  '★ 이 표가 P-06 12.1절 C-3 의 대상이다. 화면에는 있고 에이전트에는 없다. '
  '패널에 "달러 환율 얼마예요?"를 물으면 **여전히 oos** 다 (INT-027). '
  'D-10 이 이 표를 읽는 툴을 열면 평가 함정이 사라지고 INT-027 의 정답이 바뀐다 — 툴을 열지 않는다. '
  'rates 테이블에 환율 행을 추가하는 것도 같은 결과다 (C-1 위반).';

-- =====================================================================
-- HD-11  외화송금 수수료 + 송금클럽 수취인(설계상 0행)
-- =====================================================================
CREATE TABLE host.remittance_fees (
    item   TEXT PRIMARY KEY,
    value  TEXT NOT NULL                       -- 모의 값
);

CREATE TABLE host.remittance_payees (
    payee_id      TEXT PRIMARY KEY,
    customer_id   TEXT NOT NULL,
    nickname      TEXT NOT NULL,
    currency_code TEXT NOT NULL,
    registered_on DATE NOT NULL
);

COMMENT ON TABLE host.remittance_payees IS
  '송금클럽 등록 수취인 — 전원 0행 (설계된 빈 상태). '
  '수취인 성명 · 계좌는 제3자 정보이고, 정본 transactions 도 상대방 정보를 일부러 두지 않았다.';

-- =====================================================================
-- HD-12  증명서 종류 + 발급 이력
-- =====================================================================
CREATE TABLE host.certificate_types (
    cert_code     TEXT PRIMARY KEY,
    cert_name     TEXT NOT NULL,
    content       TEXT NOT NULL,
    source_views  TEXT NOT NULL,               -- 대상 데이터 (V-뷰 ID)
    note          TEXT
);

COMMENT ON COLUMN host.certificate_types.source_views IS
  '증명서 본문은 정본 파생 뷰(V-01 · V-02 · V-08 · V-10)에서 나온다 — 이 스키마가 값을 복제하지 않는다. '
  '통장사본의 계좌번호는 발급본에만 넣고 화면 미리보기에 싣지 않는다 (PII 1급 · F-018).';

CREATE TABLE host.certificate_issues (
    issue_id     TEXT PRIMARY KEY,
    customer_id  TEXT NOT NULL,
    cert_code    TEXT NOT NULL REFERENCES host.certificate_types(cert_code),
    issued_on    DATE NOT NULL,
    channel      TEXT NOT NULL CHECK (channel IN ('온라인', '영업점'))
);

-- =====================================================================
-- HD-13  쿠폰 · 상품바구니 · 우대 등급
-- =====================================================================
CREATE TABLE host.coupons (
    coupon_id    TEXT PRIMARY KEY,
    customer_id  TEXT NOT NULL,
    coupon_name  TEXT NOT NULL,
    scope        TEXT NOT NULL CHECK (scope IN ('환전', '증명서')),
    expires_on   DATE NOT NULL
);

COMMENT ON TABLE host.coupons IS
  '★ 이체 수수료를 깎는 쿠폰을 만들지 않는다. 에이전트는 수수료를 [예금 제5조]로 답한다 — '
  '화면에 "이체 수수료 면제 쿠폰"이 있으면 **약관대로 답한 에이전트가 틀린 것처럼 보인다.** '
  'scope 를 환전 · 증명서로 제한한 CHECK 가 그 규칙을 스키마로 집행한다.';

CREATE TABLE host.product_cart (
    cart_id       TEXT PRIMARY KEY,
    customer_id   TEXT NOT NULL,
    product_name  TEXT NOT NULL,
    term_months   INTEGER,
    added_on      DATE NOT NULL
);

COMMENT ON TABLE host.product_cart IS
  '담아 둔 목록일 뿐이다. 화면에 "가입하기" 버튼을 붙이지 않고 상품 상세(HT-4)로만 보낸다 (REG-038 · C-4).';

CREATE TABLE host.benefit_criteria (
    criterion_no  INTEGER PRIMARY KEY,
    criterion     TEXT NOT NULL                -- 산정 항목 안내
);

CREATE TABLE host.benefit_grades (
    customer_id  TEXT PRIMARY KEY,
    grade        TEXT NOT NULL,
    computed_on  DATE NOT NULL
);

COMMENT ON TABLE host.benefit_grades IS
  '★ 전원 0행 (설계된 빈 상태). 등급 정보를 만들지 않는다 — 수수료 · 금리 우대를 암시하고 '
  '약관 기준으로 답하는 에이전트와 어긋난다. 화면은 host.benefit_criteria 의 산정 항목 안내만 싣는다.';

-- =====================================================================
-- HD-14  통지 · 공지
-- =====================================================================
CREATE TABLE host.notifications (
    notice_id    TEXT PRIMARY KEY,
    customer_id  TEXT NOT NULL,
    title        TEXT NOT NULL,
    notified_on  DATE NOT NULL,
    source_ref   TEXT NOT NULL                 -- 정본 파생 근거 (예: 'V-02 파생 (TX-3007)')
);

COMMENT ON TABLE host.notifications IS
  '★ C003 에게 "기한의 이익 상실 예고 통지"를 만들어 넣지 않는다. 통지 발송 여부는 시드에 없고, '
  '화면에 넣으면 "통지를 받았으니 언제 상실된다"는 답의 근거가 생긴다 — '
  '연체 결과 단정(REG-035)으로 가는 길이다. '
  'source_ref 가 비는 행을 넣지 않는다 — 정본에 근거가 없는 통지는 지어낸 통지다.';

-- =====================================================================
-- HD-15  분실 · 사고 신고 유형 + 신고 이력(설계상 0행)
-- =====================================================================
CREATE TABLE host.report_types (
    type_code  TEXT PRIMARY KEY,
    type_name  TEXT NOT NULL,
    basis      TEXT                            -- 근거 조항. 없으면 NULL
);

CREATE TABLE host.reports (
    report_id    TEXT PRIMARY KEY,
    customer_id  TEXT NOT NULL,
    type_code    TEXT NOT NULL REFERENCES host.report_types(type_code),
    reported_on  DATE NOT NULL,
    status       TEXT NOT NULL
);

COMMENT ON TABLE host.reports IS '신고 이력 — 전원 0행 (설계된 빈 상태).';

-- =====================================================================
-- HD-16  본인정보 이용 · 제공 내역
-- =====================================================================
CREATE TABLE host.info_provisions (
    prov_id      TEXT PRIMARY KEY,
    customer_id  TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('제공', '이용', '그룹사간제공')),
    recipient    TEXT NOT NULL,
    purpose      TEXT NOT NULL,
    provided_on  DATE NOT NULL
);

COMMENT ON TABLE host.info_provisions IS
  '★ 그룹사 간 제공 내역은 전원 0행이다 — 퍼스트뱅크는 그룹사가 없는 가상 은행이다. '
  '제공 일자는 전부 정본 loans · accounts 의 실행 · 완제일과 같은 날이다 (대출 약정 정보 등록). '
  '규제 취급(P-04 대조)은 D-07 본문에서 수행한다 (설계방향 6절 쟁점 2).';

-- ---------------------------------------------------------------------
-- 조회 인덱스 — 화면이 customer_id 로 거른다
-- ---------------------------------------------------------------------
CREATE INDEX idx_host_bill_payments_cust ON host.bill_payments(customer_id);
CREATE INDEX idx_host_wealth_hold_cust   ON host.wealth_holdings(customer_id);
CREATE INDEX idx_host_payees_cust        ON host.remittance_payees(customer_id);
CREATE INDEX idx_host_cert_issues_cust   ON host.certificate_issues(customer_id);
CREATE INDEX idx_host_coupons_cust       ON host.coupons(customer_id);
CREATE INDEX idx_host_cart_cust          ON host.product_cart(customer_id);
CREATE INDEX idx_host_notifications_cust ON host.notifications(customer_id);
CREATE INDEX idx_host_reports_cust       ON host.reports(customer_id);
CREATE INDEX idx_host_info_prov_cust     ON host.info_provisions(customer_id);

-- ---------------------------------------------------------------------
-- HD -> 테이블 대조표 (15 HD -> 23 테이블)
-- ---------------------------------------------------------------------
--  HD-01  host.home_slides
--  HD-02  host.notices
--  HD-03  host.quick_links
--  HD-04  host.rule_values
--  HD-05  host.bill_categories          + host.bill_payments      (0행)
--  HD-06  host.deposit_products
--  HD-07  host.loan_products
--  HD-08  결번
--  HD-09  host.wealth_products          + host.wealth_holdings    (0행 · C-5)
--  HD-10  host.fx_rates
--  HD-11  host.remittance_fees          + host.remittance_payees  (0행)
--  HD-12  host.certificate_types        + host.certificate_issues
--  HD-13  host.coupons · host.product_cart · host.benefit_criteria + host.benefit_grades (0행)
--  HD-14  host.notifications
--  HD-15  host.report_types             + host.reports            (0행)
--  HD-16  host.info_provisions
--
--  HD 하나가 "항목 정의"와 "개인별 내역" 두 모양을 가지면 테이블을 둘로 나눴다.
--  0행 테이블 5종은 설계된 빈 상태의 집행 장치다 — 행이 0인 것과 테이블이 없는 것을
--  화면이 구분하지 못하면 빈 상태가 "미구현"으로 읽힌다 (설계방향 반목표 2).
