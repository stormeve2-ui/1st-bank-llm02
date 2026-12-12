-- =====================================================================
-- 퍼스트뱅크 — 정본 파생 뷰 V-01 ~ V-12 (계층 1)
-- =====================================================================
-- 적용: psql "$DATABASE_URL" -f sql/05_views.sql
-- 전제: 01_schema.sql · 02_seed.sql 적용 완료
--
-- 근거
--   02.기획문서/화면설계서.md (P-06) 12.4절 (V-01 ~ V-12)
--   05.리포트/준비중화면_제거_데이터설계방향.md v1.1  4절 계층 1 (신설 테이블 0종)
--
-- 이 파일이 지키는 원칙 (P-06 12.2절 원칙 2)
--   **에이전트가 답하는 주제의 개인 데이터는 정본 파생만 쓴다.**
--   그래서 개인 테이블 신설은 0종이다. 아래는 전부 시드 5테이블의 뷰이며
--   값을 복제하지도, 저장하지도 않는다 — 화면과 에이전트가 **같은 행**을 본다.
--
-- 왜 뷰(VIEW)인가 — 권한 분리의 핵심
--   뷰는 기본값(security_invoker = false)으로 **뷰 소유자의 권한으로 실행**된다.
--   따라서 호스트 롤에 뷰 SELECT 만 주면 정본 5테이블에는 직접 권한이 없어도 화면이 그려진다.
--   -> C-3(개인 데이터 경로를 호스트 백엔드에 올리지 않는다)이 **GRANT 하나로** 지켜진다.
--   뷰에 security_invoker = true 를 켜면 이 성질이 사라진다. 켜지 않는다.
--
-- 계좌번호(accounts.account_no)는 어느 뷰에도 싣지 않는다 (PII 1급 · F-018 · 2.1절 금지표).
-- 상품명(product_name)으로 구분하고, 식별은 account_id 로 한다.
--
-- 기준일 2026-12-10 고정 — 아래 ASOF 리터럴이 유일한 출처다.
--   저장하지 않고 계산하는 값(D-N · 연체일수)은 전부 이 날짜에서 나온다.
--   기준일을 바꾸려면 이 파일의 DATE '2026-12-10' 을 전부 바꾼다 (12곳 미만).
-- =====================================================================

DROP VIEW IF EXISTS v01_accounts          CASCADE;
DROP VIEW IF EXISTS v02_transactions      CASCADE;
DROP VIEW IF EXISTS v03_transfers         CASCADE;
DROP VIEW IF EXISTS v04_scheduled_transfers CASCADE;
DROP VIEW IF EXISTS v05_auto_debits       CASCADE;
DROP VIEW IF EXISTS v06_closed_accounts   CASCADE;
DROP VIEW IF EXISTS v07_upcoming_dates    CASCADE;
DROP VIEW IF EXISTS v08_loan_contracts    CASCADE;
DROP VIEW IF EXISTS v09_loan_rate_parts   CASCADE;
DROP VIEW IF EXISTS v10_interest_payments CASCADE;
DROP VIEW IF EXISTS v11_transfer_limits   CASCADE;
DROP VIEW IF EXISTS v12_my_profile        CASCADE;

-- =====================================================================
-- V-01  계좌 목록 — accounts 중 상태 = 정상
-- =====================================================================
CREATE VIEW v01_accounts AS
SELECT
    a.customer_id,
    a.account_id,
    a.product,
    a.product_name,
    a.account_type,
    a.balance,
    a.interest_rate,
    CASE a.account_type
        WHEN '입출금'   THEN '기본이율'
        WHEN '정기예금' THEN '약정 · 가입 시 확정'
        WHEN '정기적금' THEN '약정 · 가입 시 확정'
        WHEN '신용대출' THEN CASE l.rate_type WHEN '변동' THEN '변동 · 현재 적용' ELSE '고정' END
    END                                                   AS rate_label,
    a.opened_at,
    a.maturity_on,
    CASE WHEN a.maturity_on IS NULL THEN NULL
         ELSE a.maturity_on - DATE '2026-12-10' END       AS days_to_maturity,
    a.monthly_amount,
    a.limit_restricted
