'use client'

/**
 * GL-08 AI 상담 패널 · 패널 뷰 4종 (chat · sessions · source · handoff) — P-06 1절 · 2.1절
 *
 * 답변 본문 · 출처 · 고지 · 후속 질문은 **전부 서버가 보낸 SSE 이벤트**로만 그린다 (D-02 2.3절).
 * 화면이 답을 만들거나 보정하지 않는다 — 그래야 환각 · 폴백 · 고지 누락이 화면에서 그대로 보인다.
 */
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, ChevronDown, ChevronRight, CircleAlert,
  Headset, Info, Landmark, List, ListChecks, LockKeyhole, MessageCircle, Plus, Shield, Sparkles, Square,
  ThumbsDown, ThumbsUp, X,
} from 'lucide-react'
import { findArticle, maskInput, pausedText, questions, terms } from '@/lib/banking'
import {
  CARD_MAX, ChatStreamError, emptyReply, fetchSource, joOf, messageOf, replyTone, streamChat,
  type Citation, type Reply, type Session, type SourceDoc, type Turn,
} from '@/lib/chat'
import { clarifyQuestions, compoundQuestions, sampleQuestions } from '@/lib/evalQuestions'
import { ReplyText } from '@/components/chat/ReplyText'
import { AnswerCardView, CitationCard } from '@/components/chat/AnswerBlocks'
import CustomerPicker from '@/components/CustomerPicker'
import { Button, DemoBadge, Heading, Textarea, type Navigate } from '@/components/ui'

export type AssistantView = 'chat' | 'sessions' | 'source' | 'handoff'
type Props = {
  open: boolean; view: AssistantView; sourceKey: string; sessionId: string; customer: number | null; paused: boolean
  sessions: Session[]; setSessions: React.Dispatch<React.SetStateAction<Session[]>>
  change: (view: AssistantView, detail?: string) => void; close: () => void; go: Navigate
  /** S0 안내 블록 안에서 고객을 확정한다 (API-003). 실패 문구 또는 null. 호스트 화면을 옮기지 않는다 */
  choose: (index: number, customerId: string) => Promise<string | null>; notify: () => void
  /** 활성 세션이 없을 때 서버에 세션을 만든다 (API-003). 주체는 여기서만 정해진다 — G-A3 */
  ensureSession: () => Promise<string>
}

