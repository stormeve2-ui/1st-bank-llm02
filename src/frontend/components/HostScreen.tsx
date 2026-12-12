import { Suspense } from 'react'
import HostApp from '@/components/HostApp'

/**
 * 모든 호스트 라우트가 이 경계를 통해 같은 셸을 렌더링한다.
 * 화면 상태는 URL 로 정해지므로(P-06 2.1절) 라우트 파일은 화면 ID 를 문서화하는 역할만 한다.
 */
export default function HostScreen() {
  return <Suspense fallback={<div className="app" />}><HostApp /></Suspense>
}
