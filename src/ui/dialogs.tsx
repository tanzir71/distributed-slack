/** Dialogs for people and channels. */
import { useEffect, useState } from 'react'
import { act, closeModal, first, go, goConv, openModal, plural, toast, useLive, when, type Channel, type Person } from './lib.ts'
import { Avatar, Confirm, CopyBox, Dialog, Field, Icon, IconButton, menu, PeoplePicker, Switch, useTeam, Emoji } from './kit.tsx'
import { emojiName, pickEmoji } from './emoji.tsx'

export function NewChannel() {
  const [name, setName] = useState(''), [topic, setTopic] = useState(''), [kind, setKind] = useState<'public' | 'private'>('public'), [people, setPeople] = useState<string[]>([])
  const t = useTeam()
  const clean = name.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+/, '').slice(0, 60), taken = t.s.channels.some(c => c.kind !== 'dm' && c.name === clean.replace(/-+$/, ''))
  return <Dialog title="New channel" foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn go" disabled={!clean || taken} onClick={async () => { const id = await act('createChannel', { name: clean.replace(/-+$/, ''), topic, kind, people }); if (id) { closeModal(); goConv(id) } }}>Create channel</button></>}>
    <Field label="Name" note={taken ? <span className="err">There is already a channel with this name.</span> : 'Short and plain works best, such as site-visits.'}><input autoFocus value={clean} onChange={e => setName(e.target.value)} placeholder="site-visits" /></Field>
    <Field label="What it is for"><input value={topic} maxLength={250} onChange={e => setTopic(e.target.value)} placeholder="Photos and notes from Pier 7" /></Field>
    <div role="radiogroup" aria-label="Who can read it">{([['public', 'hash', 'Everyone in the workspace', 'Anyone but guests can find it and read all of it.'], ['private', 'lock', 'Only people you add', 'It has its own key. Nobody else can see that it exists, and other devices do not store it.']] as const).map(([k, ic, l, n]) => <div key={k} role="radio" tabIndex={0} aria-checked={kind === k} className={'choice ' + (kind === k ? 'on' : '')} onClick={() => setKind(k)} onKeyDown={e => { if (e.key === ' ') setKind(k) }}><Icon n={ic} s={18} /><div className="grow"><div className="strong">{l}</div><div className="small muted">{n}</div></div><input type="radio" readOnly checked={kind === k} tabIndex={-1} /></div>)}</div>
    {kind === 'private' && <div className="fld"><span>People</span><PeoplePicker v={people} set={setPeople} skip={[t.s.me]} /></div>}
  </Dialog>
}

export function NewMessage() {
  const t = useTeam()
  const [v, set] = useState<string[]>([])
  return <Dialog title="New message" foot={<button className="btn go" disabled={!v.length} onClick={async () => { const id = await act('direct', { people: v }); if (id) { closeModal(); goConv(id) } }}>Write to {v.length ? v.map(i => first(t.name(i))).join(', ') : 'them'}</button>}><div className="fld"><span>To</span><PeoplePicker v={v} set={set} skip={[t.s.me]} max={8} hint="Type a name, up to 8 people" /></div></Dialog>
}

export function AddPeople({ c }: { c: Channel }) {
  const [v, set] = useState<string[]>([])
  return <Dialog title={`Add people to ${c.name}`} foot={<button className="btn go" disabled={!v.length} onClick={async () => { await act('addPeople', { conv: c.id, people: v }); closeModal() }}>Add {v.length ? plural(v.length, 'person', 'people') : ''}</button>}>
    <PeoplePicker v={v} set={set} skip={c.people} />
    <div className="small muted">{c.kind === 'private' ? 'They will be able to read everything already in this channel.' : 'Everyone except guests can already read this channel.'}</div>
  </Dialog>
}

