/** The screens that gather things from every conversation. */
import { useEffect, useRef, useState } from 'react'
import { act, day, ext, fileUrl, first, go, goConv, goMessage, length, openModal, plural, setUi, show, size, toast, useLive, useTick, useUi, when, whenLong, type FileState, type Message, type Q } from './lib.ts'
import { Avatar, ChanIcon, Dev, Empty, Icon, IconButton, menu, tip, useTeam, type Item, type Team } from './kit.tsx'
import { Composer, PickTime, soon } from './composer.tsx'
import { fileLine, isPic, Line, openFile, save } from './reader.tsx'
import { forward, Row } from './message.tsx'
import { InviteDialog, NewChannel, NewMessage } from './dialogs.tsx'
import { NewKit } from './settings.tsx'
import { onScreen, SidePanel, Thread, topOf } from './conversation.tsx'
import { plain } from './text.ts'

export const Head = ({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) => <header className="head"><h3>{title}</h3><span className="grow cut small muted">{sub}</span>{children}</header>
const place = (t: Team, conv: string) => { const c = t.channels.get(conv); return c?.kind === 'dm' ? t.title(c) : '#' + t.title(c) }
export const isTyping = () => { const e = document.activeElement as HTMLElement | null; return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) }

/** Stays until there is a recovery kit for the account key in use. */
const KitNote = () => {
  const t = useTeam()
  return t.s.kitOld ? <div className="note1 kitnote"><Icon n="key" s={18} /><span className="grow">A device was removed, so any recovery kit you saved before no longer works.</span><button className="btn" onClick={() => openModal(<NewKit />)}>Save a new one</button></div> : null
}

/** The first steps in a new workspace. Each one ticks itself off, and the list goes away when it is done or closed. */
function FirstSteps() {
  const t = useTeam(), key = 'steps:' + t.s.id, [shut, setShut] = useState(() => !!localStorage.getItem(key))
  const admin = t.me.role === 'owner' || t.me.role === 'admin', rooms = t.s.channels.filter(c => c.kind !== 'dm')
  const all: [string, string, string, boolean, () => void][] = [
    ...(t.s.canInvite ? [['user-plus', 'Invite your team', 'Make a link and send it to them yourself', t.s.people.length > 1, () => openModal(<InviteDialog />)] as [string, string, string, boolean, () => void]] : []),
    ['user', 'Add a photo and what you do', 'So people know who is talking', !!(t.me.photo || t.me.title), () => go(['settings', 'profile'])],
    ...(admin ? [['hash', 'Make a channel', 'One for each project, team or subject', rooms.length > 1, () => openModal(<NewChannel />)], ['server', 'Add an always-on device', 'It passes messages on when nobody is online together', t.s.keepers.length > 0, () => go(['settings', 'keeper'])]] as [string, string, string, boolean, () => void][] : []),
    ['key', 'Save your recovery kit', 'The only way back in if you lose every device', t.s.kit > 0, () => go(['settings', 'devices'])],
  ]
  const n = all.filter(x => x[3]).length
  if (shut || n === all.length) return null
  return <div className="steps"><div className="row g12"><h3 className="grow">Get started</h3><span className="small muted">{n} of {all.length} done</span><IconButton n="x" label="Close this list" onClick={() => { localStorage.setItem(key, '1'); setShut(true) }} /></div><div className="list1">{all.map(([ic, l, s, ok, run]) => <button key={l} className={'step ' + (ok ? 'ok' : '')} onClick={run}><Icon n={ok ? 'check' : ic} s={18} /><span className="grow"><span className="strong">{l}</span><span className="small muted" style={{ display: 'block' }}>{s}</span></span>{!ok && <Icon n="chevron-right" />}</button>)}</div>{admin && <p className="small muted">Coming from Slack? <button className="link small" onClick={() => go(['settings', 'data'])}>Bring your channels and messages</button>, read from an export file on this device.</p>}</div>
}

// --- catch up -----------------------------------------------------------------------------------------

type Entry = Q<'catchUp'>[number]
const WHY: Record<string, string> = { mention: 'Asked you', direct: 'Direct', reply: 'Reply', late: 'Arrived late', channel: 'New' }

