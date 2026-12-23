/**
 * What the log can prove: signatures, keys, routes, copies and history, for the technical views.
 * Read-only, and answered from this device alone. Nothing here is a guess: where this device does
 * not know something, the answer says so.
 */
import { verify, verifyAsync } from './crypto.ts'
import { hlcMs } from './clock.ts'
import { bodyHash, eventId, readEvent, signedBytes, type Event } from './event.ts'
import { currentEpoch, type ControlOp, type Device } from './membership.ts'
import type { Row } from './store.ts'
import type { Channel, Workspace } from './workspace.ts'
import type { Link, VV } from './replica.ts'

const linkTo = (w: Workspace, id: string): Link | undefined => [...w.links].find(l => l.remote?.id === id && (l.remote.kind === 'member' || l.remote.kind === 'keeper'))
/** Devices that count now: not removed, and belonging to someone who has not been removed. */
const devicesOf = (w: Workspace): Device[] => [...w.state.devices.values()].filter(d => d.active && w.state.people.get(d.person)?.active)
const total = (vv: VV) => Object.values(vv).reduce((n, x) => n + x, 0)
/** How many of our events another copy holds, and how many it holds that we do not. */
function against(mine: VV, theirs: VV) {
  let have = 0, extra = 0
  for (const [d, n] of Object.entries(mine)) have += Math.min(n, theirs[d] ?? 0)
  for (const [d, n] of Object.entries(theirs)) extra += Math.max(0, n - (mine[d] ?? 0))
  return { have, extra }
}

/** The channels this person is in or can open. */
const channelsOf = (w: Workspace): Channel[] => [...w.channels.values()].filter(c => c.known && w.personSees(w.myPerson, c.stream))

// --- one record -------------------------------------------------------------------------------------

export type Check = { ok: boolean | null; name: 'signature' | 'id' | 'body' | 'chain' | 'key'; text: string }

function load(r: Row): Event | null {
  try { return readEvent(r.head, r.sig, null) } catch { return null }
}

/** Works everything out again from the stored bytes, so a copy that was changed on this disk is caught. */
function checks(w: Workspace, r: Row, e: Event | null): Check[] {
  if (!e) return [{ ok: false, name: 'id', text: 'The stored header cannot be read' }]
  const signer = w.signerOf(e), prev = e.prev ? w.db.get('SELECT seq,dev,stream FROM events WHERE id=?', e.prev) : null
  const chained = e.seq === 1 ? !e.prev : !!prev && prev.seq === e.seq - 1 && prev.dev === e.dev && prev.stream === e.stream
  return [
    signer ? { ok: verify(signer, signedBytes(e.head), e.sig), name: 'signature', text: 'Signed by the device that sent it' } : { ok: null, name: 'signature', text: 'This device does not know the signer' },
    { ok: eventId(e.head) === r.id, name: 'id', text: 'Its name is the hash of its header' },
    r.body ? { ok: bodyHash(r.body) === e.bodyHash && r.body.length === e.bodyLen, name: 'body', text: 'The encrypted body matches its hash' } : { ok: null, name: 'body', text: 'The body was erased. The header stays, so the log can still be checked' },
    { ok: chained, name: 'chain', text: e.seq === 1 ? 'The first record from this device here' : `Follows record ${e.seq - 1} from the same device` },
    e.key ? { ok: !!w.contentKey(e.stream, e.key), name: 'key', text: 'This device holds the key' } : { ok: null, name: 'key', text: 'Sealed to named devices, not to a channel key' },
  ]
}

/** Which key a record uses, in words. */
function keyInfo(w: Workspace, stream: string, id: string) {
  const { epoch } = currentEpoch(w.state)
  const n = [...w.state.epochs].sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.id < b.id ? -1 : 1)).findIndex(e => e.members === id || e.control === id)
  const c = w.channels.get(stream), i = c ? c.keys.findIndex(k => k.id === id) : -1
  const now = n >= 0 ? epoch?.members === id || epoch?.control === id : !!c && i >= 0 && (w.channelKey(c) ?? c.keys.at(-1))!.id === id
  return { id, scope: !id ? 'sealed' as const : /^self(:|$)/.test(id) ? 'self' as const : n >= 0 ? 'team' as const : 'channel' as const, n: n >= 0 ? n + 1 : i + 1, of: n >= 0 ? w.state.epochs.length : c?.keys.length ?? 0, now }
}

