import type { NextConfig } from 'next'

// D-03 3절: 프론트엔드 라우트에 로직을 두지 않는다.
// 에이전트 서버 주소는 서버 사이드에서만 읽는다 (NEXT_PUBLIC_ 접두어 금지 — D-03 4절).
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
}

export default nextConfig
