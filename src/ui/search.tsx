/** One box for finding things and doing things. Everything is searched on this device. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, combo, first, go, goConv, goMessage, openModal, setUi, useEscape, useHub, useUi, when, whenLong, hub, type Q } from './lib.ts'
import { Avatar, ChanIcon, Icon, menu, useTeam, type Team } from './kit.tsx'
import { InviteDialog, NewChannel, NewMessage, StatusDialog } from './dialogs.tsx'
import { Body, fileLine, openFile } from './reader.tsx'
import { startCall } from './call.ts'
import { Browse, Keys } from './shell.tsx'

interface Hit { key: string; left: ReactNode; title: ReactNode; sub?: ReactNode; end?: ReactNode; run: () => void; look?: () => ReactNode }
const marked = (s: string) => s.split(/\u0002|\u0003/).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x))
const slug = (n: string) => n.toLowerCase().replace(/\s+/g, '.')

function actions(t: Team, dark: boolean): { l: string; ic: string; words: string; k?: string; run: () => void }[] {
  return [
    { l: 'Catch up', ic: 'inbox', words: 'inbox unread new', k: 'U', run: () => go(['up']) }, { l: 'New message', ic: 'edit', words: 'write dm compose', k: combo('Ctrl Alt N'), run: () => openModal(<NewMessage />) },
    ...(t.me.role === 'guest' ? [] : [{ l: 'New channel', ic: 'hash', words: 'create', run: () => openModal(<NewChannel />) }]), { l: 'Browse channels', ic: 'hash', words: 'find join follow archived', run: () => openModal(<Browse />) },
    ...(t.s.canInvite ? [{ l: 'Invite people', ic: 'user-plus', words: 'add link guest member', run: () => openModal(<InviteDialog />) }] : []), { l: 'Set a status', ic: 'react', words: 'away busy', k: combo('Ctrl Shift Y'), run: () => openModal(<StatusDialog />) },
    { l: 'Later', ic: 'bookmark', words: 'saved reminders', run: () => go(['later']) }, { l: 'Files', ic: 'folder', words: 'documents images', run: () => go(['files']) }, { l: 'Notes', ic: 'notes', words: 'documents canvas pages', run: () => go(['notes']) }, { l: 'Threads', ic: 'thread', words: 'replies', run: () => go(['threads']) }, { l: 'People', ic: 'users', words: 'directory team members', run: () => go(['people']) }, { l: 'Drafts and scheduled', ic: 'clock', words: 'later unsent', run: () => go(['drafts']) },
    { l: dark ? 'Use light mode' : 'Use dark mode', ic: dark ? 'sun' : 'moon', words: 'theme appearance night', run: () => void hub('settings', { theme: dark ? 'light' : 'dark' }) }, { l: 'Notifications', ic: 'bell', words: 'settings sound quiet hours pause', run: () => go(['settings', 'notifications']) }, { l: 'Always-on device', ic: 'server', words: 'keeper server settings', run: () => go(['settings', 'keeper']) }, { l: 'Your devices', ic: 'laptop', words: 'phone laptop add settings', run: () => go(['settings', 'devices']) },
    { l: 'Network', ic: 'link', words: 'relay connection peers settings', run: () => go(['settings', 'network']) }, { l: 'Import from Slack, or export', ic: 'download', words: 'backup zip data settings', run: () => go(['settings', 'data']) }, { l: 'Keyboard shortcuts', ic: 'grid', words: 'keys help', k: combo('Ctrl /'), run: () => openModal(<Keys />) },
  ]
}

export function Search() { const open = useUi(u => u.find.open); return open ? <Palette /> : null }
function Palette() {
  const t = useTeam(), start = useUi(u => u.find.q), conv = useUi(u => (u.route[0] === 'c' ? u.route[1] : '')), h = useHub()
  const [q, setQ] = useState(start), [at, setAt] = useState(0), [r, setR] = useState<{ q: string; v: Q<'search'> } | null>(null)
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null)
  const close = () => setUi({ find: { open: false, q: '' } }), eager = useRef(false)
  useEscape(close)
  useEffect(() => { const x = q.trim(); if (x.length < 2) { setR(null); return } const n = setTimeout(() => void api('search', { q: x, limit: 60 }).then(v => setR({ q: x, v })), 90); return () => clearTimeout(n) }, [q])
  const cmd = q.startsWith('>'), low = q.replace(/^>\s*/, '').trim().toLowerCase(), filtered = /(?:^|\s)(from|in|has|before|after|on):/.test(q)
  const dark = document.documentElement.dataset.theme === 'dark'
  const groups: [string, Hit[]][] = []
  const add = (l: string, a: Hit[]) => { if (a.length) groups.push([l, a]) }
  const place = (id: string) => { const c = t.channels.get(id); return c?.kind === 'dm' ? t.title(c) : '#' + t.title(c) }
  if (!filtered && !cmd) {
    const score = (n: string) => { n = n.toLowerCase(); return n.startsWith(low) ? 2 : n.split(/[\s-]+/).some(w => w.startsWith(low)) ? 1 : 0 }
    const chans = t.s.channels.filter(c => !c.archived && (low ? score(t.title(c)) : c.joined || c.kind === 'dm')).sort((a, b) => (low ? score(t.title(b)) - score(t.title(a)) : 0) || Number(b.count > 0) - Number(a.count > 0) || b.last - a.last).slice(0, low ? 5 : 7)
    const people = low ? t.s.people.filter(p => p.active && score(p.name) && !chans.some(c => c.kind === 'dm' && c.people.length < 3 && c.people.includes(p.id))).slice(0, 4) : []
    add(low ? 'Go to' : 'Recent', [...chans.map((c): Hit => ({ key: c.id, left: <ChanIcon c={c} s={18} />, title: t.title(c), sub: c.kind === 'dm' ? undefined : c.topic, end: c.count ? <span className="badge">{c.count}</span> : undefined, run: () => goConv(c.id) })), ...people.map((p): Hit => ({ key: p.id, left: <Avatar p={p} k="s" dot />, title: p.name, sub: p.title, run: () => void api('direct', { people: [p.id] }).then(goConv) }))])
  }
  if (r && low && !cmd) {
    add('Messages', r.v.messages.slice(0, filtered ? 60 : 12).map((m): Hit => ({ key: m.id, left: <Avatar p={t.people.get(m.person)} k="m" />, title: <span className="small muted">{first(t.name(m.person))}{t.channels.get(m.conv)?.kind === 'dm' ? `, ${t.channels.get(m.conv)!.people.length > 2 ? place(m.conv) : 'direct message'}` : ` in ${place(m.conv)}`}{m.thread ? ', in a thread' : ''}</span>, sub: marked(m.snippet), end: <span className="meta">{when(m.at)}</span>, run: () => goMessage(m), look: () => <Look key={m.id} id={m.id} conv={m.conv} thread={m.thread} /> })))
    add('Files and notes', [...r.v.notes.slice(0, 6).map((n): Hit => ({ key: n.id, left: <Icon n="notes" s={18} />, title: n.title, sub: marked(n.snippet), end: <span className="meta">{when(n.at)}</span>, run: () => go(['c', n.conv, 'notes', n.id]) })), ...r.v.files.slice(0, 6).map((f): Hit => ({ key: f.id, left: f.thumb ? <img src={f.thumb} alt="" width={24} height={24} style={{ objectFit: 'cover' }} /> : <Icon n="file" s={18} />, title: f.name, sub: `${first(t.name(f.by))} in ${place(f.conv)}, ${fileLine(f)}`, end: <span className="meta">{when(f.at)}</span>, run: () => openFile(f), look: () => <div className="col g12">{f.thumb && <img src={f.thumb} alt="" style={{ width: '100%' }} />}<div className="strong">{f.name}</div><div className="small muted">{fileLine(f)}</div><button className="link" style={{ color: 'var(--accent)' }} onClick={() => { close(); goConv(f.conv, f.msg) }}>Go to message</button></div> }))])
  }
  if (!filtered) add('Do', actions(t, dark).filter(a => (cmd && !low) || (low ? (a.l + ' ' + a.words).toLowerCase().includes(low) : ['Catch up', 'New message', 'Set a status'].includes(a.l))).slice(0, cmd ? 30 : 5).map(a => ({ key: a.l, left: <Icon n={a.ic} />, title: a.l, end: a.k && <span className="kbd">{a.k}</span>, run: a.run })))
  const flat = groups.flatMap(g => g[1]), cur = flat[Math.min(at, flat.length - 1)]
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const go1 = (x: Hit) => { close(); x.run() }
  // Enter before the results are in opens the first one when it arrives.
  const late = !cmd && q.trim().length > 1 && r?.q !== q.trim(), sure = !!cur && (!late || groups[0]?.[0] === 'Go to' && groups[0][1].includes(cur))
  useEffect(() => { if (eager.current && !late) { eager.current = false; if (cur) go1(cur) } }, [late])
  const filter = (k: string, v: string) => { setQ(x => (x.replace(new RegExp(`(?:^|\\s)${k}:\\S*`, 'g'), '').trim() + ` ${k}:${v} `).trimStart()); setAt(0); setTimeout(() => input.current?.focus()) }
  const chip = (k: string, l: string, items: () => { label: ReactNode; run: () => void; left?: ReactNode; icon?: string }[]) => { const v = new RegExp(`(?:^|\\s)${k}:(\\S+)`).exec(q)?.[1]; return <button key={k} className={'chip ' + (v ? 'on' : '')} onClick={e => (v ? (setQ(q.replace(new RegExp(`(?:^|\\s)${k}:\\S*`, 'g'), '').trim()), input.current?.focus()) : menu({ el: e.currentTarget }, items()))}>{v ? `${l} ${v}` : l}<Icon n={v ? 'x' : 'chevron-down'} s={12} /></button> }
  const rooms = t.s.channels.filter(c => c.kind !== 'dm').sort((a, b) => Number(b.id === conv) - Number(a.id === conv) || b.last - a.last)
  return <div className="over" onMouseDown={e => { if (e.target === e.currentTarget) close() }}><div className="isle pal" role="dialog" aria-label="Search">
    <div className="q"><Icon n="search" s={20} /><input ref={input} autoFocus value={q} placeholder="Find messages, files, notes and people, or do something" aria-label="Search" onChange={e => { eager.current = false; setQ(e.target.value); setAt(0) }} onKeyDown={e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, Math.min(flat.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))) }
      if (e.key === 'Enter') { e.preventDefault(); if (sure) go1(cur); else eager.current = late }
    }} />{q && <button className="small muted" onClick={() => { setQ(''); input.current?.focus() }}>Clear</button>}</div>
    <div className="filters">{chip('from', 'From', () => t.s.people.map(p => ({ label: p.name, left: <Avatar p={p} k="s" />, run: () => filter('from', slug(p.name)) })))}{chip('in', 'In', () => rooms.slice(0, 40).map(c => ({ label: c.name, icon: c.kind === 'private' ? 'lock' : 'hash', run: () => filter('in', c.name) })))}{chip('has', 'With', () => ([['file', 'A file', 'file'], ['image', 'A picture', 'image'], ['link', 'A link', 'link'], ['poll', 'A poll', 'poll'], ['pin', 'A pin', 'pin']] as const).map(([v, l, i]) => ({ label: l, icon: i, run: () => filter('has', v) })))}{chip('after', 'After', () => days(d => filter('after', d)))}{chip('before', 'Before', () => days(d => filter('before', d)))}</div>
    <div className="res"><div className="hits scroll" ref={list} role="listbox">{groups.map(([l, a]) => <div key={l}><h4>{l}</h4>{a.map(x => { const i = flat.indexOf(x); return <button key={x.key} role="option" aria-selected={x === cur} className={'hit ' + (x === cur ? 'on' : '')} onMouseMove={() => i !== at && setAt(i)} onClick={() => go1(x)}><span style={{ width: 28, display: 'grid', placeItems: 'center', minHeight: 20 }}>{x.left}</span><span className="grow"><span className="cut" style={{ display: 'block' }}>{x.title}</span>{x.sub && <span className="cut muted" style={{ display: 'block', fontSize: 13 }}>{x.sub}</span>}</span>{x.end}</button> })}</div>)}{!flat.length && <p className="muted" style={{ padding: 16 }}>{r ? `Nothing here matches "${q.trim()}".` : 'Searching'}</p>}</div>
      {cur?.look && <div className="look scroll">{cur.look()}</div>}</div>
    <div className="end"><span className="grow cut">{r ? `Searched ${r.v.count.toLocaleString()} messages here. Nothing left this device.` : 'Search runs on this device. Type > to see only actions.'}</span><span><span className="kbd">↑ ↓</span> choose</span><span><span className="kbd">Enter</span> open</span></div>
  </div></div>
}
const days = (run: (d: string) => void) => ([['Today', 'today'], ['Yesterday', 'yesterday'], ...[7, 30, 90, 365].map(n => [`${n === 365 ? 'A year' : n + ' days'} ago`, new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)])] as string[][]).map(([l, d]) => ({ label: l, icon: 'calendar', run: () => run(d) }))
/** The message in its surroundings, beside the results. */
function Look({ id, conv, thread }: { id: string; conv: string; thread: string }) {
  const t = useTeam()
  const [v, set] = useState<Q<'messages'>['list']>([])
  useEffect(() => { void (thread ? api('thread', { root: thread }).then(x => { const a = [x.root, ...x.replies], i = a.findIndex(m => m.id === id); return a.slice(Math.max(0, i - 2), i + 3) }) : api('messages', { conv, around: id, limit: 6 }).then(x => x.list)).then(set, () => {}) }, [id])
  return <div className="col g16">{v.map(m => <div key={m.id} style={{ opacity: m.id === id ? 1 : .6 }}><div className="row g8 small"><Avatar p={t.people.get(m.person)} k="s" /><span className="strong">{first(m.as || t.name(m.person))}</span><span className="meta">{whenLong(m.at)}</span></div><div style={{ paddingTop: 3, fontSize: 14, lineHeight: '20px' }}>{m.deleted ? <span className="muted">Deleted</span> : <Body text={m.text.slice(0, 900) || m.poll?.q || m.files.map(f => f.name).join(', ')} />}</div></div>)}</div>
}
