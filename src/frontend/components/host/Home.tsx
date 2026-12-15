'use client'

import { useEffect, useState } from 'react'
import {
  ArrowDownUp, ArrowLeftRight, ArrowRight, Banknote, BookOpen,
  ChartNoAxesColumnIncreasing, ChevronLeft, ChevronRight, ClipboardList,
  Coins, FileCheck, FileText, Globe2, Headset, Landmark, MapPin, Pause, Play, Plus,
  ReceiptText, ShieldCheck, Wallet, WalletCards,
} from 'lucide-react'
import { accounts, customers, depositRates, depositTime, notices } from '@/lib/banking'
import { Button, Heading, NavLink, SectionHead, type Navigate, type OpenAI } from '@/components/ui'

const slides = [
  { badge: '서비스 안내', title: <>금융 정보를<br />한눈에 확인하세요</>, copy: '계좌 조회부터 상품 공시, 약관까지 한곳에서 확인하세요.', action: '서비스 둘러보기', path: '/?menu=open', icon: null },
  { badge: '이용 안내', title: <>내 예금과 대출을<br />한 화면에서</>, copy: '보유 상품과 다가오는 만기일을 확인하세요.', action: '계좌 조회', path: '/inquiry/accounts', icon: WalletCards },
  { badge: '공시 안내', title: <>대출 기준금리<br />공시 일정 안내</>, copy: 'COFIX 공시 일정과 기준시각을 확인하세요.', action: '공시 일정 보기', path: '/news/2', icon: ChartNoAxesColumnIncreasing },
]

const daily = [
  { label: '공과금', icon: ReceiptText, path: '/bills/my' },
  { label: '환율', icon: Globe2, path: '/fx/rates' },
  { label: '계좌이동', icon: ArrowDownUp, path: '/transfer/switch' },
  { label: '증명서', icon: FileCheck, path: '/my/certificates' },
  { label: '빠른조회', icon: ClipboardList, path: '/inquiry/transactions' },
  { label: '고객센터', icon: Headset },
]

const products = [
  { label: '예적금', copy: '예금 · 적금 상품 보기', icon: Coins, path: '/catalog/deposit' },
  { label: '환전지갑', copy: '환전 서비스 안내', icon: Wallet, path: '/fx/wallet' },
  { label: '퇴직연금', copy: '퇴직연금 상품 안내', icon: ShieldCheck, path: '/catalog/pension' },
  { label: '대출', copy: '대출 상품 정보 보기', icon: Banknote, path: '/catalog/loan' },
]

const shortcuts = [
  { label: '상품공시실', icon: Landmark, path: '/catalog/all' },
  { label: '서식 · 약관자료실', icon: BookOpen, source: 'deposit/5' },
  { label: '금리안내', icon: ChartNoAxesColumnIncreasing, path: '/inquiry/rates' },
  { label: '영업점 찾기', icon: MapPin, path: '/branches' },
  { label: '고객의 소리', icon: Headset },
  { label: '수수료 안내', icon: FileText, path: '/inquiry/rates?tab=fees' },
]