const DAYS: [string, number][] = [['1 day', 1], ['7 days', 7], ['30 days', 30]]
export function InviteDialog({ conv }: { conv?: string }) {
  const t = useTeam(), c = conv ? t.channels.get(conv) : undefined
  const [role, setRole] = useState<'member' | 'guest'>('member'), [uses, setUses] = useState(1), [days, setDays] = useState(7), [history, setHistory] = useState(true), [chans, setChans] = useState<string[]>(conv && c?.kind !== 'dm' ? [conv] : []), [link, setLink] = useState('')
  const open = useLive('invites', undefined, ['state'], !t.s.canInvite) ?? []
  if (!t.s.canInvite) return <Dialog title="Invite people"><div>Only admins can invite people here. Ask {t.s.people.filter(p => p.active && (p.role === 'owner' || p.role === 'admin')).map(p => p.name).join(' or ')}.</div></Dialog>
  const rooms = t.s.channels.filter(x => x.kind !== 'dm' && !x.archived)
  return <Dialog title={`Invite people to ${t.s.name}`} foot={link ? <button className="btn go" onClick={closeModal}>Done</button> : <button className="btn go" disabled={role === 'guest' && !chans.length} onClick={async () => { const r = await act('invite', { role, uses, days, history, channels: role === 'guest' ? chans : [], kind: 'person' }); if (r) setLink(r.link) }}>Make a link</button>}>
    {link ? <><CopyBox text={link} /><Qr text={link} /><div className="muted">Send this to the person yourself, in a way you trust. It works {uses === 1 ? 'once' : `${uses} times`} within {plural(days, 'day')}. The link holds a key, so treat it like a password. One of you has to be online, or your always-on device, when they use it.</div></> : <>
      <div role="radiogroup" aria-label="As">{([['member', 'users', 'Team member', 'Sees every public channel.'], ['guest', 'user', 'Guest', 'Sees only the channels you choose.']] as const).map(([k, ic, l, n]) => <div key={k} role="radio" tabIndex={0} aria-checked={role === k} className={'choice ' + (role === k ? 'on' : '')} onClick={() => setRole(k)} onKeyDown={e => { if (e.key === ' ') setRole(k) }}><Icon n={ic} s={18} /><div className="grow"><div className="strong">{l}</div><div className="small muted">{n}</div></div><input type="radio" readOnly tabIndex={-1} checked={role === k} /></div>)}</div>
      {role === 'guest' ? <div className="fld"><span>Channels</span><div className="opts scroll">{rooms.map(x => <button key={x.id} onClick={() => setChans(chans.includes(x.id) ? chans.filter(y => y !== x.id) : [...chans, x.id])}><input type="checkbox" readOnly tabIndex={-1} checked={chans.includes(x.id)} /><Icon n={x.kind === 'private' ? 'lock' : 'hash'} />{x.name}</button>)}</div></div> :
        <div className="line"><div><div className="strong">Let them read older messages</div><div className="small muted">Off changes the keys, so what came before stays unreadable to them.</div></div><Switch on={history} set={setHistory} label="Let them read older messages" /></div>}
      <div className="row g12"><div className="grow"><Field label="Works for"><select value={uses} onChange={e => setUses(Number(e.target.value))}>{[1, 5, 20, 100].map(n => <option key={n} value={n}>{plural(n, 'person', 'people')}</option>)}</select></Field></div><div className="grow"><Field label="Stops working after"><select value={days} onChange={e => setDays(Number(e.target.value))}>{DAYS.map(([l, n]) => <option key={n} value={n}>{l}</option>)}</select></Field></div></div>
    </>}
    {!!open.length && !link && <div className="fld"><span>Open links</span><div className="list1">{open.map(i => <div className="row g12" key={i.id} style={{ padding: '8px 12px' }}><span className="grow small">{i.role === 'guest' ? 'Guest' : 'Member'}, used {i.used} of {i.uses}. Until {when(i.exp)}{i.history ? '' : ', no history'}</span>{i.link && <IconButton n="copy" label="Copy link" onClick={() => { void navigator.clipboard.writeText(i.link!); toast('Link copied') }} />}<IconButton n="trash" label="Cancel link" onClick={() => act('revoke', { id: i.id })} /></div>)}</div></div>}
  </Dialog>
}
/** Which screen or window to share. Only the desktop app needs this. A browser shows its own. */
export function PickScreen({ list, done }: { list: ScreenSource[]; done: (id: string) => void }) {
  const [tab, setTab] = useState(true), [at, setAt] = useState(list.find(x => x.screen)?.id ?? list[0]?.id ?? '')
  const screens = list.filter(x => x.screen), show = list.filter(x => x.screen === (tab && !!screens.length))
  useEffect(() => () => done(''), [])
  const go = (id: string) => { done(id); closeModal() }
  return <Dialog wide title="Share your screen" foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn go" disabled={!at} onClick={() => go(at)}>Share</button></>}>
    <div className="seg" style={{ alignSelf: 'flex-start' }}><button className={tab ? 'on' : ''} onClick={() => { setTab(true); setAt(screens[0]?.id ?? '') }}>Whole screen</button><button className={tab ? '' : 'on'} onClick={() => { setTab(false); setAt('') }}>One window</button></div>
    <div className="screens" role="radiogroup" aria-label={tab ? 'Screens' : 'Windows'}>{show.map((x, i) => <button key={x.id} role="radio" aria-checked={at === x.id} className={at === x.id ? 'on' : ''} onClick={() => setAt(x.id)} onDoubleClick={() => go(x.id)}><img src={x.pic} alt="" /><span className="row g8">{x.icon && <img src={x.icon} alt="" width={16} height={16} />}<span className="cut">{x.screen ? screens.length > 1 ? `Screen ${i + 1}` : 'Your screen' : x.name}</span></span></button>)}</div>
    {!show.length && <p className="muted">No windows are open.</p>}
  </Dialog>
}
export function Qr({ text }: { text: string }) {
  const [src, set] = useState('')
  useEffect(() => { void import('qrcode').then(q => q.toDataURL(text, { margin: 2, width: 360, errorCorrectionLevel: 'L', color: { dark: '#12181f', light: '#ffffff' } })).then(set, () => set('')) }, [text])
  return src ? <img src={src} width={180} height={180} alt="The link as a code to scan" style={{ border: '1px solid var(--line)' }} /> : null
}

