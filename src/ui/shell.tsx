/** The frame around everything: top bar, rail, sidebar, and the keys that work everywhere. */
import logo from './logo.svg'
import { useEffect, useMemo, useRef, useState } from 'react'
import { act, api, closeModal, combo, first, go, goConv, hub, onPush, openModal, openSpace, plural, setUi, show, toast, ui, useHub, useLive, useTick, useUi, when, whenLong, type Channel } from './lib.ts'
import { Avatar, ChanIcon, Dialog, Emoji, Grab, Icon, IconButton, menu, Safe, tip, useTeam } from './kit.tsx'
import { channelMenu, InviteDialog, NewChannel, NewMessage, StatusDialog } from './dialogs.tsx'
import { CatchUp, Directs, Drafts, FileGrid, isTyping, Later, People, Threads, Viewer } from './pages.tsx'
import { Conversation, onScreen } from './conversation.tsx'
import { NotePage } from './notes.tsx'
import { Settings } from './settings.tsx'
import { Search } from './search.tsx'
import { CallView, Dock, Incoming } from './callview.tsx'
import { startCall, toggleMic, useCall } from './call.ts'
import { messageKey } from './message.tsx'
import { AddSpace } from './start.tsx'

const isNew = (c: Channel) => (c.kind === 'dm' ? c.count > 0 || c.mentions > 0 : c.mute === 'none' ? c.mentions > 0 : c.count > 0 || c.mentions > 0)

export function Shell() {
  const t = useTeam(), route = useUi(u => u.route), noside = useUi(u => u.noside), big = useUi(u => !!u.call?.big)
  useKeys()
  useEffect(() => {
    const f = () => void api('active', { on: document.hasFocus() }).catch(() => {})
    let idle = 0
    const poke = () => { clearTimeout(idle); idle = window.setTimeout(() => void api('active', { on: false }).catch(() => {}), 600_000) }
    f(); poke()
    window.addEventListener('focus', f); window.addEventListener('blur', f); window.addEventListener('pointermove', poke); window.addEventListener('keydown', poke)
    return () => { clearTimeout(idle); window.removeEventListener('focus', f); window.removeEventListener('blur', f); window.removeEventListener('pointermove', poke); window.removeEventListener('keydown', poke) }
  }, [])
  const [k, a = '', b = '', x = ''] = route
  const view = k === 'c' ? <Conversation conv={a} tab={b} at={x} /> : k === 'threads' ? <Threads /> : k === 'dms' ? <Directs /> : k === 'files' ? <FileGrid head /> : k === 'notes' ? <NotePage id={a} /> : k === 'later' ? <Later /> : k === 'people' ? <People /> : k === 'drafts' ? <Drafts tab={a} /> : k === 'settings' ? <Settings tab={a || 'profile'} /> : <CatchUp />
  return <div className={`app ${noside ? 'noside showside' : ''}`}>
    <Top /><Rail /><Side />
    <main className="main" style={{ position: 'relative' }}><Safe k={route.join()}>{view}</Safe>{big && <CallView />}</main>
    <Search /><Viewer /><Incoming key={t.s.id} />
  </div>
}

// --- top bar --------------------------------------------------------------------------------------------------