export default function Home({ go, openAI, customer }: { go: Navigate; openAI: OpenAI; customer: number | null }) {
  const [current, setCurrent] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const slide = slides[current]
  const shift = (n: number) => setCurrent((prev) => (prev + n + slides.length) % slides.length)
  useEffect(() => {
    // 서버 렌더에는 matchMedia 가 없다. 사용자 설정은 마운트 뒤에 읽는다
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true)
  }, [])

  useEffect(() => {
    if (paused || hovered) return
    const timer = window.setTimeout(() => setCurrent((n) => (n + 1) % slides.length), 12000)
    return () => window.clearTimeout(timer)
  }, [current, paused, hovered])

  const holdings = customer === null ? [] : accounts[customer]
  const deposits = holdings.filter((a) => a[1] !== '신용대출')
  const loans = holdings.filter((a) => a[1] === '신용대출')
  const annualRate = depositRates.find((rate) => rate.name === '정기예금' && rate.term === 12)

  return <main id="main" className="home">
    <div className="feature-zone">
      <div className="container feature-grid">
        <section className={paused ? 'hero motion-paused' : 'hero'} aria-label="서비스 안내 슬라이드" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHovered(false) }}>
          {slide.icon ? <div className="slide-symbol" aria-hidden="true"><slide.icon size={92} strokeWidth={1.1} /></div> : <img className="hero-art" src="/financial-guide.webp" alt="" fetchPriority="high" />}
          <div className="hero-content" key={current}>
            <span className="eyebrow">{slide.badge}</span>
            <Heading as="h1">{slide.title}</Heading>
            <p>{slide.copy}</p>
            <NavLink className="button primary hero-cta" to={slide.path} go={go}>{slide.action}<ArrowRight size={16} /></NavLink>
          </div>
          <div className="slide-controls">
            <span aria-label={`전체 3장 중 ${current + 1}번째`}><b>0{current + 1}</b><span className="slide-slash">/</span>03</span>
            <Button className="slide-button" aria-label="이전 슬라이드" onClick={() => shift(-1)}><ChevronLeft size={16} /></Button>
            <Button className="slide-button" aria-label="다음 슬라이드" onClick={() => shift(1)}><ChevronRight size={16} /></Button>
            <Button className="slide-button" aria-label={paused ? '자동 넘김 재생' : '자동 넘김 일시정지'} onClick={() => setPaused(!paused)}>{paused ? <Play size={13} /> : <Pause size={13} />}</Button>
          </div>
        </section>
        <section className="quick panel">
          <SectionHead title="빠른 메뉴" />
          <div className="primary-quick">
            <NavLink to="/inquiry/accounts" go={go}><ClipboardList size={24} /><span>조회</span><ChevronRight size={16} className="quick-arrow" /></NavLink>
            <NavLink to="/transfer/account" go={go}><ArrowLeftRight size={24} /><span>이체</span><ChevronRight size={16} className="quick-arrow" /></NavLink>
          </div>
          <div className="daily-grid">
            {daily.map(({ label, icon: Icon, path }) => path ?
              <NavLink key={label} to={path} go={go}><Icon size={21} /><span>{label}</span></NavLink> :
              <Button key={label} onClick={() => openAI('handoff')}><Icon size={21} /><span>{label}</span></Button>)}
          </div>
        </section>
      </div>
    </div>
    <div className="container home-sections">
      <section className="financial">
        <SectionHead title="내 금융 정보">
          {customer === null ? <span className="section-meta"><ShieldCheck size={15} /> 모의 고객 선택 후 확인</span> :
            <NavLink className="section-meta text-link" to="/my/finance" go={go}>{customers[customer].name}님의 금융현황 <ChevronRight size={16} /></NavLink>}
        </SectionHead>
        <div className="finance-grid">
          {customer === null ? <div className="panel finance-empty">
            <span className="tile-icon"><WalletCards size={24} /></span>
            <div><Heading as="h3">예금 · 대출 보유 현황</Heading><p>고객을 선택하면 보유 예금 · 대출을 보여 드립니다.</p></div>
            <NavLink className="button outline" to="/select" go={go}>고객 선택<ChevronRight size={16} /></NavLink>
          </div> : [
            { label: '보유 예금', data: deposits, path: '/inquiry/accounts', icon: WalletCards },
            { label: '보유 대출', data: loans, path: '/loan/accounts', icon: Banknote },
          ].map(({ label, data, path, icon: Icon }) => <NavLink className="panel holding-card" key={label} to={path} go={go}>
            <span className="tile-icon"><Icon size={23} /></span>
            <div><Heading as="h3">{label} <span>{data.length}건</span></Heading><p>{data.map((a) => a[0]).join(' · ') || '보유 내역 없음'}</p></div><ChevronRight className="trailing" size={17} />
          </NavLink>)}
          <NavLink className="panel rate-card" to="/inquiry/rates" go={go}>
            <span className="tile-icon"><ChartNoAxesColumnIncreasing size={23} /></span>
            <div><Heading as="h3">고시 금리</Heading>{annualRate && <p>정기예금 12개월 <span className="number-date"><b>연 {annualRate.rate.toFixed(2)}%</b> <small>({depositTime})</small></span></p>}</div><ChevronRight className="trailing" size={17} />
          </NavLink>
        </div>
      </section>
      <section className="bank-products">
        <SectionHead title="상품 바로가기"><NavLink className="more" to="/catalog/all" go={go}>전체 상품 <ChevronRight size={16} /></NavLink></SectionHead>
        <div className="panel products-grid">{products.map(({ label, copy, icon: Icon, path }) =>
          <NavLink key={label} to={path} go={go}><Icon size={26} /><div><Heading as="h3">{label}</Heading><p>{copy}</p></div><ChevronRight size={16} className="trailing" /></NavLink>
        )}</div>
      </section>
      <div className="news-grid">
        <section>
          <SectionHead title="새소식"><NavLink to="/news" go={go} className="more">더보기 <Plus size={16} /></NavLink></SectionHead>
          <div className="news-list">{notices.slice(0, 3).map((notice, i) =>
            <NavLink to={`/news/${i + 1}`} go={go} key={notice.title}><span>{notice.title}</span><time dateTime={notice.date}>{notice.date.replaceAll('-', '.')}</time></NavLink>
          )}</div>
        </section>
        <section>
          <SectionHead title="이용 안내" />
          <div className="shortcut-grid">{shortcuts.map(({ label, icon: Icon, path, source }) => path ?
            <NavLink key={label} to={path} go={go}><Icon size={19} />{label}</NavLink> :
            <Button key={label} onClick={() => source ? openAI('source', source) : openAI('handoff')}><Icon size={19} />{label}</Button>)}</div>
        </section>
      </div>
    </div>
  </main>
}
