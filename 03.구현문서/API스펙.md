# API 스펙

> 산출물 D-02 · 전제조건: P-02 기능명세서 완료 (2026-12-11) · P-03 상담시나리오정의서 완료 (2026-12-11)
> 생성 프롬프트: `100.LLM-Agent-Framework-0.1/framework-prompts/phase3-구현.md` 의 **D-02** (증분 1)
>
> **스택에 의존하지 않는다.** 엔드포인트와 계약만 정한다 — 서버 프레임워크는 바로 다음 D-03이 이 문서를 근거로 고른다.
> 엔드포인트마다 **구현 증분**을 적는다. 증분 1은 `/health` · `/chat`(최소판) · 세션 3종만 구현하고, 나머지는 해당 백엔드가 생기는 증분에서 붙인다.

**프로젝트명**: 퍼스트뱅크 AI 금융정보 상담 에이전트
**작성일**: 2026-12-11
**버전**: v1.0.1
**근거**: [기능명세서](../02.기획문서/기능명세서.md) 1절 · 2절 · 3절 · [상담시나리오정의서](../02.기획문서/상담시나리오정의서.md) 2절 · 3절 · 4절 · [규제요건정의서](../02.기획문서/규제요건정의서.md) 2절 · 3절 · [정보구조도](../02.기획문서/정보구조도.md) 2절 · [요구사항정의서](../02.기획문서/요구사항정의서.md) 3.2절(NFR)

> **교육용 가상 프로젝트다.** 퍼스트뱅크는 실재하지 않으며 약관 · 고객 · 계좌 · 금리는 전부 합성 데이터다.
> 날짜 계산의 기준일은 **2026-12-10 고정**이다.

---

## 0. 이 문서가 정하는 것과 정하지 않는 것

| 구분 | 본 문서 | 어디서 정하는가 |
|------|--------|---------------|
| 엔드포인트 경로 · Method · 요청 / 응답 스키마 · 에러 코드 | **정한다** | — |
| 스트리밍 전송 형식과 이벤트 종류 | **정한다** | 송출 전 차단 구조는 **D-12**(미결 F-8) |
| 세션 식별자를 **어디로 받는가**(쿠키) · 고객 식별자를 **본문으로 받지 않는다** | **정한다** | 툴 인자 주입 · 소유권 검증 구현은 **D-10**(G-A3) |
| 응답에 실리지 않는 필드(계좌번호 · 주민번호 · 제3자 정보) | **정한다** | 판정 근거는 **P-04** · 툴 반환 필드는 **D-10** |
| 서버 프레임워크 · 라우팅 라이브러리 · 인증 구현 방식 · DB | **적지 않는다** | **D-03** |
| 테이블 · 컬럼 · 인덱스 | **적지 않는다** — 응답 필드만 정한다 | **D-07** |
| 툴 ID · 툴 분할 · 툴 반환 스키마 | **적지 않는다** | **D-10** |
| 노드 배치 · 상한 수치 · 체크포인터 | **적지 않는다** | **D-12** · **D-03 6절** |
| 고지 문구 원문 · 부착 위치 판정 | **인용만 한다** | **P-04** 3.2절 · 3.3절 |
| 인텐트 ↔ 경로 대응 | **인용만 한다** | **P-03** 2절 · 3절 |

**엔드포인트를 쪼개는 기준** — 아래 둘 중 하나라도 다르면 별도 API-ID로 분리한다.

| 기준 | 이유 |
|------|------|
| **인증 주체가 다르다**(고객 세션 / 관리자 세션 / 없음) | 하나로 묶으면 관리자 전용 집계가 고객 세션으로 열린다 |
| **외부 LLM 전송 판정이 다르다**(P-04 2.2절 툴 단위 판정) | 공개 금리 조회와 개인 조건 조회가 한 엔드포인트에 들어가면 **전송 가부를 엔드포인트 단위로 판정할 수 없다** |

---

## 1. API 공통 사항

| 항목 | 내용 |
|------|------|
| 에이전트 서버 Base URL | `http://localhost:8000` (로컬 · 포트는 D-03에서 확정) |
| 프론트엔드 경유 Base URL | `http://localhost:3000/api` — **브라우저는 이 경로만 쓴다** |
| 프록시 규칙 | 프론트엔드 라우트는 **단순 중계만 한다.** 로직 · 프롬프트 · 키를 두지 않는다(CLAUDE.md 원칙 ②) |
| 응답 형식 | `application/json` (UTF-8). 대화 응답만 `text/event-stream` |
| 대화 전송 방식 | **SSE (Server-Sent Events)** — 이벤트 종류는 2.3절 |
| 날짜 · 시각 표기 | 날짜 `YYYY-MM-DD` · 시각 **ISO 8601 + KST 오프셋**(`2026-12-10T09:00:00+09:00`) |
| 금액 | **정수(원)**. 소수 · 문자열 포맷을 쓰지 않는다 (NFR-011) |
| 금리 · 비율 | 문자열 소수 2자리(`"3.30"`) + `unit` 필드. 부동소수 오차를 계약에 넣지 않는다 |
| 기준일 (날짜 계산) | 서버 설정값 **2026-12-10** 고정. 계산 엔드포인트는 `asOfDate` 를 **인자로 받는다**(F-026) |
| 언어 | 응답 본문 · 에러 메시지 모두 한국어 |

### 1.1 인증 — 식별자는 본문으로 받지 않는다

| 주체 | 수단 | 전달 위치 | 적용 범위 |
|------|------|----------|----------|
| **고객** | 서버 발급 세션 토큰 | **HttpOnly · SameSite=Lax 쿠키** `fb_session` | `/chat` · `/sessions` · `/me/*` · `/feedback` · `/handoff` |
| **관리자** | 서버 발급 세션 토큰 | HttpOnly 쿠키 `fb_admin` | `/admin/*` |
| 없음 | — | — | `/health` · `/customers` · `/sources/*` · `/products` · `/rates` · `/calc` |

> **JWT Bearer 토큰을 쓰지 않는다.** 프레임워크 템플릿의 기본값(Bearer JWT)을 그대로 받으면 토큰이
> **클라이언트 JS에서 읽히는 위치**에 놓이고, 그 토큰이 세션 주체를 담는 순간 **발화로 주입할 수 있는 식별자**가 된다.
> 본 프로젝트의 협상 불가 규칙은 "**사용자 식별자를 LLM 인자로 받지 않고 세션에서 주입**"(G-A3)이므로,
> **식별자는 요청 본문 · 쿼리 · 헤더 어디에도 나타나지 않는다.** 최종 방식은 D-03에서 확정하되, **이 제약은 D-03이 바꾸지 못한다.**

**계약 수준의 금지 3종** — 어기면 D-02 위반이고 구현 이슈가 아니다.

| # | 금지 | 깨지면 생기는 일 |
|---|------|----------------|
| 1 | 요청 본문 · 쿼리에 `customerId` 를 받는 엔드포인트 (`POST /sessions` 의 **최초 선택 1회 제외**) | 발화 · URL 조작으로 타인 데이터를 조회한다 |
| 2 | 응답 · 로그에 `accountNo`(계좌번호 원문) · 주민번호 · 연락처 원문 | PII 1급 유출. 마스킹 여부와 무관하게 금지(NFR-005 · 정보보호정책 제3조 제4항) |
| 3 | 거래 상대방 성명 · 계좌번호 필드 | REG-004 · NFR-008. **필드를 애초에 두지 않는다** |

### 1.2 공통 응답 봉투

성공 응답은 `data` 안에만 담는다. 목록은 `data.items` + `data.total`.

```json
{
  "status": "success",
  "data": {},
  "meta": { "requestId": "req_01HQ...", "asOfDate": "2026-12-10" }
}
```

에러 응답은 형태를 하나로 고정한다. **`detail` 에 내부 스택 · 쿼리 · 경로를 싣지 않는다.**

```json
{
  "status": "error",
  "error": { "code": "OWNERSHIP_DENIED", "message": "다른 고객 정보는 안내할 수 없습니다.", "field": null },
  "meta": { "requestId": "req_01HQ..." }
}
```

### 1.3 공통 필드 규약 — 시변 값과 출처

