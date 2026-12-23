/**
 * Who is in the workspace, worked out by replaying the control stream.
 *
 * Every device replays the same signed operations in the same order and gets the same answer.
 * The order is: an operation always comes after everything its author had seen, and unrelated
 * operations are sorted by time, then id. There is no server to ask, so concurrent conflicts
 * have fixed rules:
 *
 *  - Removing someone cancels what they did at the same time without knowing about it.
 *  - Taking a role away cancels what they did at the same time with that role.
 *  - Only an owner can remove or demote an owner or an admin. If two people remove each other,
 *    the removal by the higher role wins, then the one by whoever joined first.
 *  - Removing a device of your own always counts. If two of your devices remove each other, both
 *    are out: nothing in the log tells which of them was stolen.
 *
 * A person's id is the id of their first identity key and never changes. The key itself does: removing
 * a device ends the key that device knew, and one of the person's remaining devices names the next one.
 */
import { clean } from './ops.ts'
import { b64, pack, sha256, unb64, type Bytes } from './bytes.ts'
import { bundleId, sign, verify, type Bundle, type Principal } from './crypto.ts'
import { hlcMs } from './clock.ts'

export type Role = 'owner' | 'admin' | 'member' | 'guest'
export const RANK: Record<Role, number> = { owner: 3, admin: 2, member: 1, guest: 0 }

/** A device, vouched for by its person's identity key. */
export interface DeviceCert {
  pub: Bundle
  /** Network address key (iroh endpoint id). */
  node: string
  name: string
  kind: 'laptop' | 'desktop' | 'server'
  person: string
  at: number
  sig: string
}

export type ControlOp =
  | { t: 'create'; name: string; disc: string; person: { pub: Bundle; name: string }; device: DeviceCert }
  | { t: 'rename'; name: string }
  | { t: 'policy'; invites: 'admins' | 'members' }
  | { t: 'profile'; name: string; title: string; status: string; tone: number; emoji?: string; until?: number; photo?: string; zone?: string }
  | { t: 'invite'; pub: Bundle; kind: 'person' | 'device'; role: Role; uses: number; exp: number; history: boolean; channels: string[]; for?: string }
  | { t: 'revoke'; invite: string }
  | { t: 'join'; invite: string; proof: string; person: { pub: Bundle; name: string }; device: DeviceCert; bot?: boolean }
  | { t: 'device'; device: DeviceCert; invite?: string }
  /** `renew` also ends the identity key that the device knew, and the links it could use. Older versions left it out. */
  | { t: 'undevice'; device: string; cut: Cut; renew?: boolean }
  /** The author's next identity key, and the removed devices that were not given it. `sig` is made with the new key. */
  | { t: 'identity'; pub: Bundle; without: string[]; sig: string }
  | { t: 'role'; person: string; role: Role }
  | { t: 'remove'; person: string; cut: Cut }
  | { t: 'epoch'; control: string; members: string; without: string[] }
  | { t: 'keeper'; pub: Bundle; node: string; name: string }
  | { t: 'unkeeper'; id: string }
  /** `key` is the identity key that was checked. Older versions left it out and meant the first one. */
  | { t: 'vouch'; person: string; key?: string }

/** For each stream (named by hash), the last position of each removed device that still counts. */
export type Cut = Record<string, Record<string, number>>

export interface ControlEvent { id: string; ws: string; dev: string; parents: string[]; hlc: string; op: ControlOp }

