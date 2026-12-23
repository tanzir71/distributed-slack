/** A channel or direct message: its header, tabs, messages, and the panels beside it. */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { act, api, day, exact, first, go, goConv, goMessage, list, localTime, openModal, plural, setUi, show, startOf, useLive, useLiveOr, useTick, useUi, when, whenLong, type Channel, type Message, type Person } from './lib.ts'
import { Avatar, ChanIcon, Confirm, Dialog, Emoji, Empty, Faces, Field, Grab, Icon, IconButton, menu, tip, useTeam, type Item } from './kit.tsx'
import { AddPeople, channelMenu, EditChannel, InviteDialog, SafetyWords, StatusDialog } from './dialogs.tsx'
import { Composer, Hint } from './composer.tsx'
import { Row } from './message.tsx'
import { Files, isPic } from './reader.tsx'
import { startCall, useCall } from './call.ts'
import { NotePage } from './notes.tsx'
import { FileGrid } from './pages.tsx'

const follows = (a: Message | undefined, b: Message) => !!a && a.person === b.person && a.as === b.as && !a.sys && !b.sys && !a.deleted && b.at - a.at < 300_000 && b.at >= a.at && !b.pinned && !(b.also) && !b.remind && startOf(a.disp) === startOf(b.disp)

/** How far down its scroll box something is. */
const sizeOf = (e: Element) => e.clientHeight + '/' + e.scrollHeight
export const topOf = (m: Element, box: Element) => m.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop

/** So keys can act on whatever message is under the pointer. */
export const onScreen = new Map<string, Message>()