export default function Assistant({
  open, view, sourceKey, sessionId, customer, paused, sessions, setSessions,
  change, close, go, choose, notify, ensureSession,
}: Props) {
  const [draft, setDraft] = useState('')
  const [gate, setGate] = useState(false)
  const gateRef = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<'idle' | 'checking' | 'loading' | 'streaming'>('idle')
  const [stream, setStream] = useState('')
  const [highlight, setHighlight] = useState<string>()
  const [feedback, setFeedback] = useState<Record<number, string>>({})
  const [reasons, setReasons] = useState<Record<number, string>>({})
  // AB-08 되묻기 칩 — 고른 칩을 선택 상태로 남긴다 (턴 id -> 고른 선택지)
  const [picked, setPicked] = useState<Record<number, string>>({})
  const [handoffReason, setHandoffReason] = useState('사용자 요청')
  const [receipt, setReceipt] = useState('')
  const [newResponse, setNewResponse] = useState(false)
  const [overlay, setOverlay] = useState(false)
  // 질문샘플모음 — 입력창 왼쪽 단추 · 위로 펼쳐지는 플로팅 목록 (rag/evalset.py 질의 10건)
  const [samplesOpen, setSamplesOpen] = useState(false)
  const samplesRef = useRef<HTMLDivElement>(null)
  // 출처 원문 팝업 — 상담창 위에 띄운다. 대화 화면을 바꾸지 않는다 (스크롤 · 입력 중 내용 유지)
  const [popup, setPopup] = useState<{ citation: Citation; doc?: SourceDoc; error?: string }>()
  const popupRef = useRef<HTMLDivElement>(null)
  const popupAbort = useRef<AbortController | null>(null)
  const popupOpener = useRef<HTMLElement | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const shell = useRef<HTMLElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const chatPosition = useRef(0)
  const abort = useRef<AbortController | null>(null)
  const job = useRef<{ session: string; turn: number } | null>(null)
  const pending = useRef<string | null>(null)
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
    update()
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

  useEffect(() => () => { abort.current?.abort(); popupAbort.current?.abort() }, [])

  // 질문샘플모음 바깥을 누르면 닫는다
  useEffect(() => {
    if (!samplesOpen) return
    const outside = (event: PointerEvent) => {
      if (!samplesRef.current?.contains(event.target as Node)) setSamplesOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [samplesOpen])

  // 고객 미선택에서 질문을 보내려 하면 고객 선택 블록으로 스크롤한다
  const revealGate = () => requestAnimationFrame(() => gateRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }))

  // 팝업이 열리면 포커스를 팝업으로 옮긴다 (키보드 · 스크린리더)
  useEffect(() => { if (popup) popupRef.current?.focus({ preventScroll: true }) }, [popup?.citation])

  function fill(text: string) {
    setDraft(text)
    requestAnimationFrame(() => composer.current?.focus())
  }

  // 질문 버튼 — 입력창을 거치지 않고 바로 상담을 진행한다.
  // 고객 미선택이면 send 가 고객 선택 안내를 띄우므로, 질문은 입력창에 남겨 선택 후에 이어 보낼 수 있게 한다.
  function ask(text: string) {
    if (customer === null) {
      setDraft(text)
      pending.current = text
    }
    void send(text)
  }

  // 고객 미선택 상태에서 누른 질문 버튼은 고객을 고르는 즉시 이어서 전송한다
  useEffect(() => {
    if (customer === null || !pending.current) return
    const text = pending.current
    pending.current = null
    void send(text)
  }, [customer])

  function finish(reply: Reply) {
    const current = job.current
    if (!current) return
    setSessions((list) => list.map((s) => s.id === current.session ? {
      ...s, turns: s.turns.map((turn) => turn.id === current.turn ? { ...turn, reply } : turn),
    } : s))
    job.current = null
    abort.current = null
    setPhase('idle')
    setStream('')
    if (!snapshot.current.open) snapshot.current.notify()
  }

  // 킬 스위치가 켜지면 진행 중인 턴을 끊고 안내로 닫는다. 무응답은 전환이 아니다 (D-02 2.2절)
  useEffect(() => {
    if (!paused || !job.current) return
    abort.current?.abort()
    finish({ ...emptyReply(), text: pausedText, fallback: { type: 'killswitch', handoff: true } })
  }, [paused])

  async function send(text = draft) {
    if (!text.trim() || phase !== 'idle' || paused) return
    if (customer === null) {
      // 고객을 고르는 즉시 이어서 보낸다 (입력창 Enter · 질문 버튼 모두)
      pending.current = text
      setDraft(maskInput(text))
      setGate(true)
      revealGate()
      return
    }
    setGate(false)
    const original = text.trim()
    const question = maskInput(original)
    const id = Date.now()
    const turn: Turn = { id, question, masked: original !== question }
    const time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })
    nearBottom.current = true
    setNewResponse(false)
    setDraft('')
    setPhase('checking')

    // SCR-001 고객 선택에서 API-003 으로 만든 세션은 아직 대화 목록에 없다 — 첫 질문은 그 세션을 쓴다.
    // (여기서 새로 만들면 선택 때 만든 세션은 /chat 에 한 번도 쓰이지 않고 버려진다.) '새 대화'는 sessionId 를 비우므로 새로 만든다
    let targetSession = session?.id ?? (sessionId && !sessions.some((s) => s.id === sessionId) ? sessionId : undefined)
    if (!targetSession) {
      try {
        targetSession = await ensureSession()
      } catch (cause) {
        // 세션을 못 만들면 말풍선을 띄워 그대로 보여 준다 — 조용히 로컬 세션으로 넘어가지 않는다
        const failure = cause instanceof ChatStreamError
          ? { code: cause.code, message: cause.message }
          : { code: 'INTERNAL_ERROR', message: messageOf('INTERNAL_ERROR') }
        const localId = `s-${id.toString(36)}`
        job.current = { session: localId, turn: id }
        setSessions((list) => [{ id: localId, owner: customer, time, turns: [turn] }, ...list])
        change('chat', localId)
        finish({ ...emptyReply(), error: failure })
        return
      }
    }

    const existing = sessions.some((item) => item.id === targetSession)
    job.current = { session: targetSession, turn: id }
    setSessions((list) => existing
      ? list.map((item) => item.id === targetSession ? { ...item, time, turns: [...item.turns, turn] } : item)
      : [{ id: targetSession, owner: customer, time, turns: [turn] }, ...list])
    change('chat', targetSession)

    const reply = emptyReply()
    const controller = new AbortController()
    abort.current = controller
    setPhase('loading')
    try {
      await streamChat(
        {
          message: original,
          sessionId: targetSession,
          clientTurnId: String(id),
          // 증분 1 한정 클라이언트 보관 맥락. 증분 2에서 서버 복원으로 대체된다 (D-02 API-002)
          history: turns.flatMap((item) => [
            ...(item.question ? [{ role: 'user', text: item.question }] : []),
            ...(item.reply?.text ? [{ role: 'assistant', text: item.reply.text }] : []),
          ]),
        },
        {
          onMeta: (data) => { if (data.turnId) turn.turnId = data.turnId },
          onDelta: (chunk) => {
            reply.text += chunk
            setPhase('streaming')
            setStream(reply.text)
          },
          onCitation: (citation) => reply.citations.push(citation),
          onCard: (card) => reply.cards.push(card),
          onValue: (value) => reply.values.push(value),
          onNotice: (notice) => reply.notices.push(notice),
          onFollowups: (items) => { reply.followups = items },
          onClarify: (options) => { reply.clarify = options },
          onFallback: (fallback) => { reply.fallback = fallback },
          onDone: (metrics) => { reply.metrics = metrics },
        },
        controller.signal,
      )
      finish(reply)
    } catch (cause) {
      if (controller.signal.aborted) {
        finish(reply.text ? reply : { ...reply, error: { code: 'ABORTED', message: '답변을 중단했습니다.' } })
        return
      }
      const failure = cause instanceof ChatStreamError
        ? { code: cause.code, message: cause.message }
        : { code: 'INTERNAL_ERROR', message: messageOf('INTERNAL_ERROR') }
      finish({ ...reply, error: failure })
    }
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
    chatPosition.current = 0
    nearBottom.current = true
    change('chat', '')
  }

  // 상담 요청 접수는 모의다. 실제 접수는 API-018 `/handoff` — 증분 3에서 연결한다
  function receiveHandoff() {
    if (customer === null) return
    const id = Date.now()
    const number = `H-${String(id).slice(-6)}`
    const turn: Turn = { id, question: '', masked: false, reply: { ...emptyReply(), text: `모의 상담 요청 · ${number}`, receipt: number } }
    const chosenId = session?.id ?? `s-${id.toString(36)}`
    setSessions((list) => session
      ? list.map((item) => item.id === session.id ? { ...item, turns: [...item.turns, turn] } : item)
      : [{ id: chosenId, owner: customer, time: new Date().toLocaleTimeString('ko-KR'), turns: [turn] }, ...list])
    if (!session) change('handoff', chosenId)
    setReceipt(number)
  }

  // "원문 전체 보기" — 상담창 위 팝업으로 서버 원문(API-009)을 연다.
  // ★ 화면 전환(패널 source 뷰 · 새 탭)을 하지 않는다. 화면 픽스처 문장을 원문으로 쓰지 않는다 —
  //   근거로 쓴 조각과 같은 DB 행이어야 "근거 확인"이 된다 (REG-022 · F-010)
  function openCitation(citation: Citation) {
    popupOpener.current = document.activeElement as HTMLElement | null
    popupAbort.current?.abort()
    const controller = new AbortController()
    popupAbort.current = controller
    setPopup({ citation })
    fetchSource(citation.docCode, joOf(citation.article), controller.signal)
      .then((doc) => { if (!controller.signal.aborted) setPopup({ citation, doc }) })
      .catch((cause) => {
        if (controller.signal.aborted) return
        setPopup({ citation, error: cause instanceof ChatStreamError ? cause.message : messageOf('INTERNAL_ERROR') })
      })
  }

  function closePopup() {
    popupAbort.current?.abort()
    setPopup(undefined)
    requestAnimationFrame(() => popupOpener.current?.focus({ preventScroll: true }))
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
          {/* 고객 미선택(S0)이면 질문 예시 대신 고객 선택부터 — 예시 질문은 보유 상품에 맞춰 고르므로(F-004) 고객 없이는 띄우지 않는다 (U-7) */}
          {customer === null ? <div ref={gateRef} className="alert warning customer-gate"><Info size={18} /><div>
            <strong>상담할 고객을 먼저 선택하세요.</strong>
            <p>{gate ? '작성한 질문은 고객을 고르면 이어서 보냅니다.' : '교육용 합성 고객이며 실제 본인확인이 아닙니다.'}</p>
            <CustomerPicker compact instant customer={customer} choose={choose} />
          </div></div> : <>
            <p className="prompt-label">이렇게 물어보세요</p>
            <div className="prompt-list">{examples.map((item) => <Button disabled={paused || busy} key={item.label} onClick={() => ask(item.text)}><div><small>{item.label}</small><span>{item.text}</span></div><ArrowRight size={16} /></Button>)}</div>
            {sessionId && !session && <p className="empty">대화를 찾을 수 없습니다.</p>}
          </>}
        </div> : <div className="conversation" aria-live="polite">
          {turns.map((turn, index) => <div className="turn" key={turn.id}>
            {turn.question && <div className="user-line"><p>{turn.question}</p>{turn.masked && <small>개인정보 일부를 가렸습니다. 가려진 내용은 저장되지 않습니다.</small>}</div>}
            {turn.reply ? (() => {
              const reply = turn.reply
              const tone = replyTone(reply)
              const alert = tone !== 'normal'
              const last = index === turns.length - 1
              // 답변 블록 1.2절 — 순서 고정: ① 요약(AB-01) → ② 구조 카드(AB-02 ~ 05) → ④ 고지(AB-07) → ⑤ 참고 근거(AB-06)
              //   → ⑥ 피드백(AB-09) → ⑦ 후속 질문(AB-10). 없는 블록은 건너뛴다. 경로 · 인텐트로 분기하지 않는다.
              // ★ 고지 · 근거는 카드 안에 넣지 않는다 — 카드를 접거나 넘길 때 함께 사라진다.
              const notices = reply.notices.map((notice) => <p className="answer-notice" key={notice.code + notice.text}><Info size={15} /><span>{notice.text}</span></p>)
              return <div className="answer-turn">
                {!reply.receipt && <div className="assistant-heading" aria-hidden="true"><span className="assistant-avatar"><Sparkles size={16} /></span><div><strong>퍼스트뱅크 AI</strong><small>금융정보 상담</small></div></div>}
                {alert ? <>
                  {/* AB-11 안내 블록 — 폴백 · 실패 · 킬 스위치. 요약 · 카드 · 근거 없이 이 블록이 그 턴의 본문이다 */}
                  <div className={`answer-block alert ${tone}`}>
                    <CircleAlert size={19} />
                    <div>
                      <ReplyText text={reply.error && !reply.text ? reply.error.message : reply.text} />
                      <div className="reply-buttons">
                        {reply.error && !paused && <Button variant="outline" onClick={() => send(turn.question)}>다시 시도</Button>}
                        {reply.fallback?.type === 'refused' && <Button variant="outline" onClick={() => go('/products')}>상품 정보 비교</Button>}
                        {reply.fallback?.type === 'search_miss' && <Button variant="outline" onClick={() => fill(turn.question)}>질문 다시 쓰기</Button>}
                        {reply.fallback?.type === 'out_of_scope' && examples.slice(0, 2).map((item) => <Button className="chip" key={item.label} onClick={() => ask(item.text)}>{item.text}</Button>)}
                        {(reply.fallback?.handoff || reply.error) && <Button variant="outline" onClick={() => handoff(reply.fallback?.reason || '응답 실패')}>상담원 연결</Button>}
                      </div>
                    </div>
                  </div>
                  {/* 유형 3(거절)은 안내 블록 아래 고지 필수 — 서버가 notice 로 보낸 것만 (P-06 7.1절) */}
                  {notices}
                </> : reply.clarify?.length ? <>
                  {/* S4 되묻기 — ① 요약(되묻는 한 문장) + ③ AB-08 칩만. 구조 카드 · 근거 · 고지 · 피드백을 그리지 않는다
                      (답변블록 2.9절 · 상태 표 S4). 칩은 가로 나열 · 선택 상태 표시 — 세로 목록인 후속 질문(AB-10)과 구분한다 */}
                  <div className="answer summary"><ReplyText text={reply.text} /></div>
                  <div className="clarify-chips" role="group" aria-label="되묻기 선택지">
                    {reply.clarify.map((option) => <Button key={option} className="chip clarify-chip" aria-pressed={picked[turn.id] === option}
                      disabled={!last || busy || paused || picked[turn.id] !== undefined}
                      onClick={() => { setPicked({ ...picked, [turn.id]: option }); ask(option) }}>{option}</Button>)}
                  </div>
                </> : <>
                  {/* ① AB-01 요약 텍스트 — 배경 없음 · 한 줄 한 사실 */}
                  <div className="answer summary"><ReplyText text={reply.text} /></div>
                  {/* ② AB-02 ~ AB-05 구조 카드 — 서버 `card` 이벤트만. 최대 2장 */}
                  {reply.cards.slice(0, CARD_MAX).map((card, i) => <AnswerCardView card={card} key={`${card.kind}-${card.title}-${i}`} />)}
                  {/* ④ AB-07 고지 — 서버 출구가 붙인 것만 그린다 (P-04 3.3절 · REG-023) */}
                  {notices}
                  {/* `value` 이벤트는 기계 판독용 사본이다 — 숫자와 기준시각은 본문 · 카드 안에 이미 있다 (REG-037).
                      다만 툴이 값을 못 찾은 경우는 화면에 드러낸다 (G-A6 ②) */}
                  {reply.values.filter((value) => value.unavailableReason).map((value) => <p className="answer-notice" key={value.label}><CircleAlert size={15} /><span>{value.label}: 확인할 수 없습니다 ({value.unavailableReason})</span></p>)}
                  {/* ⑤ AB-06 참고 근거 — 답이 실제로 인용한 `citation` 만. 원문은 팝업(API-009) */}
                  <CitationCard citations={reply.citations} onOpen={openCitation} />
                  {/* ⑥ AB-09 피드백 — 화면 안에만 남는다. 수집은 API-017 (증분 3) */}
                  {!reply.receipt && <>
                    <div className="feedback">
                      <span>답변이 도움이 되었나요?</span>
                      <Button aria-label="도움이 됐어요" aria-pressed={feedback[turn.id] === 'up'} onClick={() => setFeedback({ ...feedback, [turn.id]: 'up' })}><ThumbsUp size={15} /></Button>
                      <Button aria-label="도움이 되지 않았어요" aria-pressed={feedback[turn.id] === 'down'} onClick={() => setFeedback({ ...feedback, [turn.id]: 'down' })}><ThumbsDown size={15} /></Button>
                      {feedback[turn.id] && <small>의견을 남겨주셔서 감사합니다.</small>}
                    </div>
                    {feedback[turn.id] === 'down' && <div className="reply-buttons">{['답이 틀렸다', '근거가 맞지 않다', '질문과 다른 답이다', '기타'].map((label) => <Button className="chip" key={label} aria-pressed={reasons[turn.id] === label} onClick={() => setReasons({ ...reasons, [turn.id]: label })}>{label}</Button>)}</div>}
                  </>}
                </>}
                {/* ⑦ AB-10 후속 질문 — 서버가 보낸 것만 · 마지막 턴만 · 세로 목록 (F-012 · API-002 `followups`) */}
                {reply.followups.length > 0 && !reply.clarify?.length && last && !busy && <div className="followups">
                  <p className="followups-title">이런 내용도 궁금하신가요?</p>
                  {reply.followups.map((label) => <Button key={label} className="followup" onClick={() => ask(label)}><span>{label}</span><ArrowRight size={15} /></Button>)}
                </div>}
              </div>
            })() : activeJob && job.current?.turn === turn.id && <div className="answer pending">
              {phase === 'streaming' ? <p aria-hidden="true">{stream}<span className="cursor" /></p> : <div className="typing"><span className="dots" aria-hidden="true"><i /><i /><i /></span><span className="typing-label">{phase === 'checking' ? '질문 확인 중' : '조회 중'}</span></div>}
            </div>}
          </div>)}
        </div>}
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
        {doc && <details className="contents" key={doc}><summary>목차</summary>{articleNumbers.map((number) => <Button key={number} onClick={() => { setHighlight(undefined); viewChange('source', `${doc}/${number}`) }} aria-current={number === articleNumber}>제{number}조 ({findArticle(doc, number).title})</Button>)}</details>}
        {article && doc ? <>
          <div className="source-text"><Heading as="h3">제{articleNumber}조 ({article.title})</Heading>
            {article.lines.map((line, i) => <p key={line} className={highlight === `${sourceKey}/${i}` ? 'quoted' : undefined}><span>{i + 1}.</span> {line}</p>)}
          </div>
          <div className="article-nav"><Button variant="outline" disabled={articleIndex < 1} onClick={() => viewChange('source', `${doc}/${articleNumbers[articleIndex - 1]}`)}><ArrowLeft size={14} />이전 조항</Button>
            <Button variant="outline" disabled={articleIndex >= articleNumbers.length - 1} onClick={() => viewChange('source', `${doc}/${articleNumbers[articleIndex + 1]}`)}>다음 조항 <ChevronRight size={14} /></Button></div>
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
          <Button className="full-button" variant="primary" onClick={receipt ? () => { setReceipt(''); returnToChat() } : receiveHandoff}>{receipt ? '대화 계속하기' : '상담 요청 접수 (모의)'}</Button>
        </>}
      </div>}
    </div>
    {newResponse && view === 'chat' && <Button className="jump-response" variant="outline" onClick={() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; setNewResponse(false) }}>새 응답 보기 <ChevronDown size={16} /></Button>}
    <div className="assistant-bottom">
      {view === 'chat' && <form className="composer" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <div className="samples" ref={samplesRef} onKeyDown={(event) => {
          // 패널 전체 닫기(Escape)보다 먼저 목록만 닫는다
          if (event.key === 'Escape' && samplesOpen) { event.preventDefault(); event.stopPropagation(); setSamplesOpen(false) }
        }}>
          <Button className="samples-toggle" variant="outline" aria-label="질문샘플모음" title="질문샘플모음" aria-haspopup="true" aria-expanded={samplesOpen}
            disabled={busy || paused || customer === null} onClick={() => setSamplesOpen(!samplesOpen)}><ListChecks size={17} /><span>질문샘플<br />모음</span></Button>
          {samplesOpen && <div className="samples-menu" role="menu" aria-label="질문샘플모음">
            <p className="samples-head">질문샘플모음 <small>검색 적중률 측정 질의 {sampleQuestions.length}건</small></p>
            {sampleQuestions.map((item) => <Button key={item.id} role="menuitem" className="samples-item" onClick={() => { setSamplesOpen(false); ask(item.query) }}>
              <small>{item.id} · {item.doc} {item.article}</small><span>{item.query}</span>
            </Button>)}
            <p className="samples-head">복합질문 <small>내 계좌 + 약관 2단 질의 {compoundQuestions.length}건</small></p>
            {compoundQuestions.map((item) => <Button key={item.id} role="menuitem" className="samples-item" onClick={() => { setSamplesOpen(false); ask(item.query) }}>
              <small>{item.id} · {item.intent}</small><span>{item.query}</span>
            </Button>)}
            <p className="samples-head">되묻기 확인 <small>실측 2회 모두 되물음 {clarifyQuestions.length}건</small></p>
            {clarifyQuestions.map((item) => <Button key={item.id} role="menuitem" className="samples-item" onClick={() => { setSamplesOpen(false); ask(item.query) }}>
              <small>{item.id} · {item.intent}</small><span>{item.query}</span>
              <small className="samples-expect ask">실측: {item.expectText}</small>
            </Button>)}
          </div>}
        </div>
        <Textarea ref={composer} aria-label="질문 입력" placeholder={paused ? '지금은 입력할 수 없습니다' : busy ? '답변을 준비하고 있습니다' : '질문을 입력하세요'} value={draft} rows={Math.min(5, draft.split('\n').length)} maxLength={2000} disabled={busy || paused} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() }
        }} />
        {activeJob ? <Button variant="primary" aria-label="답변 중단" onClick={() => abort.current?.abort()}><Square size={17} /></Button> :
          <Button variant="primary" type="submit" disabled={!draft.trim() || busy || paused} aria-label="전송"><ArrowUp size={22} /></Button>}
      </form>}
      <p className="ai-footnote">AI 답변은 참고용입니다. 금액 · 금리는 약관 원문과 상담원을 통해 확인하세요.</p>
    </div>
    {popup && <div className="source-modal" onClick={(event) => { if (event.target === event.currentTarget) closePopup() }}>
      <div ref={popupRef} className="source-dialog" role="dialog" aria-modal="true" aria-labelledby="source-dialog-title" tabIndex={-1}
        onKeyDown={(event) => {
          // 패널 전체 닫기(Escape)보다 먼저 팝업만 닫는다 — 문서 리스너는 defaultPrevented 를 건너뛴다
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePopup() }
        }}>
        <div className="source-dialog-head">
          <div>
            <small>{popup.citation.docName}{(popup.doc?.effectiveDate || popup.citation.effectiveDate) ? ` · 시행일 ${popup.doc?.effectiveDate || popup.citation.effectiveDate}` : ''}</small>
            <Heading as="h3" id="source-dialog-title">{joOf(popup.citation.article)}{popup.doc?.articleTitle ? ` (${popup.doc.articleTitle})` : popup.citation.articleTitle ? ` (${popup.citation.articleTitle})` : ''}</Heading>
          </div>
          <Button aria-label="원문 닫기" onClick={closePopup}><X size={20} /></Button>
        </div>
        <div className="source-dialog-body">
          {popup.error ? <p className="empty">{popup.error}</p>
            : !popup.doc ? <p className="empty">원문을 불러오는 중입니다.</p>
            : <div className="source-text">
              {popup.doc.clauses.map((clause) => <p key={clause.article} className={clause.article === popup.citation.article ? 'quoted' : undefined}
                aria-current={clause.article === popup.citation.article || undefined}>{clause.content}</p>)}
            </div>}
        </div>
        <div className="source-dialog-foot">
          <small>강조된 항이 답변에 인용된 부분입니다. 교육용 약관 예시로 실제 금융기관의 약관이 아닙니다.</small>
          <Button variant="outline" onClick={closePopup}>대화로 돌아가기</Button>
        </div>
      </div>
    </div>}
  </aside>
}
