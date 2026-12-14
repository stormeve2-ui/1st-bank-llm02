'use client'

// 메뉴 화면 렌더러 — lib/hostPages.ts 의 블록 정의를 그린다. 답변을 만들지 않는다.
import { useState } from 'react'
import { ArrowRight, ChevronRight, CircleAlert, FileText, Info } from 'lucide-react'
import { accountInfo, loanInfo, won } from '@/lib/banking'
import type { AccountPick, Block } from '@/lib/hostPages'
import { Button, Heading, Input, NavLink, Select, Table, type Navigate, type OpenAI } from '@/components/ui'

function accountOptions(customer: number | null, pick?: AccountPick) {
  if (customer === null || !pick) return []
  if (pick === 'loan') return (loanInfo[customer] ?? []).filter((l) => l.status === '정상').map((l) => `${l.name} ${l.no} · 잔액 ${won(l.balance)}`)
  return (accountInfo[customer] ?? []).filter((a) =>
    pick === 'demand' ? a.type === '입출금' : pick === 'term' ? !!a.maturity : pick === 'saving' ? a.type === '정기적금' : true,
  ).map((a) => `${a.name} ${a.no} · ${won(a.balance)}`)
}

function MockBlockForm({ block, customer }: { block: Extract<Block, { kind: 'form' }>; customer: number | null }) {
  const [done, setDone] = useState(false)
  const options = accountOptions(customer, block.account)
  return <>
    <form className="bank-form" onSubmit={(e) => { e.preventDefault(); setDone(true) }} onChange={() => setDone(false)}>
      {options.length > 0 && <label>{block.account === 'loan' ? '대출 계좌' : block.account === 'demand' ? '출금 계좌' : '계좌'}<Select>{options.map((o) => <option key={o}>{o}</option>)}</Select></label>}
      {block.fields.map((field) => <label key={field.label}>{field.label}{field.type === 'select'
        ? <Select>{field.options.map((o) => <option key={o}>{o}</option>)}</Select>
        : <Input type={field.type} min={field.type === 'number' ? 1 : undefined} placeholder={field.placeholder} />}</label>)}
      <Button type="submit" variant="primary">{block.submit || '확인(모의)'}</Button>
    </form>
    {done && <div className="alert" role="status"><Info size={18} /><p>모의 화면입니다. 입력한 내용은 저장되거나 처리되지 않았습니다.</p></div>}
  </>
}

export default function MenuPage({ blocks, customer, go, openAI }: { blocks: Block[]; customer: number | null; go: Navigate; openAI: OpenAI }) {
  return <>{blocks.map((block, i) => {
    switch (block.kind) {
      case 'h': return <Heading key={i} as="h3" className="table-title">{block.text}</Heading>
      case 'p': return <p key={i} className="article-copy">{block.text}</p>
      case 'ctx': return <p key={i} className="context-note">{block.text}</p>
      case 'note': return <p key={i} className="document-note"><Info size={16} />{block.text}</p>
      case 'warn': return <div key={i} className="alert warning"><CircleAlert size={18} /><p>{block.text}</p></div>
      case 'info': return <div key={i} className="alert"><Info size={18} /><p>{block.text}</p></div>
      case 'table': return <Table key={i} headers={block.headers} rows={block.rows} />
      case 'empty': return <p key={i} className="empty">{block.text}</p>
      case 'steps': return <ol key={i} className="article-copy">{block.items.map((item) => <li key={item}>{item}</li>)}</ol>
      case 'form': return <MockBlockForm key={i} block={block} customer={customer} />
      case 'source': return <Button key={i} className="chip source-chip" onClick={() => openAI('source', block.key)}><FileText size={16} />{block.label}<ChevronRight size={15} /></Button>
      case 'link': return <NavLink key={i} className="button primary" to={block.to} go={go}>{block.label}<ArrowRight size={16} /></NavLink>
      case 'handoff': return <Button key={i} variant="outline" onClick={() => openAI('handoff')}>{block.label}</Button>
    }
  })}</>
}