function Top() {
  const t = useTeam(), link = useUi(u => u.link)
  useTick(30_000)
  const people = t.s.people.filter(p => p.active && !p.bot), on = people.filter(p => p.online).length
  const alone = !t.s.people.some(p => p.online && !p.me) && !t.s.keepers.some(k => k.online)
  const last = Math.max(0, ...people.filter(p => !p.me).map(p => p.seen), ...t.s.keepers.map(k => k.last))
  const net = !link ? 'Muster has stopped' : people.length < 2 && !t.s.keepers.length ? 'Just you so far' : alone ? navigator.onLine ? last ? `Nobody here since ${when(last)}` : 'Nobody else online' : 'You are offline' : `${on} of ${people.length} online`
  return <header className="top">
    <div className="row g2"><IconButton n="panel" label="Show or hide the sidebar" k={combo('Ctrl Shift D')} onClick={() => setUi({ noside: !ui.noside })} /><IconButton n="arrow-left" label="Back" k={combo('Alt ←')} onClick={() => history.back()} /><IconButton n="arrow-right" label="Forward" k={combo('Alt →')} onClick={() => history.forward()} /><Recent /></div>
    <button className="find" onClick={() => setUi({ find: { open: true, q: '' } })}><Icon n="search" s={14} /><span className="grow cut" style={{ textAlign: 'left' }}>Search {t.s.name}, or type a command</span><span className="meta">{combo('Ctrl K')}</span></button>
    <button className={'net ' + (alone || !link ? 'off' : '')} onClick={() => go(['settings', 'network'])} {...tip('How you are connected')}><i /><span className="cut">{net}</span></button>
  </header>
}
function Recent() {
  const t = useTeam()
  return <IconButton n="clock" label="Recent places" onClick={e => { let r: string[] = []; try { r = JSON.parse(localStorage.getItem('recent:' + ui.ws) ?? '[]') } catch { /* none */ } menu({ el: e.currentTarget }, [{ title: 'Recent' }, ...r.flatMap(id => { const c = t.channels.get(id); return c ? [{ label: t.title(c), left: <ChanIcon c={c} />, run: () => goConv(id) }] : [] })]) }} />
}

const letters = (n: string) => { const w = n.trim().split(/\s+/); return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase() }

// --- rail ---------------------------------------------------------------------------------------------------------

function Rail() {
  const t = useTeam(), h = useHub(), k = useUi(u => u.route[0]), conv = useUi(u => u.route[1])
  const dm = k === 'c' && t.channels.get(conv)?.kind === 'dm'
  const dms = t.s.channels.filter(c => c.kind === 'dm').reduce((n, c) => n + c.count, 0)
  const item = (r: string, icon: string, label: string, on: boolean, n = 0, run = () => go([r])) => <button key={r} className={'item ' + (on ? 'on' : '')} aria-current={on} onClick={run}><span><Icon n={icon} s={18} />{n > 0 && <b>{n > 99 ? '99' : n}</b>}</span>{label}</button>
  const home = () => { const l = [...t.s.channels].filter(c => c.joined && !c.archived && c.kind !== 'dm').sort((a, b) => b.last - a.last)[0]; if (l) goConv(l.id); else go(['up']) }
  const spaces = h?.spaces.filter(s => s.mode !== 'removed') ?? []
  const status = (e: React.MouseEvent) => menu({ el: e.currentTarget }, [
    { label: t.me.name, left: <Avatar p={t.me} k="m" dot />, note: t.me.status || t.me.title, run: () => show({ k: 'person', id: t.s.me }) }, '-',
    { label: t.me.status ? 'Change status' : 'Set a status', icon: 'react', k: combo('Ctrl Shift Y'), run: () => openModal(<StatusDialog />) },
    (h?.settings.pausedUntil ?? 0) > Date.now() ? { label: 'Turn notifications on', icon: 'bell', note: `Paused until ${when(h!.settings.pausedUntil)}`, run: () => hub('settings', { pausedUntil: 0 }) } : { label: 'Pause notifications for an hour', icon: 'bell-off', run: () => { void hub('settings', { pausedUntil: Date.now() + 3_600_000 }); toast('Quiet for an hour') } },
    '-', { label: 'Settings', icon: 'settings', k: combo('Ctrl ,'), run: () => go(['settings', 'profile']) }, { label: 'Keyboard shortcuts', icon: 'grid', k: combo('Ctrl /'), run: () => openModal(<Keys />) },
  ])
  return <nav className="rail" aria-label="Places">
    {spaces.map(s => <button key={s.id} className={'space ' + (s.id === ui.ws ? '' : 'other')} {...tip(s.name)} onClick={() => s.id !== ui.ws && openSpace(s.id)}>{letters(s.name)}{s.id !== ui.ws && (s.mentions ? <b>{s.mentions}</b> : s.unread ? <b className="dot" /> : null)}</button>)}
    {item('home', 'home', 'Home', k === 'c' && !dm, 0, home)}{item('up', 'inbox', 'Inbox', k === 'up' || k === 'threads', t.s.inbox)}{item('dms', 'chats', 'DMs', k === 'dms' || dm, dms)}{item('files', 'folder', 'Files', k === 'files')}{item('notes', 'notes', 'Notes', k === 'notes')}{item('later', 'bookmark', 'Later', k === 'later', t.s.due)}{item('people', 'users', 'People', k === 'people')}
    <span className="grow" />
    <button className="item" {...tip('New')} onClick={e => menu({ el: e.currentTarget }, [{ label: 'Message', icon: 'edit', k: 'M', run: () => openModal(<NewMessage />) }, t.me.role !== 'guest' && { label: 'Channel', icon: 'hash', k: 'C', run: () => openModal(<NewChannel />) }, { label: 'Note', icon: 'notes', k: 'N', run: () => go(['notes']) }, { label: 'Invite people', icon: 'user-plus', k: 'I', run: () => openModal(<InviteDialog />) }, '-', { label: 'Add another workspace', icon: 'grid', run: () => openModal(<AddSpace />) }])}><span><Icon n="plus" s={18} /></span></button>
    <button className="item" style={{ paddingTop: 4 }} aria-label="You" onClick={status}><Avatar p={t.me} dot /></button>
  </nav>
}