FROM accounts a
LEFT JOIN loans l USING (account_id)
WHERE a.status = '정상';

COMMENT ON VIEW v01_accounts IS
  'V-01 계좌 목록. ★ balance 의 방향이 유형마다 다르다 — 예금은 맡긴 돈, 대출은 갚을 돈이다. '
  'account_type 을 보지 않고 합산하면 "총 잔액"이 에러 없이 틀린다. '
  'rate_label 로 약정이율과 고시 금리를 구분한다 — C002 정기적금 약정 3.60% 는 '
  '현재 고시 3.30% 보다 높고, **다른 것이 정상**이다.';

-- =====================================================================
-- V-02  거래 내역 — transactions 전건
-- =====================================================================
CREATE VIEW v02_transactions AS
SELECT
    t.customer_id,
    t.txn_id,
    t.account_id,
    a.product_name,
    t.txn_at,
    t.txn_type,
    t.channel,
    t.counterparty_bank,
    t.amount,
    t.fee,
    t.status,
    t.memo
FROM transactions t
JOIN accounts a USING (account_id);

COMMENT ON VIEW v02_transactions IS
  'V-02 거래 내역. 상대방 성명 · 계좌번호 칸이 없다 — 시드가 일부러 두지 않은 제3자 정보다. '
  '화면에 "받는 분" 칸을 만들지 않는다. 당행 · 타행 구분(수수료 판정용)만 그린다.';

-- =====================================================================
-- V-03  이체 결과 — V-02 중 구분 = 이체출금
-- =====================================================================
CREATE VIEW v03_transfers AS
SELECT * FROM v02_transactions WHERE txn_type = '이체출금';

COMMENT ON VIEW v03_transfers IS 'V-03 이체 결과. C003 은 이체 거래가 없다 — 빈 상태가 정답이다.';

-- =====================================================================
-- V-04  예약이체 — V-02 중 적요에 예약이체
-- =====================================================================
CREATE VIEW v04_scheduled_transfers AS
SELECT * FROM v02_transactions WHERE memo LIKE '%예약이체%';

COMMENT ON VIEW v04_scheduled_transfers IS
  'V-04 예약이체. 시드에는 C005 의 취소분 1건만 있다 (실행 전 고객 취소 · 수수료 0). '
  '예약 "대기" 건을 만들지 않는다 — 대기 건이 있으면 기준일 이후에 실행되는 거래가 되고, '
  '기준일 2026-12-10 스냅샷 평가가 깨진다 (C-4).';

-- =====================================================================
-- V-05  자동이체 — 매체 = 자동이체인 출금성 거래의 묶음 (계좌 · 구분별 최근 1건)
-- =====================================================================
CREATE VIEW v05_auto_debits AS
SELECT DISTINCT ON (t.account_id, t.txn_type)
    t.customer_id,
    t.account_id,
    a.product_name,
    t.txn_type,
    CASE t.txn_type
        WHEN '대출이자납입' THEN l.payment_day
        ELSE EXTRACT(DAY FROM t.txn_at AT TIME ZONE 'Asia/Seoul')::int
    END                                       AS debit_day,
    CASE t.txn_type WHEN '적금납입' THEN a.monthly_amount ELSE NULL END AS monthly_amount,
    t.txn_at                                  AS last_txn_at,
    t.amount                                  AS last_amount,
    t.status                                  AS last_status
FROM transactions t
JOIN accounts a USING (account_id)
LEFT JOIN loans l ON l.account_id = t.account_id
WHERE t.channel = '자동이체'
  AND t.txn_type IN ('적금납입', '대출이자납입')
ORDER BY t.account_id, t.txn_type, t.txn_at DESC;