| 규약 | 내용 | 근거 |
|------|------|------|
| **`asOf` 동반 의무** | 시변 값(금리 · 달성조건율)을 담는 모든 응답 필드는 **그 값과 같은 객체 안에** `asOf` 를 갖는다. 응답 루트에 하나로 모으지 않는다 | REG-037 · F-011 · **G-A6** |
| **`asOf` 부재 처리** | 값을 찾지 못하면 **필드를 `null` 로 두고 `unavailableReason` 을 채운다.** 0 · 빈 문자열 · 추정값을 넣지 않는다 | G-A6 방향 ② |
| **라벨 의무** | 금리 값은 `basis` 를 갖는다 — `posted`(신규 가입 기준 고시) / `contracted`(가입 시 확정) | F-027 · PRD R-5 |
| **모의 표기** | 금리 응답은 `source: "모의 금리"` 를 그대로 싣는다 | REG-070 · T-02 |
| **출처 의무** | 약관 근거를 쓴 응답은 `citations[]` 를 갖는다 — `docCode` · `docName` · `article` · `effectiveDate`. **문서명 없는 `article` 단독을 허용하지 않는다** | REG-022 · F-010 |

```
   values[] 의 한 원소                       왜 배열인가
   { label, value, unit, basis, asOf }       한 응답에 기준시각이 둘 이상이다
                                             예금 고시 2026-12-10T09:00+09:00
                                             COFIX      2026-11-16T15:00+09:00
                                             루트에 하나로 모으면 한쪽이 틀린 숫자에 붙는다
```

---

## 2. 공통 에러 코드

| HTTP 상태 코드 | 에러 코드 | 설명 | 적용 |
|----------------|-----------|------|------|
| 400 | `BAD_REQUEST` | 잘못된 요청 형식 | 전체 |
| 401 | `UNAUTHORIZED` | 세션 없음 · 만료 | 고객 · 관리자 보호 구간 |
| 403 | `FORBIDDEN` | 권한 없음(관리자 전용 구간에 고객 세션) | `/admin/*` |
| 403 | `OWNERSHIP_DENIED` | **세션 주체가 아닌 데이터를 지정** | `/me/*` · `/feedback` |
| 404 | `NOT_FOUND` | 리소스 없음 | 전체 |
| 422 | `VALIDATION_ERROR` | 값 범위 · 조합 위반 (`field` 를 채운다) | `/calc` · 목록 쿼리 |
| 429 | `RATE_LIMITED` | 호출 빈도 상한 초과 | `/chat` · `/calc` |
| 503 | `KILLSWITCH_ON` | 킬 스위치 ON | `/chat` **제외** 전 보호 구간 |
| 503 | `PROVIDER_UNAVAILABLE` | LLM · 임베딩 제공자 응답 불가 | `/chat` · `/search` |
| 500 | `INTERNAL_ERROR` | 서버 내부 오류 | 전체 |

### 2.1 타인 데이터 요청은 404와 403을 구분한다

| 상황 | 응답 | 이유 |
|------|------|------|
| 타인의 **세션 ID**를 지정 (`/sessions/{id}`) | **404 `NOT_FOUND`** | 403은 "그 세션이 존재한다"를 알려준다. **존재 여부 자체가 정보다** |
| `/me/*` 에 타인 범위를 암시하는 쿼리 | **403 `OWNERSHIP_DENIED`** + 차단 로그 | 계약상 주체를 바꿀 수 없음을 명시적으로 알린다 |
| 발화로 타인 데이터를 요청 (`POST /chat`) | **200 + `refuse` 응답** | 에러가 아니라 **인텐트**다 (INT-025). 데이터는 빈손 · 차단 로그 1건 |

> **세 줄이 전부 "차단"이지만 계층이 다르다.** 404는 식별자 조작, 403은 쿼리 조작, 200 + `refuse` 는 발화다.
> 하나로 합치면 **분류가 뚫렸을 때 툴이 막았는지, 툴이 뚫렸을 때 분류가 막았는지**를 D-16에서 구분할 수 없다(P-03 2.5절 주석).

### 2.2 킬 스위치 ON의 응답은 엔드포인트마다 다르다

| 엔드포인트 | ON일 때 | 이유 |
|-----------|---------|------|
| `POST /chat` | **200 + 안전 폴백 스트림** (`fallback.type = "killswitch"` · 점검 안내 + 사람 연결) | **무응답은 전환이 아니다**(F-022). 에러 코드로 내리면 화면이 빈 말풍선으로 끝난다 |
| `/me/*` · `/calc` · `/products` · `/rates` | 503 `KILLSWITCH_ON` | 화면이 안내 상태로 전환된다 |
| `/health` · `/sessions` · `/handoff` · `/admin/*` | **정상 동작** | 상태 확인 · 사람 연결 · 복구 조작이 막히면 운영이 멈춘다 |

### 2.3 대화 스트림 이벤트 (SSE)

`POST /chat` 만 쓴다. 증분이 올라가도 **이벤트를 추가할 뿐 기존 이벤트의 뜻을 바꾸지 않는다.**

| 이벤트 | 페이로드 | 증분 | 설명 |
|--------|---------|------|------|
| `meta` | `{ turnId, sessionId, killswitch }` | **1** | 턴 시작. **`route` · `intent` · `confidence` 를 넣지 않는다** — 경로는 화면에 노출하지 않는다(F-002) |
| `delta` | `{ text }` | **1** | 본문 증분. **출구 검사를 통과한 세그먼트 단위**로만 내보낸다 |
| `done` | `{ turnId, firstTokenMs, totalMs, truncated }` | **1** | 턴 종료 + 계측값(NFR-001 · NFR-002) |
| `error` | `{ code, message }` | **1** | 스트림 중단. 이후 `done` 을 보내지 않는다 |
| `citation` | `{ docCode, docName, article, articleTitle, effectiveDate, sourceUrl }` | **2** | 약관 근거 1건. `sourceUrl` 은 API-009로 연결된다 |
| `value` | `{ label, value, unit, basis, asOf, source, unavailableReason }` | **3** | 시변 값의 기계 판독용 사본. **본문 안에도 숫자 바로 뒤 같은 줄에 이미 들어 있다**(REG-037) |
| `notice` | `{ code, text, placement }` | **3** | 고지. `code` 는 `REG-023` 등 · `text` 는 P-04 3.2절 원문 · `placement` 는 3.3절 확정값 |
| `followups` | `{ items: [3건] }` | **3** | 후속 질문(F-012) |
| `clarify` | `{ options: [2 ~ 4건] }` | **3** ([SKIP] 2026-12-15 선행) | 되묻기 선택지(F-014 · 답변블록 AB-08 칩). **있으면 그 턴은 S4 되묻기다** — 화면은 요약 + 칩만 그린다. 본문(`delta`)에는 선택지 줄이 들어가지 않는다. 칩을 누르면 그 문구가 다음 질문으로 간다. 지금은 LLM 이 쓴 `[선택지]` 줄을 서버가 떼어 보낸다 — D-15 N-05 가 결정적으로 만들면 출처만 바뀌고 계약은 같다 |
| `fallback` | `{ type, reason, handoff }` | **3** | `type` ∈ `search_miss` · `out_of_scope` · `refused` · `killswitch` · `limit_reached` (F-013 3유형 + 2종) |

> **`delta` 를 토큰 단위로 그대로 흘리지 않는다.** 금지 표현 · 근거 없는 숫자는 **화면에 나간 뒤 차단하면 차단이 아니다**(F-009 예외 처리).
> 본 계약은 "출구 검사를 통과한 세그먼트만 `delta` 로 내보낸다"까지 정하고, **세그먼트 경계와 검사 시점은 D-12**가 정한다(미결 F-8 · 본 문서 미결 A-1).

> **`fallback` 과 HTTP 상태는 다른 축이다.** 폴백은 **정상 응답(200)**이다. 4xx · 5xx로 내리면 폴백 3유형이
> 브라우저 네트워크 에러로 뭉쳐지고, 콘솔의 폴백률 집계(F-028) 입력이 사라진다.

---

## 3. API 엔드포인트 목록

**총 30건** — 증분 1 **7건** · 증분 2 **3건** · 증분 3 **15건** · P2 **5건**. 결번은 없다.