export function inspect(w: Workspace, id: string) {
  const r = w.db.get('SELECT * FROM events WHERE id=?', id)
  if (!r || !(r.stream === 'control' || w.personSees(w.myPerson, r.stream))) throw new Error('That record is not on this device.')
  const e = load(r), c = w.channels.get(r.stream), m = w.db.get('SELECT * FROM messages WHERE id=?', id)
  const members = c ? w.membersOf(c) : new Set([...w.state.people.values()].filter(p => p.active).map(p => p.id))
  const files: string[] = e?.files ?? []
  const has = (dev: string) => {
    if (dev === w.me.id) return { has: true, at: r.arrived as number, files: files.filter(f => w.fileList(r.stream).includes(f)).length }
    const s = w.ackOf(r.stream).get(dev)
    return { has: (s?.vv[r.dev] ?? 0) >= r.seq, at: s?.at ?? 0, files: files.filter(f => s?.files.includes(f)).length }
  }
  const route = (dev: string) => { const l = linkTo(w, dev); return l ? l.conn.path() : null }
  const by = w.state.devices.get(r.dev)
  // What happened to it afterwards.
  const after: { at: number; what: 'edited' | 'deleted' | 'reacted' | 'unreacted' | 'pinned' | 'unpinned'; person: string; emoji?: string }[] = []
  if (m) {
    if (m.edited) after.push({ at: hlcMs(m.edited), what: 'edited', person: m.person })
    if (m.deleted) { const d = w.db.get('SELECT dev,hlc FROM events WHERE id=?', m.deleted); if (d) after.push({ at: hlcMs(d.hlc), what: 'deleted', person: w.personOf(d.dev) }) }
    for (const x of w.db.all('SELECT person,emoji,hlc,"on" FROM reactions WHERE of=? ORDER BY hlc LIMIT 60', id)) after.push({ at: hlcMs(x.hlc), what: x.on ? 'reacted' : 'unreacted', person: x.person, emoji: x.emoji })
    const p = w.db.get('SELECT by,hlc,"on" FROM pins WHERE of=?', id)
    if (p) after.push({ at: hlcMs(p.hlc), what: p.on ? 'pinned' : 'unpinned', person: p.by })
  }
  return {
    id: r.id as string, stream: r.stream as string, conv: c?.conv ?? '', seq: r.seq as number, prev: e?.prev ?? '', parents: e?.parents ?? [], hlc: r.hlc as string,
    sent: hlcMs(r.hlc), arrived: r.arrived as number, dev: r.dev as string, device: by?.name ?? '', person: w.personOf(r.dev), signer: w.state.devices.get(r.dev)?.pub.s ?? '',
    sig: Buffer.from(r.sig).toString('hex'), bodyHash: e?.bodyHash ?? '', bytes: { head: r.head.length as number, sig: r.sig.length as number, body: (r.body?.length ?? 0) as number, was: e?.bodyLen ?? 0 },
    key: keyInfo(w, r.stream, r.key), checks: checks(w, r, e), files: files.length,
    copies: [
      ...devicesOf(w).filter(d => members.has(d.person)).map(d => ({ id: d.id, name: d.name, person: d.person, kind: d.kind as string, here: d.id === w.me.id, wrote: d.id === r.dev, online: d.id === w.me.id || !!linkTo(w, d.id), route: route(d.id), ...has(d.id) })),
      ...[...w.state.keepers.values()].filter(k => k.active).map(k => ({ id: k.id, name: k.name, person: '', kind: 'keeper', here: false, wrote: false, online: !!linkTo(w, k.id), route: route(k.id), ...has(k.id) })),
    ].sort((a, b) => Number(b.wrote) - Number(a.wrote) || Number(b.has) - Number(a.has) || Number(b.here) - Number(a.here) || a.name.localeCompare(b.name)),
    after: after.sort((a, b) => a.at - b.at),
  }
}

/** Checks a run of records again, oldest first. Ask with the returned `next` until it is 0. */
export async function verifyLog(w: Workspace, from = 0, limit = 400) {
  const rows = w.db.all('SELECT * FROM events WHERE n>? ORDER BY n LIMIT ?', from, limit)
  const bad: { id: string; dev: string; why: string }[] = []
  let sealed = 0
  await Promise.all(rows.map(async r => {
    const e = load(r), signer = e && w.signerOf(e)
    if (!e || eventId(e.head) !== r.id) return void bad.push({ id: r.id, dev: r.dev, why: 'header' })
    if (r.body ? bodyHash(r.body) !== e.bodyHash : false) return void bad.push({ id: r.id, dev: r.dev, why: 'body' })
    if (!r.body) sealed++
    if (!signer) return void bad.push({ id: r.id, dev: r.dev, why: 'signer' })
    if (!await verifyAsync(signer, signedBytes(e.head), e.sig)) bad.push({ id: r.id, dev: r.dev, why: 'signature' })
  }))
  return { checked: rows.length, erased: sealed, bad, next: rows.length === limit ? rows.at(-1)!.n as number : 0, total: w.db.get('SELECT count(*) c FROM events')!.c as number }
}

