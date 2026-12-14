// 호스트 화면 표시 픽스처 (P-06 12절 · 호스트 픽스처 15종)
//
// 이 파일은 "화면이 보여 주는 값"만 담는다. 에이전트의 지식 원천이 아니다.
//  - D-03 3.2절 R-4: 이 픽스처를 D-10 툴 목록 · RAG 코퍼스에 올리지 않는다
//  - 증분 3에서 `/api/host/*` (호스트 · 상품 · 콘텐츠 백엔드) 응답으로 교체한다 — D-03 3절
//  - 답변 본문을 만드는 코드는 이 파일에 없다. 답변은 전부 `POST /api/chat` (D-02 API-002) 가 만든다

export const demoLabel = '교육용 합성 데이터 · 모의 금리'
export const asOf = '2026-12-10'
export const depositTime = `${asOf} 09:00 · 모의`
export const cofixTime = '2026-11-16 15:00 · 모의'
export const disclosure = '상품 가입 권유가 아니며, 실제 금리 · 한도 · 대출 가능 여부는 심사 결과와 가입 시점에 따라 달라집니다.'
export const pausedText = '지금은 AI 상담을 잠시 멈췄습니다. 급한 문의는 상담원에게 연결해 주세요.'
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`

export const customers = [
  { name: '김*준', products: '예금 · 대출' },
  { name: '이*연', products: '예금' },
  { name: '박*호', products: '예금 · 대출' },
  { name: '최*아', products: '예금' },
  { name: '정*진', products: '예금' },
]

type Account = [string, string, number, string, string]
export const accounts: Account[][] = [
  [['입출금통장', '입출금', 4870000, '0.10', ''], ['정기예금', '정기예금', 20000000, '3.40', '2027-03-16'], ['직장인 신용대출', '신용대출', 30000000, '5.22', '2027-06-16']],
  [['입출금통장', '입출금', 2310000, '0.10', ''], ['정기적금', '정기적금', 3500000, '3.60', '2027-06-10']],
  [['입출금통장', '입출금', 42000, '0.10', ''], ['일반 신용대출', '신용대출', 20000000, '6.80', '2028-04-24']],
  [['입출금통장', '입출금', 480000, '0.10', '']],
  [['입출금통장', '입출금', 18400000, '0.10', '']],
]

type Transaction = [string, string, string, string, number, number, string]
export const transactions: Transaction[][] = [
  [['입출금통장', '2026-11-25 09:00', '입금', '자동이체', 3800000, 0, '완료'], ['입출금통장', '2026-12-01 20:14', '이체출금', '온라인', 500000, 0, '완료'], ['직장인 신용대출', '2026-11-16 06:00', '대출이자납입', '자동이체', 133002, 0, '완료']],
  [['정기적금', '2026-12-10 06:00', '적금납입', '자동이체', 500000, 0, '완료'], ['입출금통장', '2026-12-04 19:10', '이체출금', 'ATM', 300000, 800, '완료']],
  [['일반 신용대출', '2026-10-26 06:00', '대출이자납입', '자동이체', 111780, 0, '완료'], ['일반 신용대출', '2026-11-24 06:00', '대출이자납입', '자동이체', 115506, 0, '실패']],
  [['입출금통장', '2026-12-09 13:25', '이체출금', '온라인', 1000000, 0, '완료']],
  [['입출금통장', '2026-03-10 10:20', '이체출금', '영업점', 5000000, 3000, '완료'], ['입출금통장', '2026-12-08 14:02', '이체출금', '온라인', 2000000, 0, '취소']],
]

// 계좌 · 대출 상세 — 104.은행시드데이터/sql/02_seed.sql 의 값을 그대로 옮긴 표시용 사본.
// 시드에 없는 계좌 · 거래를 여기서 지어내지 않는다 (D-08 검증 기대값 5 · 10 · 3 · 10 · 8 과 어긋나지 않게).
// 계좌번호는 화면 표시용으로 가운데를 가린다.
export type AccountInfo = { name: string; type: string; no: string; opened: string; maturity: string; rate: string; balance: number; monthly?: number; restricted?: boolean }
export const accountInfo: AccountInfo[][] = [
  [
    { name: '입출금통장', type: '입출금', no: '502-101-***613', opened: '2015-03-02', maturity: '', rate: '0.10', balance: 4870000 },
    { name: '정기예금', type: '정기예금', no: '502-201-***613', opened: '2026-03-16', maturity: '2027-03-16', rate: '3.40', balance: 20000000 },
  ],
  [
    { name: '입출금통장', type: '입출금', no: '502-101-***927', opened: '2018-02-19', maturity: '', rate: '0.10', balance: 2310000 },
    { name: '정기적금', type: '정기적금', no: '502-202-***927', opened: '2026-06-10', maturity: '2027-06-10', rate: '3.60', balance: 3500000, monthly: 500000 },
  ],
  [{ name: '입출금통장', type: '입출금', no: '502-101-***408', opened: '2012-08-06', maturity: '', rate: '0.10', balance: 42000 }],
  [{ name: '입출금통장', type: '입출금', no: '502-101-***155', opened: '2026-11-23', maturity: '', rate: '0.10', balance: 480000, restricted: true }],
  [{ name: '입출금통장', type: '입출금', no: '502-101-***091', opened: '2001-05-11', maturity: '', rate: '0.10', balance: 18400000 }],
]
export type LoanInfo = {
  name: string; no: string; status: '정상' | '해지'; executed: string; maturity: string; closed?: string
  principal: number; balance: number; rateType: '변동' | '고정'; rate: string; method: string; payDay: number
  base?: { code: string; applied: string; spread: string; preferential: string; cycle: number; nextReset: string }
  overdue?: { since: string; amount: number }
}
export const loanInfo: LoanInfo[][] = [
  [{ name: '직장인 신용대출', no: '502-301-***613', status: '정상', executed: '2025-06-16', maturity: '2027-06-16', principal: 30000000, balance: 30000000, rateType: '변동', rate: '5.22', method: '만기일시상환', payDay: 16,
    base: { code: '신규취급액기준 COFIX', applied: '3.12', spread: '2.40', preferential: '0.30', cycle: 6, nextReset: '2026-12-16' } }],
  [],
  [{ name: '일반 신용대출', no: '502-301-***408', status: '정상', executed: '2025-04-24', maturity: '2028-04-24', principal: 20000000, balance: 20000000, rateType: '고정', rate: '6.80', method: '만기일시상환', payDay: 24,
    overdue: { since: '2026-11-24', amount: 115506 } }],
  [],
  [{ name: '일반 신용대출', no: '502-301-***091', status: '해지', executed: '2021-12-27', maturity: '2024-12-27', closed: '2024-12-27', principal: 10000000, balance: 0, rateType: '고정', rate: '5.90', method: '만기일시상환', payDay: 27 }],
]
// 적합성 확인(금융소비자 정보) 상태 — customers.suitability · suitability_checked_at
export const suitability = [
  { state: '확인완료', at: '2025-06-09' }, { state: '미확인', at: '' }, { state: '확인완료', at: '2025-04-17' },
  { state: '미확인', at: '' }, { state: '확인완료', at: '2021-12-20' },
]

// 환율 — rates 테이블에 없다 (시드팩 README "환율은 rates 에 없다"). 화면 표시 전용 모의 값이며 AI 상담은 환율을 안내하지 않는다
export const fxRates: [string, string, string][] = [
  ['미국 USD', 'USD', '1,372.50'], ['일본 JPY (100엔)', 'JPY', '912.34'], ['유럽연합 EUR', 'EUR', '1,498.20'],
  ['중국 CNY', 'CNY', '189.45'], ['영국 GBP', 'GBP', '1,742.80'], ['호주 AUD', 'AUD', '902.15'],
]

export const depositRates = [
  { name: '입출금통장', term: 0, rate: 0.10, change: '0.00' },
  { name: '정기예금', term: 6, rate: 2.85, change: '−0.05' },
  { name: '정기예금', term: 12, rate: 3.10, change: '−0.10' },
  { name: '정기예금', term: 24, rate: 3.00, change: '−0.10' },
  { name: '정기적금', term: 12, rate: 3.30, change: '−0.10' },
]
export const cofixRates = [
  ['신규취급액기준 COFIX', '2.94%', '−0.04'],
  ['잔액기준 COFIX', '3.18%', '−0.03'],
  ['신잔액기준 COFIX', '2.71%', '−0.02'],
]

export const notices = [
  { date: '2026-12-10', title: 'AI 금융정보 상담 시범 운영 안내', body: '예금 · 대출 약관, 내 계좌 정보, 고시 금리를 안내합니다. 거래 · 상품 추천 · 대출 심사는 하지 않습니다.' },
  { date: '2026-12-08', title: '12월 대출 기준금리(COFIX) 공시 일정 안내', body: '다음 공시는 2026-12-15 15:00입니다. 변동금리 대출은 금리 변동일 직전 영업일의 공시값이 적용됩니다.', source: 'loan/5' },
  { date: '2026-12-01', title: '전산 점검 시간 안내', body: '매일 23:50부터 다음 날 00:10까지 온라인 · ATM 이용이 제한됩니다.', source: 'deposit/4' },
  { date: '2026-11-27', title: '전기통신금융사기 주의 안내', body: '범죄 이용이 의심되는 계좌는 지급이 정지될 수 있습니다.', source: 'deposit/17' },
  { date: '2026-01-02', title: '예금거래 약관 v1.2 · 가계대출거래 약관 v2.1 시행', body: '시행일은 2026-01-01입니다. 가상 약관의 예시 조항을 서식 · 약관자료실에서 확인할 수 있습니다.', source: 'deposit/5' },
]

export const terms = {
  deposit: {
    name: '예금거래 기본약관',
    articles: {
      3: { title: '계좌의 개설', lines: ['계좌는 고객 본인의 실명으로만 개설할 수 있으며, 은행은 개설 시 본인 확인 절차를 거칩니다.', '금융거래 목적을 확인할 수 있는 자료를 제출하지 않은 경우 해당 계좌를 한도제한계좌로 개설합니다.'] },
      4: { title: '거래 시간', lines: ['영업점 영업시간은 영업일 09:00부터 16:00까지입니다.', '전산 점검 시간(매일 23:50~다음 날 00:10)에는 온라인 및 ATM 거래가 제한될 수 있습니다.'] },
      5: { title: '이체 수수료', lines: ['온라인 이체 수수료는 당행과 타행 모두 면제합니다.', 'ATM 당행 이체는 면제하며, 타행 이체 수수료는 영업시간 내 500원, 영업시간 외 800원입니다.', '영업점 당행 이체는 면제합니다. 타행 이체는 10만원 이하 500원, 100만원 이하 2,000원, 100만원 초과 3,000원입니다.'] },
      6: { title: '이체 한도', lines: ['온라인 이체는 1회 1,000만원, 1일 5,000만원 범위에서 고객이 한도를 정합니다.', 'ATM 이체 한도는 1회 600만원, 1일 3,000만원입니다.', '한도제한계좌는 온라인 1일 100만원, ATM 1일 100만원, 영업점 300만원입니다.'] },
      7: { title: '착오송금', lines: ['받는 계좌나 금액을 잘못 입력하여 이체한 경우 자금 반환 청구를 요청할 수 있습니다.', '반환은 수취인이 동의하는 경우에만 이루어지며, 은행이 임의로 되돌릴 수 없습니다.', '처리가 완료된 이체는 취소할 수 없습니다. 예약이체는 실행되기 전까지 취소할 수 있습니다.'] },
      8: { title: '입출금 예금 이율', lines: ['입출금 예금에는 해당 상품의 고시 이율을 적용합니다.'] },
      9: { title: '정기예금 이율', lines: ['정기예금은 계약 체결 시 정한 계약기간에 해당하는 약정 이율을 적용합니다.'] },
      10: { title: '중도해지', lines: ['약정 만기일 전에 해지하는 경우에는 경과 기간에 따라 중도해지이율을 적용합니다.', '1개월 미만은 연 0.10%, 6개월 미만은 약정이율의 30%, 9개월 미만은 약정이율의 50%, 9개월 이상은 약정이율의 70%입니다.', '중도해지는 전액 해지만 가능합니다.'] },
      11: { title: '만기 후 이율과 재예치', lines: ['만기일부터 1개월 이내는 약정 이율의 50%를, 1개월 초과 시 연 0.10%를 적용합니다.', '재예치일에 고시된 이율이 적용됩니다.'] },
      13: { title: '세금 및 세금우대', lines: ['세율 · 비과세 · 세금우대 요건은 관계 법령에 따릅니다.'] },
      14: { title: '예금자보호', lines: ['이 약관의 예금은 「예금자보호법」에 따라 보호됩니다.', '보호 한도는 1인당 관계 법령에서 정한 금액까지이며, 초과하는 금액은 보호되지 않습니다.'] },
      15: { title: '휴면계좌', lines: ['휴면계좌 여부는 거래 상태 및 관계 법령에 따라 분류합니다.'] },
      16: { title: '계좌의 해지', lines: ['고객은 언제든지 계좌를 해지할 수 있습니다. 정기예금 · 정기적금을 만기일 전에 해지하면 제10조를 적용합니다.', '해지는 영업점 또는 모바일뱅킹으로 신청하여야 하며, 상담 서비스(인공지능 상담 포함)로는 접수하지 않습니다.'] },
      17: { title: '지급정지', lines: ['범죄 이용이 의심되는 계좌는 지급이 정지될 수 있습니다.'] },
    },
  },
  loan: {
    name: '가계대출거래 기본약관',
    articles: {
      3: { title: '대출 심사', lines: ['대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정됩니다.'] },
      4: { title: '대출 금리 구성', lines: ['변동금리는 적용 기준금리에 가산금리를 더하고 우대금리를 빼 산정합니다.'] },
      5: { title: '변동금리 적용', lines: ['변동금리는 약정한 금리 변동 주기에 따라 변경됩니다.', '금리 변동일 직전 영업일 종료 시점의 공시 기준금리를 적용합니다.'] },
      6: { title: '이자의 계산과 납입', lines: ['이자 = 대출 잔액 × 대출 금리(연) × 일수 ÷ 365 로 일할 계산합니다.', '납입일이 영업일이 아닌 경우 그다음 영업일을 납입일로 합니다.', '계좌 잔액이 납입할 금액보다 적으면 출금하지 않으며, 일부만 출금하지도 않습니다.'] },
      8: { title: '상환 방식', lines: ['만기일시상환은 매월 이자만 납입하고 만기일에 원금 전액을 상환합니다.', '원리금균등분할상환은 매월 같은 금액의 원금과 이자를 합하여 납입합니다.'] },
      9: { title: '중도상환수수료', lines: ['중도상환수수료율은 고정금리 0.70%, 변동금리 0.60%입니다.', '대출 실행일부터 3년이 경과하면 중도상환수수료를 부과하지 않습니다.'] },
      10: { title: '만기와 기한 연장', lines: ['만기일 1개월 전부터 기한 연장을 신청할 수 있으며, 은행이 다시 심사하여 연장 여부와 금리를 정합니다.', '연체 중인 대출은 연체를 해소한 뒤에 기한 연장을 신청할 수 있습니다.'] },
      11: { title: '지연배상금', lines: ['지연배상금률은 적용 대출 금리에 연 3.00%p를 더하되 연 15.00%를 넘지 않습니다.'] },
      12: { title: '기한 전의 채무 변제 의무', lines: ['이자를 납입하기로 한 날부터 1개월간 계속하여 내지 아니한 때 등에는 기한의 이익을 잃을 수 있습니다.', '은행은 기한의 이익이 상실되는 날의 7영업일 전까지 문자메시지와 서면으로 통지합니다.', '상실되는 날 전까지 내지 아니한 금액과 지연배상금을 모두 납입하면 기한의 이익이 상실되지 않습니다.'] },
      13: { title: '금리인하요구권', lines: ['금리인하 요구에 대한 결과를 요구일부터 10영업일 이내에 안내합니다.'] },
      14: { title: '대출계약 철회', lines: ['대출 실행일부터 14일 이내에 계약 철회를 요청할 수 있습니다.'] },
    },
  },
}
export type DocCode = keyof typeof terms
export const findArticle = (doc: DocCode, article: number) =>
  (terms[doc].articles as Record<number, { title: string; lines: string[] }>)[article]

export const questions = (customer: number | null) => [
  { label: '약관', text: '타행으로 이체하면 수수료가 얼마예요?' },
  { label: '내 계좌', text: '제 계좌 알려주세요' },
  { label: '고시 금리', text: '정기예금 금리 지금 얼마예요?' },
  { label: '상품별 안내', text: customer === 0 || customer === 2 ? '제 계좌 기준으로 중간에 해지하거나 갚으면 어떻게 되나요?' : '어떤 경우에 대출을 한꺼번에 갚아야 하나요?' },
]
// 화면 표시용 마스킹. **정본은 서버다** — 전송 경로상 가장 앞(단일 진입 노드)에서 마스킹한다
// (P-04 2.1절 · F-017). 이 함수는 사용자 말풍선에 무엇이 가려졌는지 보여 주는 용도이며,
// 이 결과를 그대로 서버에 보내지 않는다 (D-02 API-002 는 `message` 원문을 받는다).
export function maskInput(text: string) {
  return text
    .replace(/(01[016789])[- ]?\d{3,4}[- ]?(\d{4})/g, '$1-****-$2')
    .replace(/\d{6}[- ]?[1-8]\d{6}/g, '******-*******')
    .replace(/[\w.+-]+@[\w.-]+\.\w+/g, '****@****')
    .replace(/(?<!\d)\d(?:[- ]?\d){7,}(?!\d)/g, '********')
}


// 모의 고객 식별자 (시드 C001 ~ C005) 와 표시 픽스처 인덱스의 다리.
// 증분 3에서 호스트 백엔드가 고객별 표시값을 돌려주면 이 함수는 사라진다.
export const indexOfCustomerId = (customerId: string) => {
  const matched = /^C0*(\d+)$/.exec(customerId)
  if (!matched) return null
  const index = Number(matched[1]) - 1
  return index >= 0 && index < customers.length ? index : null
}