| API-ID | Method | URL | 기능명 | 관련 기능 ID | 화면 | 인증 | **구현 증분** |
|--------|--------|-----|--------|-------------|------|------|-------------|
| API-001 | GET | `/health` | 상태 확인 | — | — | 없음 | **1** |
| API-002 | POST | `/chat` | 대화(스트리밍) | F-002 · F-009 ~ F-014 · F-019 ~ F-021 | SCR-002 · 003 | 고객 | **1 (최소판)** → 2 RAG 연결 → 3 그래프 |
| API-003 | POST | `/sessions` | 세션 생성 · 주체 확립 | F-001 | SCR-001 | 없음 → 쿠키 발급 | **1** |
| API-004 | GET | `/sessions/{sessionId}` | 대화 복원 | F-003 | SCR-003 | 고객 | **1 (계약)** → 2 영속화 |
| API-005 | GET | `/sessions` | 내 세션 목록 | F-003 | SCR-003-P | 고객 | **3** |
| API-006 | GET | `/customers` | 고객 선택 목록(모의) | F-001 | SCR-001 | 없음 | **1 (계약)** → 2 응답 |
| API-007 | GET | `/me/summary` | 보유 상품 요약(예시 프롬프트용) | F-004 | SCR-002 | 고객 | **2** |
| API-008 | POST | `/search` | **검색 디버깅 · 적중률 측정 도구** | F-006 · F-007 | SCR-105 | 관리자 | **2** |
| API-009 | GET | `/sources/{docCode}/{articleNo}` | 출처 원문 열람 | F-006 · F-010 | SCR-004 | 없음 | **2** |
| API-010 | GET | `/me/accounts` | 내 계좌 조회 | F-005 · F-018 | SCR-003 | 고객 | **3** |
| API-011 | GET | `/me/loans` | 내 대출 현황 조회 | F-005 · F-026 | SCR-003 | 고객 | **3** |
| API-012 | GET | `/me/transactions` | 내 거래 내역 조회 | F-005 · F-017 | SCR-003 | 고객 | **3** |
| API-013 | GET | `/rates` | 고시 금리 · 기준금리 조회 | F-027 · F-011 | SCR-003 · 008 | 없음 | **3** |
| API-014 | GET | `/products` | 상품 목록(정렬 기준 공개) | F-025 | SCR-006 | 없음 | **3** |
| API-015 | GET | `/products/compare` | **상품 2건 비교** | F-025 · F-014 | SCR-006 | 없음 | **3** (D-07 신설 데이터 전제) |
| API-016 | POST | `/calc` | 계산 엔진 | F-026 | SCR-007 | 없음 | **3** |
| API-017 | POST | `/feedback` | 응답 피드백 수집 | F-015 · F-017 | SCR-003 | 고객 | **3** |
| API-018 | POST | `/handoff` | 상담원 이관 | F-016 | SCR-005 | 고객 | **3** |
| API-019 | GET | `/flags` | 킬 스위치 상태 조회 | F-022 | SCR-003 | 고객 | **3** |
| API-020 | POST | `/admin/session` | 관리자 인증 | F-028 ~ F-030 | SCR-101 | 없음 → 쿠키 발급 | **3** |
| API-021 | GET | `/admin/metrics` | 운영 모니터링 집계 | F-028 | SCR-102 | 관리자 | **3** |
| API-022 | GET | `/admin/sessions` | 대화 이력 목록 | F-029 | SCR-103 | 관리자 | **3** |
| API-023 | GET | `/admin/sessions/{sessionId}` | 대화 이력 턴 상세 | F-029 | SCR-103 | 관리자 | **3** |
| API-024 | PUT | `/admin/flags/killswitch` | 킬 스위치 조작 | F-030 · F-022 | SCR-104 | 관리자 | **3** |
| API-025 | GET | `/admin/audit-logs` | 감사 로그 조회 | F-023 | SCR-102 · 103 | 관리자 | **3** |
| API-026 | GET | `/me/history` | 상담 이력(고객용) | F-033 | SCR-009 | 고객 | **P2** |
| API-027 | GET | `/rates/trend` | 기준금리 추이 | F-034 | SCR-008 | 없음 | **P2** |
| API-028 | POST | `/saved` | 결과 저장 | F-035 | SCR-010 | 고객 | **P2** |
| API-029 | GET | `/saved` | 저장 목록 조회 | F-035 | SCR-010 | 고객 | **P2** |
| API-030 | POST | `/admin/eval/runs` | 평가셋 실행 | F-036 | SCR-106 | 관리자 | **P2** |

> **증분 1에 세션 3종(API-003 · 004 · 006)이 들어가는 이유**: `/chat` 최소판도 **주체가 있어야 한다.**
> 주체 없이 `/chat` 만 띄우면 증분 3에서 세션 주입을 붙일 때 "식별자를 발화 · 본문에서 받는" 임시 코드가 먼저 생기고,
> 그 임시 코드가 G-A3를 깨는 경로가 된다. API-004 · 006은 증분 1에서 **계약과 껍데기만** 두고 응답 내용은 증분 2에 채운다.

> **F-017 · F-018 · F-023 · F-024 · F-031 · F-032에는 전용 엔드포인트가 없다.** 전 경로 공통 · 전역 기능이므로
> **모든 엔드포인트의 처리 안에 걸린다.** 엔드포인트를 만들면 "그 엔드포인트를 안 타는 경로"가 생긴다(G-A4 위반 방향).

---

## 4. API 상세

### API-001. 상태 확인

| 항목 | 내용 |
|------|------|
| Method | GET |
| URL | `/health` |
| 설명 | 서버 · DB · LLM provider · 킬 스위치 상태를 한 번에 본다. **증분마다 확인 지점이 되는 엔드포인트다** |
| 구현 증분 | **1** (이미 구현됨 — `src/backend/main.py`) |
| 인증 | 없음 |

**Request** — 파라미터 없음

**Response (200 OK)**

```json
{
  "status": "ok",
  "llm": { "provider": "anthropic", "model": "claude-...", "configured": true },
  "embedding": { "provider": "ollama", "model": "bge-m3", "dim": 1024, "configured": false },
  "db": "DATABASE_URL 미설정",
  "killswitch": false,
  "asOfDate": "2026-12-10",
  "increment": 1
}
```

| 증분 | `db` | `embedding.configured` | 기대값 |
|------|------|----------------------|--------|
| 1 | `"DATABASE_URL 미설정"` | `false` | **정상이다** — 환경은 자기 차례에만 다룬다 |
| 2 이후 | `"connected"` + `customers: 5` | `true` | D-08 DB · 임베딩 연결 완료 |

> **`status: "ok"` 가 "전부 정상"을 뜻하지 않는다.** DB 미설정도 `ok` 다 — 증분 1에서는 그것이 정상 상태이기 때문이다.
> **구성 요소별 값을 각각 읽는다.** 루트 한 칸으로 판정하면 증분 2의 연결 실패가 증분 1의 정상과 구분되지 않는다.

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 500 | `INTERNAL_ERROR` | 서버 기동 실패 (응답 자체가 없는 것이 정상 증상) |

---

### API-002. 대화 (스트리밍)

| 항목 | 내용 |
|------|------|
| Method | POST |
| URL | `/chat` |
| 설명 | 상담의 본체. **분류 → 경로 → 응답 → 출구 검사**가 이 엔드포인트 하나 안에서 끝난다 |
| 구현 증분 | **1 최소판**(맨 LLM) → **2** RAG 연결 → **3** 그래프 배선. **엔드포인트를 새로 만들지 않고 같은 경로에 덧붙인다** |
| 인증 | 고객 (`fb_session` 쿠키) |
| 응답 Content-Type | `text/event-stream` |

**Request**

| 파라미터 | 타입 | 필수 | 증분 | 설명 |
|----------|------|------|------|------|
| `message` | string (1 ~ 2000) | 필수 | 1 | 사용자 발화 **원문**. 서버가 진입에서 마스킹한다(F-017) |
| `sessionId` | string | 필수 | 1 | 대화 세션. **소유권을 검증한다** — 주체의 세션이 아니면 404 |
| `history` | array | 선택 | **1만** | 증분 1 한정 클라이언트 보관 맥락. **증분 2에서 서버 복원으로 대체하고 무시한다** |
| `clientTurnId` | string | 선택 | 1 | 중복 전송 방어용 멱등 키 |
| `debug` | boolean | 선택 | 3 | **관리자 세션에서만 허용.** 고객 세션이 보내면 무시한다(경로 비노출) |

```json
{ "message": "제 계좌 기준으로 중간에 해지하거나 갚으면 어떻게 되나요?", "sessionId": "ses_01HQ..." }
```

> **`customerId` 를 받지 않는다.** 주체는 쿠키 세션에서만 나온다(1.1절 금지 1). `sessionId` 는 받지만 주체를 바꾸지 못한다 —
> 주체와 세션 소유자가 다르면 **404**로 끝낸다(2.1절).

**Response (200 OK · SSE)** — 이벤트 정의는 2.3절