// --- the network ----------------------------------------------------------------------------------------

/** Every device in the workspace as seen from this one. Links between two other devices are not known here. */
export function network(w: Workspace) {
  const streams = ['control', ...channelsOf(w).map(c => c.stream)], mine = new Map(streams.map(s => [s, w.plainVV(s)]))
  const node = (id: string, name: string, kind: string, person: string, node: string, added: number) => {
    const l = linkTo(w, id), here = id === w.me.id
    let have = 0, of = 0, extra = 0, stated = 0, seen = 0
    for (const s of streams) {
      if (person && s !== 'control' && !w.personSees(person, s)) continue
      const vv = mine.get(s)!, a = here ? vv : w.ackOf(s).get(id)?.vv
      const x = against(vv, a ?? {})
      have += x.have; of += total(vv); extra += x.extra
      const at = w.ackOf(s).get(id)?.at ?? 0
      if (at) stated++
      if (at > seen && at < Date.now() + 60_000) seen = at
    }
    return { id, name, kind, person, node, added, here, online: here || !!l, route: l ? l.conn.path() : null, since: l?.since ?? 0, out: l?.conn.outgoing ?? false, seen: l ? l.last : seen, have, of, extra, stated: stated > 0 }
  }
  const nodes: (ReturnType<typeof node> & { store?: { events: number; bytes: number; quota: number; up: number } })[] = [
    ...devicesOf(w).map(d => node(d.id, d.name, d.kind, d.person, d.node, d.at)),
    ...[...w.state.keepers.values()].filter(k => k.active).map(k => ({ ...node(k.id, k.name, 'keeper', '', k.node, k.at), ...(w.keeperStats.has(k.id) ? { store: (({ events, bytes, quota, up }) => ({ events, bytes, quota, up }))(w.keeperStats.get(k.id)!) } : {}) })),
  ]
  const addr = w.net?.addr()
  let relay = ''
  try { relay = addr?.relay ? new URL(addr.relay).hostname : '' } catch { /* shown as none */ }
  return { nodes, links: w.links.size, maxLinks: w.maxLinks, relay, direct: addr?.direct.length ?? 0, waiting: w.limbo.size }
}

/** For each channel and each device: how much of what is here has reached there. */
export function coverage(w: Workspace) {
  const devs = [...devicesOf(w).map(d => ({ id: d.id, name: d.name, person: d.person, kind: d.kind as string })), ...[...w.state.keepers.values()].filter(k => k.active).map(k => ({ id: k.id, name: k.name, person: '', kind: 'keeper' }))]
    .map(d => ({ ...d, here: d.id === w.me.id, online: d.id === w.me.id || !!linkTo(w, d.id) }))
  const rows = [{ stream: 'control', conv: '', kind: 'control' as const }, ...channelsOf(w).map(c => ({ stream: c.stream, conv: c.conv, kind: c.kind }))].map(s => {
    const vv = w.plainVV(s.stream), all = total(vv), last = w.db.get('SELECT max(hlc) h FROM events WHERE stream=?', s.stream)?.h as string | null
    return {
      ...s, all, last: last ? hlcMs(last) : 0, heads: w.headsOf(s.stream).length,
      cells: devs.map(d => {
        if (d.here) return { have: all, extra: 0, at: Date.now(), may: true }
        if (d.person && s.stream !== 'control' && !w.personSees(d.person, s.stream)) return { have: 0, extra: 0, at: 0, may: false }
        const a = w.ackOf(s.stream).get(d.id)
        return { ...against(vv, a?.vv ?? {}), at: a?.at ?? 0, may: true }
      }),
    }
  })
  return { devices: devs, rows }
}

// --- the record of who changed what ------------------------------------------------------------------------

type Entry = { id: string; at: number; dev: string; person: string; conv: string; t: string; target: string; note: string; on: boolean; ok: boolean; why: string }

function controlEntry(w: Workspace, op: ControlOp): Pick<Entry, 't' | 'target' | 'note' | 'on'> {
  const x = (t: string, target = '', note = '', on = true) => ({ t, target, note, on })
  switch (op.t) {
    case 'create': return x('create', '', op.name)
    case 'rename': return x('rename', '', op.name)
    case 'policy': return x('policy', '', op.invites)
    case 'profile': return x('profile', '', op.name)
    case 'invite': return x(op.kind === 'device' ? 'invite-device' : 'invite', '', op.role)
    case 'revoke': return x('revoke')
    case 'join': return x('join', op.device.person, op.device.name)
    case 'device': return x('device', op.device.person, op.device.name)
    case 'undevice': return x('undevice', w.state.devices.get(op.device)?.person ?? '', w.state.devices.get(op.device)?.name ?? '')
    case 'identity': return x('identity')
    case 'role': return x('role', op.person, op.role)
    case 'remove': return x('remove', op.person)
    case 'epoch': return x('epoch', '', String(op.without?.length ?? 0))
    case 'keeper': return x('keeper', '', op.name)
    case 'unkeeper': return x('unkeeper', '', w.state.keepers.get(op.id)?.name ?? '')
    case 'vouch': return x('vouch', op.person)
  }
}

