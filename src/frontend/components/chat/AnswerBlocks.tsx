'use client'

/**
 * 답변 블록 — 화면설계서 부속(02.기획문서/화면설계서_답변블록.md) · 디자인 원본 src/reply_block_design
 *
 *   AB-02 상세 카드 · AB-03 목록 카드 · AB-04 비교 카드 · AB-05 계산 카드 · AB-06 참고 근거 카드
 *
 * ★ 이 파일은 서버가 보낸 `card` · `citation` 이벤트를 그리기만 한다.
 *   - 값을 계산하지 않는다(합계 · 차이 · 경과 일수). 오늘 날짜를 브라우저에서 읽지 않는다
 *   - 값이 없으면 "확인할 수 없습니다 (사유)" — 빈칸 · 0 · "-" · 인접 값으로 채우지 않는다 (T-32 · G-A6 ②)
 *   - 순번 배지 · 메달 · 강조색 · 하트 · 거래 버튼을 두지 않는다 (REG-042 · REG-031 · REG-038)
 */
import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { citationShort, type AnswerCard, type CardRow, type Citation } from '@/lib/chat'
import { Button } from '@/components/ui'

/** ISO 시각 `2026-12-10T09:00:00+09:00` -> `2026-12-10 09:00`. 날짜만 오면 그대로 — 표시 형식만 바꾼다 */
const asOfText = (asOf: string) => {
  const m = asOf.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/)
  if (!m) return asOf
  return m[2] && m[2] !== '00:00' ? `${m[1]} ${m[2]}` : m[1]
}

/** 행 값 = 값 + 단위 + (기준시각 · 기준 이름). 값과 기준은 같은 줄이다 (REG-037) */
function rowParts(row: CardRow): { value: string; basis?: string } {
  if (row.value === null || row.value === undefined || row.value === '' || row.unavailableReason) {
    return { value: '확인할 수 없습니다', basis: row.unavailableReason ? `(${row.unavailableReason})` : undefined }
  }
  const basis = [row.asOf ? asOfText(row.asOf) : null, row.basisLabel].filter(Boolean).join(' ')
  return { value: `${row.value}${row.unit ?? ''}`, basis: basis ? `(${basis})` : undefined }
}

function RowValue({ row }: { row: CardRow }) {
  const { value, basis } = rowParts(row)
  return <strong className="card-value">{value}{basis && <small className="card-basis"> {basis}</small>}</strong>
}

/** 값 + 기준 표기가 한 줄(값 영역 약 200px)을 넘으면 카드 전체를 세로 배치로 (답변 블록 2.2절 "행 배치") */
const STACK_AT = 22
const rowLength = (row: CardRow) => {
  const { value, basis } = rowParts(row)
  return value.length + (basis ? basis.length + 1 : 0)
}

function DetailRows({ groups, stacked }: { groups: { rows: CardRow[] }[]; stacked: boolean }) {
  return <div className={`detail-groups${stacked ? ' stacked' : ''}`}>
    {groups.map((group, gi) => <div className="detail-rows" key={gi}>
      {group.rows.map((row, ri) => <div className="detail-row" key={`${row.label}-${ri}`}>
        <span>{row.label}</span><RowValue row={row} />
      </div>)}
    </div>)}
  </div>
}

