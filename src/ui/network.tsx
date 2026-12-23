/**
 * The network section, and the panel that explains any one thing in it. Every view keeps one habit:
 * a verdict in a sentence, then the evidence, then the raw record. And it says only what this device knows:
 * others tell it what they hold, so it can count copies, but it cannot see links between two other devices.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { api, clock, copy, exact, first, go, list, openMenu, openModal, plural, show, size, toast, useLive, useLiveOr, useTick, useUi, when, whenLong, type Q } from './lib.ts'
import { Avatar, ChanIcon, Dev, Emoji, Icon, IconButton, Items, Machine, tip, useTeam, type Team } from './kit.tsx'
import { SidePanel, Top } from './conversation.tsx'
import { SafetyWords } from './dialogs.tsx'
import { plain } from './text.ts'

type Node = Q<'network'>['nodes'][number]
type Entry = Q<'activity'>['list'][number]
const LIVE = ['peers', 'state', 'unread', 'conv:*', 'reach:*', 'files']

const stamp = (t: number) => { const s = when(t); return s.includes(':') ? s : `${s}, ${clock(t)}` }
export const since = (at: number) => { if (!at) return 'not yet'; const s = Math.max(0, (Date.now() - at) / 1000); return s < 10 ? 'just now' : s < 60 ? `${Math.floor(s)} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 43_200 ? `${Math.floor(s / 3600)} h ago` : whenLong(at) }
const route = (p: { kind: string; rtt: number } | null) => (!p ? '' : ({ lan: 'Same network', direct: 'Direct', relay: 'Through a relay' }[p.kind] ?? 'Connected') + (p.rtt >= 1 ? `, ${Math.round(p.rtt)} ms` : ''))
/** Being away is ordinary here, so it is grey. Red is kept for things that are wrong. */
function stateOf(n: Node): [string, string] {
  const gap = n.of - n.have
  if (n.here) return ['', 'This device']
  if (n.online) return gap || n.extra ? ['wait', 'Catching up'] : ['', 'Up to date']
  return !n.stated && !n.seen ? ['off', 'Not seen yet'] : gap ? ['off', 'Waiting'] : ['off', 'Offline']
}
const short = (n: { name: string; person: string }, t: Team) => (n.person ? first(t.name(n.person)) : n.name)
const part = (n: { have: number; of: number }) => (n.of ? Math.floor(n.have / n.of * 100) : 100)
const Holds = ({ n }: { n: { have: number; of: number } }) => <span className="holds"><span className="pbar"><i style={{ width: part(n) + '%' }} /></span><span className="num">{part(n)}%</span></span>
const Verdict = ({ k = '', icon, title, children, end }: { k?: string; icon: string; title: ReactNode; children?: ReactNode; end?: ReactNode }) => <div className={'verdict ' + k}><span className="vi"><Icon n={icon} s={18} /></span><div className="grow"><h2>{title}</h2>{children && <p>{children}</p>}</div>{end}</div>
const Raw = ({ of, data }: { of: [string, ReactNode][]; data: unknown }) => {
  const [on, set] = useState(false)
  return <section><h4><button className="link" aria-expanded={on} onClick={() => set(!on)}>{on ? 'Hide the raw record' : 'Show the raw record'}</button><span className="grow" />{on && <button className="link" onClick={() => { copy(JSON.stringify(data, null, 2)) }}>Copy as JSON</button>}</h4>{on && <dl className="kv">{of.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd className="rec">{v}</dd></div>)}</dl>}</section>
}

// --- the one status in the sidebar ------------------------------------------------------------------

export function Sync() {
  const t = useTeam(), link = useUi(u => u.link), here = useUi(u => u.route[0] === 'net'), net = useLive('network', undefined, LIVE)
  const others = t.s.people.filter(p => p.active && !p.bot && !p.me), on = others.filter(p => p.online), keeper = t.s.keepers.find(k => k.online) ?? t.s.keepers[0], alone = !on.length && !keeper?.online
  // Connections drop and come back all the time. Wait before saying so.
  const [late, setLate] = useState(alone)
  useEffect(() => { if (!alone) { setLate(false); return } const x = setTimeout(setLate, 3000, true); return () => clearTimeout(x) }, [alone])
  const behind = net?.nodes.reduce((n, x) => n + (x.online ? x.extra : 0), 0) ?? 0
  const [k, word] = !link ? ['bad', 'Muster has stopped'] : !others.length && !keeper ? ['off', 'Just you so far'] : alone ? ['off', !navigator.onLine ? 'You are offline' : late ? 'Nobody else is online' : 'Looking for the others'] : behind > 20 ? ['wait', `Catching up, ${behind.toLocaleString()} to go`] : ['', on.length ? `In step with ${plural(on.length, 'teammate')}` : `In step with ${keeper?.name ?? 'the others'}`]
  const open = (e: React.MouseEvent) => openMenu({ el: e.currentTarget, up: true }, <Items items={[{ title: 'Last heard from' }, ...(net?.nodes ?? []).filter(n => !n.here).sort((a, b) => Number(b.online) - Number(a.online) || b.seen - a.seen).slice(0, 12).map(n => ({ label: n.name, left: <Dev kind={n.kind} on={n.online} />, note: `${stateOf(n)[1]}, ${since(n.seen)}`, run: () => go(['net'], { k: 'device', id: n.id }) })), '-', { label: 'Open Network', icon: 'network', run: () => go(['net']) }]} />)
  return <button className={'sync ' + (here ? 'on' : '')} onClick={open} {...tip('Who is in step with this device')} aria-label={word}><span className={'st ' + k} /><span className="grow cut">{word}{keeper && <span className="meta cut" style={{ display: 'block' }}>{keeper.name} is {keeper.online ? 'on' : 'out of reach'}</span>}</span><Icon n="chevron-up" s={12} /></button>
}

