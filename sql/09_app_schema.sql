-- =====================================================================
-- 퍼스트뱅크 — app 스키마 (로그 · 피드백 · 운영 플래그) + agent 스키마
-- D-07 데이터베이스설계서 7절 · 8절
-- =====================================================================
-- 적용: 08 뒤 · 06_grants.sql 보다 먼저 (D-07 14절 8번)
--
-- app 은 정본도 호스트도 아니다. **에이전트 서버가 유일하게 쓰는(INSERT) 스키마**다.
--   C-4("쓰기 0건")와 충돌하지 않는다 — C-4 는 호스트 백엔드와 정본 5테이블에 걸린 제약이고,
--   06_grants.sql 의 (d) 검사(public.transactions INSERT 금지)는 그대로 통과한다.
-- =====================================================================

CREATE SCHEMA IF NOT EXISTS app;

-- agent 스키마 — 테이블은 LangGraph 체크포인터가 만든다 (이 파일이 컬럼을 정의하지 않는다).
-- 라이브러리 소유 스키마를 손으로 정의하면 버전 업에서 깨진다 (D-07 8절).
CREATE SCHEMA IF NOT EXISTS agent;

DROP TABLE IF EXISTS app.flag_changes      CASCADE;
DROP TABLE IF EXISTS app.ops_flags         CASCADE;
DROP TABLE IF EXISTS app.handoff_requests  CASCADE;
DROP TABLE IF EXISTS app.feedback          CASCADE;
DROP TABLE IF EXISTS app.audit_logs        CASCADE;
DROP TABLE IF EXISTS app.conversation_turns CASCADE;

-- ---------------------------------------------------------------------
-- 7.1 턴 메타 — REG-054 의 집행 지점
-- ---------------------------------------------------------------------
CREATE TABLE app.conversation_turns (
    turn_id           TEXT PRIMARY KEY,              -- SSE meta.turnId 와 같은 값
    session_id        TEXT NOT NULL,
    customer_id       TEXT NOT NULL,                 -- FK 미설정 (시드 재적재 CASCADE 회피)
    turn_no           INTEGER NOT NULL,
    user_text_masked  TEXT NOT NULL,                 -- ★ 마스킹본만 저장한다. 원문 컬럼을 두지 않는다
    assistant_text    TEXT,
    route             TEXT CHECK (route IN ('faq','rag','db','compound','refuse','oos','unclassified')),
    intent_id         TEXT,
    confidence        NUMERIC(4,3),
    citations         JSONB NOT NULL DEFAULT '[]'::jsonb,
    tool_calls        JSONB NOT NULL DEFAULT '[]'::jsonb,
    blocked           TEXT,
    fallback          TEXT,
    rate_as_of        TIMESTAMPTZ,                   -- ★ 금리 응답의 기준시각 (G-A6 사후 검증)
    calc_as_of_date   DATE,                          -- ★ 날짜 계산의 기준일 (G-A6 사후 검증)
    first_token_ms    INTEGER,
    total_ms          INTEGER,
    truncated         BOOLEAN NOT NULL DEFAULT false,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (session_id, turn_no)
);

CREATE INDEX idx_turns_session ON app.conversation_turns(session_id, turn_no);

COMMENT ON COLUMN app.conversation_turns.user_text_masked IS
  '마스킹본만 저장한다 (REG-053 · REG-054). 원문 컬럼을 두지 않는다 — 칸이 있으면 언젠가 채워진다.';
COMMENT ON COLUMN app.conversation_turns.route IS
  'unclassified 를 값으로 둔다 (P-03 3.2절). NULL 로 두면 집계에서 사라진다.';
COMMENT ON COLUMN app.conversation_turns.rate_as_of IS
  '응답 본문만 저장하면 "그 숫자가 어느 기준의 값이었나"를 나중에 확인할 방법이 없다. '
  '로그는 재현의 재료여야 한다 (Q-06 로그 표본 재현 테스트).';

