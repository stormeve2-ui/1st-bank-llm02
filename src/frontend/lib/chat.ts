// 대화 타입과 SSE 수신 (D-02 API-002 · 2.3절)
//
// 이벤트는 증분마다 늘어난다. 이 파일은 9종 전건을 받아 두고,
// 아직 서버가 보내지 않는 이벤트는 그냥 오지 않을 뿐이다 — 없는 이벤트를 화면이 지어내지 않는다.
import type { DocCode } from './banking'

export type Citation = {
  docCode: string
  docName: string
  article: string
  articleTitle: string
  effectiveDate: string
  sourceUrl: string
}
export type AgentValue = {
  label: string
  value: string
  unit?: string
  basis?: string
  asOf?: string
  source?: string
  unavailableReason?: string
}
export type Notice = { code: string; text: string; placement?: string }

/**
 * AB-02 ~ AB-05 구조 카드 — 화면설계서 부속(답변 블록) 2.6절 제안 형태. D-02 확정 전이다(미결 AB-M1).
 * ★ 카드는 서버가 툴 결과로 만든다. 화면은 요약 텍스트를 파싱해 카드를 만들지 않고, 값을 계산하지도 않는다.
 */
export type CardRow = {
  label: string
  value: string | null
  unit?: string | null
  /** "고시" · "가입 시 확정" 같은 기준 이름. 값 바로 뒤 같은 줄에 붙는다 (REG-037) */
  basisLabel?: string | null
  asOf?: string | null
  /** 값이 없을 때의 사유. 있으면 "확인할 수 없습니다 (사유)" 로 그린다 (T-32 · G-A6 ②) */
  unavailableReason?: string | null
}
export type AnswerCard = {
  kind: 'detail' | 'list' | 'compare' | 'calc'
  title: string
  subtitle?: string | null
  /** 목록 · 비교 카드의 정렬 기준 문장 (T-07) */
  sortNote?: string | null
  groups?: { rows: CardRow[] }[]
  /** 비교 카드 — 열 머리(사용자가 말한 순서)와 행별 셀 */
  columns?: string[]
  compareRows?: { label: string; cells: CardRow[] }[]
  /** 비교 카드 — 값 종류별 기준시각 행 (최대 3종 · 미결 AB-M5) */
  basisRows?: { label: string; text: string }[]
  /** 계산 카드 — 결과 행. 계산식 · 입력값은 groups 에 */
  result?: CardRow | null
  /** 계산 카드 하단 근거 조항 표기. 예: [예금 제10조] */
  sourceLabel?: string | null
  commonLabel?: string | null
  sourceTool?: string
}
export type Fallback = {
  type: 'search_miss' | 'out_of_scope' | 'refused' | 'killswitch' | 'limit_reached'
  reason?: string
  handoff?: boolean
}

/** 한 턴의 응답. 서버 이벤트만으로 만들어진다 — 클라이언트가 본문을 쓰지 않는다. */
export type Reply = {
  text: string
  citations: Citation[]
  /** 구조 카드 — 한 턴 최대 2장 (답변 블록 1.2절) */
  cards: AnswerCard[]
  values: AgentValue[]
  notices: Notice[]
  followups: string[]
  /** 되묻기 선택지 — `clarify` 이벤트. 있으면 이 턴은 S4(되묻기)다: 요약 + AB-08 칩만 그린다 */
  clarify?: string[]
  fallback?: Fallback
  /** 스트림이 끊긴 경우. 화면에 재시도 · 상담원 연결을 낸다 */
  error?: { code: string; message: string }
  /** 상담원 이관 접수 등 화면이 만든 기록 (대화 본문이 아니다) */
  receipt?: string
  metrics?: { firstTokenMs?: number; totalMs?: number; truncated?: boolean }
}

export type Turn = { id: number; turnId?: string; question: string; masked: boolean; reply?: Reply }
export type Session = { id: string; owner: number; time: string; turns: Turn[] }