const STATUS: [string, string, number][] = [['🏗️', 'On site', 240], ['🎧', 'In a meeting', 60], ['🚆', 'Travelling', 60], ['🤒', 'Off sick', -1], ['🌴', 'On holiday', 0]]
export function StatusDialog() {
  const t = useTeam()
  const [e, setE] = useState(t.me.emoji), [s, setS] = useState(t.me.status), [end, setEnd] = useState<number>(t.me.until ? -2 : 0)
  const until = (): number => { if (end === 0) return 0; if (end === -2) return t.me.until; if (end === -1) return new Date().setHours(23, 59, 0, 0); return Date.now() + end * 60_000 }
  const save = async (x?: [string, string, number]) => { await act('profile', { emoji: x ? x[0] : e, status: (x ? x[1] : s).trim(), until: x ? (x[2] === 0 ? 0 : x[2] < 0 ? new Date().setHours(23, 59, 0, 0) : Date.now() + x[2] * 60_000) : until() }); closeModal() }
  return <Dialog title="Your status" foot={<>{(t.me.status || t.me.emoji) && <button className="btn" onClick={async () => { await act('profile', { emoji: '', status: '', until: 0 }); closeModal() }}>Clear status</button>}<button className="btn go" disabled={!s.trim() && !e} onClick={() => save()}>Save</button></>}>
    <div className="row g8"><button className="btn" style={{ width: 44, height: 40, padding: 0, fontSize: 20 }} aria-label={e ? 'Emoji ' + emojiName(e) : 'Choose an emoji'} onClick={x => pickEmoji({ el: x.currentTarget }, setE)}>{e ? <Emoji e={e} /> : <Icon n="react" />}</button><input autoFocus className="grow" maxLength={80} value={s} placeholder="What are you doing?" onChange={x => setS(x.target.value)} onKeyDown={x => { if (x.key === 'Enter' && s.trim()) void save() }} /></div>
    <Field label="Clear it after"><select value={end} onChange={x => setEnd(Number(x.target.value))}>{t.me.until > 0 && <option value={-2}>{when(t.me.until)}, as set</option>}<option value={0}>Never</option><option value={30}>30 minutes</option><option value={60}>1 hour</option><option value={240}>4 hours</option><option value={-1}>End of today</option></select></Field>
    <div className="opts">{STATUS.map(x => <button key={x[1]} onClick={() => save(x)}><span style={{ fontSize: 18, width: 24 }}>{x[0]}</span><span className="grow">{x[1]}</span><span className="small muted">{x[2] === 0 ? 'Until you clear it' : x[2] < 0 ? 'Today' : x[2] === 60 ? '1 hour' : '4 hours'}</span></button>)}</div>
  </Dialog>
}

