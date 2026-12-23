/** One message, and everything that can be done with it. */
import { memo, useEffect, useState } from 'react'
import { act, clock, closeModal, copy, day, exact, first, go, goMessage, list, openModal, plural, setUi, show, toast, useUi, when, whenLong, type Message } from './lib.ts'
import { Avatar, Confirm, Dialog, Emoji, Faces, Field, Icon, menu, Safe, tip, useTeam, type Item, type Team } from './kit.tsx'
import { emojiName, often, pickEmoji, react } from './emoji.tsx'
import { Attachments, Body } from './reader.tsx'
import { Composer, PickTime, soon } from './composer.tsx'
import { startCall } from './call.ts'
import { plain } from './text.ts'

// --- actions, shared by the toolbar, the menu and the keys -----------------------------------------

export const reply = (m: Message) => show({ k: 'thread', root: m.thread || m.id })
export function keep(m: Message) { const on = !(m.saved || m.remind); void act('keep', { msg: m.id, off: !on }); toast(on ? 'Saved for later' : 'No longer saved', { undo: () => void act('keep', { msg: m.id, off: on }) }) }
export const remindMenu = (at: Parameters<typeof menu>[0], id: string) => menu(at, [{ title: 'Remind me' }, ...soon().map(([l, t]): Item => ({ label: l, note: whenLong(t), icon: 'clock', run: () => { void act('keep', { msg: id, at: t }); toast(`Muster will remind you ${whenLong(t)}.`) } })), { label: 'Another time', icon: 'calendar', run: () => openModal(<PickTime title="Remind me" yes="Set reminder" run={t => { void act('keep', { msg: id, at: t }); toast(`Muster will remind you ${whenLong(t)}.`) }} />) }])
/** Marks unread from here, and tells the open list not to mark it read again straight away. */
function unreadHere(m: Message) { window.dispatchEvent(new CustomEvent('hold-unread', { detail: m })); void act('markUnread', { conv: m.conv, id: m.id }) }
const remove = (m: Message) => openModal(<Confirm title="Delete this message?" bad yes="Delete" text={<>Devices remove it as they hear about it. A device that stays offline keeps its copy until it is back, and someone may already have saved the text.</>} run={() => act('remove', { id: m.id })} />)
export const forward = (m: Message) => openModal(<ForwardDialog m={m} />)
async function toNote(m: Message) { const title = plain(m.text).slice(0, 60) || 'From a message'; const id = await act('createNote', { conv: m.conv, title }); if (id) { sessionStorage.setItem('note:' + id, m.text); go(['c', m.conv, 'notes', id]) } }

function messageMenu(at: Parameters<typeof menu>[0], m: Message, t: Team, edit: () => void, inThread?: boolean) {
  const dm = t.channels.get(m.conv)?.kind === 'dm'
  menu(at, [
    !inThread && { label: 'Reply in a thread', icon: 'reply', k: 'T', run: () => reply(m) },
    { label: m.saved || m.remind ? 'Remove from Later' : 'Save for later', icon: 'bookmark', k: 'S', run: () => keep(m) },
    { label: 'Remind me', icon: 'clock', k: 'H', run: () => setTimeout(() => remindMenu(at, m.id)) },
    { label: 'Forward', icon: 'forward', k: 'F', run: () => forward(m) },
    '-',
    !inThread && { label: 'Mark unread from here', icon: 'eye', k: 'U', run: () => { unreadHere(m) } },
    { label: m.pinned ? 'Unpin' : 'Pin to this ' + (dm ? 'conversation' : 'channel'), icon: 'pin', k: 'P', run: () => act('pin', { id: m.id, on: !m.pinned }) },
    m.text && { label: 'Copy text', icon: 'copy', k: 'C', run: () => copy(m.text) },
    m.text && { label: 'Start a note from this', icon: 'notes', k: 'N', run: () => toNote(m) },
    { label: 'Details and proof', icon: 'seal', k: 'W', run: () => show({ k: 'who', id: m.id }) },
    '-',
    m.canEdit && { label: 'Edit', icon: 'edit', k: 'E', run: edit },
    { label: 'Hide on my devices', icon: 'eye', run: () => { void act('hide', { id: m.id }); toast('Hidden on your devices only') } },
    m.canDelete && { label: 'Delete', icon: 'trash', k: 'Del', bad: true, run: () => remove(m) },
  ])
}

