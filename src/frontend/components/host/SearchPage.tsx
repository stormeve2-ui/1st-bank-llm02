'use client'

/**
 * 통합검색 결과 — `/search?q=검색어`
 *
 * 검색 대상은 공개 정보뿐이다: 메뉴 · 상품(고시 금리) · 새소식 · 약관 조항.
 * 개인 데이터(계좌 · 거래내역)는 검색하지 않는다 — 그것은 고객 선택 후 조회 메뉴와 AI 상담의 몫이다.
 * 금리는 기준시각과 함께만 보여 준다 (기준시각 없는 금리는 맞는 숫자여도 틀린 답이다).
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, ChevronRight, FileText, MessageCircle, Search } from 'lucide-react'
import { cofixTime, depositRates, depositTime, notices, terms, type DocCode } from '@/lib/banking'
import { kindLabel, matches, searchMenus } from '@/lib/menus'
import { Breadcrumb, Button, Heading, Input, NavLink, type Navigate, type OpenAI } from '@/components/ui'

const docShort: Record<DocCode, string> = { deposit: '예금', loan: '대출' }
const loanProducts = ['직장인 신용대출', '일반 신용대출']
export const popularKeywords = ['계좌조회', '환율', '중도해지', '이체한도', 'COFIX', '공과금']

/** 검색어와 정확히 겹치는 부분을 강조한다. 공백을 건너뛴 일치는 강조 없이 그대로 둔다 */
export function Highlight({ text, term }: { text: string; term: string }) {
  const needle = term.trim()
  const at = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1
  if (at < 0) return <>{text}</>
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + needle.length)}</mark>{text.slice(at + needle.length)}</>
}

type Tab = 'all' | 'menu' | 'product' | 'news' | 'terms'

function search(term: string) {
  const menus = searchMenus(term)
  const products = [
    ...depositRates.filter((p) => matches(`${p.name} ${p.term ? `${p.term}개월` : ''} 예금 금리`, term)).map((p) => ({
      key: `${p.name}-${p.term}`, name: `퍼스트뱅크 ${p.name}${p.term ? ` ${p.term}개월` : ''}`,
      detail: <>고시 금리 연 <b>{p.rate.toFixed(2)}%</b> <small>({depositTime})</small></>, to: '/catalog/deposit',
    })),
    ...loanProducts.filter((name) => matches(`${name} 대출 금리 COFIX`, term)).map((name) => ({
      key: name, name: `퍼스트뱅크 ${name}`,
      detail: <>변동 또는 고정 · 기준금리 COFIX <small>({cofixTime})</small></>, to: '/catalog/loan',
    })),
  ]
  const news = notices.map((n, i) => ({ ...n, to: `/news/${i + 1}` })).filter((n) => matches(`${n.title} ${n.body}`, term))
  const articles = (Object.keys(terms) as DocCode[]).flatMap((doc) =>
    Object.entries(terms[doc].articles as Record<string, { title: string; lines: string[] }>)
      .filter(([, a]) => matches(`${a.title} ${a.lines.join(' ')}`, term))
      .map(([no, a]) => ({
        key: `${doc}/${no}`, label: `[${docShort[doc]} 제${no}조] ${a.title}`, doc: terms[doc].name,
        line: a.lines.find((line) => matches(line, term)) ?? a.lines[0],
      })))
  return { menus, products, news, articles }
}