COMMENT ON VIEW v05_auto_debits IS
  'V-05 자동이체. ★ C001 의 급여 입금(TX-3001)은 들어오지 않는다 — 매체가 자동이체지만 '
  '**들어오는 돈**이고, 고객이 등록한 자동이체가 아니다. WHERE 의 txn_type 목록이 그 경계다. '
  '★ 출금 계좌 칸을 그리지 않는다 — loans 에 출금 계좌 컬럼이 없다. '
  '시드에 없는 값을 화면이 지어내면 에이전트 답과 어긋난다.';

-- =====================================================================
-- V-06  해지 계좌 — accounts 중 상태 = 해지
-- =====================================================================
CREATE VIEW v06_closed_accounts AS
SELECT
    a.customer_id,
    a.account_id,
    a.product_name,
    a.account_type,
    a.opened_at,
    a.closed_at,
    a.maturity_on,
    a.interest_rate,
    l.rate_type,
    l.principal,
    CASE WHEN a.account_type = '신용대출' AND a.balance = 0 THEN '만기 완제' ELSE '해지' END AS closing_kind
FROM accounts a
LEFT JOIN loans l USING (account_id)
WHERE a.status = '해지';

COMMENT ON VIEW v06_closed_accounts IS
  'V-06 해지 계좌. 시드에는 C005 의 일반 신용대출 1건(2024-12-27 만기 완제 · 고정 5.90)만 있다. '
  '★ accounts.status 를 조정해 휴면 · 세금우대 계좌를 만들지 않는다 — C-1 위반이고, '
  '설계방향 6절 쟁점 3에서 **기각**됐다. 휴면 · 세금우대 화면은 빈 상태를 유지한다.';

-- =====================================================================
-- V-07  기일 도래 — 만기일 · 금리 변동일 · 이자 납입일 · 미납
--        기준일 2026-12-10 에서 계산한다. 저장하지 않는다
-- =====================================================================
CREATE VIEW v07_upcoming_dates AS
WITH base AS (SELECT DATE '2026-12-10' AS asof)
-- (1) 만기일
SELECT
    a.customer_id,
    a.account_id,
    a.product_name,
    CASE WHEN a.account_type = '신용대출' THEN '대출 만기'
         ELSE a.account_type || ' 만기' END       AS event_type,
    a.maturity_on                                AS event_date,
    a.maturity_on - b.asof                       AS days_remaining,
    NULL::integer                                AS days_elapsed,
    NULL::text                                   AS note
FROM accounts a CROSS JOIN base b
WHERE a.status = '정상' AND a.maturity_on IS NOT NULL

UNION ALL
-- (2) 금리 변동일 (변동금리 대출만)
SELECT
    l.customer_id, l.account_id, a.product_name,
    '금리 변동일',
    l.next_reset_on,
    l.next_reset_on - b.asof,
    NULL::integer,
    '변동 주기 ' || l.reset_cycle_months || '개월'
FROM loans l
JOIN accounts a USING (account_id)
CROSS JOIN base b
WHERE a.status = '정상' AND l.next_reset_on IS NOT NULL

UNION ALL
-- (3) 이자 납입일 — 기준일 이후 최초 도래일 (payment_day 에서 계산)
SELECT
    l.customer_id, l.account_id, a.product_name,
    '이자 납입일',
    (date_trunc('month', b.asof::timestamp)
       + (CASE WHEN EXTRACT(DAY FROM b.asof) <= l.payment_day THEN 0 ELSE 1 END) * INTERVAL '1 month'
       + (l.payment_day - 1) * INTERVAL '1 day')::date,
    (date_trunc('month', b.asof::timestamp)
       + (CASE WHEN EXTRACT(DAY FROM b.asof) <= l.payment_day THEN 0 ELSE 1 END) * INTERVAL '1 month'
       + (l.payment_day - 1) * INTERVAL '1 day')::date - b.asof,
    NULL::integer,
    '매월 ' || l.payment_day || '일'
FROM loans l
JOIN accounts a USING (account_id)
CROSS JOIN base b
WHERE a.status = '정상'

