'use client'

/**
 * 호스트 셸 (GL-01 ~ GL-13) + AI 런처 · 패널 — P-06 2.1절 · 12절
 *
 * 화면 상태는 URL 하나로 정해진다 (`/경로?ai=open&view=&s=&menu=`).
 * 라우트 파일은 전부 이 컴포넌트를 렌더링하고, 경로 안에서의 이동은 History API 로 한다
 * — Next.js 15 는 `history.pushState` 를 `usePathname` · `useSearchParams` 와 동기화한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { ArrowRight, ChevronRight, CircleAlert, LayoutGrid, Menu, MessageCircle, Search, UserRound, X } from 'lucide-react'
import Assistant, { type AssistantView } from '@/components/panel/Assistant'
import BankPages, { CustomerSelect, needsCustomer } from '@/components/host/BankPages'
import Home from '@/components/host/Home'
import Console from '@/components/host/Console'
import { customers, indexOfCustomerId, pausedText } from '@/lib/banking'
import { menuGroups, menuItems } from '@/lib/menus'
import { ChatStreamError, createSession, messageOf, type Session } from '@/lib/chat'
import { Button, Heading, Input, NavLink, type OpenAI } from '@/components/ui'

const primaryNav = [
  ['조회', '/inquiry/accounts', 'inquiry'], ['이체', '/transfer/account', 'transfer'],
  ['공과금', '/bills/my', 'bills'], ['외환', '/fx/rates', 'fx'], ['금융상품', '/catalog/all', 'catalog'],
]
// 상대 URL 을 다루기 위한 고정 베이스. 서버 렌더에는 location 이 없다
const BASE = 'http://host.local'
const currentUrl = () => new URL(location.href)
const urlPath = (url: URL) => url.pathname + url.search

export default function HostApp() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const url = useMemo(() => {
    const query = searchParams.toString()
    return new URL(`${pathname}${query ? `?${query}` : ''}`, BASE)
  }, [pathname, searchParams])

  const [customer, setCustomer] = useState<number | null>(null)
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [activeId, setActiveId] = useState('')
  const [paused, setPaused] = useState(false)
  const [unread, setUnread] = useState(false)
  const [search, setSearch] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [admin, setAdmin] = useState(false)
  const selectReturn = useRef('/')
  const launcher = useRef<HTMLButtonElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const [modalViewport, setModalViewport] = useState(false)

  const path = url.pathname
  const isConsole = path === '/admin' || path.startsWith('/admin/')
  const isSelecting = path === '/select' || (customer === null && needsCustomer(path))
  const deepSource = path.startsWith('/source/')
  const deepHandoff = path === '/handoff'
  const hostPath = isSelecting ? '/select' : deepSource || deepHandoff ? '/' : path
  const viewParam = url.searchParams.get('view')
  const view: AssistantView = deepSource || viewParam === 'source' ? 'source' : deepHandoff || viewParam === 'handoff' ? 'handoff' : viewParam === 'sessions' ? 'sessions' : 'chat'
  const open = !isConsole && (deepSource || deepHandoff || url.searchParams.get('ai') === 'open')
  const menuOpen = url.searchParams.get('menu') === 'open'
  const sourceKey = deepSource ? path.slice('/source/'.length) : `${url.searchParams.get('doc') || ''}/${url.searchParams.get('art') || ''}`
  const sessionId = url.searchParams.get('s') || activeId

  const setLocation = useCallback((next: URL, replace = false) => {
    if (urlPath(next) === location.pathname + location.search) return
    if (replace) history.replaceState(null, '', urlPath(next))
    else history.pushState(null, '', urlPath(next))
  }, [])

  function go(target: string) {
    const next = new URL(target, BASE)
    if (next.pathname === '/select') selectReturn.current = '/'
    if (customer === null && needsCustomer(next.pathname)) {
      selectReturn.current = urlPath(next)
      setLocation(new URL('/select', BASE))
    } else {
      if (open && next.pathname !== '/select' && !next.pathname.startsWith('/admin') && !next.searchParams.has('ai')) {
        next.searchParams.set('ai', 'open')
        if (sessionId) next.searchParams.set('s', sessionId)
      }
      setLocation(next)
    }
    setSearch(false)
    setGroupFilter('')
    if (next.pathname !== hostPath) window.scrollTo(0, 0)
  }

  // P-06 v1.3 0.2절: 루트 라우트는 하나다. `/home` 으로 들어오면 `/` 로 정리한다
  useEffect(() => {
    if (pathname === '/home') history.replaceState(null, '', '/')
  }, [pathname])

  useEffect(() => {
    if (customer === null && needsCustomer(path)) {
      selectReturn.current = urlPath(url)
      setLocation(new URL('/select', BASE), true)
    }
  }, [customer, path, setLocation, url])

  useEffect(() => {
    const media = matchMedia('(max-width: 1279px)')
    const update = () => setModalViewport(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!open) return
    setUnread(false)
    if (!modalViewport) return
    document.body.classList.add('overlay-open')
    return () => document.body.classList.remove('overlay-open')
  }, [open, modalViewport])

  const change = useCallback((nextView: AssistantView, detail?: string) => {
    const next = currentUrl()
    if (next.pathname === '/handoff' || next.pathname.startsWith('/source/')) next.pathname = '/'
    next.searchParams.set('ai', 'open')
    next.searchParams.delete('menu')
    next.searchParams.delete('doc')
    next.searchParams.delete('art')
    if (nextView === 'chat') next.searchParams.delete('view')
    else next.searchParams.set('view', nextView)
    if (nextView === 'source' && detail) {
      const [doc, article] = detail.split('/')
      next.searchParams.set('doc', doc)
      next.searchParams.set('art', article)
    } else if (detail !== undefined) {
      setActiveId(detail)
      if (detail) next.searchParams.set('s', detail)
      else next.searchParams.delete('s')
    }
    setSearch(false)
    setLocation(next)
  }, [setLocation])

  const openAI: OpenAI = (nextView = 'chat', source) => change(nextView, source)

  const closeAI = useCallback(() => {
    const next = currentUrl()
    if (next.pathname === '/handoff' || next.pathname.startsWith('/source/')) next.pathname = '/'
    for (const key of ['ai', 's', 'view', 'doc', 'art']) next.searchParams.delete(key)
    setLocation(next)
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }))
  }, [setLocation])

  function closeMenus() {
    const next = currentUrl()
    next.searchParams.delete('menu')
    if (menuOpen) setLocation(next)
    setSearch(false)
    setGroupFilter('')
  }

  function toggleMenu() {
    if (menuOpen) { closeMenus(); return }
    const next = currentUrl()
    next.searchParams.set('menu', 'open')
    setSearch(false)
    setLocation(next)
  }

  /**
   * 고객을 확정한다. 주체는 API-003 이 서버 세션에 적는다 — 실패하면 선택도 성립하지 않는다.
   * `inPanel` — AI 상담 패널(S0 안내 블록)에서 고른 경우. 호스트 화면을 옮기지 않고 패널에 머문다.
   *   URL 의 `s` 는 지운다: 고객 미선택 때 남은 세션 ID 가 새 세션(activeId)을 가리면 "대화를 찾을 수 없습니다"가 된다.
   */
  async function confirmCustomer(index: number, selectedId: string, inPanel = false) {
    try {
      const data = await createSession(selectedId)
      const resolved = indexOfCustomerId(data?.subject?.customerId ?? selectedId) ?? index
      if (customer !== resolved) setActiveId('')
      setCustomer(resolved)
      setCustomerId(data?.subject?.customerId ?? selectedId)
      if (data?.sessionId) setActiveId(data.sessionId)
      if (inPanel) {
        const next = currentUrl()
        next.searchParams.delete('s')
        setLocation(next, true)
      } else {
        setLocation(new URL(selectReturn.current, BASE))
        window.scrollTo(0, 0)
      }
      return null
    } catch (cause) {
      return cause instanceof ChatStreamError ? cause.message : messageOf('INTERNAL_ERROR')
    }
  }

  /** 활성 세션이 없을 때 새 세션을 만든다 (새 대화 · 패널에서 첫 질문) */
  const ensureSession = useCallback(async () => {
    if (!customerId) throw new ChatStreamError('UNAUTHORIZED', messageOf('UNAUTHORIZED'))
    const data = await createSession(customerId)
    if (!data?.sessionId) throw new ChatStreamError('INTERNAL_ERROR', messageOf('INTERNAL_ERROR'))
    setActiveId(data.sessionId)
    return data.sessionId
  }, [customerId])

  useEffect(() => {
    if (!menuOpen && !search) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        closeMenus()
        requestAnimationFrame(() => (search ? searchTrigger : menuTrigger).current?.focus())
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [menuOpen, search])

  if (isConsole) return <Console path={path} go={go} authenticated={admin} setAuthenticated={setAdmin} paused={paused} setPaused={setPaused} sessions={sessions} />

  const searchResults = searchTerm.trim() ? menuItems.filter((item) => item.label.replaceAll(' ', '').includes(searchTerm.replaceAll(' ', ''))).slice(0, 12) : []

  return <div className={`app ${open ? 'ai-open' : ''}`}>
    <div className="host" inert={open && modalViewport}>
      <a className="skip-link" href="#main">본문으로 바로가기</a>
      <header className="bank-header">
        <div className="utility">
          <div className="container utility-inner">
            <nav aria-label="은행 안내" className="utility-links"><NavLink to="/about" go={go}>은행소개</NavLink><Button onClick={() => openAI('handoff')}>고객센터</Button><NavLink to="/branches" go={go}>영업점 찾기</NavLink></nav>
            {!isSelecting && <div className="customer-header"><UserRound size={15} />{customer === null ?
              <NavLink to="/select" go={go}>고객 선택 <ChevronRight size={14} /></NavLink> :
              <><span>{customers[customer].name}님</span><NavLink to="/select" go={go}>변경<ChevronRight size={14} /></NavLink></>}</div>}
          </div>
        </div>
        <div className="container navigation">
          <Button className="mobile-menu" onClick={toggleMenu} aria-expanded={menuOpen} aria-label="전체 메뉴"><Menu size={24} /></Button>
          <NavLink className="wordmark" to="/" go={go} aria-label="퍼스트뱅크 홈">
            <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
              <defs><linearGradient id="brand-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--color-primary)" /><stop offset="1" stopColor="var(--color-primary-strong)" /></linearGradient></defs>
              <rect width="40" height="40" rx="11" fill="url(#brand-grad)" />
              <path d="M13 29V11h14" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M13 20h9" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
              <circle cx="28" cy="27" r="3" fill="#fff" opacity=".85" />
            </svg>
            <span className="brand-text"><b>퍼스트뱅크</b><small>FIRST BANK</small></span>
          </NavLink>
          <nav className="main-navigation" aria-label="주 메뉴">{primaryNav.map(([label, destination, group]) => <NavLink key={group} to={destination} go={go} aria-current={hostPath.startsWith(`/${group}/`) ? 'page' : undefined}>{label}</NavLink>)}</nav>
          <div className="header-actions">
            <Button ref={searchTrigger} className="header-icon search-trigger" aria-label="검색" aria-expanded={search} onClick={() => { if (menuOpen) closeMenus(); setSearch(!search); setSearchTerm('') }}><Search size={22} /></Button>
            <Button ref={menuTrigger} className="header-icon menu-trigger" aria-label="전체 메뉴" aria-expanded={menuOpen} onClick={toggleMenu}>{menuOpen ? <X size={23} /> : <Menu size={23} />}</Button>
          </div>
        </div>
      </header>
      {search && <div className="site-popover"><div className="container popover-inner">
        <div className="section-head"><Heading>메뉴 검색</Heading><Button aria-label="검색 닫기" onClick={closeMenus}><X size={22} /></Button></div>
        <label className="search-field"><Search size={20} /><Input autoFocus aria-label="메뉴 검색어" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="예: 계좌조회, 예금, 환율" /></label>
        {searchTerm.trim() ? <div className="search-results">{searchResults.length ? searchResults.map((item) => <NavLink to={item.path} go={go} key={item.id}>{item.label}<ArrowRight size={16} /></NavLink>) : <p className="empty">검색 결과가 없습니다.</p>}</div> : <p className="context-note">찾으시는 금융 서비스나 메뉴 이름을 입력해 주세요.</p>}
      </div></div>}
      {menuOpen && <section className="site-popover" aria-label="전체 메뉴"><div className="container popover-inner">
        <div className="section-head"><Heading><LayoutGrid size={21} />전체 메뉴</Heading><Button aria-label="전체 메뉴 닫기" onClick={closeMenus}><X size={22} /></Button></div>
        <div className="menu-mobile-customer"><UserRound size={17} /><NavLink to="/select" go={go}>{customer === null ? '고객 선택' : `${customers[customer].name}님 · 변경`}</NavLink></div>
        <div className="menu-tabs tabs"><Button aria-pressed={!groupFilter} onClick={() => setGroupFilter('')}>전체</Button>{menuGroups.map((group) => <Button key={group.root} aria-pressed={groupFilter === group.root} onClick={() => setGroupFilter(group.root)}>{group.label}</Button>)}</div>
        <div className="full-menu-grid">{menuGroups.filter((group) => !groupFilter || group.root === groupFilter).map((group) => <section key={group.root}>
          <Heading as="h3">{group.label}</Heading>{group.items.map((item) => <NavLink to={item.path} go={go} key={item.id}>{item.label}<ChevronRight size={14} /></NavLink>)}
        </section>)}</div>
      </div></section>}
      {(menuOpen || search) && <Button className="site-scrim" aria-label="메뉴 닫기" onClick={closeMenus} tabIndex={-1} />}
      {paused && <div className="bank-alert"><div className="container"><CircleAlert size={18} /><p>{pausedText}</p><Button className="text-link" onClick={() => openAI('handoff')}>상담원 연결</Button></div></div>}
      {hostPath === '/' ? <Home go={go} openAI={openAI} customer={customer} /> : isSelecting ? <CustomerSelect go={go} customer={customer} choose={confirmCustomer} /> :
        <BankPages key={hostPath} path={hostPath} query={url.searchParams} go={go} openAI={openAI} customer={customer} />}
      <footer className="bank-footer"><div className="container footer-inner">
        <div><NavLink className="footer-brand" to="/" go={go}>퍼스트뱅크</NavLink><p>교육용 가상 은행입니다. 실제 금융 서비스를 제공하지 않습니다.</p><small>© FIRST BANK. All rights reserved.</small></div>
        <div className="footer-links"><Button onClick={() => openAI('source', 'deposit/5')}>예금거래 기본약관</Button><Button onClick={() => openAI('source', 'loan/5')}>가계대출거래 기본약관</Button><Button onClick={() => openAI('handoff')}>고객센터</Button></div>
      </div></footer>
    </div>
    {!open && <Button ref={launcher} variant="primary" className="ai-launcher" onClick={() => openAI()} aria-label="AI 상담 열기" aria-haspopup={modalViewport ? 'dialog' : undefined} aria-expanded={open} aria-controls="ai-panel">
      <span className="launcher-icon"><MessageCircle size={22} />{unread && <span className="unread-dot" aria-label="새 응답" />}</span>AI 상담
    </Button>}
    {open && modalViewport && <div className="ai-scrim" onClick={closeAI} aria-hidden="true" />}
    <Assistant open={open} view={view} sourceKey={sourceKey} sessionId={sessionId} customer={customer} paused={paused} sessions={sessions} setSessions={setSessions}
      change={change} close={closeAI} go={go} choose={(index, selectedId) => confirmCustomer(index, selectedId, true)} notify={() => setUnread(true)} ensureSession={ensureSession} />
  </div>
}
