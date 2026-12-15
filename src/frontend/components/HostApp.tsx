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
import { ChevronRight, CircleAlert, LayoutGrid, Menu, MessageCircle, Search, UserRound, X } from 'lucide-react'
import Assistant, { type AssistantView } from '@/components/panel/Assistant'
import BankPages, { CustomerSelect, needsCustomer } from '@/components/host/BankPages'
import Home from '@/components/host/Home'
import Console from '@/components/host/Console'
import SubMain from '@/components/host/SubMain'
import SearchPage, { Highlight, popularKeywords } from '@/components/host/SearchPage'
import { customers, indexOfCustomerId, pausedText } from '@/lib/banking'
import { groupOf, menuGroups, searchMenus } from '@/lib/menus'
import { ChatStreamError, createSession, messageOf, type Session } from '@/lib/chat'
import { Button, Heading, Input, NavLink, type OpenAI } from '@/components/ui'

// 대메뉴는 첫 하위 메뉴가 아니라 그룹 서브메인(`/그룹`)으로 보낸다
const primaryNav = ['inquiry', 'transfer', 'bills', 'fx', 'catalog']
  .map((root) => [groupOf(root)!.label, `/${root}`, root])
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
  // 전체 메뉴 안의 메뉴 검색 — 입력값(menuQuery)과 실제로 검색한 값(menuApplied)을 나눈다.
  // 타이핑마다 검색하지 않고 Enter · 돋보기 버튼으로 제출할 때만 menuApplied 를 바꾼다
  const [menuQuery, setMenuQuery] = useState('')
  const [menuApplied, setMenuApplied] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [admin, setAdmin] = useState(false)
  const selectReturn = useRef('/')
  const launcher = useRef<HTMLButtonElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const [modalViewport, setModalViewport] = useState(false)
  // GNB 메가 메뉴 — 마우스오버 · 키보드 포커스로 해당 그룹의 하위 메뉴를 풀다운한다
  const [mega, setMega] = useState<string | null>(null)
  const megaTimer = useRef<number | undefined>(undefined)
  const megaSkipFocus = useRef(false)
  const [megaAnimate, setMegaAnimate] = useState(true)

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
    resetMenuSearch()
    closeMega()
    if (next.pathname !== hostPath) window.scrollTo(0, 0)
  }

  function openMega(group: string) {
    window.clearTimeout(megaTimer.current)
    if (menuOpen || search) return
    // 닫힌 상태에서 열 때만 펼침 애니메이션 — 메뉴 사이 이동 때 다시 재생하면 아래 배너가 비쳐 깜빡인다
    setMegaAnimate(mega === null)
    setMega(group)
  }

  /** 포인터가 메뉴 영역을 벗어나면 짧게 기다렸다 닫는다 — 대각선으로 패널에 들어가는 동안 깜빡이지 않게 */
  function closeMegaSoon() {
    window.clearTimeout(megaTimer.current)
    megaTimer.current = window.setTimeout(() => setMega(null), 160)
  }

  function closeMega() {
    window.clearTimeout(megaTimer.current)
    setMega(null)
  }

  useEffect(() => () => window.clearTimeout(megaTimer.current), [])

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
    resetMenuSearch()
  }

  function resetMenuSearch() {
    setMenuQuery('')
    setMenuApplied('')
  }

  /** 통합검색 제출 — 결과는 `/search?q=` 화면에서 본다 */
  function submitSearch(term: string) {
    const q = term.trim()
    if (q) go(`/search?q=${encodeURIComponent(q)}`)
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

  const menuResults = menuApplied ? searchMenus(menuApplied) : []
  const subMain = groupOf(hostPath.slice(1))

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
          <nav className="main-navigation" aria-label="주 메뉴" onMouseLeave={closeMegaSoon}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closeMega() }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || !mega) return
              e.preventDefault()
              const trigger = document.getElementById(`gnb-${mega}`)
              closeMega()
              megaSkipFocus.current = true
              trigger?.focus()
            }}>
            {primaryNav.map(([label, destination, group]) => {
              const sub = menuGroups.find((item) => item.root === group)
              const expanded = mega === group
              return <div key={group} className={`gnb-item ${expanded ? 'open' : ''}`} onMouseEnter={() => openMega(group)}>
                <NavLink id={`gnb-${group}`} className="gnb-trigger" to={destination} go={go} aria-current={hostPath === `/${group}` || hostPath.startsWith(`/${group}/`) ? 'page' : undefined}
                  aria-expanded={sub ? expanded : undefined} aria-controls={sub ? `gnb-panel-${group}` : undefined}
                  onFocus={() => { if (megaSkipFocus.current) { megaSkipFocus.current = false; return } openMega(group) }}>{label}</NavLink>
                {sub && expanded && <div className={`gnb-panel ${megaAnimate ? 'animate' : ''}`} id={`gnb-panel-${group}`} role="region" aria-labelledby={`gnb-${group}`}>
                  <div className="container gnb-panel-inner">
                    <div className="gnb-panel-head"><strong>{sub.label}</strong><span>{sub.items.length}개 메뉴</span></div>
                    <ul className="gnb-panel-links">{sub.items.map((item) => <li key={item.id}>
                      <NavLink to={item.path} go={go} aria-current={hostPath === item.path ? 'page' : undefined}>{item.label}</NavLink>
                    </li>)}</ul>
                    <div className="gnb-panel-actions">
                      <Button className="text-link" onClick={() => { closeMega(); toggleMenu() }}><LayoutGrid size={16} />전체 메뉴 보기</Button>
                      <Button className="text-link" onClick={() => { closeMega(); openAI() }}><MessageCircle size={16} />AI 상담에게 묻기</Button>
                    </div>
                  </div>
                </div>}
              </div>
            })}
          </nav>
          <div className="header-actions">
            <Button ref={searchTrigger} className="header-icon search-trigger" aria-label="통합검색" aria-expanded={search} onClick={() => { if (menuOpen) closeMenus(); setSearch(!search); setSearchTerm('') }}><Search size={22} /></Button>
            <Button ref={menuTrigger} className="header-icon menu-trigger" aria-label="전체 메뉴" aria-expanded={menuOpen} onClick={toggleMenu}>{menuOpen ? <X size={23} /> : <Menu size={23} />}</Button>
          </div>
        </div>
      </header>
      {search && <div className="site-popover" role="dialog" aria-label="통합검색"><div className="container popover-inner">
        <div className="section-head"><Heading>통합검색</Heading><Button aria-label="검색 닫기" onClick={closeMenus}><X size={22} /></Button></div>
        <form className="search-hero" role="search" onSubmit={(e) => { e.preventDefault(); submitSearch(searchTerm) }}>
          <label className="search-field"><Search size={20} aria-hidden="true" /><Input autoFocus aria-label="통합검색어" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="메뉴 · 상품 · 새소식 · 약관을 검색합니다" /></label>
          <Button type="submit" variant="primary">검색</Button>
        </form>
        <div className="search-keywords"><span>자주 찾는 검색어</span>{popularKeywords.map((k) => <Button key={k} className="chip" onClick={() => submitSearch(k)}>{k}</Button>)}</div>
      </div></div>}
      {menuOpen && <section className="site-popover" aria-label="전체 메뉴"><div className="container popover-inner">
        <div className="section-head"><Heading><LayoutGrid size={21} />전체 메뉴</Heading><Button aria-label="전체 메뉴 닫기" onClick={closeMenus}><X size={22} /></Button></div>
        <div className="menu-mobile-customer"><UserRound size={17} /><NavLink to="/select" go={go}>{customer === null ? '고객 선택' : `${customers[customer].name}님 · 변경`}</NavLink></div>
        <form className="menu-search" role="search" onSubmit={(e) => { e.preventDefault(); setMenuApplied(menuQuery.trim()) }}>
          <label className="search-field"><Input aria-label="메뉴 검색어" value={menuQuery} onChange={(e) => setMenuQuery(e.target.value)} placeholder="메뉴 이름을 입력하고 Enter" />
            <Button type="submit" className="menu-search-button" aria-label="메뉴 검색"><Search size={20} /></Button></label>
        </form>
        {menuApplied ? <div className="menu-search-results">
          <div className="menu-search-head"><p><b>'{menuApplied}'</b> 메뉴 검색 결과 <b>{menuResults.length}</b>건</p><Button className="text-link" onClick={resetMenuSearch}>전체 메뉴 보기</Button></div>
          {menuResults.length ? <div className="search-results">{menuResults.map((item) => <NavLink to={item.path} go={go} key={item.id}><span><small>{item.group}</small><span><Highlight text={item.label} term={menuApplied} /></span></span><ChevronRight size={14} /></NavLink>)}</div> :
            <p className="empty">'{menuApplied}'와 일치하는 메뉴가 없습니다. 다른 이름으로 검색해 주세요.</p>}
        </div> : <>
        <div className="menu-tabs tabs"><Button aria-pressed={!groupFilter} onClick={() => setGroupFilter('')}>전체</Button>{menuGroups.map((group) => <Button key={group.root} aria-pressed={groupFilter === group.root} onClick={() => setGroupFilter(group.root)}>{group.label}</Button>)}</div>
        <div className="full-menu-grid">{menuGroups.filter((group) => !groupFilter || group.root === groupFilter).map((group) => <section key={group.root}>
          <Heading as="h3">{group.label}</Heading>{group.items.map((item) => <NavLink to={item.path} go={go} key={item.id}>{item.label}<ChevronRight size={14} /></NavLink>)}
        </section>)}</div>
        </>}
      </div></section>}
      {(menuOpen || search) && <Button className="site-scrim" aria-label="메뉴 닫기" onClick={closeMenus} tabIndex={-1} />}
      {paused && <div className="bank-alert"><div className="container"><CircleAlert size={18} /><p>{pausedText}</p><Button className="text-link" onClick={() => openAI('handoff')}>상담원 연결</Button></div></div>}
      {hostPath === '/' ? <Home go={go} openAI={openAI} customer={customer} /> : isSelecting ? <CustomerSelect go={go} customer={customer} choose={confirmCustomer} /> :
        subMain ? <SubMain key={hostPath} group={subMain} go={go} openAI={openAI} customer={customer} /> :
        hostPath === '/search' ? <SearchPage key={url.searchParams.get('q') ?? ''} term={url.searchParams.get('q') ?? ''} go={go} openAI={openAI} /> :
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