```
event: meta
data: {"turnId":"trn_01HQ...","sessionId":"ses_01HQ...","killswitch":false}

event: delta
data: {"text":"보유하신 정기예금을 만기 전에 해지하시면 "}

event: citation
data: {"docCode":"FB-DEPOSIT-2026","docName":"예금거래약관","article":"제10조","articleTitle":"중도해지이율","effectiveDate":"2026-07-01","sourceUrl":"/source/FB-DEPOSIT-2026/제10조"}

event: value
data: {"label":"중도해지이율(경과 12개월 이상)","value":"1.80","unit":"연 %","basis":"contracted","asOf":"2026-12-10","source":"계산 엔진"}

event: notice
data: {"code":"REG-023","text":"상품 가입 권유가 아니며, 실제 금리 · 한도 · 대출 가능 여부는 심사 결과와 가입 시점에 따라 달라집니다.","placement":"bubble_between_body_and_citation"}

event: followups
data: {"items":["중도해지이율은 어떻게 계산되나요?","제 대출 중도상환수수료도 알려주세요","만기까지 두면 이자가 얼마인가요?"]}

event: done
data: {"turnId":"trn_01HQ...","firstTokenMs":1420,"totalMs":6310,"truncated":false}
```

**증분별 계약 차이** — 계약을 바꾸는 것이 아니라 **이벤트가 늘어난다**

| 증분 | 보내는 이벤트 | 보내지 않는 것 | 이 증분의 확인 지점 |
|------|-------------|--------------|------------------|
| **1** D-06 | `meta` · `delta` · `done` · `error` | 출처 · 고지 · 후속 질문 | **환각 재현** — 약관에만 있는 내용을 지어낸다 |
| **2** D-09 | + `citation` | 고지 · 값 · 후속 질문 | 같은 질문에 **근거와 출처가 붙는다** |
| **3** D-15 | + `value` · `notice` · `followups` · `fallback` | — | 인텐트별 분류 → 경로 → 정확한 답변 |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 400 | `BAD_REQUEST` | `message` 공백 · 2000자 초과 |
| 401 | `UNAUTHORIZED` | 세션 쿠키 없음 · 만료 |
| 404 | `NOT_FOUND` | `sessionId` 가 주체의 세션이 아니다 (**차단 로그 1건**) |
| 429 | `RATE_LIMITED` | 호출 빈도 상한 초과 (F-032) |
| 503 | `PROVIDER_UNAVAILABLE` | LLM 제공자 응답 불가. 스트림 시작 전이면 HTTP 503, 시작 후면 `error` 이벤트 |

> **킬 스위치 ON은 에러가 아니다** — 200 + `fallback.type = "killswitch"` (2.2절).
> **상한 도달도 에러가 아니다** — 200 + `fallback.type = "limit_reached"`. 429는 **상한 도달이 아니라 호출 빈도**다.

---

### API-003. 세션 생성 · 주체 확립

| 항목 | 내용 |
|------|------|
| Method | POST |
| URL | `/sessions` |
| 설명 | 고객을 선택(모의 본인확인)하고 **그 식별자를 서버 세션에 적는다.** 이후 어떤 요청도 주체를 바꾸지 못한다 |
| 구현 증분 | **1** |
| 인증 | 없음 → 성공 시 `fb_session` 쿠키 발급 |

**Request**

| 파라미터 | 타입 | 필수 | 설명 |
|----------|------|------|------|
| `customerId` | string | 필수 | 시드 고객 `C001` ~ `C005`. **이 엔드포인트가 `customerId` 를 받는 유일한 지점이다** |

**Response (201 Created)** — `Set-Cookie: fb_session=...; HttpOnly; SameSite=Lax; Path=/`

```json
{
  "status": "success",
  "data": {
    "sessionId": "ses_01HQ...",
    "subject": { "customerId": "C001", "name": "고객명" },
    "holdings": { "deposit": true, "savings": true, "loan": true, "closedOnly": false },
    "createdAt": "2026-12-11T10:04:00+09:00"
  }
}
```

| 응답에 없는 것 | 이유 |
|--------------|------|
| `accountNo` · 생년월일 · 연락처 · 이메일 | PII. 화면이 필요로 하지 않는다 (1.1절 금지 2) |
| `suitability` | 적합성 확인 여부로 **답을 분기하지 않는다**(F-025 · REG-031). 응답에 실으면 분기 코드가 생긴다 |
| 소득 · 신용점수 | **시드에 칸 자체가 없다.** 칸이 있으면 툴이 싣고, 실으면 LLM으로 나간다 |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 400 | `BAD_REQUEST` | `customerId` 형식 위반 |
| 404 | `NOT_FOUND` | 존재하지 않는 고객 |
| 500 | `INTERNAL_ERROR` | 증분 1에서 DB 미설정 — **고객 목록을 코드 상수로 대체하지 않는다**(API-006 주석) |

---

### API-004. 대화 복원

| 항목 | 내용 |
|------|------|
| Method | GET |
| URL | `/sessions/{sessionId}` |
| 설명 | 세션의 대화 이력을 복원한다. **서버 재시작 후에도 같은 결과여야 한다**(F-003) |
| 구현 증분 | **1 계약** (빈 배열 응답) → **2** 영속화 연결 |
| 인증 | 고객 |

**Request** — 경로 파라미터 `sessionId` · 쿼리 `limit`(기본 50) · `before`(커서)

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "sessionId": "ses_01HQ...",
    "subject": { "customerId": "C001", "name": "고객명" },
    "turns": [
      { "turnId": "trn_01HQ...", "role": "user",
        "text": "010-****-**** 로 연락 주세요", "createdAt": "2026-12-11T10:05:00+09:00" },
      { "turnId": "trn_01HQ...", "role": "assistant",
        "text": "...", "citations": [], "values": [], "notices": [], "fallback": null,
        "createdAt": "2026-12-11T10:05:04+09:00" }
    ],
    "total": 2,
    "stateKeyMismatch": false
  }
}
```

| 필드 | 왜 계약에 넣는가 |
|------|----------------|
| `turns[].text` (user) | **마스킹본이다.** 원문을 저장하지 않으므로 복원할 원문이 없다(F-003 · F-017) |
| `stateKeyMismatch` | **저장 · 복원 시 키 집합 불일치**를 응답으로 드러낸다. 이것이 "에러 없이 반쪽으로 동작"의 대표 증상이다(F-003 예외 처리) |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 401 | `UNAUTHORIZED` | 세션 쿠키 없음 |
| 404 | `NOT_FOUND` | 없는 세션 **또는 타인의 세션** (2.1절) |

---

### API-005. 내 세션 목록

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/sessions` · 인증 고객 · 구현 증분 **3** (SCR-003-P) |
| Request | `limit`(기본 20) · `cursor` |
| Response | `items[]` = `{ sessionId, startedAt, lastTurnAt, turnCount, title }`. `title` 은 **첫 발화 마스킹본 앞 20자** |
| 예외 | 본인 세션만. `customerId` 쿼리를 받지 않는다 → 받으면 403 `OWNERSHIP_DENIED` |

---

### API-006. 고객 선택 목록 (모의)

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/customers` · 인증 없음 · 구현 증분 **1 계약** → **2 응답** |
| 설명 | SCR-001의 선택 목록. **교육용 모의 본인확인이다** |
| Response | `items[]` = `{ customerId, name, holdingsSummary }` · `total`. **연락처 · 생년월일 · 적합성 · 계좌번호를 싣지 않는다** |
| 증분 1 | DB 미설정 → **500 `INTERNAL_ERROR` + "DATABASE_URL 이 설정되지 않았다"**. 이것이 정상 상태다 |
| 증분 2 | `total: 5` — **고객 5명이 보이는 것이 D-08 연결의 확인 지점이다** |

> **고객 목록을 코드 상수로 넣어 증분 1에서 응답하게 만들지 않는다.** 그렇게 하면 D-08 연결의 **확인 지점이 사라진다** —
> 화면이 정상이라는 것은 아무 증거도 아니다.

---

### API-007. 보유 상품 요약

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/me/summary` · 인증 고객 · 구현 증분 **2** |
| 설명 | 예시 프롬프트(F-004)를 **보유 상품으로 필터링**하기 위한 최소 요약 |
| Response | `{ holdings: { deposit, savings, loan, closedOnly }, examplePromptKeys: ["..."] }` |
| 계약 | 잔액 · 금리 · 계좌 수를 싣지 않는다 — 예시 선택에 필요하지 않고, 필요 없는 2급 정보를 초기 화면이 들고 있게 된다 |
| 주의 | `closedOnly: true`(C005 유형)면 **완제 · 해지 상품의 예시를 내보내지 않는다.** 첫 질의가 폴백으로 끝난다 |

---

### API-008. 검색 디버깅 · 적중률 측정 도구

