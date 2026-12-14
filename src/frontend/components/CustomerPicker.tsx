'use client'

/**
 * 모의 고객 선택 목록 — SCR-001 화면과 AI 상담 패널(S0 안내 블록)이 함께 쓴다.
 *
 * 목록은 **API-006 `/customers`** 에서 온다. 코드 상수 목록으로 대체하지 않는다
 * (그러면 D-08 DB 연결의 확인 지점이 사라진다 — D-02 API-006 주석).
 * 선택 확정은 `choose` 가 API-003 으로 서버 세션을 만들 때 성립한다 — 주체는 서버가 정한다 (G-A3).
 */
import { useEffect, useState } from 'react'
import { ArrowRight, CircleAlert } from 'lucide-react'
import { Button, Input } from '@/components/ui'

type Item = { customerId: string; name: string; holdingsSummary?: string }

export default function CustomerPicker({ customer, choose, submitLabel = '선택한 고객으로 상담 시작', compact = false, instant = false, onSettled }: {
  customer: number | null
  /** 실패하면 사용자에게 보일 문구를, 성공하면 null 을 돌려준다 */
  choose: (index: number, customerId: string) => Promise<string | null>
  submitLabel?: string
  compact?: boolean
  /** 고르는 즉시 확정한다 — 확정 단추를 두지 않는다 (AI 상담 패널 · U-7) */
  instant?: boolean
  /** 목록(또는 오류)이 그려진 뒤 한 번 — 패널이 펼친 목록으로 스크롤할 때 쓴다 */
  onSettled?: () => void
}) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [loadError, setLoadError] = useState<string>()
  const [selected, setSelected] = useState<number | null>(customer)
  const [pending, setPending] = useState(false)
  const [sessionError, setSessionError] = useState<string>()

  useEffect(() => {
    let live = true
    fetch('/api/customers')
      .then(async (response) => {
        const payload = await response.json().catch(() => null)
        if (!live) return
        if (!response.ok) {
          setLoadError(payload?.error?.message || `고객 목록을 불러오지 못했습니다 (${payload?.error?.code || response.status}).`)
          return
        }
        setItems(payload?.data?.items ?? [])
      })
      .catch(() => { if (live) setLoadError('에이전트 서버에 연결하지 못했습니다.') })
    return () => { live = false }
  }, [])

  useEffect(() => { if (items !== null || loadError) onSettled?.() }, [items, loadError])

  const list = items ?? []
  if (loadError) return <>
    <div className="alert danger"><CircleAlert size={18} /><div>
      <strong>고객 목록을 불러오지 못했습니다.</strong>
      <p>{loadError}</p>
    </div></div>
    <p className="context-note">고객 목록은 서버(API-006)에서 옵니다. 화면에 모의 목록을 넣어 두지 않습니다.</p>
  </>
  if (items === null) return <p className="context-note">고객 목록을 불러오고 있습니다.</p>
  if (!list.length) return <p className="empty">선택할 수 있는 고객이 없습니다.</p>
  async function confirm(index: number | null) {
    if (index === null || pending) return
    setPending(true)
    setSessionError(undefined)
    const failure = await choose(index, list[index].customerId)
    setPending(false)
    if (failure) setSessionError(failure)
  }

  return <form className={compact ? 'customer-picker compact' : 'customer-picker'} onSubmit={(e) => { e.preventDefault(); void confirm(selected) }}>
    <fieldset disabled={pending}><legend className="sr-only">모의 고객</legend>{list.map((item, i) =>
      <label key={item.customerId} className={selected === i ? 'selected' : ''}>
        <Input type="radio" name="customer" checked={selected === i} onChange={() => { setSelected(i); if (instant) void confirm(i) }} />
        <strong>{item.name}</strong><span>보유: {item.holdingsSummary || '—'}</span>
      </label>)}</fieldset>
    {sessionError && <div className="alert danger"><CircleAlert size={18} /><p>{sessionError}</p></div>}
    {instant ? pending && <p className="context-note">상담 세션을 만들고 있습니다.</p>
      : <Button type="submit" variant="primary" disabled={selected === null || pending}>
        {pending ? '상담 세션을 만들고 있습니다' : <>{submitLabel} <ArrowRight size={16} /></>}
      </Button>}
  </form>
}
