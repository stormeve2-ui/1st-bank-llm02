'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Calculator, ChevronRight, CircleAlert, FileText, Info, Landmark, WalletCards } from 'lucide-react'
import { accounts, asOf, cofixRates, cofixTime, customers, depositRates, depositTime, disclosure, fxRates, notices, transactions, won } from '@/lib/banking'
import { menuGroups, menuItems } from '@/lib/menus'
import { hostPages } from '@/lib/hostPages'
import MenuPage from '@/components/host/MenuPage'
import { Breadcrumb, Button, Heading, Input, NavLink, Select, Table, type Navigate, type OpenAI } from '@/components/ui'

type Props = { path: string; query: URLSearchParams; go: Navigate; openAI: OpenAI; customer: number | null }

export function needsCustomer(path: string) {
  return /^\/(inquiry\/(?!rates)|transfer\/|my\/|deposit\/(?!products|branch)|loan\/(?!products))/.test(path)
}

/**
 * SCR-001 고객 선택 — 목록은 **API-006 `/customers`** 에서 온다.
 * 코드 상수 목록으로 대체하지 않는다: 그러면 D-08 DB 연결의 확인 지점이 사라진다 (D-02 API-006 주석).
 * 증분 1에서는 `DATABASE_URL` 미설정으로 500이 정상이며, 그 상태를 화면에 그대로 드러낸다.
 */
export function CustomerSelect({ customer, choose, go }: {
  customer: number | null
  choose: (index: number, customerId: string) => Promise<string | null>
  go: Navigate
}) {
  const [items, setItems] = useState<{ customerId: string; name: string; holdingsSummary?: string }[] | null>(null)
  const [loadError, setLoadError] = useState<string>()
  const [selected, setSelected] = useState<number | null>(customer)
  const [pending, setPending] = useState(false)
  const [sessionError, setSessionError] = useState<string>()

  useEffect(() => {
    let live = true
    fetch('/api/customers')
      .then(async (response) => {
        const payload = await response.json().catch(() => null)
        if (!live) return
        if (!response.ok) {
          setLoadError(payload?.error?.message || `고객 목록을 불러오지 못했습니다 (${payload?.error?.code || response.status}).`)
          return
        }
        setItems(payload?.data?.items ?? [])
      })
      .catch(() => { if (live) setLoadError('에이전트 서버에 연결하지 못했습니다.') })
    return () => { live = false }
  }, [])

  const list = items ?? []
  return <main id="main" className="container select-page">
    <NavLink to="/" go={go} className="back-link"><ArrowLeft size={17} />홈으로</NavLink>
    <section className="panel selection">
      <span className="tile-icon"><WalletCards size={25} /></span>
      <Heading as="h1">상담할 고객을 선택하세요</Heading>
      <p>교육용 합성 고객이며 실제 본인확인이 아닙니다.</p>
      {loadError ? <>
        <div className="alert danger"><CircleAlert size={18} /><div>
          <strong>고객 목록을 불러오지 못했습니다.</strong>
          <p>{loadError}</p>
        </div></div>
        <p className="context-note">고객 목록은 서버(API-006)에서 옵니다. 화면에 모의 목록을 넣어 두지 않습니다.</p>
      </> : items === null ? <p className="context-note">고객 목록을 불러오고 있습니다.</p> :
      !list.length ? <p className="empty">선택할 수 있는 고객이 없습니다.</p> :
      <form onSubmit={async (e) => {
        e.preventDefault()
        if (selected === null || pending) return
        setPending(true)
        setSessionError(undefined)
        const failure = await choose(selected, list[selected].customerId)
        setPending(false)
        if (failure) setSessionError(failure)
      }}>
        <fieldset disabled={pending}><legend className="sr-only">모의 고객</legend>{list.map((item, i) =>
          <label key={item.customerId} className={selected === i ? 'selected' : ''}>
            <Input type="radio" name="customer" checked={selected === i} onChange={() => setSelected(i)} />
            <strong>{item.name}</strong><span>보유: {item.holdingsSummary || '—'}</span>
          </label>)}</fieldset>
        {sessionError && <div className="alert danger"><CircleAlert size={18} /><p>{sessionError}</p></div>}
        <Button type="submit" variant="primary" disabled={selected === null || pending}>
          {pending ? '상담 세션을 만들고 있습니다' : <>선택한 고객으로 상담 시작 <ArrowRight size={16} /></>}
        </Button>
      </form>}
      <NavLink to="/" go={go} className="text-link">나중에 하기</NavLink>
    </section>
  </main>
}

