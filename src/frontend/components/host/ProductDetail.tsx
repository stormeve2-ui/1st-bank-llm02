'use client'

/**
 * 상품 상세 · 상품 카드 목록 — HT-4 상품 목록 · 상세형 (P-06 12절)
 *
 * 분류 탭 → 상품 카드(중립 정렬 · T-07) → 상세(조건 · 약관 조항) → GL-05 고지.
 *  - "추천" · "인기" 배지 · "가입하기" 버튼을 두지 않는다 (REG-031 · REG-033). 가입 경로는 문장으로만 안내한다
 *  - 금리는 기준시각과 함께만 보인다. 최고금리는 기준시각이 둘이다 (고시 시각 + 우대조건 시행일)
 *  - 대출은 가산 · 우대 폭과 한도를 숫자로 내지 않는다 — 심사 뒤에 확정된다 [대출 제3조]
 *  - 값은 lib/products.ts · banking.ts 에서만 꺼낸다. 이 파일에서 숫자를 만들지 않는다 (계산 예시 제외)
 */
import { useState, type ReactNode } from 'react'
import { ArrowRight, Calculator, ChevronRight, CircleAlert, FileText, Info, MessageCircle, Scale } from 'lucide-react'
import { cofixRates, cofixTime, depositTime, disclosure, findArticle, won, type DocCode } from '@/lib/banking'
import {
  baseRate, benefitEffective, categoryLabel, categoryPath, earlyRate, maxRate, productPath, products, productsOf,
  type Category, type DepositProduct, type Fact, type LoanProduct, type Product, type Term, type WealthProduct,
} from '@/lib/products'
import { Button, Heading, Input, NavLink, Select, Table, type Navigate, type OpenAI } from '@/components/ui'

type Ctx = { go: Navigate; openAI: OpenAI }
const pct = (n: number) => `${n.toFixed(2)}%`

// ── 공용 조각 ───────────────────────────────────────────
function SourceChip({ k, openAI }: { k: string; openAI: OpenAI }) {
  const [doc, no] = k.split('/') as [DocCode, string]
  const article = findArticle(doc, Number(no))
  return <Button className="chip source-chip" onClick={() => openAI('source', k)}>
    <FileText size={14} />[{doc === 'deposit' ? '예금' : '대출'} 제{no}조]{article ? ` ${article.title}` : ''}<ChevronRight size={14} />
  </Button>
}

function Facts({ facts, openAI }: { facts: Fact[]; openAI: OpenAI }) {
  return <dl className="pd-facts">{facts.map(([label, value, source]) => <div key={label}>
    <dt>{label}</dt>
    <dd><span>{value}</span>{source && <SourceChip k={source} openAI={openAI} />}</dd>
  </div>)}</dl>
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return <section className="pd-section"><Heading as="h3">{title}</Heading>{note && <p className="context-note">{note}</p>}{children}</section>
}

function Disclosure() {
  return <p className="document-note"><Info size={16} />{disclosure}</p>
}

