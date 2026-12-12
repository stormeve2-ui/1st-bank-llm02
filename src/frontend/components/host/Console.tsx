'use client'

import { useState } from 'react'
import { Activity, ArrowLeft, CircleAlert, FileSearch, History, LockKeyhole, Power } from 'lucide-react'
import type { Session } from '@/lib/chat'
import { asOf, findArticle, terms, type DocCode } from '@/lib/banking'
import { Button, DemoBadge, Heading, Input, NavLink, Table, type Navigate } from '@/components/ui'

const sections = [
  { path: '/admin/monitor', label: '운영 모니터링', Icon: Activity },
  { path: '/admin/sessions', label: '대화 이력 조회', Icon: History },
  { path: '/admin/killswitch', label: '킬 스위치 조작', Icon: Power },
  { path: '/admin/search-debug', label: '약관 검색 디버깅', Icon: FileSearch },
]

export default function Console({ path, go, authenticated, setAuthenticated, paused, setPaused, sessions }: {
  path: string; go: Navigate; authenticated: boolean; setAuthenticated: (value: boolean) => void
  paused: boolean; setPaused: (value: boolean) => void; sessions: Session[]
}) {
  const [confirmation, setConfirmation] = useState(false)
  const [reason, setReason] = useState('')
  const [audit, setAudit] = useState<{ time: string; state: string; reason: string }[]>([])
  const [sessionId, setSessionId] = useState('')
  const [input, setInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const active = sections.find((s) => s.path === path) ?? sections[0]
  const turns = sessions.flatMap((session) => session.turns)
  const inspected = sessions.find((session) => session.id === sessionId)
  const resolved = turns.filter((turn) => turn.reply)
  const sourceRows = (Object.keys(terms) as DocCode[]).flatMap((doc) => Object.keys(terms[doc].articles).map((number) => ({ doc, number, data: findArticle(doc, Number(number)) }))).filter(({ data }) => keyword && `${data.title} ${data.lines.join(' ')}`.includes(keyword))
  return <div className="console">
    <header className="console-top"><div className="container"><strong className="wordmark">퍼스트뱅크</strong><span className="console-label">운영 콘솔</span><DemoBadge />
      {authenticated && <Button onClick={() => { setAuthenticated(false); go('/admin') }}>나가기</Button>}</div></header>
    {!authenticated ? <main className="container select-page"><NavLink to="/" go={go} className="back-link"><ArrowLeft size={17} />은행 홈으로</NavLink>
      <section className="panel selection"><span className="tile-icon"><LockKeyhole size={24} /></span><Heading as="h1">운영 콘솔</Heading>
        <p>교육용 모의 운영 환경입니다. 실제 관리자 인증이나 업무 시스템 연결은 수행하지 않습니다.</p>
        <Button variant="primary" onClick={() => { setAuthenticated(true); go(path === '/admin' ? '/admin/monitor' : path) }}>모의 운영자 세션 시작</Button></section></main> :
      <main className="container console-grid">
        <nav className="panel section-nav" aria-label="운영 메뉴"><Heading>운영 관리</Heading>
          {sections.map(({ path: link, label, Icon }) => <NavLink to={link} go={go} key={link} aria-current={link === active.path ? 'page' : undefined}><Icon size={17} />{label}</NavLink>)}
          <NavLink to="/" go={go}><ArrowLeft size={17} />은행 홈</NavLink>
        </nav>
        <div><header className="page-banner"><div><span>FIRST BANK · OPERATIONS</span><Heading as="h1">{active.label}</Heading></div><active.Icon size={42} strokeWidth={1.2} /></header>
          <section className="panel inner-card">
            {active.path.endsWith('monitor') && <>
              <p className="context-note">현재 프로토타입 탭의 모의 지표 · 기준 데이터 {asOf}</p>
              <div className="metric-grid">{[['질의', turns.filter((turn) => turn.question).length], ['응답', resolved.length], ['폴백 · 차단', resolved.filter((turn) => turn.reply?.fallback || turn.reply?.error).length], ['상담 이관', resolved.filter((turn) => turn.reply?.receipt).length]].map(([label, count]) => <div key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>
              <p className={paused ? 'alert danger' : 'alert'}><Activity size={18} />AI 상담 상태: {paused ? '중지됨' : '정상'}</p>
            </>}
            {active.path.endsWith('sessions') && <>
              <p className="context-note">현재 탭에서 생성된 교육용 대화만 조회할 수 있습니다.</p>
              <Table headers={['세션', '마지막 대화', '턴 수', '조회']} rows={sessions.map((item) => [item.id, item.time, item.turns.length, <Button variant="outline" onClick={() => setSessionId(item.id)}>상세 보기</Button>])} />
              {inspected && <div className="calc-result"><Heading as="h3">마스킹된 대화</Heading>{inspected.turns.map((turn) => <div key={turn.id} className="audit-turn"><strong>{turn.question || '상담 이관'}</strong><p>{turn.reply?.text || '응답 준비 중'}</p></div>)}</div>}
            </>}
            {active.path.endsWith('killswitch') && <>
              <div className={`alert ${paused ? 'danger' : ''}`}><CircleAlert size={20} /><p>AI 상담 상태: <strong>{paused ? '중지됨 (ON)' : '운영 중 (OFF)'}</strong>. 중지해도 상담원 연결 안내는 계속 제공됩니다.</p></div>
              {!confirmation ? <Button variant="outline" onClick={() => setConfirmation(true)}>{paused ? '상담 재개' : 'AI 상담 중지'}</Button> :
                <form className="bank-form" onSubmit={(e) => {
                  e.preventDefault()
                  if (!reason.trim()) return
                  setPaused(!paused)
                  setAudit([{ time: new Date().toLocaleTimeString('ko-KR'), state: paused ? '재개' : '중지', reason: reason.trim() }, ...audit])
                  setConfirmation(false); setReason('')
                }}>
                  <label>조작 사유<Input value={reason} required maxLength={120} onChange={(e) => setReason(e.target.value)} /></label>
                  <Button variant="primary" type="submit" disabled={!reason.trim()}>확인 (모의)</Button>
                  <Button variant="outline" onClick={() => { setConfirmation(false); setReason('') }}>취소</Button>
                </form>}
              <Heading as="h3" className="table-title">이 화면의 모의 조작 이력</Heading><Table headers={['시각', '상태', '사유']} rows={audit.map((item) => [item.time, item.state, item.reason])} />
            </>}
            {active.path.endsWith('search-debug') && <>
              <p className="context-note">내장된 교육용 약관에서 키워드와 일치하는 조항을 찾습니다.</p>
              <form className="bank-form" onSubmit={(e) => { e.preventDefault(); setKeyword(input.trim()) }}><label>약관 검색어<Input placeholder="예: 수수료" value={input} onChange={(e) => setInput(e.target.value)} required /></label><Button type="submit" variant="primary">검색</Button></form>
              {keyword && <Table headers={['문서', '조항', '원문']} rows={sourceRows.map(({ doc, number, data }) => [terms[doc].name, `제${number}조 (${data.title})`, data.lines.join(' ')])} />}
            </>}
          </section>
        </div>
      </main>}
  </div>
}