export interface Device {
  id: string; person: string; pub: Bundle; node: string; name: string; kind: DeviceCert['kind']
  active: boolean; at: number; cut: Cut | null
}
export interface Person {
  id: string; pub: Bundle; name: string; title: string; status: string; tone: number; role: Role
  /** Status emoji, when the status ends, a small square photo as a data URL, and a time zone. */
  emoji: string; until: number; photo: string; zone: string
  active: boolean; bot: boolean; joined: number; order: number; history: boolean; channels: string[]
  via: string; vouched: string[]; cut: Cut | null; removedBy: string
  /** The id of the identity key in use, or '' from the removal of a device until the next key. `pub` belongs to the newest one. */
  key: string
  /** Every identity key so far, oldest first: their ids, and the keys that `pub` replaced. The first id is the person's. */
  keys: string[]
  old: Bundle[]
  /** Removed devices that never had the key in use. */
  without: string[]
  /** When the key last changed, or 0. And who had checked an earlier one but not this one. */
  rekeyed: number; lapsed: string[]
}
export interface Invite {
  id: string; pub: Bundle; kind: 'person' | 'device'; role: Role; uses: number; used: number; exp: number
  history: boolean; channels: string[]; by: string; at: number; revoked: boolean; for: string
  /** The device that made it, and so knows its secret. */
  dev: string
}
export interface Keeper { id: string; pub: Bundle; node: string; name: string; active: boolean; at: number }
export interface Epoch { control: string; members: string; without: string[]; hlc: string; id: string; dev: string }

export interface ControlState {
  name: string
  disc: string
  invites: 'admins' | 'members'
  people: Map<string, Person>
  devices: Map<string, Device>
  inviteList: Map<string, Invite>
  keepers: Map<string, Keeper>
  epochs: Epoch[]
  /** Operations that did not count, with the reason. */
  rejected: Map<string, string>
}

export const certBytes = (c: Omit<DeviceCert, 'sig'>): Bytes =>
  pack('muster/device-cert/1', bundleId(c.pub), c.node, c.name, c.kind, c.person, c.at)

export const makeCert = (identity: Principal, dev: Principal, node: string, name: string, kind: DeviceCert['kind'], at: number, person = identity.id): DeviceCert => {
  const c = { pub: dev.pub, node, name, kind, person, at }
  return { ...c, sig: b64(sign(identity, certBytes(c))) }
}

const certOk = (c: DeviceCert, person: string, identity: Bundle): boolean =>
  c.person === person && verify(identity.s, certBytes(c), unb64(c.sig))

/** What a new identity key signs, so that nobody can announce a key they do not hold. */
export const identityBytes = (ws: string, person: string, dev: string, pub: Bundle, without: string[]): Bytes =>
  pack('muster/identity/1', ws, person, dev, bundleId(pub), JSON.stringify(without))

/** A workspace id commits to its creator, so nobody can later claim to have made it. */
export const workspaceId = (creator: string, disc: string): string =>
  b64(sha256(pack('muster/workspace/1', creator, disc)).subarray(0, 16))

export const joinProof = (invite: string, person: string, device: string): Bytes =>
  pack('muster/join/1', invite, person, device)

/** Runs over immutable events, so results of expensive signature checks are kept. */
const sigCache = new Map<string, boolean>()
function once(id: string, f: () => boolean): boolean {
  let v = sigCache.get(id)
  if (v === undefined) { v = f(); sigCache.set(id, v) }
  return v
}

/** Only small raster images. An SVG could carry scripts. */
export const photoOk = (p: unknown): p is string => typeof p === 'string' && p.length < 40_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p)

export function emptyState(): ControlState {
  return {
    name: '', disc: '', invites: 'admins', people: new Map(), devices: new Map(), inviteList: new Map(),
    keepers: new Map(), epochs: [], rejected: new Map(),
  }
}