export default function SearchPage({ term, go, openAI }: { term: string; go: Navigate; openAI: OpenAI }) {
  const [input, setInput] = useState(term)
  const [tab, setTab] = useState<Tab>('all')
  const result = term.trim() ? search(term) : { menus: [], products: [], news: [], articles: [] }
  const total = result.menus.length + result.products.length + result.news.length + result.articles.length
  const tabs: [Tab, string, number][] = [
    ['all', '전체', total], ['menu', '메뉴', result.menus.length], ['product', '상품', result.products.length],
    ['news', '새소식', result.news.length], ['terms', '약관', result.articles.length],
  ]

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = input.trim()
    if (q) go(`/search?q=${encodeURIComponent(q)}`)
  }

  /** 전체 탭에서는 분류마다 앞의 몇 건만 보이고 "더보기"로 해당 탭을 연다 */
  function section(key: Tab, title: string, count: number, body: (limit?: number) => ReactNode) {
    if (!count || (tab !== 'all' && tab !== key)) return null
    const limit = tab === 'all' ? 5 : undefined
    return <section className="search-section" key={key}>
      <div className="search-section-head"><Heading as="h3">{title} <span>{count}건</span></Heading>
        {limit && count > limit && <Button className="text-link" onClick={() => setTab(key)}>더보기<ChevronRight size={15} /></Button>}</div>
      {body(limit)}
    </section>
  }

  return <main id="main" className="container inner-page search-page">
    <Breadcrumb title="통합검색" go={go} />
    <form className="search-hero" role="search" onSubmit={submit}>
      <label className="search-field"><Search size={20} aria-hidden="true" />
        <Input aria-label="통합검색어" value={input} onChange={(e) => setInput(e.target.value)} placeholder="메뉴 · 상품 · 새소식 · 약관을 검색합니다" /></label>
      <Button type="submit" variant="primary">검색</Button>
    </form>
    {!term.trim() ? <div className="search-empty">
      <p className="context-note">검색어를 입력한 뒤 Enter 키나 검색 버튼을 눌러 주세요.</p>
      <div className="search-keywords"><span>자주 찾는 검색어</span>{popularKeywords.map((k) => <Button key={k} className="chip" onClick={() => go(`/search?q=${encodeURIComponent(k)}`)}>{k}</Button>)}</div>
    </div> : <>
      <p className="search-summary"><b>'{term}'</b> 검색 결과 <b>{total}</b>건</p>
      <div className="tabs search-tabs" role="tablist">{tabs.map(([key, label, count]) =>
        <Button key={key} role="tab" aria-selected={tab === key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label} {count}</Button>)}</div>
      {total === 0 ? <div className="empty">
        <p>'{term}'에 대한 검색 결과가 없습니다. 검색어의 철자를 확인하거나 다른 단어로 검색해 주세요.</p>
        <Button variant="outline" onClick={() => openAI()}><MessageCircle size={17} />AI 상담에게 묻기</Button>
      </div> : <div className="search-sections">
        {section('menu', '메뉴', result.menus.length, (limit) => <ul className="search-list">{result.menus.slice(0, limit).map((item) =>
          <li key={item.id}><NavLink to={item.path} go={go}><span className="search-path">{item.group} <ChevronRight size={13} /></span><strong><Highlight text={item.label} term={term} /></strong><span className="submain-kind">{kindLabel(item.kind)}</span><ArrowRight size={16} /></NavLink></li>)}</ul>)}
        {section('product', '상품', result.products.length, (limit) => <ul className="search-list">{result.products.slice(0, limit).map((p) =>
          <li key={p.key}><NavLink to={p.to} go={go}><strong><Highlight text={p.name} term={term} /></strong><span className="number-date search-detail">{p.detail}</span><ArrowRight size={16} /></NavLink></li>)}</ul>)}
        {section('news', '새소식', result.news.length, (limit) => <ul className="search-list">{result.news.slice(0, limit).map((n) =>
          <li key={n.to}><NavLink to={n.to} go={go}><strong><Highlight text={n.title} term={term} /></strong><time>{n.date}</time><ArrowRight size={16} /></NavLink></li>)}</ul>)}
        {section('terms', '약관', result.articles.length, (limit) => <ul className="search-list">{result.articles.slice(0, limit).map((a) =>
          <li key={a.key}><button type="button" className="search-article" onClick={() => openAI('source', a.key)}>
            <FileText size={16} /><span><strong><Highlight text={a.label} term={term} /></strong><small>{a.doc} · <Highlight text={a.line} term={term} /></small></span><ChevronRight size={16} /></button></li>)}</ul>)}
        {(['menu', 'product', 'news', 'terms'] as Tab[]).includes(tab) && tabs.find(([key]) => key === tab)?.[2] === 0 && <p className="empty">이 분류에는 검색 결과가 없습니다.</p>}
      </div>}
      {total > 0 && <p className="document-note">상품 정보와 금리는 가입 권유가 아닙니다. 약관 조항은 AI 상담 패널의 근거 보기에서 열립니다.</p>}
    </>}
  </main>
}
