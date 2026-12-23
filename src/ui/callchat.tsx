/** The conversation beside a call. */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { api, useLive } from './lib.ts'
import { Row } from './message.tsx'

export function Reader({ conv }: { conv: string }) {
  const v = useLive('messages', { conv, limit: 60 }, ['conv:' + conv, 'reach:' + conv, 'files']), box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [v?.list.length])
  useEffect(() => { void api('markRead', { conv }) }, [v?.list.length])
  return <div className="scroll" ref={box} style={{ flex: 1, padding: '8px 0' }}>{v?.list.map((m, i) => <Row key={m.id} m={m} follow={i > 0 && v.list[i - 1].person === m.person && !v.list[i - 1].sys && !m.sys && m.at - v.list[i - 1].at < 300_000} />)}</div>
}