function DepositTable({ sort = 'term', selected, change }: { sort?: string; selected?: number; change?: (index: number) => void }) {
  const data = depositRates.map((item, i) => ({ ...item, i }))
  data.sort((a, b) => sort === 'rate' ? b.rate - a.rate : sort === 'name' ? a.name.localeCompare(b.name, 'ko') : a.term - b.term)
  return <Table align={change ? ['center'] : undefined} headers={[...(change ? ['선택'] : []), '상품명', '계약기간', '고시 금리 (연)', '직전 대비 (%p)']} rows={data.map((item) => [
    ...(change ? [<Input aria-label={`${item.name} ${item.term || ''}개월 선택`} type="radio" name="rate" onChange={() => change(item.i)} checked={selected === item.i} />] : []),
    `퍼스트뱅크 ${item.name}`, item.term ? `${item.term}개월` : '—', <span className="number-date"><b>{item.rate.toFixed(2)}%</b><small> ({depositTime})</small></span>, item.change,
  ])} />
}
function CofixTable() {
  return <Table headers={['대출 기준금리', '금리 (연)', '직전 대비 (%p)']} rows={cofixRates.map(([name, rate, change]) => [name, <span className="number-date"><b>{rate}</b><small> ({cofixTime})</small></span>, change])} />
}
function Disclosure() {
  return <p className="document-note"><Info size={16} />{disclosure}</p>
}
function Compare({ go }: { go: Navigate }) {
  const [tab, setTab] = useState('예금')
  const [sort, setSort] = useState('term')
  const [selected, setSelected] = useState<number>()
  const item = selected === undefined ? undefined : depositRates[selected]
  return <>
    <div className="card-toolbar"><div className="tabs">{['예금', '대출'].map((label) => <Button key={label} aria-pressed={label === tab} onClick={() => { setTab(label); setSelected(undefined) }}>{label}</Button>)}</div>
      {tab === '예금' && <label>정렬 기준 <Select value={sort} onChange={(e) => setSort(e.target.value)}><option value="term">계약기간순</option><option value="name">상품명순</option><option value="rate">금리 높은 순</option></Select></label>}</div>
    <p className="context-note">{tab === '대출' ? '상품명순' : { term: '계약기간순', name: '상품명순', rate: '금리 높은 순' }[sort]}으로 나열했습니다. 순서는 추천이 아닙니다.</p>
    {tab === '예금' ? <DepositTable sort={sort} change={setSelected} selected={selected} /> :
      <Table headers={['상품명', '금리 방식', '상환 방식']} rows={['일반 신용대출', '직장인 신용대출'].map((name) => [`퍼스트뱅크 ${name}`, '변동 또는 고정', '만기일시 · 원리금균등'])} />}
    <Disclosure />
    {tab === '예금' && <Button variant="primary" disabled={!item?.term || item.name === '정기적금'} onClick={() => item && go(`/simulate?term=${item.term}&rate=${item.rate}`)}><Calculator size={18} />이 조건으로 계산해 보기</Button>}
  </>
}

function Simulation({ query }: { query: URLSearchParams }) {
  const [amount, setAmount] = useState('')
  const [term, setTerm] = useState(query.get('term') || '12')
  const [rate, setRate] = useState(query.get('rate') || '3.10')
  const [result, setResult] = useState<{ principal: number; months: number; rate: number; interest: number }>()
  return <>
    <p className="context-note">예금 가입 조건을 입력하면 단리 기준 만기 수령액을 모의 계산합니다.</p>
    <form className="bank-form" onSubmit={(e) => {
      e.preventDefault()
      const principal = Number(amount), months = Number(term), percent = Number(rate)
      if (principal > 0 && principal <= 1000000000000 && months > 0 && percent >= 0 && percent <= 100) setResult({ principal, months, rate: percent, interest: Math.floor(principal * percent / 100 * months / 12) })
    }}>
      <label>예금 원금 (원)<Input placeholder="예: 1000000" type="number" min={1} max={1000000000000} required value={amount} onChange={(e) => { setAmount(e.target.value); setResult(undefined) }} /></label>
      <label>계약기간<Select value={term} onChange={(e) => { setTerm(e.target.value); setResult(undefined) }}><option value="6">6개월</option><option value="12">12개월</option><option value="24">24개월</option></Select></label>
      <label>연 이율 (%)<Input type="number" min="0" max="100" step="0.01" required value={rate} onChange={(e) => { setRate(e.target.value); setResult(undefined) }} /></label>
      <Button variant="primary" type="submit" disabled={!Number(amount) || rate === ''}><Calculator size={18} />계산하기</Button>
    </form>
    {result && <div className="calc-result" aria-live="polite"><Heading as="h3">예상 만기 수령액 (세전)</Heading><span className="number-date"><strong>{won(result.principal + result.interest)}</strong><small> ({asOf} 기준 · 모의)</small></span>
      <p>예상 이자 {won(result.interest)}</p><p>계산식: {won(result.principal)} × {result.rate}% × {result.months}개월 ÷ 12 (원 미만 버림)</p></div>}
    <Disclosure />
  </>
}