// --- sidebar --------------------------------------------------------------------------------------------------------

const folds = () => { try { return JSON.parse(localStorage.getItem('folds:' + ui.ws) ?? '{}') as Record<string, boolean> } catch { return {} } }
function Side() {
  const t = useTeam(), route = useUi(u => u.route), call = useCall()
  const [shut, setShut] = useState(folds), [only, setOnly] = useState(false)
  const up = useLive('catchUp', undefined, ['inbox', 'unread', 'marks', 'state'])
  const here = route[0] === 'c' ? route[1] : ''
  useEffect(() => { if (here) { let r: string[] = []; try { r = JSON.parse(localStorage.getItem('recent:' + ui.ws) ?? '[]') } catch { /* none */ } localStorage.setItem('recent:' + ui.ws, JSON.stringify([here, ...r.filter(x => x !== here)].slice(0, 9))); if (innerWidth < 861) setUi({ noside: false }) } }, [here])
  const all = t.s.channels.filter(c => !c.archived && (c.joined || c.id === here || c.huddle.length > 0))
  const star = all.filter(c => c.star), chans = all.filter(c => !c.star && c.kind !== 'dm').sort((a, b) => a.name.localeCompare(b.name)), dms = all.filter(c => !c.star && c.kind === 'dm').sort((a, b) => b.last - a.last)
  star.sort((a, b) => Number(a.kind === 'dm') - Number(b.kind === 'dm') || t.title(a).localeCompare(t.title(b)))
  const fold = (k: string) => { const f = { ...shut, [k]: !shut[k] }; setShut(f); localStorage.setItem('folds:' + ui.ws, JSON.stringify(f)) }
  const row = (c: Channel) => {
    const n = isNew(c), on = here === c.id, others = t.others(c), p = others[0], live = c.huddle.length
    const drafted = t.s.drafted.includes(c.id) && !on
    return <button key={c.id} data-conv={c.id} className={`nav ${on ? 'on' : n ? 'bold' : ''} ${c.kind === 'dm' && p && !p.online && !n && !on ? 'off' : ''} ${c.mute === 'none' && !on ? 'off' : ''}`} aria-current={on} onClick={() => goConv(c.id)} onContextMenu={e => { e.preventDefault(); channelMenu({ x: e.clientX, y: e.clientY }, c, t.me) }}>
      {c.kind === 'dm' ? <Avatar p={p ?? t.me} k="s" dot /> : <span style={{ width: 20, display: 'grid', placeItems: 'center' }}><Icon n={c.kind === 'private' ? 'lock' : 'hash'} s={15} /></span>}
      <span className="cut grow">{t.title(c)}{c.kind === 'dm' && p?.emoji && others.length === 1 ? <span style={{ marginLeft: 6 }}><Emoji e={p.emoji} /></span> : null}</span>
      {live > 0 && <span className="live"><Icon n="headset" s={11} />{live}</span>}{drafted && <Icon n="edit" s={13} />}{c.mute === 'none' && !live && <Icon n="bell-off" s={13} />}
      {!on && (c.kind === 'dm' ? c.count : c.mentions) > 0 && <span className="badge">{c.kind === 'dm' ? c.count : c.mentions}</span>}</button>
  }
  const section = (k: string, l: string, list: Channel[], add?: () => void, addLabel = '') => {
    const shown = (shut[k] ? list.filter(c => isNew(c) || c.id === here) : only ? list.filter(c => isNew(c) || c.id === here) : list)
    if (!list.length && !add) return null
    return <section key={k}><div className="sec"><button aria-expanded={!shut[k]} onClick={() => fold(k)}><Icon n={shut[k] ? 'chevron-right' : 'chevron-down'} s={12} /><span className="cut">{l}</span></button>{add && <IconButton n="plus" label={addLabel} s={14} onClick={add} />}</div>{shown.map(row)}</section>
  }
  const total = up?.reduce((n, x) => n + x.count, 0) ?? 0, keeper = t.s.keepers[0]
  const waiting = t.s.people.filter(p => p.active && !p.online && !p.bot && !p.me).length, others = t.s.people.filter(p => p.active && !p.me && !p.bot)
  const lost = keeper && !keeper.online && !t.s.people.some(p => p.online && !p.me)
  return <aside className="side" aria-label="Conversations">
    <header><button className="row g8 grow" style={{ minWidth: 0 }} onClick={e => menu({ el: e.currentTarget }, [
      t.s.canInvite && { label: 'Invite people', icon: 'user-plus', run: () => openModal(<InviteDialog />) }, { label: 'Workspace settings', icon: 'settings', run: () => go(['settings', 'workspace']) }, { label: 'Browse channels', icon: 'hash', run: () => openModal(<Browse />) }, { label: 'People', icon: 'users', run: () => go(['people']) }, '-',
      { label: 'Always-on device', icon: 'server', run: () => go(['settings', 'keeper']) }, { label: 'Your devices', icon: 'laptop', run: () => go(['settings', 'devices']) }, { label: 'Import or export', icon: 'download', run: () => go(['settings', 'data']) }])}><h3 className="cut">{t.s.name}</h3><Icon n="chevron-down" s={14} /></button>
      <IconButton n="filter" label={only ? 'Show all conversations' : 'Show only unread'} big on={only} onClick={() => setOnly(!only)} /><IconButton n="edit" label="New message" k={combo('Ctrl Alt N')} big onClick={() => openModal(<NewMessage />)} /></header>
    <nav className="scroll">
      <button className={'cc ' + (route[0] === 'up' ? 'on' : '')} onClick={() => go(['up'])}><Icon n={total ? 'bolt' : 'check'} s={18} /><span className="grow"><span className="strong" style={{ display: 'block', fontSize: 14, lineHeight: '18px' }}>Catch up</span><span className="meta" style={{ display: 'block' }}>{total ? `${total} new in ${plural(up!.length, 'place')}` : 'Nothing new'}</span></span><span className="kbd">U</span></button>
      <button className={'nav ' + (route[0] === 'threads' ? 'on' : t.s.threads ? 'bold' : '')} onClick={() => go(['threads'])}><span style={{ width: 20, display: 'grid', placeItems: 'center' }}><Icon n="thread" /></span><span className="grow">Threads</span>{t.s.threads > 0 && route[0] !== 'threads' && <span className="badge">{t.s.threads}</span>}</button>
      <button className={'nav ' + (route[0] === 'drafts' ? 'on' : '')} onClick={() => go(['drafts'])}><span style={{ width: 20, display: 'grid', placeItems: 'center' }}><Icon n="edit" s={15} /></span><span className="grow">Drafts and scheduled</span>{t.s.drafts > 0 && <span className="meta" style={{ color: 'inherit' }}>{t.s.drafts}</span>}</button>
      {section('star', 'Starred', star)}
      {section('ch', 'Channels', chans, t.me.role === 'guest' ? undefined : () => openModal(<NewChannel />), 'New channel')}
      {t.me.role !== 'guest' && !only && !shut.ch && t.s.channels.some(c => c.kind === 'public' && !c.joined && !c.archived) && <button className="nav off" onClick={() => openModal(<Browse />)}><span style={{ width: 20, display: 'grid', placeItems: 'center' }}><Icon n="search" s={14} /></span>Find more channels</button>}
      {section('dm', 'Direct messages', dms, () => openModal(<NewMessage />), 'New message')}
      {others.length === 0 && t.s.canInvite && <button className="cc" style={{ marginTop: 12 }} onClick={() => openModal(<InviteDialog />)}><Icon n="user-plus" s={18} /><span className="grow"><span className="strong" style={{ display: 'block', fontSize: 14 }}>Invite your team</span><span className="small muted">You are the only one here</span></span></button>}
    </nav>
    {call && <Dock />}
    <button style={{ textAlign: 'left' }} onClick={() => go(['settings', 'keeper'])}><footer><Icon n="server" s={18} /><span className="grow small">{keeper ? <><span className="strong" style={{ display: 'block' }}>{keeper.name} is {keeper.online ? 'on' : 'out of reach'}</span><span className="muted">{lost && keeper.last ? `Last seen ${whenLong(keeper.last)}` : keeper.online ? waiting ? `Holds messages for ${plural(waiting, 'person', 'people')}` : 'Everyone is up to date' : 'Messages pass between people for now'}</span></> : <><span className="strong" style={{ display: 'block' }}>No always-on device</span><span className="muted">Add one for people in other time zones</span></>}</span></footer></button>
    <Grab name="side" min={220} max={420} from="left" />
  </aside>
}

