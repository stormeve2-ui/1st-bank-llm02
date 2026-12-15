// 상품 상세 화면 픽스처 — HT-4 상품 목록 · 상세형 (P-06 12절 · MN-PRD-01 ~ 08)
//
// 원칙 (banking.ts 머리 주석과 같다)
//  - "화면이 보여 주는 값"만 담는다. 에이전트의 지식 원천이 아니며 D-10 툴 · RAG 코퍼스에 올리지 않는다
//  - 값의 출처는 세 곳뿐이다. 그 밖의 숫자(가입 금액 한도 · 대출 한도 · 가산금리 폭 등)를 지어내지 않는다
//      ① sql/08_catalog_seed.sql      catalog_products · product_benefits · benefit_achievements
//      ② 104.은행시드데이터 04_host_seed  host.deposit_products · host.loan_products · host.wealth_products
//      ③ 약관 2종 (FB-DEPOSIT-2026 v1.2 · FB-LOAN-2026 v2.1)
//  - 기본금리는 복제하지 않는다 — banking.ts depositRates 에서 꺼낸다. 최고금리는 저장하지 않고 유도한다 (D-07 B-4)
//  - 우대조건은 display_order 순으로 나열한다. 가산폭 순 정렬은 "유리한 순"으로 읽힌다 (REG-042)
//  - 달성조건율은 비율만 내지 않는다. 분자 · 분모 · 기준 분기를 함께 낸다 (D-07 4.4절)
//  - "추천" · "인기" · "가입하세요" 표현을 쓰지 않는다 (REG-031 · REG-033)

import { depositRates } from '@/lib/banking'

export type Category = 'deposit' | 'loan' | 'trust' | 'pension' | 'insurance'
export const categoryLabel: Record<Category, string> = { deposit: '예금', loan: '대출', trust: '신탁', pension: '퇴직연금/IRP', insurance: '보험' }
export const categoryPath: Record<Category, string> = { deposit: '/catalog/deposit', loan: '/catalog/loan', trust: '/catalog/trust', pension: '/catalog/pension', insurance: '/catalog/insurance' }

/** [라벨, 값, 약관 출처 키(openAI('source') 로 여는 조항) — 없으면 생략] */
export type Fact = [string, string, string?]
export type Benefit = { text: string; pp: number }
export type Achievement = { quarter: string; numerator: number; denominator: number; asOf: string }
/** 정기예금은 계약기간마다 catalog_products 행이 따로 있다 (FB-DEP-06M · 12M · 24M) */
export type Term = { code: string; months: number; benefits: Benefit[]; achievement?: Achievement }

type Base = { slug: string; category: Category; name: string; tagline: string; tags: string[]; summary: string; notice?: string }
export type DepositProduct = Base & {
  category: 'deposit'; kind: '입출금' | '정기예금' | '정기적금'; terms: Term[]; facts: Fact[]
  /** 우대조건이 아예 없는 상품 — "공시 전"과 구분한다 (D-07 4.5절) */
  noPreferential?: boolean
}
export type LoanProduct = Base & { category: 'loan'; code: string; target: string; rateTypes: string; repayment: string; facts: Fact[] }
export type WealthProduct = Base & { category: 'trust' | 'pension' | 'insurance'; open: boolean; items: string; facts: Fact[] }
export type Product = DepositProduct | LoanProduct | WealthProduct

export const benefitEffective = '2026-09-01'
const achievedAt = '2026-10-15 09:00 · 모의 공시'
const salary = '급여 이체 실적 3개월 이상'
const online = '비대면 채널 가입'

const depositCommon: Fact[] = [
  ['이자 계산', '가입일부터 만기일 전날까지 일할 계산 · 원 미만 절사', 'deposit/9'],
  ['이자 지급', '만기일에 원금과 함께 지급', 'deposit/9'],
  ['세금', '이자에서 관계 법령에 따른 세금을 원천징수', 'deposit/13'],
  ['예금자보호', '「예금자보호법」에 따라 1인당 관계 법령에서 정한 금액까지 보호', 'deposit/14'],
  ['해지 방법', '영업점 또는 모바일뱅킹 (AI 상담으로는 접수하지 않음)', 'deposit/16'],
]

