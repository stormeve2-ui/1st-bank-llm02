# 프론트엔드 (D-05)

Next.js 15 (App Router) + TypeScript + Tailwind CSS 4 — 스택의 정본은 [D-03 시스템정의서](../../03.구현문서/시스템정의서.md) 1절이다.
화면 명세의 정본은 [P-06 화면설계서](../../02.기획문서/화면설계서.md), API 계약의 정본은 [D-02 API스펙](../../03.구현문서/API스펙.md)이다.

디자인 원본은 `../design_src/` (Figma Make · Vite) 이며 **읽기 전용 참조**다. 이 폴더가 제품 코드다.

## 기동

```bash
cd src/frontend
npm install
npm run dev          # http://localhost:3000
```

`AGENT_BASE_URL`(기본 `http://localhost:8000`)만 쓴다. `.env.local.example` 참조.
**`NEXT_PUBLIC_` 접두어를 어떤 변수에도 붙이지 않는다** — 붙는 순간 클라이언트 번들에 들어간다(NFR-009).

## 구조

```
app/
  page.tsx                     SCR-000 은행 홈 (진입 화면 · 루트 라우트는 하나다)
  select/                      SCR-001 고객 선택 (API-006 · API-003)
  handoff/ · source/[doc]/[art]/   SCR-005 · SCR-004 딥링크
  products/ · simulate/        SCR-006 · SCR-007
  admin/[[...section]]/        SCR-101 ~ 105 운영 콘솔
  [...path]/                   SCR-200 ~ 210 호스트 뱅킹 메뉴 (메뉴 83건)
  api/[...path]/route.ts       ★ 에이전트 서버 프록시 — 로직 금지 · SSE 패스스루
components/
  HostApp.tsx                  호스트 셸 + 런처 + 패널 배치 (URL 하나로 화면 상태가 정해진다)
  host/                        Home · BankPages · Console
  panel/Assistant.tsx          GL-08 패널 · 패널 뷰 4종
  chat/ReplyText.tsx           숫자 + 기준시각 묶음 표시 (REG-037 · G-A6)
lib/
  chat.ts                      SSE 수신 · 대화 타입 (D-02 2.3절 이벤트 9종)
  banking.ts · menus.ts        호스트 표시 픽스처 — 증분 3에 `/api/host/*` 로 교체
```

## 지키는 선 3가지

1. **답변 본문 · 출처 · 고지 · 후속 질문은 서버 SSE 로만 그린다.** 화면이 답을 만들거나 보정하지 않는다 —
   그래야 환각 · 폴백 · 고지 누락이 화면에서 그대로 보인다.
2. **프록시에 로직을 두지 않는다.** 쿠키 전달 · 스트림 패스스루 두 가지뿐이며 LLM 키를 읽지 않는다(D-03 3.2절 R-5).
   응답 버퍼링 · 압축은 끈다 — 켜져 있으면 서버는 3초 안에 첫 토큰을 보냈는데 화면에는 한꺼번에 뜬다.
3. **고객 목록(SCR-001)은 코드 상수로 대체하지 않는다.** API-006 을 부른다 — 상수로 채우면 D-08 DB 연결의 확인 지점이 사라진다.

## 아직 붙지 않은 것 (차례가 오면 붙는다)

| 대상 | 차례 |
|------|------|
| `POST /chat` · `POST /sessions` | **D-06** (증분 1) |
| `citation` 이벤트 · 출처 원문 API-009 | D-09 (증분 2) |
| 호스트 픽스처 → `/api/host/*` · 피드백 API-017 · 이관 API-018 · 킬 스위치 API-019 | 증분 3 |
