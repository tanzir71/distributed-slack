/** Settings for you, this device and the workspace. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { act, api, closeModal, go, hub, onPush, openModal, openSpace, photo, plural, size, toast, ui, useHub, useLive, when, whenLong } from './lib.ts'
import { Avatar, Confirm, CopyBox, Dev, Dialog, Emoji, Field, Icon, IconButton, Seg, Switch, useTeam } from './kit.tsx'
import { InviteDialog, Qr, StatusDialog } from './dialogs.tsx'
import { pathWords } from './conversation.tsx'
import { Head } from './pages.tsx'
import { Keep, Keeping } from './start.tsx'
import type { Settings as S } from '../node/hub.ts'

const TABS: [string, string, string][] = [['profile', 'user', 'Profile'], ['look', 'sun', 'Look and typing'], ['notifications', 'bell', 'Notifications'], ['devices', 'laptop', 'Your devices'], ['keeper', 'server', 'Always-on device'], ['network', 'link', 'Network'], ['workspace', 'users', 'Workspace'], ['data', 'download', 'Import and export']]
export function Settings({ tab }: { tab: string }) {
  const V = { profile: Profile, look: Look, notifications: Notes, devices: Devices, keeper: Keeper, network: Network, workspace: Space, data: Data }[tab] ?? Profile
  return <div className="view"><Head title="Settings" /><div className="set"><nav className="scroll">{TABS.map(([k, ic, l]) => <button key={k} className={'nav ' + (tab === k ? 'on' : '')} onClick={() => go(['settings', k])}><Icon n={ic} />{l}</button>)}</nav><section className="scroll"><div className="col g24" style={{ maxWidth: 640 }}><V /></div></section></div></div>
}
const Line = ({ t, n, children }: { t: string; n?: ReactNode; children?: ReactNode }) => <div className="line"><div><div className="strong">{t}</div>{n && <div className="small muted">{n}</div>}</div>{children}</div>
const set = (p: Partial<S>) => void hub('settings', p)

function Profile() {
  const t = useTeam()
  const [name, setName] = useState(t.me.name), [title, setTitle] = useState(t.me.title), here = Intl.DateTimeFormat().resolvedOptions().timeZone
  const dirty = name.trim() && (name !== t.me.name || title !== t.me.title)
  return <>
    <h2>Profile</h2>
    <div className="row g20"><Avatar p={t.me} k="xl" /><div className="col g8"><label className="btn"><Icon n="image" />Choose a photo<input hidden type="file" accept="image/*" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; try { await act('profile', { photo: await photo(f) }) } catch { toast('That picture could not be opened.', { bad: true }) } }} /></label>{t.me.photo ? <button className="btn" onClick={() => act('profile', { photo: '' })}>Remove photo</button> : <div className="row g4" role="radiogroup" aria-label="Colour">{[1, 2, 3, 4, 5, 6, 7].map(n => <button key={n} role="radio" aria-checked={t.me.tone === n} aria-label={`Colour ${n}`} style={{ width: 24, height: 24, background: `var(--av${n})`, outline: t.me.tone === n ? '2px solid var(--ink)' : 0, outlineOffset: 1 }} onClick={() => act('profile', { tone: n })} />)}</div>}</div></div>
    <form className="col g16" onSubmit={async e => { e.preventDefault(); await act('profile', { name, title }); toast('Saved') }}><Field label="Name"><input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field><Field label="What you do"><input value={title} maxLength={80} onChange={e => setTitle(e.target.value)} placeholder="Structural engineer" /></Field><button className="btn go" style={{ alignSelf: 'flex-start' }} disabled={!dirty}>Save</button></form>
    <hr /><Line t="Status" n={t.me.status || 'None'}><button className="btn" onClick={() => openModal(<StatusDialog />)}>{t.me.status ? 'Change' : 'Set a status'}</button></Line>
    <Line t="Show my local time" n={t.me.zone ? `People see that you are in ${t.me.zone.replace(/_/g, ' ')}` : 'People do not see your time zone'}><Switch on={!!t.me.zone} set={v => act('profile', { zone: v ? here : '' })} label="Show my local time" /></Line>
    <p className="small muted">Your profile is signed by your own key and stored by the people in this workspace.</p>
  </>
}
function Look() {
  const h = useHub()?.settings
  if (!h) return null
  return <><h2>Look and typing</h2><Line t="Colours"><Seg v={h.theme} set={theme => set({ theme })} of={[['system', 'Same as system'], ['light', 'Light'], ['dark', 'Dark']]} /></Line><Line t="Spacing" n="Compact fits more messages on the screen"><Seg v={h.density} set={density => set({ density })} of={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} /></Line><hr />
    <Line t="Enter sends the message" n={h.enterSends ? 'Shift Enter starts a new line' : 'Ctrl Enter sends, Enter starts a new line'}><Switch on={h.enterSends} set={enterSends => set({ enterSends })} label="Enter sends the message" /></Line>
    <Line t="Preview links I send" n="This device opens the page once to get its title and picture. The site sees your address, but nobody else's."><Switch on={h.linkPreviews} set={linkPreviews => set({ linkPreviews })} label="Preview links I send" /></Line></>
}
function Notes() {
  const h = useHub()?.settings
  const [perm, setPerm] = useState(window.shell ? 'granted' : typeof Notification === 'undefined' ? 'denied' : Notification.permission)
  if (!h) return null
  return <><h2>Notifications</h2>{perm !== 'granted' && <div className="box"><Line t="Show them on this computer" n={perm === 'denied' ? 'Your browser is blocking them. Allow notifications for this address in its settings.' : 'Your browser needs to ask you first'}>{perm === 'default' && <button className="btn go" onClick={async () => setPerm(await Notification.requestPermission())}>Turn on</button>}</Line></div>}
    <Line t="Play a sound"><Switch on={h.sound} set={sound => set({ sound })} label="Play a sound" /></Line><Line t="Show what the message says" n="Turn this off if others can see your screen"><Switch on={h.notifyText} set={notifyText => set({ notifyText })} label="Show what the message says" /></Line>
    <Line t="Quiet hours" n="Nothing rings or pops up. Messages still arrive."><Switch on={h.quiet.on} set={on => set({ quiet: { ...h.quiet, on } })} label="Quiet hours" /></Line>{h.quiet.on && <div className="row g12"><Field label="From"><input type="time" value={h.quiet.from} onChange={e => set({ quiet: { ...h.quiet, from: e.target.value } })} /></Field><Field label="To"><input type="time" value={h.quiet.to} onChange={e => set({ quiet: { ...h.quiet, to: e.target.value } })} /></Field></div>}
    {h.pausedUntil > Date.now() && <Line t={`Paused until ${when(h.pausedUntil)}`}><button className="btn" onClick={() => set({ pausedUntil: 0 })}>Turn on now</button></Line>}
    <p className="small muted">You hear about mentions, direct messages and replies to you. Change any one conversation from its menu.</p></>
}
function LinkDevice() {
  const [link, setLink] = useState('')
  useEffect(() => { void act('invite', { role: 'member', uses: 1, days: 1, history: true, channels: [], kind: 'device' }).then(r => r && setLink(r.link)) }, [])
  return <Dialog title="Add a device" foot={<button className="btn go" onClick={closeModal}>Done</button>}>{link && <><div>On the other device, open Muster, choose "Add this device to an account you have", and paste this.</div><CopyBox text={link} /><Qr text={link} /><div className="small muted">It works once, for a day. Anyone who has it can read and write as you, so do not send it to anyone else. Keep this device open until the other one is ready.</div></>}</Dialog>
}
/** Shown right after a device was removed, and on the Catch up page until there is a kit that works. */
export function NewKit() {
  return <Dialog title="Save a new recovery kit" foot={<><button className="btn" onClick={closeModal}>Later</button><button className="btn go" onClick={() => { closeModal(); openModal(<Kit />) }}>Open the new kit</button></>}><div>Your account has a new key, because you removed a device that knew the old one. Any recovery kit you saved before no longer works, so throw it away and save the new one.</div></Dialog>
}
export function Kit() {
  const [kit, setKit] = useState('')
  useEffect(() => { void act('kit').then(k => k && setKit(k)) }, [])
  const file = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`Muster recovery kit\n\nThis brings your account back if you lose every device. Anyone who has it can become you, so keep it somewhere safe and offline.\n\n${kit}\n`], { type: 'text/plain' })); a.download = 'Muster recovery kit.txt'; a.click() }
  return <Dialog title="Recovery kit" foot={<><button className="btn go" disabled={!kit} onClick={file}><Icon n="download" />Save as a file</button></>}><div>If you lose every device, this text brings your account back. Nobody can reset it for you, because no company holds a copy.</div>{kit && <CopyBox text={kit} />}<div className="small muted">Keep it in a password manager or on paper. Anyone who has it can become you.</div></Dialog>
}
function Devices() {
  const t = useTeam(), v = useLive('devices', undefined, ['peers', 'state'])
  return <><div className="row"><h2 className="grow">Your devices</h2><button className="btn go" onClick={() => openModal(<LinkDevice />)}><Icon n="plus" />Add a device</button></div>
    <div className="box">{v?.mine.map(d => <div key={d.id} className="row g12"><Dev kind="laptop" on={d.here || d.online} /><div className="grow"><div className="strong">{d.name}{d.here ? ' (this one)' : ''}</div><div className="small muted">{d.online ? 'Online' : 'Offline'}, added {when(d.added)}</div></div>{!d.here && <button className="btn danger" onClick={() => openModal(<Confirm bad title={`Remove ${d.name}?`} yes="Remove" text={<div className="col g8"><div>It stops getting messages, and your account gets a new key that it does not have. So it cannot open what is written after your team hears of this, or add devices in your name.</div><div>What is already on it stays there, so wipe it if you can. If you do not recognise another device in this list, remove that one too.</div><div>Your recovery kit stops working, and you can save a new one next. Teammates who checked your safety words are asked to compare them again.</div></div>} run={async () => { if (await act('removeDevice', { id: d.id })) openModal(<NewKit />) }} />)}>Remove</button>}</div>)}</div>
    <Line t="Recovery kit" n={t.s.kit ? `Last opened ${whenLong(t.s.kit)}` : t.s.kitOld ? `Your account key changed ${whenLong(t.s.kitOld)}, when a device was removed. A kit from before that no longer works, so save a new one.` : 'You have not saved one yet. Without it, losing every device means losing this account.'}><button className={'btn ' + (t.s.kit ? '' : 'go')} onClick={() => openModal(<Kit />)}>Open</button></Line>
    {window.shell && <Startup />}</>
}
function Startup() {
  const [on, setOn] = useState(false), h = useHub()?.settings
  useEffect(() => { void window.shell!.startup().then(setOn) }, [])
  return <><hr /><Line t="Start with this computer" n="Muster can only pass on messages while it is running"><Switch on={on} set={async v => setOn(await window.shell!.startup(v))} label="Start with this computer" /></Line><Line t="Keep running when the window closes" n="It stays in the tray"><Switch on={!!h?.tray} set={tray => set({ tray })} label="Keep running when the window closes" /></Line></>
}
function Keeper() {
  const t = useTeam(), admin = t.me.role === 'owner' || t.me.role === 'admin'
  const [code, setCode] = useState(''), [keep, setKeep] = useState(false), h = useHub(), count = useRef(t.s.keepers.length)
  useEffect(() => { if (code && t.s.keepers.length > count.current) { setCode(''); toast(`${t.s.keepers.at(-1)!.name} is ready`) } count.current = t.s.keepers.length }, [t.s.keepers.length])
  return <><h2>Always-on device</h2><p className="muted">Two people who are never online together cannot pass messages to each other. An old laptop, a Mac mini, a Raspberry Pi or a small server that stays on can hold messages in between. It stores them locked and cannot read them.</p>
    {!!t.s.keepers.length && <div className="box">{t.s.keepers.map(k => <div key={k.id} className="col g12"><div className="row g12"><Dev kind="keeper" on={k.online} /><div className="grow"><div className="strong">{k.name}</div><div className="small muted">{k.online ? `On${k.rtt ? `, ${Math.round(k.rtt)} ms away` : ''}` : k.last ? `Last seen ${whenLong(k.last)}` : 'Not seen yet'}</div></div>{admin && <button className="btn danger" onClick={() => openModal(<Confirm bad title={`Remove ${k.name}?`} yes="Remove" text="It stops getting new messages. It never had the keys to read them." run={() => act('removeKeeper', { id: k.id })} />)}>Remove</button>}</div>{k.stats && <><div className="prog1"><i style={{ width: Math.min(100, k.stats.bytes / Math.max(1, k.stats.quota) * 100) + '%' }} /></div><div className="small muted">{size(k.stats.bytes)} of {size(k.stats.quota)}, {plural(k.stats.events, 'item')}, running since {whenLong(Date.now() - k.stats.up)}</div></>}</div>)}</div>}
    {!admin ? <p className="small muted">An owner or admin can add one.</p> : code ? <div className="col g20"><div className="col g8"><div className="strong">With Muster on that computer</div><div className="small muted">On its first screen choose Keep this computer on for a team, then paste this code.</div><CopyBox text={code} /></div><div className="col g8"><div className="strong">Or on a server, in a terminal</div><div className="small muted">From a copy of the Muster project, with Node 24 or newer.</div><CopyBox text={`npm run keeper -- pair ${code}`} /></div><div className="small muted">The code works once, for 15 minutes. Leave this page open until it connects.</div></div> : <button className={'btn ' + (t.s.keepers.length ? '' : 'go')} style={{ alignSelf: 'flex-start' }} onClick={async () => setCode(await act('pair') ?? '')}><Icon n="plus" />Add an always-on device</button>}
    <hr /><h3>This computer</h3>{h?.keeping.length ? <Keeping /> : <p className="small muted">It keeps your own copy. It can also hold messages for another team that you are not in.</p>}{keep ? <Keep done={() => setKeep(false)} /> : <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setKeep(true)}><Icon n="server" />Keep it on for another team</button>}</>
}
function Network() {
  const t = useTeam(), v = useLive('devices', undefined, ['peers', 'state']), h = useHub()?.settings
  const [urls, setUrls] = useState(h?.relayUrls.join('\n') ?? '')
  if (!h) return null
  return <><h2>Network</h2><div className="box">{v?.links.map(l => { const p = t.people.get(l.person)!; return <div key={l.person} className="row g12"><Avatar p={p} k="m" dot /><div className="grow"><div className="strong">{p.name}</div><div className="small muted">{l.path ? `${l.device}, ${pathWords(l.path)}` : l.seen ? `Last seen ${whenLong(l.seen)}` : 'Not seen yet'}</div></div></div> })}{t.s.keepers.map(k => <div key={k.id} className="row g12"><Icon n="server" s={22} /><div className="grow"><div className="strong">{k.name}</div><div className="small muted">{k.online ? 'Connected' : 'Out of reach'}</div></div></div>)}{!v?.links.length && !t.s.keepers.length && <div className="muted">Nobody else is in this workspace yet.</div>}</div>
    <Line t="Find people on this network" n="Works with no internet at all. Others on the network can tell that Muster is running, but not which workspace."><Switch on={h.lan} set={lan => set({ lan })} label="Find people on this network" /></Line>
    <div className="col g8"><Line t="Finding people across the internet" n="A relay introduces two devices, and carries locked traffic if they cannot reach each other directly. It cannot read anything, but it can see your internet address and when you connect." /><Seg v={h.relays} set={relays => set({ relays, relayUrls: urls.split(/\s+/).filter(Boolean) })} of={[['default', 'Public relays'], ['custom', 'Our own'], ['off', 'None']]} />
      {h.relays === 'default' && <div className="small muted">Run by n0, who make the iroh networking library.</div>}{h.relays === 'custom' && <><Field label="Relay addresses, one per line"><textarea value={urls} onChange={e => setUrls(e.target.value)} placeholder="https://relay.example.com" /></Field><button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { set({ relayUrls: urls.split(/\s+/).filter(u => /^https?:\/\//.test(u)) }); toast('Reconnecting') }}>Save and reconnect</button></>}{h.relays === 'off' && <div className="small muted">Only devices on the same network, or with an address that can be reached, will connect.</div>}</div>
    <Line t="Fetch files by themselves" n="Larger ones wait until you ask"><select value={h.autoFetch} onChange={e => set({ autoFetch: Number(e.target.value) })}><option value={0}>Never</option><option value={5}>Up to 5 MB</option><option value={25}>Up to 25 MB</option><option value={200}>Up to 200 MB</option><option value={100000}>Always</option></select></Line></>
}
function Space() {
  const t = useTeam(), owner = t.me.role === 'owner', admin = owner || t.me.role === 'admin'
  const [name, setName] = useState(t.s.name)
  return <><h2>Workspace</h2>
    <form className="row g12" style={{ alignItems: 'flex-end' }} onSubmit={async e => { e.preventDefault(); await act('rename', { name }); toast('Renamed') }}><div className="grow"><Field label="Name"><input disabled={!admin} value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field></div>{admin && <button className="btn" style={{ height: 40 }} disabled={!name.trim() || name === t.s.name}>Rename</button>}</form>
    <Line t="Who can invite people">{admin ? <Seg v={t.s.invites as 'admins' | 'members'} set={v => act('policy', { invites: v })} of={[['admins', 'Admins'], ['members', 'Every member']]} /> : <span className="muted">{t.s.invites === 'admins' ? 'Admins' : 'Every member'}</span>}</Line>
    <Line t="People" n={`${t.s.people.filter(p => p.active).length} here`}><div className="row g8"><button className="btn" onClick={() => go(['people'])}>See everyone</button>{t.s.canInvite && <button className="btn go" onClick={() => openModal(<InviteDialog />)}>Invite people</button>}</div></Line>
    {!!t.s.emoji.length && <div className="col g8"><div className="strong">Team emoji</div><div className="row g8 wrap">{t.s.emoji.map(e => <span key={e.name} className="row g6" style={{ border: '1px solid var(--line)', padding: '3px 4px 3px 8px' }}><Emoji e={`:${e.name}:`} /><span className="small muted">{e.img ? e.name : ''}</span>{t.me.role !== 'guest' && <IconButton n="x" s={12} label={'Remove ' + e.name} onClick={() => act('emoji', { name: e.name, off: true })} />}</span>)}</div></div>}
    {!!t.s.forks.length && <div className="box" style={{ borderColor: 'var(--red)' }}><div><div className="strong red">Something is wrong with a device</div><div className="small muted">{t.s.forks.map(p => t.name(p!)).join(', ')} sent two different versions of the same message. The device may be copied or tampered with. Ask them to remove it and add it again.</div></div></div>}
    <hr /><Line t="Leave this workspace" n="Your messages stay with the others. This device forgets everything."><button className="btn danger" onClick={() => openModal(<Confirm bad title={`Leave ${t.s.name}?`} yes="Leave" text="You need a new invitation to come back. Everything from this workspace is deleted from this device, so export it first if you want to keep it." run={async () => { try { await api('leave') } catch (e) { return toast((e as Error).message, { bad: true }) } const id = ui.ws; setTimeout(async () => { await hub('forget', { id }); const h = await hub('hub'); openSpace(h.spaces[0]?.id ?? '') }, 1200) }} />)}>Leave</button></Line></>
}
function Data() {
  const t = useTeam()
  const [p, setP] = useState<{ done: number; of: number } | null>(null), [said, setSaid] = useState('')
  useEffect(() => onPush(m => { if (m.e === 'import' && m.ws === ui.ws) setP({ done: m.done, of: m.of }) }), [])
  const run = async (f: File) => {
    setSaid(''); setP({ done: 0, of: 1 })
    const r = await fetch(`/import?ws=${encodeURIComponent(ui.ws)}`, { method: 'POST', body: f }), text = await r.text()
    setP(null)
    if (!r.ok) return toast(text, { bad: true })
    const v = JSON.parse(text)
    setSaid(`Brought in ${plural(v.messages, 'message')} from ${plural(v.channels, 'channel')}.`)
  }
  return <><h2>Import and export</h2>
    <div className="col g12"><div className="strong">Bring messages from Slack</div><p className="muted">A Slack owner can download a .zip under Settings, Import and export data. Choose it here. Channels, threads and names come across. Files stay in Slack and keep their links.</p>{p ? <><div className="prog1"><i style={{ width: p.done / Math.max(1, p.of) * 100 + '%' }} /></div><div className="small muted">{p.done.toLocaleString()} of {p.of.toLocaleString()} messages</div></> : <label className="btn" style={{ alignSelf: 'flex-start' }}><Icon n="upload" />Choose the .zip<input hidden type="file" accept=".zip,application/zip" onChange={e => { const f = e.target.files?.[0]; if (f) void run(f); e.target.value = '' }} /></label>}{said && <div className="row g8"><Icon n="check" />{said}</div>}<p className="small muted">Imported messages are marked, because {t.me.name} adds them rather than the people who wrote them.</p></div><hr />
    <div className="col g12"><div className="strong">Save a copy of everything</div><p className="muted">One .zip with every conversation you can read, as JSON, with notes as text and all files on this device. It is not locked, so store it with care.</p><a className="btn" style={{ alignSelf: 'flex-start', textDecoration: 'none', color: 'inherit' }} href={`/export/${ui.ws}`} download><Icon n="download" />Export {t.s.name}</a></div></>
}