// --- the section ----------------------------------------------------------------------------------------

export function Net({ tab }: { tab: string }) {
  const panel = useUi(u => u.panel)
  return <><div className="view"><header className="head tabs"><h3>Network</h3><nav className="tabs" aria-label="Views">{([['', 'Devices'], ['coverage', 'Coverage'], ['activity', 'Activity'], ['keys', 'Keys and trust']] as const).map(([k, l]) => <button key={k} className={'t ' + (tab === k ? 'on' : '')} aria-current={tab === k} onClick={() => go(k ? ['net', k] : ['net'], null)}>{l}</button>)}</nav><span className="grow" /><IconButton n="settings" label="Connection settings" s={18} big onClick={() => go(['settings', 'network'])} /></header>
    <div className="net scroll">{tab === 'coverage' ? <Coverage /> : tab === 'activity' ? <Activity /> : tab === 'keys' ? <Keys /> : <Devices />}</div></div>{panel && <SidePanel />}</>
}

/** Works out every hash and signature on this device again, a few hundred records at a time. */
function CheckLog({ done }: { done: (r: { n: number; erased: number; bad: { id: string; why: string }[] }) => void }) {
  const [at, set] = useState<[number, number] | null>(null)
  const run = async () => {
    let from = 0, n = 0, erased = 0
    const bad: { id: string; why: string }[] = []
    set([0, 1])
    try { do { const r = await api('verifyLog', { from }); n += r.checked; erased += r.erased; bad.push(...r.bad); from = r.next; set([n, r.total]) } while (from); done({ n, erased, bad }) } catch (e) { toast((e as Error).message, { bad: true }) }
    set(null)
  }
  return <button className="btn" disabled={!!at} onClick={run}><Icon n="seal" />{at ? `Checking ${at[0].toLocaleString()} of ${Math.max(at[0], at[1]).toLocaleString()}` : 'Check the whole log'}</button>
}

function Devices() {
  const t = useTeam(), net = useLive('network', undefined, LIVE), pulse = useLive('pulse', { hours: 24 }, ['conv:*', 'state', 'files']), sel = useUi(u => (u.panel?.k === 'device' ? u.panel.id : ''))
  const [log, setLog] = useState<{ n: number; erased: number; bad: { id: string; why: string }[] } | null>(null)
  useTick(5000)
  if (!net) return null
  const others = net.nodes.filter(n => !n.here), short1 = others.filter(n => n.have < n.of), busy = short1.filter(n => n.online), open = (n: Node) => show(sel === n.id ? null : { k: 'device', id: n.id })
  const by = (k: string) => others.filter(n => n.route?.kind === k).length, up = others.filter(n => n.online).length
  const check = <CheckLog done={setLog} />
  return <>
    {!others.length ? <Verdict k="warn" icon="alert" title="This is the only copy" end={check}>If this computer is lost, the history goes with it. Invite someone, or add an always-on device, and it is kept in both places.</Verdict>
      : busy.length ? <Verdict k="wait" icon="clock" title={`Catching up with ${list(busy.slice(0, 3).map(n => n.name))}`} end={check}>They are connected and still receiving what they missed.</Verdict>
        : short1.length ? <Verdict k="wait" icon="clock" title={`${plural(others.length - short1.length + 1, 'device')} ${others.length === short1.length ? 'has' : 'have'} everything, ${short1.length} ${short1.length === 1 ? 'is' : 'are'} waiting`} end={check}>{list(short1.slice(0, 3).map(n => n.name))} {short1.length === 1 ? 'catches' : 'catch'} up on the next connection, from any device that is on, not only this one.</Verdict>
          : <Verdict icon="check" title={`All ${net.nodes.length} devices have everything`} end={check}>Each one has told this device that it holds the full history it is allowed to see.</Verdict>}
    {log && <div className={'note1 ' + (log.bad.length ? 'bad' : '')}><Icon n={log.bad.length ? 'alert' : 'seal'} s={18} /><span className="grow">{log.bad.length ? `${plural(log.bad.length, 'record')} of ${log.n.toLocaleString()} did not check out.` : `${log.n.toLocaleString()} records checked on this device just now. Every signature and hash matches.`}{log.erased > 0 && ` ${plural(log.erased, 'message')} had been erased, and the signed ${log.erased === 1 ? 'header' : 'headers'} still ${log.erased === 1 ? 'checks' : 'check'}.`}</span>{log.bad.slice(0, 3).map(b => <button key={b.id} className="link" onClick={() => show({ k: 'record', id: b.id })}>{b.why}</button>)}<IconButton n="x" s={12} label="Dismiss" onClick={() => setLog(null)} /></div>}
    {pulse && <div className="facts4"><div><b>{pulse.messages.toLocaleString()}</b><span>messages here, in full</span></div><div><b>{pulse.records.toLocaleString()}</b><span>signed records, {size(pulse.bytes)}</span></div><div><b>{size(pulse.pieceBytes)}</b><span>of files on this device</span></div><div><b>{up} of {others.length}</b><span>{up ? list([by('lan') && `${by('lan')} on this network`, by('direct') && `${by('direct')} direct`, by('relay') && `${by('relay')} through a relay`].filter(Boolean) as string[]) || 'connected' : 'devices connected'}</span></div></div>}
    <div className="two1"><section className="bx"><header><h3 className="grow">Connections from this device</h3></header><Links nodes={net.nodes} sel={sel} open={open} /><div className="key4" style={{ padding: '0 16px 14px' }}><span><i />Direct</span><span><i className="relay" />Through a relay, still locked</span><span><i className="off" />Not connected</span></div></section>
      {pulse && <Hours v={pulse.hours} />}</div>
    <section className="bx"><header><h3 className="grow">All devices</h3></header><table className="tbl"><thead><tr><th>Device</th><th>State</th><th className="hide-n">Route</th><th>Holds</th><th className="num">Last heard</th></tr></thead><tbody>
      {[...net.nodes].sort((a, b) => Number(b.here) - Number(a.here) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)).map(n => { const [k, w] = stateOf(n); return <tr key={n.id} className={sel === n.id ? 'on' : ''} tabIndex={0} onClick={() => open(n)} onKeyDown={e => { if (e.key === 'Enter') open(n) }}><td><span className="row g8"><Dev kind={n.kind} on={n.online} /><span className="strong cut">{n.name}</span></span></td><td><span className={'st ' + k}>{w}</span></td><td className="muted hide-n">{n.here ? '' : route(n.route) || 'None'}</td><td>{n.here ? <span className="muted">Everything here</span> : <Holds n={n} />}</td><td className="num muted">{n.here ? '' : since(n.seen)}</td></tr> })}
    </tbody></table></section></>
}