function MessageList({ c, jump, intro }: { c: Channel; jump: string; intro: ReactNode }) {
  const t = useTeam(), hop = useUi(u => u.hop)
  const [limit, setLimit] = useState(80), [around, setAround] = useState(jump), [hit, setHit] = useState(''), [low, setLow] = useState(true), [behind, setBehind] = useState(0)
  const d = useLive('messages', { conv: c.id, limit, around: around || undefined }, ['conv:' + c.id, 'reach:' + c.id, 'files', 'marks', 'unread'])
  const last = useRef(d)
  if (d) last.current = d
  const v = d ?? (last.current?.list[0]?.conv === c.id ? last.current : undefined)
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null)
  const stick = useRef(!jump), anchor = useRef<{ id: string; y: number } | null>(null), want = useRef(jump), hold = useRef(false), seenLast = useRef(''), size = useRef('')
  // The "new" line stays where it was when you arrived, even after the messages are marked read.
  const line = useRef<{ id: string; n: number; at: number } | null>(null)
  if (v && !line.current) { const i = v.list.findIndex(m => m.id === v.firstNew); line.current = i >= 0 ? { id: v.firstNew, n: v.list.slice(i).filter(m => m.person !== t.s.me && !m.sys).length, at: v.list[i].disp } : { id: '', n: 0, at: 0 } }

  useEffect(() => {
    void api('markRead', { conv: c.id, clear: true })
    const f = (e: Event) => { const m = (e as CustomEvent<Message>).detail; if (m.conv !== c.id) return; hold.current = true; line.current = { id: m.id, n: 1, at: m.disp }; setBehind(b => b) }
    const g = () => { stick.current = true; setAround(''); setLimit(80); requestAnimationFrame(() => { if (box.current) box.current.scrollTop = 1e9 }) }
    window.addEventListener('hold-unread', f)
    window.addEventListener('sent:' + c.id, g)
    return () => { window.removeEventListener('hold-unread', f); window.removeEventListener('sent:' + c.id, g) }
  }, [c.id])
  useEffect(() => { if (jump) { want.current = jump; stick.current = false; if (!box.current?.querySelector('#m-' + CSS.escape(jump))) setAround(jump); else setBehind(b => b + 0) } }, [jump, hop])

  const read = () => { if (document.hasFocus() && stick.current && !hold.current && v?.atEnd && (c.count || c.mentions)) void api('markRead', { conv: c.id }) }
  useEffect(() => { read(); window.addEventListener('focus', read); return () => window.removeEventListener('focus', read) })

  useLayoutEffect(() => {
    const el = box.current
    if (!el || !v) return
    onScreen.clear()
    for (const m of v.list) onScreen.set(m.id, m)
    const newest = v.list.at(-1)
    if (newest && newest.id !== seenLast.current) {
      if (seenLast.current && !stick.current && v.atEnd && newest.person !== t.s.me) setBehind(b => b + 1)
      if (seenLast.current && !document.hasFocus() && newest.person !== t.s.me && !line.current?.id && v.firstNew) line.current = { id: v.firstNew, n: 0, at: newest.disp }
      seenLast.current = newest.id
    }
    if (want.current) {
      const m = el.querySelector<HTMLElement>('#m-' + CSS.escape(want.current))
      if (m) { el.scrollTop = topOf(m, el) - el.clientHeight / 3; setHit(want.current); want.current = ''; stick.current = false; setTimeout(setHit, 2600, '') }
      return
    }
    if (stick.current) el.scrollTop = el.scrollHeight
    else if (anchor.current) { const m = el.querySelector<HTMLElement>('#m-' + CSS.escape(anchor.current.id)); if (m) el.scrollTop = topOf(m, el) - anchor.current.y }
  }, [v, hop])
  useEffect(() => {
    const el = box.current, o = new ResizeObserver(() => { if (!el) return; size.current = sizeOf(el); if (stick.current) el.scrollTop = el.scrollHeight })
    if (inner.current) o.observe(inner.current)
    if (el) o.observe(el)
    return () => o.disconnect()
  }, [])

  const onScroll = () => {
    const el = box.current!
    // The window or the text size changed, and the browser moved the page. That is not the person scrolling away.
    if (stick.current && size.current !== sizeOf(el)) { size.current = sizeOf(el); el.scrollTop = el.scrollHeight; return }
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    stick.current = end && !!v?.atEnd
    if (stick.current && behind) setBehind(0)
    setLow(stick.current)
    const edge = el.getBoundingClientRect().top
    for (const m of inner.current!.querySelectorAll<HTMLElement>('[id^="m-"]')) { const r = m.getBoundingClientRect(); if (r.bottom > edge) { anchor.current = { id: m.id.slice(2), y: r.top - edge }; break } }
    if (!v || !d) return
    if (el.scrollTop < 500 && v.more && limit < 1000) setLimit(limit + 120)
    else if (el.scrollTop < 200 && v.more && limit >= 1000) { setAround(v.list[Math.min(200, v.list.length - 1)].id); setLimit(600) }
    if (end && !v.atEnd) setAround(v.list.at(-1)!.id)
    if (stick.current) read()
  }
  const latest = () => { stick.current = true; setBehind(0); setLow(true); if (around) { setAround(''); setLimit(80) } else box.current!.scrollTop = box.current!.scrollHeight }
  const toDay = async (at: number) => { const id = await act('firstAt', { conv: c.id, at }); if (id) goConv(c.id, id) }
  const dayMenu = (el: Element, at: number) => { const d0 = startOf(Date.now()); menu({ el }, [{ title: 'Jump to' }, { label: 'Latest', icon: 'arrow-right', run: latest }, { label: 'Yesterday', icon: 'calendar', run: () => toDay(d0 - 86_400_000) }, { label: 'A week ago', icon: 'calendar', run: () => toDay(d0 - 7 * 86_400_000) }, { label: 'The start', icon: 'up', run: () => toDay(0) }, { label: 'A day', icon: 'calendar', run: () => openModal(<PickDay at={at} run={toDay} />) }]) }

  const days: { at: number; rows: ReactNode[] }[] = []
  const mineLast = v?.list.findLast(m => m.person === t.s.me && !m.sys && !m.deleted && !m.as)?.id
  let prev: Message | undefined
  for (const m of v?.list ?? []) {
    const newDay = !prev || startOf(prev.disp) !== startOf(m.disp), isNew = m.id === line.current?.id
    if (newDay) days.push({ at: m.disp, rows: [] })
    const rows = days.at(-1)!.rows
    if (isNew) rows.push(<div className="rule new" key="new" id="new-line">{line.current!.n > 1 ? `${line.current!.n} new` : 'New'}</div>)
    rows.push(<Row key={m.id} m={m} follow={!newDay && !isNew && follows(prev, m)} last={m.id === mineLast} hit={hit === m.id} fresh={!!line.current?.id && m.disp >= line.current.at} />)
    prev = m
  }
  const [pill, setPill] = useState(true)
  const showPill = pill && !!line.current?.id && line.current.n > 6
  return <div className="msgs">
    {showPill && <div className="pill up"><button onClick={() => { setPill(false); stick.current = false; const el = document.getElementById('new-line'); if (el) box.current!.scrollTop = topOf(el, box.current!) - 80; else goConv(c.id, line.current!.id) }}><Icon n="up" s={14} />{line.current!.n} new since {when(line.current!.at)}</button><button {...tip('Dismiss')} onClick={() => setPill(false)}><Icon n="x" s={14} /></button></div>}
    <div className="scroll" ref={box} onScroll={onScroll} tabIndex={-1}><div ref={inner} role="log" aria-label="Messages">{v && !v.more && intro}{v?.more && <div className="small muted" style={{ padding: 20, textAlign: 'center' }}>{limit >= 1000 ? 'Keep scrolling for older messages' : 'Loading older messages'}</div>}{days.map(d => <section className="day" key={startOf(d.at)}><div className="rule sticky"><button onClick={e => dayMenu(e.currentTarget, d.at)}>{day(d.at)}<Icon n="chevron-down" s={12} /></button></div>{d.rows}</section>)}</div></div>
    {(!low || (v && !v.atEnd)) && <div className="pill down"><button onClick={latest}><Icon n="chevron-down" s={14} />{behind ? plural(behind, 'new message') : 'Jump to latest'}</button></div>}
  </div>
}
function PickDay({ at, run }: { at: number; run: (at: number) => void }) {
  const [v, set] = useState(new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 10))
  return <Dialog title="Jump to a day" foot={<button className="btn gold" onClick={() => { setUi({ modal: [] }); const [y, m, d] = v.split('-').map(Number); run(new Date(y, m - 1, d).getTime()) }}>Go</button>}><Field label="Day"><input type="date" value={v} max={new Date().toISOString().slice(0, 10)} onChange={e => set(e.target.value)} /></Field></Dialog>
}

