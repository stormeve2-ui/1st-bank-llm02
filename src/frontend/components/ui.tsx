'use client'

import type { ComponentProps, ReactNode } from 'react'
import { ChevronRight, FlaskConical } from 'lucide-react'
import { demoLabel } from '@/lib/banking'

export type Navigate = (path: string) => void
export type OpenAI = (view?: 'chat' | 'handoff' | 'source', sourceKey?: string) => void
export type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'outline' | 'plain' }

export function Button({ variant = 'plain', className = '', type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={`button ${variant} ${className}`} {...props} />
}

export function NavLink({ to, go, ...props }: Omit<ComponentProps<'a'>, 'href'> & { to: string; go: Navigate }) {
  return <a {...props} href={to} onClick={(e) => {
    if (!e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      go(to)
    }
  }} />
}

export function Heading({ as: Tag = 'h2', ...props }: ComponentProps<'h2'> & { as?: 'h1' | 'h2' | 'h3' }) {
  return <Tag {...props} />
}

export const Input = (props: ComponentProps<'input'>) => <input {...props} />
export const Select = (props: ComponentProps<'select'>) => <select {...props} />
export const Textarea = (props: ComponentProps<'textarea'>) => <textarea {...props} />

export function DemoBadge() {
  return <span className="demo-badge"><FlaskConical size={13} />{demoLabel}</span>
}

export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="section-head"><Heading>{title}</Heading>{children}</div>
}

/* 표 정렬 규칙 — 헤더는 가운데, 세로로 크기를 비교하는 값(금리 · 금액 · 건수 · 기간)은 오른쪽.
   자리수가 어긋나면 사람은 3.10% 과 2.85% 중 어느 쪽이 큰지 한눈에 보지 못한다.
   열마다 손으로 지정하면 새 표에서 빠뜨리므로, 셀 내용으로 판정하고 필요할 때만 align 으로 덮어쓴다. */

const NUMERIC_CELL = /^[+\-−]?\d[\d,]*(\.\d+)?\s*(%p|%|원|만원|억원|건|회|개월|년|일|명|배|p)?$/
const DATE_CELL = /^\d{4}[-.]\d{1,2}([-.]\d{1,2})?/
const COUNTDOWN_CELL = /^D[+\-−]\d+$/
const BLANK_CELL = /^(—|-|–|)$/

/** 셀에서 비교 대상이 되는 값만 뽑는다. small 은 기준시각 · 단서이므로 판정에서 뺀다 */
function cellText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(cellText).join('')
  const element = node as { type?: unknown; props?: { children?: ReactNode } }
  if (element.type === 'small') return ''
  if (element.props && 'children' in element.props) return cellText(element.props.children)
  return ''
}

function isNumericColumn(rows: ReactNode[][], index: number): boolean {
  const values = rows.map((row) => cellText(row[index]).trim().replace(/\s+/g, ' '))
  const compared = values.filter((value) => !BLANK_CELL.test(value))
  if (!compared.length) return false
  return compared.every((value) => (NUMERIC_CELL.test(value) || COUNTDOWN_CELL.test(value)) && !DATE_CELL.test(value))
}

export function Table({ headers, rows, align }: { headers: string[]; rows: ReactNode[][]; align?: ('left' | 'right' | 'center')[] }) {
  const columns = headers.map((_, index) => align?.[index] || (isNumericColumn(rows, index) ? 'right' : 'left'))
  return rows.length ? <div className="table-overflow"><table><thead><tr>{headers.map((label, index) => <th scope="col" key={label} data-align={columns[index]}>{label}</th>)}</tr></thead><tbody>
    {rows.map((row, i) => <tr key={i}>{row.map((element, j) => <td key={j} data-align={columns[j]}>{element}</td>)}</tr>)}
  </tbody></table></div> : <p className="empty">표시할 내역이 없습니다.</p>
}

export function Breadcrumb({ title, parent, parentTo, go }: { title: string; parent?: string; parentTo?: string; go: Navigate }) {
  return <nav aria-label="현재 위치" className="breadcrumb">
    <NavLink to="/" go={go}>홈</NavLink><ChevronRight size={14} />
    {parent && <>{parentTo ? <NavLink to={parentTo} go={go}>{parent}</NavLink> : parent}<ChevronRight size={14} /></>}<span aria-current="page">{title}</span>
  </nav>
}