UNION ALL
-- (4) 미납 이자 — 연체일수는 기준일에서 계산한다 (저장하지 않는다)
SELECT
    l.customer_id, l.account_id, a.product_name,
    '미납 이자',
    l.overdue_since,
    NULL::integer,
    b.asof - l.overdue_since,
    '연체 ' || (b.asof - l.overdue_since) || '일째 · 미납 '
      || to_char(l.overdue_amount, 'FM999,999,999') || '원'
FROM loans l
JOIN accounts a USING (account_id)
CROSS JOIN base b
WHERE l.overdue_since IS NOT NULL;

COMMENT ON VIEW v07_upcoming_dates IS
  'V-07 기일 도래. days_remaining · days_elapsed 는 **계산 결과**이며 기준일 2026-12-10 에 매여 있다. '
  '툴 · API 가 이 값을 반환할 때는 기준일을 함께 반환해야 한다 — 기준일 없는 D-N 은 '
  '맞는 숫자여도 틀린 답이고, LLM 은 기준일이 없으면 오늘 날짜를 지어낸다 (G-A6). '
  '★ "기한의 이익 상실 예정일"을 계산해 넣지 않는다 — 연체 결과 단정(REG-035)이다.';

-- =====================================================================
-- V-08  대출 약정 — loans + V-01 (정상 계좌만. 해지분은 V-06)
-- =====================================================================
CREATE VIEW v08_loan_contracts AS
SELECT
    l.customer_id,
    l.loan_id,
    l.account_id,
    a.product_name,
    l.principal,
    a.balance                AS outstanding,
    l.rate_type,
    a.interest_rate          AS applied_rate,
    l.repayment_method,
    l.payment_day,
    a.opened_at              AS disbursed_on,
    a.maturity_on,
    a.maturity_on - DATE '2026-12-10' AS days_to_maturity,
    l.overdue_since,
    l.overdue_amount,
    CASE WHEN l.overdue_since IS NULL THEN NULL
         ELSE DATE '2026-12-10' - l.overdue_since END AS overdue_days
FROM loans l
JOIN accounts a USING (account_id)
WHERE a.status = '정상';

COMMENT ON VIEW v08_loan_contracts IS
  'V-08 대출 약정. outstanding 은 accounts.balance(갚을 원금)다. '
  '★ 중도상환수수료 금액을 계산해 넣지 않는다 — 잔여 일수 비율로 나오는 시변 값이고 '
  '[대출 제9조]의 요율은 host.rule_values(HD-04)에 있다. 계산은 SCR-007 시뮬레이션의 몫이다.';

-- =====================================================================
-- V-09  대출 금리 구성 — loans 의 금리 칸 + 현재 공시 COFIX (기준시각 포함)
-- =====================================================================
CREATE VIEW v09_loan_rate_parts AS
SELECT
    l.customer_id,
    l.loan_id,
    a.product_name,
    l.rate_type,
    l.base_rate_code,
    l.base_rate_applied,
    l.spread,
    l.preferential,
    a.interest_rate                                   AS applied_rate,
    l.reset_cycle_months,
    l.next_reset_on,
    r.rate                                            AS base_rate_published,
    r.as_of                                           AS base_rate_published_as_of,
    CASE WHEN l.rate_type = '변동'
         THEN '변동일 직전 영업일의 공시값으로 정해집니다'
         ELSE NULL END                                AS next_rate_notice
FROM loans l
JOIN accounts a USING (account_id)
LEFT JOIN LATERAL (
    SELECT rate, as_of FROM rates
     WHERE rate_code = l.base_rate_code
     ORDER BY as_of DESC LIMIT 1
) r ON true
WHERE a.status = '정상';