function RatePage({ query, openAI }: Pick<Props, 'query' | 'openAI'>) {
  const [tab, setTab] = useState(query.get('tab') || 'rates')
  return <>
    <div className="tabs">{[['rates', '금리 조회'], ['fees', '수수료 조회'], ['limits', '이체한도 조회']].map(([key, label]) => <Button key={key} onClick={() => setTab(key)} aria-pressed={tab === key}>{label}</Button>)}</div>
    {tab === 'rates' ? <><Heading as="h3" className="table-title">예금 고시 금리</Heading><DepositTable /><Heading as="h3" className="table-title">대출 기준금리 (COFIX)</Heading><CofixTable /><Disclosure /></> : <>
      {tab === 'fees' ? <Table headers={['매체', '당행 이체', '타행 이체']} rows={[[ '온라인', '면제', '면제' ], ['ATM', '면제', '영업시간 내 500원 · 영업시간 외 800원'], ['영업점', '면제', '10만원 이하 500원 · 100만원 이하 2,000원 · 100만원 초과 3,000원']]} /> :
        <Table headers={['구분', '1회 한도', '1일 한도']} rows={[[ '온라인', '1,000만원', '5,000만원' ], ['ATM', '600만원', '3,000만원'], ['한도제한계좌(온라인 · ATM)', '—', '100만원']]} />}
      <Button className="chip source-chip" onClick={() => openAI('source', `deposit/${tab === 'fees' ? 5 : 6}`)}><FileText size={16} />[예금 제{tab === 'fees' ? 5 : 6}조]<ChevronRight size={15} /></Button>
    </>}
  </>
}

function Personal({ path, go, customer }: Pick<Props, 'path' | 'go' | 'customer'>) {
  const [tab, setTab] = useState(path.startsWith('/loan') ? '대출' : '예금')
  const [period, setPeriod] = useState('month')
  const [kind, setKind] = useState('')
  if (customer === null) return <p className="empty">고객을 선택하면 보유 예금 · 대출을 보여 드립니다.</p>
  const list = accounts[customer]
  if (path === '/my/profile') return <Table headers={['항목', '내 정보 (모의)']} rows={[[ '이름', customers[customer].name ], ['연락처', `010-****-${['6789', '7890', '8901', '9012', '0123'][customer]}`]]} />
  if (path === '/my/finance' || path === '/my/assets') return <Table headers={['구분', '보유 건수', `합계 (${asOf} 기준 · 모의)`]} rows={['예금', '대출'].map((label) => {
    const bucket = list.filter((a) => (a[1] === '신용대출') === (label === '대출'))
    return [label, `${bucket.length}건`, won(bucket.reduce((total, a) => total + a[2], 0))]
  })} />
  if (path === '/inquiry/due') return <Table headers={['보유 상품', '만기일', `잔여일 (${asOf} 기준)`]} rows={list.filter((a) => a[4]).map((a) => [a[0], a[4], `D-${Math.round((Date.parse(a[4]) - Date.parse(asOf)) / 86400000)}`])} />
  if (path.includes('transactions') || path.includes('/results') || path === '/transfer/auto' || path === '/transfer/scheduled') {
    const filtered = transactions[customer].filter((t) => (!kind || t[0] === kind) && (period === 'all' || t[1] >= '2026-11-10') &&
      (!path.startsWith('/loan') || t[2] === '대출이자납입') &&
      (!path.endsWith('results') || t[2] === '이체출금') && (!path.endsWith('auto') || (t[3] === '자동이체' && t[2] !== '입금')) &&
      (!path.endsWith('scheduled') || (customer === 4 && t[6] === '취소')))
    return <><div className="card-toolbar filters"><label>계좌<Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">전체 계좌</option>{list.map((a) => <option key={a[0]}>{a[0]}</option>)}</Select></label><label>조회 기간<Select value={period} onChange={(e) => setPeriod(e.target.value)}><option value="month">최근 1개월</option><option value="all">전체</option></Select></label></div>
      <p className="context-note">{asOf} 기준 · 모의</p>
      <Table headers={['상품', '거래 일시', '거래 구분', '매체', '금액', '수수료', '상태']} rows={filtered.slice().sort((a, b) => b[1].localeCompare(a[1])).map(([name, time, type, channel, amount, fee, state]) => [name, time, type, channel, won(amount), won(fee), state])} /></>
  }
  const loanOnly = path.startsWith('/loan')
  if (!loanOnly && !['/inquiry/accounts', '/transfer/switch'].includes(path)) {
    if (path === '/inquiry/closed' && customer === 4) return <Table headers={['상품명', '실행일', '상태']} rows={[[ '일반 신용대출', '2021-12-27', '2024-12-27 만기 완제' ]]} />
    return <p className="empty">표시할 내역이 없습니다.</p>
  }
  const filtered = list.filter((a) => (a[1] === '신용대출') === (tab === '대출'))
  return <>
    {!loanOnly && <div className="tabs">{['예금', '대출'].map((label) => <Button key={label} aria-pressed={label === tab} onClick={() => setTab(label)}>{label}</Button>)}</div>}
    <p className="context-note">{customers[customer].name}님의 보유 상품 · {asOf} 기준 · 모의</p>
    <Table headers={['상품명', '유형', '잔액', '적용 이율 (연)', '만기일']} rows={filtered.map(([name, type, amount, rate, maturity]) => [
      <NavLink className="text-link" to={loanOnly ? '/loan/transactions' : '/inquiry/transactions'} go={go}>퍼스트뱅크 {name}<ChevronRight size={15} /></NavLink>,
      type, won(amount), <span className="number-date"><b>{rate}%</b><small> ({type === '신용대출' || type === '입출금' ? '적용' : '약정'})</small></span>, maturity || '—',
    ])} />
    {path === '/loan/rates' && <><p className="context-note">{customer === 0 ? '적용 기준금리 3.12% + 가산 2.40%p − 우대 0.30%p = 5.22%. 변동일 직전 영업일의 공시값으로 다음 금리가 정해집니다.' : '변동 기준금리 구성 내역이 없습니다.'}</p><CofixTable /><Disclosure /></>}
  </>
}

