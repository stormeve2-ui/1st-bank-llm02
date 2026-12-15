'use client'

/**
 * MN-TRF-01 계좌이체 — HT-2 거래 입력형(모의)
 *
 * 받는 분 → 금액 → 확인 → 완료 4단계. 제출해도 실제로 처리되지 않고 잔액도 바뀌지 않는다.
 *
 * 최근 보낸 계좌 · 자주 쓰는 계좌는 **이 브라우저에 고객이 직접 남긴 것만** 보인다 (localStorage · 고객별).
 *  - 시드는 받는 분 정보를 일부러 두지 않았다 — transactions 에 상대 계좌가 없고 host.remittance_payees 는 0행이다
 *    ("수취인 성명 · 계좌는 제3자 정보", 03_host_schema.sql). 그래서 여기서 받는 분을 지어내지 않는다
 *  - 저장값은 서버 · AI 상담으로 보내지 않는다. 화면 표시 전용이다
 *
 * 한도 · 수수료는 약관 값 그대로: 온라인 1회 1,000만원 · 1일 5,000만원, 한도제한계좌 1일 100만원 [예금 제6조],
 * 온라인 이체 수수료 당행 · 타행 면제 [예금 제5조]. 오늘 = 기준일(asOf).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Building2, Check, ChevronDown, ChevronRight, CircleAlert, FileText, Plus, Star, Trash2, UserRound, WalletCards } from 'lucide-react'
import { accountInfo, asOf, customers, transactions, won } from '@/lib/banking'
import { Button, Heading, Input, NavLink, Select, type Navigate, type OpenAI } from '@/components/ui'

const OWN_BANK = '퍼스트뱅크'
/**
 * 은행 마크 — 각 은행 대표색 배지 + 영문 · 약칭 표기.
 * 공식 로고 파일은 상표라 저장소에 넣지 않았다. 사용 허락을 받은 로고가 있으면
 * public/banks/{code}.svg 로 두고 아래 표의 logo 를 true 로 바꾸면 배지 대신 이미지가 나온다.
 */
type BankBrand = { code: string; mark: string; bg: string; fg: string; logo?: boolean }
const BRANDS: Record<string, BankBrand> = {
  [OWN_BANK]: { code: 'first', mark: 'F', bg: 'var(--color-primary)', fg: '#fff' },
  'KB국민': { code: 'kb', mark: 'KB', bg: '#FFBC00', fg: '#4D4436' },
  '신한': { code: 'shinhan', mark: '신한', bg: '#0046FF', fg: '#fff' },
  '우리': { code: 'woori', mark: '우리', bg: '#0067AC', fg: '#fff' },
  '하나': { code: 'hana', mark: '하나', bg: '#008485', fg: '#fff' },
  'NH농협': { code: 'nh', mark: 'NH', bg: '#00A651', fg: '#fff' },
  'IBK기업': { code: 'ibk', mark: 'IBK', bg: '#004A9C', fg: '#fff' },
  '카카오뱅크': { code: 'kakao', mark: 'kakao', bg: '#FEE500', fg: '#191919' },
  '토스뱅크': { code: 'toss', mark: 'toss', bg: '#0064FF', fg: '#fff' },
  '케이뱅크': { code: 'kbank', mark: 'K', bg: '#2B2A72', fg: '#fff' },
  '우체국': { code: 'epost', mark: '우체국', bg: '#E60012', fg: '#fff' },
  '새마을금고': { code: 'mg', mark: 'MG', bg: '#005BAC', fg: '#fff' },
  'SC제일': { code: 'sc', mark: 'SC', bg: '#0473EA', fg: '#fff' },
  '수협': { code: 'suhyup', mark: '수협', bg: '#0091D0', fg: '#fff' },
  '부산': { code: 'bnk', mark: 'BNK', bg: '#D6001C', fg: '#fff' },
  '대구': { code: 'im', mark: 'iM', bg: '#00A9E0', fg: '#fff' },
}
const banks = Object.keys(BRANDS)
const ONLINE_ONCE = 10_000_000
const ONLINE_DAY = 50_000_000
const RESTRICTED_DAY = 1_000_000