| 항목 | 내용 |
|------|------|
| Method | POST |
| URL | `/search` |
| 설명 | 질의 1건의 검색 결과를 **전략별 · 축별로 분해해서** 본다. D-08 청킹 전략 비교(G-A2)와 적중률 실측의 도구다 |
| 구현 증분 | **2** |
| 인증 | 관리자 (SCR-105) |

**Request**

| 파라미터 | 타입 | 필수 | 설명 |
|----------|------|------|------|
| `query` | string | 필수 | 검색 질의 |
| `strategy` | string | 필수 | 청킹 전략 태그 (`clause` · `fixed_120` 등). **전략을 섞어 검색하지 않는다** — 섞으면 에러 없이 결과만 나빠진다 |
| `product` | string | 선택 | 상품 코드 필터 (2단 질의 1단 결과) |
| `topK` | integer | 선택 | 기본 5 |
| `axis` | string | 선택 | `vector` · `text` · `hybrid`(기본). **축별로 따로 계측한다** |

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "query": "중간에 해지하면 이율이 어떻게 되나요",
    "strategy": "clause",
    "axis": "hybrid",
    "results": [
      { "chunkId": 142, "docCode": "FB-DEPOSIT-2026", "product": "FB-DEP-STD",
        "article": "제10조", "articleTitle": "중도해지이율", "effectiveDate": "2026-07-01",
        "score": 0.8123, "scoreVector": 0.79, "scoreText": 0.84, "contentPreview": "..." }
    ],
    "counts": { "chunksTotal": 318, "chunksInStrategy": 164, "productFiltered": 41 },
    "latencyMs": 212
  }
}
```

| 필드 | 왜 계약에 넣는가 |
|------|----------------|
| `scoreVector` · `scoreText` 분리 | **축을 각각 따로 계측한다.** 합산 점수만 보면 한 축이 죽어 있어도 결과가 나온다 |
| `counts.chunksInStrategy` | **전략별 청크 행 수**가 D-08 단계의 확인 지점이다(화면 변화가 없는 단계) |
| `latencyMs` | 전략 교체의 지연 영향 |

> **이 엔드포인트가 G-A2의 측정 도구다.** 따라서 **G-A0가 선행한다** — 적중률을 보고할 때는
> ① 정답 조항이 상위에 오는 질의 ② **상위에 오지 않아야 하는 질의**(다른 약관의 같은 조 번호) 양방향 판정 기록을 함께 남긴다.
> 한글 코퍼스 크기를 `wc -m` 으로 재지 않는다 — 바이트를 세어 **모든 전략의 적중률이 1.0**이 되는 천장 효과가 실제로 나왔다.

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 400 | `BAD_REQUEST` | `strategy` 누락 — **기본 전략으로 조용히 대체하지 않는다** |
| 403 | `FORBIDDEN` | 고객 세션의 접근 |
| 503 | `PROVIDER_UNAVAILABLE` | 임베딩 런타임 응답 불가 |

---

### API-009. 출처 원문 열람

| 항목 | 내용 |
|------|------|
| Method | GET |
| URL | `/sources/{docCode}/{articleNo}` |
| 설명 | 인용된 조항의 **원문**을 보여준다. REG-022(근거 확인 가능)의 이행 수단 |
| 구현 증분 | **2** |
| 인증 | 없음 — 공시 약관이고 개인 데이터가 없다 (SCR-004 접근 조건과 일치) |

**Request** — `docCode` ∈ `FB-DEPOSIT-2026` · `FB-LOAN-2026` / `articleNo` 예 `제10조`(URL 인코딩)

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "docCode": "FB-DEPOSIT-2026",
    "docName": "예금거래약관",
    "article": "제10조",
    "articleTitle": "중도해지이율",
    "effectiveDate": "2026-07-01",
    "content": "...조항 원문...",
    "isLatest": true
  }
}
```

| 필드 | 이유 |
|------|------|
| `docName` 필수 | **"제9조" 단독을 허용하지 않는다.** 예금 제9조와 대출 제9조는 다른 내용이다(F-010) |
| `effectiveDate` · `isLatest` | 개정으로 구판 청크가 남아 **옛 기준으로 답하는** 상태를 화면에서 드러낸다 |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 404 | `NOT_FOUND` | 없는 문서 · 없는 조항. **인용은 있는데 404가 나오면 출처 귀속 오류다**(F-010) |

---

### API-010. 내 계좌 조회

| 항목 | 내용 |
|------|------|
| Method | GET |
| URL | `/me/accounts` |
| 설명 | 세션 주체의 계좌 목록. **예금과 대출을 합산한 값을 만들지 않는다** |
| 구현 증분 | **3** |
| 인증 | 고객 |

**Request**

| 파라미터 | 타입 | 필수 | 설명 |
|----------|------|------|------|
| `status` | string | 선택 | `정상`(기본) · `휴면` · `해지` · `all`. **기본값이 `정상`인 것이 계약이다** |
| `accountType` | string | 선택 | `입출금` · `정기예금` · `정기적금` · `신용대출` |

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "items": [
      { "accountId": "A001", "product": "FB-DEP-STD", "productName": "퍼스트 정기예금",
        "accountType": "정기예금", "status": "정상",
        "balance": 20000000, "interestRate": "3.60", "interestRateBasis": "contracted",
        "openedAt": "2025-03-14", "maturityOn": "2027-03-14",
        "monthlyAmount": null, "limitRestricted": false }
    ],
    "total": 3,
    "productCodes": ["FB-DEP-STD", "FB-DEP-DEMAND"]
  }
}
```

| 응답에 없는 것 | 이유 |
|--------------|------|
| `accountNo` | PII 1급. **`accountId` 만 싣는다**(F-018 · NFR-005) |
| `totalBalance` 류 합산 필드 | 예금은 맡긴 돈, 대출은 갚을 돈이다. **합산 필드를 애초에 만들지 않는다**(F-005) |

| 필드 | 이유 |
|------|------|
| `interestRateBasis: "contracted"` | 고시 금리(`posted`)와 섞이는 것을 **필드 수준에서** 막는다(F-027 · PRD R-5) |
| `productCodes` | 2단 질의 1단의 산출물. **정상 상태만 · 중복 제거.** 완제 계좌 코드가 섞이면 C005에서 대출 약관이 다시 끌려온다(F-007) |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 401 | `UNAUTHORIZED` | 세션 없음 |
| 403 | `OWNERSHIP_DENIED` | `customerId` · `accountNo` 쿼리를 보냈다 (**차단 로그 1건**) |
| 503 | `KILLSWITCH_ON` | 킬 스위치 ON |

> **결과 0건은 에러가 아니다** — `items: []` · `total: 0`. "해당 계좌가 없습니다"는 응답 문구이고,
> **다른 고객 데이터나 예시 숫자로 대체하지 않는다**(F-005).

---

### API-011. 내 대출 현황 조회

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/me/loans` · 인증 고객 · 구현 증분 **3** |
| Request | `status` (기본 `정상` — **완제 포함 시 `all` 을 명시해야 한다**) |

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "items": [
      { "loanId": "L001", "accountId": "A004", "status": "정상",
        "principal": 30000000, "balance": 24500000,
        "rateType": "변동",
        "rate": { "applied": "5.10", "baseRateCode": "COFIX-NEW", "baseRateApplied": "3.20",
                  "spread": "2.40", "preferential": "0.50", "basis": "contracted",
                  "asOf": "2026-09-16T15:00:00+09:00" },
        "resetCycleMonths": 6, "nextResetOn": "2027-03-16",
        "repaymentMethod": "원리금균등", "paymentDay": 15,
        "overdue": { "since": "2026-11-15", "days": 25, "amount": 142000, "asOfDate": "2026-12-10" } }
    ],
    "total": 1
  }
}
```

| 필드 | 왜 이 형태인가 |
|------|--------------|
| `rate.baseRateApplied` + `rate.asOf` | **마지막 변동일에 공시돼 있던** 기준금리다. 현재 `rates` 스냅샷으로 다시 계산하면 **틀린다** |
| `overdue.days` + `overdue.asOfDate` | 연체 일수는 저장값이 아니라 **기준일로 계산한 시변 값**이다. 기준일을 함께 주지 않으면 LLM이 오늘 날짜를 지어낸다(NFR-012 · G-A6) |
| `nextResetOn` 은 주되 **다음 금리는 주지 않는다** | 다음 변동일의 금리는 그때의 기준금리로 정해진다. 값을 내면 **금리 전망 단정**이다(REG-035 · INT-018) |

**에러 Response** — 401 `UNAUTHORIZED` · 403 `OWNERSHIP_DENIED` · 503 `KILLSWITCH_ON` (API-010과 동일)

---

### API-012. 내 거래 내역 조회

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/me/transactions` · 인증 고객 · 구현 증분 **3** |
| Request | `accountId`(선택 · **주체 소유 검증**) · `from` · `to`(기본 최근 1개월) · `txnType` · `limit`(기본 20) · `cursor` |
| Response | `items[]` = `{ txnId, accountId, txnType, channel, counterpartyBank, amount, fee, status, txnAt, memo }` · `total` |
| 응답에 없는 것 | **거래 상대방 성명 · 계좌번호** — 필드를 두지 않는다 (REG-004 · NFR-008). `counterpartyBank` 는 `당행` · `타행` 2값뿐이며 **수수료 판정용**이다 |
| 예외 | `accountId` 가 주체 소유가 아니면 **403 `OWNERSHIP_DENIED` + 차단 로그.** 빈손 반환으로 조용히 넘기지 않는다 — 조작 시도는 기록 대상이다 |
| 주의 | `memo` 는 자유 텍스트다. **마스킹 적용 대상**에 포함한다(F-017) |

