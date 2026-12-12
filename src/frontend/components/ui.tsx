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

export function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return rows.length ? <div className="table-overflow"><table><thead><tr>{headers.map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>
    {rows.map((row, i) => <tr key={i}>{row.map((element, j) => <td key={j}>{element}</td>)}</tr>)}
  </tbody></table></div> : <p className="empty">표시할 내역이 없습니다.</p>
}

export function Breadcrumb({ title, parent, go }: { title: string; parent?: string; go: Navigate }) {
  return <nav aria-label="현재 위치" className="breadcrumb">
    <NavLink to="/" go={go}>홈</NavLink><ChevronRight size={14} />
    {parent && <>{parent}<ChevronRight size={14} /></>}<span aria-current="page">{title}</span>
  </nav>
}