export const products: Product[] = [
  {
    slug: 'demand', category: 'deposit', kind: '입출금', name: '퍼스트뱅크 입출금통장',
    tagline: '기간 제한 없이 언제든 입금 · 출금하는 기본 통장',
    tags: ['수시입출', '온라인 이체 수수료 면제'],
    summary: '기간을 정하지 않고 언제든지 입금과 출금을 할 수 있는 예금입니다. 급여 · 공과금 · 대출 이자 자동이체의 출금 계좌로 씁니다.',
    terms: [], noPreferential: true,
    facts: [
      ['가입 대상', '실명 확인을 거친 개인 (본인 명의)', 'deposit/3'],
      ['가입 기간', '정하지 않음 (수시 입출금)'],
      ['적용 이율', '고시 이율 — 변경되면 변경일부터 적용', 'deposit/8'],
      ['이자 계산 · 지급', '매일 최종 잔액에 일할 계산 · 3 · 6 · 9 · 12월 셋째 금요일 기준 결산 후 다음 날 입금', 'deposit/8'],
      ['이체 수수료', '온라인(인터넷 · 모바일뱅킹) 당행 · 타행 모두 면제', 'deposit/5'],
      ['이체 한도', '온라인 1회 1,000만원 · 1일 5,000만원 범위에서 고객 지정', 'deposit/6'],
      ['한도제한계좌', '금융거래 목적 확인 자료 미제출 시 1일 온라인 100만원 · ATM 100만원 · 영업점 300만원', 'deposit/6'],
      ['예금자보호', '「예금자보호법」에 따라 1인당 관계 법령에서 정한 금액까지 보호', 'deposit/14'],
      ['휴면예금', '최종 거래일부터 5년간 거래가 없으면 휴면예금으로 분류', 'deposit/15'],
    ],
  },
  {
    slug: 'term-deposit', category: 'deposit', kind: '정기예금', name: '퍼스트뱅크 정기예금',
    tagline: '목돈을 정한 기간 동안 맡기고 만기에 원금과 이자를 받는 예금',
    tags: ['6 · 12 · 24개월', '약정이율 만기까지 고정', '우대조건 2종'],
    summary: '일정한 금액을 계약기간 동안 맡기고 만기일에 원금과 이자를 받는 예금입니다. 가입일에 고시된 이율이 약정이율이 되어 만기일까지 바뀌지 않습니다.',
    terms: [
      { code: 'FB-DEP-06M', months: 6, benefits: [{ text: salary, pp: 0.20 }, { text: online, pp: 0.20 }], achievement: { quarter: '2026Q3', numerator: 612, denominator: 1180, asOf: achievedAt } },
      { code: 'FB-DEP-12M', months: 12, benefits: [{ text: salary, pp: 0.30 }, { text: online, pp: 0.20 }], achievement: { quarter: '2026Q3', numerator: 1842, denominator: 2349, asOf: achievedAt } },
      // 24개월 달성조건율은 공시 전이다 — 행이 없는 것이 정상 (08_catalog_seed.sql 빈 상태 2건)
      { code: 'FB-DEP-24M', months: 24, benefits: [{ text: salary, pp: 0.30 }, { text: online, pp: 0.20 }] },
    ],
    facts: [
      ['가입 대상', '실명 확인을 거친 개인 (본인 명의)', 'deposit/3'],
      ['계약 기간', '6개월 · 12개월 · 24개월'],
      ['약정이율', '가입일에 고시된 이율 — 가입 후 고시 이율이 바뀌어도 만기일까지 그대로', 'deposit/9'],
      ...depositCommon,
      ['자동 재예치', '가입 시 신청하면 만기일에 같은 기간으로 재예치 — 이율은 재예치일 고시 이율', 'deposit/11'],
    ],
  },
  {
    slug: 'saving', category: 'deposit', kind: '정기적금', name: '퍼스트뱅크 정기적금',
    tagline: '매월 정한 날 정한 금액을 납입해 목돈을 만드는 적금',
    tags: ['12개월', '월 정액 납입', '우대조건 3종'],
    summary: '계약기간 동안 매월 정한 날에 정한 금액을 납입하고 만기일에 원금과 이자를 받는 예금입니다. 이자는 회차별 납입 금액마다 납입일부터 계산합니다.',
    terms: [
      { code: 'FB-SAVE-12M', months: 12, benefits: [{ text: '자동이체 납입 12회 전건 성공', pp: 0.30 }, { text: salary, pp: 0.20 }, { text: online, pp: 0.10 }], achievement: { quarter: '2026Q3', numerator: 2104, denominator: 3360, asOf: achievedAt } },
    ],
    facts: [
      ['가입 대상', '실명 확인을 거친 개인 (본인 명의)', 'deposit/3'],
      ['계약 기간', '12개월'],
      ['납입 방식', '매월 정한 날에 정한 금액 납입 — 자동이체 납입은 수수료 없음', 'deposit/5'],
      ['약정이율', '가입일에 고시된 이율 — 만기일까지 그대로', 'deposit/9'],
      ['이자 계산', '회차별 납입 금액마다 납입일부터 만기일 전날까지 일할 계산 · 원 미만 절사', 'deposit/9'],
      ['납입 지연', '납입일에 납입하지 않으면 늦게 낸 일수만큼 만기일이 늦춰질 수 있음', 'deposit/9'],
      ...depositCommon.slice(1),
    ],
  },
  {
    slug: 'worker-loan', category: 'loan', code: 'FB-LOAN-WORKER', name: '퍼스트뱅크 직장인 신용대출',
    tagline: '재직 중인 급여소득자를 위한 가계 신용대출',
    tags: ['변동 · 고정', '만기일시 · 원리금균등'],
    summary: '담보 없이 신용으로 받는 가계 대출입니다. 대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정됩니다.',
    target: '재직 중인 급여소득자', rateTypes: '변동(신규취급액기준 COFIX · 신잔액기준 COFIX) 또는 고정', repayment: '만기일시상환 · 원리금균등분할상환',
    facts: [],
  },
  {
    slug: 'general-loan', category: 'loan', code: 'FB-LOAN-GENERAL', name: '퍼스트뱅크 일반 신용대출',
    tagline: '소득이 확인되는 개인을 위한 가계 신용대출',
    tags: ['변동 · 고정', '만기일시 · 원리금균등'],
    summary: '담보 없이 신용으로 받는 가계 대출입니다. 대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정됩니다.',
    target: '소득이 확인되는 개인', rateTypes: '변동 또는 고정', repayment: '만기일시상환 · 원리금균등분할상환',
    facts: [],
  },
  {
    slug: 'mmt', category: 'trust', name: '퍼스트 특정금전신탁 MMT', open: true,
    tagline: '수시 입출금형 · 단기 금융상품으로 운용', tags: ['수시 입출금', '원금 비보장'],
    summary: '고객이 지정한 단기 금융상품으로 운용하는 수시 입출금형 특정금전신탁입니다.',
    items: '운용 대상 · 입출금 가능 시간 · 원금 비보장 안내',
    facts: [['상품 유형', '특정금전신탁 (수시 입출금형)'], ['운용 대상', '고객이 지정한 단기 금융상품'], ['예금자보호', '보호 대상 아님 — 운용 결과에 따라 원금 손실 가능']],
  },
  {
    slug: 'cmt', category: 'trust', name: '퍼스트 특정금전신탁 CMT', open: true,
    tagline: '기간 지정형 특정금전신탁', tags: ['기간 지정', '원금 비보장'],
    summary: '맡기는 기간을 정해 두고 고객이 지정한 대상으로 운용하는 특정금전신탁입니다.',
    items: '운용 대상 · 입출금 가능 시간 · 원금 비보장 안내',
    facts: [['상품 유형', '특정금전신탁 (기간 지정형)'], ['운용 대상', '고객이 지정한 금융상품'], ['예금자보호', '보호 대상 아님 — 운용 결과에 따라 원금 손실 가능']],
  },
  {
    slug: 'pension-trust', category: 'trust', name: '연금저축신탁', open: false,
    tagline: '신규 가입 중단 · 기존 가입자 조회 · 해지 · 연금 개시', tags: ['신규 가입 중단'],
    summary: '신규 가입을 받지 않는 상품군입니다. 기존 가입자는 해지 예상 조회와 연금 개시를 이용할 수 있습니다.',
    items: '해지 예상 조회 절차 · 연금 개시 요건 안내',
    facts: [['상품 유형', '연금저축신탁'], ['신규 가입', '받지 않음'], ['기존 가입자', '해지 예상 조회 · 연금 개시 신청']],
  },
  {
    slug: 'irp', category: 'pension', name: '개인형 IRP', open: true,
    tagline: '퇴직금 수령 · 추가 납입을 위한 개인형 퇴직연금 계좌', tags: ['퇴직금 수령', '추가 납입'],
    summary: '퇴직금을 받거나 스스로 추가 납입해 노후 자금을 모으는 개인형 퇴직연금 계좌입니다.',
    items: '가입 대상 · 운용 가능 상품군 · 계좌 이전 절차',
    facts: [['상품 유형', '개인형 퇴직연금 (IRP)'], ['주요 용도', '퇴직금 수령 · 추가 납입'], ['세제', '세액공제 · 과세 이연 요건은 관계 법령에 따름']],
  },
  {
    slug: 'dc', category: 'pension', name: '확정기여형(DC) 가입자 조회', open: false,
    tagline: '회사가 가입한 확정기여형 제도의 가입자 화면', tags: ['가입자 조회'],
    summary: '회사가 도입한 확정기여형(DC) 퇴직연금 제도의 가입자가 적립 내역과 운용 현황을 조회하는 화면입니다.',
    items: '조회 절차 안내',
    facts: [['상품 유형', '확정기여형(DC) 퇴직연금'], ['가입 주체', '회사 (근로자는 가입자로 조회)'], ['개인 가입', '해당 없음']],
  },
  {
    slug: 'insurance', category: 'insurance', name: '퍼스트 저축보험 · 연금보험 · 보장보험(제휴)', open: true,
    tagline: '은행 창구에서 판매하는 제휴 보험', tags: ['저축 · 연금 · 보장', '판매 자격 직원 상담'],
    summary: '보험회사와 제휴해 은행 창구에서 판매하는 보험입니다. 보험 상담과 가입 권유는 판매 자격을 갖춘 직원만 할 수 있습니다.',
    items: '상품 구분 · 판매 자격 직원 상담 안내',
    facts: [['상품 구분', '저축성 · 연금 · 보장성'], ['상담', '판매 자격을 갖춘 직원 (영업점)'], ['예금자보호', '예금이 아닌 보험 상품 — 보험사 기준에 따름']],
  },
]