-- ---------------------------------------------------------------------
-- 7.2 감사 로그 — 전량 기록 (F-023 · REG-055)
--     샘플링 컬럼을 두지 않는다. 칸이 있으면 성능 문제가 생긴 날 샘플링이 켜진다
-- ---------------------------------------------------------------------
CREATE TABLE app.audit_logs (
    log_id       BIGSERIAL PRIMARY KEY,
    event_type   TEXT NOT NULL CHECK (event_type IN
        ('query','block_ownership','block_phrase','block_number','mask',
         'handoff','limit_reached','admin_access','flag_change')),
    actor_kind   TEXT NOT NULL CHECK (actor_kind IN ('customer','admin','system')),
    actor_id     TEXT,
    session_id   TEXT,
    turn_id      TEXT,
    target       TEXT,                               -- 계좌번호 · 주민번호 원문 금지 (REG-053)
    result_count INTEGER,                            -- ★ REQ-023 건수 대조의 재료
    detail       JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_created ON app.audit_logs(created_at DESC);
CREATE INDEX idx_audit_event   ON app.audit_logs(event_type, created_at DESC);

-- ---------------------------------------------------------------------
-- 7.3 나머지 4종
-- ---------------------------------------------------------------------
CREATE TABLE app.feedback (
    feedback_id    BIGSERIAL PRIMARY KEY,
    turn_id        TEXT NOT NULL REFERENCES app.conversation_turns(turn_id) ON DELETE CASCADE,
    customer_id    TEXT NOT NULL,
    helpful        BOOLEAN NOT NULL,
    reason_code    TEXT,
    comment_masked TEXT,                             -- 자유 입력도 마스킹본으로 저장 (F-015 · F-017)
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (turn_id, customer_id)
);

COMMENT ON COLUMN app.feedback.turn_id IS
  'FK 가 소유권 검증의 재료다 — 내 턴이 아니면 403 (D-02 API-017).';

CREATE TABLE app.handoff_requests (
    request_id  BIGSERIAL PRIMARY KEY,
    session_id  TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    reason_code TEXT NOT NULL,                       -- 사유를 코드로 남긴다 (콘솔 집계 handoffReason)
    turn_id     TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE app.ops_flags (
    flag_key   TEXT PRIMARY KEY,
    enabled    BOOLEAN NOT NULL,
    reason     TEXT NOT NULL,
    source     TEXT NOT NULL CHECK (source IN ('manual','auto_budget')),
    changed_by TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE app.ops_flags IS
  '현재 상태 1행. 프로세스 캐시가 아니라 DB 가 정본이다 — '
  '캐시만 쓰면 콘솔은 ON 인데 에이전트가 계속 답한다 (F-022 예외).';

CREATE TABLE app.flag_changes (
    change_id  BIGSERIAL PRIMARY KEY,
    flag_key   TEXT NOT NULL,
    previous   BOOLEAN,
    enabled    BOOLEAN NOT NULL,
    reason     TEXT NOT NULL,                        -- ★ NOT NULL — 사유 없는 킬 스위치 조작을 스키마가 막는다
    source     TEXT NOT NULL CHECK (source IN ('manual','auto_budget')),
    changed_by TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 초기 데이터 — ops_flags 1행 (D-07 12절)
--   행이 없으면 플래그 조회가 NULL 을 받고, NULL 을 OFF 로 읽는 코드와 ON 으로 읽는 코드가 갈린다
-- ---------------------------------------------------------------------
INSERT INTO app.ops_flags (flag_key, enabled, reason, source, changed_by)
VALUES ('killswitch', false, '초기값 — D-08 적용 시 생성', 'manual', 'system')
ON CONFLICT (flag_key) DO NOTHING;

-- ---------------------------------------------------------------------
-- 적재 시점 자기 검증 (G-A0)
-- ---------------------------------------------------------------------
DO $$
DECLARE n INTEGER;
BEGIN
    SELECT count(*) INTO n FROM information_schema.tables WHERE table_schema = 'app';
    IF n <> 6 THEN RAISE EXCEPTION 'app 테이블이 %개다 — 기대 6 (D-07 7절)', n; END IF;

    SELECT count(*) INTO n FROM app.ops_flags WHERE flag_key = 'killswitch' AND enabled = false;
    IF n <> 1 THEN RAISE EXCEPTION 'app.ops_flags 초기 1행이 없다 — 플래그 조회가 NULL 을 받는다'; END IF;

    -- (b) 실패 방향: 원문 저장 칸이 생기지 않았는가
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'app' AND table_name = 'conversation_turns'
                  AND column_name IN ('user_text', 'user_text_raw')) THEN
        RAISE EXCEPTION 'conversation_turns 에 원문 컬럼이 있다 — REG-053 위반 (칸이 있으면 채워진다)';
    END IF;

    RAISE NOTICE '09 자기 검증 통과 — app 6테이블 · ops_flags 1행 · 원문 컬럼 없음 · agent 스키마 생성';
END $$;