/** This device in the middle, and only the links it has itself. Places stay fixed, so a device is always where it was. */
function Links({ nodes, sel, open }: { nodes: Node[]; sel: string; open: (n: Node) => void }) {
  const t = useTeam(), me = nodes.find(n => n.here), all = nodes.filter(n => !n.here).sort((a, b) => (a.id < b.id ? -1 : 1)), two = all.length > 12
  const at = (i: number) => { const a = (i / all.length) * 2 * Math.PI - Math.PI / 2 + .42, r = two && i % 2 ? .62 : 1; return [50 + 41 * r * Math.cos(a), 47 + 35 * r * Math.sin(a)] }
  const tile = (n: Node, x: number, y: number) => <button key={n.id} className={`nd ${n.here ? 'me' : ''} ${n.online ? '' : 'off'} ${sel === n.id ? 'on' : sel ? 'dim' : ''}`} style={{ left: x + '%', top: y + '%' }} onClick={() => open(n)} aria-label={`${n.name}, ${stateOf(n)[1]}`} data-tip={`${n.name}: ${stateOf(n)[1].toLowerCase()}, holds ${part(n)}%`}><Machine kind={n.kind} p={t.people.get(n.person)} on={n.online || n.here} big={n.here} />{(all.length < 25 || n.here) && <span className="cap">{n.here ? 'This device' : short(n, t)}{!n.here && n.route && n.route.rtt >= 1 && <small>{Math.round(n.route.rtt)} ms</small>}</span>}</button>
  return <div className="map" style={{ maxWidth: all.length > 8 ? undefined : 560 }}><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{all.map((n, i) => { const [x, y] = at(i); return <line key={n.id} x1={x} y1={y} x2={50} y2={47} vectorEffect="non-scaling-stroke" className={`lk ${!n.online ? 'off' : n.route?.kind === 'relay' ? 'relay' : ''} ${sel && sel !== n.id ? 'dim' : ''}`} /> })}</svg>{all.map((n, i) => tile(n, at(i)[0], at(i)[1]))}{me && tile(me, 50, 47)}</div>
}

function Hours({ v }: { v: Q<'pulse'>['hours'] }) {
  const [at, set] = useState(-1), top = Math.max(1, ...v.map(h => h.mine + h.theirs)), now = Date.now(), hour = (i: number) => new Date(now - (v.length - i) * 3_600_000).toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit' }), h = v[at], sum = v.reduce((n, x) => n + x.mine + x.theirs, 0)
  return <section className="bx"><header><h3 className="grow">Last 24 hours</h3><span className="meta" style={{ paddingRight: 8 }}>{h ? `From ${hour(at)}: ${h.theirs} in, ${h.mine} yours` : `${sum.toLocaleString()} records`}</span></header>
    <div className="bars" role="img" aria-label={`${sum} records arrived in the last 24 hours`} onMouseLeave={() => set(-1)}>{v.map((x, i) => <div key={i} onMouseEnter={() => set(i)}>{x.theirs > 0 && <i className="b" style={{ height: `${Math.max(3, x.theirs / top * 100)}%` }} />}{x.mine > 0 && <i style={{ height: `${Math.max(3, x.mine / top * 100)}%` }} />}{!x.mine && !x.theirs && <i className="z" />}</div>)}</div>
    <div className="axis"><span>{hour(0)}</span><span>Now</span></div><div className="key4" style={{ padding: '0 16px 14px' }}><span><i className="sq b" />From others</span><span><i className="sq" />Written here</span></div></section>
}

