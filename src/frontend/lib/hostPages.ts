// 호스트 화면 — 메뉴별 표시 정의 (P-06 정보구조의 HT-1 ~ HT-5 메뉴 중 전용 화면이 없는 것)
//
// 원칙
//  - 이 파일은 "화면이 보여 주는 값"만 담는다. 에이전트의 지식 원천이 아니다 (banking.ts 머리 주석과 같다)
//  - 개인 데이터는 banking.ts 의 시드 사본(accountInfo · loanInfo · transactions)에서만 꺼낸다.
//    시드에 없는 기록(공과금 납부 · 환전 · 신탁 보유 등)은 지어내지 않고 "0건"으로 보여 준다
//  - 실행성 업무(이체 · 가입 · 해지 · 신청 · 상환)는 전부 모의 양식이다. 제출해도 처리되지 않는다
//  - 가입 권유 · 대출 가부 · 한도 · 금리 확정 · 금리 전망 · 연체 결과 단정 문구를 쓰지 않는다 (P-03 금지 인텐트)

import { accountInfo, asOf, fxRates, depositTime, loanInfo, suitability, transactions, won, type AccountInfo, type LoanInfo } from '@/lib/banking'

export type Field =
  | { label: string; type: 'select'; options: string[] }
  | { label: string; type: 'text' | 'number' | 'date'; placeholder?: string }
export type AccountPick = 'demand' | 'deposit' | 'term' | 'saving' | 'loan'
export type Block =
  | { kind: 'h'; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ctx'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'warn'; text: string }
  | { kind: 'info'; text: string }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'empty'; text: string }
  | { kind: 'steps'; items: string[] }
  | { kind: 'form'; account?: AccountPick; fields: Field[]; submit?: string; after?: string }
  | { kind: 'source'; key: string; label: string }
  | { kind: 'link'; to: string; label: string }
  | { kind: 'handoff'; label: string }

type Page = (customer: number | null) => Block[]

const ask: Block = { kind: 'ctx', text: '고객을 선택하면 보유 내역을 함께 보여 드립니다.' }
const deposits = (c: number) => accountInfo[c] ?? []
const activeLoans = (c: number): LoanInfo[] => (loanInfo[c] ?? []).filter((l) => l.status === '정상')
const allLoans = (c: number): LoanInfo[] => loanInfo[c] ?? []
const accountRow = (a: AccountInfo) => [`퍼스트뱅크 ${a.name}`, a.no, a.opened, a.maturity || '—']
const personal = (c: number | null, build: (c: number) => Block[]): Block[] => c === null ? [ask] : build(c)
const noLoan: Block = { kind: 'empty', text: '보유 중인 대출이 없습니다.' }
const mock = '모의 화면입니다. 실제 거래 · 신청은 처리되지 않습니다.'
const noAdvice: Block = { kind: 'note', text: '대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정되며, 화면과 AI 상담은 이를 미리 안내하지 않습니다. 대출 상담 자격을 갖춘 직원이 안내합니다.' }

// 공과금 납부 양식 — 지로 · 지방세 등 납부 계열이 같은 틀을 쓴다
const bill = (title: string, idLabel: string, extra: Field[] = []): Page => () => [
  { kind: 'h', text: `${title} 납부` },
  { kind: 'ctx', text: '고지서의 번호를 입력하면 납부 금액을 조회한 뒤 납부합니다. 공과금 납부 수수료는 면제입니다(모의).' },
  { kind: 'form', account: 'demand', fields: [{ label: idLabel, type: 'text', placeholder: '고지서의 번호를 입력하세요' }, ...extra, { label: '납부 금액 (원)', type: 'number', placeholder: '조회 후 표시' }], submit: '조회 · 납부(모의)' },
  { kind: 'steps', items: ['고지서 번호 입력', '납부 금액 · 납부 기한 확인', '출금 계좌 선택 후 납부', '납부 결과는 "지로/공과금예약납부조회"에서 확인'] },
]

// 시드에 해당 상품 보유 기록이 없는 서비스 — 안내 + 0건 + 모의 신청
const service = (opts: { intro: string; empty: string; rows?: string[][]; headers?: string[]; form?: Field[]; submit?: string; source?: [string, string] }): Page => (c) => [
  { kind: 'p', text: opts.intro },
  ...(opts.rows ? [{ kind: 'table', headers: opts.headers ?? ['구분', '안내'], rows: opts.rows } as Block] : []),
  ...(c === null ? [ask] : [{ kind: 'empty', text: opts.empty } as Block]),
  ...(opts.form ? [{ kind: 'warn', text: mock } as Block, { kind: 'form', account: 'demand', fields: opts.form, submit: opts.submit } as Block] : []),
  ...(opts.source ? [{ kind: 'source', key: opts.source[0], label: opts.source[1] } as Block] : []),
]

const loanTable = (list: LoanInfo[]): Block => ({ kind: 'table', headers: ['대출', '계좌번호', '실행일', '만기일', '금리 방식', '적용 금리 (연)', '상환 방식'],
  rows: list.map((l) => [`퍼스트뱅크 ${l.name}`, l.no, l.executed, l.maturity, l.rateType, `${l.rate}%`, l.method]) })