export function CatchUp() {
  const t = useTeam(), v = useLive('catchUp', undefined, ['inbox', 'unread', 'marks', 'state'])
  const [cur, setCur] = useState(''), [open, setOpen] = useState(false), [cleared, setCleared] = useState(0)
  const panel = useUi(u => u.panel), modal = useUi(u => u.modal.length || u.menu || u.find.open)
  const i = Math.max(0, v?.findIndex(x => x.key === cur) ?? 0), e = v?.[i]
  const pos = useRef(0)
  pos.current = i
  const move = (n: number) => { const x = v?.[Math.max(0, Math.min(v.length - 1, i + n))]; if (x) setCur(x.key) }
  const next = () => { const x = v?.[i + 1] ?? v?.[i - 1]; setCur(x?.key ?? ''); setCleared(n => n + 1) }
  const done = async (x: Entry) => {
    next()
    if (x.ids.length) await act('done', { ids: x.ids })
    if (!x.thread) await act('markRead', { conv: x.conv, clear: true }); else await act('readThread', { root: x.thread })
    if (x.why === 'channel') toast('Marked as read')
  }
  const keep = (x: Entry) => { void act('keep', { msg: x.last.id }); toast('Saved for later'); void done(x) }
  const remind = (x: Entry, el: Element) => menu({ el, up: true }, [{ title: 'Remind me' }, ...soon().map(([l, at]): Item => ({ label: l, note: whenLong(at), icon: 'clock', run: () => { void act('keep', { msg: x.last.id, at }); toast(`Muster will remind you ${whenLong(at)}.`); void done(x) } })), { label: 'Another time', icon: 'calendar', run: () => openModal(<PickTime title="Remind me" yes="Set reminder" run={at => { void act('keep', { msg: x.last.id, at }); void done(x) }} />) }])
  const mute = (x: Entry) => { void act('mute', { conv: x.conv, level: 'none' }); toast(`${place(t, x.conv)} is quiet now`, { undo: () => void act('mute', { conv: x.conv, level: 'mentions' }) }); void done(x) }
  useEffect(() => {
    const f = (k: KeyboardEvent) => {
      if (isTyping() || modal || k.ctrlKey || k.metaKey || k.altKey || !e || document.querySelector('.msg:hover')) return
      const run: Record<string, () => void> = { e: () => done(e), s: () => keep(e), m: () => mute(e), j: () => move(1), k: () => move(-1), arrowdown: () => move(1), arrowup: () => move(-1), h: () => remind(e, document.querySelector('[data-remind]')!), r: () => (document.querySelector('.cu .tiptap') as HTMLElement | null)?.focus(), enter: () => goMessage(e.last), o: () => goMessage(e.last) }
      const g = run[k.key.toLowerCase()]
      if (g) { k.preventDefault(); g() }
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  })
  if (!v) return null
  const total = v.reduce((n, x) => n + x.count, 0)
  if (!e) return <><div className="view"><Head title="Catch up" /><KitNote /><Empty icon="check" title="You are caught up"><p>{cleared ? `${plural(cleared, 'thing')} dealt with. ` : ''}New mentions, replies and messages appear here, most pressing first.</p>{t.s.channels.length > 0 && <button className="btn" onClick={() => goConv([...t.s.channels].sort((a, b) => b.last - a.last)[0].id)}>Go to {place(t, [...t.s.channels].sort((a, b) => b.last - a.last)[0].id)}</button>}</Empty><FirstSteps /></div>{panel && <SidePanel />}</>
  const c = t.channels.get(e.conv)
  return <><div className={'cu ' + (open ? 'open' : '')}>
    <div className="queue"><header className="head"><h3>Catch up</h3><span className="small muted grow">{v.length} left</span><div className="pbar" role="progressbar" aria-valuenow={cleared} aria-valuemax={cleared + v.length} {...tip(`${cleared} of ${cleared + v.length} done, ${total} new`)}><i style={{ width: cleared / (cleared + v.length) * 100 + '%' }} /></div></header>
      <KitNote /><div className="scroll" style={{ flex: 1 }} role="listbox" aria-label="Things to catch up on">{v.map((x, n) => { const ch = t.channels.get(x.conv); return <button key={x.key} role="option" aria-selected={n === i} className={'q ' + (n === i ? 'on' : '')} onClick={() => { setCur(x.key); setOpen(true) }}><Avatar p={x.last.as ? undefined : t.people.get(x.last.person)} name={x.last.as} /><span className="grow"><span className="row g8"><span className="grow cut"><span className="strong">{ch?.kind === 'dm' ? t.title(ch) : x.last.as || t.name(x.last.person)}</span>{ch?.kind !== 'dm' && <span className="muted" style={{ marginLeft: 8 }}>{t.title(ch)}</span>}</span><span className="meta">{when(x.at)}</span></span><span className="small muted two"><Line text={x.last.text || x.last.files[0]?.name || x.last.poll?.q || 'Sent something'} /></span><span className="row g6" style={{ marginTop: 5 }}><span className={'tag ' + (x.why !== 'channel' ? 'new' : '')}>{x.why === 'mention' && x.count > 1 ? plural(x.count, 'mention') : WHY[x.why]}</span>{x.thread && <span className="tag">Thread</span>}{x.count > 1 && x.why !== 'mention' && <span className="tag">{x.count}</span>}</span></span></button> })}</div></div>
    <div className="view">
      <header className="head"><button className="ib big" style={{ display: innerWidth < 861 ? 'grid' : 'none' }} {...tip('Back')} onClick={() => setOpen(false)}><Icon n="arrow-left" /></button>{c && <ChanIcon c={c} s={18} />}<h3 className="cut">{t.title(c)}</h3><span className="grow small muted">{e.thread ? 'In a thread' : ''}</span><button className="btn" {...tip('Open it', 'O')} onClick={() => goMessage(e.last)}>{c?.kind === 'dm' ? 'Open conversation' : 'Open in channel'}<Icon n="arrow-right" /></button></header>
      {e.thread ? <Thread key={e.key} root={e.thread} at={e.last.id} bare /> : <Reader key={e.key} e={e} />}
      <div className="keys"><button className="go" onClick={() => done(e)}>Done<span className="kbd">E</span></button><button onClick={() => (document.querySelector('.cu .tiptap') as HTMLElement | null)?.focus()}>Reply<span className="kbd">R</span></button><button onClick={() => keep(e)}>Save<span className="kbd">S</span></button><button data-remind onClick={x => remind(e, x.currentTarget)}>Remind me<span className="kbd">H</span></button><button onClick={() => mute(e)}>Mute<span className="kbd">M</span></button><span className="grow" /><button className="facts" disabled={i === 0} onClick={() => move(-1)} aria-label="Previous"><Icon n="chevron-up" /><span className="kbd">K</span></button><button className="facts" disabled={i >= v.length - 1} onClick={() => move(1)} aria-label="Next"><Icon n="chevron-down" /><span className="kbd">J</span></button></div>
    </div></div>{panel && <SidePanel />}</>
}
function Reader({ e }: { e: Entry }) {
  const t = useTeam(), c = t.channels.get(e.conv)
  const v = useLive('messages', { conv: e.conv, limit: Math.min(60, e.count + 8), around: e.why === 'channel' ? undefined : e.last.id }, ['conv:' + e.conv, 'reach:' + e.conv, 'marks', 'files'])
  const box = useRef<HTMLDivElement>(null), once = useRef(false)
  useEffect(() => {
    if (!v || !box.current) return
    for (const m of v.list) onScreen.set(m.id, m)
    if (once.current) return
    once.current = true
    const m = box.current.querySelector<HTMLElement>('#m-' + CSS.escape(e.why === 'channel' ? v.firstNew || e.last.id : e.last.id))
    if (m) box.current.scrollTop = topOf(m, box.current) - box.current.clientHeight / 3
  }, [v])
  const ids = new Set(e.ids)
  return <><div className="scroll" ref={box} style={{ flex: 1, padding: '12px 0', position: 'relative' }}>{v?.list.map((m, i) => { const p = v.list[i - 1], same = p && new Date(p.disp).toDateString() === new Date(m.disp).toDateString(); return <div key={m.id}>{!same && <div className="rule"><span className="small muted">{day(m.disp)}</span></div>}{m.id === v.firstNew && e.why === 'channel' && <div className="rule new">New</div>}<Row m={m} hit={ids.has(m.id)} follow={same && p.person === m.person && !p.sys && m.at - p.at < 300_000 && ids.has(m.id) === ids.has(p.id)} last={m.id === v.list.findLast(x => x.person === t.s.me)?.id} /></div> })}</div>
    {c && !c.archived && <div className="area"><Composer key={e.conv} conv={e.conv} c={c} place={`Reply in ${place(t, e.conv)}`} focus={false} slim /></div>}</>
}

// --- threads, later, drafts -----------------------------------------------------------------------------

export function Threads() {
  const t = useTeam(), v = useLive('threads', undefined, ['inbox', 'unread', 'marks', 'files']), panel = useUi(u => u.panel)
  useEffect(() => { for (const x of v ?? []) for (const m of [x.root, ...x.last]) onScreen.set(m.id, m) }, [v])
  return <><div className="view"><Head title="Threads" sub="Ones you started or replied to" />{v && !v.length ? <Empty icon="thread" title="No threads yet"><p>Reply to a message in a thread to keep a side topic out of the channel. Point at a message and press T.</p></Empty> :
    <div className="page scroll">{v?.map(x => <section key={x.root.id} className="list1" style={{ flex: 'none' }}><div className="row g8" style={{ padding: '8px 14px 8px 20px' }}><button className="strong" onClick={() => goMessage({ ...x.root, thread: '' })}>{place(t, x.root.conv)}</button>{x.unread > 0 && <span className="badge">{x.unread}</span>}<span className="grow" /><button className="link" onClick={() => show({ k: 'thread', root: x.root.id })}>Open thread</button></div>
      <div style={{ padding: '6px 0' }}><Row m={x.root} inThread />{x.root.replies > x.last.length && <button className="link" style={{ padding: '4px 20px 4px 68px' }} onClick={() => show({ k: 'thread', root: x.root.id })}>{plural(x.root.replies - x.last.length, 'earlier reply', 'earlier replies')}</button>}{x.last.map(m => <Row key={m.id} m={m} inThread />)}</div>
      <button className="muted" style={{ width: '100%', padding: '10px 20px' }} onClick={() => show({ k: 'thread', root: x.root.id })}>Reply</button></section>)}</div>}</div>{panel && <SidePanel />}</>
}

export function Later() {
  const v = useLive('later', undefined, ['marks', 'files', 'state']), panel = useUi(u => u.panel)
  const [tab, setTab] = useState<'open' | 'done'>('open')
  useTick(30_000)
  const now = Date.now(), list = (v ?? []).filter(x => (tab === 'done') === x.done)
  const due = list.filter(x => x.at && x.at <= now), soonest = list.filter(x => x.at > now).sort((a, b) => a.at - b.at), rest = list.filter(x => !x.at)
  useEffect(() => { for (const x of v ?? []) if (x.message) onScreen.set(x.message.id, x.message) }, [v])
  const item = (x: NonNullable<typeof v>[number]) => {
    const key = x.message ? { msg: x.id } : { msg: x.id, text: x.text }
    return <div key={x.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ padding: '16px 0 0 16px' }}><input type="checkbox" aria-label="Done" checked={x.done} onChange={() => { void act('keep', { ...key, at: x.at || undefined, done: !x.done }); if (!x.done) toast('Done', { undo: () => void act('keep', { ...key, at: x.at || undefined, done: false }) }) }} /></div>
      <div className="grow">{x.message ? <Row m={x.message} place inThread /> : <div style={{ padding: '14px 16px' }}><div>{x.text}</div><div className="small muted">Reminder{x.at ? ' for ' + whenLong(x.at) : ''}</div></div>}</div>
      <div className="row g2" style={{ padding: 10 }}><IconButton n="clock" label="Remind me" onClick={e => menu({ el: e.currentTarget, end: true }, [...soon().map(([l, at]): Item => ({ label: l, note: whenLong(at), icon: 'clock', run: () => act('keep', { ...key, at }) })), { label: 'Another time', icon: 'calendar', run: () => openModal(<PickTime title="Remind me" yes="Set reminder" run={at => act('keep', { ...key, at })} />) }])} /><IconButton n="x" label="Remove" onClick={() => act('keep', { ...key, off: true })} /></div></div>
  }
  const group = (l: string, a: typeof list) => !!a.length && <section className="col g8"><div className="label muted">{l}</div><div className="list1">{a.map(item)}</div></section>
  return <><div className="view"><Head title="Later" sub="Saved messages and reminders, only for you"><div className="seg"><button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>To do</button><button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Done</button></div></Head>
    {v && !list.length ? <Empty icon="bookmark" title={tab === 'done' ? 'Nothing done yet' : 'Nothing saved'}><p>Point at a message and press S to save it, or H to be reminded. In any message box, type /remind 20m and what to remember.</p></Empty> : <div className="page scroll">{group('Due now', due)}{group('Coming up', soonest)}{group(tab === 'done' ? 'Done' : 'Saved', rest)}</div>}</div>{panel && <SidePanel />}</>
}