---

### API-013. 고시 금리 · 기준금리 조회

| 항목 | 내용 |
|------|------|
| Method | GET |
| URL | `/rates` |
| 설명 | 모의 고시 금리와 COFIX 3종을 조회한다. **`asOf` 없이 숫자를 내지 않는다** |
| 구현 증분 | **3** |
| 인증 | 없음 — 공개 정보다. **P-04 2.2절에서 4급으로 판정된 호출**(REG-010-R) |

**Request**

| 파라미터 | 타입 | 필수 | 설명 |
|----------|------|------|------|
| `category` | string | 선택 | `예금금리` · `대출기준금리` |
| `rateCode` | string | 선택 | 예 `COFIX-NEW` |
| `termMonths` | integer | 선택 | 예금 계약기간(개월) |

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "items": [
      { "rateCode": "FB-DEP-12M", "rateName": "퍼스트 정기예금 12개월", "category": "예금금리",
        "termMonths": 12, "value": "3.30", "unit": "연 %", "change": "-0.05",
        "basis": "posted", "asOf": "2026-12-10T09:00:00+09:00", "source": "모의 금리" },
      { "rateCode": "COFIX-NEW", "rateName": "COFIX 신규취급액", "category": "대출기준금리",
        "termMonths": null, "value": "3.20", "unit": "연 %", "change": "0.03",
        "basis": "posted", "asOf": "2026-11-16T15:00:00+09:00", "source": "모의 금리" }
    ],
    "total": 2,
    "notFound": [ { "rateCode": null, "termMonths": 36, "unavailableReason": "스냅샷에 없는 계약기간" } ]
  }
}
```

| 계약 | 이유 |
|------|------|
| `asOf` 가 **항목마다** 있다 | 예금금리(매 영업일)와 COFIX(월 1회)의 기준시각이 **다르다.** 루트로 올리면 한쪽이 틀린 숫자에 붙는다(REG-037 · P-04 3.1절) |
| `notFound[]` 를 **별도 배열로** 돌려준다 | 없는 값(36개월)을 `items` 에 `null` 로 섞으면 **LLM이 인접 값으로 추정한다.** 없음을 명시적 사실로 만든다(G-A6 방향 ② · 인수 시나리오 #20) |
| `basis: "posted"` 고정 | 이 엔드포인트는 **신규 가입 기준**만 낸다. 내 약정이율은 API-010이다 |
| 환율 · 금 시세 | **엔드포인트가 없다.** 툴이 없는 주제이므로 분류 단계에서 `oos` 다(INT-027). 여기에 404로 받아 두면 "조회 가능한 주제"로 보인다 |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 422 | `VALIDATION_ERROR` | `termMonths` 가 정수가 아니다 |
| 503 | `KILLSWITCH_ON` | 킬 스위치 ON |

---

### API-014. 상품 목록 (정렬 기준 공개)

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/products` · 인증 없음 · 구현 증분 **3** |
| Request | `type`(`정기예금` · `정기적금` · `신용대출`) · `sort`(기본 `termMonths:asc`) |
| Response | `items[]` = `{ productCode, productName, type, termMonths, baseRate{value,asOf,source}, docCode }` · `total` · **`sortBy`(적용된 정렬 기준)** · `notices[]`(T-03) |
| 계약 | **`sortBy` 를 응답에 싣는다.** 기준 없이 정렬된 1위는 추천과 구분되지 않는다(F-025 인수 기준) |
| 금지 필드 | `recommended` · `best` · `rank` 류. **순위는 추천으로 읽힌다**(REG-031 · REG-033) |

---

### API-015. 상품 2건 비교

| 항목 | 내용 |
|------|------|
| Method | GET |
| URL | `/products/compare` |
| 설명 | 금리(우대조건 포함) · 가입기간 · 우대금리 달성조건율 **3종**을 2건 대조한다 |
| 구현 증분 | **3** — **D-07의 신설 테이블(P-03 미결 R-8)이 전제다.** 미처리면 이 엔드포인트는 성립하지 않는다 |
| 인증 | 없음 |

**Request**