export function SafetyWords({ p }: { p: Person }) {
  const w = useLive('safetyWords', { person: p.id }, ['state'])
  return <Dialog title={`Check it is really ${first(p.name)}`} foot={<><button className="btn" onClick={closeModal}>Later</button>{!p.checked && !p.me && !!w?.length && <button className="btn go" onClick={async () => { if (await act('vouch', { person: p.id, words: w })) { closeModal(); toast(`Marked ${first(p.name)} as checked`) } }}>They match</button>}</>}>
    {p.lapsed && <div>You checked {first(p.name)} before. Since then a device was removed from their account, so their key and these words are new.</div>}
    <div>Call or meet {first(p.name)} and read these words to each other. If both of you see the same six, nobody is pretending to be them.</div>
    {w?.length === 0 ? <div className="small muted">A device was just removed, and a new account key is on its way. The words appear here once it arrives.</div> : <div className="words6">{w?.map(x => <span key={x}>{x}</span>)}</div>}
    {p.checked && <div className="row g8 small muted"><Icon n="check" />You marked these as matching.</div>}
  </Dialog>
}

export function EditChannel({ c }: { c: Channel }) {
  const [name, setName] = useState(c.name), [topic, setTopic] = useState(c.topic)
  return <Dialog title="Edit channel" foot={<button className="btn go" disabled={!name.trim()} onClick={async () => { await act('setChannel', { conv: c.id, name, topic }); closeModal() }}>Save</button>}><Field label="Name"><input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field><Field label="What it is for"><textarea autoFocus maxLength={250} value={topic} onChange={e => setTopic(e.target.value)} /></Field></Dialog>
}

/** Things to do with a channel, used by the sidebar and its header. */
export function channelMenu(at: Parameters<typeof menu>[0], c: Channel, me: Person) {
  const dm = c.kind === 'dm', admin = c.creator === me.id || me.role === 'owner' || me.role === 'admin'
  menu(at, [
    { label: c.star ? 'Remove star' : 'Star', icon: 'star', k: 'S', run: () => act('star', { conv: c.id, on: !c.star }) },
    { label: 'Mark as read', icon: 'check', k: 'R', off: !c.count, run: () => act('markRead', { conv: c.id, clear: true }) },
    !dm && { label: 'Copy link', icon: 'link', k: 'L', run: () => { void navigator.clipboard.writeText('#' + c.name); toast('Copied #' + c.name) } },
    '-', { title: 'Tell me about' },
    ...([['all', 'Every message'], ['mentions', dm ? 'Messages, without sound' : 'Mentions only'], ['none', 'Nothing']] as const).map(([k, l]) => ({ label: l, icon: k === 'none' ? 'bell-off' : 'bell', on: c.mute === k, run: () => void act('mute', { conv: c.id, level: k }) })),
    ...(dm ? [] : ['-' as const,
      { label: 'Add people', icon: 'user-plus', k: 'A', run: () => openModal(<AddPeople c={c} />) },
      { label: 'Edit name and topic', icon: 'edit', k: 'E', off: me.role === 'guest', run: () => openModal(<EditChannel c={c} />) },
      { label: 'Leave channel', icon: 'leave', run: () => { if (c.kind === 'private') openModal(<Confirm title={`Leave ${c.name}?`} yes="Leave" bad text="Someone inside has to add you again before you can read new messages." run={() => act('dropPerson', { conv: c.id, person: me.id })} />); else { void act('follow', { conv: c.id, on: false }); toast(`You left ${c.name}`, { undo: () => void act('follow', { conv: c.id, on: true }) }) } go(['up']) } },
      admin && { label: c.archived ? 'Bring back' : 'Archive for everyone', icon: 'folder', bad: !c.archived, run: () => (c.archived ? void act('setChannel', { conv: c.id, archived: false }) : openModal(<Confirm title={`Archive ${c.name}?`} yes="Archive" text="Everyone keeps the messages and can still search them, but nobody can write here until it is brought back." run={() => act('setChannel', { conv: c.id, archived: true })} />)) }]),
  ])
}