export type Payee = { bank: string; no: string; name: string }
type Sent = Payee & { amount: number; at: string; from: string }
type Step = 'who' | 'amount' | 'confirm' | 'done'

const digits = (s: string) => s.replace(/\D/g, '')
const samePayee = (a: Payee, b: Payee) => a.bank === b.bank && digits(a.no) === digits(b.no)
/** 목록 표시용 — 가운데를 가린다 (banking.ts 계좌번호 표시 규칙과 같다) */
const maskNo = (no: string) => {
  const d = digits(no)
  if (d.includes('*') || d.length < 8) return no
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-***${d.slice(-3)}`
}
/** 1,250,000 → 125만원 */
export function koreanWon(n: number) {
  if (!n) return '0원'
  const eok = Math.floor(n / 1e8), man = Math.floor((n % 1e8) / 1e4), rest = n % 1e4
  return [eok && `${eok.toLocaleString('ko-KR')}억`, man && `${man.toLocaleString('ko-KR')}만`, rest && rest.toLocaleString('ko-KR')].filter(Boolean).join(' ') + '원'
}

/** 고객별 로컬 목록 — SSR 에서는 비어 있고 마운트 후 채운다 */
function useStored<T>(key: string) {
  const [list, setList] = useState<T[]>([])
  useEffect(() => {
    try { setList(JSON.parse(localStorage.getItem(key) || '[]')) } catch { setList([]) }
  }, [key])
  const save = (next: T[]) => { setList(next); try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* 저장 불가 환경은 화면 상태만 유지 */ } }
  return [list, save] as const
}

function BankMark({ bank }: { bank: string }) {
  const b = BRANDS[bank]
  if (!b) return <span className="tr-mark" aria-hidden>{bank.slice(0, 2)}</span>
  if (b.logo) return <span className="tr-mark logo" aria-hidden><img src={`/banks/${b.code}.svg`} alt="" /></span>
  return <span className={`tr-mark ${bank === OWN_BANK ? 'own' : ''}`} data-len={b.mark.length} style={{ background: b.bg, color: b.fg }} aria-hidden>{b.mark}</span>
}

function BankPicker({ value, onChange }: { value: string; onChange: (bank: string) => void }) {
  const [open, setOpen] = useState(false)
  return <div className="tr-bank">
    <button type="button" className="tr-bank-button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {value ? <><BankMark bank={value} />{value}{value === OWN_BANK && <small>당행</small>}</> : <span className="placeholder">은행 선택</span>}<ChevronDown size={18} />
    </button>
    {open && <div className="tr-bank-grid" role="listbox" aria-label="은행 선택">{banks.map((b) =>
      <button key={b} type="button" role="option" aria-selected={b === value} onClick={() => { onChange(b); setOpen(false) }}><BankMark bank={b} /><span>{b}</span></button>)}</div>}
  </div>
}

function PayeeRow({ payee, sub, onPick, fav, onFav, onDelete }: { payee: Payee; sub: string; onPick: () => void; fav?: boolean; onFav?: () => void; onDelete?: () => void }) {
  return <li className="tr-payee">
    <button type="button" className="tr-payee-main" onClick={onPick}>
      <BankMark bank={payee.bank} />
      <span><b>{payee.name || `${payee.bank} 계좌`}</b><small>{payee.bank} {maskNo(payee.no)} · {sub}</small></span>
      <ChevronRight size={17} />
    </button>
    {onFav && <button type="button" className={`tr-icon ${fav ? 'on' : ''}`} aria-pressed={fav} aria-label={fav ? '자주 쓰는 계좌에서 빼기' : '자주 쓰는 계좌로 등록'} onClick={onFav}><Star size={18} /></button>}
    {onDelete && <button type="button" className="tr-icon" aria-label="삭제" onClick={onDelete}><Trash2 size={17} /></button>}
  </li>
}

export default function TransferPage({ customer, query, go, openAI }: { customer: number; query: URLSearchParams; go: Navigate; openAI: OpenAI }) {
  const own = accountInfo[customer] ?? []
  const sources = own.filter((a) => a.type === '입출금')
  const [step, setStep] = useState<Step>('who')
  const [from, setFrom] = useState(() => sources.find((a) => a.no === query.get('from'))?.no ?? sources[0]?.no ?? '')
  const [payee, setPayee] = useState<Payee>({ bank: '', no: '', name: '' })
  const [tab, setTab] = useState<'recent' | 'fav' | 'mine'>('recent')
  const [amount, setAmount] = useState(0)
  const [memoTo, setMemoTo] = useState(customers[customer].name)
  const [memoMe, setMemoMe] = useState('')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Payee>({ bank: '', no: '', name: '' })
  const [recent, saveRecent] = useStored<Sent>(`fb.transfer.recent.C00${customer + 1}`)
  const [favs, saveFavs] = useStored<Payee>(`fb.transfer.favorites.C00${customer + 1}`)

  const source = sources.find((a) => a.no === from)
  const restricted = !!source?.restricted
  // 오늘(기준일) 이미 보낸 온라인 이체 — 시드 거래 + 이 브라우저의 모의 이체
  const usedToday = useMemo(() => transactions[customer].filter((t) => t[2] === '이체출금' && t[3] === '온라인' && t[6] === '완료' && t[1].startsWith(asOf)).reduce((s, t) => s + t[4], 0)
    + recent.filter((r) => r.from === from && r.at.startsWith(asOf)).reduce((s, r) => s + r.amount, 0), [customer, recent, from])
  const dayLimit = restricted ? RESTRICTED_DAY : ONLINE_DAY
  const leftToday = Math.max(0, dayLimit - usedToday)
  const maxNow = Math.min(source?.balance ?? 0, leftToday, restricted ? RESTRICTED_DAY : ONLINE_ONCE)
  const amountError = !amount ? '' : amount > (source?.balance ?? 0) ? '출금 가능 금액보다 많습니다.'
    : amount > (restricted ? RESTRICTED_DAY : ONLINE_ONCE) ? `1회 한도(${koreanWon(restricted ? RESTRICTED_DAY : ONLINE_ONCE)})를 넘습니다.`
    : amount > leftToday ? `오늘 남은 한도(${koreanWon(leftToday)})를 넘습니다.` : ''

  const validNo = (no: string) => digits(no).length >= 10 && digits(no).length <= 14
  const isOwn = (p: Payee) => p.bank === OWN_BANK && own.some((a) => a.no === p.no)
  const isFav = (p: Payee) => favs.some((f) => samePayee(f, p))
  const toggleFav = (p: Payee) => saveFavs(isFav(p) ? favs.filter((f) => !samePayee(f, p)) : [{ bank: p.bank, no: p.no, name: p.name }, ...favs].slice(0, 20))
  const pick = (p: Payee) => { setPayee(p); setMemoMe(p.name); setStep('amount') }
  const recentUnique = recent.filter((r, i) => recent.findIndex((x) => samePayee(x, r)) === i).slice(0, 10)
  const mine = own.filter((a) => a.no !== from && (a.type === '입출금' || a.type === '정기적금'))

  const send = () => {
    saveRecent([{ ...payee, amount, at: `${asOf} ${new Date().toTimeString().slice(0, 5)}`, from }, ...recent].slice(0, 30))
    setStep('done')
  }
  const reset = () => { setStep('who'); setTab('recent'); setPayee({ bank: '', no: '', name: '' }); setAmount(0); setMemoMe(''); setMemoTo(customers[customer].name) }

  // 단계가 바뀌면 누른 버튼이 사라져 포커스를 잃는다 — 새 단계의 제목으로 옮긴다 (키보드 · 스크린리더)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    document.querySelector<HTMLElement>('.tr-card [data-step-title]')?.focus()
  }, [step])

  if (!sources.length) return <p className="empty">출금할 수 있는 입출금통장이 없습니다.</p>
  const stepNo = { who: 1, amount: 2, confirm: 3, done: 4 }[step]

  return <div className="tr">
    <div className="alert warning"><CircleAlert size={18} /><p>모의 화면입니다. 실제 이체는 처리되지 않으며 잔액도 바뀌지 않습니다. AI 상담은 이체를 접수하지 않습니다.</p></div>
    <ol className="tr-steps" aria-label="이체 단계">{['받는 분', '금액', '확인', '완료'].map((label, i) =>
      <li key={label} className={i + 1 < stepNo ? 'done' : i + 1 === stepNo ? 'now' : ''} aria-current={i + 1 === stepNo ? 'step' : undefined}><span>{i + 1 < stepNo ? <Check size={14} /> : i + 1}</span>{label}</li>)}</ol>

    {step === 'who' && <>
      <section className="tr-card">
        <Heading as="h3" tabIndex={-1} data-step-title>누구에게 보낼까요?</Heading>
        <form className="tr-direct" onSubmit={(e) => { e.preventDefault(); if (payee.bank && validNo(payee.no)) pick(payee) }}>
          <BankPicker value={payee.bank} onChange={(bank) => setPayee({ ...payee, bank })} />
          <Input aria-label="받는 분 계좌번호" inputMode="numeric" placeholder="계좌번호 입력 ('-' 없이)" value={payee.no}
            onChange={(e) => setPayee({ ...payee, no: e.target.value.replace(/[^\d-]/g, '').slice(0, 20) })} />
          <Input aria-label="받는 분 이름 (선택)" placeholder="받는 분 이름 (선택)" value={payee.name} maxLength={20} onChange={(e) => setPayee({ ...payee, name: e.target.value })} />
          <Button type="submit" variant="primary" disabled={!payee.bank || !validNo(payee.no)}>다음</Button>
        </form>
        {payee.no && !validNo(payee.no) && <p className="tr-hint error">계좌번호는 숫자 10 ~ 14자리입니다.</p>}
        <p className="tr-hint">예금주 실명 조회는 모의 화면에서 하지 않습니다. 받는 분 이름은 내가 알아보기 위한 표시입니다.</p>
      </section>

      <section className="tr-card">
        <div className="tr-tabs" role="tablist">
          {([['recent', '최근 보낸 계좌', recentUnique.length], ['fav', '자주 쓰는 계좌', favs.length], ['mine', '내 계좌', mine.length]] as const).map(([key, label, n]) =>
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}<small>{n}</small></button>)}
        </div>
        {tab === 'recent' && (recentUnique.length ? <ul className="tr-list">{recentUnique.map((r) =>
          <PayeeRow key={r.bank + r.no} payee={r} sub={`${won(r.amount)} · ${r.at}`} onPick={() => pick(r)} fav={isFav(r)} onFav={() => toggleFav(r)} />)}</ul>
          : <p className="tr-empty">이 화면에서 보낸 모의 이체가 여기에 쌓입니다.<small>교육용 데이터에는 받는 분 정보가 없어 이전 이체 내역은 보이지 않습니다.</small></p>)}
        {tab === 'fav' && <>
          {favs.length ? <ul className="tr-list">{favs.map((f) =>
            <PayeeRow key={f.bank + f.no} payee={f} sub="자주 쓰는 계좌" onPick={() => pick(f)} onDelete={() => saveFavs(favs.filter((x) => !samePayee(x, f)))} />)}</ul>
            : !adding && <p className="tr-empty">자주 보내는 계좌를 등록하면 한 번에 고를 수 있습니다.</p>}
          {adding ? <form className="tr-add" onSubmit={(e) => { e.preventDefault(); if (draft.bank && validNo(draft.no)) { if (!isFav(draft)) saveFavs([draft, ...favs].slice(0, 20)); setDraft({ bank: '', no: '', name: '' }); setAdding(false) } }}>
            <BankPicker value={draft.bank} onChange={(bank) => setDraft({ ...draft, bank })} />
            <Input aria-label="등록할 계좌번호" inputMode="numeric" placeholder="계좌번호" value={draft.no} onChange={(e) => setDraft({ ...draft, no: e.target.value.replace(/[^\d-]/g, '').slice(0, 20) })} />
            <Input aria-label="별명" placeholder="별명 (예: 엄마, 월세)" maxLength={20} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <div className="tr-add-actions"><Button variant="outline" onClick={() => setAdding(false)}>취소</Button><Button type="submit" variant="primary" disabled={!draft.bank || !validNo(draft.no)}>등록</Button></div>
          </form> : <Button className="tr-add-button" onClick={() => setAdding(true)}><Plus size={17} />자주 쓰는 계좌 등록</Button>}
        </>}
        {tab === 'mine' && (mine.length ? <ul className="tr-list">{mine.map((a) =>
          <PayeeRow key={a.no} payee={{ bank: OWN_BANK, no: a.no, name: `내 ${a.name}` }} sub={a.type === '정기적금' ? '적금 납입' : `잔액 ${won(a.balance)}`} onPick={() => pick({ bank: OWN_BANK, no: a.no, name: `내 ${a.name}` })} />)}</ul>
          : <p className="tr-empty">보낼 수 있는 내 다른 계좌가 없습니다.<small>정기예금에는 추가로 입금할 수 없습니다.</small></p>)}
      </section>
    </>}

    {step === 'amount' && <section className="tr-card">
      <button type="button" className="tr-to" data-step-title onClick={() => setStep('who')}>
        <BankMark bank={payee.bank} /><span><strong><b>{payee.name || `${payee.bank} 계좌`}</b>님에게</strong><small>{payee.bank} {payee.no}</small></span><em>변경</em>
      </button>
      <label className="tr-field">출금 계좌<Select value={from} onChange={(e) => { setFrom(e.target.value); setAmount(0) }}>
        {sources.map((a) => <option key={a.no} value={a.no}>{a.name} {a.no} · {won(a.balance)}{a.restricted ? ' · 한도제한' : ''}</option>)}</Select></label>
      <div className="tr-amount">
        <label htmlFor="tr-amount">보낼 금액</label>
        <div className="tr-amount-input"><Input id="tr-amount" inputMode="numeric" placeholder="0" value={amount ? amount.toLocaleString('ko-KR') : ''}
          onChange={(e) => setAmount(Math.min(Number(digits(e.target.value)) || 0, 999_999_999_999))} /><span>원</span></div>
        <p className={`tr-hint ${amountError ? 'error' : ''}`}>{amountError || (amount ? koreanWon(amount) : '금액을 입력하세요')}</p>
        <div className="tr-quick">{[10_000, 50_000, 100_000, 500_000, 1_000_000].map((n) =>
          <button key={n} type="button" onClick={() => setAmount(amount + n)}>+{koreanWon(n).replace('원', '')}</button>)}
          <button type="button" onClick={() => setAmount(maxNow)}>최대</button><button type="button" onClick={() => setAmount(0)}>정정</button></div>
      </div>
      <dl className="tr-meta">
        <div><dt>출금 가능 금액</dt><dd>{won(source?.balance ?? 0)}</dd></div>
        <div><dt>오늘 남은 이체 한도</dt><dd>{won(leftToday)} <small>/ 1일 {koreanWon(dayLimit)}{restricted ? ' (한도제한계좌)' : ''}</small></dd></div>
        <div><dt>이체 수수료</dt><dd>면제 <small>온라인 당행 · 타행</small></dd></div>
      </dl>
      <div className="tr-memo">
        <label className="tr-field">받는 분 통장 표시<Input maxLength={10} value={memoTo} onChange={(e) => setMemoTo(e.target.value)} /></label>
        <label className="tr-field">내 통장 표시<Input maxLength={10} value={memoMe} placeholder={payee.bank} onChange={(e) => setMemoMe(e.target.value)} /></label>
      </div>
      <div className="tr-actions"><Button variant="outline" onClick={() => setStep('who')}><ArrowLeft size={16} />이전</Button>
        <Button variant="primary" disabled={!amount || !!amountError} onClick={() => setStep('confirm')}>다음</Button></div>
    </section>}

    {step === 'confirm' && <section className="tr-card">
      <Heading as="h3" tabIndex={-1} data-step-title><b className="tr-big">{won(amount)}</b>을 보낼까요?</Heading>
      <dl className="tr-summary">
        <div><dt>받는 분</dt><dd>{payee.name || '—'}</dd></div>
        <div><dt>받는 계좌</dt><dd>{payee.bank} {payee.no}</dd></div>
        <div><dt>출금 계좌</dt><dd>{source?.name} {from}</dd></div>
        <div><dt>보낼 금액</dt><dd>{won(amount)} <small>({koreanWon(amount)})</small></dd></div>
        <div><dt>수수료</dt><dd>0원 (온라인 면제)</dd></div>
        <div><dt>받는 분 통장 표시</dt><dd>{memoTo || '—'}</dd></div>
        <div><dt>내 통장 표시</dt><dd>{memoMe || payee.bank}</dd></div>
      </dl>
      <div className="alert warning"><CircleAlert size={18} /><p>받는 계좌와 금액을 다시 확인하세요. 처리가 끝난 이체는 취소할 수 없고, 잘못 보낸 돈은 받는 분이 동의해야만 돌려받을 수 있습니다.</p></div>
      <Button className="chip source-chip" onClick={() => openAI('source', 'deposit/7')}><FileText size={14} />[예금 제7조] 착오송금<ChevronRight size={14} /></Button>
      <div className="tr-actions"><Button variant="outline" onClick={() => setStep('amount')}><ArrowLeft size={16} />이전</Button>
        <Button variant="primary" onClick={send}>이체하기 (모의)</Button></div>
    </section>}

    {step === 'done' && <section className="tr-card tr-done">
      <span className="tr-done-icon"><Check size={30} /></span>
      <Heading as="h3" tabIndex={-1} data-step-title>{payee.name || `${payee.bank} 계좌`}님에게<br /><b className="tr-big">{won(amount)}</b> 이체를 마쳤습니다</Heading>
      <p className="tr-hint">모의 이체입니다. 실제로 처리되지 않았고 계좌 잔액도 바뀌지 않습니다.</p>
      <dl className="tr-summary">
        <div><dt>받는 계좌</dt><dd>{payee.bank} {payee.no}</dd></div>
        <div><dt>출금 계좌</dt><dd>{source?.name} {from}</dd></div>
        <div><dt>처리 일시</dt><dd>{recent[0]?.at}</dd></div>
      </dl>
      {!isOwn(payee) && <Button variant="outline" className="tr-fav-button" aria-pressed={isFav(payee)} onClick={() => toggleFav(payee)}>
        <Star size={17} />{isFav(payee) ? '자주 쓰는 계좌에 등록됨' : '이 계좌를 자주 쓰는 계좌로 등록'}</Button>}
      <div className="tr-actions"><Button variant="outline" onClick={reset}>다른 이체</Button>
        <NavLink className="button primary" to="/inquiry/accounts" go={go}><WalletCards size={16} />계좌조회로</NavLink></div>
    </section>}

    <ul className="tr-notes">
      <li><Building2 size={14} />온라인 이체 한도는 1회 1,000만원 · 1일 5,000만원이며, 한도제한계좌는 1일 100만원입니다.</li>
      <li><UserRound size={14} />최근 · 자주 쓰는 계좌는 이 브라우저에만 저장되며 AI 상담으로 보내지 않습니다.</li>
    </ul>
  </div>
}
