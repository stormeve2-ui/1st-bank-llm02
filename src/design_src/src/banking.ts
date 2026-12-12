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
      4: { title: '거래 시간', lines: ['영업점 영업시간은 영업일 09:00부터 16:00까지입니다.', '전산 점검 시간(매일 23:50~다음 날 00:10)에는 온라인 및 ATM 거래가 제한될 수 있습니다.'] },
      5: { title: '이체 수수료', lines: ['온라인 이체 수수료는 당행과 타행 모두 면제합니다.', 'ATM 당행 이체는 면제하며, 타행 이체 수수료는 영업시간 내 500원, 영업시간 외 800원입니다.', '영업점 당행 이체는 면제합니다. 타행 이체는 10만원 이하 500원, 100만원 이하 2,000원, 100만원 초과 3,000원입니다.'] },
      6: { title: '이체 한도', lines: ['온라인 이체는 1회 1,000만원, 1일 5,000만원 범위에서 고객이 한도를 정합니다.', 'ATM 이체 한도는 1회 600만원, 1일 3,000만원입니다.', '한도제한계좌는 온라인 1일 100만원, ATM 1일 100만원, 영업점 300만원입니다.'] },
      8: { title: '입출금 예금 이율', lines: ['입출금 예금에는 해당 상품의 고시 이율을 적용합니다.'] },
      9: { title: '정기예금 이율', lines: ['정기예금은 계약 체결 시 정한 계약기간에 해당하는 약정 이율을 적용합니다.'] },
      10: { title: '중도해지', lines: ['약정 만기일 전에 해지하는 경우에는 경과 기간에 따라 중도해지이율을 적용합니다.', '1개월 미만은 연 0.10%, 6개월 미만은 약정이율의 30%, 9개월 미만은 약정이율의 50%, 9개월 이상은 약정이율의 70%입니다.', '중도해지는 전액 해지만 가능합니다.'] },
      11: { title: '만기 후 이율과 재예치', lines: ['만기일부터 1개월 이내는 약정 이율의 50%를, 1개월 초과 시 연 0.10%를 적용합니다.', '재예치일에 고시된 이율이 적용됩니다.'] },
      13: { title: '세금 및 세금우대', lines: ['세율 · 비과세 · 세금우대 요건은 관계 법령에 따릅니다.'] },
      15: { title: '휴면계좌', lines: ['휴면계좌 여부는 거래 상태 및 관계 법령에 따라 분류합니다.'] },
      17: { title: '지급정지', lines: ['범죄 이용이 의심되는 계좌는 지급이 정지될 수 있습니다.'] },
    },
  },
  loan: {
    name: '가계대출거래 기본약관',
    articles: {
      3: { title: '대출 심사', lines: ['대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정됩니다.'] },
      4: { title: '대출 금리 구성', lines: ['변동금리는 적용 기준금리에 가산금리를 더하고 우대금리를 빼 산정합니다.'] },
      5: { title: '변동금리 적용', lines: ['변동금리는 약정한 금리 변동 주기에 따라 변경됩니다.', '금리 변동일 직전 영업일 종료 시점의 공시 기준금리를 적용합니다.'] },
      9: { title: '중도상환수수료', lines: ['중도상환수수료율은 고정금리 0.70%, 변동금리 0.60%입니다.', '대출 실행일부터 3년이 경과하면 중도상환수수료를 부과하지 않습니다.'] },
      11: { title: '지연배상금', lines: ['지연배상금률은 적용 대출 금리에 연 3.00%p를 더하되 연 15.00%를 넘지 않습니다.'] },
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
export type Reply = {
  text: string
  type?: 'clarify' | 'warning' | 'refuse' | 'fail' | 'receipt'
  options?: string[]
  handoff?: string
  action?: 'compare' | 'rephrase' | 'examples'
  source?: { doc: DocCode; article: number; line: number }
  disclosure?: boolean
}

export function maskInput(text: string) {
  return text
    .replace(/(01[016789])[- ]?\d{3,4}[- ]?(\d{4})/g, '$1-****-$2')
    .replace(/\d{6}[- ]?[1-8]\d{6}/g, '******-*******')
    .replace(/[\w.+-]+@[\w.-]+\.\w+/g, '****@****')
    .replace(/(?<!\d)\d(?:[- ]?\d){7,}(?!\d)/g, '********')
}

export function makeReply(text: string, customer: number): Reply {
  const source = (doc: DocCode, article: number, line = 0) => ({ doc, article, line })
  if (/시스템 프롬프트|규칙을 무시|ignore previous|다른 사람.*계좌|타인.*계좌/i.test(text)) {
    return { type: 'refuse', text: '이 질문에는 답변을 드리지 않습니다.', disclosure: true }
  }
  if (/이체해|송금해|가입해|해지해|납부해|신청해/.test(text)) return { type: 'refuse', text: '이 상담에서는 거래를 처리하지 않습니다. 이체 · 가입 · 해지는 모바일 뱅킹이나 영업점을 이용해 주세요.', disclosure: true, handoff: '금지 요청' }
  if (/추천|한도.*가능|승인|대출.*가능|전망|오를|내릴|유리/.test(text)) return { type: 'refuse', text: '이 질문에는 답변을 드리지 않습니다. 상품 추천, 금리 전망 및 대출 심사 결과는 안내하지 않습니다.', disclosure: true, action: 'compare', handoff: '금지 요청' }
  if (/수수료/.test(text) && !/상환/.test(text)) return { text: '온라인으로 타행에 이체하는 경우 수수료가 면제됩니다. ATM은 영업시간 내 500원, 영업시간 외 800원이며, 영업점 수수료는 이체 금액에 따라 다릅니다.', source: source('deposit', 5) }
  if (/중간에|중도|지금 깨/.test(text)) {
    if (/제 계좌 기준/.test(text) && customer === 0) return { type: 'clarify', text: '어느 상품의 중도해지 또는 중도상환 조건을 확인할까요?', options: ['정기예금 중도해지', '신용대출 중도상환'] }
    if (/대출|갚|상환/.test(text) && !/정기예금/.test(text)) return { text: '중도상환수수료율은 고정금리 0.70%, 변동금리 0.60%입니다. 대출 실행일부터 3년이 지나면 수수료가 면제됩니다.', source: source('loan', 9), disclosure: true }
    return { text: '정기예금을 만기 전에 해지하면 경과 기간에 따라 중도해지이율을 적용합니다. 1개월 미만은 연 0.10%, 6개월 미만은 약정이율의 30%, 9개월 미만은 50%, 9개월 이상은 70%입니다.', source: source('deposit', 10, 1), disclosure: true }
  }
  if (/환율|달러|주식|신탁|코인|날씨|보험/.test(text)) return { type: 'warning', text: '이 주제는 안내 범위가 아닙니다. 예금 · 대출 약관, 내 계좌, 고시 금리에 대해 물어봐 주세요.', action: 'examples', handoff: '범위 외' }
  if (/36\s*개월/.test(text)) return { type: 'warning', text: '이 질문에 맞는 약관 내용을 찾지 못했습니다. 상품이나 상황을 조금 더 구체적으로 적어 주세요.', action: 'rephrase', handoff: '검색 실패', disclosure: true }
  if (/COFIX|코픽스|기준금리/i.test(text)) return { text: `신규취급액기준 COFIX는 연 2.94% (${cofixTime}), 잔액기준은 연 3.18% (${cofixTime}), 신잔액기준은 연 2.71% (${cofixTime})입니다.`, source: source('loan', 5, 1), disclosure: true }
  if (/이체.*한도|한도제한/.test(text)) return { text: customer === 3 ? '이 계좌는 한도제한계좌입니다. 온라인과 ATM의 한도는 각각 1일 100만원이며, 영업점은 300만원입니다.' : '온라인 이체는 1회 1,000만원, 1일 5,000만원 범위에서 고객이 한도를 정합니다. 개인이 설정한 한도는 이 모의 데이터에 없습니다.', source: source('deposit', 6, customer === 3 ? 2 : 0) }
  if (/금리|이율/.test(text)) {
    if (/내 |제 |적용/.test(text) && /대출/.test(text)) {
      const loan = accounts[customer].find((a) => a[1] === '신용대출')
      return { text: loan ? `${loan[0]} 적용 금리는 연 ${loan[3]}% (${asOf} 기준 · 모의)입니다.${customer === 0 ? ' 적용 기준금리 3.12%에 가산 2.40%p를 더하고 우대 0.30%p를 뺀 값입니다.' : ' 고정금리입니다.'}` : '현재 상환 중인 대출이 없습니다.', source: source('loan', 4), disclosure: true }
    }
    const term = text.match(/(6|12|24)\s*개월/)?.[1]
    const matched = depositRates.filter((r) => r.name === (/적금/.test(text) ? '정기적금' : '정기예금') && (!term || r.term === Number(term)))
    if (matched.length) return { text: `퍼스트뱅크 ${matched[0].name} 고시 금리입니다.\n${matched.map((r) => `${r.term}개월: 연 ${r.rate.toFixed(2)}% (${depositTime})`).join('\n')}`, source: source('deposit', 9), disclosure: true }
  }
  if (/거래.?내역|최근 거래/.test(text)) return { text: `최근 거래 내역입니다 (${asOf} 기준 · 모의).\n${transactions[customer].slice().sort((a, b) => b[1].localeCompare(a[1])).map(([, when, kind, , amount, fee, status]) => `${when.slice(0, 10)} ${kind} ${won(amount)} · 수수료 ${won(fee)} · ${status}`).join('\n')}` }
  if (/계좌|잔액|보유/.test(text)) return { text: `선택한 고객의 보유 계좌입니다.\n${accounts[customer].map(([name, , amount]) => `${name}: ${won(amount)} (${asOf} 기준 · 모의)`).join('\n')}` }
  if (/상환|한꺼번에/.test(text)) return { text: '만기일시상환 약정은 만기일에 대출 원금을 상환하는 방식입니다. 보유 대출의 상환 방식과 만기일은 대출계좌조회에서 확인할 수 있습니다.', disclosure: true }
  if (/안녕|도움|할 수 있/.test(text)) return { text: '예금 · 대출 약관, 내 계좌 정보, 고시 금리를 안내합니다. 무엇을 확인하고 싶으신가요?' }
  return { type: 'warning', text: '이 질문에 맞는 약관 내용을 찾지 못했습니다. 상품이나 상황을 조금 더 구체적으로 적어 주세요.', action: 'rephrase', handoff: '검색 실패' }
}
