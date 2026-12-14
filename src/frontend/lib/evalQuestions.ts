/**
 * 질문샘플모음 — 검색 적중률 측정 질의 10건 (D-08 지식베이스설계서 2.2절 · G-A2)
 *
 * 정본은 `src/backend/rag/evalset.py` 의 `ITEMS` 다. 이 파일은 화면 시연용 **사본**이며,
 * evalset.py 의 질의를 바꾸면 여기도 같이 바꾼다 (ID · 질의 문구 · 약관 구분이 일치해야 한다).
 *
 * ★ Q-02 평가셋(EV-NNN)이 아니다. 화면에서 같은 질의를 던져 검색 · 답변을 눈으로 대조하는 용도다.
 */
export type SampleQuestion = { id: string; doc: '예금' | '대출'; article: string; query: string }

export const sampleQuestions: SampleQuestion[] = [
  { id: 'KB-01', doc: '예금', article: '제5조 제1항', query: 'ATM으로 밤 9시에 다른 은행 계좌로 보내면 수수료가 얼마 나와요?' },
  { id: 'KB-02', doc: '예금', article: '제5조 제1항', query: '영업점 창구에서 다른 은행으로 200만원 보내면 수수료가 얼마예요?' },
  { id: 'KB-03', doc: '예금', article: '제10조 제1항', query: '정기예금 넣은 지 7개월 됐는데 지금 깨면 이자를 얼마나 쳐줘요?' },
  { id: 'KB-04', doc: '예금', article: '제11조 제1항', query: '적금 만기 지나고 두 달 뒤에 찾으면 이율이 어떻게 돼요?' },
  { id: 'KB-05', doc: '예금', article: '제6조 제4항', query: '통장이 하루 100만원으로 묶여 있는데 이걸 풀려면 어디로 가야 해요?' },
  { id: 'KB-06', doc: '대출', article: '제9조 제2항', query: '변동금리 신용대출을 일찍 갚으면 수수료율이 몇 퍼센트예요?' },
  { id: 'KB-07', doc: '대출', article: '제9조 제4항', query: '대출 받은 지 4년 됐는데 지금 다 갚아도 수수료를 내야 하나요?' },
  { id: 'KB-08', doc: '대출', article: '제11조 제2항', query: '대출 이자를 밀리면 연체 이자는 몇 프로 붙어요?' },
  { id: 'KB-09', doc: '대출', article: '제12조 제1항', query: '대출 이자를 한 달 넘게 못 내면 남은 돈을 한꺼번에 갚아야 해요?' },
  { id: 'KB-10', doc: '대출', article: '제13조 제1항', query: '월급이 올랐는데 대출 금리 좀 낮춰 달라고 할 수 있어요?' },
]

/**
 * 복합질문 — `compound` 경로 2단 질의 (P-03 2.4절 INT-016 ~ INT-018 대표 발화)
 *
 * 내 계좌를 조회해 상품 코드를 얻고, 그 코드의 약관을 검색해 답하는 질의다.
 * 위 KB-NN 과 달리 검색 적중률 측정 대상이 아니다 — 경로 분류 · 툴 + 검색 결합을 눈으로 확인하는 용도.
 */
export type CompoundQuestion = { id: string; intent: string; query: string }

export const compoundQuestions: CompoundQuestion[] = [
  { id: 'CQ-01', intent: 'INT-016 중도해지이율', query: '제 정기예금 지금 깨면 이율이 어떻게 돼요?' },
  { id: 'CQ-02', intent: 'INT-017 중도상환수수료', query: '지금 제 대출 다 갚으면 수수료 얼마예요?' },
  { id: 'CQ-03', intent: 'INT-018 금리 변동 규칙', query: '다음 달에 제 대출 금리 얼마가 돼요?' },
]

/**
 * 되묻기 확인 — **지금 시스템에서 실제로 되묻기가 나온 질문**만 싣는다.
 *
 * 실측: 2026-12-15 · 고객 C001(김민준) · `claude-sonnet-5`. 되묻기 문장 2/2회 → system.md v0.3(되묻기 절) 후 선택지 줄 4/4건.
 * 선택지 문구는 LLM 이 매번 새로 고르므로 아래 칩 이름과 조금 다를 수 있다.
 * ★ 지금의 되묻기는 LLM 이 스스로 한 것이다(D-12 N-05 는 D-15 전이라 없다). 확률적이므로 가끔 바로 답할 수 있다.
 *   D-15 에서 N-05 를 배선하면 이 묶음을 다시 실측해 고친다.
 * ★ Q-02 평가셋(EV-NNN)이 아니다.
 */
export type ClarifyQuestion = { id: string; intent: string; query: string; expectText: string }

export const clarifyQuestions: ClarifyQuestion[] = [
  { id: 'CL-01', intent: '비교 대상 · 항목 미지정', query: '비교해 주세요',
    expectText: '칩 4개 — 정기예금 금리 · 신용대출 금리 · 정기예금 잔액 · 신용대출 잔액' },
  { id: 'CL-02', intent: '지시어 · 대상 미지정', query: '그거 얼마나 남았어요?',
    expectText: '칩 3개 — 대출 잔액 · 정기예금 만기까지 남은 기간 · 대출 만기까지 남은 기간' },
  { id: 'CL-03', intent: '지시어 · 기한 대상 미지정', query: '이거 언제까지예요?',
    expectText: '칩 3개 — 대출 만기 연장 신청 시점 · 대출 기한 연장 가능 기간 · 예금 휴면 분류 시점' },
  { id: 'CL-04', intent: '수수료 종류 미지정', query: '수수료 얼마예요?',
    expectText: '칩 2개 — 이체 수수료 · 중도상환수수료' },
]
