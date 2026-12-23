/** First run: make a workspace, join one, or bring back an identity. And the wait while things arrive. */
import { useEffect, useState } from 'react'
import { closeModal, first, hub, openModal, openSpace, plural, size, useHub, useLive, useUi } from './lib.ts'
import { Confirm, Dev, Dialog, Field, Icon } from './kit.tsx'
import logo from './logo.svg'

/** Four arrows to one point: the sign for the place where people gather. */
const Mark = ({ className }: { className?: string }) => <svg className={className} viewBox="12 12 40 40" fill="currentColor" aria-hidden><path d="M12 12h16v16H12zM36 36h16v16H36zM36 12h16v16H36zM12 36h16v16H12zM28 28h8v8h-8z" /></svg>

type Mode = 'new' | 'join' | 'device' | 'kit' | 'keep'
const TEXT: Record<Exclude<Mode, 'new' | 'keep'>, [string, string, string, string]> = {
  join: ['Join with a link', 'Paste the link', 'muster://join/', 'Someone in the workspace makes it for you, under Invite people.'],
  device: ['Add this device', 'Paste the link from your other device', 'muster://device/', 'On the device you already use, open Settings, Your devices, then Add a device.'],
  kit: ['Restore from a recovery kit', 'Paste the kit', 'muster-kit:', 'It is the text you saved from Settings, Your devices. Someone in the workspace has to be online.'],
}
/** Turns this computer into a team's always-on device. */
export function Keep({ done }: { done?: () => void }) {
  const h = useHub(), [code, setCode] = useState(''), [name, setName] = useState(h?.settings.device ?? ''), [gb, setGb] = useState(20), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  return <form className="col g16" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await hub('keep', { code, name, gb }); setCode(''); done?.() } catch (x) { setErr((x as Error).message) } setBusy(false) }}>
    <Field label="Pairing code" note="An owner or admin makes it, under Settings, Always-on device. It works once, for 15 minutes."><input autoFocus value={code} onChange={e => setCode(e.target.value)} placeholder="muster-pair:" spellCheck={false} style={{ fontFamily: 'var(--mono)', fontSize: 13 }} /></Field>
    <div className="row g12"><div className="grow"><Field label="Name for this computer"><input value={name} maxLength={40} onChange={e => setName(e.target.value)} /></Field></div><Field label="Space to use"><select value={gb} onChange={e => setGb(Number(e.target.value))}>{[5, 20, 50, 100, 500].map(n => <option key={n} value={n}>{n} GB</option>)}</select></Field></div>
    {err && <div className="err">{err}</div>}<button className="btn go big" disabled={busy || !code.trim()}>{busy ? 'Pairing' : 'Keep it on for them'}</button></form>
}
/** What this computer holds for others. It cannot name the team, because it cannot read anything. */
export function Keeping() {
  const v = useHub(), [now, set] = useState<typeof v>(), h = now && now.keeping.length === v?.keeping.length ? now : v
  useEffect(() => { const x = setInterval(() => void hub('hub').then(set, () => {}), 3000); return () => clearInterval(x) }, [])
  if (!h?.keeping.length) return null
  return <div className="list1">{h.keeping.map(k => <div key={k.id} className="col g8" style={{ padding: 14 }}><div className="row g12"><Dev kind="keeper" /><span className="grow"><span className="strong" style={{ display: 'block' }}>{k.name} is on</span><span className="small muted">Holding locked messages for {plural(k.people, 'person', 'people')}, {k.on} connected</span></span><button className="btn" onClick={() => openModal(<Confirm bad title="Stop holding messages for this team?" yes="Stop" text="The locked messages stored here are deleted. People keep their own copies." run={() => hub('unkeep', { id: k.id })} />)}>Stop</button></div><div className="prog1"><i style={{ width: Math.max(1, k.used / k.quota * 100) + '%' }} /></div><span className="small muted">{size(k.used)} of {size(k.quota)} used</span></div>)}</div>
}