function Tabs({ tabs, tab, setTab }: { tabs: [string, string][]; tab: string; setTab: (key: string) => void }) {
  return <div className="pd-tabs" role="tablist">{tabs.map(([key, label]) =>
    <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
}

function Key({ label, value, stamp }: { label: string; value: ReactNode; stamp?: string }) {
  return <div className="pd-key"><span>{label}</span><b>{value}</b>{stamp && <small>{stamp}</small>}</div>
}

/** 상품 카드 목록 — 분류 페이지 · 상세 하단 "같은 분류의 상품"이 같이 쓴다. 순서는 시드 순서(추천 아님) */
export function ProductCards({ category, go, except }: { category: Category; go: Navigate; except?: string }) {
  const list = productsOf(category).filter((p) => p.slug !== except)
  if (!list.length) return null
  return <ul className="pd-cards">{list.map((p) => {
    const rate = p.category === 'deposit' ? cardRate(p) : undefined
    return <li key={p.slug}><NavLink to={productPath(p.slug)} go={go}>
      <span className="pd-card-cat">{categoryLabel[p.category]}{p.category !== 'deposit' && p.category !== 'loan' && !p.open ? ' · 신규 가입 중단' : ''}</span>
      <strong>{p.name}</strong>
      <p>{p.tagline}</p>
      {rate ? <span className="pd-card-rate number-date"><small>{rate.label} 연</small><b>{rate.value}</b><small>{depositTime}</small></span>
        : <span className="pd-card-tags">{p.tags.map((t) => <em key={t}>{t}</em>)}</span>}
      <span className="pd-card-go">상품 자세히 보기<ChevronRight size={15} /></span>
    </NavLink></li>
  })}</ul>
}
function cardRate(p: DepositProduct) {
  if (p.kind === '입출금') return { label: '기본', value: pct(baseRate(p.kind)?.rate ?? 0) }
  const rates = p.terms.map((t) => baseRate(p.kind, t.months)?.rate ?? 0)
  const lo = Math.min(...rates), hi = Math.max(...rates)
  return { label: '기본', value: lo === hi ? pct(lo) : `${pct(lo)} ~ ${pct(hi)}` }
}

/** 분류 탭 5개 · 분류별 상품 수 — MN-PRD-01 전체 상품 */
export function CatalogAll({ go }: { go: Navigate }) {
  const [tab, setTab] = useState<Category>('deposit')
  const cats = Object.keys(categoryLabel) as Category[]
  return <>
    <div className="tabs">{cats.map((c) => <Button key={c} aria-pressed={tab === c} onClick={() => setTab(c)}>{categoryLabel[c]} <small>{productsOf(c).length}</small></Button>)}</div>
    <p className="context-note">{categoryLabel[tab]} 상품 {productsOf(tab).length}종 · 상품 등록 순으로 나열했습니다. 순서는 추천이 아닙니다.</p>
    <ProductCards category={tab} go={go} />
    <NavLink className="text-link" to={categoryPath[tab]} go={go}>{categoryLabel[tab]} 상품 안내로 이동<ChevronRight size={15} /></NavLink>
    <Disclosure />
  </>
}

// ── 상세 머리 ─────────────────────────────────────────
function Hero({ product, keys, actions }: { product: Product; keys: ReactNode; actions: ReactNode }) {
  return <header className="pd-hero">
    <div className="pd-hero-main">
      <span className="pd-cat">{categoryLabel[product.category]}</span>
      <Heading as="h2">{product.name}</Heading>
      <p className="pd-tagline">{product.tagline}</p>
      <ul className="pd-tags">{product.tags.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
    <div className="pd-keys">{keys}</div>
    <div className="pd-actions">{actions}</div>
  </header>
}

function AskButton({ openAI }: { openAI: OpenAI }) {
  return <Button variant="outline" onClick={() => openAI('chat')}><MessageCircle size={17} />AI 상담에 물어보기</Button>
}

// ── 예금 ───────────────────────────────────────────────
function DepositDetail({ product, go, openAI }: Ctx & { product: DepositProduct }) {
  const [months, setMonths] = useState(product.terms[1]?.months ?? product.terms[0]?.months)
  const [tab, setTab] = useState('info')
  const term = product.terms.find((t) => t.months === months)
  const base = baseRate(product.kind, months)
  const top = base ? maxRate(base.rate, term) : 0
  return <>
    <Hero product={product}
      keys={<>
        <Key label="기본금리 (연)" value={base ? pct(base.rate) : '—'} stamp={`${depositTime} 고시`} />
        {product.noPreferential ? <Key label="우대금리" value="해당 없음" stamp="우대조건이 없는 상품" />
          : <Key label="최고금리 (연)" value={pct(top)} stamp={`고시 ${depositTime.split(' · ')[0]} + 우대조건 ${benefitEffective} 시행`} />}
        <Key label={product.kind === '입출금' ? '가입 기간' : '계약 기간'} value={product.kind === '입출금' ? '제한 없음' : `${months}개월`} />
      </>}
      actions={<>
        {product.kind === '정기예금' && base && <Button variant="primary" onClick={() => go(`/simulate?term=${months}&rate=${base.rate.toFixed(2)}`)}><Calculator size={17} />이자 계산해 보기</Button>}
        {product.kind !== '입출금' && <NavLink className="button outline" to="/products" go={go}><Scale size={17} />다른 상품과 비교</NavLink>}
        <AskButton openAI={openAI} />
      </>} />
    {product.terms.length > 1 && <div className="pd-term" role="radiogroup" aria-label="계약 기간 선택"><span>계약 기간</span>
      {product.terms.map((t) => <button key={t.months} type="button" role="radio" aria-checked={t.months === months} onClick={() => setMonths(t.months)}>{t.months}개월</button>)}</div>}
    <p className="pd-summary">{product.summary}</p>
    <Tabs tab={tab} setTab={setTab} tabs={[['info', '상품 안내'], ['rate', '금리 및 이율'], ['caution', '유의사항'], ['terms', '약관 · 공시']]} />

    {tab === 'info' && <Section title="상품 안내"><Facts facts={product.facts} openAI={openAI} />
      <div className="alert"><Info size={18} /><p>가입은 영업점 또는 모바일뱅킹에서 할 수 있습니다. 특정 상품의 가입 권유는 판매 자격을 갖춘 직원만 할 수 있으며, AI 상담은 가입을 접수하지 않습니다.</p></div>
    </Section>}

    {tab === 'rate' && <>
      <Section title="기본금리" note={`${depositTime} 고시 · 신규 가입 기준. 이미 가입한 계좌의 약정이율은 바뀌지 않습니다.`}>
        <Table headers={['계약 기간', '기본금리 (연)', '직전 대비 (%p)']} rows={(product.kind === '입출금' ? [undefined] : product.terms.map((t) => t.months)).map((m) => {
          const r = baseRate(product.kind, m)
          return [m ? `${m}개월` : '수시입출', <span className="number-date"><b>{r ? pct(r.rate) : '—'}</b></span>, r?.change ?? '—']
        })} />
      </Section>
      <Section title="우대금리" note={product.noPreferential ? undefined : `${months}개월 기준 · 우대조건 시행일 ${benefitEffective} · 조건 나열 순서는 유리한 순이 아닙니다.`}>
        {product.noPreferential ? <p className="empty">이 상품은 우대조건이 없습니다. 최고금리는 기본금리와 같습니다.</p> : term && <BenefitTable term={term} base={base?.rate ?? 0} />}
      </Section>
      {!product.noPreferential && term && <Section title="우대조건 달성 현황" note="직전 분기 신규 가입 계좌 중 우대조건을 전부 충족한 계좌 수입니다. 고객님이 우대금리를 받을 가능성을 뜻하지 않습니다.">
        <Achievement term={term} />
      </Section>}
      {product.kind === '입출금' ? <Section title="이자 지급">
        <Facts facts={[['계산', '매일 최종 잔액 × 고시 이율 ÷ 365 (일할)', 'deposit/8'], ['결산', '매년 3 · 6 · 9 · 12월 셋째 금요일 기준, 다음 날 입금', 'deposit/8']]} openAI={openAI} />
      </Section> : <>
        <EarlyTable base={base?.rate ?? 0} months={months ?? 12} openAI={openAI} />
        <Section title="만기 후 이율">
          <Table headers={['만기 후 경과 기간', '적용 이율 (연)']} rows={[['만기일부터 1개월 이내', '약정이율의 50%'], ['1개월 초과', '0.10%']]} />
          <SourceChip k="deposit/11" openAI={openAI} />
        </Section>
      </>}
    </>}

    {tab === 'caution' && <Section title="꼭 알아두세요">
      <ul className="pd-cautions">
        <li>고시 금리는 표시된 기준시각에 <b>새로 가입하는</b> 예금에 적용하는 이율이며, 실제 가입 시점의 이율과 다를 수 있습니다.</li>
        {product.kind !== '입출금' && <li>만기 전에 해지하면 약정이율이 아닌 <b>중도해지이율</b>이 적용되어 받는 이자가 줄어듭니다. 중도해지는 일부만 할 수 없고 전액을 해지해야 합니다.</li>}
        {product.kind === '정기적금' && <li>납입일에 납입하지 않으면 늦게 낸 일수만큼 만기일이 늦춰질 수 있습니다.</li>}
        {product.kind === '입출금' && <li>금융거래 목적 확인 자료를 내지 않으면 1일 이체 · 출금 한도가 낮은 <b>한도제한계좌</b>로 개설됩니다. 자료를 내면 해제됩니다.</li>}
        <li>이자에서 관계 법령에 따른 세금을 원천징수합니다. 비과세 · 세금우대 요건은 관계 법령에 따릅니다.</li>
        <li>이 예금은 「예금자보호법」에 따라 1인당 관계 법령에서 정한 금액까지 보호되며, 초과하는 금액은 보호되지 않습니다.</li>
        <li>{product.kind === '입출금' ? '최종 거래일' : '만기일'}부터 5년간 거래가 없으면 휴면예금으로 분류됩니다.</li>
        <li>범죄 이용이 의심되는 계좌는 관계 법령에 따라 지급이 정지될 수 있습니다.</li>
      </ul>
      <div className="pd-chip-row">{['deposit/10', 'deposit/13', 'deposit/14', 'deposit/15', 'deposit/17'].filter((k) => product.kind !== '입출금' || k !== 'deposit/10').map((k) => <SourceChip key={k} k={k} openAI={openAI} />)}</div>
    </Section>}

    {tab === 'terms' && <TermsTab doc="deposit" name="예금거래 약관" version="FB-DEPOSIT-2026 v1.2 · 시행 2026-01-01"
      articles={product.kind === '입출금' ? [3, 4, 5, 6, 7, 8, 14, 15, 16] : [9, 10, 11, 13, 14, 15, 16]} openAI={openAI} />}
  </>
}

function BenefitTable({ term, base }: { term: Term; base: number }) {
  const sum = term.benefits.reduce((s, b) => s + b.pp, 0)
  return <>
    <Table headers={['우대조건', '우대금리 (연 %p)']} rows={term.benefits.map((b) => [b.text, `+${b.pp.toFixed(2)}`])} />
    <div className="pd-formula" aria-label="최고금리 계산">
      <span><small>기본금리</small><b>{pct(base)}</b></span><i>+</i>
      <span><small>우대금리 합</small><b>{sum.toFixed(2)}%p</b></span><i>=</i>
      <span className="pd-formula-total"><small>최고금리 (연)</small><b>{pct(base + sum)}</b></span>
    </div>
    <p className="context-note">최고금리는 우대조건을 모두 충족했을 때의 금리입니다. 기준시각: 기본금리 {depositTime} 고시 · 우대조건 {benefitEffective} 시행.</p>
  </>
}

function Achievement({ term }: { term: Term }) {
  const a = term.achievement
  if (!a) return <p className="empty">{term.months}개월 상품의 우대조건 달성 현황은 아직 공시 전입니다.</p>
  const [year, q] = a.quarter.split('Q')
  const ratio = a.numerator / a.denominator
  return <div className="pd-achieve">
    <div className="pd-achieve-bar" role="img" aria-label={`${a.denominator}좌 중 ${a.numerator}좌`}><span style={{ width: `${ratio * 100}%` }} /></div>
    <p><b>{a.denominator.toLocaleString('ko-KR')}좌</b> 중 <b>{a.numerator.toLocaleString('ko-KR')}좌</b>가 우대조건을 전부 충족했습니다.</p>
    <small>{year}년 {q}분기 신규 가입 기준 · {a.asOf}</small>
  </div>
}

/** 중도해지이율 [예금 제10조] — 현재 고시 금리로 가입했다고 가정한 예시 */
function EarlyTable({ base, months, openAI }: { base: number; months: number; openAI: OpenAI }) {
  const rows: [string, string, number][] = [['1개월 미만', '연 0.10%', 0], ['1개월 이상 6개월 미만', '약정이율의 30%', 1], ['6개월 이상 9개월 미만', '약정이율의 50%', 6], ['9개월 이상', '약정이율의 70%', 9]]
  return <Section title="중도해지이율" note={`예시 열은 현재 기본금리 ${pct(base)}로 가입했다고 가정해 계산한 값입니다. 실제 적용 이율은 내 계좌의 약정이율로 계산합니다.`}>
    <Table headers={['경과 기간', '적용 이율', `예시 (연, 약정 ${pct(base)})`]} rows={rows.filter(([, , m]) => m < months).map(([label, rule, m]) => [label, rule, pct(earlyRate(base, m))])} />
    <p className="context-note">소수점 셋째 자리 이하는 절사하며, 계산 결과가 연 0.10%보다 낮으면 연 0.10%를 적용합니다.</p>
    <SourceChip k="deposit/10" openAI={openAI} />
  </Section>
}

// ── 대출 ───────────────────────────────────────────────
function LoanDetail({ product, go, openAI }: Ctx & { product: LoanProduct }) {
  const [tab, setTab] = useState('info')
  const cofixNew = cofixRates[0]
  return <>
    <Hero product={product}
      keys={<>
        <Key label="금리 방식" value={product.rateTypes.startsWith('변동(') ? '변동 · 고정' : product.rateTypes} />
        <Key label="상환 방식" value="만기일시 · 원리금균등" />
        <Key label={`기준금리 (${cofixNew[0].replace(' COFIX', '')})`} value={cofixNew[1]} stamp={`${cofixTime} 공시`} />
      </>}
      actions={<>
        <NavLink className="button outline" to="/loan/rates" go={go}><FileText size={17} />내 대출 이율 조회</NavLink>
        <AskButton openAI={openAI} />
      </>} />
    <div className="alert warning"><CircleAlert size={18} /><p>대출 가능 여부 · 한도 · 금리는 심사가 끝난 뒤에 확정됩니다. 이 화면과 AI 상담은 이를 미리 안내하지 않습니다. [대출 제3조]</p></div>
    <p className="pd-summary">{product.summary}</p>
    <Tabs tab={tab} setTab={setTab} tabs={[['info', '상품 안내'], ['rate', '금리 및 이자'], ['fee', '수수료 · 상환'], ['caution', '연체 · 유의사항'], ['terms', '약관 · 공시']]} />

    {tab === 'info' && <Section title="상품 안내"><Facts openAI={openAI} facts={[
      ['대출 대상', product.target],
      ['금리 방식', product.rateTypes, 'loan/4'],
      ['상환 방식', product.repayment, 'loan/8'],
      ['대출 한도', '심사 결과에 따라 확정 — 화면에서 안내하지 않음', 'loan/3'],
      ['대출 기간 · 연장', '만기 1개월 전부터 연장 신청 · 1년 단위 · 최초 실행일부터 최장 10년 (재심사)', 'loan/10'],
      ['이자 납입', '매월 납입일에 입출금통장에서 자동이체 출금', 'loan/6'],
      ['신청 방법', '영업점 또는 모바일뱅킹 (AI 상담으로는 접수하지 않음)', 'loan/3'],
      ['계약 철회', '대출 실행일부터 14일 이내 — 원금과 그때까지의 이자 반환, 중도상환수수료 없음', 'loan/14'],
      ['금리인하요구권', '신용 상태가 좋아진 경우 요구 가능 · 10영업일 이내 결과 안내 (받아들여지지 않을 수 있음)', 'loan/13'],
    ]} />
      <div className="alert"><Info size={18} /><p>대출의 권유와 대출 가능 여부 · 한도 · 금리 안내는 대출 상담 자격을 갖춘 직원만 할 수 있습니다.</p></div>
    </Section>}

    {tab === 'rate' && <>
      <Section title="대출 금리 구성">
        <div className="pd-formula" aria-label="대출 금리 구성식">
          <span><small>기준금리</small><b>COFIX</b></span><i>+</i>
          <span><small>가산금리</small><b>심사 후 확정</b></span><i>−</i>
          <span><small>우대금리</small><b>심사 후 확정</b></span><i>=</i>
          <span className="pd-formula-total"><small>대출 금리 (연)</small><b>심사 후 확정</b></span>
        </div>
        <p className="context-note">가산금리 · 우대금리 폭과 대출 한도는 심사 결과와 가입 시점에 따라 확정되므로, 상품 속성으로 숫자를 안내하지 않습니다.</p>
        <Facts openAI={openAI} facts={[
          ['기준금리', '변동금리: 신규취급액기준 COFIX 또는 신잔액기준 COFIX 중 약정서에서 정한 것', 'loan/4'],
          ['가산금리', '신용도와 대출 조건에 따라 실행일에 정하며 만기까지 유지 (금리인하 시 제외)', 'loan/4'],
          ['우대금리', '급여 이체 등 은행이 정한 조건을 충족하는 동안에만 적용', 'loan/4'],
          ['고정금리', '대출 실행일에 정한 금리가 만기일까지 바뀌지 않음', 'loan/4'],
        ]} />
      </Section>
      <Section title="대출 기준금리 (COFIX)" note={`${cofixTime} 공시 · 월 1회 공시. 예금 고시 금리와 기준시각이 다릅니다.`}>
        <Table headers={['기준금리', '금리 (연)', '직전 대비 (%p)']} rows={cofixRates.map(([name, rate, change]) => [name, <span className="number-date"><b>{rate}</b></span>, change])} />
      </Section>
      <Section title="변동금리의 적용">
        <Facts openAI={openAI} facts={[
          ['변동 주기', '약정서에서 정한 6개월 또는 12개월마다 금리 변동일에 새로 정함', 'loan/5'],
          ['적용 기준금리', '금리 변동일 직전 영업일의 영업 종료 시점에 최종 공시된 값', 'loan/5'],
          ['이자 계산', '대출 잔액 × 대출 금리(연) × 일수 ÷ 365 · 원 미만 절사', 'loan/6'],
        ]} />
        <p className="context-note">기준금리는 매월 한 차례 공시되며, 지금 공시된 값이 다음 금리 변동일에 그대로 적용된다는 보장은 없습니다.</p>
      </Section>
    </>}

    {tab === 'fee' && <>
      <Section title="상환 방식">
        <Table headers={['방식', '매월 납입', '만기일']} rows={[['만기일시상환', '이자만 납입', '원금 전액 상환'], ['원리금균등분할상환', '같은 금액의 원금 + 이자', '마지막 회차 납입']]} />
        <p className="context-note">상환 방식은 대출 실행 후 은행의 승인 없이 바꿀 수 없습니다.</p>
        <SourceChip k="loan/8" openAI={openAI} />
      </Section>
      <Section title="중도상환수수료">
        <Table headers={['금리 방식', '수수료율']} rows={[['고정금리', '0.70%'], ['변동금리', '0.60%']]} />
        <p className="pd-formula-text">중도상환수수료 = 중도상환 금액 × 수수료율 × (잔여 일수 ÷ 대출 기간 일수)</p>
        <ul className="pd-cautions compact">
          <li>대출 실행일부터 <b>3년</b>이 지난 뒤 상환하면 받지 않습니다.</li>
          <li>계약 철회(14일 이내) · 기한의 이익 상실에 따른 상환에는 받지 않습니다.</li>
        </ul>
        <FeeCalculator />
        <SourceChip k="loan/9" openAI={openAI} />
      </Section>
    </>}

    {tab === 'caution' && <Section title="연체 시 불이익 · 유의사항">
      <ul className="pd-cautions">
        <li>이자나 원금을 납입일에 내지 않으면 내지 않은 금액에 <b>지연배상금</b>(대출 금리 + 연 3.00%p, 최고 연 15.00%)이 붙습니다.</li>
        <li>이자를 1개월간 계속 내지 않거나 분할상환금을 2회 이상 연속으로 내지 않으면 <b>기한의 이익</b>을 잃고 대출 잔액 전부를 곧 갚아야 할 수 있습니다. 은행은 상실일 7영업일 전까지 문자메시지와 서면으로 알립니다.</li>
        <li>상실일 전까지 밀린 금액과 지연배상금을 모두 내면 기한의 이익은 상실되지 않습니다.</li>
        <li>입출금통장 잔액이 납입할 금액보다 적으면 자동이체로 출금하지 않으며, 일부만 출금하지도 않습니다.</li>
        <li>연체 사실은 관계 법령에 따라 신용정보집중기관에 등록될 수 있습니다.</li>
        <li>대출의 신청 · 상환 · 연장 여부에 대한 판단과 그 결과에 대한 책임은 고객 본인에게 있습니다.</li>
      </ul>
      <div className="pd-chip-row">{['loan/6', 'loan/11', 'loan/12'].map((k) => <SourceChip key={k} k={k} openAI={openAI} />)}</div>
    </Section>}

    {tab === 'terms' && <TermsTab doc="loan" name="가계대출거래 약관" version="FB-LOAN-2026 v2.1 · 시행 2026-01-01" articles={[3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14]} openAI={openAI} />}
  </>
}

/** 약관 제9조 공식을 그대로 계산하는 예시 계산기. 내 대출의 실제 수수료가 아니다 */
function FeeCalculator() {
  const [amount, setAmount] = useState('')
  const [type, setType] = useState('0.60')
  const [total, setTotal] = useState('730')
  const [left, setLeft] = useState('')
  const a = Number(amount), t = Number(total), l = Number(left)
  const valid = a > 0 && t > 0 && l >= 0 && l <= t
  const fee = valid ? Math.floor(a * Number(type) / 100 * l / t) : undefined
  return <div className="pd-calc">
    <p className="pd-calc-title"><Calculator size={16} />중도상환수수료 계산 예시</p>
    <div className="pd-calc-grid">
      <label>중도상환 금액 (원)<Input type="number" min={1} placeholder="예: 10000000" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label>금리 방식<Select value={type} onChange={(e) => setType(e.target.value)}><option value="0.60">변동금리 0.60%</option><option value="0.70">고정금리 0.70%</option></Select></label>
      <label>대출 기간 일수<Input type="number" min={1} value={total} onChange={(e) => setTotal(e.target.value)} /></label>
      <label>잔여 일수<Input type="number" min={0} placeholder="예: 365" value={left} onChange={(e) => setLeft(e.target.value)} /></label>
    </div>
    <p className="pd-calc-result" aria-live="polite">{fee === undefined ? '값을 입력하면 약관 공식으로 계산합니다.' : <>예상 수수료 <b>{won(fee)}</b> <small>(원 미만 절사 · 실행 3년 경과 시 면제 · 모의)</small></>}</p>
  </div>
}

// ── 신탁 · 연금 · 보험 ─────────────────────────────────
function WealthDetail({ product, go, openAI }: Ctx & { product: WealthProduct }) {
  return <>
    <Hero product={product}
      keys={<>
        <Key label="분류" value={categoryLabel[product.category]} />
        <Key label="가입 경로" value={product.open ? '영업점 상담' : '신규 가입 중단'} />
        <Key label="AI 상담" value="안내 범위 밖" stamp="예금 · 신용대출만 안내" />
      </>}
      actions={<Button variant="outline" onClick={() => openAI('handoff')}><MessageCircle size={17} />상담원 연결 안내</Button>} />
    <div className="alert"><Info size={18} /><p>퍼스트뱅크는 교육용 가상 은행으로, 이 화면은 상품 분류 안내입니다. 실제로 판매 · 가입을 처리하지 않으며 AI 상담은 이 상품을 안내하지 않습니다.</p></div>
    <p className="pd-summary">{product.summary}</p>
    <Section title="상품 안내"><Facts facts={[...product.facts, ['안내 항목', product.items]]} openAI={openAI} /></Section>
    {product.category !== 'pension' && <Section title="유의사항"><ul className="pd-cautions">
      {product.category === 'trust' ? <><li>신탁은 예금자보호 대상이 아니며, 운용 결과에 따라 원금 손실이 생길 수 있습니다.</li><li>운용 대상은 고객이 지정하며, 운용 결과는 고객에게 귀속됩니다.</li></>
        : <><li>보험은 예금이 아닙니다. 해지하면 환급금이 납입한 보험료보다 적을 수 있습니다.</li><li>보험 상담과 가입 권유는 판매 자격을 갖춘 직원만 할 수 있습니다.</li></>}
    </ul></Section>}
    {product.category === 'trust' && <NavLink className="text-link" to="/trust/01" go={go}>신탁 메뉴로 이동<ChevronRight size={15} /></NavLink>}
  </>
}

// ── 약관 탭 ─────────────────────────────────────────────
function TermsTab({ doc, name, version, articles, openAI }: { doc: DocCode; name: string; version: string; articles: number[]; openAI: OpenAI }) {
  return <Section title="약관 · 공시">
    <div className="pd-doc"><FileText size={22} /><div><b>{name}</b><small>{version} · 교육용 가상 약관</small></div></div>
    <ul className="pd-articles">{articles.map((no) => {
      const article = findArticle(doc, no)
      return article && <li key={no}><button type="button" onClick={() => openAI('source', `${doc}/${no}`)}>
        <span>제{no}조 {article.title}</span><small>{article.lines[0]}</small><ChevronRight size={16} />
      </button></li>
    })}</ul>
    <p className="context-note">조항을 누르면 AI 상담 패널에서 원문을 엽니다. 약관에서 정하지 않은 사항은 관계 법령과 상품설명서에 따릅니다.</p>
  </Section>
}

// ── 진입점 ─────────────────────────────────────────────
export default function ProductDetail({ product, go, openAI }: Ctx & { product: Product }) {
  return <article className="pd">
    {product.category === 'deposit' ? <DepositDetail key={product.slug} product={product} go={go} openAI={openAI} />
      : product.category === 'loan' ? <LoanDetail key={product.slug} product={product} go={go} openAI={openAI} />
      : <WealthDetail product={product} go={go} openAI={openAI} />}
    <Disclosure />
    {productsOf(product.category).length > 1 && <section className="pd-related">
      <Heading as="h3">같은 분류의 상품</Heading>
      <ProductCards category={product.category} go={go} except={product.slug} />
    </section>}
    <NavLink className="text-link" to={categoryPath[product.category]} go={go}><ArrowRight size={15} />{categoryLabel[product.category]} 상품 목록</NavLink>
  </article>
}

export const productTitle = (path: string) => products.find((p) => path === productPath(p.slug))?.name