export const productPath = (slug: string) => `/catalog/product/${slug}`
export const findProduct = (path: string) => {
  const matched = /^\/catalog\/product\/([\w-]+)$/.exec(path)
  return matched ? products.find((p) => p.slug === matched[1]) : undefined
}
export const productsOf = (category: Category) => products.filter((p) => p.category === category)

/** 화면 목록 → 상세 연결. depositRates 행(이름 · 기간)으로 찾는다 */
export function depositSlug(name: string) {
  return name === '입출금통장' ? 'demand' : name === '정기적금' ? 'saving' : 'term-deposit'
}

/** 기본금리 — 정본은 depositRates(= rates 최신). 여기서 복제하지 않는다 */
export function baseRate(kind: DepositProduct['kind'], months?: number) {
  return depositRates.find((r) => r.name === (kind === '입출금' ? '입출금통장' : kind) && (kind === '입출금' || r.term === months))
}
/** 최고금리 = 기본금리 + 우대 가산폭 합 (저장하지 않고 유도한다) */
export const maxRate = (base: number, term?: Term) => base + (term?.benefits.reduce((sum, b) => sum + b.pp, 0) ?? 0)

/** 중도해지이율 [예금 제10조] — 소수점 셋째 자리 이하 절사 · 하한 연 0.10% */
export function earlyRate(contract: number, elapsedMonths: number) {
  if (elapsedMonths < 1) return 0.10
  const ratio = elapsedMonths < 6 ? 0.3 : elapsedMonths < 9 ? 0.5 : 0.7
  return Math.max(0.10, Math.floor(contract * ratio * 100) / 100)
}
