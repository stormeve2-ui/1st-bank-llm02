'use client'

/**
 * 답변 준비 중 표시 — 첫 조각(delta)이 오기 전까지 패널에 그린다.
 *
 * ★ 문구는 경과 시간으로만 바뀐다. 서버는 경로(rag · db …)를 화면에 알리지 않으므로(D-02 2.3절 meta 에 route 없음)
 *   "약관을 찾는 중" 처럼 특정 경로를 단정하는 문구를 쓰지 않는다 — 계좌 조회 질문에 "약관 검색"이 뜨면 거짓 표시다.
 * ★ 마지막 문구에서 멈춘다(되돌아 반복하지 않는다). 반복하면 "처음부터 다시 하는 중"으로 읽힌다.
 * ★ 화면 낭독기에는 고정 문구 하나만 읽힌다. 바뀌는 문구는 aria-hidden — 바뀔 때마다 읽으면 소음이다.
 */
import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'

const STAGES: [number, string][] = [
  [0, '질문을 이해하고 있어요'],
  [1500, '관련 정보를 찾고 있어요'],
  [3500, '답변을 정리하고 있어요'],
  [7000, '조금만 기다려 주세요'],
]

export default function ThinkingIndicator({ checking = false }: { checking?: boolean }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const started = performance.now()
    const timer = window.setInterval(() => setElapsed(performance.now() - started), 250)
    return () => window.clearInterval(timer)
  }, [])

  const stage = checking ? 0 : STAGES.reduce((at, [ms], i) => (elapsed >= ms ? i : at), 0)
  const seconds = Math.floor(elapsed / 1000)

  return <div className="typing thinking">
    <span className="sr-only">답변을 준비하고 있습니다.</span>
    <div className="thinking-head" aria-hidden="true">
      <span className="thinking-orb"><Sparkles size={18} strokeWidth={2.2} /></span>
      <span className="thinking-stage">
        <span className="typing-label" key={stage}>{STAGES[stage][1]}</span>
      </span>
      {seconds >= 1 && <span className="thinking-time">{seconds}초</span>}
    </div>
    <div className="thinking-lines" aria-hidden="true"><i /><i /><i /></div>
  </div>
}