function Intro({ c }: { c: Channel }) {
  const t = useTeam()
  if (c.kind === 'dm') {
    const o = t.others(c), p = o[0]
    if (!p) return <div className="empty"><Avatar p={t.me} k="l" /><h2>Just for you</h2><div className="muted">Notes, links and files for yourself. They reach your own devices and nobody else.</div></div>
    return <div className="empty">{o.length > 1 ? <Faces ids={o.map(x => x.id)} k="" max={8} /> : <Avatar p={p} k="l" />}<h2>{t.title(c)}</h2><div className="muted">Only {o.length > 1 ? 'the people here' : `you and ${first(p.name)}`} can read this. {o.length === 1 && !p.vouched ? <>You can <button className="link" style={{ fontSize: 15 }} onClick={() => openModal(<SafetyWords p={p} />)}>check it is really them</button>.</> : ''}</div></div>
  }
  const mine = c.creator === t.s.me
  return <div className="empty" style={{ maxWidth: 640 }}><Icon n={c.kind === 'private' ? 'lock' : 'hash'} s={28} /><h1>{c.name}</h1><div className="muted">{mine ? 'You made this channel' : `${t.name(c.creator)} made this channel`} {whenLong(c.created)}. {c.kind === 'private' ? 'Only the people in it can read it, or know it exists.' : 'Everyone in the workspace except guests can read it.'}</div>
    {c.last - c.created < 1000 && t.me.role !== 'guest' && <div className="list1" style={{ width: '100%' }}>{([['user-plus', 'Add people', plural(c.people.length, 'person', 'people') + ' here now', () => openModal(<AddPeople c={c} />)], ['edit', 'Say what it is for', c.topic || 'A short line helps people decide to follow it', () => openModal(<EditChannel c={c} />)], ['notes', 'Start a note', 'Plans, lists and minutes that everyone can edit', async () => { const id = await act('createNote', { conv: c.id, title: 'Untitled' }); if (id) go(['c', c.id, 'notes', id]) }]] as const).map(([ic, l, n, run]) => <button key={l} className="row g12" style={{ width: '100%', padding: '12px 14px' }} onClick={run}><Icon n={ic} s={18} /><span className="grow"><span className="strong">{l}</span><span className="small muted" style={{ display: 'block' }}>{n}</span></span><Icon n="chevron-right" /></button>)}</div>}
  </div>
}

// --- the whole view ---------------------------------------------------------------------------------