/** Says so when something on this computer will not open. Nothing is deleted unless the person asks. */
export function Broken() {
  const h = useHub(), [busy, setBusy] = useState('')
  if (!h?.broken.length) return null
  return <div className="list1">{h.broken.map(b => <div key={b.id} className="col g12" style={{ padding: 14 }}><div className="row g12" style={{ alignItems: 'flex-start' }}><Icon n="alert" s={20} /><span className="grow"><span className="strong" style={{ display: 'block' }}>A workspace on this computer did not open</span><span className="small muted" style={{ display: 'block' }}>{b.why} Nothing was deleted. If it keeps happening, get back in from another device of yours, or with your recovery kit.</span></span></div>
    <div className="row g8"><button className="btn" disabled={busy === b.id} onClick={async () => { setBusy(b.id); await hub('retry', { id: b.id }).catch(() => {}); setBusy('') }}>{busy === b.id ? 'Trying' : 'Try again'}</button><button className="btn" onClick={() => openModal(<Confirm bad title="Remove it from this computer?" yes="Remove it" text="Its messages and keys on this computer are deleted. Copies on other devices stay." run={() => hub('forget', { id: b.id })} />)}>Remove it</button></div></div>)}</div>
}

function Form({ go, link = '', inside }: { go: (id: string) => void; link?: string; inside?: boolean }) {
  const h = useHub()
  const [mode, setMode] = useState<Mode>(link.startsWith('muster://device') ? 'device' : link.startsWith('muster-kit') ? 'kit' : link ? 'join' : 'new'), [name, setName] = useState(''), [ws, setWs] = useState(''), [text, setText] = useState(link), [peek, setPeek] = useState<{ name: string; by: string } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { setErr(''); setPeek(null); const x = text.trim(); if (x && mode !== 'new' && mode !== 'keep') void hub('peek', { link: x }).then(setPeek, e => setErr(e.message)) }, [text, mode])
  const run = async (f: () => Promise<string>) => { setBusy(true); setErr(''); try { go(await f()) } catch (e) { setErr((e as Error).message) } setBusy(false) }
  const pick = (m: Mode) => { setMode(m); setErr(''); setText('') }
  const alt = (m: Mode, ic: string, l: string) => m !== mode && <button key={m} className="alt" onClick={() => pick(m)}><Icon n={ic} s={18} /><span className="grow">{l}</span><Icon n="chevron-right" /></button>
  return <>
    {mode === 'new' ? <form className="col g16" onSubmit={e => { e.preventDefault(); void run(() => hub('create', { name: ws, person: name, device: h?.settings.device ?? 'This device' })) }}>
      <Field label="Your name"><input autoFocus value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="As your team knows you" autoComplete="name" /></Field>
      <Field label="Workspace name"><input value={ws} maxLength={60} onChange={e => setWs(e.target.value)} placeholder="Your team or company" /></Field>
      {err && <div className="err">{err}</div>}<button className="btn go big" disabled={busy || !name.trim() || !ws.trim()}>{busy ? 'Creating' : 'Create workspace'}</button></form>
      : mode === 'keep' ? <Keep done={() => pick('new')} /> : <form className="col g16" onSubmit={e => { e.preventDefault(); void run(() => hub('join', { link: text.trim() })) }}><Field label={TEXT[mode][1]} note={TEXT[mode][3]}><input autoFocus value={text} onChange={e => setText(e.target.value)} placeholder={TEXT[mode][2]} spellCheck={false} style={{ fontFamily: 'var(--mono)', fontSize: 13 }} /></Field>
        {peek && <div className="list1"><div className="row g12" style={{ padding: 12 }}><span className="av" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{peek.name[0]?.toUpperCase()}</span><span className="grow"><span className="strong">{peek.name}</span>{peek.by && <span className="small muted" style={{ display: 'block' }}>{peek.by} invited you</span>}</span><Icon n="check" /></div></div>}
        {err && <div className="err">{err}</div>}<button className="btn go big" disabled={busy || !peek}>{busy ? 'Connecting' : mode === 'join' ? 'Join' : mode === 'device' ? 'Add this device' : 'Restore'}</button></form>}
    <div className="col"><hr style={{ marginBottom: 8 }} />{alt('new', 'plus', 'Create a workspace')}{alt('join', 'link', 'Join with a link')}{alt('device', 'laptop', 'Add this device to an account you have')}{!inside && alt('kit', 'key', 'Restore from a recovery kit')}{!inside && alt('keep', 'server', 'Keep this computer on for a team')}</div>
  </>
}
export const AddSpace = ({ link = '' }: { link?: string }) => <Dialog title="Add a workspace"><Broken /><Form inside link={link} go={id => { closeModal(); openSpace(id) }} /></Dialog>