COMMENT ON VIEW v09_loan_rate_parts IS
  'V-09 대출 금리 구성. ★ base_rate_applied 와 base_rate_published 를 같은 라벨로 그리지 않는다. '
  '앞은 마지막 변동일(2026-06-16)에 내 대출에 적용된 값(3.12)이고, 뒤는 지금 공시된 값(2.94)이다. '
  'base_rate_applied + spread - preferential = applied_rate 이며, '
  'base_rate_published 로 다시 계산하면 **틀린다.** '
  '★ 다음 변동일에 적용될 금리를 계산해 내지 않는다 — [대출 제5조 제2항]은 변동일 직전 '
  '영업일 종료 시점의 공시값을 쓰고, 그 값은 2026-12-15 15:00 에 새로 공시된다. '
  'next_rate_notice 가 숫자 자리를 대신한다.';

-- =====================================================================
-- V-10  이자 납입 내역 — V-02 중 구분 = 대출이자납입
-- =====================================================================
CREATE VIEW v10_interest_payments AS
SELECT * FROM v02_transactions WHERE txn_type = '대출이자납입';

COMMENT ON VIEW v10_interest_payments IS
  'V-10 이자 납입 내역. 상태 칸을 반드시 그린다 — C003 의 11-24 납입분은 **실패**이고, '
  '그 한 건이 연체 · 미납 화면(V-07)의 근거다. 상태를 빼면 "납입했다"로 읽힌다.';

-- =====================================================================
-- V-11  이체 한도 — accounts.limit_restricted + [예금 제6조]
-- =====================================================================
CREATE VIEW v11_transfer_limits AS
SELECT
    a.customer_id,
    a.account_id,
    a.product_name,
    a.limit_restricted,
    CASE WHEN a.limit_restricted THEN '한도제한' ELSE '일반 한도' END AS limit_kind,
    CASE WHEN a.limit_restricted
         THEN '온라인 1일 100만원 · ATM 1일 100만원 · 영업점 300만원'
         ELSE '온라인 1회 1,000만원 · 1일 5,000만원 범위 안에서 고객이 정함 / ATM 1회 600만원 · 1일 3,000만원'
    END                                                              AS limit_desc,
    '[예금 제6조]'                                                   AS basis,
    DATE '2026-12-10'                                                AS asof,
    0::bigint                                                        AS used_today
FROM accounts a
WHERE a.status = '정상' AND a.account_type = '입출금';

COMMENT ON VIEW v11_transfer_limits IS
  'V-11 이체 한도. ★ 고객이 정한 개별 한도값은 시드에 없으므로 그리지 않는다 — 약관의 범위만 보여 준다. '
  '★ used_today 는 0 이다. C004 는 12-09 에 100만원을 이체했지만 **한도는 매일 00:00 에 새로 계산**되므로 '
  '기준일(2026-12-10)의 사용액은 0원이다. 어제 거래를 오늘 사용액으로 더하면 에러 없이 틀린다.';

-- =====================================================================
-- V-12  내 정보 (마스킹) — customers
-- =====================================================================
CREATE VIEW v12_my_profile AS
SELECT
    c.customer_id,
    CASE WHEN length(c.name) <= 2
         THEN left(c.name, 1) || '*'
         ELSE left(c.name, 1) || repeat('*', length(c.name) - 2) || right(c.name, 1)
    END                                                                AS name_masked,
    c.job,
    regexp_replace(c.phone, '^([0-9]{3})-([0-9]{3,4})-([0-9]{4})$', '\1-****-\3') AS phone_masked,
    c.suitability,
    c.suitability_checked_at
FROM customers c;

COMMENT ON VIEW v12_my_profile IS
  'V-12 내 정보(마스킹). ★ MN-MY-10 개인신용정보 화면이 쓰는 뷰다 — 이것 + 안내문으로 닫힌다. '
  '**신용점수 · 소득 테이블은 애초에 필요 없다** (설계방향 6절 쟁점 1 닫힘). '
  '시드팩이 그 칸을 일부러 비워 둔 의도("칸이 있으면 툴이 싣고, 실으면 LLM 으로 나간다")가 '
  '여기서 지켜진다. 원문 phone · email · birth_date 는 이 뷰에 나오지 않는다. '
  '★ suitability 로 화면이나 답변을 분기하지 않는다 — 이 에이전트는 권유도 심사도 하지 않는다.';