export function Conversation({ conv, tab, at }: { conv: string; tab: string; at: string }) {
  const t = useTeam(), c = t.channels.get(conv), panel = useUi(u => u.panel), wide = useUi(u => u.held === 'wide')
  const n = useLive('counts', { conv }, ['notes:' + conv, 'files', 'conv:' + conv], !c)
  const drop = useRef<((f: File[]) => void) | null>(null), call = useCall()
  const [over, setOver] = useState(false)
  if (!c) return <div className="view"><Empty icon="lock" title="You cannot see this"><p>It may be private, or not on this device yet.</p><button className="btn" onClick={() => go(['up'])}>Go to Catch up</button></Empty></div>
  const dm = c.kind === 'dm', p = dm ? t.others(c)[0] : undefined, title = t.title(c)
  const tabs: [string, string, number, string][] = [['', 'Messages', 0, 'chats'], ['notes', 'Notes', n?.notes ?? 0, 'notes'], ['files', 'Files', n?.files ?? 0, 'folder'], ['pins', 'Pins', n?.pins ?? 0, 'pin']]
  const canWrite = !c.archived && (dm || c.kind === 'public' || c.people.includes(t.s.me)), hide = panel && wide
  return <>
    <div className={'view ' + (hide ? 'hidden' : '')} onDragOver={e => { if (canWrite && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={e => { setOver(false); if (canWrite && e.dataTransfer.files.length) { e.preventDefault(); if (tab) goConv(conv); const f = [...e.dataTransfer.files]; setTimeout(() => drop.current?.(f), tab ? 300 : 0) } }}>
      <header className="head tabs">
        <button {...tip(c.star ? 'Remove star' : 'Star')} style={{ color: c.star ? 'var(--label)' : 'var(--faint)' }} onClick={() => act('star', { conv, on: !c.star })}><Icon n="star" s={18} /></button>
        <button className="row g8" style={{ minWidth: 0 }} onClick={() => show(panel?.k === 'about' || panel?.k === 'person' ? null : dm && p && t.others(c).length === 1 ? { k: 'person', id: p.id } : { k: 'about' })}><ChanIcon c={c} s={18} /><h3 className="cut">{title}</h3><Icon n="chevron-down" s={14} /></button>
        <span className="grow cut muted" style={{ fontSize: 13 }}>{dm ? p && t.others(c).length === 1 ? <>{p.status && <>{p.emoji && <Emoji e={p.emoji} />} {p.status} </>}{!p.status && p.title}</> : '' : c.topic || <button className="faint" onClick={() => openModal(<EditChannel c={c} />)}>Say what this channel is for</button>}</span>
        {!dm && <button className="row g8 btn" onClick={() => show({ k: 'about', tab: 'people' })} {...tip('People')} style={{ padding: '0 10px 0 6px' }}><Faces ids={[...c.people].sort((a, b) => Number(t.people.get(b)?.online) - Number(t.people.get(a)?.online))} /><span className="meta">{c.people.length}</span></button>}
        <button className={'btn ' + (c.huddle.length ? 'gold' : '')} disabled={c.archived} onClick={() => startCall(conv)}><Icon n="headset" />{call?.conv === conv ? 'In huddle' : c.huddle.length ? `Join, ${c.huddle.length} in` : 'Huddle'}</button>
        <IconButton n="search" label="Search here" k="Ctrl F" big onClick={() => setUi({ find: { open: true, q: dm ? (p ? `from:${p.name.toLowerCase().replace(/\s+/g, '.')} ` : '') : `in:${c.name} ` } })} />
        <IconButton n="more" label="More" big onClick={e => channelMenu({ el: e.currentTarget, end: true }, c, t.me)} />
        <IconButton n="panel" label="Details" big on={panel?.k === 'about'} onClick={() => show(panel?.k === 'about' ? null : { k: 'about' })} />
      </header>
      <nav className="tabrow" aria-label="In this channel">{tabs.map(([k, l, x, ic]) => <button key={k} className={'t ' + (tab === k ? 'on' : '')} aria-current={tab === k} onClick={() => go(k ? ['c', conv, k] : ['c', conv])}><Icon n={ic} />{l}{x > 0 && <span className="meta">{x}</span>}</button>)}<IconButton n="plus" label="Start a note" className="" onClick={async () => { const id = await act('createNote', { conv, title: 'Untitled' }); if (id) go(['c', conv, 'notes', id]) }} /></nav>
      {tab === 'notes' ? <NotePage conv={conv} id={at} /> : tab === 'files' ? <div className="page scroll"><FileGrid conv={conv} /></div> : tab === 'pins' ? <Pins conv={conv} /> : <>
        <MessageList key={conv} c={c} jump={tab ? '' : at} intro={<Intro c={c} />} />
        {canWrite ? <div className="area">{!c.joined && !dm && <div className="row g12 small" style={{ paddingBottom: 6 }}><span className="grow muted">You do not follow this channel, so it stays out of your sidebar.</span><button className="btn" onClick={() => act('follow', { conv, on: true })}>Follow</button></div>}
          <Composer key={conv} conv={conv} c={c} place={dm ? `Write to ${title}` : `Write to #${title}`} drop={drop} onSent={() => window.dispatchEvent(new Event('sent:' + conv))} /><Hint c={c} /></div>
          : <div className="area row g12"><span className="muted grow">{c.archived ? 'This channel is archived. You can read and search it.' : 'You are no longer in this channel.'}</span>{c.archived && (t.me.role === 'owner' || t.me.role === 'admin' || c.creator === t.s.me) && <button className="btn" onClick={() => act('setChannel', { conv, archived: false })}>Bring it back</button>}</div>}
      </>}
      {over && <div className="dropzone"><h2>Drop to send to {dm ? title : '#' + title}</h2></div>}
    </div>
    {panel && <SidePanel wide={!!hide} />}
  </>
}
function Pins({ conv }: { conv: string }) {
  const v = useLive('pinned', { conv }, ['conv:' + conv, 'files'])
  const t = useTeam()
  if (v && !v.length) return <div className="page"><Empty icon="pin" title="Nothing pinned yet"><p>Pin the messages people keep asking for. Point at one and press P.</p></Empty></div>
  return <div className="scroll" style={{ flex: 1, padding: '12px 0' }}>{v?.map(x => <div key={x.message.id}><Row m={x.message} place={false} /><div className="row g12 small muted" style={{ padding: '0 20px 10px 68px' }}>Pinned by {t.name(x.by)}<button className="link" onClick={() => goMessage(x.message)}>Go to message</button></div></div>)}</div>
}

// --- panels ---------------------------------------------------------------------------------------------

export function SidePanel({ wide }: { wide?: boolean }) {
  const p = useUi(u => u.panel)
  if (!p) return null
  const close = () => { setUi({ held: '' }); show(null) }
  return <aside className={'panel ' + (wide ? 'full' : '')} aria-label="Details">{!wide && <Grab name="panel" min={320} max={760} from="right" />}
    {p.k === 'thread' ? <Thread key={p.root} root={p.root} at={p.at} close={close} wide={wide} /> : p.k === 'person' ? <Profile id={p.id} close={close} /> : p.k === 'who' ? <Who id={p.id} close={close} /> : p.k === 'about' ? <About tab={p.tab ?? 'about'} close={close} /> : null}
  </aside>
}
const Top = ({ title, sub, children, close }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; close: () => void }) => <header className="head" style={{ paddingLeft: 16 }}><h3>{title}</h3><span className="grow cut small muted">{sub}</span>{children}<IconButton n="x" label="Close" k="Esc" big onClick={close} /></header>

export function Thread({ root, at, close, wide, bare }: { root: string; at?: string; close?: () => void; wide?: boolean; bare?: boolean }) {
  const t = useTeam()
  const { v, err } = useLiveOr('thread', { root }, ['thread:' + root, 'files', 'marks', 'state'])
  const c = v && t.channels.get(v.root.conv), box = useRef<HTMLDivElement>(null), stick = useRef(true), n = v?.replies.length ?? 0
  const conv = v?.root.conv
  const live = useLive('counts', { conv: conv ?? '' }, conv ? ['reach:' + conv] : [], !conv)
  useEffect(() => { if (!bare && document.hasFocus()) void api('readThread', { root }).catch(() => {}) }, [root, n])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !v) return
    if (at) { const m = el.querySelector<HTMLElement>('#m-' + CSS.escape(at)); if (m) { el.scrollTop = topOf(m, el) - el.clientHeight / 3; return } }
    if (stick.current) el.scrollTop = el.scrollHeight
  }, [n, !!v, at, live])
  useEffect(() => { for (const m of [v?.root, ...(v?.replies ?? [])]) if (m) onScreen.set(m.id, m) }, [v])
  if (err) return <><Top title="Thread" close={close!} /><div className="page"><p className="muted">{err} It appears when someone who has it is online.</p></div></>
  if (!v) return null
  return <>
    {!bare && <Top title="Thread" sub={c && <button className="small muted" onClick={() => goMessage({ ...v.root, thread: '' })}>{c.kind === 'dm' ? t.title(c) : '#' + c.name}</button>} close={close!}><IconButton n="expand" label={wide ? 'Make smaller' : 'Make bigger'} big on={wide} onClick={() => setUi({ held: wide ? '' : 'wide' })} /></Top>}
    <div className="scroll" ref={box} style={{ flex: 1, padding: '8px 0' }} onScroll={e => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 60 }}>
      <Row m={v.root} inThread />
      {n > 0 && <div className="rule" style={{ padding: '8px 16px' }}><span className="small muted">{plural(n, 'reply', 'replies')}</span></div>}
      {v.replies.map((m, i) => <Fragment key={m.id}>{i > 0 && startOf(v.replies[i - 1].disp) !== startOf(m.disp) && <div className="rule" style={{ padding: '4px 16px' }}><span className="small muted">{day(m.disp)}</span></div>}<Row m={m} inThread follow={follows(v.replies[i - 1], m)} last={m.id === v.replies.findLast(x => x.person === t.s.me)?.id} hit={m.id === at} /></Fragment>)}
    </div>
    {c && !c.archived && <div className="area"><Composer key={root} conv={v.root.conv} c={c} thread={root} place={n ? 'Reply' : `Reply to ${first(v.root.as || t.name(v.root.person))}`} focus={!bare} slim={bare} onSent={() => { stick.current = true }} /><Hint c={c} thread={root} /></div>}
  </>
}

