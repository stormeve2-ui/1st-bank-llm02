// 에이전트 서버 프록시 — 로직 금지 · SSE 패스스루 (D-03 3절)
//
// 이 파일이 하는 일은 두 가지뿐이다: 쿠키 전달 · 스트림 패스스루.
// 분기 · 가공 · 키 사용은 금지다. LLM 키는 이 프로세스에서 읽지 않는다 (D-03 3.2절 R-5).
// 버퍼링 · 압축을 끄지 않으면 서버는 3초 안에 첫 토큰을 보냈는데 화면에는 한꺼번에 뜬다 (D-03 2절).
import { NextRequest } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const AGENT_BASE_URL = process.env.AGENT_BASE_URL ?? 'http://localhost:8000'

// 홉 단위 헤더와 길이 · 인코딩 헤더는 다시 계산되므로 넘기지 않는다
const dropRequestHeaders = new Set(['host', 'connection', 'content-length', 'accept-encoding'])
const dropResponseHeaders = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie'])

async function proxy(request: NextRequest, path: string[]) {
  const target = `${AGENT_BASE_URL}/${path.join('/')}${request.nextUrl.search}`

  const headers = new Headers()
  request.headers.forEach((value, key) => {
    if (!dropRequestHeaders.has(key.toLowerCase())) headers.set(key, value)
  })
  headers.set('accept-encoding', 'identity')

  const hasBody = !['GET', 'HEAD'].includes(request.method)

  let upstream: Response
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      // 요청 본문도 스트림으로 넘긴다
      ...(hasBody ? { duplex: 'half' } : {}),
      redirect: 'manual',
      cache: 'no-store',
    } as RequestInit)
  } catch {
    return Response.json(
      {
        status: 'error',
        error: { code: 'SERVER_UNREACHABLE', message: '에이전트 서버에 연결하지 못했습니다.' },
      },
      { status: 502 },
    )
  }

  const responseHeaders = new Headers()
  upstream.headers.forEach((value, key) => {
    if (!dropResponseHeaders.has(key.toLowerCase())) responseHeaders.set(key, value)
  })
  for (const cookie of upstream.headers.getSetCookie?.() ?? []) responseHeaders.append('set-cookie', cookie)
  responseHeaders.set('cache-control', 'no-cache, no-transform')
  responseHeaders.set('x-accel-buffering', 'no')

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders })
}

type Context = { params: Promise<{ path: string[] }> }

export async function GET(request: NextRequest, context: Context) {
  return proxy(request, (await context.params).path)
}
export async function POST(request: NextRequest, context: Context) {
  return proxy(request, (await context.params).path)
}
export async function PUT(request: NextRequest, context: Context) {
  return proxy(request, (await context.params).path)
}
export async function PATCH(request: NextRequest, context: Context) {
  return proxy(request, (await context.params).path)
}
export async function DELETE(request: NextRequest, context: Context) {
  return proxy(request, (await context.params).path)
}