/** Orders events so that causes come before effects; ties go by time, then id. */
export function sortCausal(events: ControlEvent[]): ControlEvent[] {
  const byId = new Map(events.map(e => [e.id, e]))
  const waiting = new Map<string, number>()
  const next = new Map<string, ControlEvent[]>()
  const ready: ControlEvent[] = []
  const later = (a: ControlEvent, b: ControlEvent) => (a.hlc < b.hlc ? 1 : a.hlc > b.hlc ? -1 : a.id < b.id ? 1 : -1)
  for (const e of events) {
    const ps = e.parents.filter(p => byId.has(p))
    waiting.set(e.id, ps.length)
    for (const p of ps) { const l = next.get(p); if (l) l.push(e); else next.set(p, [e]) }
    if (!ps.length) ready.push(e)
  }
  ready.sort(later)
  const out: ControlEvent[] = []
  while (ready.length) {
    const e = ready.pop()!
    out.push(e)
    for (const c of next.get(e.id) ?? []) {
      const n = waiting.get(c.id)! - 1
      waiting.set(c.id, n)
      if (!n) {
        let i = ready.length
        while (i > 0 && later(ready[i - 1], c) > 0) i--
        ready.splice(i, 0, c)
      }
    }
  }
  return out
}

/** ancestors(i) as bitsets over the sorted order. */
class Ancestry {
  sets: Uint32Array[] = []
  index = new Map<string, number>()
  constructor(sorted: ControlEvent[]) {
    const words = (sorted.length >> 5) + 1
    sorted.forEach((e, i) => {
      const s = new Uint32Array(words)
      for (const p of e.parents) {
        const j = this.index.get(p)
        if (j === undefined) continue
        const ps = this.sets[j]
        for (let w = 0; w < words; w++) s[w] |= ps[w]
        s[j >> 5] |= 1 << (j & 31)
      }
      this.sets.push(s)
      this.index.set(e.id, i)
    })
  }
  before(a: string, b: string): boolean {
    const i = this.index.get(a), j = this.index.get(b)
    if (i === undefined || j === undefined) return false
    return (this.sets[j][i >> 5] & (1 << (i & 31))) !== 0
  }
  concurrent(a: string, b: string): boolean { return a !== b && !this.before(a, b) && !this.before(b, a) }
}

/** What the concurrency rules decided about single operations. */
interface Rules {
  /** These do not count, for the reason given. */
  skip: Map<string, string>
  /** Device removals that count even if their author is out by then. */
  stands: Set<string>
  /** For an operation: devices that were removed at the same time. */
  beside: Map<string, string[]>
}
const noRules = (): Rules => ({ skip: new Map(), stands: new Set(), beside: new Map() })

/** Why someone who signed up in good faith can still find that it did not count. */
export const LATE = {
  key: 'an identity key signed it that is no longer in use',
  device: 'another device of this person was removed at the same time',
  invite: 'the device that made the invite was removed at the same time',
}

