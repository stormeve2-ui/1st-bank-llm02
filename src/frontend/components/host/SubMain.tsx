'use client'

/**
 * 서브메인 — 그룹 루트(`/inquiry` · `/transfer` · `/bills` · `/fx` · `/catalog` 등)
 *
 * GNB 대메뉴를 누르면 첫 하위 메뉴로 바로 보내지 않고 이 화면으로 온다.
 * 하위 메뉴의 내용을 요약한 패널로 구성한다 (버튼 나열이 아니다). 패널의 "자세히"가 해당 하위 메뉴로 간다.
 *
 * 원칙 (hostPages.ts 와 같다)
 *  - 개인 데이터는 banking.ts 의 시드 사본에서만 꺼낸다. 고객 미선택이면 선택 안내만 보인다
 *  - 시드에 없는 기록(공과금 · 환전 · 예약 등)은 지어내지 않고 "0건"으로 보인다
 *  - 금리 · 환율은 기준시각과 함께만 보인다. 상품 나열 순서는 추천이 아니다
 *  - 가입 권유 · 대출 가부 · 한도 · 금리 확정 · 금리 전망 · 연체 결과 단정 문구를 쓰지 않는다
 */
import type { CSSProperties, ReactNode } from 'react'
import { ArrowRight, ChevronRight, FileText, Info, MessageCircle, UserRound } from 'lucide-react'
import { accountInfo, asOf, cofixRates, cofixTime, depositRates, depositTime, disclosure, fxRates, loanInfo, transactions, won } from '@/lib/banking'
import { groupIntros, menuGroups } from '@/lib/menus'
import { depositSlug, productPath } from '@/lib/products'
import { Breadcrumb, Button, Heading, NavLink, type Navigate, type OpenAI } from '@/components/ui'

type Group = (typeof menuGroups)[number]
type Ctx = { c: number | null; go: Navigate; openAI: OpenAI }

const dDay = (date: string) => Math.round((Date.parse(date) - Date.parse(asOf)) / 86400000)
const stamp = (time: string) => <small className="sum-stamp">({time})</small>

/** 요약 패널 — 제목 · 자세히 링크 · 본문. wide 는 두 칸을 차지한다.
 *  to 가 있으면 카드 전체가 링크다 — "자세히"의 ::after 를 카드 전면으로 늘린다(stretched link).
 *  카드 안의 다른 링크 · 버튼(약관 칩 · 고객 선택 · 상태 링크)은 z-index 로 그 위에 올려 따로 눌린다 */
function Panel({ title, to, go, wide, tall, children }: { title: string; to?: string; go: Navigate; wide?: boolean; tall?: boolean; children: ReactNode }) {
  return <section className={`sum-panel panel ${wide ? 'wide' : ''} ${tall ? 'tall' : ''} ${to ? 'linked' : ''}`}>
    <header className="sum-panel-head"><Heading as="h3">{title}</Heading>
      {to && <NavLink className="sum-more" to={to} go={go} aria-label={`${title} 자세히`}>자세히<ChevronRight size={15} /></NavLink>}</header>
    {children}
  </section>
}