function ForwardDialog({ m }: { m: Message }) {
  const t = useTeam()
  const [q, setQ] = useState(''), [to, setTo] = useState(''), [text, setText] = useState('')
  const all = t.s.channels.filter(c => !c.archived && (c.joined || c.kind === 'dm') && t.title(c).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.last - a.last)
  const from = t.channels.get(m.conv)
  return <Dialog title="Forward message" foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn go" disabled={!to} onClick={async () => { if (await act('forward', { id: m.id, conv: to, text })) { closeModal(); toast('Forwarded', { action: 'Go there', undo: () => go(['c', to]) }) } }}>Forward</button></>}>
    <div className="fld"><span>To</span><input value={q} placeholder="Find a channel or person" onChange={e => setQ(e.target.value)} /><div className="opts scroll">{all.slice(0, 40).map(c => <button key={c.id} className={to === c.id ? 'on' : ''} onClick={() => setTo(c.id)}>{c.kind === 'dm' ? <Avatar p={t.others(c)[0] ?? t.me} k="m" /> : <Icon n={c.kind === 'private' ? 'lock' : 'hash'} />}<span className="grow cut">{t.title(c)}</span>{to === c.id && <Icon n="check" />}</button>)}</div></div>
    <Field label="Add a message"><textarea value={text} onChange={e => setText(e.target.value)} /></Field>
    <div className="fwd"><div className="label">{t.name(m.person)}</div><div className="small muted cut">{plain(m.text) || m.files[0]?.name || m.poll?.q}</div></div>
    {from?.kind !== 'public' && <div className="small muted">This copies a private message. The people there will see the words and files, but not where it came from.</div>}
  </Dialog>
}

// --- the row ------------------------------------------------------------------------------------------

/**
 * How far your last message has got. Silent for a few seconds, and silent again once everyone has it:
 * a mark on every healthy message teaches people to stop looking. Each square is one person, always in the same place.
 */
export function Reach({ m }: { m: Message }) {
  const t = useTeam(), r = m.reach, c = t.channels.get(m.conv), young = Date.now() - m.at < 4000
  const [, again] = useState(0)
  useEffect(() => { if (!young) return; const x = setTimeout(again, m.at + 4100 - Date.now(), 1); return () => clearTimeout(x) }, [m.id])
  if (r.of < 2 || r.n >= r.of || young || !c) return null
  const open = () => show({ k: 'who', id: m.id }), others = t.others(c), kept = t.s.keepers.length > 0 && r.kept
  if (others.length === 1) {
    const p = others[0]
    return <button className="reach" onClick={open}><Icon n="clock" s={14} />{kept ? `Waiting on your always-on device for ${first(p.name)}` : p.online ? `On its way to ${first(p.name)}` : `Only on this computer. ${first(p.name)} is offline`}</button>
  }
  if (r.n < 2 && !kept) return <button className="reach" onClick={open}><Icon n="clock" s={14} />{t.s.people.some(p => p.online && p.id !== t.s.me) ? 'On its way' : 'Only on this computer until someone is online'}</button>
  const all = [...c.people].sort((a, b) => Number(b === t.s.me) - Number(a === t.s.me) || t.name(a).localeCompare(t.name(b))), not = all.filter(p => !r.people.includes(p))
  return <button className="reach" onClick={open} data-tip={`Not yet with ${list(not.slice(0, 4).map(p => first(t.name(p))))}${not.length > 4 ? ` and ${not.length - 4} more` : ''}`}>{all.length <= 16 && <i>{all.map(p => <b key={p} className={r.people.includes(p) ? 'y' : ''} />)}</i>}{r.n} of {r.of} people have it{kept ? ', and the always-on device' : ''}</button>
}
function Reactions({ m, t }: { m: Message; t: Team }) {
  const all = Object.entries(m.reactions)
  if (!all.length) return null
  return <div className="reacts">{all.map(([e, who]) => <button key={e} className={who.includes(t.s.me) ? 'mine' : ''} data-tip={`${list(who.map(p => (p === t.s.me ? 'You' : t.name(p))).slice(0, 12))} with :${emojiName(e)}:`} onClick={() => react(t, m.id, e, m.reactions)}><Emoji e={e} /><span className="meta">{who.length}</span></button>)}
    <button className="add" {...tip('React')} onClick={x => pickEmoji({ el: x.currentTarget }, e => react(t, m.id, e, m.reactions))}><Icon n="react" /></button></div>
}