export function AnswerCardView({ card }: { card: AnswerCard }) {
  const groups = card.groups ?? []
  const allRows = groups.flatMap((g) => g.rows)
  const stacked = allRows.some((row) => rowLength(row) > STACK_AT)
  const eyebrow = { detail: '조회 결과', list: '목록', compare: '상품 정보', calc: '계산 결과' }[card.kind]

  return <section className={`answer-card card-${card.kind}`} aria-label={card.title}>
    <div className="card-eyebrow">{eyebrow}</div>
    <h4 className="card-title">{card.title}</h4>
    {card.subtitle && <p className="card-subtitle">{card.subtitle}</p>}
    {card.sortNote && <p className="card-subtitle sort-note">{card.sortNote}</p>}

    {card.kind === 'calc' && <div className="card-inner">
      {card.result && <>
        <div className="result-label">{card.result.label}</div>
        <div className="result-number">
          {card.result.value === null || card.result.unavailableReason
            ? <RowValue row={card.result} />
            : <>{card.result.value}<span>{card.result.unit ?? ''}</span></>}
        </div>
        {groups.length > 0 && <div className="result-divider" />}
      </>}
      <DetailRows groups={groups} stacked={stacked} />
    </div>}

    {card.kind === 'detail' && <div className="card-inner"><DetailRows groups={groups} stacked={stacked} /></div>}

    {card.kind === 'list' && <div className="list-rows">
      {/* 순번 배지 없이 같은 형태로 나열한다. 최대 8행 + "외 N건" — "더 보기" 버튼을 두지 않는다 */}
      {allRows.slice(0, 8).map((row, i) => <div key={`${row.label}-${i}`}><span>{row.label}</span><RowValue row={row} /></div>)}
      {allRows.length > 8 && <p className="list-more">외 {allRows.length - 8}건</p>}
    </div>}

    {card.kind === 'compare' && <div className="card-inner compare-table" role="table">
      <div role="row"><span role="columnheader" />{(card.columns ?? []).map((col) => <strong role="columnheader" key={col}>{col}</strong>)}</div>
      {(card.compareRows ?? []).map((row) => <div role="row" key={row.label}>
        <span role="rowheader">{row.label}</span>
        {row.cells.map((cell, i) => <b role="cell" key={i}>{rowParts(cell).value}</b>)}
      </div>)}
      {(card.basisRows ?? []).length > 0 && <div className="compare-basis">
        {(card.basisRows ?? []).map((b) => <p key={b.label}><span>{b.label}</span>{b.text}</p>)}
      </div>}
    </div>}

    {card.commonLabel && <p className="common-label">{card.commonLabel}</p>}
    {card.sourceLabel && <p className="card-source">{card.sourceLabel}</p>}
  </section>
}

/**
 * AB-06 참고 근거 카드 — 기본은 접힘. 접혀 있어도 조항 표기는 보인다 (REG-022).
 * 수록 대상은 그 턴의 `citation` 이벤트뿐이다(검색 상위 결과를 싣지 않는다).
 * 화면 상한은 두지 않는다 — 서버가 검색 결과(RAG_TOP_K) 안에서 본문이 인용한 것만 보내므로 그 수가 곧 상한이다.
 * 여기서 자르면 본문의 `[대출 제12조]` 가 카드에 없는 불일치가 생긴다 (답변블록 2.2절 본문 안 출처 표기).
 * 발췌 문장은 `citation` 이벤트에 없으므로 지어내지 않는다 — 원문은 팝업(API-009)으로 연다.
 */
export function CitationCard({ citations, onOpen }: { citations: Citation[]; onOpen: (citation: Citation) => void }) {
  const [open, setOpen] = useState(false)
  const items = citations
  if (!items.length) return null
  return <section className="citation-card" aria-label="참고 근거">
    <button type="button" className="citation-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <strong>참고 근거 <span>{items.length}건</span></strong>
      <span>{open ? '접기' : '펼치기'} <ChevronDown size={14} className={open ? 'rotate' : undefined} /></span>
    </button>
    {open ? <ol className="citation-items">
      {items.map((citation) => <li className="source-detail" key={`${citation.docCode}:${citation.article}`}>
        <strong>{citationShort(citation)}{citation.articleTitle ? ` ${citation.articleTitle}` : ''}</strong>
        <small>{citation.docName}(모의){citation.effectiveDate ? ` · 시행일 ${citation.effectiveDate}` : ''}</small>
        <Button className="text-link" onClick={() => onOpen(citation)}>원문 전체 보기 <ChevronRight size={13} /></Button>
      </li>)}
    </ol> : <p className="citation-tags">{items.map((citation) => <span key={`${citation.docCode}:${citation.article}`}>{citationShort(citation)}</span>)}</p>}
  </section>
}
