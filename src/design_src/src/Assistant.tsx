import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, ChevronDown, ChevronRight, CircleAlert,
  FileText, Headset, Info, Landmark, List, LockKeyhole, MessageCircle, Plus, Shield, Square,
  ThumbsDown, ThumbsUp, X,
} from 'lucide-react'
import { disclosure, findArticle, makeReply, maskInput, pausedText, questions, terms, type Reply } from './banking'
import { Button, DemoBadge, Heading, Textarea, type Navigate } from './ui'

export type AssistantView = 'chat' | 'sessions' | 'source' | 'handoff'
type Turn = { id: number; question: string; masked: boolean; reply?: Reply }
export type Session = { id: string; owner: number; time: string; turns: Turn[] }
type Props = {
  open: boolean; view: AssistantView; sourceKey: string; sessionId: string; customer: number | null; paused: boolean
  sessions: Session[]; setSessions: React.Dispatch<React.SetStateAction<Session[]>>
  change: (view: AssistantView, detail?: string) => void; close: () => void; go: Navigate
  choose: () => void; notify: () => void
}

function ReplyText({ text }: { text: string }) {
  return <p>{text.split(/((?:연 )?[\d,.]+(?:%|원) \(\d{4}-\d{2}-\d{2}[^)]*\))/g).map((part, i) =>
    i % 2 === 1 ? <span className="number-date" key={i}><b>{part.slice(0, part.indexOf(' ('))}</b><small>{part.slice(part.indexOf(' ('))}</small></span> : part
  )}</p>
}