function MockForm({ customer, path }: Pick<Props, 'customer' | 'path'>) {
  const [done, setDone] = useState(false)
  const transfer = path.startsWith('/transfer')
  return <>
    <div className="alert warning"><CircleAlert size={18} /><p>모의 화면입니다. 실제 거래는 처리되지 않습니다.</p></div>
    <form className="bank-form" onSubmit={(e) => { e.preventDefault(); setDone(true) }} onChange={() => setDone(false)}>
      {customer !== null && <label>{transfer ? '출금 계좌' : '보유 상품'}<Select>{accounts[customer].filter((a) => !transfer || a[1] === '입출금').map((a) => <option key={a[0]}>{a[0]} · {won(a[2])}</option>)}</Select></label>}
      {transfer && <label>입금 은행<Select><option>당행</option><option>타행</option></Select></label>}
      <label>금액 (원)<Input type="number" min={1} max={customer === 3 && transfer ? 1000000 : 10000000} placeholder="모의 금액을 입력하세요" required /></label>
      <Button type="submit" variant="primary">확인(모의)</Button>
    </form>
    {transfer && <p className="context-note">온라인 이체 수수료는 면제됩니다.{customer === 3 ? ' 한도제한계좌의 온라인 이체는 1일 100만원까지입니다.' : ''}</p>}
    {done && <div className="alert" role="status"><Info size={18} /><p>모의 화면입니다. 입력한 내용은 저장되거나 처리되지 않았습니다.</p></div>}
  </>
}