export const hostPages: Record<string, Page> = {
  // ── 조회 ────────────────────────────────────────────
  '/inquiry/dormant': (c) => personal(c, (c) => [
    { kind: 'ctx', text: `${asOf} 기준 · 모의` },
    { kind: 'table', headers: ['계좌', '계좌번호', '개설일', '상태'], rows: deposits(c).map((a) => [`퍼스트뱅크 ${a.name}`, a.no, a.opened, a.restricted ? '정상 (한도제한계좌)' : '정상']) },
    { kind: 'empty', text: '거래중지 · 휴면 상태인 계좌가 없습니다.' },
    { kind: 'note', text: '입출금통장은 최종 거래일부터 5년, 정기예금 · 정기적금은 만기일부터 5년이 지나도록 거래가 없으면 휴면예금으로 분류합니다. 휴면 계좌는 본인 확인 후 정상 계좌로 전환할 수 있습니다.' },
    { kind: 'source', key: 'deposit/15', label: '[예금 제15조]' },
  ]),
  '/inquiry/tax': (c) => personal(c, (c) => [
    { kind: 'ctx', text: `${asOf} 기준 · 모의` },
    { kind: 'table', headers: ['계좌', '계좌번호', '과세 구분'], rows: deposits(c).map((a) => [`퍼스트뱅크 ${a.name}`, a.no, '일반과세 (이자 원천징수)']) },
    { kind: 'empty', text: '세금우대 · 비과세로 등록된 계좌가 없습니다.' },
    { kind: 'note', text: '예금 이자는 관계 법령에 따른 세금을 원천징수한 뒤 지급합니다. 세율과 비과세 · 세금우대 요건은 관계 법령을 따릅니다.' },
    { kind: 'source', key: 'deposit/13', label: '[예금 제13조]' },
  ]),

  // ── 이체 ────────────────────────────────────────────
  '/transfer/multiple': (c) => [
    { kind: 'warn', text: mock },
    { kind: 'ctx', text: '한 번에 여러 계좌로 이체합니다. 건별로 수수료 · 한도가 적용됩니다.' },
    { kind: 'form', account: 'demand', fields: [1, 2, 3].flatMap((n) => [
      { label: `받는 계좌 ${n}`, type: 'text' as const, placeholder: '은행 · 계좌번호' },
      { label: `금액 ${n} (원)`, type: 'number' as const, placeholder: '모의 금액' },
    ]), submit: '확인(모의)' },
    { kind: 'ctx', text: c === 3 ? '한도제한계좌의 온라인 이체는 1일 100만원까지입니다.' : '온라인 이체 한도는 1회 1,000만원 · 1일 5,000만원 범위에서 정한 금액입니다. 온라인 이체 수수료는 면제입니다.' },
    { kind: 'source', key: 'deposit/6', label: '[예금 제6조]' },
  ],
  '/transfer/other': () => [
    { kind: 'h', text: '기타 이체 서비스' },
    { kind: 'table', headers: ['서비스', '내용', '신청 매체'], rows: [
      ['지연이체', '이체 신청 후 정한 시간이 지난 뒤 처리', '모바일뱅킹 · 영업점'],
      ['입금계좌지정', '미리 지정한 계좌로만 이체 허용', '영업점'],
      ['해외 IP 차단', '해외에서 접속한 이체 차단', '모바일뱅킹'],
      ['이체 알림', '출금 · 입금 시 문자 · 앱 알림', '모바일뱅킹'],
    ] },
    { kind: 'note', text: '교육용 모의 안내입니다. AI 상담은 서비스 신청을 접수하지 않습니다.' },
  ],
  '/transfer/return': (c) => personal(c, (c) => {
    const sent = transactions[c].filter((t) => t[2] === '이체출금' && t[6] === '완료')
    return [
      { kind: 'p', text: '받는 계좌나 금액을 잘못 입력해 이체했다면 자금 반환 청구를 신청할 수 있습니다. 반환은 수취인이 동의해야만 이루어지며, 은행이 임의로 되돌릴 수 없습니다.' },
      { kind: 'h', text: '반환 청구 대상이 될 수 있는 이체' },
      sent.length ? { kind: 'table', headers: ['계좌', '거래 일시', '매체', '금액'], rows: sent.map((t) => [t[0], t[1], t[3], won(t[4])]) } : { kind: 'empty', text: '완료된 이체출금 내역이 없습니다.' },
      { kind: 'empty', text: '진행 중인 반환 청구가 없습니다.' },
      { kind: 'warn', text: mock },
      { kind: 'form', fields: [{ label: '대상 이체', type: 'select', options: sent.length ? sent.map((t) => `${t[1]} · ${won(t[4])}`) : ['대상 없음'] }, { label: '청구 사유', type: 'select', options: ['계좌번호 오입력', '금액 오입력', '수취인 착오'] }], submit: '반환 청구(모의)' },
      { kind: 'source', key: 'deposit/7', label: '[예금 제7조]' },
    ]
  }),
  '/transfer/pension': service({
    intro: '연금저축 · 개인형 IRP 계좌로 납입하거나 다른 금융회사의 연금계좌로 옮깁니다.',
    empty: '보유 중인 연금계좌가 없습니다.',
    headers: ['구분', '안내'], rows: [['연금계좌 납입', '본인 명의 연금계좌로 추가 납입'], ['연금계좌 이전', '다른 금융회사 연금계좌로 이전 (영업점 · 모바일뱅킹)']],
  }),
  '/transfer/escrow': service({
    intro: '개인 간 중고거래에서 구매 대금을 은행이 보관하다가, 구매자가 물품 수령을 확인하면 판매자에게 지급합니다.',
    empty: '진행 중인 에스크로 거래가 없습니다.',
    headers: ['단계', '내용'], rows: [['1. 거래 등록', '판매자 · 금액 · 물품 입력'], ['2. 대금 입금', '구매자가 은행 보관 계좌로 입금'], ['3. 수령 확인', '구매자가 물품 수령 확인'], ['4. 대금 지급', '판매자 계좌로 지급']],
    form: [{ label: '판매자 연락처', type: 'text', placeholder: '모의 입력' }, { label: '거래 금액 (원)', type: 'number', placeholder: '모의 금액' }], submit: '거래 등록(모의)',
  }),

  // ── 공과금 ──────────────────────────────────────────
  '/bills/my': (c) => [
    { kind: 'h', text: '등록된 공과금' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '등록된 공과금 · 자동납부가 없습니다.' } as Block]),
    { kind: 'h', text: '납부할 수 있는 공과금' },
    { kind: 'table', headers: ['구분', '입력 번호'], rows: [['지로 · 생활요금', '지로번호 · 전자납부번호'], ['지방세', '전자납부번호'], ['국세 · 관세', '전자납부번호'], ['범칙금 · 벌과금', '납부번호'], ['대학등록금', '학교 · 학번'], ['4대 보험료', '고지서 번호'], ['아파트관리비', '아파트 · 동호수']] },
    { kind: 'note', text: '교육용 모의 화면입니다. 실제 공과금은 납부되지 않습니다.' },
  ],
  '/bills/02': bill('지로 · 생활요금', '지로번호 / 전자납부번호'),
  '/bills/03': bill('지방세', '전자납부번호', [{ label: '세목', type: 'select', options: ['자동차세', '재산세', '주민세', '취득세'] }]),
  '/bills/04': bill('국세 · 관세', '전자납부번호', [{ label: '구분', type: 'select', options: ['국세', '관세'] }]),
  '/bills/05': bill('범칙금 · 벌과금', '납부번호', [{ label: '구분', type: 'select', options: ['교통범칙금', '과태료', '벌금'] }]),
  '/bills/06': bill('대학등록금', '학번', [{ label: '학교', type: 'select', options: ['퍼스트대학교 (모의)', '교육대학교 (모의)'] }]),
  '/bills/07': bill('4대 보험료', '고지서 번호', [{ label: '보험 종류', type: 'select', options: ['국민연금', '건강보험', '고용보험', '산재보험'] }]),
  '/bills/08': bill('아파트관리비', '동 · 호수', [{ label: '아파트', type: 'select', options: ['퍼스트아파트 (모의)'] }]),
  '/bills/09': (c) => [
    { kind: 'ctx', text: `${asOf} 기준 · 모의` },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '예약된 지로 · 공과금 납부가 없습니다.' } as Block]),
    { kind: 'note', text: '예약 납부는 지정한 날짜에 출금 계좌 잔액이 있어야 처리됩니다. 실행 전에는 취소할 수 있습니다.' },
  ],
  '/bills/10': () => [
    { kind: 'p', text: '자동차 신규 등록 · 각종 인허가 시 의무로 매입하는 채권입니다. 매입 후 즉시 매도(할인)하거나 만기까지 보유할 수 있습니다.' },
    { kind: 'table', headers: ['구분', '안내'], rows: [['매입 대상', '자동차 등록 · 인허가 등 관계 법령에서 정한 경우'], ['매입 방법', '영업점 · 모바일뱅킹'], ['즉시 매도', '매입 당일 할인율을 적용해 매도']] },
    { kind: 'note', text: '교육용 모의 안내입니다. 채권 매입 금액 · 할인율은 제공하지 않습니다.' },
  ],

  // ── 외환 ────────────────────────────────────────────
  '/fx/wallet': (c) => [
    { kind: 'h', text: '내 환전지갑' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '환전지갑에 보관 중인 외화가 없습니다.' } as Block]),
    { kind: 'h', text: '환전할 수 있는 통화' },
    { kind: 'table', headers: ['통화', '매매기준율 (원)'], rows: fxRates.map(([label, , rate]) => [label, `${rate} (${depositTime} · 1회차)`]) },
    { kind: 'warn', text: mock },
    { kind: 'form', account: 'demand', fields: [{ label: '통화', type: 'select', options: fxRates.map(([, code]) => code) }, { label: '환전 금액 (외화)', type: 'number', placeholder: '모의 금액' }], submit: '환전 신청(모의)' },
    { kind: 'note', text: '환율은 교육용 모의 값입니다. AI 상담은 환율을 안내하지 않습니다.' },
  ],
  '/fx/remit': () => [
    { kind: 'warn', text: mock },
    { kind: 'form', account: 'demand', fields: [
      { label: '받는 국가', type: 'select', options: ['미국', '일본', '중국', '영국', '호주', '유럽연합'] },
      { label: '송금 통화', type: 'select', options: fxRates.map(([, code]) => code) },
      { label: '송금 금액 (외화)', type: 'number', placeholder: '모의 금액' },
      { label: '받는 분 계좌', type: 'text', placeholder: 'SWIFT · 계좌번호' },
    ], submit: '송금 신청(모의)' },
    { kind: 'steps', items: ['받는 분 정보 입력', '송금 금액 · 적용 환율 확인', '출금 계좌 선택 후 신청', '해외 은행 입금까지 영업일 기준 1~3일 (모의)'] },
    { kind: 'note', text: '환율 · 송금 수수료는 교육용 모의 값입니다. AI 상담은 환율을 안내하지 않습니다.' },
  ],
  '/fx/transfer': service({
    intro: '본인 명의 외화예금 계좌 사이에서 외화를 이체합니다.',
    empty: '보유 중인 외화예금 계좌가 없습니다.',
    headers: ['구분', '안내'], rows: [['이체 대상', '본인 명의 외화예금 계좌'], ['이용 시간', '영업일 09:00~16:00 (모의)']],
  }),
  '/fx/reservation': service({
    intro: '원하는 환율(목표 환율)을 정해 두면 그 환율에 도달했을 때 환전을 처리합니다.',
    empty: '등록된 외환매매 예약이 없습니다.',
    form: [{ label: '통화', type: 'select', options: fxRates.map(([, code]) => code) }, { label: '목표 환율 (원)', type: 'number', placeholder: '모의 값' }, { label: '금액 (외화)', type: 'number', placeholder: '모의 금액' }], submit: '예약 등록(모의)',
  }),
  '/fx/club': service({
    intro: '자주 보내는 해외 수취인을 등록해 두고 정기적으로 송금하는 서비스입니다.',
    empty: '등록된 송금클럽 수취인이 없습니다.',
    headers: ['구분', '안내'], rows: [['수취인 등록', '최대 5명 (모의)'], ['정기 송금', '매월 지정일 자동 송금 (모의)']],
  }),

  // ── 금융상품 ────────────────────────────────────────
  '/catalog/trust': () => [
    { kind: 'info', text: '퍼스트뱅크는 교육용 가상 은행으로 예금 · 가계 신용대출만 취급합니다. 신탁 상품은 판매하지 않습니다.' },
    { kind: 'table', headers: ['분류', '설명'], rows: [['특정금전신탁', '고객이 운용 대상을 지정하는 신탁'], ['연금저축신탁', '노후 대비 연금 수령 목적의 신탁 (신규 판매 중단 상품군)'], ['재산신탁', '부동산 · 유가증권 등 재산을 맡기는 신탁']] },
    { kind: 'link', to: '/trust/01', label: '신탁 메뉴로 이동' },
  ],
  '/catalog/insurance': () => [
    { kind: 'info', text: '퍼스트뱅크는 교육용 가상 은행으로 예금 · 가계 신용대출만 취급합니다. 보험(방카슈랑스) 상품은 판매하지 않습니다.' },
    { kind: 'table', headers: ['분류', '설명'], rows: [['저축성 보험', '만기 환급금이 있는 보험'], ['보장성 보험', '질병 · 상해 등을 보장하는 보험']] },
    { kind: 'note', text: '상품 가입 권유가 아닙니다. 보험 상담은 판매 자격을 갖춘 직원만 할 수 있습니다.' },
  ],

  // ── 예금 ────────────────────────────────────────────
  '/deposit/additional': (c) => personal(c, (c) => {
    const saving = deposits(c).filter((a) => a.type === '정기적금')
    return saving.length ? [
      { kind: 'ctx', text: `${asOf} 기준 · 모의` },
      { kind: 'table', headers: ['적금', '계좌번호', '월 납입액', '납입 원금', '약정이율 (연)', '만기일'], rows: saving.map((a) => [`퍼스트뱅크 ${a.name}`, a.no, won(a.monthly ?? 0), won(a.balance), `${a.rate}% (약정)`, a.maturity]) },
      { kind: 'warn', text: mock },
      { kind: 'form', account: 'saving', fields: [{ label: '추가 납부 금액 (원)', type: 'number', placeholder: '모의 금액' }], submit: '추가 납부(모의)' },
      { kind: 'note', text: '납입일에 납입하지 못한 경우, 늦게 납입한 일수만큼 만기일이 늦춰질 수 있습니다.' },
      { kind: 'source', key: 'deposit/9', label: '[예금 제9조]' },
    ] : [{ kind: 'empty', text: '추가 납부할 수 있는 정기적금이 없습니다.' }]
  }),
  '/deposit/conversion': (c) => personal(c, (c) => [
    { kind: 'p', text: '종이통장을 무통장(전자통장)으로 바꾸거나, 무통장을 종이통장으로 발급합니다.' },
    { kind: 'table', headers: ['계좌', '계좌번호', '개설일'], rows: deposits(c).map((a) => [`퍼스트뱅크 ${a.name}`, a.no, a.opened]) },
    { kind: 'warn', text: mock },
    { kind: 'form', account: 'deposit', fields: [{ label: '전환 방식', type: 'select', options: ['종이통장 → 무통장', '무통장 → 종이통장 발급(영업점)'] }], submit: '전환 신청(모의)' },
  ]),
  '/deposit/group': service({
    intro: '모임 회비를 함께 관리하는 입출금통장입니다. 모임원은 잔액 · 거래 내역을 함께 볼 수 있습니다.',
    empty: '참여 중인 모임통장이 없습니다.',
    headers: ['구분', '안내'], rows: [['모임원 초대', '모바일뱅킹에서 초대 링크 발송'], ['회비 관리', '납부 현황 · 거래 내역 공유'], ['이체 · 수수료', '입출금통장과 같은 약관 적용']],
  }),
  '/deposit/close': (c) => personal(c, (c) => {
    const list = deposits(c)
    return [
      { kind: 'ctx', text: `${asOf} 기준 · 모의` },
      { kind: 'table', headers: ['계좌', '계좌번호', '가입일', '만기일', '약정이율 (연)'], rows: list.map((a) => [...accountRow(a).slice(0, 4), a.type === '입출금' ? `${a.rate}% (고시)` : `${a.rate}% (약정)`]) },
      { kind: 'h', text: '만기 전에 해지하면 — 중도해지이율' },
      { kind: 'table', headers: ['경과 기간', '적용 이율'], rows: [['1개월 미만', '연 0.10%'], ['1개월 이상 6개월 미만', '약정이율의 30%'], ['6개월 이상 9개월 미만', '약정이율의 50%'], ['9개월 이상', '약정이율의 70%']] },
      { kind: 'note', text: '중도해지는 전액 해지만 가능합니다. 해지는 영업점 또는 모바일뱅킹으로 신청하며, AI 상담으로는 접수하지 않습니다. 해지 여부의 판단은 고객 본인이 합니다.' },
      { kind: 'warn', text: mock },
      { kind: 'form', account: 'deposit', fields: [{ label: '입금받을 본인 계좌', type: 'select', options: list.filter((a) => a.type === '입출금').map((a) => `${a.name} ${a.no}`) }], submit: '해지 신청(모의)' },
      { kind: 'source', key: 'deposit/10', label: '[예금 제10조]' },
      { kind: 'source', key: 'deposit/16', label: '[예금 제16조]' },
    ]
  }),
  '/deposit/renewal': (c) => personal(c, (c) => {
    const term = deposits(c).filter((a) => a.maturity)
    return [
      { kind: 'p', text: '가입 시 자동 재예치를 신청하면 만기일에 원금과 이자를 같은 계약기간으로 다시 예치합니다. 이때 약정이율은 재예치일에 고시된 이율입니다.' },
      term.length ? { kind: 'table', headers: ['계좌', '계좌번호', '만기일', '현재 약정이율 (연)'], rows: term.map((a) => [`퍼스트뱅크 ${a.name}`, a.no, a.maturity, `${a.rate}% (약정)`]) } : { kind: 'empty', text: '만기가 있는 예금 · 적금이 없습니다.' },
      ...(term.length ? [{ kind: 'warn', text: mock } as Block, { kind: 'form', account: 'term', fields: [{ label: '자동 재예치', type: 'select', options: ['신청', '해제'] }], submit: '변경(모의)' } as Block] : []),
      { kind: 'source', key: 'deposit/11', label: '[예금 제11조]' },
    ]
  }),
  '/deposit/maturity': (c) => personal(c, (c) => {
    const term = deposits(c).filter((a) => a.maturity)
    return [
      { kind: 'ctx', text: `${asOf} 기준 · 모의` },
      term.length ? { kind: 'table', headers: ['계좌', '계좌번호', '만기일', `잔여일 (${asOf} 기준)`], rows: term.map((a) => [`퍼스트뱅크 ${a.name}`, a.no, a.maturity, `D-${Math.round((Date.parse(a.maturity) - Date.parse(asOf)) / 86400000)}`]) } : { kind: 'empty', text: '만기가 있는 예금 · 적금이 없습니다.' },
      ...(term.length ? [{ kind: 'warn', text: mock } as Block, { kind: 'form', account: 'term', fields: [{ label: '만기 시 처리', type: 'select', options: ['본인 입출금통장으로 입금', '같은 계약기간으로 재예치'] }], submit: '변경(모의)' } as Block] : []),
      { kind: 'note', text: '만기일이 지난 뒤 해지하면 만기일부터 1개월 이내는 약정이율의 50%, 1개월 초과는 연 0.10%를 적용합니다.' },
      { kind: 'source', key: 'deposit/11', label: '[예금 제11조]' },
    ]
  }),

  // ── 대출 ────────────────────────────────────────────
  '/loan/interest': (c) => personal(c, (c) => {
    const list = activeLoans(c)
    if (!list.length) return [noLoan]
    return [
      { kind: 'ctx', text: `${asOf} 기준 · 모의` },
      { kind: 'table', headers: ['대출', '계좌번호', '대출 잔액', '적용 금리 (연)', '납입일', '납입 상태'], rows: list.map((l) => [`퍼스트뱅크 ${l.name}`, l.no, won(l.balance), `${l.rate}%`, `매월 ${l.payDay}일`, l.overdue ? `미납 — ${l.overdue.since} 납입분 ${won(l.overdue.amount)}` : '정상']) },
      ...list.filter((l) => l.overdue).flatMap((l): Block[] => [
        { kind: 'warn', text: `${l.overdue!.since} 납입분 이자 ${won(l.overdue!.amount)}이 납입되지 않았습니다. 내지 않은 금액에는 대출 금리에 연 3.00%p를 더한 지연배상금률(연 ${(Number(l.rate) + 3).toFixed(2)}%)이 적용됩니다.` },
        { kind: 'source', key: 'loan/11', label: '[대출 제11조]' },
        { kind: 'source', key: 'loan/12', label: '[대출 제12조]' },
      ]),
      { kind: 'note', text: '이자는 매월 납입일에 지정 입출금통장에서 자동이체로 출금합니다. 잔액이 부족하면 출금하지 않으며, 일부만 출금하지도 않습니다.' },
      { kind: 'warn', text: mock },
      { kind: 'form', account: 'loan', fields: [{ label: '납입 금액 (원)', type: 'number', placeholder: '모의 금액' }], submit: '이자 납입(모의)' },
      { kind: 'source', key: 'loan/6', label: '[대출 제6조]' },
    ]
  }),
  '/loan/repay': (c) => personal(c, (c) => {
    const list = activeLoans(c)
    if (!list.length) return [noLoan]
    return [
      { kind: 'ctx', text: `${asOf} 기준 · 모의` },
      loanTable(list),
      { kind: 'h', text: '만기 전에 갚으면 — 중도상환수수료' },
      { kind: 'table', headers: ['금리 방식', '수수료율'], rows: [['고정금리', '0.70%'], ['변동금리', '0.60%']] },
      { kind: 'note', text: '중도상환수수료 = 중도상환 금액 × 수수료율 × (잔여 일수 ÷ 대출 기간 일수). 대출 실행일부터 3년이 지나면 받지 않습니다. 중도상환은 영업점 또는 모바일뱅킹으로 신청합니다.' },
      { kind: 'warn', text: mock },
      { kind: 'form', account: 'loan', fields: [{ label: '상환 원금 (원)', type: 'number', placeholder: '모의 금액' }], submit: '상환 신청(모의)' },
      { kind: 'source', key: 'loan/9', label: '[대출 제9조]' },
    ]
  }),
  '/loan/08': (c) => [
    { kind: 'p', text: '한도대출(마이너스통장) 약정 한도의 증액을 신청합니다. 증액 여부와 한도는 심사 후 정해집니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '보유 중인 한도대출 약정이 없습니다.' } as Block]),
    noAdvice, { kind: 'handoff', label: '대출 상담 직원 연결 안내' }, { kind: 'source', key: 'loan/3', label: '[대출 제3조]' },
  ],
  '/loan/09': (c) => [
    { kind: 'p', text: '한도대출(마이너스통장) 약정을 해지합니다. 사용 중인 잔액을 모두 상환한 뒤 해지할 수 있습니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '보유 중인 한도대출 약정이 없습니다.' } as Block]),
    { kind: 'note', text: '약정 해지는 영업점 또는 모바일뱅킹으로 신청합니다. AI 상담은 신청을 접수하지 않습니다.' },
  ],
  '/loan/10': (c) => [
    { kind: 'p', text: '한도대출(마이너스통장) 약정 한도를 줄입니다. 한도를 줄이면 다시 늘릴 때 심사를 받아야 합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '보유 중인 한도대출 약정이 없습니다.' } as Block]),
    { kind: 'note', text: '한도 감액은 영업점 또는 모바일뱅킹으로 신청합니다. AI 상담은 신청을 접수하지 않습니다.' },
  ],
  '/loan/11': (c) => [
    { kind: 'p', text: '보유한 정기예금 · 정기적금을 담보로 받는 대출입니다. 예금을 해지하지 않고 자금을 마련할 때 이용합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '보유 중인 예금담보대출이 없습니다.' } as Block]),
    noAdvice, { kind: 'handoff', label: '대출 상담 직원 연결 안내' },
  ],
  '/loan/12': (c) => [
    { kind: 'p', text: '대출의 담보로 제공할 예금 계좌(질권설정 예정 계좌)를 미리 등록합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '등록된 질권설정 예정 계좌가 없습니다.' } as Block]),
    { kind: 'note', text: '등록은 영업점에서 본인 확인 후 처리합니다 (모의).' },
  ],
  '/loan/13': (c) => personal(c, (c) => {
    const list = allLoans(c)
    return [
      { kind: 'empty', text: '진행 중인 대출 신청이 없습니다.' },
      { kind: 'h', text: '약정 내역' },
      list.length ? { kind: 'table', headers: ['대출', '실행일', '만기일', '약정 원금', '금리 방식', '상환 방식', '상태'], rows: list.map((l) => [`퍼스트뱅크 ${l.name}`, l.executed, l.maturity, won(l.principal), l.rateType, l.method, l.status === '해지' ? `해지 (${l.closed} 완제)` : '정상']) } : noLoan,
    ]
  }),
  '/loan/14': (c) => personal(c, (c) => {
    const list = activeLoans(c)
    return [
      { kind: 'p', text: '대출 실행일부터 14일 이내에 대출계약을 철회할 수 있습니다. 철회하려면 대출 원금과 그때까지의 이자를 반환하며, 중도상환수수료는 받지 않습니다.' },
      list.length ? { kind: 'table', headers: ['대출', '실행일', '철회 가능 기간'], rows: list.map((l) => [`퍼스트뱅크 ${l.name}`, l.executed, '실행일부터 14일 — 지남']) } : noLoan,
      { kind: 'empty', text: '철회 신청 내역이 없습니다.' },
      { kind: 'source', key: 'loan/14', label: '[대출 제14조]' },
    ]
  }),
  '/loan/15': (c) => [
    { kind: 'p', text: '부동산담보대출 약정서에 전자서명합니다. 영업점에서 약정 서류를 안내받은 뒤 이용합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '전자서명할 약정서가 없습니다.' } as Block]),
    { kind: 'note', text: '퍼스트뱅크는 교육용 가상 은행으로 부동산담보대출을 취급하지 않습니다.' },
  ],
  '/loan/16': (c) => [
    { kind: 'p', text: '상각 처리된 대출채권에 대한 채무 면제 결과를 조회합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '조회할 채무면제 결과가 없습니다.' } as Block]),
  ],
  '/loan/17': (c) => personal(c, (c) => {
    const list = activeLoans(c)
    return [
      { kind: 'p', text: '취업 · 승진 · 소득 증가 · 신용 상태 개선 등 신용 상태가 좋아졌다고 인정되는 경우 대출 금리 인하를 요구할 수 있습니다. 은행은 요구를 받은 날부터 10영업일 이내에 수용 여부와 사유를 알립니다. 요구가 받아들여지지 않을 수 있습니다.' },
      list.length ? loanTable(list) : noLoan,
      ...(list.length ? [{ kind: 'warn', text: mock } as Block, { kind: 'form', account: 'loan', fields: [{ label: '신청 사유', type: 'select', options: ['취업 · 이직', '승진', '소득 증가', '신용 상태 개선'] }], submit: '금리인하 요구(모의)' } as Block] : []),
      { kind: 'source', key: 'loan/13', label: '[대출 제13조]' },
    ]
  }),
  '/loan/18': (c) => [
    { kind: 'p', text: '본인도 모르게 신규 대출이 실행되지 않도록 비대면 여신거래를 차단합니다. 해제는 영업점에서 본인 확인 후 가능합니다.' },
    ...(c === null ? [ask] : [{ kind: 'table', headers: ['구분', '상태'], rows: [['비대면 신규 대출', '차단 미신청'], ['카드론 · 현금서비스', '해당 없음']] } as Block]),
    { kind: 'warn', text: mock },
    { kind: 'form', fields: [{ label: '차단 범위', type: 'select', options: ['비대면 신규 대출 전체', '비대면 신용대출'] }], submit: '차단 신청(모의)' },
  ],
  '/loan/19': (c) => personal(c, (c) => {
    const rows: string[][] = []
    for (const l of allLoans(c)) {
      if (l.base) rows.push([`퍼스트뱅크 ${l.name}`, '금리 변동 예정', `${l.base.nextReset} — ${l.base.cycle}개월 주기 변동. 변동일 직전 영업일의 ${l.base.code} 공시값으로 다음 금리가 정해집니다.`])
      if (l.overdue) rows.push([`퍼스트뱅크 ${l.name}`, '이자 미납', `${l.overdue.since} 납입분 ${won(l.overdue.amount)} 미납. 내지 않은 금액에 지연배상금이 붙습니다.`])
      if (l.status === '정상') rows.push([`퍼스트뱅크 ${l.name}`, '만기 안내', `만기일 ${l.maturity}. 기한 연장은 만기일 1개월 전부터 신청할 수 있습니다.`])
      if (l.status === '해지') rows.push([`퍼스트뱅크 ${l.name}`, '완제', `${l.closed} 만기 완제로 약정이 종료되었습니다.`])
    }
    return [
      { kind: 'ctx', text: `${asOf} 기준 · 모의` },
      rows.length ? { kind: 'table', headers: ['대출', '통지 구분', '내용'], rows } : { kind: 'empty', text: '확인할 주요 통지사항이 없습니다.' },
      ...(allLoans(c).some((l) => l.overdue) ? [{ kind: 'note', text: '이자를 1개월간 계속 내지 않는 등의 사유가 생기면 기한의 이익을 잃을 수 있으며, 은행은 그날의 7영업일 전까지 문자와 서면으로 통지합니다. 구체적인 결과는 상담 직원에게 확인하세요.' } as Block, { kind: 'source', key: 'loan/12', label: '[대출 제12조]' } as Block, { kind: 'handoff', label: '상담원 연결 안내' } as Block] : []),
      ...(allLoans(c).some((l) => l.base) ? [{ kind: 'source', key: 'loan/5', label: '[대출 제5조]' } as Block] : []),
    ]
  }),

  // ── 신탁 ────────────────────────────────────────────
  '/trust/01': () => [
    { kind: 'info', text: '퍼스트뱅크는 교육용 가상 은행으로 신탁 상품을 판매하지 않습니다. 아래는 신탁 분류 안내입니다.' },
    { kind: 'table', headers: ['분류', '설명'], rows: [['금전신탁', '돈을 맡기고 운용 수익을 돌려받는 신탁'], ['재산신탁', '부동산 · 유가증권 등 재산을 맡기는 신탁'], ['종합재산신탁', '금전과 재산을 함께 맡기는 신탁']] },
    { kind: 'note', text: '신탁은 예금자보호 대상이 아니며 원금이 보장되지 않을 수 있습니다. 상품 가입 권유가 아닙니다.' },
  ],
  '/trust/02': () => [
    { kind: 'p', text: '특정금전신탁(MMT/CMT)은 고객이 지정한 단기 금융상품으로 운용하는 수시입출금식 신탁입니다.' },
    { kind: 'table', headers: ['구분', '안내'], rows: [['운용 대상', '고객이 지정한 단기 금융상품'], ['입출금', '수시 입출금 (모의)'], ['예금자보호', '보호 대상 아님']] },
    { kind: 'info', text: '퍼스트뱅크는 교육용 가상 은행으로 신탁 상품을 판매하지 않습니다.' },
  ],
  '/trust/03': (c) => [
    { kind: 'p', text: '연금저축신탁을 해지할 때 받을 예상 금액과 세금을 조회합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '보유 중인 연금저축신탁이 없습니다.' } as Block]),
  ],
  '/trust/04': (c) => [
    { kind: 'p', text: '연금저축신탁의 연금 수령을 시작하거나, 수령 조건을 조회합니다.' },
    ...(c === null ? [ask] : [{ kind: 'empty', text: '보유 중인 연금저축신탁이 없습니다.' } as Block]),
  ],
  '/trust/10': () => [
    { kind: 'p', text: '스튜어드십 코드는 기관투자자가 고객 자산을 맡은 수탁자로서 책임을 다하기 위해 지키는 행동 원칙입니다.' },
    { kind: 'table', headers: ['원칙', '내용'], rows: [['1', '수탁자 책임 정책 제정 · 공개'], ['2', '이해상충 방지 정책 제정 · 공개'], ['3', '투자대상회사 점검'], ['4', '수탁자 책임 활동의 내부 지침'], ['5', '의결권 정책 · 행사 내역 공개'], ['6', '활동 내역의 정기 보고'], ['7', '역량 · 전문성 확보']] },
    { kind: 'note', text: '퍼스트뱅크는 교육용 가상 은행으로 수탁자 책임 활동 내역이 없습니다.' },
  ],

  // ── 마이페이지 ──────────────────────────────────────
  '/my/basket': (c) => [
    ...(c === null ? [ask] : [{ kind: 'empty', text: '상품바구니에 담은 상품이 없습니다.' } as Block]),
    { kind: 'note', text: '상품 정보 비교 화면에서 상품을 살펴볼 수 있습니다. 비교 순서는 추천이 아닙니다.' },
    { kind: 'link', to: '/products', label: '상품 정보 비교' },
  ],
  '/my/coupons': (c) => [
    ...(c === null ? [ask] : [{ kind: 'empty', text: '사용할 수 있는 쿠폰이 없습니다.' } as Block]),
    { kind: 'note', text: '교육용 가상 은행으로 금리 우대 · 수수료 면제 쿠폰을 발급하지 않습니다.' },
  ],
  '/my/certificates': (c) => personal(c, (c) => {
    const rows: string[][] = deposits(c).map((a) => ['예금잔액증명서', `퍼스트뱅크 ${a.name} ${a.no}`, '즉시 (모의)'])
    for (const l of allLoans(c)) rows.push(l.status === '해지' ? ['부채완제확인서', `퍼스트뱅크 ${l.name} ${l.no}`, '즉시 (모의)'] : ['부채증명서', `퍼스트뱅크 ${l.name} ${l.no}`, '즉시 (모의)'])
    rows.push(['금융거래확인서', '보유 계좌 전체', '즉시 (모의)'])
    return [
      { kind: 'h', text: '발급할 수 있는 증명서' },
      { kind: 'table', headers: ['증명서', '대상', '발급'], rows },
      { kind: 'warn', text: mock },
      { kind: 'form', fields: [{ label: '증명서', type: 'select', options: rows.map((r) => `${r[0]} · ${r[1]}`) }, { label: '기준일', type: 'date' }], submit: '발급(모의)' },
    ]
  }),
  '/my/report': () => [
    { kind: 'table', headers: ['신고 유형', '처리'], rows: [['통장 · 도장 분실', '분실 신고 후 영업점에서 재발급'], ['보안매체 분실', '즉시 이용 정지 후 재발급'], ['전기통신금융사기 피해', '지급정지 요청 — 범죄 이용이 의심되는 계좌는 지급이 정지될 수 있습니다']] },
    { kind: 'warn', text: mock },
    { kind: 'form', fields: [{ label: '신고 유형', type: 'select', options: ['통장 · 도장 분실', '보안매체 분실', '전기통신금융사기 피해'] }], submit: '신고(모의)' },
    { kind: 'note', text: '긴급한 사고는 상담원에게 바로 연결하세요. AI 상담은 사고 신고를 접수하지 않습니다.' },
    { kind: 'handoff', label: '상담원 연결 안내' },
    { kind: 'source', key: 'deposit/17', label: '[예금 제17조]' },
  ],
  '/my/benefits': () => [
    { kind: 'h', text: '모든 고객에게 적용되는 수수료 면제' },
    { kind: 'table', headers: ['항목', '안내'], rows: [['온라인 이체 수수료', '당행 · 타행 모두 면제'], ['ATM 당행 이체', '면제'], ['영업점 당행 이체', '면제'], ['적금 자동납입 · 대출 이자 자동납입', '수수료 없음']] },
    { kind: 'source', key: 'deposit/5', label: '[예금 제5조]' },
    { kind: 'note', text: '교육용 가상 은행으로 고객 등급별 우대 서비스를 운영하지 않습니다.' },
  ],
  '/my/credit': (c) => personal(c, (c) => [
    { kind: 'table', headers: ['항목', '내용'], rows: [
      ['금융소비자 정보 확인(적합성)', suitability[c].state === '확인완료' ? `확인완료 (${suitability[c].at})` : '미확인'],
      ['신용점수', '이 화면에서 제공하지 않습니다'],
    ] },
    { kind: 'note', text: '금융소비자 정보(소득 · 재산 · 부채 · 신용) 확인은 대출 상담 직원이 상담 전에 진행합니다. AI 상담은 이 정보로 대출 가능 여부를 판단하지 않습니다.' },
    { kind: 'note', text: '연체 사실은 관계 법령에 따라 신용정보집중기관에 등록될 수 있습니다 [대출 제12조].' },
  ]),
  '/my/data': (c) => personal(c, (c) => [
    { kind: 'h', text: '본인정보 이용 내역' },
    { kind: 'table', headers: ['이용 목적', '이용 항목', '일자'], rows: [
      ['AI 금융정보 상담 — 본인 조회', '계좌 · 대출 · 거래 내역 (본인 것만)', '상담 이용 시'],
      ...(suitability[c].at ? [['대출 상담 — 금융소비자 정보 확인', '소득 · 재산 · 부채 · 신용', suitability[c].at]] : []),
    ] },
    { kind: 'h', text: '제3자 제공 내역' },
    { kind: 'empty', text: '제3자에게 제공된 본인정보가 없습니다.' },
  ]),
  '/my/group-data': (c) => [
    ...(c === null ? [ask] : [{ kind: 'empty', text: '그룹사 간 고객정보 제공 내역이 없습니다.' } as Block]),
    { kind: 'note', text: '퍼스트뱅크는 교육용 가상 은행으로 그룹사가 없습니다.' },
  ],
}