// --- coverage ---------------------------------------------------------------------------------------------

function Coverage() {
  const t = useTeam(), v = useLive('coverage', undefined, LIVE), sel = useUi(u => (u.panel?.k === 'cell' ? u.panel.stream + u.panel.dev : ''))
  if (!v) return null
  const rows = [...v.rows].sort((a, b) => Number(b.kind === 'control') - Number(a.kind === 'control') || b.last - a.last), cells = v.rows.flatMap(r => r.cells.filter(c => c.may)), full = v.rows.flatMap(r => r.cells.filter(c => c.may && c.have >= r.all)).length
  return <>
    <Verdict k={full === cells.length ? '' : 'wait'} icon={full === cells.length ? 'check' : 'clock'} title={full === cells.length ? 'Every channel is complete on every device' : `${full} of ${cells.length} copies are complete`}>A copy is one channel on one device. A number is how many records that device has not said it holds yet.</Verdict>
    <section className="bx" style={{ overflow: 'hidden' }}><div className="cov scroll" style={{ gridTemplateColumns: `minmax(168px, 1.6fr) repeat(${v.devices.length}, minmax(58px, 1fr))` }}>
      <span className="hd" />{v.devices.map(d => <button key={d.id} className="hd" onClick={() => show({ k: 'device', id: d.id })} data-tip={d.name}><Dev kind={d.kind} on={d.online} /><span className="cut">{d.here ? 'This one' : short(d, t)}</span></button>)}
      {rows.map(r => { const c = t.channels.get(r.conv); return [<span className="nm" key={r.stream}>{r.kind === 'control' ? <Icon n="users" /> : c ? <ChanIcon c={c} /> : <Icon n="hash" />}<span className="cut">{r.kind === 'control' ? 'People and keys' : t.title(c)}</span></span>, ...r.cells.map((x, i) => { const d = v.devices[i], gap = r.all - x.have, id = r.stream + d.id, w = r.all ? x.have / r.all * 100 : 100
        return <button key={id} className={`c ${!x.may ? 'no' : gap <= 0 ? 'all' : 'some'} ${sel === id ? 'on' : ''}`} disabled={!x.may} style={{ '--w': w + '%' } as React.CSSProperties} onClick={() => show({ k: 'cell', stream: r.stream, dev: d.id })} data-tip={!x.may ? `${d.name} may not see this` : gap <= 0 ? `${d.name} holds all ${r.all.toLocaleString()} records` : `${d.name} holds ${x.have.toLocaleString()} of ${r.all.toLocaleString()} records`}>{x.may && (gap <= 0 ? <Icon n="check" s={12} /> : gap.toLocaleString())}</button> })] })}
    </div></section>
    <div className="key4"><span><i className="sq ok" />Complete</span><span><i className="sq half" />Part of it, with the number still to come</span><span><i className="sq no" />Not allowed to see it</span></div></>
}

// --- activity ----------------------------------------------------------------------------------------------