export function Drafts({ tab }: { tab: string }) {
  const t = useTeam(), v = useLive('drafts', undefined, ['drafts'])
  const row = (key: string, conv: string, text: string, files: number, at: string, run: () => void, extra: React.ReactNode, why = '') => <div key={key} className="row g12" style={{ padding: '10px 10px 10px 16px' }}><button className="grow row g12" onClick={run} style={{ minWidth: 0 }}>{t.channels.get(conv) && <ChanIcon c={t.channels.get(conv)!} s={20} />}<span className="grow"><span className="row g8"><span className="strong cut">{t.title(t.channels.get(conv))}</span></span><span className="small muted cut" style={{ display: 'block' }}>{plain(text) || plural(files, 'file')}</span>{why && <span className="err">{why}</span>}</span><span className="meta">{at}</span></button>{extra}</div>
  const list = tab === 'scheduled' ? v?.scheduled : v?.drafts
  return <div className="view"><Head title="Drafts and scheduled" /><nav className="tabrow">{([['', 'Drafts', v?.drafts.length], ['scheduled', 'Scheduled', v?.scheduled.length]] as const).map(([k, l, n]) => <button key={k} className={'t ' + (tab === k ? 'on' : '')} onClick={() => go(k ? ['drafts', k] : ['drafts'])}>{l}{!!n && <span className="meta">{n}</span>}</button>)}</nav>
    {v && !list?.length ? <Empty icon={tab ? 'clock' : 'edit'} title={tab ? 'Nothing scheduled' : 'No drafts'}><p>{tab ? 'Use the arrow beside Send to choose a time. This device has to be on then.' : 'Messages you start and do not send wait here.'}</p></Empty> : <div className="page scroll"><div className="list1">
      {tab === 'scheduled' ? v?.scheduled.map(s => row(s.id, s.conv, s.body.text, s.body.files?.length ?? 0, whenLong(s.at), () => {}, <IconButton n="more" label="More" onClick={e => menu({ el: e.currentTarget, end: true }, [
        { label: 'Send now', icon: 'send', run: async () => { const b = await act('unschedule', { id: s.id }); if (b) { await act('send', { ...b, conv: s.conv }); toast('Sent') } } },
        { label: 'Change the time', icon: 'clock', run: () => openModal(<PickTime title="Send later" yes="Schedule" run={async at => { const b = await act('unschedule', { id: s.id }); if (b) await act('schedule', { ...b, conv: s.conv, at }) }} />) },
        { label: 'Edit as a draft', icon: 'edit', run: async () => { const b = await act('unschedule', { id: s.id }); if (b) { await act('setDraft', { conv: s.conv, thread: s.thread, body: b }); goConv(s.conv) } } },
        { label: 'Delete', icon: 'trash', bad: true, run: () => act('unschedule', { id: s.id }) }])} />, s.why))
        : v?.drafts.map(d => row(d.conv + d.thread, d.conv, d.body.text, d.body.files?.length ?? 0, when(d.at), () => { goConv(d.conv); if (d.thread) show({ k: 'thread', root: d.thread }) }, <IconButton n="trash" label="Delete draft" onClick={() => { void act('setDraft', { conv: d.conv, thread: d.thread, body: null }); toast('Draft deleted', { undo: () => void act('setDraft', { conv: d.conv, thread: d.thread, body: d.body }) }) }} />))}
    </div></div>}</div>
}