export const emptyReply = (): Reply => ({ text: '', citations: [], cards: [], values: [], notices: [], followups: [] })

/** 한 턴에 그리는 카드 수 상한 (답변 블록 1.2절) — 서버가 넘게 보내도 화면은 2장까지만 */
export const CARD_MAX = 2

/** 폴백 · 에러는 경고 말풍선으로 그린다 (P-06 SCR-003 상태별 화면) */
export const replyTone = (reply: Reply): 'normal' | 'warning' | 'danger' => {
  if (reply.error) return 'danger'
  if (!reply.fallback) return 'normal'
  return reply.fallback.type === 'refused' || reply.fallback.type === 'killswitch' ? 'danger' : 'warning'
}

/** 출처 칩의 표시 이름. 서버가 `docName` 을 주므로 코드 테이블을 추측하지 않는다 */
export const citationLabel = (citation: Citation) =>
  `[${citation.docName} ${citation.article}]`

/**
 * 참고 근거 카드(AB-06)의 조항 표기 — `[예금 제10조]`. 문서명은 서버 `docName`(`예금거래약관`)에서 줄인다.
 * ★ 문서명 없는 "제10조" 를 만들지 않는다 — 두 약관 모두 제9조가 있다 (REG-022).
 *   줄일 수 없는 이름이면 원래 이름을 그대로 쓴다.
 */
export const citationShort = (citation: Citation) => {
  const short = citation.docName.replace(/(거래)?약관$/, '')
  return `[${short || citation.docName} ${citation.article}]`
}

/** 패널 내장 약관 뷰(SCR-004 픽스처)로 열 수 있는 문서인지. 아니면 `sourceUrl` 로 보낸다 */
export const localDocOf = (docCode: string): DocCode | null =>
  /DEPOSIT|예금/i.test(docCode) ? 'deposit' : /LOAN|대출/i.test(docCode) ? 'loan' : null

export type ApiError = { code: string; message: string }

export class ChatStreamError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const errorText: Record<string, string> = {
  UNAUTHORIZED: '상담 세션이 만료되었습니다. 고객을 다시 선택해 주세요.',
  NOT_FOUND: '이 대화를 찾을 수 없습니다. 새 대화로 다시 물어봐 주세요.',
  BAD_REQUEST: '질문을 보내지 못했습니다. 입력 길이를 확인해 주세요.',
  RATE_LIMITED: '요청이 많아 잠시 뒤에 다시 시도해 주세요.',
  PROVIDER_UNAVAILABLE: '지금은 답변을 만들 수 없습니다. 잠시 후 다시 시도해 주세요.',
  SERVER_UNREACHABLE: 'AI 상담 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
}
export const messageOf = (code: string, fallback?: string) =>
  errorText[code] ?? fallback ?? '답변을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.'

type Handlers = {
  onMeta?: (data: { turnId?: string; sessionId?: string; killswitch?: boolean }) => void
  onDelta: (text: string) => void
  onCitation?: (citation: Citation) => void
  onCard?: (card: AnswerCard) => void
  onValue?: (value: AgentValue) => void
  onNotice?: (notice: Notice) => void
  onFollowups?: (items: string[]) => void
  onClarify?: (options: string[]) => void
  onFallback?: (fallback: Fallback) => void
  onDone?: (data: { firstTokenMs?: number; totalMs?: number; truncated?: boolean }) => void
}

/**
 * `POST /api/chat` 의 SSE 를 읽는다. 화면 코드는 `/api/*` 상대경로만 안다 (D-03 3절).
 * 서버가 준 것만 전달한다 — 응답을 보정하거나 비어 있을 때 채우지 않는다.
 */