/** Membership, devices, keys and channels: who changed what, newest first. Every line is a signed record. */
export function activity(w: Workspace, a: { limit?: number } = {}) {
  const out: Entry[] = w.control.map(e => ({
    id: e.id, at: hlcMs(e.hlc), dev: e.dev, person: w.personOf(e.dev), conv: '', ...controlEntry(w, e.op), ok: !w.state.rejected.has(e.id), why: w.state.rejected.get(e.id) ?? '',
  }))
  for (const c of channelsOf(w)) for (const o of w.chanOps.get(c.stream) ?? []) {
    const base = { id: o.id, at: hlcMs(o.hlc), dev: o.dev, person: w.personOf(o.dev), conv: c.conv, on: true, ok: true, why: '' }
    if (o.op.t === 'meta') out.push({ ...base, t: 'channel', target: '', note: c.kind })
    else if (o.op.t === 'add') for (const p of o.op.people) out.push({ ...base, t: 'channel-add', target: p, note: '' })
    else if (o.op.t === 'drop') out.push({ ...base, t: 'channel-drop', target: o.op.person, note: '' })
    else if (o.op.t === 'rekey') out.push({ ...base, t: 'channel-key', target: '', note: String(o.op.people.length) })
    else out.push({ ...base, t: o.op.archived !== undefined ? 'channel-archive' : 'channel-set', target: '', note: o.op.name ?? o.op.topic ?? '', on: o.op.archived ?? true })
  }
  out.sort((x, y) => y.at - x.at || (x.id < y.id ? 1 : -1))
  return { all: out.length, list: out.slice(0, a.limit ?? 500) }
}

/** The team's keys over time, and what this device holds. Never the keys themselves. */
export function keys(w: Workspace) {
  const { epoch, stale } = currentEpoch(w.state)
  const by = new Map(w.control.map(e => [e.id, e.dev]))
  return {
    stale, mine: w.state.devices.get(w.me.id)?.pub.s ?? '', device: w.me.id,
    team: [...w.state.epochs].sort((a, b) => (a.hlc < b.hlc ? -1 : 1)).map((e, i) => ({ n: i + 1, id: e.members, at: hlcMs(e.hlc), person: w.personOf(by.get(e.id) ?? ''), without: e.without.map(d => w.state.devices.get(d)).filter(d => !!d).map(d => ({ name: d.name, person: d.person })), now: e === epoch, have: w.keys.has(e.members) })).reverse(),
    channels: channelsOf(w).filter(c => c.kind !== 'public' && c.keys.length).map(c => { const k = w.channelKey(c) ?? c.keys.at(-1)!; return { conv: c.conv, n: c.keys.length, id: k.id, at: hlcMs(k.hlc), people: k.people.length, have: w.keys.has(k.id) } }),
  }
}

/** Sizes, and what arrived in each of the last `hours`. */
export function pulse(w: Workspace, hours = 24) {
  const now = Date.now(), start = now - hours * 3_600_000, per = Array.from({ length: hours }, () => ({ mine: 0, theirs: 0 }))
  for (const r of w.db.all('SELECT CAST((arrived-?)/3600000 AS INTEGER) h, dev=? me, count(*) c FROM events WHERE arrived>=? GROUP BY h,me', start, w.me.id, start)) {
    const p = per[Math.max(0, Math.min(hours - 1, r.h))]
    if (r.me) p.mine += r.c; else p.theirs += r.c
  }
  const e = w.db.get('SELECT count(*) c, coalesce(sum(length(head)+length(sig)+coalesce(length(body),0)),0) b, coalesce(sum(body IS NULL),0) x FROM events')!, f = w.db.get('SELECT count(*) c, coalesce(sum(size),0) b FROM blobs')!
  return {
    hours: per, records: e.c as number, bytes: e.b as number, erased: e.x as number, pieces: f.c as number, pieceBytes: f.b as number,
    messages: w.db.get("SELECT count(*) c FROM messages WHERE deleted='' AND sys=''")!.c as number, forks: w.db.get('SELECT count(*) c FROM forks')!.c as number, waiting: w.limbo.size,
  }
}