export default function Assistant({ open, view, sourceKey, sessionId, customer, paused, sessions, setSessions, change, close, go, choose, notify }: Props) {
  const [draft, setDraft] = useState('')
  const [gate, setGate] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'checking' | 'loading' | 'streaming'>('idle')
  const [stream, setStream] = useState('')
  const [quote, setQuote] = useState<number>()
  const [highlight, setHighlight] = useState<string>()
  const [feedback, setFeedback] = useState<Record<number, string>>({})
  const [reasons, setReasons] = useState<Record<number, string>>({})
  const [handoffReason, setHandoffReason] = useState('사용자 요청')
  const [receipt, setReceipt] = useState('')
  const [newResponse, setNewResponse] = useState(false)
  const [overlay, setOverlay] = useState(() => innerWidth < 1280)
  const composer = useRef<HTMLTextAreaElement>(null)
  const shell = useRef<HTMLElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const chatPosition = useRef(0)
  const timers = useRef<number[]>([])
  const job = useRef<{ session: string; turn: number } | null>(null)
  const snapshot = useRef({ open, notify })
  snapshot.current = { open, notify }
  const session = sessions.find((s) => s.id === sessionId && s.owner === customer)
  const turns = session?.turns ?? []
  const examples = questions(customer)
  const activeJob = session?.id === job.current?.session && phase !== 'idle'
  const [requestedDoc, requestedArticle] = sourceKey.split('/')
  const doc = requestedDoc === 'loan' || requestedDoc === 'deposit' ? requestedDoc : null
  const articleNumber = Number(requestedArticle)
  const article = doc ? findArticle(doc, articleNumber) : null
  const articleNumbers = doc ? Object.keys(terms[doc].articles).map(Number) : []
  const articleIndex = articleNumbers.indexOf(articleNumber)

  useEffect(() => {
    const media = matchMedia('(max-width: 1279px)')
    const update = () => setOverlay(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!open) return
    const focus = requestAnimationFrame(() => {
      if (view === 'chat' && !composer.current?.disabled) composer.current?.focus({ preventScroll: true })
      else shell.current?.focus({ preventScroll: true })
    })
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'Tab' && overlay && shell.current) {
        const list = Array.from(shell.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), summary, select'))
          .filter((el) => el.getClientRects().length)
        if (!list.length) return
        if (event.shiftKey && (!shell.current.contains(document.activeElement) || document.activeElement === list[0] || document.activeElement === shell.current)) {
          event.preventDefault()
          list.at(-1)?.focus()
        } else if (!event.shiftKey && document.activeElement === list.at(-1)) {
          event.preventDefault()
          list[0].focus()
        }
      }
    }
    document.addEventListener('keydown', keyboard)
    return () => { cancelAnimationFrame(focus); document.removeEventListener('keydown', keyboard) }
  }, [open, view, overlay, close])

  useEffect(() => {
    if (view === 'chat' && scroll.current) scroll.current.scrollTop = chatPosition.current
    if (view !== 'chat' && scroll.current) scroll.current.scrollTop = 0
  }, [view, open, sourceKey])

  useEffect(() => {
    if (!open || view !== 'chat' || !scroll.current) return
    if (nearBottom.current) scroll.current.scrollTop = scroll.current.scrollHeight
    else if (phase === 'idle' && turns.length) setNewResponse(true)
  }, [turns.length, turns.at(-1)?.reply, phase, stream, open, view])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  function fill(text: string) {
    setDraft(text)
    requestAnimationFrame(() => composer.current?.focus())
  }

  function finish(reply: Reply) {
    const current = job.current
    if (!current) return
    timers.current.forEach(clearTimeout)
    timers.current = []
    setSessions((list) => list.map((s) => s.id === current.session ? {
      ...s, turns: s.turns.map((turn) => turn.id === current.turn ? { ...turn, reply } : turn),
    } : s))
    job.current = null
    setPhase('idle')
    setStream('')
    if (!snapshot.current.open) snapshot.current.notify()
  }

  useEffect(() => {
    if (paused && job.current) finish({ type: 'fail', text: pausedText, handoff: '사용자 요청' })
  }, [paused])

  function send(text = draft) {
    if (!text.trim() || phase !== 'idle' || paused) return
    if (customer === null) {
      setGate(true)
      return
    }
    setGate(false)
    const original = text.trim()
    const question = maskInput(original)
    const id = Date.now()
    const turn = { id, question, masked: original !== question }
    const nextId = session?.id ?? `s-${id.toString(36)}`
    const time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })
    nearBottom.current = true
    setNewResponse(false)
    job.current = { session: nextId, turn: id }
    setDraft('')
    setSessions((list) => session ? list.map((item) => item.id === nextId ? { ...item, time, turns: [...item.turns, turn] } : item) : [{ id: nextId, owner: customer, time, turns: [turn] }, ...list])
    change('chat', nextId)
    setPhase('checking')
    const reply = makeReply(question, customer)
    timers.current.push(window.setTimeout(() => setPhase('loading'), 320))
    timers.current.push(window.setTimeout(() => {
      if (reply.type) return finish(reply)
      setPhase('streaming')
      let length = 0
      function tick() {
        length += Math.max(5, Math.ceil(reply.text.length / 24))
        if (length >= reply.text.length) return finish(reply)
        setStream(reply.text.slice(0, length))
        timers.current.push(window.setTimeout(tick, 48))
      }
      tick()
    }, 820))
  }

  function viewChange(next: AssistantView, source?: string) {
    if (view === 'chat') chatPosition.current = scroll.current?.scrollTop ?? 0
    change(next, source)
  }

  function handoff(reason = '사용자 요청') {
    setHandoffReason(reason)
    setReceipt('')
    viewChange('handoff')
  }

  function newChat() {
    setDraft('')
    setGate(false)
    setQuote(undefined)
    chatPosition.current = 0
    nearBottom.current = true
    change('chat', '')
  }

  function receiveHandoff() {
    if (customer === null) return
    const id = Date.now()
    const number = `H-${String(id).slice(-6)}`
    const turn: Turn = { id, question: '', masked: false, reply: { type: 'receipt', text: `모의 상담 요청 · ${number}` } }
    const chosenId = session?.id ?? `s-${id.toString(36)}`
    setSessions((list) => session ? list.map((item) => item.id === session.id ? { ...item, turns: [...item.turns, turn] } : item) :
      [{ id: chosenId, owner: customer, time: new Date().toLocaleTimeString('ko-KR'), turns: [turn] }, ...list])
    if (!session) change('handoff', chosenId)
    setReceipt(number)
  }

  function selectArticle(key: string) {
    setHighlight(undefined)
    viewChange('source', key)
  }

  const returnToChat = () => viewChange('chat')
  const lastQuestion = [...turns].reverse().find((turn) => turn.question)?.question
  const busy = phase !== 'idle'

  return <aside hidden={!open} ref={shell} id="ai-panel" className="assistant" aria-label="AI 상담" tabIndex={-1} role={overlay ? 'dialog' : undefined} aria-modal={overlay || undefined}>
    <div className="assistant-top">
      <div className="assistant-title"><span className="mini-brand"><MessageCircle size={20} /></span><Heading>AI 상담</Heading></div>
      <div className="assistant-actions">
        <Button aria-label="새 대화" title="새 대화" onClick={newChat}><Plus size={20} /></Button>
        <Button aria-label="대화 목록" title="대화 목록" aria-pressed={view === 'sessions'} onClick={() => viewChange(view === 'sessions' ? 'chat' : 'sessions')}><List size={19} /></Button>
        <Button className="help-action" aria-label="상담원 연결" onClick={() => handoff()}><Headset size={16} /><span>상담원 연결</span></Button>
        <Button aria-label="AI 상담 닫기" onClick={close}><X size={21} /></Button>
      </div>
    </div>
    <div className="ai-notice">
      <div><Info size={17} /><p>AI가 생성한 응답입니다. 예금 · 대출 약관과 조회 결과를 안내하며, 상품 가입 권유나 대출 심사는 하지 않습니다. 정확한 내용은 약관 원문과 상담원을 통해 확인하세요.</p></div>
      <DemoBadge />
      <p className="privacy-line"><LockKeyhole size={14} />이름 · 연락처 · 주민등록번호 · 계좌번호는 입력하지 마세요.</p>
    </div>
    {paused && <div className="alert danger"><CircleAlert size={18} /><div>{pausedText}<Button className="text-link" onClick={() => handoff()}>상담원 연결 <ArrowRight size={14} /></Button></div></div>}
    <div ref={scroll} className="assistant-scroll" onScroll={(event) => {
      if (view !== 'chat') return
      const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
      chatPosition.current = scrollTop
      nearBottom.current = scrollHeight - scrollTop - clientHeight < 50
      if (nearBottom.current) setNewResponse(false)
    }}>
      {view === 'chat' && <>
        {turns.length === 0 ? <div className="ai-welcome">
          <div className="welcome-icon"><MessageCircle size={25} /></div>
          <Heading as="h3">무엇을 알려 드릴 수 있나요?</Heading>
          <p>예금 · 대출 약관, 내 계좌 정보, 고시 금리를 안내합니다. 가입 · 이체 · 해지 같은 거래와 상품 추천 · 대출 심사는 하지 않습니다.</p>
          <p className="prompt-label">이렇게 물어보세요</p>
          <div className="prompt-list">{examples.map((item) => <Button disabled={paused || busy} key={item.label} onClick={() => fill(item.text)}><div><small>{item.label}</small><span>{item.text}</span></div><ArrowRight size={16} /></Button>)}</div>
          {sessionId && !session && <p className="empty">대화를 찾을 수 없습니다.</p>}
        </div> : <div className="conversation" aria-live="polite">
          {turns.map((turn, index) => <div className="turn" key={turn.id}>
            {turn.question && <div className="user-line"><p>{turn.question}</p>{turn.masked && <small>개인정보 일부를 가렸습니다. 가려진 내용은 저장되지 않습니다.</small>}</div>}
            {turn.reply ? (() => {
              const reply = turn.reply
              const ref = reply.source
              const title = ref ? `[${ref.doc === 'deposit' ? '예금' : '대출'} 제${ref.article}조]` : ''
              const alert = reply.type && ['warning', 'fail', 'refuse'].includes(reply.type)
              return <>
                <div className={`answer ${alert ? `alert ${reply.type === 'warning' ? 'warning' : 'danger'}` : ''}`}>
                  {alert && <CircleAlert size={19} />}
                  <div>
                    <ReplyText text={reply.text} />
                    {reply.disclosure && <p className="reply-disclosure"><Info size={14} />{disclosure}</p>}
                    {ref && <>
                      <Button className="chip source-chip" aria-expanded={quote === turn.id} onClick={() => setQuote(quote === turn.id ? undefined : turn.id)}><FileText size={15} />{title}<ChevronDown size={14} /></Button>
                      {quote === turn.id && <div className="source-peek"><small>{terms[ref.doc].name} · 시행일 2026-01-01</small><p>{findArticle(ref.doc, ref.article)?.lines[ref.line]}</p>
                        <Button className="text-link" onClick={() => {
                          const key = `${ref.doc}/${ref.article}`
                          setHighlight(`${key}/${ref.line}`)
                          viewChange('source', key)
                        }}>원문 전체 보기 <ArrowRight size={15} /></Button></div>}
                    </>}
                    {reply.options && index === turns.length - 1 && <div className="reply-buttons">{reply.options.map((option) => <Button className="chip" key={option} onClick={() => send(option)}>{option}</Button>)}</div>}
                    {alert && <div className="reply-buttons">
                      {reply.type === 'fail' && !paused && <Button variant="outline" onClick={() => send(turn.question)}>다시 시도</Button>}
                      {reply.action === 'compare' && <Button variant="outline" onClick={() => go('/products')}>상품 정보 비교</Button>}
                      {reply.action === 'rephrase' && <Button variant="outline" onClick={() => fill(turn.question)}>질문 다시 쓰기</Button>}
                      {reply.action === 'examples' && examples.slice(0, 2).map((item) => <Button className="chip" key={item.label} onClick={() => fill(item.text)}>{item.text}</Button>)}
                      {reply.handoff && <Button variant="outline" onClick={() => handoff(reply.handoff)}>상담원 연결</Button>}
                    </div>}
                  </div>
                </div>
                {!reply.type && <>
                  <div className="feedback">
                    <Button aria-label="도움이 됐어요" aria-pressed={feedback[turn.id] === 'up'} onClick={() => setFeedback({ ...feedback, [turn.id]: 'up' })}><ThumbsUp size={15} /></Button>
                    <Button aria-label="도움이 되지 않았어요" aria-pressed={feedback[turn.id] === 'down'} onClick={() => setFeedback({ ...feedback, [turn.id]: 'down' })}><ThumbsDown size={15} /></Button>
                    {feedback[turn.id] === 'up' && <small>의견을 남겼습니다.</small>}
                  </div>
                  {feedback[turn.id] === 'down' && <div className="reply-buttons">{['답이 틀렸다', '근거가 맞지 않다', '질문과 다른 답이다', '기타'].map((label) => <Button className="chip" key={label} aria-pressed={reasons[turn.id] === label} onClick={() => setReasons({ ...reasons, [turn.id]: label })}>{label}</Button>)}</div>}
                  {index === turns.length - 1 && !busy && <div className="followups">{(ref?.doc === 'deposit' && ref.article === 5 ? ['이체 한도도 알려주세요', '제 계좌 알려주세요', '정기예금 금리 지금 얼마예요?'] : ['제 계좌 알려주세요', '정기예금 금리 지금 얼마예요?', '타행 이체 수수료가 얼마예요?']).filter((label) => label !== turn.question).map((label) => <Button key={label} className="chip" onClick={() => fill(label)}>{label}<ArrowRight size={13} /></Button>)}</div>}
                </>}
              </>
            })() : activeJob && job.current?.turn === turn.id && <div className="answer pending">
              {phase === 'streaming' ? <p aria-hidden="true">{stream}<span className="cursor" /></p> : <div className="typing"><span className="dots" aria-hidden="true">•••</span>{phase === 'checking' ? '질문 확인 중' : '조회 중'}</div>}
            </div>}
          </div>)}
        </div>}
        {gate && customer === null && <div className="alert warning customer-gate"><Info size={18} /><div><strong>먼저 고객을 선택하세요.</strong><p>작성한 질문은 고객 선택 후에도 남아 있습니다.</p><Button variant="outline" onClick={() => { setDraft(maskInput(draft)); choose() }}>고객 선택<ArrowRight size={15} /></Button></div></div>}
      </>}
      {view === 'sessions' && <div className="assistant-document">
        <div className="view-title"><Heading as="h3">지난 대화</Heading><Button aria-label="목록 닫기" onClick={returnToChat}><X size={20} /></Button></div>
        <Button variant="outline" className="full-button" onClick={newChat}><Plus size={17} />새 대화</Button>
        {sessions.some((s) => s.owner === customer) ? <div className="session-list"><p>오늘</p>{sessions.filter((s) => s.owner === customer).map((s) => <Button key={s.id} aria-current={sessionId === s.id} onClick={() => { nearBottom.current = true; chatPosition.current = 0; change('chat', s.id) }}>
          <MessageCircle size={17} /><span>{s.turns[0]?.question || '상담원 연결'}</span><small>{s.time}</small>{sessionId === s.id && <Check size={15} />}
        </Button>)}</div> : <p className="empty">지난 대화가 없습니다.</p>}
      </div>}
      {view === 'source' && <div className="assistant-document">
        <Button className="back-link" onClick={returnToChat}><ArrowLeft size={16} />대화로 돌아가기</Button>
        {doc && <div className="source-banner"><BookOpen size={20} /><Heading as="h3">{terms[doc].name} (모의)</Heading><p>시행일 2026-01-01</p></div>}
        {doc && <details className="contents" key={doc}><summary>목차</summary>{articleNumbers.map((number) => <Button key={number} onClick={() => selectArticle(`${doc}/${number}`)} aria-current={number === articleNumber}>제{number}조 ({findArticle(doc, number).title})</Button>)}</details>}
        {article && doc ? <>
          <div className="source-text"><Heading as="h3">제{articleNumber}조 ({article.title})</Heading>
            {article.lines.map((line, i) => <p key={line} className={highlight === `${sourceKey}/${i}` ? 'quoted' : undefined}><span>{i + 1}.</span> {line}</p>)}
          </div>
          <div className="article-nav"><Button variant="outline" disabled={articleIndex < 1} onClick={() => selectArticle(`${doc}/${articleNumbers[articleIndex - 1]}`)}><ArrowLeft size={14} />이전 조항</Button>
            <Button variant="outline" disabled={articleIndex >= articleNumbers.length - 1} onClick={() => selectArticle(`${doc}/${articleNumbers[articleIndex + 1]}`)}>다음 조항 <ChevronRight size={14} /></Button></div>
          <p className="document-note">교육용 약관 예시로 실제 금융기관의 약관이 아닙니다.</p>
        </> : <p className="empty">해당 조항을 찾을 수 없습니다.</p>}
      </div>}
      {view === 'handoff' && <div className="assistant-document handoff">
        <Button className="back-link" onClick={() => { setReceipt(''); returnToChat() }}><ArrowLeft size={16} />대화로 돌아가기</Button>
        <span className="welcome-icon">{receipt ? <Check size={24} /> : <Headset size={24} />}</span>
        <Heading as="h3">{receipt ? '상담 요청이 접수되었습니다 (모의)' : '상담원 연결'}</Heading>
        <p>이 화면은 교육용이며 실제 상담 채널에는 연결되지 않습니다.</p>
        {receipt && <div className="receipt"><Check size={18} /> 접수 번호 <strong>{receipt}</strong></div>}
        <dl><dt><Headset size={16} /> 연결 수단</dt><dd>고객센터 전화 · 영업점 방문</dd><dt><Landmark size={16} /> 영업시간</dt><dd>영업일 09:00 ~ 16:00 (모의)</dd></dl>
        {customer !== null && <>
          <p className="handoff-reason">연결 사유 <b>{handoffReason}</b></p>
          <div className="handoff-summary"><strong>{receipt ? '전달된 내용 (모의)' : '상담원에게 전달되는 내용'}</strong><p>{lastQuestion ? `문의 내용: ${lastQuestion}` : '전달할 대화가 없습니다.'}</p></div>
          <p className="privacy-line"><Shield size={16} /> 계좌번호 · 주민등록번호는 상담원에게 전달하지 않습니다.</p>
          {handoffReason === '금지 요청' && <p className="document-note">{disclosure}</p>}
          <Button className="full-button" variant="primary" onClick={receipt ? () => { setReceipt(''); returnToChat() } : receiveHandoff}>{receipt ? '대화 계속하기' : '상담 요청 접수 (모의)'}</Button>
        </>}
      </div>}
    </div>
    {newResponse && view === 'chat' && <Button className="jump-response" variant="outline" onClick={() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; setNewResponse(false) }}>새 응답 보기 <ChevronDown size={16} /></Button>}
    <div className="assistant-bottom">
      {view === 'chat' && <form className="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
        <Textarea ref={composer} aria-label="질문 입력" placeholder={paused ? '지금은 입력할 수 없습니다' : busy ? '답변을 준비하고 있습니다' : '질문을 입력하세요'} value={draft} rows={Math.min(5, draft.split('\n').length)} maxLength={1000} disabled={busy || paused} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
        }} />
        {activeJob && phase === 'streaming' ? <Button variant="primary" aria-label="답변 중단" onClick={() => finish({ type: 'fail', text: '답변을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.', handoff: '사용자 요청' })}><Square size={17} /></Button> :
          <Button variant="primary" type="submit" disabled={!draft.trim() || busy || paused} aria-label="전송"><ArrowUp size={22} /></Button>}
      </form>}
      <p className="ai-footnote">AI 답변은 참고용입니다. 금액 · 금리는 약관 원문과 상담원을 통해 확인하세요.</p>
    </div>
  </aside>
}