/** Applies one operation, or returns why it does not count. */
function apply(s: ControlState, e: ControlEvent, rules: Rules): string | null {
  const op = e.op
  const at = hlcMs(e.hlc)

  if (op.t === 'create') {
    if (s.people.size) return 'the workspace already exists'
    const id = bundleId(op.person.pub)
    if (workspaceId(id, op.disc) !== e.ws) return 'not the creator of this workspace'
    if (bundleId(op.device.pub) !== e.dev || !once('c' + e.id, () => certOk(op.device, id, op.person.pub))) return 'bad device certificate'
    s.name = clean(op.name, 60) || 'Workspace'
    s.disc = op.disc
    addPerson(s, id, op.person, 'owner', at, true, [], '')
    addDevice(s, op.device, at)
    return null
  }

  if (op.t === 'join') {
    const inv = s.inviteList.get(op.invite)
    const id = bundleId(op.person.pub)
    if (!inv || inv.kind !== 'person') return 'unknown invite'
    const late = rules.beside.get(e.id)?.includes(inv.dev)
    if (inv.revoked && !late) return 'the invite was cancelled'
    if (at > inv.exp) return 'the invite expired'
    if (inv.used >= inv.uses) return 'the invite was already used'
    if (s.people.has(id)) return 'already a member'
    if (bundleId(op.device.pub) !== e.dev || s.devices.has(e.dev)) return 'bad device'
    if (!once('j' + e.id, () => certOk(op.device, id, op.person.pub) && verify(inv.pub.s, joinProof(inv.id, id, e.dev), unb64(op.proof)))) return 'bad invite proof'
    if (late) return LATE.invite
    inv.used++
    addPerson(s, id, op.person, inv.role, at, inv.history, inv.channels, inv.id)
    s.people.get(id)!.bot = !!op.bot
    addDevice(s, op.device, at)
    return null
  }

  if (op.t === 'device') {
    // A device adds itself with a certificate from its person's identity key.
    const p = s.people.get(op.device.person)
    if (!p?.active) return 'unknown person'
    if (bundleId(op.device.pub) !== e.dev || s.devices.has(e.dev)) return 'bad device'
    const by = [p.pub, ...p.old].find(k => once('d' + e.id + k.s, () => certOk(op.device, p.id, k)))
    if (!by) return 'bad device certificate'
    if (!p.key || by !== p.pub) return LATE.key
    // A removed device can claim that this happened before it knew, and it had the key to sign this with.
    if (rules.beside.get(e.id)?.some(d => s.devices.get(d)?.person === p.id && !p.without.includes(d))) return LATE.device
    if (op.invite) { const i = s.inviteList.get(op.invite); if (i) i.used++ }
    addDevice(s, op.device, at)
    return null
  }

  const dev = s.devices.get(e.dev)
  const me = dev && s.people.get(dev.person)
  const stands = rules.stands.has(e.id)
  if (!dev || !me || (!stands && (!dev.active || !me.active))) return 'the author is not a member'
  const rank = RANK[me.role]

  switch (op.t) {
    case 'rename':
      if (rank < RANK.admin) return 'needs an admin'
      s.name = clean(op.name, 60) || s.name
      return null
    case 'policy':
      if (rank < RANK.admin) return 'needs an admin'
      s.invites = op.invites === 'members' ? 'members' : 'admins'
      return null
    case 'profile':
      me.name = clean(op.name, 60) || me.name
      me.title = clean(op.title, 80)
      me.status = clean(op.status, 80)
      if (op.tone >= 1 && op.tone <= 7) me.tone = Math.floor(op.tone)
      me.emoji = clean(op.emoji ?? '', 16)
      me.until = Number(op.until) || 0
      if (op.photo !== undefined) me.photo = photoOk(op.photo) ? op.photo : ''
      me.zone = clean(op.zone ?? '', 60)
      return null
    case 'invite': {
      const id = bundleId(op.pub)
      if (s.inviteList.has(id)) return 'duplicate invite'
      if (op.kind === 'device') {
        if (op.for !== me.id) return 'a device link must be for yourself'
      } else {
        if (!(op.role in RANK)) return 'unknown role'
        if (rank < RANK.admin && (s.invites !== 'members' || rank < RANK.member)) return 'needs an admin'
        if (RANK[op.role] > rank || (RANK[op.role] >= RANK.admin && rank < RANK.owner)) return 'cannot give a role that high'
      }
      s.inviteList.set(id, {
        id, pub: op.pub, kind: op.kind === 'device' ? 'device' : 'person', role: op.role, uses: Math.min(Math.max(1, op.uses | 0), 200), used: 0,
        exp: Number(op.exp) || 0, history: !!op.history, channels: Array.isArray(op.channels) ? op.channels.slice(0, 200) : [],
        by: me.id, at, revoked: false, for: op.for ?? '', dev: e.dev,
      })
      return null
    }
    case 'revoke': {
      const i = s.inviteList.get(op.invite)
      if (!i) return 'unknown invite'
      if (i.by !== me.id && rank < RANK.admin) return 'needs an admin'
      i.revoked = true
      return null
    }
    case 'undevice': {
      const d = s.devices.get(op.device)
      const p = d && s.people.get(d.person)
      if (!d || !p) return 'unknown device'
      if (p.id !== me.id && !stands && !canManage(me, p)) return 'not allowed'
      if (d.active) { d.active = false; d.cut = op.cut ?? {} } else mergeCut(d, op.cut)
      if (op.renew !== true) return null
      for (const i of s.inviteList.values()) if (i.dev === d.id) i.revoked = true
      if (p.key && !p.without.includes(d.id)) {
        // The device knew this key. Links for adding a device carry the key as well.
        p.key = ''
        p.rekeyed = at
        p.lapsed = [...new Set([...p.lapsed, ...p.vouched])]
        p.vouched = []
        for (const i of s.inviteList.values()) if (i.kind === 'device' && i.for === p.id) i.revoked = true
      }
      return null
    }
    case 'identity': {
      if (me.key) return 'the identity key was already changed'
      const id = bundleId(op.pub), gone = removedDevices(s, me.id)
      if ([...s.people.values()].some(p => p.keys.includes(id))) return 'that key was used before'
      // Someone who did not know of another removal may have handed the key to that device.
      if (!Array.isArray(op.without) || op.without.length !== gone.length || !gone.every(d => op.without.includes(d))) return 'another device was removed at the same time'
      if (!once('i' + e.id, () => verify(op.pub.s, identityBytes(e.ws, me.id, e.dev, op.pub, op.without), unb64(op.sig)))) return 'bad proof of the new key'
      me.old.push(me.pub)
      me.pub = op.pub
      me.key = id
      me.keys.push(id)
      me.without = gone
      me.rekeyed = at
      return null
    }
    case 'role': {
      const p = s.people.get(op.person)
      if (!p?.active || !(op.role in RANK)) return 'unknown person'
      if (rank < RANK.owner && !(rank >= RANK.admin && RANK[p.role] < RANK.admin && RANK[op.role] < RANK.admin)) return 'needs an owner'
      if (p.role === 'owner' && op.role !== 'owner' && owners(s) < 2) return 'someone has to stay an owner'
      p.role = op.role
      return null
    }
    case 'remove': {
      const p = s.people.get(op.person)
      if (!p) return 'unknown person'
      if (p.id !== me.id && !canManage(me, p)) return 'not allowed'
      if (p.active && p.role === 'owner' && owners(s) < 2) return 'someone has to stay an owner'
      if (p.active) { p.active = false; p.cut = op.cut ?? {}; p.removedBy = me.id } else mergeCut(p, op.cut)
      for (const i of s.inviteList.values()) if (i.by === p.id) i.revoked = true
      return null
    }
    case 'epoch':
      if (rank < RANK.member) return 'not allowed'
      s.epochs.push({ control: op.control, members: op.members, without: op.without ?? [], hlc: e.hlc, id: e.id, dev: e.dev })
      return null
    case 'keeper': {
      if (rank < RANK.admin) return 'needs an admin'
      const id = bundleId(op.pub)
      s.keepers.set(id, { id, pub: op.pub, node: op.node, name: clean(op.name, 60) || 'Always-on device', active: true, at })
      return null
    }
    case 'unkeeper': {
      if (rank < RANK.admin) return 'needs an admin'
      const k = s.keepers.get(op.id)
      if (k) k.active = false
      return null
    }
    case 'vouch': {
      const p = s.people.get(op.person)
      if (!p) return 'unknown person'
      if ((op.key ?? p.id) !== p.key) return 'their identity key has changed'
      if (!p.vouched.includes(me.id)) p.vouched.push(me.id)
      p.lapsed = p.lapsed.filter(x => x !== me.id)
      return null
    }
    default:
      return 'unknown operation'
  }
}