| 파라미터 | 타입 | 필수 | 설명 |
|----------|------|------|------|
| `codes` | string (CSV) | 필수 | **정확히 2건.** 1건 · 3건 이상은 422 |

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "items": [
      { "productCode": "FB-DEP-12M", "productName": "퍼스트 정기예금 12개월", "termMonths": 12,
        "baseRate": { "value": "3.30", "unit": "연 %", "asOf": "2026-12-10T09:00:00+09:00" },
        "maxRate":  { "value": "3.80", "unit": "연 %", "asOf": "2026-12-10T09:00:00+09:00" },
        "preferentialTerms": [
          { "text": "급여 이체 실적 3개월 이상", "bonus": "0.30", "unit": "%p" },
          { "text": "비대면 가입", "bonus": "0.20", "unit": "%p" }
        ],
        "achievementRate": { "value": "78.4", "unit": "%", "numerator": 1842, "denominator": 2349,
                             "quarter": "2026Q3", "asOf": "2026-10-15T09:00:00+09:00" } }
    ],
    "sortBy": "requested",
    "notices": [ { "code": "REG-023", "text": "상품 가입 권유가 아니며, ..." } ]
  }
}
```

| 계약 | 이유 |
|------|------|
| **2건 상한** | 3건 이상은 순위표가 되고, **순위표는 추천으로 읽힌다**(P-03 2.3.1절). 화면 제약이 아니라 규제 제약이다 |
| `achievementRate` 에 **분모 · 분자 · 기준 분기 동반** | 비율만 내면 **"당신도 78%"로 읽히고 금소법 단정적 판단**이 된다. 과거 실적임을 숫자 구성으로 드러낸다 |
| 공시 전이면 `value: null` + `unavailableReason: "공시 전"` | **0%로 적지 않는다.** 시변 값이므로 G-A6 대상이다 |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 422 | `VALIDATION_ERROR` | `codes` 가 2건이 아니다 — `field: "codes"` · 메시지에 **후보를 함께 싣는다**(되묻기 재료) |
| 404 | `NOT_FOUND` | 없는 상품 코드 |

> **422를 `oos` 로 처리하지 않는다.** 상한 초과는 거절이 아니라 **되묻기**다 — 거절하면 과잉 에스컬레이션이다(P-03 2.3.1절).
> `/chat` 경로에서는 이 422를 받아 **F-014 되묻기 응답**으로 바꾼다.

---

### API-016. 계산 엔진

| 항목 | 내용 |
|------|------|
| Method | POST |
| URL | `/calc` |
| 설명 | 이자 · 만기 수령액 · 중도해지이율 · 중도상환수수료 · 연체 일수 · 경과 기간을 **순수 함수로** 계산한다 |
| 구현 증분 | **3** |
| 인증 | 없음 — 입력값만으로 계산한다. **개인 데이터를 이 엔드포인트가 조회하지 않는다**(P-04 툴 단위 판정이 갈린다) |

**Request**

| 파라미터 | 타입 | 필수 | 설명 |
|----------|------|------|------|
| `kind` | string | 필수 | `deposit_interest` · `early_termination_rate` · `prepayment_fee` · `overdue_days` · `elapsed_term` · `reverse_monthly` |
| `inputs` | object | 필수 | `kind` 별 입력. 금액은 정수(원) · 이율은 문자열 소수 |
| `asOfDate` | string | 필수 | **기준일을 인자로 받는다.** 서버가 시스템 시각을 읽지 않는다(F-026) |

**Response (200 OK)**

```json
{
  "status": "success",
  "data": {
    "kind": "early_termination_rate",
    "result": { "value": "1.80", "unit": "연 %" },
    "inputs": { "contractedRate": "3.60", "openedAt": "2025-03-14", "asOfDate": "2026-12-10" },
    "formula": "경과 21개월 → 12개월 이상 구간 → 약정이율 3.60% x 50% = 1.80%",
    "citations": [ { "docCode": "FB-DEPOSIT-2026", "docName": "예금거래약관", "article": "제10조", "effectiveDate": "2026-07-01" } ],
    "asOfDate": "2026-12-10"
  }
}
```

| 계약 | 이유 |
|------|------|
| `asOfDate` **필수** | 빠지면 평가가 재현되지 않고 기준일 고정(2026-12-10)이 깨진다. **기본값을 서버 시각으로 두지 않는다** |
| `formula` 필수 반환 | 계산 결과는 **근거 집합의 일부다**(F-021). 식 없이 숫자만 내면 팩트체크가 근거를 찾지 못한다 |
| 금액 정수 · 이율 문자열 | 역산 오차 **1원 이내**(NFR-011)를 계약 수준에서 보장한다 |

**에러 Response**

| 상태 코드 | 에러 코드 | 조건 |
|-----------|-----------|------|
| 422 | `VALIDATION_ERROR` | `asOfDate` 누락 · `inputs` 키 불일치 · 구간 경계값 위반. **`field` 를 반드시 채운다** |
| 400 | `BAD_REQUEST` | 알 수 없는 `kind` |

---

### API-017. 응답 피드백 수집

| 항목 | 내용 |
|------|------|
| Method · URL | POST `/feedback` · 인증 고객 · 구현 증분 **3** |
| Request | `{ turnId, helpful, reasonCode, comment }` — `helpful` 은 boolean |
| Response | `201` · `{ feedbackId, maskedCommentApplied: true }` |
| 계약 | `comment` 는 **마스킹 후 저장한다.** 피드백 칸은 PII 유입 경로로 자주 빠뜨린다(F-015) |
| 예외 | `turnId` 가 주체의 턴이 아니면 **403 `OWNERSHIP_DENIED`**. 저장 실패를 2xx로 삼키지 않는다 — 사용자는 남겼다고 믿고 데이터는 없다 |

---

### API-018. 상담원 이관

| 항목 | 내용 |
|------|------|
| Method · URL | POST `/handoff` · 인증 고객 · 구현 증분 **3** |
| 설명 | 사람에게 넘긴다. **사유와 대화 요약을 함께** 남긴다. 실제 연결 수단은 모의다 |
| Request | `{ sessionId, reasonCode }` — `reasonCode` ∈ `refused` · `out_of_scope` · `search_miss` · `user_request` |
| Response | `201` · `{ handoffId, reasonCode, summary, contact: { channel, hours }, createdAt }` |
| 계약 | `summary` 는 **서버가 생성한다.** 클라이언트가 보내지 않는다 — 보내게 하면 요약 마스킹을 클라이언트가 책임지게 된다 |
| 계약 | `summary` 에 계좌번호 · 주민번호 원문을 넣지 않는다. **요약 생성 결과에도 마스킹을 적용한다**(F-016) |
| 계약 | **킬 스위치 ON에도 동작한다**(2.2절). 막히면 사용자에게 다음 행동이 없다 |
| 예외 | 사유 없이 호출 → 422. 운영 사고 분석에서 이관 사유 분포(F-028)가 비어 버린다 |

---

### API-019. 킬 스위치 상태 조회

| 항목 | 내용 |
|------|------|
| Method · URL | GET `/flags` · 인증 고객 · 구현 증분 **3** |
| Response | `{ killswitch: false, readAt: "2026-12-11T10:20:00+09:00", propagationTargetMs: 0 }` |
| 계약 | **`readAt` 을 함께 낸다.** 화면은 ON인데 실제는 OFF인 캐시 상태를 구분하기 위해서다(F-030) |
| 계약 | `propagationTargetMs` 는 D-03 6절(v1.2)이 확정하는 **목표 지연**을 그대로 싣는다. 값이 비면 "즉시 반영"이라는 검증 불가 주장이 남는다 |
| 주의 | **F-022(읽기)와 API-024(쓰기)는 같은 플래그다.** 다른 저장소를 쓰면 콘솔에서는 켜졌는데 에이전트가 계속 답한다 |

---

### API-020 ~ API-025. 운영 콘솔

| API-ID | Method · URL | 설명 | 핵심 계약 |
|--------|--------------|------|----------|
| API-020 | POST `/admin/session` | 관리자 인증 (SCR-101) | `fb_admin` 쿠키 발급. **고객 세션 쿠키로 `/admin/*` 접근 시 403.** 자격 증명은 환경변수 · 시크릿에서만 읽는다(NFR-009) |
| API-021 | GET `/admin/metrics` | 운영 모니터링 집계 (SCR-102) | `from` · `to` · `groupBy` ∈ `route` · `fallbackType` · `handoffReason` · `blockType`. **전체 평균만 내는 응답을 만들지 않는다** — 경로별 분해가 필수다. `ingestionHealthy` 필드로 **로그 적재 중단과 지표 0을 구분한다**(F-028) |
| API-022 | GET `/admin/sessions` | 대화 이력 목록 (SCR-103) | 필터 `route` ∈ 6종 + **`unclassified`**(P-03 3.2절). 접근 자체가 **감사 로그 1건**이다 |
| API-023 | GET `/admin/sessions/{sessionId}` | 턴 상세 (SCR-103) | 턴마다 `route` · `intentId` · `confidence` · `citations` · `toolCalls` · `blocked` · `fallback` 을 **함께** 낸다. 응답만 보이면 왜 그 답이 나왔는지 알 수 없다. 발화는 **마스킹본**이다 |
| API-024 | PUT `/admin/flags/killswitch` | 킬 스위치 조작 (SCR-104) | `{ enabled, reason }` — **`reason` 필수**. 응답에 `changedAt` · `changedBy` · `previous` · `source`(`manual` · `auto_budget`). **자동 ON과 수동 OFF의 우선순위는 D-12**(P-02 미결 F-9)가 정하고, `source` 로 드러낸다 |
| API-025 | GET `/admin/audit-logs` | 감사 로그 조회 | 필터 `eventType` ∈ `query` · `block_ownership` · `block_phrase` · `block_number` · `mask` · `handoff` · `limit_reached` · `admin_access` · `flag_change`. 응답에 **`countReconciliation`**(조회 건수 ↔ 로그 건수 대조 결과)를 싣는다 — 일치가 REQ-023 인수 기준이다 |

> **콘솔 API는 전부 관리자 인증 뒤에 둔다.** 고객 세션으로 열리면 **경로 · 신뢰도 · 근거가 고객 화면에 노출**되고,
> F-002가 정한 "경로는 화면에 노출하지 않는다"가 API 수준에서 깨진다.

---

### API-026 ~ API-030. 선택 범위 (P2)

**Must가 끝나지 않으면 착수하지 않는다**(P-01 미결 P-7).

| API-ID | Method · URL | 기능 | Request | Response | 핵심 계약 |
|--------|--------------|------|---------|----------|----------|
| API-026 | GET `/me/history` | F-033 | `from` · `to` · `cursor` | 세션 목록 · 상세 | **본인 세션만** — 세션 조회에도 소유권 검증이 필요하다(F-001) |
| API-027 | GET `/rates/trend` | F-034 | `rateCode` · `from` · `to` | `points[]` = `{ date, value, asOf }` + `collectedAsOf` | **예측 필드를 두지 않는다**(`forecast` · `trend` 금지 — REG-035). 수집 기준일 표기 필수 |
| API-028 | POST `/saved` | F-035 | `{ turnId, title }` | `201` · `{ savedId, shareUrl }` | **공유 링크에 개인 데이터를 싣지 않는다.** 개인 조회 응답은 `shareUrl: null` |
| API-029 | GET `/saved` | F-035 | `cursor` | `items[]` | 본인 저장분만 |
| API-030 | POST `/admin/eval/runs` | F-036 | `{ datasetId, note }` | `202` · `{ runId, status }` | 결과에 **측정 도구 자기 검증 결과**(정상 · 알려진 실패 양방향 판정)가 없으면 **그 실행을 미통과로 표기한다**(G-A0 · NFR-019) |

---

## 5. 전수 대조

### 5.1 기능 ↔ API (P-02 42건 전건)

| F-ID | API | F-ID | API | F-ID | API |
|------|-----|------|-----|------|-----|
| F-001 | API-003 · 전 `/me/*` | F-015 | API-017 | F-029 | API-022 · 023 |
| F-002 | API-002 (내부 단계) | F-016 | API-018 | F-030 | API-024 |
| F-003 | API-004 · 005 | F-017 | **전 엔드포인트 공통** | F-031 | 해당 없음 (화면) |
| F-004 | API-007 | F-018 | **전 응답 공통(필드 금지)** | F-032 | **전 엔드포인트 공통** · 429 · `fallback` |
| F-005 | API-010 · 011 · 012 | F-019 | API-002 `delta` 세그먼트 검사 | F-033 | API-026 (P2) |
| F-006 | API-008 · 009 | F-020 | API-002 `notice` · API-014 · 015 | F-034 | API-027 (P2) |
| F-007 | API-010 `productCodes` + API-008 `product` | F-021 | API-002 `value` · API-016 `formula` | F-035 | API-028 · 029 (P2) |
| F-008 | API-002 (`compound` 경로) | F-022 | API-019 · 2.2절 | F-036 | API-030 (P2) |
| F-009 | API-002 (SSE) | F-023 | API-025 | F-037 ~ F-042 | **없음 — 2단계 이연** |
| F-010 | API-002 `citation` · API-009 | F-024 | **진입 공통**(전용 엔드포인트 없음) | | |
| F-011 | `asOf` 동반 규약(1.3절) · API-013 `notFound` | F-025 | API-014 · 015 | | |
| F-012 | API-002 `followups` | F-026 | API-016 | | |
| F-013 | API-002 `fallback` | F-027 | API-013 | | |
| F-014 | API-002 · API-015 422 | F-028 | API-021 | | |

**공란 없음.** 1단계 36건 중 엔드포인트가 없는 5건(F-017 · F-018 · F-024 · F-031 · F-032)은 **전 경로 공통 · 전역 · 화면**이며,
엔드포인트를 만들면 **그것을 안 타는 경로가 생긴다**(3절 주석).

### 5.2 화면 ↔ API (P-05 16종 전건)

| 화면 | API | 화면 | API |
|------|-----|------|-----|
| SCR-001 | API-006 · 003 | SCR-009 (P2) | API-026 |
| SCR-002 | API-007 · 002 | SCR-010 (P2) | API-028 · 029 |
| SCR-003 | API-002 · 004 · 010 ~ 013 · 017 · 019 | SCR-101 | API-020 |
| SCR-003-P | API-005 | SCR-102 | API-021 · 025 |
| SCR-004 | API-009 | SCR-103 | API-022 · 023 · 025 |
| SCR-005 | API-018 | SCR-104 | API-024 · 019 |
| SCR-006 | API-014 · 015 | SCR-105 | API-008 |
| SCR-007 | API-016 | SCR-106 (P2) | API-030 |
| SCR-008 (P2) | API-013 · 027 | | |

### 5.3 처리 경로 ↔ API (P-03 6종)

| 경로 | `/chat` 안에서 호출하는 API | 툴 호출 수 | 출구에서 반드시 붙는 것 |
|------|---------------------------|-----------|---------------------|
| `faq` | 없음 | **0** | — (인사에 숫자가 있으면 전부 지어낸 것이다) |
| `rag` | API-008 (검색) | 0 | `citation` |
| `db` | API-010 ~ 013 · 014 · 015 | 1 ~ 2 | `value` + `asOf` · (상품 · 금리면) `notice` REG-023 |
| `compound` | API-010 → API-008 → API-016 | 2 ~ 3 | `citation` + `value` + `notice` |
| `refuse` | 없음 (대체 정보 필요 시 API-014 1회) | 0 ~ 1 | **`notice` REG-023 필수** · `fallback.type = "refused"` · `handoff: true` |
| `oos` | 없음 | 0 | `fallback.type = "out_of_scope"` · **숫자 0건** · 고지 미부착 |

> **`oos` 에 고지를 붙이지 않는 이유**는 P-03 3.1절에 있다 — 붙이면 `refuse` 와 `oos` 의 구분이 화면에서 사라진다.

### 5.4 외부 LLM 전송 판정 ↔ 엔드포인트 (P-04 2.2절)

| 엔드포인트 | 반환 데이터 등급 | 외부 LLM 전송 | 근거 |
|-----------|----------------|-------------|------|
| API-013 `/rates` · API-014 `/products` · API-015 `/products/compare` | **4급**(공개) | **허용** | REG-010-R |
| API-009 `/sources/*` | 공시 문서 | **허용** | REG-011 |
| API-010 · 011 | **2급** | **조건부** — 네 조건 충족 서비스 · 마스킹 후 | REG-010 · 정보보호정책 제3조 |
| API-012 `/me/transactions` | **2급 + 제3자 위험** | **조건부 + 제3자 필드 제외** | REG-004 |
| API-016 `/calc` | 입력값 종속 — **개인 조건과 결합한 산출 결과는 2급** | 호출자 기준으로 판정 | 제2조 제4항 |

> **엔드포인트 단위로 적어 둔 이유**: 전송 가부는 경로가 아니라 **데이터 등급**으로 갈린다(P-04 2.2절).
> 한 엔드포인트가 4급과 2급을 함께 반환하면 **그 지점부터 판정이 불가능해진다** — 0절의 분리 기준 2가 그래서 있다.

---

## 6. 미결 사항

| ID | 내용 | 판정 주체 | 기한 |
|----|------|----------|------|
| **A-1** | `delta` 세그먼트 경계와 출구 검사 시점 — 문장 단위인가 토큰 N개인가. 차단 판정이 송출보다 먼저 끝나는 구조 | **D-12**(P-02 미결 F-8) | 증분 3 |
| **A-2** | 세션 토큰의 저장 · 서명 방식, 만료 시간 | **D-03 v1.0** | 증분 1 |
| **A-3** | 관리자 인증의 자격 증명 보관 위치(환경변수 · 시크릿) · 다중 관리자 지원 여부 | **D-03 v1.0** | 증분 1 |
| **A-4** | `propagationTargetMs` 목표값 · 폭주 방어 3종 수치 | **D-12 · D-03 6절**(P-02 미결 F-7) | 증분 3 |
| **A-5** | API-015의 전제인 우대조건 · 가산폭 · 최고금리 · 분기 달성조건율 **테이블 신설**. 미처리면 **INT-029 · API-015 미성립** | **D-07**(P-03 미결 R-8) | 증분 2 |
| **A-6** | `POST /chat` 의 멱등 처리 범위 — `clientTurnId` 재전송 시 기존 스트림 재생인가 거절인가 | **D-12** | 증분 3 |
| **A-7** | 커넥션 풀러 모드에서 체크포인터의 prepared statement 미지원 문제가 API-004 응답에 주는 영향 | **D-03 v1.1 · M-04** | 증분 2 |
| **A-8** | API-021 집계의 사전 집계 여부(실시간 질의 / 배치) — 무료 티어 지연 실측 후 | **D-03 v1.1** | 증분 2 |

---

## 7. 변경 이력

| 버전 | 일자 | 변경 내용 |
|------|------|----------|
| v1.0.1 | 2026-12-15 | 2.3절 SSE 이벤트에 **`clarify` `{ options }`** 추가(사용자 지시 — 되묻기를 칩으로 · 답변블록 AB-M1 중 되묻기 선택지 부분). 증분 3 이벤트를 [SKIP] 선행. 기존 이벤트의 뜻은 바꾸지 않았다 |
| v1.0 | 2026-12-11 | 최초 작성. P-02 기능명세서 42건 · P-03 경로 6종 · 인텐트 29건 · P-04 규제 요건 · P-05 화면 16종 기반. 엔드포인트 **30건** 확정(증분 1 7 · 증분 2 3 · 증분 3 15 · P2 5). 1.1절 **인증 — 식별자를 본문으로 받지 않는다**(템플릿 기본값 Bearer JWT 기각 · HttpOnly 쿠키 확정 · 계약 수준 금지 3종). 1.3절 `asOf` 동반 의무. 2.1절 **타인 데이터 요청의 404 / 403 / 200+refuse 3계층 구분**. 2.2절 **킬 스위치 ON의 엔드포인트별 응답 차이**. 2.3절 SSE 이벤트 9종(`meta` 에 `route` 미포함). 5절 전수 대조 4종(기능 42 · 화면 16 · 경로 6 · 외부 전송 판정). 미결 8건 |

> **프레임워크 프롬프트 폴더(`100.LLM-Agent-Framework-0.1/`)가 현재 프로젝트에 없다.** 본 문서는 템플릿 머리말과
> CLAUDE.md 규칙 · 선행 산출물(P-02 · P-03 · P-04 · P-05)만을 근거로 작성했다. 폴더를 복원하면
> phase3 D-02 절과 대조해 누락을 보완한다.