export function Profile({ id, close }: { id: string; close: () => void }) {
  const t = useTeam(), p = t.people.get(id)
  useTick(20_000)
  const files = useLive('files', {}, ['files'])
  const dev = useLive('devices', undefined, ['peers', 'state'])
  if (!p) return <><Top title="Profile" close={close} /><p className="page muted">This person is not in the workspace.</p></>
  const link = dev?.links.find(l => l.person === id), theirs = files?.list.filter(f => f.by === id).slice(0, 6) ?? []
  const admin = t.me.role === 'owner' || t.me.role === 'admin'
  const dm = t.s.channels.find(c => c.kind === 'dm' && c.people.length === (p.me ? 1 : 2) && c.people.includes(id))
  const more = (el: Element) => menu({ el, end: true }, [
    dm && { label: dm.mute === 'none' ? 'Turn notifications on' : 'Mute messages', icon: dm.mute === 'none' ? 'bell' : 'bell-off', run: () => act('mute', { conv: dm.id, level: dm.mute === 'none' ? 'all' : 'none' }) },
    { label: `Find messages from ${first(p.name)}`, icon: 'search', run: () => setUi({ find: { open: true, q: `from:${p.name.toLowerCase().replace(/\s+/g, '.')} ` } }) },
    ...(admin && !p.me && p.role !== 'owner' ? ['-' as const, { title: 'Role' }, ...(t.me.role === 'owner' ? (['admin', 'member', 'guest'] as const) : (['member', 'guest'] as const)).map((r): Item => ({ label: r[0].toUpperCase() + r.slice(1), icon: r === 'admin' ? 'shield' : r === 'member' ? 'users' : 'user', on: p.role === r, run: () => act('setRole', { person: id, role: r }) })), '-' as const, { label: 'Remove from workspace', icon: 'leave', bad: true, run: () => openModal(<Confirm bad title={`Remove ${p.name}?`} yes="Remove" text={`${first(p.name)} stops getting messages, and the keys change so they cannot read new ones. They keep what is already on their devices.`} run={() => act('removePerson', { person: id })} />) }] : []),
  ])
  return <><Top title="Profile" close={close} /><div className="scroll prof" style={{ flex: 1 }}>
    <Avatar p={p} k="xl" />
    <div className="col g2"><div className="row g8"><h2>{p.name}</h2>{p.bot && <span className="tag">App</span>}{p.role !== 'member' && <span className="tag">{p.role[0].toUpperCase() + p.role.slice(1)}</span>}{!p.active && <span className="tag">Left</span>}</div><div className="muted">{p.title}</div>{(p.status || p.emoji) && <div className="row g8" style={{ marginTop: 6 }}>{p.emoji && <Emoji e={p.emoji} />}{p.status}{!!p.until && <span className="small muted">until {when(p.until)}</span>}</div>}</div>
    <div className="row g8">{p.me ? <><button className="btn gold" onClick={() => openModal(<StatusDialog />)}><Icon n="react" />Set a status</button><button className="btn" onClick={() => go(['settings', 'profile'])}><Icon n="edit" />Edit profile</button></> : p.active && <><button className="btn gold" onClick={async () => { const c = await act('direct', { people: [id] }); if (c) goConv(c) }}><Icon n="edit" />Message</button><button className="btn" onClick={async () => { const c = await act('direct', { people: [id] }); if (c) { goConv(c); void startCall(c) } }}><Icon n="headset" />Huddle</button><IconButton n="more" label="More" big onClick={e => more(e.currentTarget)} /></>}</div>
    <hr />
    {p.zone && <div className="fact"><Icon n="clock" /><span>{localTime(p.zone)} for {p.me ? 'you' : 'them'}<br /><span className="muted">{p.zone.replace(/_/g, ' ')}</span></span></div>}
    <div className="fact"><Icon n={p.online ? 'laptop' : 'offline'} /><span>{p.me ? 'This is you' : p.online ? p.away ? 'Online, but away from the keyboard' : 'Online now' : p.seen ? `Last seen ${whenLong(p.seen)}` : 'Not seen yet'}<br /><span className="muted">{link?.path ? `${link.device}, ${pathWords(link.path)}` : plural(p.devices, 'device')}</span></span></div>
    {!p.me && !p.bot && <div className="fact"><Icon n="shield" /><span>{p.checked ? 'You checked their safety words' : p.vouched.length ? `${list(p.vouched.slice(0, 2).map(t.name))} checked their safety words` : 'Safety words not checked yet'}<br /><button className="link" onClick={() => openModal(<SafetyWords p={p} />)}>{p.checked ? 'See the words' : `Check it is really ${first(p.name)}`}</button></span></div>}
    {!!p.joined && <div className="fact"><Icon n="calendar" /><span>In {t.s.name} since {new Date(p.joined).toLocaleDateString(navigator.language, { day: 'numeric', month: 'long', year: 'numeric' })}</span></div>}
    {!!theirs.length && <><hr /><div className="label">Files from {p.me ? 'you' : first(p.name)}</div><div className="col g8"><Files files={theirs.filter(isPic).slice(0, 4)} /><Files files={theirs.filter(f => !isPic(f) && !f.secs).slice(0, 4)} /></div></>}
  </div></>
}
export const pathWords = (p: { kind: string; rtt: number }) => ({ lan: 'on the same network', direct: 'connected directly', relay: 'through a relay' }[p.kind] ?? 'connected') + (p.rtt > 1 ? `, ${Math.round(p.rtt)} ms` : '')