const owners = (s: ControlState): number => [...s.people.values()].filter(p => p.active && p.role === 'owner').length

/** Admins manage members and guests. Only owners manage admins and owners. */
export const canManage = (me: Pick<Person, 'role'>, p: Pick<Person, 'role'>): boolean =>
  me.role === 'owner' || (me.role === 'admin' && RANK[p.role] < RANK.admin)

function mergeCut(x: { cut: Cut | null }, cut: Cut | undefined) {
  x.cut ??= {}
  for (const [st, devs] of Object.entries(cut ?? {})) {
    const m = (x.cut[st] ??= {})
    for (const [d, n] of Object.entries(devs)) m[d] = Math.max(m[d] ?? 0, n)
  }
}

function addPerson(s: ControlState, id: string, p: { pub: Bundle; name: string }, role: Role, at: number, history: boolean, channels: string[], via: string) {
  const order = s.people.size
  s.people.set(id, {
    id, pub: p.pub, name: clean(p.name, 60) || 'Unnamed', title: '', status: '', tone: (order % 7) + 1, emoji: '', until: 0, photo: '', zone: '', role, active: true, bot: false,
    joined: at, order, history, channels, via, vouched: [], cut: null, removedBy: '', key: id, keys: [id], old: [], without: [], rekeyed: 0, lapsed: [],
  })
}
function addDevice(s: ControlState, c: DeviceCert, at: number) {
  const id = bundleId(c.pub)
  s.devices.set(id, { id, person: c.person, pub: c.pub, node: c.node, name: clean(c.name, 60) || 'Device', kind: c.kind, active: true, at, cut: null })
}