export function Browse() {
  const t = useTeam()
  const [q, setQ] = useState(''), [arch, setArch] = useState(false)
  const list = t.s.channels.filter(c => c.kind !== 'dm' && c.archived === arch && (c.name + ' ' + c.topic).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.people.length - a.people.length || a.name.localeCompare(b.name))
  return <Dialog title="Channels" foot={t.me.role !== 'guest' && <button className="btn gold" onClick={() => { closeModal(); openModal(<NewChannel />) }}><Icon n="plus" />New channel</button>}><div className="row g8"><input autoFocus className="grow" value={q} placeholder="Find a channel" aria-label="Find a channel" onChange={e => setQ(e.target.value)} />{t.s.channels.some(c => c.archived) && <div className="seg" style={{ height: 40 }}><button style={{ height: 38 }} className={!arch ? 'on' : ''} onClick={() => setArch(false)}>Open</button><button style={{ height: 38 }} className={arch ? 'on' : ''} onClick={() => setArch(true)}>Archived</button></div>}</div>
    <div className="list1">{list.map(c => <div key={c.id} className="row g12" style={{ padding: '10px 12px' }}><button className="grow row g12" style={{ minWidth: 0 }} onClick={() => { closeModal(); goConv(c.id) }}><ChanIcon c={c} s={18} /><span className="grow"><span className="strong">{c.name}</span><span className="small muted cut" style={{ display: 'block' }}>{c.topic || plural(c.people.length, 'person', 'people')}</span></span></button>{c.kind === 'public' && <button className="btn" onClick={() => act('follow', { conv: c.id, on: !c.joined })}>{c.joined ? 'Following' : 'Follow'}</button>}</div>)}{!list.length && <div className="muted" style={{ padding: 14 }}>No channels match.</div>}</div></Dialog>
}