const KIND: Record<string, string> = { create: 'people', rename: 'people', policy: 'people', profile: 'people', invite: 'people', revoke: 'people', join: 'people', role: 'people', remove: 'people', device: 'devices', undevice: 'devices', 'invite-device': 'devices', keeper: 'devices', unkeeper: 'devices', epoch: 'keys', identity: 'keys', vouch: 'keys', 'channel-key': 'keys' }
const ICON: Record<string, string> = { people: 'users', devices: 'laptop', keys: 'key', channels: 'hash' }
function say(e: Entry, t: Team): string {
  const who = e.target ? t.name(e.target) : '', c = t.channels.get(e.conv), ch = c ? (c.kind === 'dm' ? 'a conversation' : '#' + t.title(c)) : 'a channel'
  return ({ create: `created ${e.note}`, rename: `renamed the workspace to ${e.note}`, policy: `changed who can invite people`, profile: 'updated their profile', invite: `made an invite link${e.note === 'guest' ? ' for a guest' : ''}`, 'invite-device': 'started adding a device of their own', revoke: 'cancelled an invite', join: `joined with ${e.note}`, device: `added ${e.note}`, undevice: `removed the device ${e.note}`, identity: 'got a new account key, after a device was removed', role: `made ${who} ${e.note === 'admin' ? 'an admin' : 'a ' + e.note}`, remove: `removed ${who} from the workspace`, epoch: Number(e.note) ? `changed the team key, leaving out ${plural(Number(e.note), 'device')}` : 'made a new team key', keeper: `added the always-on device ${e.note}`, unkeeper: `removed the always-on device ${e.note}`, vouch: `checked the safety words of ${who}`, channel: c?.kind === 'dm' ? 'started a conversation' : `created ${ch}`, 'channel-add': `added ${who} to ${ch}`, 'channel-drop': `removed ${who} from ${ch}`, 'channel-key': `gave ${ch} a new key for ${plural(Number(e.note), 'person', 'people')}`, 'channel-archive': `${e.on ? 'archived' : 'reopened'} ${ch}`, 'channel-set': `changed the details of ${ch}` } as Record<string, string>)[e.t] ?? e.t
}
function Activity() {
  const t = useTeam(), [kind, setKind] = useState(''), [more, setMore] = useState(200), v = useLive('activity', { limit: more }, ['state', 'conv:*']), net = useLive('network', undefined, LIVE), sel = useUi(u => (u.panel?.k === 'record' ? u.panel.id : ''))
  if (!v) return null
  const names = new Map(net?.nodes.map(n => [n.id, n.name])), all = v.list.filter(e => !kind || (KIND[e.t] ?? 'channels') === kind), no = v.list.filter(e => !e.ok).length
  return <>
    <Verdict icon="seal" title={`${plural(v.all, 'signed change')} to people, devices, keys and channels`}>{no ? `${plural(no, 'change')} came from someone without the right to make it, and had no effect. ` : 'Each was made by someone with the right to make it. '}This is what has reached this device. Something done on a device that is offline may still be on its way.</Verdict>
    <div className="row g6 wrap">{([['', 'Everything'], ['people', 'People'], ['devices', 'Devices'], ['keys', 'Keys'], ['channels', 'Channels']] as const).map(([k, l]) => <button key={k} className={'chip ' + (kind === k ? 'on' : '')} onClick={() => setKind(k)}>{l}</button>)}</div>
    <section className="bx"><table className="tbl"><thead><tr><th>When</th><th>Who</th><th>What changed</th><th className="hide-n">Signed by</th></tr></thead><tbody>{all.map(e => { const d = t.people.get(e.person); return <tr key={e.id + e.target} data-rec={e.id} className={sel === e.id ? 'on' : ''} tabIndex={0} onClick={() => show(sel === e.id ? null : { k: 'record', id: e.id })} onKeyDown={x => { if (x.key === 'Enter') show({ k: 'record', id: e.id }) }}><td className="muted" title={exact(e.at)}>{stamp(e.at)}</td><td><span className="row g8"><Avatar p={d} k="s" /><span className="cut">{t.name(e.person)}</span></span></td><td className="wide"><span className="row g8"><span className="faint"><Icon n={ICON[KIND[e.t] ?? 'channels']} /></span><span className="cut">{say(e, t).replace(/^./, x => x.toUpperCase())}</span>{!e.ok && <span className="tag bad">No effect: {e.why}</span>}</span></td><td className="hide-n muted"><span className="cut" style={{ display: 'block' }}>{names.get(e.dev) ?? 'A removed device'}</span></td></tr> })}</tbody></table></section>
    {v.all > v.list.length && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(more + 400)}>Show older changes</button>}</>
}

// --- keys and trust --------------------------------------------------------------------------------------------