/** 라벨 · 값 두 열 목록 */
function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return <dl className="sum-rows">{rows.map(([label, value], i) => <div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="sum-empty">{children}</p>
}

function AskCustomer({ go }: { go: Navigate }) {
  return <div className="sum-ask"><UserRound size={18} /><p>고객을 선택하면 보유 내역을 요약해 보여 드립니다.</p><NavLink className="text-link" to="/select" go={go}>고객 선택<ChevronRight size={15} /></NavLink></div>
}

function Note({ children }: { children: ReactNode }) {
  return <p className="sum-note"><Info size={14} />{children}</p>
}

function Source({ k, label, openAI }: { k: string; label: string; openAI: OpenAI }) {
  return <Button className="chip source-chip" onClick={() => openAI('source', k)}><FileText size={14} />{label}</Button>
}

// ── 공용 요약 조각 ─────────────────────────────────────
/** 고시 금리 한눈에 — 큰 숫자 카드. 계약기간순이며 순위 · 추천 표시를 붙이지 않는다 */
function RateSpotlight({ to, go, note }: { to: string; go: Navigate; note?: string }) {
  return <section className="sm-spot" aria-labelledby="sm-spot-title">
    <div className="sm-spot-label">
      <Heading id="sm-spot-title" as="h3">고시 금리<br />한눈에</Heading>
      <p>새로 가입하는 상품에 적용하는 금리</p>
      <small>계약기간순 · 순서는 추천이 아닙니다</small>
      <NavLink className="sm-spot-more" to={to} go={go}>금리 전체 보기<ChevronRight size={14} /></NavLink>
    </div>
    <ul className="sm-spot-cards">{depositRates.map((r, i) => <li key={i} style={{ '--i': i } as CSSProperties}><NavLink to={productPath(depositSlug(r.name))} go={go}>
      <span className="sm-spot-name">{r.name}{r.term ? <em>{r.term}개월</em> : <em>수시입출</em>}</span>
      <b className="sm-spot-rate"><small>연</small>{r.rate.toFixed(2)}<small>%</small></b>
      <span className="sm-spot-stamp">{depositTime} 기준</span>
    </NavLink></li>)}</ul>
    {note && <p className="sm-spot-note"><Info size={14} />{note}</p>}
  </section>
}
function Cofix() {
  return <Rows rows={cofixRates.map(([name, rate]) => [name, <span className="number-date"><b>{rate}</b> {stamp(cofixTime)}</span>])} />
}
function MyDeposits({ c, go }: Ctx) {
  if (c === null) return <AskCustomer go={go} />
  const list = accountInfo[c] ?? []
  return <Rows rows={list.map((a) => [<>{a.name}<small className="sum-sub">{a.no}{a.restricted ? ' · 한도제한계좌' : ''}</small></>,
    <span className="sum-balance"><b>{won(a.balance)}</b>{a.type === '입출금' && <NavLink className="sum-transfer" to={`/transfer/account?from=${encodeURIComponent(a.no)}`} go={go}>이체</NavLink>}</span>])} />
}
function MyLoans({ c, go }: Ctx) {
  if (c === null) return <AskCustomer go={go} />
  const list = (loanInfo[c] ?? []).filter((l) => l.status === '정상')
  if (!list.length) return <Empty>보유 중인 대출이 없습니다.</Empty>
  return <Rows rows={list.map((l) => [<>{l.name}<small className="sum-sub">{l.rateType} · {l.method} · 매월 {l.payDay}일 이자 납입</small></>,
    <span className="number-date"><b>{won(l.balance)}</b><small className="sum-sub">연 {l.rate}% (적용)</small></span>])} />
}

// ── 그룹별 화면 ───────────────────────────────────────
function Inquiry(ctx: Ctx) {
  const { c, go, openAI } = ctx
  const deposits = c === null ? [] : accountInfo[c] ?? []
  const loans = c === null ? [] : (loanInfo[c] ?? []).filter((l) => l.status === '정상')
  const due = [...deposits.filter((a) => a.maturity).map((a) => [a.name, a.maturity]), ...loans.map((l) => [l.name, l.maturity])].sort((a, b) => a[1].localeCompare(b[1]))
  const recent = c === null ? [] : transactions[c].slice().sort((a, b) => b[1].localeCompare(a[1])).slice(0, 4)
  const closed = c === null ? [] : (loanInfo[c] ?? []).filter((l) => l.status === '해지')
  return <>
    {c !== null && <div className="sum-stats">
      <div><span>예금 합계</span><b>{won(deposits.reduce((t, a) => t + a.balance, 0))}</b><small>{deposits.length}계좌</small></div>
      <div><span>대출 잔액</span><b>{won(loans.reduce((t, l) => t + l.balance, 0))}</b><small>{loans.length}건</small></div>
      <div><span>가장 가까운 만기</span><b>{due[0] ? `D-${dDay(due[0][1])}` : '—'}</b><small>{due[0] ? `${due[0][0]} · ${due[0][1]}` : '만기 상품 없음'}</small></div>
      <div><span>기준일</span><b>{asOf}</b><small>모의 데이터</small></div>
    </div>}
    <div className="sum-grid">
      <Panel title="계좌조회" to="/inquiry/accounts" go={go}><MyDeposits {...ctx} />{c !== null && loans.length > 0 && <Note>대출 {loans.length}건은 대출계좌조회에서 확인할 수 있습니다.</Note>}</Panel>
      <Panel title="최근 거래내역" to="/inquiry/transactions" go={go}>
        {c === null ? <AskCustomer go={go} /> : recent.length ? <Rows rows={recent.map(([name, time, type, , amount, , state]) =>
          [<>{type}<small className="sum-sub">{name} · {time}</small></>, <span className={`sum-amount ${type === '입금' ? 'in' : ''}`}>{type === '입금' ? '+' : '−'}{won(amount)}{state !== '완료' && <small className="sum-flag">{state}</small>}</span>])} /> : <Empty>거래내역이 없습니다.</Empty>}
      </Panel>
      <Panel title="기일도래현황" to="/inquiry/due" go={go}>
        {c === null ? <AskCustomer go={go} /> : due.length ? <Rows rows={due.map(([name, date]) => [<>{name}<small className="sum-sub">만기일 {date}</small></>, <b>D-{dDay(date)}</b>])} /> : <Empty>만기가 정해진 상품이 없습니다.</Empty>}
      </Panel>
      <Panel title="계좌 상태 조회" go={go}>
        <div className="sum-status">
          <NavLink to="/inquiry/dormant" go={go}><span>거래중지 · 휴면계좌</span><b>{c === null ? '—' : '0건'}</b></NavLink>
          <NavLink to="/inquiry/closed" go={go}><span>해지계좌</span><b>{c === null ? '—' : `${closed.length}건`}</b></NavLink>
          <NavLink to="/inquiry/tax" go={go}><span>세금우대 · 비과세</span><b>{c === null ? '—' : '0건'}</b></NavLink>
        </div>
        <div className="sum-sources"><Source k="deposit/15" label="[예금 제15조] 휴면계좌" openAI={openAI} /><Source k="deposit/13" label="[예금 제13조] 세금 및 세금우대" openAI={openAI} /></div>
      </Panel>
    </div>
    <RateSpotlight to="/inquiry/rates" go={go} note="온라인 이체 수수료는 당행 · 타행 모두 면제입니다. 계좌의 약정이율은 고시 금리와 다를 수 있습니다." />
  </>
}

function Transfer(ctx: Ctx) {
  const { c, go, openAI } = ctx
  const demand = c === null ? [] : (accountInfo[c] ?? []).filter((a) => a.type === '입출금')
  const restricted = demand.some((a) => a.restricted)
  const sent = c === null ? [] : transactions[c].filter((t) => t[2] === '이체출금').sort((a, b) => b[1].localeCompare(a[1])).slice(0, 3)
  const auto = c === null ? [] : transactions[c].filter((t) => t[3] === '자동이체' && t[2] !== '입금')
  return <div className="sum-grid">
    <Panel title="출금 가능 계좌" to="/transfer/account" go={go}>
      {c === null ? <AskCustomer go={go} /> : <Rows rows={demand.map((a) => [<>{a.name}<small className="sum-sub">{a.no}</small></>, <b>{won(a.balance)}</b>])} />}
      {c !== null && <Note>{restricted ? '한도제한계좌는 온라인 이체가 1일 100만원까지입니다.' : '온라인 이체 한도는 1회 1,000만원 · 1일 5,000만원 범위에서 정한 금액입니다.'}</Note>}
    </Panel>
    <Panel title="최근 이체 결과" to="/transfer/results" go={go}>
      {c === null ? <AskCustomer go={go} /> : sent.length ? <Rows rows={sent.map(([, time, , channel, amount, fee, state]) =>
        [<>{channel} 이체<small className="sum-sub">{time}{fee ? ` · 수수료 ${won(fee)}` : ''}</small></>, <span className="sum-amount">{won(amount)}{state !== '완료' && <small className="sum-flag">{state}</small>}</span>])} /> : <Empty>이체 내역이 없습니다.</Empty>}
    </Panel>
    <Panel title="자동이체 · 예약이체" to="/transfer/auto" go={go}>
      {c === null ? <AskCustomer go={go} /> : auto.length ? <Rows rows={auto.map(([name, time, type, , amount]) => [<>{type}<small className="sum-sub">{name} · 최근 {time.slice(0, 10)}</small></>, won(amount)])} /> : <Empty>등록된 자동이체가 없습니다.</Empty>}
    </Panel>
    <Panel title="이체 한도 · 수수료" to="/inquiry/rates?tab=limits" go={go}>
      <Rows rows={[['온라인', '1회 1,000만원 · 1일 5,000만원 · 수수료 면제'], ['ATM', '1회 600만원 · 1일 3,000만원'], ['ATM 타행 수수료', '영업시간 내 500원 · 외 800원'], ['한도제한계좌', '온라인 · ATM 1일 100만원']]} />
      <div className="sum-sources"><Source k="deposit/5" label="[예금 제5조]" openAI={openAI} /><Source k="deposit/6" label="[예금 제6조]" openAI={openAI} /></div>
    </Panel>
    <Panel title="착오송금 조회 / 반환" to="/transfer/return" go={go} wide>
      <p className="sum-copy">받는 계좌나 금액을 잘못 입력해 이체했다면 자금 반환 청구를 신청할 수 있습니다. 반환은 수취인이 동의해야만 이루어지며, 처리가 끝난 이체는 취소할 수 없습니다. 예약이체는 실행 전까지 취소할 수 있습니다.</p>
      <div className="sum-sources"><Source k="deposit/7" label="[예금 제7조] 착오송금" openAI={openAI} /></div>
    </Panel>
    <Panel title="그 밖의 이체 서비스" to="/transfer/other" go={go} wide>
      <Rows rows={[['다계좌이체', '여러 계좌로 한 번에 이체'], ['지연이체 · 입금계좌지정', '사기 피해 예방용 이체 제한'], ['계좌이동', '자동이체 출금 계좌를 한 번에 변경'], ['연금계좌이체 · 간편 에스크로', '연금계좌 납입 · 중고거래 대금 보관']]} />
    </Panel>
  </div>
}

function Bills({ c, go }: Ctx) {
  const kinds: [string, string, string][] = [
    ['지로 · 생활요금', '지로번호 · 전자납부번호', '/bills/02'], ['지방세', '전자납부번호', '/bills/03'], ['국세 · 관세', '전자납부번호', '/bills/04'],
    ['범칙금 · 벌과금', '납부번호', '/bills/05'], ['대학등록금', '학교 · 학번', '/bills/06'], ['4대 보험료', '고지서 번호', '/bills/07'], ['아파트관리비', '아파트 · 동호수', '/bills/08'],
  ]
  return <div className="sum-grid">
    <Panel title="My공과금" to="/bills/my" go={go}>
      {c === null ? <AskCustomer go={go} /> : <Rows rows={[['등록된 공과금', '0건'], ['자동납부', '0건'], ['이번 달 납부', '0건']]} />}
    </Panel>
    <Panel title="예약 납부" to="/bills/09" go={go}>
      {c === null ? <AskCustomer go={go} /> : <Empty>예약된 지로 · 공과금 납부가 없습니다.</Empty>}
      <Note>예약 납부는 지정한 날짜에 출금 계좌 잔액이 있어야 처리되며, 실행 전에는 취소할 수 있습니다.</Note>
    </Panel>
    <Panel title="납부할 수 있는 공과금" go={go} wide>
      <ul className="sum-links">{kinds.map(([label, id, to]) => <li key={to}><NavLink to={to} go={go}><b>{label}</b><span>{id}</span><ChevronRight size={15} /></NavLink></li>)}</ul>
    </Panel>
    <Panel title="납부 절차" go={go}>
      <ol className="sum-steps"><li>고지서 번호 입력</li><li>납부 금액 · 기한 확인</li><li>출금 계좌 선택 후 납부</li><li>결과는 예약납부조회에서 확인</li></ol>
      <Note>공과금 납부 수수료는 면제입니다 (모의).</Note>
    </Panel>
    <Panel title="지역개발채권" to="/bills/10" go={go}>
      <p className="sum-copy">자동차 신규 등록 · 각종 인허가 때 의무로 매입하는 채권입니다. 매입 후 즉시 매도하거나 만기까지 보유할 수 있습니다.</p>
      <Note>채권 매입 금액 · 할인율은 제공하지 않습니다.</Note>
    </Panel>
  </div>
}

function Fx({ c, go }: Ctx) {
  return <div className="sum-grid">
    <Panel title="오늘의 환율" to="/fx/rates" go={go} wide>
      <div className="sum-fx">{fxRates.map(([label, code, rate]) => <div key={code}><span>{label}</span><b>{rate}<small>원</small></b></div>)}</div>
      <p className="sum-stamp-line">매매기준율 · {depositTime} · 1회차</p>
      <Note>환율은 교육용 모의 값입니다. AI 상담은 환율을 안내하지 않습니다.</Note>
    </Panel>
    <Panel title="환전지갑" to="/fx/wallet" go={go}>
      {c === null ? <AskCustomer go={go} /> : <Empty>환전지갑에 보관 중인 외화가 없습니다.</Empty>}
    </Panel>
    <Panel title="외화송금" to="/fx/remit" go={go}>
      <ol className="sum-steps"><li>받는 분 정보 입력 (SWIFT · 계좌번호)</li><li>송금 금액 · 적용 환율 확인</li><li>출금 계좌 선택 후 신청</li><li>해외 은행 입금까지 영업일 1~3일 (모의)</li></ol>
    </Panel>
    <Panel title="그 밖의 외환 서비스" go={go} wide>
      <ul className="sum-links">{[['외화계좌이체', '본인 명의 외화예금 계좌 사이 이체', '/fx/transfer'], ['외환매매 예약서비스', '목표 환율에 도달하면 환전 처리', '/fx/reservation'], ['송금클럽', '자주 보내는 해외 수취인 등록 · 정기 송금', '/fx/club']]
        .map(([label, text, to]) => <li key={to}><NavLink to={to} go={go}><b>{label}</b><span>{text}</span><ChevronRight size={15} /></NavLink></li>)}</ul>
    </Panel>
  </div>
}

function Catalog({ go }: Ctx) {
  return <>
    <RateSpotlight to="/catalog/deposit" go={go} />
    <div className="sum-grid">
      <Panel title="대출 상품" to="/catalog/loan" go={go} tall>
        <Rows rows={[['직장인 신용대출', 'worker-loan'], ['일반 신용대출', 'general-loan']].map(([label, slug]) => [<NavLink className="text-link" to={productPath(slug)} go={go}>{label}<ChevronRight size={14} /></NavLink>, '변동 또는 고정 · 만기일시 · 원리금균등'])} />
        <p className="sum-subhead">대출 기준금리 (COFIX)</p>
        <Cofix />
        <Note>대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정됩니다.</Note>
      </Panel>
      <Panel title="신탁" to="/catalog/trust" go={go}>
        <p className="sum-copy">특정금전신탁 · 연금저축신탁 · 재산신탁의 분류를 안내합니다. 퍼스트뱅크는 신탁 상품을 판매하지 않습니다.</p>
      </Panel>
      <Panel title="보험" to="/catalog/insurance" go={go}>
        <p className="sum-copy">저축성 · 보장성 보험의 분류를 안내합니다. 퍼스트뱅크는 보험(방카슈랑스) 상품을 판매하지 않으며, 보험 상담은 판매 자격을 갖춘 직원만 할 수 있습니다.</p>
      </Panel>
      <Panel title="퇴직연금 / IRP" to="/catalog/pension" go={go} wide>
        <Rows rows={[['개인형 IRP', '퇴직금 수령 · 추가 납입 계좌'], ['확정기여형(DC)', '회사가 가입한 제도의 가입자 안내']]} />
      </Panel>
    </div>
    <p className="document-note"><Info size={16} />{disclosure}</p>
  </>
}

function Deposit(ctx: Ctx) {
  const { go, openAI } = ctx
  return <><RateSpotlight to="/deposit/products" go={go} /><div className="sum-grid">
    <Panel title="내 예금" to="/inquiry/accounts" go={go}><MyDeposits {...ctx} /></Panel>
    <Panel title="만기 전 해지 · 만기 후 이율" to="/deposit/close" go={go}>
      <Rows rows={[['1개월 미만 해지', '연 0.10%'], ['6개월 미만', '약정이율의 30%'], ['9개월 미만', '약정이율의 50%'], ['9개월 이상', '약정이율의 70%'], ['만기 후 1개월 이내', '약정이율의 50%']]} />
      <div className="sum-sources"><Source k="deposit/10" label="[예금 제10조] 중도해지" openAI={openAI} /><Source k="deposit/11" label="[예금 제11조] 만기 후 이율" openAI={openAI} /></div>
    </Panel>
  </div></>
}

function Loan(ctx: Ctx) {
  const { go, openAI } = ctx
  return <div className="sum-grid">
    <Panel title="내 대출" to="/loan/accounts" go={go}><MyLoans {...ctx} /></Panel>
    <Panel title="대출 기준금리 (COFIX)" to="/loan/rates" go={go}><Cofix /><Note>변동금리는 금리 변동일 직전 영업일의 공시값으로 정해집니다.</Note></Panel>
    <Panel title="상환 · 수수료 안내" to="/loan/repay" go={go} wide>
      <Rows rows={[['중도상환수수료율', '고정금리 0.70% · 변동금리 0.60%'], ['수수료 면제', '대출 실행일부터 3년 경과 후'], ['지연배상금률', '적용 대출 금리 + 연 3.00%p (최고 연 15.00%)'], ['계약 철회', '대출 실행일부터 14일 이내']]} />
      <div className="sum-sources"><Source k="loan/9" label="[대출 제9조]" openAI={openAI} /><Source k="loan/11" label="[대출 제11조]" openAI={openAI} /><Source k="loan/14" label="[대출 제14조]" openAI={openAI} /></div>
    </Panel>
  </div>
}

function My(ctx: Ctx) {
  const { c, go } = ctx
  const deposits = c === null ? [] : accountInfo[c] ?? []
  const loans = c === null ? [] : (loanInfo[c] ?? []).filter((l) => l.status === '정상')
  return <div className="sum-grid">
    <Panel title="나의 금융현황" to="/my/finance" go={go}>
      {c === null ? <AskCustomer go={go} /> : <Rows rows={[['예금', <b>{won(deposits.reduce((t, a) => t + a.balance, 0))} <small className="sum-sub">{deposits.length}건</small></b>], ['대출', <b>{won(loans.reduce((t, l) => t + l.balance, 0))} <small className="sum-sub">{loans.length}건</small></b>], ['기준일', `${asOf} · 모의`]]} />}
    </Panel>
    <Panel title="상품바구니 · 쿠폰함" to="/my/basket" go={go}>{c === null ? <AskCustomer go={go} /> : <Rows rows={[['상품바구니', '0건'], ['쿠폰함', '0건']]} />}</Panel>
    <Panel title="뱅킹관리 · 이체한도" to="/my/limits" go={go} wide><Rows rows={[['온라인 이체 한도', '1회 1,000만원 · 1일 5,000만원 범위'], ['ATM 이체 한도', '1회 600만원 · 1일 3,000만원']]} /></Panel>
  </div>
}

function Generic({ group, go }: Ctx & { group: Group }) {
  return <div className="sum-grid"><Panel title={`${group.label} 서비스`} go={go} wide>
    <ul className="sum-links">{group.items.map((item) => <li key={item.id}><NavLink to={item.path} go={go}><b>{item.label}</b><span /><ChevronRight size={15} /></NavLink></li>)}</ul>
  </Panel></div>
}

const views: Record<string, (ctx: Ctx) => ReactNode> = { inquiry: Inquiry, transfer: Transfer, bills: Bills, fx: Fx, catalog: Catalog, deposit: Deposit, loan: Loan, my: My }

export default function SubMain({ group, go, openAI, customer }: { group: Group; go: Navigate; openAI: OpenAI; customer: number | null }) {
  const ctx: Ctx = { c: customer, go, openAI }
  const View = views[group.root]
  const index = menuGroups.indexOf(group)
  const next = menuGroups[(index + 1) % menuGroups.length]
  return <main id="main" className="submain">
    <section className="sm-hero">
      <div className="container">
        <Breadcrumb title={group.label} go={go} />
        <div className="sm-hero-head">
          <span className="sm-eyebrow">퍼스트뱅크 인터넷뱅킹</span>
          <Heading as="h1">{group.label}</Heading>
          <p className="submain-intro">{groupIntros[group.root]}</p>
        </div>
      </div>
    </section>
    <section className="sm-body">
      <div className="container">
        {View ? <View {...ctx} /> : <Generic {...ctx} group={group} />}
      </div>
    </section>
    <section className="container sm-promos" aria-label="함께 이용하기">
      <button type="button" className="sm-promo ai" onClick={() => openAI()}>
        <span><small>약관 · 금리가 궁금하다면</small><b>AI 상담에게 물어보세요</b><em>근거 약관 조항과 기준시각을 함께 안내합니다<ArrowRight size={16} /></em></span>
        <span className="sm-promo-art" aria-hidden="true"><MessageCircle size={64} strokeWidth={1.3} /></span>
      </button>
      <NavLink className="sm-promo next" to={`/${next.root}`} go={go}>
        <span><small>다른 메뉴 둘러보기</small><b>{next.label}</b><em>{groupIntros[next.root]}<ArrowRight size={16} /></em></span>
        <span className="sm-promo-art" aria-hidden="true"><ChevronRight size={64} strokeWidth={1.3} /></span>
      </NavLink>
    </section>
  </main>
}