// --- people, direct messages ----------------------------------------------------------------------------------

export function People() {
  const t = useTeam(), panel = useUi(u => u.panel)
  const [q, setQ] = useState(''), [left, setLeft] = useState(false)
  const all = t.s.people.filter(p => p.active !== left && (p.name + p.title).toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  return <><div className="view"><Head title="People" sub={`${t.s.people.filter(p => p.active && p.online).length} of ${t.s.people.filter(p => p.active).length} online`}>{t.s.canInvite && <button className="btn go" onClick={() => openModal(<InviteDialog />)}><Icon n="user-plus" />Invite people</button>}</Head>
    <div className="page scroll"><div className="row g12"><input autoFocus className="grow" value={q} placeholder="Find someone by name or job" aria-label="Find someone" onChange={e => setQ(e.target.value)} style={{ maxWidth: 420 }} />{t.s.people.some(p => !p.active) && <div className="seg"><button className={!left ? 'on' : ''} onClick={() => setLeft(false)}>Here</button><button className={left ? 'on' : ''} onClick={() => setLeft(true)}>Left</button></div>}</div>
      <div className="tiles">{all.map(p => <button key={p.id} className="tile" onClick={() => show({ k: 'person', id: p.id })}><div className="row g12" style={{ padding: 14 }}><Avatar p={p} k="l" dot /><span className="grow"><span className="strong cut" style={{ display: 'block' }}>{p.name}{p.me ? ' (you)' : ''}</span><span className="small muted cut" style={{ display: 'block' }}>{p.title || (p.bot ? 'App' : p.role[0].toUpperCase() + p.role.slice(1))}</span></span></div><div style={{ borderTop: '1px solid var(--line)' }}><span className="small muted cut">{p.status ? `${p.emoji.startsWith(':') ? '' : p.emoji} ${p.status}` : p.online ? p.away ? 'Away from the keyboard' : 'Online now' : p.seen ? 'Last seen ' + whenLong(p.seen) : 'Not seen yet'}</span></div></button>)}</div>
      {!all.length && <p className="muted">Nobody matches "{q}".</p>}</div></div>{panel && <SidePanel />}</>
}
export function Directs() {
  const t = useTeam(), list = t.s.channels.filter(c => c.kind === 'dm').sort((a, b) => b.last - a.last)
  return <div className="view"><Head title="Direct messages"><button className="btn go" onClick={() => openModal(<NewMessage />)}><Icon n="edit" />New message</button></Head>{!list.length ? <Empty icon="chats" title="No direct messages yet"><p>Write to one person, or up to eight. Only the people in it hold a copy.</p></Empty> : <div className="page scroll"><div className="list1">{list.map(c => <DirectRow key={c.id} id={c.id} />)}</div></div>}</div>
}
function DirectRow({ id }: { id: string }) {
  const t = useTeam(), c = t.channels.get(id)!, m = useLive('messages', { conv: id, limit: 1 }, ['conv:' + id])?.list[0], p = t.others(c)[0] ?? t.me
  return <button className="row g12" style={{ padding: '10px 16px', width: '100%' }} onClick={() => goConv(id)}><Avatar p={p} dot /><span className="grow"><span className={'cut ' + (c.count ? 'strong' : '')} style={{ display: 'block' }}>{t.title(c)}</span><span className="small muted cut" style={{ display: 'block' }}>{m ? <>{m.person === t.s.me ? 'You: ' : ''}{m.sys ? 'Huddle' : <Line text={m.text || m.files[0]?.name || m.poll?.q || (m.deleted ? 'Deleted' : '')} />}</> : 'Nothing yet'}</span></span>{!!c.count && <span className="badge">{c.count}</span>}<span className="meta">{when(c.last)}</span></button>
}

// --- files -----------------------------------------------------------------------------------------------------

const KINDS: [string, string, (f: FileState) => boolean][] = [['all', 'Everything', () => true], ['pic', 'Images', f => f.mime.startsWith('image/')], ['pdf', 'PDF', f => f.mime === 'application/pdf'], ['doc', 'Documents', f => /\.(docx?|odt|rtf|txt|md|pages)$/i.test(f.name)], ['sheet', 'Sheets', f => /\.(xlsx?|ods|csv|numbers)$/i.test(f.name)], ['draw', 'Drawings', f => /\.(dwg|dxf|svg|skp|ai|fig|step|stp|ifc)$/i.test(f.name)], ['media', 'Audio and video', f => /^(audio|video)\//.test(f.mime)], ['only', 'Only held here', f => f.have && f.holders.length < 2 && !f.kept]]
export function FileGrid({ conv = '', head }: { conv?: string; head?: boolean }) {
  const t = useTeam(), panel = useUi(u => u.panel)
  const [q, setQ] = useState(''), [k, setK] = useState('all'), [sort, setSort] = useState('new'), [grid, setGrid] = useState(localStorage.getItem('files') !== 'list')
  const v = useLive('files', { conv, q }, ['files', 'state'])
  const cmp: Record<string, (a: any, b: any) => number> = { new: (a, b) => b.at - a.at, old: (a, b) => a.at - b.at, big: (a, b) => b.size - a.size, name: (a, b) => a.name.localeCompare(b.name) }
  const names: Record<string, string> = { new: 'Newest first', old: 'Oldest first', big: 'Largest first', name: 'By name' }
  const list = (v?.list ?? []).filter(KINDS.find(x => x[0] === k)![2]).sort(cmp[sort])
  const sel = panel?.k === 'file' ? panel.id : ''
  const view = (g: boolean) => { setGrid(g); localStorage.setItem('files', g ? 'grid' : 'list') }
  const open = (f: (typeof list)[number]) => (head ? show({ k: 'file', id: f.id }) : openFile(f, list))
  const find = <input value={q} placeholder="Find a file by name" aria-label="Find a file" style={{ height: 34, width: 200, fontSize: 13 }} onChange={e => setQ(e.target.value)} />
  const body = <>
    <div className="row g8 wrap">{!head && find}{KINDS.filter(x => x[0] === 'all' || x[0] === k || v?.list.some(x[2])).map(([id, l]) => <button key={id} className={'chip ' + (k === id ? 'on' : '')} onClick={() => setK(id)}>{l}</button>)}<span className="grow" /><button className="chip" onClick={e => menu({ el: e.currentTarget, end: true }, Object.entries(names).map(([id, l]) => ({ label: l, on: sort === id, run: () => setSort(id) })))}>{names[sort]}<Icon n="chevron-down" s={12} /></button><div className="row"><IconButton n="grid" label="As pictures" on={grid} onClick={() => view(true)} /><IconButton n="list" label="As a list" on={!grid} onClick={() => view(false)} /></div></div>
    {v && !list.length ? <Empty icon="folder" title={q || k !== 'all' ? 'No files match' : 'No files yet'}><p>{q || k !== 'all' ? 'Try another name or kind.' : 'Drop a file on any conversation. It goes straight to the people in it.'}</p></Empty> : grid ?
      <div className="tiles">{list.map(f => <button key={f.id} className={'tile ' + (sel === f.id ? 'on' : '')} onClick={() => open(f)} onDoubleClick={() => openFile(f, list)}>{f.thumb || (isPic(f) && f.have) ? <img className={'pic ' + (isPic(f) ? '' : 'doc')} loading="lazy" src={isPic(f) && f.have ? fileUrl(f) : f.thumb} alt="" /> : f.wave?.length ? <span className="pic snd"><span className="play"><Icon n="play-fill" s={14} /></span>{f.wave.map((v, i) => <i key={i} style={{ height: Math.max(6, v * .62) + '%' }} />)}</span> : <span className="pic"><span className="ext">{ext(f.name)}</span></span>}<div><span className="label cut">{f.name}</span><span className="small muted cut">{first(t.name(f.by))}, {place(t, f.conv)}</span><span className="row g8 meta">{f.have ? <>{size(f.size)}<span className="grow" />{f.holders.length || 1} of {f.of}</> : fileLine(f)}</span></div></button>)}</div> :
      <div className="list1">{list.map(f => <button key={f.id} className="row g12" style={{ width: '100%', padding: '8px 14px', background: sel === f.id ? 'var(--sunken)' : undefined }} onClick={() => open(f)} onDoubleClick={() => openFile(f, list)}>{f.thumb ? <img src={f.thumb} alt="" width={36} height={36} style={{ objectFit: 'cover' }} /> : <span className="av" style={{ background: 'var(--hover)', color: 'var(--ink-3)', fontSize: 10 }}>{ext(f.name)}</span>}<span className="grow cut strong">{f.name}</span><span className="small muted cut facts" style={{ width: 200 }}>{first(t.name(f.by))}, {place(t, f.conv)}</span><span className="meta" style={{ width: 70, textAlign: 'right' }}>{size(f.size)}</span><span className="meta" style={{ width: 56, textAlign: 'right' }}>{f.have ? `${f.holders.length || 1} of ${f.of}` : 'Away'}</span><span className="meta facts" style={{ width: 80, textAlign: 'right' }}>{when(f.at)}</span></button>)}</div>}</>
  if (!head) return body
  const cur = v?.list.find(f => f.id === sel)
  return <><div className="view"><Head title="Files" sub={v ? `${size(v.bytes)} on this device` : ''}>{find}<button className="btn go" onClick={() => openModal(<NewMessage />)}><Icon n="upload" />Send a file</button></Head><div className="page scroll">{body}</div></div>
    {cur ? <aside className="panel" style={{ '--panel': '340px' } as React.CSSProperties}><header className="head" style={{ paddingLeft: 16 }}><h3 className="grow cut">{cur.name}</h3><IconButton n="x" label="Close" big onClick={() => show(null)} /></header><div className="scroll prof" style={{ flex: 1 }}>
      <button style={{ border: '1px solid var(--line)' }} onClick={() => openFile(cur, list)} aria-label={'Open ' + cur.name}>{cur.thumb || (isPic(cur) && cur.have) ? <img src={isPic(cur) && cur.have ? fileUrl(cur) : cur.thumb} alt="" style={{ width: '100%', maxHeight: 260, objectFit: 'contain', background: 'var(--sunken)' }} /> : <span className="tile" style={{ border: 0 }}><span className="pic" style={{ display: 'grid' }}>{ext(cur.name)}</span></span>}</button>
      <div className="row g8 wrap"><button className="btn go" onClick={() => (cur.have ? save(cur) : act('fetchFile', { id: cur.id }))}><Icon n="download" />{cur.have ? 'Save a copy' : 'Get it'}</button><button className="btn" onClick={() => goConv(cur.conv, cur.msg)}>Go to message</button></div>
      <div className="col g8 small"><div className="row"><span className="muted grow">Sent by</span>{t.name(cur.by)}</div><div className="row"><span className="muted grow">In</span><button className="link" onClick={() => goConv(cur.conv)}>{place(t, cur.conv)}</button></div><div className="row"><span className="muted grow">When</span>{whenLong(cur.at)}</div><div className="row"><span className="muted grow">Size</span>{size(cur.size)}{cur.w ? `, ${cur.w} by ${cur.h}` : ''}{cur.secs ? `, ${length(cur.secs)}` : ''}</div></div>
      <hr /><div className="label">Who has it</div><div className="col g8">{(cur.holders.length ? cur.holders : [t.s.me]).map(p => <div className="row g8 small" key={p}><Avatar p={t.people.get(p)} k="s" dot />{t.name(p)}{p === t.s.me ? ' (you)' : ''}</div>)}{cur.kept && <div className="row g8 small"><Dev kind="keeper" k="s" />Always-on device</div>}</div>
      {cur.have && cur.holders.length < 2 && !cur.kept && cur.of > 1 && <div className="small muted">Only this device has it. Keep it on until someone else has fetched it.</div>}
    </div></aside> : panel && <SidePanel />}</>
}

// --- looking at one file --------------------------------------------------------------------------------------------

export function Viewer() {
  const v = useUi(u => u.view)
  const [zoom, setZoom] = useState(false), [text, setText] = useState<string | null>(null)
  const live = useLive('files', {}, ['files'], !v)
  const f = v && (live?.list.find(x => x.id === v.files[v.i].id) ?? v.files[v.i])
  const isText = !!f && (/^text\//.test(f.mime) || /\.(md|txt|csv|json|ts|tsx|js|py|go|rs|c|h|cpp|java|sh|ya?ml|toml|css|html|sql|log)$/i.test(f.name)) && f.size < 2e6
  const step = (d: number) => { if (v) { setZoom(false); setUi({ view: { ...v, i: (v.i + d + v.files.length) % v.files.length } }) } }
  useEffect(() => { setText(null); if (f?.have && isText) void fetch(fileUrl(f, true)).then(r => r.text()).then(setText) }, [f?.id, f?.have])
  useEffect(() => {
    if (!v) return
    const g = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setUi({ view: null }) } if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1) }
    window.addEventListener('keydown', g, true)
    return () => window.removeEventListener('keydown', g, true)
  })
  if (!v || !f) return null
  const wait = <div className="col g12" style={{ alignItems: 'center' }}>{f.thumb && <img src={f.thumb} alt="" />}<span>{fileLine(f)}</span>{!f.have && !f.progress && <button className="btn go" onClick={() => act('fetchFile', { id: f.id })}><Icon n="download" />Get it</button>}</div>
  return <div className="box2" role="dialog" aria-label={f.name}><header><span className="grow cut strong">{f.name}</span><span className="meta" >{v.files.length > 1 ? `${v.i + 1} of ${v.files.length}` : size(f.size)}</span>{v.msg && <IconButton n="forward" label="Forward" big onClick={() => { setUi({ view: null }); forward(v.msg as Message) }} />}<IconButton n="download" label="Save a copy" big onClick={() => save(f)} /><IconButton n="x" label="Close" k="Esc" big onClick={() => setUi({ view: null })} /></header>
    <div className="in">{!f.have ? wait : isPic(f) ? <img className={zoom ? 'zoom' : ''} src={fileUrl(f)} alt={f.name} onClick={() => setZoom(!zoom)} /> : f.mime === 'application/pdf' ? <iframe title={f.name} src={fileUrl(f)} /> : f.mime.startsWith('video/') ? <video controls autoPlay src={fileUrl(f)} style={{ maxWidth: '100%', maxHeight: '100%' }} /> : f.mime.startsWith('audio/') ? <audio controls src={fileUrl(f)} /> : isText ? <pre className="scroll">{text ?? 'Opening'}</pre> : <div className="col g12" style={{ alignItems: 'center' }}><span className="av xl" style={{ background: 'var(--f-raised)', fontSize: 22 }}>{ext(f.name)}</span><span>Muster cannot show this kind of file.</span><button className="btn go" onClick={() => save(f)}><Icon n="download" />Save a copy</button></div>}
      {v.files.length > 1 && <><button className="side2" style={{ left: 16 }} aria-label="Previous" onClick={() => step(-1)}><Icon n="chevron-left" s={22} /></button><button className="side2" style={{ right: 16 }} aria-label="Next" onClick={() => step(1)}><Icon n="chevron-right" s={22} /></button></>}</div></div>
}