/** Easier to compare by eye in groups. */
const groups = (hex: string, n = 32) => hex.slice(0, n).replace(/(.{4})(?=.)/g, '$1 ')
function Keys() {
  const t = useTeam(), v = useLive('keys', undefined, ['state', 'conv:*']), sel = useUi(u => (u.panel?.k === 'person' ? u.panel.id : ''))
  if (!v) return null
  const people = t.s.people.filter(p => p.active && !p.bot && !p.me).sort((a, b) => Number(a.checked) - Number(b.checked) || a.name.localeCompare(b.name)), ok = people.filter(p => p.checked).length
  return <>
    <Verdict k={v.stale ? 'warn' : ok < people.length ? 'wait' : ''} icon="shield" title={v.stale ? 'The team key is about to change' : ok === people.length && people.length ? 'You have checked everyone' : `You have checked ${ok} of ${plural(people.length, 'teammate')}`}>{v.stale ? 'Someone was removed. The next message uses a new key that they do not have.' : 'An invite link proves that someone was invited. Comparing six words over a call proves who holds the keys.'}</Verdict>
    <section className="bx"><header><h3 className="grow">People</h3></header><table className="tbl"><thead><tr><th>Person</th><th className="num">Devices</th><th>Checked by you</th><th className="hide-n">Checked by others</th><th /></tr></thead><tbody>{people.map(p => <tr key={p.id} className={sel === p.id ? 'on' : ''} onClick={() => show(sel === p.id ? null : { k: 'person', id: p.id })}><td><span className="row g8"><Avatar p={p} k="s" /><span className="strong cut">{p.name}</span>{p.role !== 'member' && <span className="tag">{p.role}</span>}</span></td><td className="num">{p.devices}</td><td>{p.checked ? <span className="st">Checked</span> : <span className="st off">{p.lapsed ? 'Before their key changed' : 'Not yet'}</span>}</td><td className="muted hide-n">{list(p.vouched.slice(0, 2).map(x => first(t.name(x)))) || 'Nobody yet'}</td><td className="num"><button className="link" onClick={e => { e.stopPropagation(); openModal(<SafetyWords p={p} />) }}>{p.checked ? 'See the words' : p.lapsed ? 'Compare again' : 'Compare words'}</button></td></tr>)}</tbody></table></section>
    <div className="two1 even"><section className="bx"><header><h3 className="grow">Team key</h3><span className="meta" style={{ paddingRight: 8 }}>{v.team.length > 1 ? `Changed ${plural(v.team.length - 1, 'time')}` : 'The first one'}</span></header><div className="steps1" style={{ padding: '14px 16px 2px' }}>{v.team.slice(0, 8).map(k => <div key={k.id}><span><b className="strong">Key {k.n}{k.now ? ', in use now' : ''}</b><br /><span className="muted">{k.without.length ? `${first(t.name(k.person))} made it to leave out ${list(k.without.slice(0, 3).map(x => x.name))}` : `Made by ${t.name(k.person)}`}{!k.have && '. This device does not hold it'}</span></span><span className="meta">{when(k.at)}</span></div>)}</div></section>
      <section className="bx"><header><h3 className="grow">Conversations with their own key</h3></header>{v.channels.length ? <table className="tbl still"><thead><tr><th>Conversation</th><th className="num">People</th><th className="num">Key</th></tr></thead><tbody>{v.channels.slice(0, 12).map(k => { const c = t.channels.get(k.conv); return <tr key={k.conv}><td><span className="row g8">{c && <ChanIcon c={c} />}<span className="cut">{t.title(c)}</span></span></td><td className="num">{k.people}</td><td className="num">{k.n}</td></tr> })}</tbody></table> : <p className="small muted" style={{ padding: 16 }}>Private channels and direct messages get a key of their own. There are none yet.</p>}</section></div>
    <section className="bx"><header><h3 className="grow">This device</h3><button className="link" style={{ paddingRight: 8 }} onClick={() => copy(v.mine)}>Copy</button></header><dl className="kv" style={{ padding: 16 }}><dt>Signs as</dt><dd className="rec">{groups(v.mine, 64)}</dd><dt>Private key</dt><dd>Made on this computer, and never sent anywhere</dd><dt>Signatures</dt><dd>ECDSA, P-384</dd><dt>Messages</dt><dd>AES-256-GCM</dd><dt>Sharing keys</dt><dd>ECDH P-384 with ML-KEM-768, so a future quantum computer has to break both</dd></dl></section></>
}

// --- panels ------------------------------------------------------------------------------------------------------

export function DevicePanel({ id, close }: { id: string; close: () => void }) {
  const t = useTeam(), n = useLive('network', undefined, LIVE)?.nodes.find(x => x.id === id), v = useLive('coverage', undefined, LIVE)
  useTick(5000)
  if (!n) return <Top title="Device" close={close} />
  const [, w] = stateOf(n), gap = n.of - n.have, i = v?.devices.findIndex(d => d.id === id) ?? -1, p = t.people.get(n.person), keeper = n.kind === 'keeper'
  const rows = (v?.rows ?? []).filter(r => i >= 0 && r.cells[i].may).map(r => ({ r, x: r.cells[i], gap: r.all - r.cells[i].have })).sort((a, b) => b.gap - a.gap || b.r.last - a.r.last)
  return <><Top title="Device" close={close} /><div className="insp scroll">
    <div className="row g12"><Dev kind={n.kind} on={n.online} k="l" /><div className="grow"><h2 className="cut">{n.name}</h2><div className="small muted">{keeper ? 'Always-on device' : p ? <button className="link" onClick={() => show({ k: 'person', id: p.id })}>{p.name}</button> : ''}</div></div></div>
    <Verdict k={n.online && !gap ? '' : 'wait'} icon={n.here || (n.online && !gap) ? 'check' : n.online ? 'clock' : 'offline'} title={n.here ? 'This is the device you are using' : gap ? `${w}. ${plural(gap, 'record')} still to come` : `${w}. It holds everything it may see`}>{n.here ? 'Everything in Network is told from here.' : gap && !n.online ? 'It gets them on its next connection, from any device that is on.' : keeper ? 'It keeps locked copies and cannot open them.' : n.online ? '' : `Last heard ${since(n.seen)}.`}</Verdict>
    <section><h4>Connection<span className="grow" /></h4><dl className="kv"><dt>Route</dt><dd>{n.here ? 'Here' : route(n.route) || 'None now'}</dd>{n.online && !n.here && <><dt>Connected</dt><dd>{since(n.since)}, {n.out ? 'this device called it' : 'it called this device'}</dd></>}{!n.here && <><dt>Last heard</dt><dd>{since(n.seen)}</dd></>}<dt>Added</dt><dd>{new Date(n.added).toLocaleDateString(navigator.language, { day: 'numeric', month: 'long', year: 'numeric' })}</dd>{n.store && <><dt>Stores</dt><dd>{size(n.store.bytes)} of {size(n.store.quota)}, {plural(n.store.events, 'record')}</dd></>}</dl></section>
    {!n.here && <section><h4>What it holds<span className="grow" /><span>{part(n)}%</span></h4><div className="col">{rows.slice(0, 14).map(({ r, x, gap }) => { const c = t.channels.get(r.conv); return <button key={r.stream} className="who1" onClick={() => show({ k: 'cell', stream: r.stream, dev: id })}>{r.kind === 'control' ? <Icon n="users" /> : c ? <ChanIcon c={c} /> : <Icon n="hash" />}<span className="grow cut">{r.kind === 'control' ? 'People and keys' : t.title(c)}</span>{gap > 0 ? <Holds n={{ have: x.have, of: r.all }} /> : <span className="good"><Icon n="check" s={14} /></span>}</button> })}</div></section>}
    <Raw data={n} of={[['Device', n.id], ['Network id', n.node], ['Holds', `${n.have} of ${n.of} records`], ['Has extra', String(n.extra)]]} />
  </div></>
}