export async function streamChat(
  body: { message: string; sessionId: string; clientTurnId?: string; history?: { role: string; text: string }[] },
  handlers: Handlers,
  signal?: AbortSignal,
) {
  let response: Response
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ChatStreamError('SERVER_UNREACHABLE', messageOf('SERVER_UNREACHABLE'))
  }

  if (!response.ok || !response.body) {
    let payload: { error?: ApiError } | null = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    const code = payload?.error?.code ?? `HTTP_${response.status}`
    throw new ChatStreamError(code, messageOf(code, payload?.error?.message))
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const dispatch = (event: string, raw: string) => {
    let data: unknown
    try {
      data = raw ? JSON.parse(raw) : {}
    } catch {
      return
    }
    const payload = data as Record<string, never>
    switch (event) {
      case 'meta':
        handlers.onMeta?.(payload)
        break
      case 'delta':
        if (typeof payload.text === 'string') handlers.onDelta(payload.text)
        break
      case 'citation':
        handlers.onCitation?.(payload as unknown as Citation)
        break
      case 'card':
        if (typeof payload.kind === 'string' && typeof payload.title === 'string') handlers.onCard?.(payload as unknown as AnswerCard)
        break
      case 'value':
        handlers.onValue?.(payload as unknown as AgentValue)
        break
      case 'notice':
        handlers.onNotice?.(payload as unknown as Notice)
        break
      case 'followups':
        handlers.onFollowups?.(Array.isArray(payload.items) ? payload.items : [])
        break
      case 'clarify':
        handlers.onClarify?.(Array.isArray(payload.options) ? payload.options : [])
        break
      case 'fallback':
        handlers.onFallback?.(payload as unknown as Fallback)
        break
      case 'error': {
        const code = (payload.code as unknown as string) ?? 'INTERNAL_ERROR'
        throw new ChatStreamError(code, messageOf(code, payload.message as unknown as string))
      }
      case 'done':
        handlers.onDone?.(payload)
        break
    }
  }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      let event = 'message'
      const lines: string[] = []
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''))
      }
      dispatch(event, lines.join('\n'))
      boundary = buffer.indexOf('\n\n')
    }
  }
}

/** API-003 세션 생성 · 주체 확립. 주체는 이 호출에서만 정해진다 (G-A3) */
export async function createSession(customerId: string) {
  let response: Response
  try {
    response = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerId }),
    })
  } catch {
    throw new ChatStreamError('SERVER_UNREACHABLE', messageOf('SERVER_UNREACHABLE'))
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const code = payload?.error?.code ?? `HTTP_${response.status}`
    throw new ChatStreamError(code, messageOf(code, payload?.error?.message))
  }
  return payload?.data as { sessionId: string; subject: { customerId: string; name: string } }
}

/** API-009 출처 원문. `clauses[]` 는 조 단위 조회 시 항 목록 — 인용된 항을 강조하는 데 쓴다 */
export type SourceDoc = {
  docCode: string
  docName: string
  article: string
  articleTitle: string
  effectiveDate: string
  content: string
  isLatest: boolean
  clauses: { article: string; articleTitle: string; content: string }[]
}

/** 인용 조항(`제12조 제1항`)의 조(`제12조`) 부분 — 팝업은 조 전체를 보여 주고 인용된 항을 강조한다 */
export const joOf = (article: string) => article.match(/제\d+조(?:의\d+)?/)?.[0] ?? article

/** API-009 `GET /sources/{docCode}/{articleNo}` — 답변 근거와 같은 행(서버 DB)을 읽는다. 화면 픽스처를 쓰지 않는다 */
export async function fetchSource(docCode: string, articleNo: string, signal?: AbortSignal) {
  let response: Response
  try {
    response = await fetch(`/api/sources/${encodeURIComponent(docCode)}/${encodeURIComponent(articleNo)}`, { signal })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ChatStreamError('SERVER_UNREACHABLE', messageOf('SERVER_UNREACHABLE'))
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const code = payload?.error?.code ?? `HTTP_${response.status}`
    throw new ChatStreamError(code, code === 'NOT_FOUND' ? '해당 조항을 찾을 수 없습니다.' : messageOf(code, payload?.error?.message))
  }
  return payload?.data as SourceDoc
}