// --- keys ---------------------------------------------------------------------------------------------------------------

const KEYS: [string, [string, string][]][] = [
  ['Get around', [['Ctrl K', 'Search or run a command'], ['U', 'Catch up'], ['Alt ↑ or ↓', 'Next conversation'], ['Alt Shift ↑ or ↓', 'Next unread conversation'], ['Alt ← or →', 'Back and forward'], ['Ctrl 1 to 9', 'Change workspace'], ['Ctrl Shift D', 'Show or hide the sidebar'], ['Esc', 'Close, or mark as read']]],
  ['On a message under the pointer', [['R', 'React'], ['T', 'Reply in a thread'], ['E', 'Edit'], ['S', 'Save for later'], ['H', 'Remind me'], ['F', 'Forward'], ['P', 'Pin'], ['W', 'See who has it'], ['U', 'Mark unread from here'], ['Delete', 'Delete']]],
  ['Writing', [['Enter', 'Send'], ['Shift Enter', 'New line'], ['↑', 'Edit your last message'], ['Ctrl B, I, U', 'Bold, italic, link'], ['Ctrl Shift 7, 8, 9', 'Numbered list, list, checklist'], ['@  #  :  /', 'People, channels, emoji, commands']]],
  ['Everywhere', [['Ctrl Alt N', 'New message'], ['Ctrl Shift Y', 'Set a status'], ['Ctrl F', 'Search this conversation'], ['Ctrl Shift H', 'Start or join the huddle'], ['Ctrl Shift M', 'Mute or unmute in a huddle'], ['Ctrl ,', 'Settings']]],
]
export const Keys = () => <Dialog title="Keyboard shortcuts"><div className="col g20">{KEYS.map(([l, k]) => <section key={l} className="col g8"><div className="label muted">{l}</div>{k.map(([a, b]) => <div className="row g12" key={a}><span className="grow">{b}</span><span className="kbd">{combo(a)}</span></div>)}</section>)}</div></Dialog>