function run(sorted: ControlEvent[], rules: Rules = noRules()): ControlState {
  const s = emptyState()
  for (const e of sorted) {
    let why: string | null = rules.skip.get(e.id) ?? null
    if (!why) { try { why = apply(s, e, rules) } catch { why = 'malformed' } }
    if (why) s.rejected.set(e.id, why)
  }
  return s
}

const isTakeaway = (o: ControlOp): o is Extract<ControlOp, { t: 'remove' | 'role' | 'undevice' }> =>
  o.t === 'remove' || o.t === 'role' || o.t === 'undevice'

/** The full replay, with the concurrency rules. */
export function replay(events: ControlEvent[]): ControlState {
  const sorted = sortCausal(events)
  const plain = run(sorted)
  const takeaways = sorted.filter(e => isTakeaway(e.op) && !plain.rejected.has(e.id))
  // The usual case: nobody took anything away, or everyone had seen it before acting.
  const anc = new Ancestry(sorted)
  const contested = takeaways.some(t => sorted.some(e => anc.concurrent(e.id, t.id)))
  if (!contested) return plain

  // Judge each takeaway by what its author could see, strongest author first.
  const authorOf = (e: ControlEvent, s: ControlState) => s.people.get(s.devices.get(e.dev)?.person ?? '')
  const judged = sorted.filter(e => isTakeaway(e.op)).map(e => {
    const past = run(sorted.filter(x => x.id === e.id || anc.before(x.id, e.id)))
    if (past.rejected.has(e.id)) return null
    const a = authorOf(e, past)
    const before = run(sorted.filter(x => anc.before(x.id, e.id)))
    const role = a ? before.people.get(a.id)?.role ?? a.role : 'guest'
    const op = e.op as Extract<ControlOp, { t: 'remove' | 'role' | 'undevice' }>
    const target = op.t === 'undevice' ? before.devices.get(op.device)?.person ?? '' : op.person
    const was = before.people.get(target)?.role ?? 'guest'
    const lowers = op.t !== 'role' || RANK[op.role] < RANK[was]
    return a && lowers ? { e, op, target, author: a.id, rank: RANK[role as Role], order: a.order } : null
  }).filter(x => x !== null)
  judged.sort((x, y) => y.rank - x.rank || x.order - y.order || (x.e.hlc < y.e.hlc ? -1 : 1) || (x.e.id < y.e.id ? -1 : 1))

  // A removed device can always claim that it acted at the same time. So a device removal is not cancelled by
  // what the other side did to its author: not among one person's devices, and not if both removed each other.
  // `first` tells whether j was made by the stronger author of the two.
  type Judged = (typeof judged)[number]
  const stands = (j: Judged, a: Judged, first: boolean) => renews(j.op) && (j.target === j.author || (a.op.t === 'undevice' ? j.target === a.author : first))

  const accepted: Judged[] = []
  for (const j of judged) {
    const beaten = accepted.some(a => a.target === j.author && a.op.t !== 'undevice' && anc.concurrent(a.e.id, j.e.id) && !stands(j, a, false))
    if (!beaten) accepted.push(j)
  }

  const rules = noRules(), at = new Map(accepted.map((a, i) => [a.e.id, i]))
  for (const e of sorted) {
    const person = plain.devices.get(e.dev)?.person, mine = at.get(e.id)
    for (const [i, a] of accepted.entries()) {
      if (a.e.id === e.id || !anc.concurrent(a.e.id, e.id)) continue
      if (a.op.t === 'undevice' && renews(a.op)) { const l = rules.beside.get(e.id); if (l) l.push(a.op.device); else rules.beside.set(e.id, [a.op.device]) }
      const why = a.op.t === 'remove' && a.target === person ? 'the author was removed at the same time'
        : a.op.t === 'undevice' && a.op.device === e.dev ? 'the device was removed at the same time'
          : a.op.t === 'role' && a.target === person && needsRole(e.op) ? 'the author lost that role at the same time' : ''
      if (!why) continue
      if (mine !== undefined && stands(accepted[mine], a, mine < i)) rules.stands.add(e.id); else rules.skip.set(e.id, why)
    }
  }
  return run(sorted, rules)
}