export function CellPanel({ stream, dev, close }: { stream: string; dev: string; close: () => void }) {
  const t = useTeam(), v = useLive('coverage', undefined, LIVE), r = v?.rows.find(x => x.stream === stream), i = v?.devices.findIndex(x => x.id === dev) ?? -1, d = v?.devices[i], x = r?.cells[i]
  useTick(5000)
  if (!v || !r || !d || !x) return <Top title="Copy" close={close} />
  const c = t.channels.get(r.conv), gap = r.all - x.have, name = r.kind === 'control' ? 'People and keys' : t.title(c), full = v.devices.filter((_, j) => r.cells[j].may && r.cells[j].have >= r.all && v.devices[j].online && j !== i)
  return <><Top title="Copy" sub={name} close={close} /><div className="insp scroll">
    <Verdict k={gap ? 'wait' : ''} icon={gap ? 'clock' : 'check'} title={gap ? `${d.name} has ${x.have.toLocaleString()} of ${r.all.toLocaleString()} records` : `${d.name} has all ${r.all.toLocaleString()} records`}>{gap ? d.online ? 'It is connected, so the rest is on its way.' : `It is offline. ${full.length ? `${list(full.slice(0, 3).map(f => f.here ? 'This device' : f.name))} can bring it up to date when it is back.` : 'Another device with a full copy has to be on when it returns.'}` : d.here ? 'This is your own copy.' : `It said so ${since(x.at)}.`}</Verdict>
    {!d.here && <div className="col g6"><Holds n={{ have: x.have, of: r.all }} /></div>}
    <dl className="kv"><dt>Kind</dt><dd>{r.kind === 'control' ? 'The signed list of members, devices and keys' : r.kind === 'public' ? 'Public channel. Every member holds a copy' : r.kind === 'dm' ? 'Direct message. Only the people in it hold a copy' : 'Private channel. Only its people hold a copy'}</dd><dt>Last change</dt><dd>{r.last ? whenLong(r.last) : 'None'}</dd><dt>Last statement</dt><dd>{d.here ? 'Here' : x.at ? whenLong(x.at) : 'None yet'}</dd>{x.extra > 0 && <><dt>Has extra</dt><dd>{plural(x.extra, 'record')} not here yet</dd></>}</dl>
    <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => show({ k: 'device', id: dev })}><Icon n="laptop" />Everything on this device</button>
    <Raw data={{ ...r, cells: undefined, device: d, cell: x }} of={[['Stream', stream], ['Device', dev], ['Open heads', String(r.heads)]]} />
  </div></>
}