function Who({ id, close }: { id: string; close: () => void }) {
  const t = useTeam()
  const { v, err } = useLiveOr('whoHas', { id }, ['peers', 'state', 'unread', ...t.s.channels.map(c => 'reach:' + c.id)])
  if (err || !v) return <><Top title="Who has this" close={close} />{err && <p className="page muted">{err}</p>}</>
  const line = (p: (typeof v.people)[number]) => { const x = t.people.get(p.person)!; return <button key={p.person} className="row g12" style={{ padding: '8px 16px', width: '100%' }} onClick={() => show({ k: 'person', id: p.person })}><Avatar p={x} k="m" dot /><span className="grow"><span className="strong">{x.name}{x.me ? ' (you)' : ''}</span><span className="small muted" style={{ display: 'block' }}>{x.me ? 'This device' : p.online ? `${p.device}, ${pathWords({ kind: p.path, rtt: 0 })}` : p.seen ? `Last seen ${whenLong(p.seen)}` : 'Not seen yet'}</span></span>{p.has && <Icon n="check" />}</button> }
  const has = v.people.filter(p => p.has), not = v.people.filter(p => !p.has)
  return <><Top title="Who has this" close={close} /><div className="scroll" style={{ flex: 1, paddingBottom: 20 }}>
    <div style={{ padding: 16 }}><div className="fwd"><div className="label">{t.name(v.message.person)}, {when(v.message.at)}</div><div className="small muted cut">{v.message.deleted ? 'Deleted' : v.message.text || v.message.files[0]?.name || v.message.poll?.q}</div></div></div>
    <div className="label muted" style={{ padding: '4px 16px' }}>{v.message.deleted ? 'Removed from' : 'On the devices of'}</div>{has.map(line)}
    {v.reach.kept && v.keepers.map(k => <div key={k} className="row g12" style={{ padding: '8px 16px' }}><span className="av m" style={{ background: 'var(--card-2)', color: 'var(--text)' }}><Icon n="server" /></span><span className="grow"><span className="strong">{k}</span><span className="small muted" style={{ display: 'block' }}>Holds it, locked, for people who are offline</span></span><Icon n="check" /></div>)}
    {!!not.length && <><div className="label muted" style={{ padding: '16px 16px 4px' }}>{v.message.deleted ? 'Still on the devices of' : 'Not yet with'}</div>{not.map(line)}</>}
    <p className="small muted" style={{ padding: 16 }}>Having a message is not the same as having read it. Muster does not tell others when you read something.</p>
  </div></>
}