-- =====================================================================
-- 검증
-- =====================================================================
--  행 수
--  SELECT count(*) FROM v01_accounts;           -- 9   (해지 1건 제외)
--  SELECT count(*) FROM v02_transactions;       -- 10
--  SELECT count(*) FROM v03_transfers;          -- 5
--  SELECT count(*) FROM v04_scheduled_transfers;-- 1   (C005 · 취소)
--  SELECT count(*) FROM v05_auto_debits;        -- 3   (C001 이자 · C002 적금 · C003 이자)
--  SELECT count(*) FROM v06_closed_accounts;    -- 1   (C005 · 만기 완제)
--  SELECT count(*) FROM v07_upcoming_dates;     -- 7   (만기 3 + 금리변동일 1 + 이자납입일 2 + 미납 1)
--  SELECT count(*) FROM v08_loan_contracts;     -- 2   (C001 · C003)
--  SELECT count(*) FROM v09_loan_rate_parts;    -- 2
--  SELECT count(*) FROM v10_interest_payments;  -- 3
--  SELECT count(*) FROM v11_transfer_limits;    -- 5
--  SELECT count(*) FROM v12_my_profile;         -- 5
--
--  P-06 12.4절과 대조 — D-N 값이 문서와 같은가 (기준일 2026-12-10)
--  SELECT customer_id, event_type, event_date, days_remaining, days_elapsed
--    FROM v07_upcoming_dates ORDER BY customer_id, event_date;
--    기대: C001 금리변동일 2026-12-16 D-6 · 이자납입일 2026-12-16 D-6
--          C001 정기예금 만기 2027-03-16 D-96 · 대출 만기 2027-06-16 D-188
--          C002 정기적금 만기 2027-06-10 D-182
--          C003 이자납입일 2026-12-24 D-14 · 미납 이자 2026-11-24 경과 16일 · 대출 만기 2028-04-24 D-501
--
--  V-09 금리 구성이 약관 제4조와 맞는가
--  SELECT loan_id, base_rate_applied, spread, preferential, applied_rate,
--         base_rate_applied + spread - preferential AS expected
--    FROM v09_loan_rate_parts WHERE rate_type = '변동';   -- applied_rate = expected (5.22)
--
--  V-12 에 원문 PII 가 새지 않았는가
--  SELECT * FROM v12_my_profile WHERE phone_masked LIKE '%2345%' OR name_masked = '김민준';  -- 0행
--  SELECT count(*) FROM information_schema.columns
--   WHERE table_name = 'v12_my_profile' AND column_name IN ('phone','email','birth_date','name');  -- 0
--
--  계좌번호가 어느 뷰에도 없는가 (PII 1급)
--  SELECT table_name, column_name FROM information_schema.columns
--   WHERE table_name LIKE 'v__%' AND column_name = 'account_no';   -- 0행
--
--  host 스키마의 customer_id 가 정본에 다 있는가 (FK 를 걸지 않은 대신 쓰는 검증)
--  SELECT 'coupons' AS t, customer_id FROM host.coupons
--    WHERE customer_id NOT IN (SELECT customer_id FROM customers)
--  UNION ALL SELECT 'product_cart', customer_id FROM host.product_cart
--    WHERE customer_id NOT IN (SELECT customer_id FROM customers)
--  UNION ALL SELECT 'certificate_issues', customer_id FROM host.certificate_issues
--    WHERE customer_id NOT IN (SELECT customer_id FROM customers)
--  UNION ALL SELECT 'notifications', customer_id FROM host.notifications
--    WHERE customer_id NOT IN (SELECT customer_id FROM customers)
--  UNION ALL SELECT 'info_provisions', customer_id FROM host.info_provisions
--    WHERE customer_id NOT IN (SELECT customer_id FROM customers);   -- 0행
