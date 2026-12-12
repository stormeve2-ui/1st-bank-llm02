'use client'

/**
 * 본문 안의 "숫자 + 기준시각" 을 한 덩어리로 묶어 보여 준다 (REG-037 · G-A6).
 * 기준시각을 붙이는 것은 서버다 — 이 컴포넌트는 붙어 온 것을 끊어지지 않게 그릴 뿐이고,
 * 없는 기준시각을 만들어 넣지 않는다.
 */
export function ReplyText({ text }: { text: string }) {
  return <>{text.split('\n').map((line, index) => <p key={index}>
    {line.split(/((?:연 )?[\d,.]+(?:%|원|%p) \(\d{4}-\d{2}-\d{2}[^)]*\))/g).map((part, i) =>
      i % 2 === 1
        ? <span className="number-date" key={i}><b>{part.slice(0, part.indexOf(' ('))}</b><small>{part.slice(part.indexOf(' ('))}</small></span>
        : part,
    )}
  </p>)}</>
}