function About({ tab, close }: { tab: string; close: () => void }) {
  const t = useTeam(), conv = useUi(u => (u.route[0] === 'c' ? u.route[1] : '')), c = t.channels.get(conv)
  const dev = useLive('devices', undefined, ['peers', 'state'])
  const [q, setQ] = useState('')
  const people = useMemo(() => (c?.people ?? []).map(i => t.people.get(i)!).filter(p => p && p.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)), [c, q, t])
  if (!c) return null
  const admin = c.creator === t.s.me || t.me.role === 'owner' || t.me.role === 'admin'
  const person = (p: Person) => <div key={p.id} className="row g12 nav" style={{ height: 44 }}><button className="row g12 grow" onClick={() => show({ k: 'person', id: p.id })}><Avatar p={p} k="m" dot /><span className="grow cut"><span className="strong" style={{ color: 'var(--text)' }}>{p.name}{p.me ? ' (you)' : ''}</span><span className="small muted">{p.title && ', ' + p.title}</span></span></button>{p.id === c.creator && c.kind !== 'dm' && <span className="tag">Made it</span>}{c.kind === 'private' && admin && !p.me && <IconButton n="x" label={'Remove ' + first(p.name)} onClick={() => openModal(<Confirm bad title={`Remove ${p.name} from ${c.name}?`} yes="Remove" text="The channel gets a new key, so they cannot read what comes next." run={() => act('dropPerson', { conv, person: p.id })} />)} />}</div>
  return <><Top title={c.kind === 'dm' ? 'Conversation' : c.name} close={close}>{c.kind !== 'dm' && <IconButton n="more" label="More" big onClick={e => channelMenu({ el: e.currentTarget, end: true }, c, t.me)} />}</Top>
    <nav className="tabrow" style={{ padding: '0 6px' }}>{([['about', 'About'], ['people', `People ${c.people.length}`], ['devices', 'Devices']] as const).map(([k, l]) => <button key={k} className={'t ' + (tab === k ? 'on' : '')} onClick={() => show({ k: 'about', tab: k })}>{l}</button>)}</nav>
    <div className="scroll" style={{ flex: 1, padding: tab === 'people' ? '12px 8px' : 20 }}>
      {tab === 'about' ? <div className="col g20">
        {c.kind !== 'dm' && <div className="col g4"><div className="row"><span className="label grow">What it is for</span>{t.me.role !== 'guest' && <button className="link" onClick={() => openModal(<EditChannel c={c} />)}>Edit</button>}</div><div className="muted">{c.topic || 'Nothing written yet'}</div></div>}
        <div className="col g8"><span className="label">Tell me about</span>{([['all', 'Every message'], ['mentions', c.kind === 'dm' ? 'Messages, without sound' : 'Mentions only'], ['none', 'Nothing']] as const).map(([k, l]) => <label key={k} className="row g8" style={{ cursor: 'pointer' }}><input type="radio" name="mute" checked={c.mute === k} onChange={() => act('mute', { conv, level: k })} />{l}</label>)}</div>
        <div className="col g8 small muted"><span>{c.kind === 'dm' ? 'Started' : `Made by ${t.name(c.creator)}`} on {exact(c.created)}</span><span>{c.kind === 'public' ? 'Every member of the workspace stores a copy.' : 'Only the people in it store a copy, under a key of its own.'}</span></div>
      </div> : tab === 'people' ? <>
        <div className="row g8" style={{ padding: '0 8px 8px' }}><input className="grow" value={q} placeholder="Find someone" aria-label="Find someone" onChange={e => setQ(e.target.value)} />{c.kind !== 'dm' && t.me.role !== 'guest' && <button className="btn gold" style={{ height: 40 }} onClick={() => openModal(<AddPeople c={c} />)}><Icon n="user-plus" />Add</button>}</div>
        {people.map(person)}
        {t.s.canInvite && c.kind !== 'dm' && <button className="nav" style={{ height: 40 }} onClick={() => openModal(<InviteDialog conv={conv} />)}><Icon n="link" />Invite someone new</button>}
      </> : <div className="col g16">
        <div className="muted small">Messages here live on these devices. Each one passes on what the others missed.</div>
        <div className="list1">{people.filter(p => !p.me).map(p => { const l = dev?.links.find(x => x.person === p.id); return <div key={p.id} className="row g12" style={{ padding: '9px 12px' }}><Avatar p={p} k="m" dot /><span className="grow small"><span className="strong">{p.name}</span><br /><span className="muted">{l?.path ? `${l.device}, ${pathWords(l.path)}` : p.seen ? `Last seen ${whenLong(p.seen)}` : 'Not seen yet'}</span></span></div> })}
          {t.s.keepers.map(k => <div key={k.id} className="row g12" style={{ padding: '9px 12px' }}><Icon n="server" s={20} /><span className="grow small"><span className="strong">{k.name}</span><br /><span className="muted">{k.online ? 'On. Holds locked copies for people who are away' : k.last ? `Off since ${whenLong(k.last)}` : 'Off'}</span></span></div>)}</div>
        {!t.s.keepers.length && <button className="btn" onClick={() => go(['settings', 'keeper'])}><Icon n="server" />Add an always-on device</button>}
      </div>}
    </div></>
}