function useKeys() {
  const t = useTeam(), team = useRef(t)
  team.current = t
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const T = team.current, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), r = ui.route, conv = r[0] === 'c' ? r[1] : ''
      const run = (g: () => void) => { e.preventDefault(); g() }
      if (mod && k === 'k' && !e.shiftKey && !e.altKey) return run(() => setUi({ find: { open: !ui.find.open, q: '' } }))
      if (ui.modal.length || ui.menu || ui.find.open || ui.view) return
      if (mod && k === 'f' && !e.shiftKey && !e.altKey) { const c = T.channels.get(conv); return run(() => setUi({ find: { open: true, q: c && c.kind !== 'dm' ? `in:${c.name} ` : '' } })) }
      if (mod && k === '/') return run(() => openModal(<Keys />))
      if (mod && k === ',') return run(() => go(['settings', 'profile']))
      if (mod && e.altKey && k === 'n') return run(() => openModal(<NewMessage />))
      if (mod && e.shiftKey && k === 'y') return run(() => openModal(<StatusDialog />))
      if (mod && e.shiftKey && k === 'd') return run(() => setUi({ noside: !ui.noside }))
      if (mod && e.shiftKey && k === 'm') return run(() => void toggleMic())
      if (mod && e.shiftKey && k === 'h' && conv) return run(() => void startCall(conv))
      if (mod && !e.altKey && !e.shiftKey && /^[1-9]$/.test(k)) { const b = document.querySelectorAll<HTMLElement>('.rail .space')[Number(k) - 1]; if (b) return run(() => b.click()) }
      if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const rows = [...document.querySelectorAll<HTMLElement>('.side [data-conv]')], d = e.key === 'ArrowDown' ? 1 : -1
        const list = e.shiftKey ? rows.filter(x => x.classList.contains('bold') || x.dataset.conv === conv) : rows
        const at = list.findIndex(x => x.dataset.conv === conv), next = list[(at + d + list.length) % list.length]
        if (next) return run(() => goConv(next.dataset.conv!))
      }
      if (mod || e.altKey) return
      if (e.key === 'Escape') {
        if (ui.call?.big) return run(() => setUi({ call: { ...ui.call!, big: false } }))
        if (isTyping()) return run(() => (document.activeElement as HTMLElement).blur())
        if (ui.panel) return run(() => { setUi({ held: '' }); show(null) })
        if (conv) return run(() => { void api('markRead', { conv, clear: true }) })
      }
      if (isTyping()) return
      if (messageKey(e, id => onScreen.get(id), T)) return
      if (k === 'u') return run(() => go(['up']))
      // Typing anywhere goes to the message box.
      if (e.key.length === 1 && k !== ' ' && (r[0] === 'c' && !r[2])) (document.querySelector('.main > .view .area .tiptap') as HTMLElement | null)?.focus()
    }
    const last = (e: Event) => { const d = (e as CustomEvent).detail; const m = [...onScreen.values()].filter(m => m.canEdit && !m.deleted && m.conv === d.conv && m.thread === d.thread && m.text).sort((a, b) => b.disp - a.disp)[0]; if (m) window.dispatchEvent(new CustomEvent('edit-msg', { detail: m.id })) }
    window.addEventListener('keydown', f)
    window.addEventListener('edit-last', last)
    return () => { window.removeEventListener('keydown', f); window.removeEventListener('edit-last', last) }
  }, [])
}