const renews = (o: ControlOp): boolean => o.t === 'undevice' && o.renew === true
const needsRole = (o: ControlOp): boolean => !['profile', 'vouch', 'device', 'join', 'epoch', 'identity'].includes(o.t) && !(o.t === 'invite' && o.kind === 'device')

/** The role someone had at a given point in the control stream. Used to judge moderation fairly. */
export function roleAt(events: ControlEvent[], heads: string[], person: string): Role | null {
  const byId = new Map(events.map(e => [e.id, e]))
  const keep = new Set<string>()
  const todo = heads.filter(h => byId.has(h))
  while (todo.length) {
    const id = todo.pop()!
    if (keep.has(id)) continue
    keep.add(id)
    for (const p of byId.get(id)!.parents) if (byId.has(p)) todo.push(p)
  }
  const p = replay(events.filter(e => keep.has(e.id))).people.get(person)
  return p?.active ? p.role : null
}

/** The key everyone should encrypt with now: the newest epoch that leaves out every removed device and was not made on one. */
export function currentEpoch(s: ControlState): { epoch: Epoch | null; stale: boolean } {
  const gone = goneDevices(s)
  const out = new Set(gone)
  const good = s.epochs.filter(e => !out.has(e.dev) && gone.every(d => e.without.includes(d)))
  const newest = (l: Epoch[]) => l.reduce<Epoch | null>((a, b) => (!a || b.hlc > a.hlc || (b.hlc === a.hlc && b.id > a.id) ? b : a), null)
  return good.length ? { epoch: newest(good), stale: false } : { epoch: newest(s.epochs), stale: true }
}
export const goneDevices = (s: ControlState): string[] =>
  [...s.devices.values()].filter(d => !d.active || !s.people.get(d.person)?.active).map(d => d.id)
const removedDevices = (s: ControlState, person: string): string[] =>
  [...s.devices.values()].filter(d => d.person === person && !d.active).map(d => d.id)
/** Removed devices that still know the identity key in use. Only removals by older versions leave any. */
export const exposedTo = (s: ControlState, p: Person): string[] => (p.key ? removedDevices(s, p.id).filter(d => !p.without.includes(d)) : [])
/** The identity key to seal things to, or null while no key is safe. */
export const sealTo = (s: ControlState, p: Person): Bundle | null => (p.key && !exposedTo(s, p).length ? p.pub : null)
export { removedDevices }

export const liveInvite = (i: Invite, now: number): boolean => !i.revoked && i.used < i.uses && i.exp > now