/** Any signed record: a message, or a change to people, devices, keys or channels. */
export function Inspector({ id, message, close }: { id: string; message?: boolean; close: () => void }) {
  const t = useTeam(), { v, err } = useLiveOr('inspect', { id }, LIVE), who = useLiveOr('whoHas', { id: message ? id : '' }, LIVE).v, acts = useLive('activity', { limit: 500 }, ['state'], message)
  useTick(10_000)
  // Up and down move to the neighbour, so several can be read without closing the panel.
  const step = (d: number) => {
    const all = message ? [...document.querySelectorAll<HTMLElement>('.main > .view [data-m]')].map(e => e.dataset.m!) : [...new Set([...document.querySelectorAll<HTMLElement>('.main > .view [data-rec]')].map(e => e.dataset.rec!))], to = all[all.indexOf(id) + d]
    if (!to || !all.includes(id)) return
    show({ k: message ? 'who' : 'record', id: to })
    document.querySelector(message ? '#m-' + CSS.escape(to) : `[data-rec="${CSS.escape(to)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.altKey || e.ctrlKey || e.metaKey || (document.activeElement as HTMLElement | null)?.closest('input,textarea,[contenteditable=true],.menu')) return; e.preventDefault(); step(e.key === 'ArrowUp' ? -1 : 1) }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  })
  const head = <Top title={message ? 'Details' : 'Signed record'} close={close}><IconButton n="chevron-up" label="Previous" k="↑" s={14} big onClick={() => step(-1)} /><IconButton n="chevron-down" label="Next" k="↓" s={14} big onClick={() => step(1)} /></Top>
  if (!v) return <>{head}{err && <p className="page muted">{err}</p>}</>
  const m = who?.message, r = who?.reach, bad = v.checks.filter(c => c.ok === false), have = v.copies.filter(c => c.has), told = have.filter(c => !c.here).length, not = m && r ? who.people.filter(p => !p.has).map(p => first(t.name(p.person))) : []
  const entry = acts?.list.find(e => e.id === id), c = t.channels.get(v.conv)
  const key = v.key.scope === 'team' ? `Team key ${v.key.n} of ${v.key.of}${v.key.now ? ', the one in use' : ''}` : v.key.scope === 'channel' ? `A key only this conversation has${v.key.of > 1 ? `, number ${v.key.n} of ${v.key.of}` : ''}` : v.key.scope === 'self' ? 'A key only your own devices have' : 'Sealed to named devices'
  return <>{head}<div className="insp scroll">
    <Verdict k={bad.length ? 'bad' : ''} icon={bad.length ? 'alert' : 'seal'} title={bad.length ? 'This record does not check out' : `Signed by ${v.device || 'a removed device'}`}>{bad.length ? bad[0].text : r && m ? r.n >= r.of ? r.of > 1 ? `Unchanged since it was written. Everyone has it.` : 'Unchanged since it was written.' : `Unchanged since it was written. ${r.n} of ${r.of} people have it, not yet ${list(not.slice(0, 3))}${not.length > 3 ? ` and ${not.length - 3} more` : ''}.` : 'Unchanged since it was written.'}</Verdict>
    {m ? <div className="quote"><span className="strong">{m.as || t.name(m.person)}</span> <span className="meta">{whenLong(m.at)}</span><div className="two">{m.deleted ? 'This message was deleted.' : plain(m.text) || m.files[0]?.name || m.poll?.q}</div></div> : entry && <div className="quote"><span className="strong">{t.name(entry.person)}</span> {say(entry, t)}</div>}
    <section><h4>Copies<span className="grow" /><span>{have.length} of {plural(v.copies.length, 'device')}</span></h4><div>{v.copies.map(d => <button key={d.id} className="who1" onClick={() => show({ k: 'device', id: d.id })}><Dev kind={d.kind} on={d.has} /><span className="grow"><span className="n cut">{d.name}</span><span className="meta cut" style={{ display: 'block' }}>{d.wrote ? 'Wrote it' : d.here ? 'This device' : d.has ? d.kind === 'keeper' ? `Holds it locked, said so ${since(d.at)}` : `Said so ${since(d.at)}` : d.online ? 'Connected, on its way' : 'Offline, gets it when it is back'}</span></span>{d.has ? <span className="good"><Icon n="check" s={14} /></span> : <span className="meta">Waiting</span>}</button>)}</div>
      <p className="meta">{told ? `${plural(told, 'other device')} ${told === 1 ? 'has' : 'have'} told this one that ${told === 1 ? 'it holds' : 'they hold'} it.` : 'No other device has said it holds this yet.'}{message && ' That is not the same as having read it, which Muster never reports.'}</p></section>
    <section><h4>Proof<span className="grow" /><span>Checked on this device</span></h4>{v.checks.map(k => <div key={k.name} className={'chk ' + (k.ok === false ? 'bad' : k.ok === null ? 'na' : '')}><Icon n={k.ok === false ? 'x' : k.ok === null ? 'minus' : 'check'} s={14} /><span>{k.text}</span></div>)}<div className="chk na"><Icon n="lock" s={14} /><span>{key}</span></div></section>
    <section><h4>What happened<span className="grow" /></h4><div className="steps1"><div><span>Written on {v.device || 'a removed device'}</span><span className="meta">{when(v.sent)}</span></div>{Math.abs(v.arrived - v.sent) > 1500 && <div><span>Reached this device{v.arrived - v.sent > 60_000 ? `, ${plural(Math.round((v.arrived - v.sent) / 60_000), 'minute')} later` : ''}</span><span className="meta">{when(v.arrived)}</span></div>}{v.after.map((a, i) => <div key={i}><span>{first(t.name(a.person))} {a.what}{a.emoji ? <> with <Emoji e={a.emoji} /></> : a.what === 'reacted' ? '' : ' it'}</span><span className="meta">{when(a.at)}</span></div>)}</div></section>
    <Raw data={v} of={[['Record', v.id], ['Stream', v.stream], ['Device', v.dev], ['Number', `${v.seq} from this device`], ['Follows', v.prev || 'Nothing, it is the first'], ['Heads seen', v.parents.length ? v.parents.map(p => p.slice(0, 16)).join(' ') : 'None'], ['Clock', v.hlc], ['Key', v.key.id || 'Sealed'], ['Body hash', v.bodyHash], ['Size', `${v.bytes.head} header + ${v.bytes.body} body + ${v.bytes.sig} signature bytes`], ['Signature', v.sig], ['Signer', v.signer]]} />
    {c && !message && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => go(['c', c.id])}>Go to {c.kind === 'dm' ? t.title(c) : '#' + c.name}</button>}
  </div></>
}