export function Start({ link = '' }: { link?: string }) {
  const h = useHub()
  return <div className="start"><div className="form"><div className="row g12"><img src={logo} width={40} height={40} alt="" /><h2>Muster</h2></div><div className="col g8"><h1>Your team’s chat, kept on your team’s devices.</h1><p className="muted">Channels, calls, files and notes. No account to make, and no company in the middle.</p></div><Broken /><Keeping /><Form link={link} go={openSpace} /></div>
    <div className="stage"><Mark className="big" /><div className="isle"><header><h3>What this device is doing</h3></header><div style={{ padding: '8px 0' }}>{([['key', 'Making keys that never leave it', 'Your identity is a key, not an account'], ['laptop', 'Keeping its own full copy', 'Everything works with no internet'], ['link', 'Looking for teammates directly', h?.settings.relays === 'off' ? 'On this network only' : 'On this network first, then across the internet'], ['lock', 'Locking every message', 'Only people in a conversation can open it']] as const).map(([ic, l, n]) => <div className="st2" key={l}><Icon n={ic} s={20} /><span><span className="strong" style={{ display: 'block' }}>{l}</span><span className="small muted">{n}</span></span></div>)}</div></div></div></div>
}

/** Between accepting a link and being a member. */
export function Joining() {
  const p = useLive('progress', undefined, ['state', 'peers', 'people', 'unread', 'files']), h = useHub(), ws = useUi(u => u.ws)
  const [name, setName] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => { if (p?.person && !name) setName(p.person) }, [p?.person])
  if (!p) return null
  const own = p.kind !== 'person', need = !own || !p.person
  const finish = async () => { setBusy(true); setErr(''); try { await hub('finish', { id: ws, person: name, device: h?.settings.device ?? 'This device' }); openSpace(ws) } catch (e) { setErr((e as Error).message) } setBusy(false) }
  const cancel = async () => { await hub('forget', { id: ws }); openSpace('') }
  const steps: [string, boolean, string][] = [['Find someone who is online', p.links > 0, p.links ? `Connected to ${plural(p.links, 'device')}` : p.by ? `Looking for ${p.by} and the others` : 'Looking for the others'], ['Check the membership list', p.people > 0, p.people ? `${plural(p.people, 'person', 'people')} in ${p.name}` : 'Every entry is signed and checked here'], [own ? 'Unlock your messages' : 'Take your place', p.ready && !p.why, p.why ? 'Not possible' : p.ready ? 'Ready' : p.links ? 'Almost there' : 'Waiting']]
  if (p.mode === 'removed') return <div className="start"><div className="form"><h1>{p.why ? `This device is not in ${p.name}` : `You are no longer in ${p.name}`}</h1><p className="muted">{p.why || 'Someone with permission removed this device or person.'}</p><button className="btn big" onClick={cancel}>Remove it from this device</button></div><div className="stage" /></div>
  return <div className="start"><div className="form"><h1>{own ? 'Setting up this device' : `Joining ${p.name}`}</h1>
    <div className="col g20">{steps.map(([l, ok, n], i) => <div key={l} className="col g8"><div className="row g12"><span className="strong grow">{l}</span><span className="small muted">{n}</span>{ok && <Icon n="check" />}</div><div className="prog1"><i style={{ width: ok ? '100%' : i === 0 || steps[i - 1][1] ? '35%' : '0' }} /></div></div>)}</div>
    {need && <Field label="Your name" note="People see this next to your messages."><input autoFocus value={name} maxLength={60} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && p.ready && name.trim()) void finish() }} placeholder="As your team knows you" /></Field>}
    {(err || p.why) && <div className="err">{err || p.why}</div>}
    {!p.why && <button className="btn go big" disabled={busy || !p.ready || !name.trim()} onClick={finish}>{p.ready ? own ? `Continue as ${first(name) || 'you'}` : 'Start reading' : 'Waiting for the others'}</button>}
    {!p.links && !p.why && <p className="small muted">This needs one other person, or the team's always-on device, to be running Muster right now. You can leave this open.</p>}
    <button className="link" style={{ alignSelf: 'flex-start' }} onClick={cancel}>Cancel</button></div>
    <div className="stage"><Mark className="big" /><div className="isle"><header><h3>What happens now</h3></header><div style={{ padding: '8px 0' }}>{([['shield', 'Keys come from a teammate, not a server', 'The link proves you were invited'], ['download', 'Messages copy over in the background', p.messages ? `${plural(p.messages, 'message')} so far` : 'You can read while the rest arrives'], ['eye', 'Check it is really them', 'Compare six safety words from anyone’s profile']] as const).map(([ic, l, n]) => <div className="st2" key={l}><Icon n={ic} s={20} /><span><span className="strong" style={{ display: 'block' }}>{l}</span><span className="small muted">{n}</span></span></div>)}</div></div></div></div>
}