export default function BankPages({ path, query, go, openAI, customer }: Props) {
  const group = menuGroups.find((g) => path.split('/')[1] === g.root)
  const entry = menuItems.find((item) => item.path === path)
  const selectedNotice = path.startsWith('/news/') ? notices[Number(path.split('/')[2]) - 1] : undefined
  const title = selectedNotice?.title || ({
    '/products': '상품 정보 비교', '/simulate': '계산 시뮬레이션', '/news': '새소식',
    '/branches': '영업점 찾기', '/about': '은행소개', '/inquiry/rates': '금리 · 수수료 안내',
    '/bills/my': 'My공과금',
  } as Record<string, string>)[path] || entry?.label || group?.label || '페이지를 찾을 수 없습니다'
  const personalExample = group?.root === 'inquiry' || [
    '/my/finance', '/my/profile', '/my/assets', '/transfer/results', '/transfer/scheduled',
    '/transfer/auto', '/transfer/switch', '/loan/accounts', '/loan/transactions', '/loan/details', '/loan/rates',
  ].includes(path)
  return <main id="main" className="container inner-page">
    <Breadcrumb title={title} parent={group?.label} go={go} />
    <header className="page-banner"><div><span>퍼스트뱅크 인터넷뱅킹</span><Heading as="h1">{title}</Heading></div><Landmark size={46} strokeWidth={1} /></header>
    <div className={`inner-grid ${group ? 'with-nav' : ''}`}>
      {group && <nav className="panel section-nav" aria-label={`${group.label} 메뉴`}><Heading>{group.label}</Heading>{group.items.map((item) => <NavLink to={item.path} go={go} key={item.id} aria-current={path === item.path ? 'page' : undefined}>{item.label}<ChevronRight size={15} /></NavLink>)}</nav>}
      <section className="panel inner-card">
        {path === '/products' ? <Compare go={go} /> :
          path === '/simulate' ? <Simulation query={query} /> :
          path === '/inquiry/rates' || path === '/my/limits' ? <RatePage key={path + query.toString()} query={path === '/my/limits' ? new URLSearchParams('tab=limits') : query} openAI={openAI} /> :
          selectedNotice ? <><time>{selectedNotice.date}</time><p className="article-copy">{selectedNotice.body}</p>{selectedNotice.source && <Button className="chip source-chip" onClick={() => openAI('source', selectedNotice.source)}><FileText size={17} />관련 약관<ChevronRight size={16} /></Button>}<NavLink className="back-link list-back" to="/news" go={go}><ArrowLeft size={16} />새소식 목록</NavLink></> :
          path === '/news' ? <div className="news-list">{notices.map((item, i) => <NavLink to={`/news/${i + 1}`} go={go} key={item.title}><span>{item.title}</span><time>{item.date}</time></NavLink>)}</div> :
          path === '/branches' || path === '/about' ? <><Heading as="h3">{path === '/branches' ? '교육용 영업점 안내' : '퍼스트뱅크 소개'}</Heading><p className="article-copy">퍼스트뱅크는 교육용 가상 금융기관입니다. 실제 영업점이나 금융 거래 서비스를 운영하지 않습니다.</p><Button variant="outline" onClick={() => openAI('handoff')}>상담원 연결 안내</Button></> :
          path === '/fx/rates' ? <><Heading as="h3">환율 고시표</Heading><Table headers={['통화', '매매기준율 (원)']} rows={fxRates.map(([label, , number]) => [label, <span className="number-date">{number} <small>({depositTime} · 1회차)</small></span>])} /><p className="document-note">이 환율은 교육용 모의 값입니다. AI 상담은 환율을 안내하지 않습니다.</p></> :
          ['/catalog/all', '/catalog/deposit', '/deposit/products', '/deposit/branch'].includes(path) ? <><Heading as="h3">예금 상품 및 고시 금리</Heading><DepositTable /><Disclosure /><NavLink className="button primary" to="/products" go={go}>상품 정보 비교<ArrowRight size={16} /></NavLink></> :
          path === '/catalog/loan' || path === '/loan/products' ? <><Heading as="h3">신용대출 상품</Heading><Table headers={['상품', '금리 방식', '상환 방식']} rows={['직장인 신용대출', '일반 신용대출'].map((label) => [`퍼스트뱅크 ${label}`, '변동 또는 고정', '만기일시 · 원리금균등'])} /><CofixTable /><Disclosure /></> :
          path === '/catalog/pension' ? <><Heading as="h3">퇴직연금 / IRP</Heading><Table headers={['분류', '안내']} rows={[[ '개인형 IRP', '퇴직금 수령 · 추가 납입 계좌' ], ['확정기여형(DC)', '회사가 가입한 제도의 가입자 안내']]} /></> :
          path === '/transfer/account' ? <MockForm path={path} customer={customer} /> :
          hostPages[path] ? <MenuPage key={path} blocks={hostPages[path](customer)} customer={customer} go={go} openAI={openAI} /> :
          personalExample ? <Personal path={path} customer={customer} go={go} /> :
          <><p className="empty">요청하신 페이지를 찾을 수 없습니다.</p><NavLink className="button primary" to="/" go={go}>홈으로<ArrowRight size={16} /></NavLink></>}
      </section>
    </div>
  </main>
}