// --- notifications ----------------------------------------------------------------------------------------------------------

let ctx: AudioContext | null = null
/** Two short notes, made here so there is no sound file. */
export function chime() {
  try {
    ctx ??= new AudioContext()
    const t = ctx.currentTime
    for (const [f, d] of [[660, 0], [880, .09]]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.09, t + d + .012); g.gain.exponentialRampToValueAtTime(.0001, t + d + .22); o.connect(g).connect(ctx.destination); o.start(t + d); o.stop(t + d + .25) }
  } catch { /* no sound available */ }
}
const quiet = (q: { on: boolean; from: string; to: string }) => { if (!q.on) return false; const n = new Date().toTimeString().slice(0, 5); return q.from < q.to ? n >= q.from && n < q.to : n >= q.from || n < q.to }
export function useNotifications() {
  const h = useHub(), set = useRef(h)
  set.current = h
  const count = useMemo(() => h?.spaces.reduce((n, s) => n + s.mentions, 0) ?? 0, [h])
  useEffect(() => { document.title = (count ? `(${count}) ` : '') + 'Muster'; window.shell?.badge(count) }, [count])
  useEffect(() => onPush(async m => {
    if (m.e === 'removed') return toast('Someone removed you from this workspace.', { bad: true })
    if (m.e !== 'notify') return
    const s = set.current?.settings
    if (!s || s.pausedUntil > Date.now() || quiet(s.quiet)) return
    // In the desktop app the system knows best: a window hidden in the tray is not in front.
    const front = window.shell ? await window.shell.focused().catch(() => false) : document.hasFocus()
    const here = front && m.ws === ui.ws && ui.route[0] === 'c' && ui.route[1] === m.conv && !m.thread
    if (here && m.why !== 'reminder') return
    if (s.sound) chime()
    const title = m.why === 'reminder' ? 'Reminder' : m.channel ? `${first(m.name)} in #${m.channel}` : m.name, body = s.notifyText || m.why === 'reminder' ? String(m.text).slice(0, 200) : 'New message', tag = JSON.stringify([m.ws, m.conv, m.msg, m.thread])
    if (front) return toast(`${title}: ${body.slice(0, 80)}`, { action: 'Open', undo: () => openTag(tag) })
    if (window.shell) window.shell.notify({ title, body, tag, silent: true })
    else if (Notification.permission === 'granted') { const n = new Notification(title, { body, tag, silent: true, icon: logo }); n.onclick = () => { window.focus(); openTag(tag); n.close() } }
  }), [])
}
export function openTag(tag: string) {
  const [ws, conv, msg, thread] = JSON.parse(tag) as string[]
  if (ws !== ui.ws) openSpace(ws)
  if (!conv) return go(['later'])
  if (thread) go(['c', conv, '', thread], { k: 'thread', root: thread, at: msg }); else goConv(conv, msg)
}