const editing = { id: '' }
interface RowProps { m: Message; follow?: boolean; inThread?: boolean; last?: boolean; hit?: boolean; fresh?: boolean; place?: boolean }
export const Row = memo((p: RowProps) => <Safe small k={p.m}><TheRow {...p} /></Safe>)
function TheRow({ m, follow, inThread, last, hit, fresh, place }: RowProps) {
  const t = useTeam(), p = t.people.get(m.person), c = t.channels.get(m.conv)
  const [edit, setEdit] = useState(editing.id === m.id)
  const held = useUi(u => u.held === m.id)
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail === m.id) setEdit(true) }
    window.addEventListener('edit-msg', f)
    return () => window.removeEventListener('edit-msg', f)
  }, [m.id])
  const hold = (e: React.MouseEvent, at?: { x: number; y: number }) => { e.preventDefault(); const el = e.currentTarget; messageMenu(at ?? { el, end: true }, m, t, () => setEdit(true), inThread) }
  if (m.sys && !m.deleted) return <Sys m={m} t={t} />
  const who = m.as || p?.name || 'Someone', mine = m.person === t.s.me
  return <div id={'m-' + m.id} data-m={m.id} className={`msg ${follow ? 'follow' : ''} ${held ? 'held' : ''} ${hit ? 'hit' : fresh && m.mention ? 'mine-new' : ''} ${m.saved || m.remind ? 'saved' : ''}`} onContextMenu={e => { if (!(e.target as Element).closest('a,input,.tiptap') && !getSelection()?.toString()) hold(e, { x: e.clientX, y: e.clientY }) }}>
    {(m.pinned || m.remind || (m.also && !inThread) || place) && <div className="flag small muted">{m.pinned && <><Icon n="pin-fill" s={12} />Pinned</>}{!!m.remind && <><Icon n="clock" s={12} />Reminder {whenLong(m.remind)}</>}{m.also && !inThread && <button className="link" onClick={() => reply(m)}>Replied in a thread</button>}{place && c && <button className="link" onClick={() => goMessage(m)}>{c.kind === 'dm' ? t.title(c) : '#' + c.name}{m.thread ? ', in a thread' : ''}</button>}</div>}
    {follow ? <time className="when meta" title={exact(m.at)}>{clock(m.at)}</time> : <button className="face" aria-label={'About ' + who} onClick={() => !m.as && show({ k: 'person', id: m.person })}><Avatar p={m.as ? undefined : p} name={who} /></button>}
    <div className="col" style={{ minWidth: 0 }}>
      {!follow && <div className="who"><button className="cut" onClick={() => !m.as && show({ k: 'person', id: m.person })}>{who}</button>{p?.bot && !m.as && <span className="tag">App</span>}{m.as && <span className="tag" title={`Added by ${p?.name}`}>Imported</span>}{p && !m.as && p.emoji && <span title={p.status}><Emoji e={p.emoji} /></span>}<time className="meta" title={exact(m.at)}>{place ? when(m.at) : clock(m.at)}</time>{m.late && !mine && <span className="tag" data-tip={`Written ${whenLong(m.at)}. It reached this device ${whenLong(m.arrived)}.`}>Arrived {day(m.at) === day(m.arrived) ? clock(m.arrived) : whenLong(m.arrived)}</span>}</div>}
      {m.deleted ? <div className="muted">This message was deleted{m.reach.n < m.reach.of && mine ? `. ${m.reach.n} of ${m.reach.of} people's devices have removed it.` : '.'}</div> : edit ? <div style={{ padding: '4px 0' }}><Composer conv={m.conv} c={c} thread={m.thread} place="Edit your message" edit={m} done={() => { editing.id = ''; setEdit(false) }} /></div> : <>
        {m.text && <Body text={m.text} edited={m.edited} />}
        <Attachments m={m} />
        <div className="kids"><Reactions m={m} t={t} />
          {!inThread && m.replies > 0 && <button className="foot" onClick={() => reply(m)}><Faces ids={m.repliers} /><span className="link">{plural(m.replies, 'reply', 'replies')}</span><span className="small muted">Last {whenLong(m.lastReply)}</span></button>}
          {last && mine && <Reach m={m} />}</div>
      </>}
    </div>
    {!m.deleted && !edit && <div className="bar" role="toolbar" aria-label="Message actions">{often(t.s, 3).map(e => <button key={e} {...tip('React with ' + emojiName(e))} onClick={() => react(t, m.id, e, m.reactions)}><Emoji e={e} /></button>)}<i /><button {...tip('React', 'R')} onClick={e => { setUi({ held: m.id }); pickEmoji({ el: e.currentTarget, end: true }, x => react(t, m.id, x, m.reactions)) }}><Icon n="react" /></button>{!inThread && <button {...tip('Reply in a thread', 'T')} onClick={() => reply(m)}><Icon n="reply" /></button>}<button {...tip(m.saved || m.remind ? 'Remove from Later' : 'Save for later', 'S')} onClick={() => keep(m)}><Icon n={m.saved || m.remind ? 'bookmark-fill' : 'bookmark'} /></button><button {...tip('Details and proof', 'W')} onClick={() => show({ k: 'who', id: m.id })}><Icon n="seal" /></button><button {...tip('More')} onClick={hold}><Icon n="more" /></button></div>}
  </div>
}
function Sys({ m, t }: { m: Message; t: Team }) {
  const c = t.channels.get(m.conv), p = t.name(m.person)
  const text = m.sys === 'huddle' ? `${p} started a huddle` : `${p} ${m.text || m.sys}`
  return <div className="sys" id={'m-' + m.id}><Icon n={m.sys === 'huddle' ? 'headset' : 'info'} /><span>{text}</span><time className="meta">{clock(m.at)}</time>{m.sys === 'huddle' && !!c?.huddle.length && !c.huddle.includes(t.s.me) && <button className="link" onClick={() => startCall(m.conv)}>Join</button>}</div>
}

/** Keys that act on the message under the pointer. */
export function messageKey(e: KeyboardEvent, find: (id: string) => Message | undefined, t: Team): boolean {
  const el = document.querySelector('.msg:hover') as HTMLElement | null, m = el && find(el.dataset.m!)
  if (!m || m.deleted) return false
  const inThread = !!el.closest('.panel')
  const k = e.key.toLowerCase()
  const run: Record<string, () => void> = {
    r: () => { setUi({ held: m.id }); pickEmoji({ el, end: true }, x => react(t, m.id, x, m.reactions)) }, t: () => reply(m), s: () => keep(m), f: () => forward(m), p: () => void act('pin', { id: m.id, on: !m.pinned }), w: () => show({ k: 'who', id: m.id }),
    h: () => remindMenu({ el, end: true }, m.id), c: () => copy(m.text), ...(m.canEdit ? { e: () => window.dispatchEvent(new CustomEvent('edit-msg', { detail: m.id })) } : {}), ...(m.canDelete ? { delete: () => remove(m) } : {}), ...(inThread ? {} : { u: () => unreadHere(m) }),
  }
  if (!run[k]) return false
  e.preventDefault()
  run[k]()
  return true
}
