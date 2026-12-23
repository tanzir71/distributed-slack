/**
 * One workspace on one member's device: keys, membership, channels, and everything a person can do.
 * Reading and showing data lives in views.ts.
 */
import { writeSafe } from './disk.ts'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import * as Y from 'yjs'
import { b64, pack, random, randomId, sha256, text, unb64, utf8, type Bytes } from './bytes.ts'
import { bundleId, decrypt, encrypt, hkdf, keyId, principal, seal, sign, unseal, verify, type Bundle, type Principal, type Sealed } from './crypto.ts'
import { hlcMs } from './clock.ts'
import { bodyAad, makeEvent, readEvent, signedBytes, type Event } from './event.ts'
import {
  canManage, currentEpoch, emptyState, exposedTo, goneDevices, identityBytes, joinProof, LATE, liveInvite, makeCert, RANK, removedDevices, replay, roleAt, sealTo, workspaceId,
  photoOk, type ControlEvent, type ControlOp, type ControlState, type Cut, type DeviceCert, type Person, type Role,
} from './membership.ts'
import { Link, Replica, type Remote, type RemoteRole, type Statement } from './replica.ts'
import type { Addr, Transport } from './transport.ts'
import type { Frame } from './frame.ts'
import { Lan } from './lan.ts'
import { isChannelOp, MAX_TEXT, tidy, tidyFiles, type ChannelKind, type ChannelOp, type ContentOp, type DirectoryOp, type FileRef, type Forward, type Letter, type LinkCard, type Poll, type SelfOp } from './ops.ts'
import { FileStore } from './files.ts'
import { Tunnels } from './tunnel.ts'
import { words } from './words.ts'

export interface Channel {
  stream: string
  conv: string
  kind: ChannelKind
  name: string
  topic: string
  archived: boolean
  creator: string
  created: number
  /** Who is in a private channel or direct message; for a public one, the guests who were let in. */
  people: Set<string>
  keys: { id: string; people: string[]; hlc: string; without: string[]; dev: string }[]
  cuts: Map<string, Record<string, number>>
  known: boolean
}

/** What a person puts in a message. */
export interface Outgoing {
  text: string; files?: FileRef[]; thread?: string; also?: boolean; to?: string[]; all?: boolean; sys?: string; as?: { name: string; at: number }
  poll?: Poll; links?: LinkCard[]; fwd?: Forward
}
export interface Later { at: number; done: boolean; text: string }

export interface Vault { wrap(s: string): string; open(s: string): string }
export const plainVault: Vault = { wrap: s => s, open: s => s }

interface Saved {
  v: 1
  ws: string
  name: string
  disc: string
  mode: 'member' | 'joining' | 'recovering' | 'removed'
  node: string
  device?: string
  /** The seed of our identity key, and of the ones before it, oldest first. Older messages and letters need those. */
  identity?: string
  past?: string[]
  /** Our person id. Left out by older versions, where it was always the id of the identity key. */
  person?: string
  invite?: string
  inviteKind?: 'person' | 'device'
  by?: string
  addrs: [string, Addr][]
  created: number
}

export interface Options {
  now?: () => number
  vault?: Vault
  lan?: boolean
  log?: (...a: unknown[]) => void
  /** Automatic download limit in bytes. */
  autoFetch?: number
}

export const VIEWS_VERSION = 2

const OLD_KIT = 'This recovery kit is out of date. A device was removed after it was made, and that changed the account key. Use a newer kit. If you have none, ask an owner to remove you and invite you again.'

const LINK_VERSION = 1
interface InviteLink { v: number; w: string; d: string; s: string; n: string; b: string; k: 'person' | 'device' | 'kit'; a: [string, string, string[]][] }

export function parseLink(link: string): InviteLink {
  const m = /^\s*(?:muster:\/\/(?:join|device)\/|muster-kit:)([\w-]+)\s*$/.exec(link)
  if (!m) throw new Error('That does not look like a Muster link.')
  let j: InviteLink
  try { j = JSON.parse(text(unb64(m[1]))) } catch { throw new Error('That link is damaged. Copy it again, all of it.') }
  if (j.v !== LINK_VERSION) throw new Error('That link was made by a different version of Muster.')
  return j
}

export class Workspace extends Replica {
  info: Saved
  opts: Options
  vault: Vault
  events = new EventEmitter()
  state: ControlState = emptyState()
  control: ControlEvent[] = []
  signers = new Map<string, string>()
  keys = new Map<string, { secret: Bytes; scope: string }>()
  channels = new Map<string, Channel>()
  convs = new Map<string, string[]>()
  chanOps = new Map<string, { id: string; dev: string; seq: number; hlc: string; op: ChannelOp }[]>()
  /** The newest identity key we hold, and all of them with the oldest first. */
  identity: Principal | null = null
  identities: Principal[] = []
  /** Keys that letters offered us as ours, by seed. They count once the log names them. */
  private offered = new Map<string, Principal>()
  /** Why others turned our recovery kit down. */
  private refused = ''
  selfStream = ''
  invite: Principal | null = null
  addrs = new Map<string, Addr & { at: number }>()
  presence = new Map<string, { active: boolean; at: number }>()
  typing = new Map<string, Map<string, number>>()
  huddles = new Map<string, Map<string, { person: string; mic: boolean; cam: boolean; screen: boolean; at: number }>>()
  files: FileStore
  tunnels: Tunnels
  lan: Lan | null = null
  active = true
  keeperStats = new Map<string, { at: number; events: number; bytes: number; quota: number; up: number; acl: { n: number; hash: string } }>()
  private asked = new Map<string, number>()
  private lastAddr = ''
  private pendingReads = new Map<string, Record<string, number>>()
  private readTimer: NodeJS.Timeout | undefined
  private emitQueue = new Set<string>()
  private loading = false

  constructor(dir: string, info: Saved, opts: Options = {}) {
    const vault = opts.vault ?? plainVault
    const me = info.device ? principal(unb64(vault.open(info.device)))
      : info.invite ? principal(unb64(vault.open(info.invite))) : principal(unb64(vault.open(info.identity!)))
    super(dir, info.ws, me)
    this.info = info
    this.opts = opts
    this.vault = vault
    if (opts.log) this.log = opts.log
    if (opts.now) this.clock.now = opts.now
    if (info.invite) this.invite = principal(unb64(vault.open(info.invite)))
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS keys(id TEXT PRIMARY KEY, secret TEXT, scope TEXT, at INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS messages(
        n INTEGER PRIMARY KEY, id TEXT UNIQUE, stream TEXT, conv TEXT, dev TEXT, seq INTEGER, person TEXT, hlc TEXT, at INTEGER,
        arrived INTEGER, disp INTEGER, late INTEGER, text TEXT, files TEXT, thread TEXT, also INTEGER, sys TEXT, as_name TEXT,
        edited TEXT, deleted TEXT, mention INTEGER, extra TEXT);
      CREATE INDEX IF NOT EXISTS messages_conv ON messages(conv, disp, n);
      CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread, disp) WHERE thread<>'';
      CREATE INDEX IF NOT EXISTS messages_pos ON messages(stream, dev, seq);
      CREATE TABLE IF NOT EXISTS reactions(of TEXT, person TEXT, emoji TEXT, hlc TEXT, "on" INTEGER, stream TEXT, PRIMARY KEY(of, person, emoji)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pins(of TEXT PRIMARY KEY, stream TEXT, "on" INTEGER, by TEXT, hlc TEXT) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, stream TEXT, conv TEXT, title TEXT, by TEXT, at INTEGER, edited INTEGER, editor TEXT, title_hlc TEXT, deleted INTEGER, doc BLOB, text TEXT) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS files(id TEXT, msg TEXT, stream TEXT, conv TEXT, name TEXT, mime TEXT, size INTEGER, key TEXT, by TEXT, at INTEGER, have INTEGER, ref TEXT, PRIMARY KEY(id, msg)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS files_at ON files(at);
      CREATE TABLE IF NOT EXISTS inbox(msg TEXT PRIMARY KEY, why TEXT, at INTEGER, done INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS reads(stream TEXT, dev TEXT, seq INTEGER, PRIMARY KEY(stream, dev)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS marks(k TEXT, id TEXT, v TEXT, hlc TEXT, PRIMARY KEY(k, id)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS votes(of TEXT, person TEXT, pick TEXT, hlc TEXT, stream TEXT, PRIMARY KEY(of, person)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS closed(of TEXT PRIMARY KEY, stream TEXT, at INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS emoji(name TEXT PRIMARY KEY, img TEXT, by TEXT, hlc TEXT, off INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS scheduled(id TEXT PRIMARY KEY, conv TEXT, thread TEXT, body TEXT, at INTEGER, why TEXT) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS drafts(k TEXT PRIMARY KEY, conv TEXT, thread TEXT, body TEXT, at INTEGER) WITHOUT ROWID;
      CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(text, kind UNINDEXED, ref UNINDEXED, conv UNINDEXED, tokenize='unicode61 remove_diacritics 2', prefix='2 3');
    `)
    for (const r of this.db.all('SELECT * FROM keys')) this.keys.set(r.id, { secret: unb64(vault.open(r.secret)), scope: r.scope })
    for (const [n, a] of info.addrs) this.addrs.set(n, { ...a, at: 0 })
    for (const [n, a] of Object.entries(this.db.kv<Record<string, Addr & { at: number }>>('addrs') ?? {})) this.addrs.set(n, a)
    if (info.identity) this.setIdentities([...info.past ?? [], info.identity].map(s => principal(unb64(vault.open(s)))))
    this.files = new FileStore(this)
    this.tunnels = new Tunnels(this)
    this.load()
  }

  // --- opening ------------------------------------------------------------------

  static read(dir: string): Saved { return JSON.parse(readFileSync(join(dir, 'workspace.json'), 'utf8')) }
  static exists(dir: string) { return existsSync(join(dir, 'workspace.json')) }
  save() { Workspace.write(this.dir, this.info) }
  static write(dir: string, info: Saved) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeSafe(join(dir, 'workspace.json'), JSON.stringify(info, null, 2))
  }

  static create(dir: string, a: { name: string; person: string; device: string; kind?: DeviceCert['kind']; node: { id: string; secret: Bytes } }, opts: Options = {}): Workspace {
    const vault = opts.vault ?? plainVault
    const who = principal(), dev = principal()
    const disc = randomId(32)
    const info: Saved = {
      v: 1, ws: workspaceId(who.id, disc), name: a.name, disc: vault.wrap(disc), mode: 'member', node: vault.wrap(b64(a.node.secret)),
      device: vault.wrap(b64(dev.seed)), identity: vault.wrap(b64(who.seed)), addrs: [], created: Date.now(),
    }
    Workspace.write(dir, info)
    const w = new Workspace(dir, info, opts)
    const control = w.addKey(random(32), 'control'), members = w.addKey(random(32), 'members')
    const cert = makeCert(who, dev, a.node.id, a.device, a.kind ?? 'laptop', w.clock.now())
    w.postControl({ t: 'create', name: a.name, disc, person: { pub: who.pub, name: a.person }, device: cert }, control)
    w.postControl({ t: 'epoch', control, members, without: [] }, control)
    w.keepKeysForRecovery()
    w.createChannel({ name: 'general', topic: 'Everything that concerns the whole team', kind: 'public', people: [] })
    return w
  }

  static join(dir: string, link: string, node: { id: string; secret: Bytes }, opts: Options = {}): Workspace {
    const l = parseLink(link)
    const vault = opts.vault ?? plainVault
    const info: Saved = {
      v: 1, ws: l.w, name: l.n, disc: vault.wrap(l.d), mode: l.k === 'kit' ? 'recovering' : 'joining', node: vault.wrap(b64(node.secret)), by: l.b,
      addrs: l.a.map(([n, relay, direct]) => [n, { relay, direct }]), created: Date.now(),
      ...(l.k === 'kit' ? { identity: vault.wrap(l.s) } : { invite: vault.wrap(l.s), inviteKind: l.k }),
    }
    Workspace.write(dir, info)
    return new Workspace(dir, info, opts)
  }

  nodeSecret(): Bytes { return unb64(this.vault.open(this.info.node)) }
  disc(): Bytes { return unb64(this.vault.open(this.info.disc)) }

  /** Oldest first. The stream with our personal things is named after our first key and keeps that name. */
  private setIdentities(all: Principal[]) {
    this.identities = all
    this.identity = all.at(-1) ?? null
    const first = all.find(p => p.id === this.myPerson)
    this.selfStream = first ? 's' + b64(hkdf(first.seed, 'muster/self-stream/1', 16)) : ''
  }
  private saveIdentities(all: Principal[], person: string) {
    this.info.person = person
    this.info.identity = this.vault.wrap(b64(all.at(-1)!.seed))
    this.info.past = all.slice(0, -1).map(p => this.vault.wrap(b64(p.seed)))
    this.save()
    this.setIdentities(all)
  }
  /** Remembers seeds from a letter. Anyone in the workspace can write us a letter, so they prove nothing yet. */
  private offer(seeds: unknown) {
    for (const s of Array.isArray(seeds) ? seeds.slice(-50).map(String) : []) if (s.length === 43 && !this.offered.has(s) && this.offered.size < 200) this.offered.set(s, principal(unb64(s)))
  }
  /** Takes up the identity keys that the log names as ours, once we were given them. True if there was a new one. */
  private meetIdentity(): boolean {
    // With a recovery kit we have the key, and learn from the log whose it is.
    const p = this.info.mode === 'recovering' ? [...this.state.people.values()].find(p => p.key === this.identity?.id) : this.state.people.get(this.myPerson)
    if (!p || !this.identity) return false
    const held = new Map([...this.offered.values(), ...this.identities].map(i => [i.id, i]))
    const named = p.keys.map(k => held.get(k)).filter(k => !!k)
    // When two of our devices make a key at once, only one counts. The other was in use for a moment, so it stays for reading.
    const tried = this.control.flatMap(e => { try { return e.op.t === 'identity' && this.personOf(e.dev) === p.id ? [bundleId(e.op.pub)] : [] } catch { return [] } })
    const spare = [...new Set([...this.identities.map(i => i.id), ...tried])].filter(id => !p.keys.includes(id) && held.has(id)).map(id => held.get(id)!)
    const all = [...spare, ...named]
    if (!named.length || (all.map(i => i.id).join() === this.identities.map(i => i.id).join() && this.myPerson === p.id)) return false
    this.saveIdentities(all, p.id)
    return true
  }
  private selfKey = (p: Principal): Bytes => hkdf(p.seed, 'muster/self-key/1')

  /** Rebuilds in-memory state from stored events. */
  private load() {
    this.loading = true
    for (const r of this.db.all("SELECT * FROM events WHERE stream='control' ORDER BY n")) {
      const e = this.rowEvent(r)
      const op = this.open(e) as ControlOp | null
      if (op) this.noteControl(e, op)
    }
    this.state = replay(this.control)
    for (const r of this.db.all("SELECT * FROM events WHERE stream='directory' ORDER BY n")) {
      const op = this.open(this.rowEvent(r)) as DirectoryOp | null
      if (op?.t === 'chan') this.expected.add(op.stream)
    }
    for (const [id, k] of this.keys) {
      if (k.scope.startsWith('stream:')) this.expected.add(k.scope.slice(7))
      if (k.scope === 'derived') this.expected.add(id.slice(id.indexOf(':') + 1))
    }
    for (const r of this.db.all('SELECT DISTINCT stream FROM events')) if (!['control', 'mail', 'directory', this.selfStream].includes(r.stream)) this.loadChannel(r.stream)
    if (this.db.kv('views') !== VIEWS_VERSION) {
      for (const s of this.vv.keys()) if (this.streamOrder(s) >= 3) this.rebuild(s)
      this.db.setKv('views', VIEWS_VERSION)
    }
    this.loading = false
  }

  private loadChannel(stream: string) {
    const ops: { id: string; dev: string; seq: number; hlc: string; op: ChannelOp }[] = []
    for (const r of this.db.all('SELECT * FROM events WHERE stream=? AND open=2 ORDER BY n', stream)) {
      const e = this.rowEvent(r)
      const op = this.open(e) as ChannelOp | null
      if (op) ops.push({ id: e.id, dev: e.dev, seq: e.seq, hlc: e.hlc, op })
    }
    if (ops.length) { this.chanOps.set(stream, ops); this.settle(stream) }
  }

  rowEvent(r: any): Event {
    const [, ws, stream, dev, seq, prev, parents, hlc, key, bodyHash, bodyLen, erase, files] = JSON.parse(text(r.head))
    return { ws, stream, dev, seq, prev, parents, hlc, key, bodyHash, bodyLen, erase, files, id: r.id, head: r.head, sig: r.sig, body: r.body }
  }

  async start(net: Transport) {
    await super.start(net)
    const loop = () => {
      this.connectAll()
      this.tick()
      const a = net.addr(), s = JSON.stringify(a)
      if (s !== this.lastAddr) { this.lastAddr = s; for (const l of this.links) this.sendAddr(l) }
      const now = Date.now()
      for (const [stream, m] of this.huddles) for (const [d, x] of m) if (d !== this.me.id && now - x.at > 14_000) { m.delete(d); this.changed('huddle', stream) }
      this.after(1500, loop)
    }
    loop()
    if (this.opts.lan !== false) {
      this.lan = new Lan(this.disc(), () => ({ node: net.id, direct: net.addr().direct }), (node, direct) => {
        const old = this.addrs.get(node)
        this.learn(node, { relay: old?.relay ?? '', direct: [...new Set([...direct, ...(old?.direct ?? [])])].slice(0, 12), at: Date.now() })
        if (this.wantsLink(node)) { this.backoff.delete(node); this.dial(node, this.addrs.get(node)) }
      })
      this.lan.start()
    }
    if (this.info.mode === 'member') this.after(300, () => this.upkeep())
  }

  async stop() {
    this.lan?.stop()
    this.tunnels.stop()
    this.flushReads()
    this.db.setKv('addrs', Object.fromEntries(this.addrs))
    await super.stop()
  }

  // --- telling the interface --------------------------------------------------------

  /** Collects changes and reports each topic once. */
  changed(topic: string, id = '') {
    if (this.loading) return
    const k = id ? topic + ':' + id : topic
    if (!this.emitQueue.size) setTimeout(() => {
      const all = [...this.emitQueue]
      this.emitQueue.clear()
      if (!this.stopped) this.events.emit('change', all)
    }, 25)
    this.emitQueue.add(k)
  }

  // --- who we are -----------------------------------------------------------------------

  get myPerson(): string { return this.info.person ?? this.identity?.id ?? '' }
  person(): Person | undefined { return this.state.people.get(this.myPerson) }
  role(): Role { return this.person()?.role ?? 'guest' }
  isMember(): boolean { return this.info.mode === 'member' && !!this.person()?.active && !!this.state.devices.get(this.me.id)?.active }
  personOf(dev: string): string { return this.state.devices.get(dev)?.person ?? '' }
  private need(role: Role, what: string) {
    if (!this.isMember()) throw new Error('You are not a member of this workspace.')
    if (RANK[this.role()] < RANK[role]) throw new Error(`Only ${role === 'owner' ? 'an owner' : role === 'admin' ? 'an owner or admin' : 'a member'} can ${what}.`)
  }

  hello(): { role: RemoteRole; who: Principal } {
    if (this.info.mode === 'joining' && this.invite) return { role: 'invite', who: this.invite }
    if (this.info.mode === 'recovering' && this.identity) return { role: 'identity', who: this.identity }
    return { role: 'device', who: this.me }
  }

  classify(role: RemoteRole, id: string, pub: Bundle, l: Link): Remote | null {
    const r = { role, id, pub, person: '' }
    if (role === 'device') {
      const d = this.state.devices.get(id)
      // One that signed up just too late is treated like a removed one, so that it hears why.
      if (!d) return { ...r, kind: this.control.some(e => e.dev === id && Object.values(LATE).includes(this.state.rejected.get(e.id) ?? '')) ? 'gone' : 'stranger' }
      if (d.node !== l.conn.remote) return null
      const p = this.state.people.get(d.person)
      return { ...r, person: d.person, kind: d.active && p?.active ? 'member' : 'gone' }
    }
    if (role === 'keeper') {
      const k = this.state.keepers.get(id)
      if (k) return k.active && k.node === l.conn.remote ? { ...r, kind: 'keeper' } : null
      return this.info.mode === 'member' && this.state.people.size ? null : { ...r, kind: 'stranger' }
    }
    if (role === 'invite') {
      const i = this.state.inviteList.get(id)
      return i && liveInvite(i, this.clock.now()) ? { ...r, kind: 'invite' } : null
    }
    if (role === 'identity') { const p = [...this.state.people.values()].find(p => p.key === id); return p?.active ? { ...r, person: p.id, kind: 'identity' } : null }
    if (role === 'pair') return this.pairing && (this.pairing.until > Date.now() || this.pairing.done === id) ? { ...r, kind: 'pair' } : null
    return null
  }

  refusal(role: RemoteRole, id: string): string {
    return role === 'identity' && [...this.state.people.values()].some(p => p.key !== id && p.keys.includes(id)) ? 'old kit' : ''
  }
  canSee(r: Remote, stream: string): boolean {
    if (stream === 'control' || stream === 'mail') return r.kind !== 'stranger' && r.kind !== 'pair' && (stream === 'control' || r.kind !== 'gone')
    if (r.kind === 'keeper') return this.mine(stream)
    if (r.kind !== 'member') return false
    return this.personSees(r.person, stream)
  }
  /** Whether a stream concerns us at all. */
  private mine(stream: string): boolean {
    if (stream === this.selfStream) return true
    if (stream === 'directory') return RANK[this.role()] >= RANK.member
    return this.expected.has(stream) || (this.channels.has(stream) ? this.personSees(this.myPerson, stream) : this.keysFor(stream))
  }
  personSees(person: string, stream: string): boolean {
    const p = this.state.people.get(person)
    if (!p?.active) return false
    if (stream === this.selfStream) return person === this.myPerson
    if (stream === 'directory') return RANK[p.role] >= RANK.member
    const c = this.channels.get(stream)
    if (!c?.known) return false
    return c.people.has(person) || (c.kind === 'public' && RANK[p.role] >= RANK.member)
  }
  acceptsStream(r: Remote, stream: string): boolean {
    return (r.kind === 'member' && this.expected.has(stream)) || (r.kind === 'stranger' && (stream === 'control' || stream === 'mail')) || (r.kind === 'keeper' && this.keysFor(stream))
  }
  private keysFor(stream: string): boolean { return this.channels.has(stream) || [...this.keys.values()].some(k => k.scope === 'stream:' + stream) }

  myStreams(): string[] {
    const out = ['control', 'mail']
    if (this.info.mode !== 'member') return out
    if (RANK[this.role()] >= RANK.member) out.push('directory')
    if (this.selfStream) out.push(this.selfStream)
    for (const c of this.channels.values()) if (this.personSees(this.myPerson, c.stream)) out.push(c.stream)
    for (const s of this.expected) if (!out.includes(s)) out.push(s)
    return [...new Set(out)]
  }
  /** Streams we have been told about but hold nothing from yet. */
  expected = new Set<string>()
  streamsFor(r: Remote): string[] {
    const mine = this.myStreams()
    if (r.kind === 'keeper') return mine
    return mine.filter(s => this.canSee(r, s))
  }
  streamOrder(s: string): number { return s === 'mail' ? 0 : s === 'control' ? 1 : s === 'directory' ? 2 : s === this.selfStream ? 3 : 4 }

  // --- keys ------------------------------------------------------------------------------

  addKey(secret: Bytes, scope: string, id = keyId(secret)): string {
    const old = this.keys.get(id)
    if (old) return id
    this.keys.set(id, { secret, scope })
    this.db.run('INSERT OR REPLACE INTO keys(id,secret,scope,at) VALUES(?,?,?,?)', id, this.vault.wrap(b64(secret)), scope, Date.now())
    return id
  }
  private derive = (members: Bytes, stream: string): Bytes => hkdf(members, pack('muster/channel/1', stream))

  contentKey(stream: string, id: string): Bytes | null {
    if (stream === this.selfStream) { const p = this.identities.find(p => selfName(p.id, this.myPerson) === id); return p ? this.selfKey(p) : null }
    const k = this.keys.get(id)
    if (k) return k.scope === 'members' ? this.derive(k.secret, stream) : k.scope === 'control' ? (stream === 'control' ? k.secret : null) : k.scope === 'stream:' + stream ? k.secret : null
    return this.keys.get(id + ':' + stream)?.secret ?? null
  }

  /** The key to write with now. */
  /** Whether the first channel is here with its key, so something can be written. */
  canPost(): boolean {
    const c = [...this.channels.values()].find(c => c.kind !== 'dm' && !c.archived)
    if (!c) return false
    try { return !!this.writingKey(c.stream) } catch { return false }
  }
  writingKey(stream: string): { id: string; key: Bytes } {
    if (stream === this.selfStream && this.identity) return { id: selfName(this.identity.id, this.myPerson), key: this.selfKey(this.identity) }
    const { epoch } = currentEpoch(this.state)
    let id: string | undefined
    if (stream === 'control') id = epoch?.control
    else {
      const c = this.channels.get(stream)
      if (stream === 'directory' || c?.kind === 'public') id = epoch?.members
      else if (c) id = this.channelKey(c)?.id
    }
    const key = id && this.contentKey(stream, id)
    if (!id || !key) { if (id) this.askForKey(stream, id); throw new Error('Still waiting for the newest key from a teammate. Try again in a moment.') }
    return { id, key }
  }
  /** The newest key of a private channel that nobody outside it was given, and no removed device either. */
  channelKey(c: Channel) {
    const now = this.membersOf(c), out = new Set(goneDevices(this.state))
    return c.keys.filter(k => k.people.every(p => now.has(p)) && !out.has(k.dev) && this.removedOf(k.people).every(d => k.without.includes(d))).sort((a, b) => (a.hlc < b.hlc ? 1 : -1))[0]
  }
  private removedOf(people: string[]): string[] { return people.flatMap(p => removedDevices(this.state, p)) }

  open(e: Event): any | null {
    if (!e.body) return null
    try {
      if (e.stream === 'mail') return JSON.parse(text(e.body))
      const k = this.contentKey(e.stream, e.key)
      if (!k) return null
      const o = JSON.parse(text(decrypt(k, e.body, bodyAad(e))))
      // Our own devices are trusted. Everyone else's words are not, and there is one place to check them: here.
      return e.stream === 'control' || e.stream === 'directory' || e.stream === this.selfStream ? (o && typeof o === 'object' ? o : { t: '' }) : tidy(o)
    } catch { return null }
  }

  // --- writing --------------------------------------------------------------------------

  private write(stream: string, keyName: string, body: Bytes, extra: { erase?: string[]; files?: string[] } = {}, plain: any = null): Event {
    const cur = this.vvOf(stream).get(this.me.id)
    const e = makeEvent(this.me, {
      ws: this.ws, stream, seq: (cur?.seq ?? 0) + 1, prev: cur?.id ?? '', parents: this.headsOf(stream), hlc: this.clock.tick(),
      key: keyName, erase: extra.erase ?? [], files: extra.files ?? [],
    }, body)
    this.db.tx(() => {
      this.insert(e, this.clock.now())
      this.accepted(stream, [e], null, plain)
    })
    this.spread(stream, null)
    return e
  }

  /** Encrypts, signs and saves one operation. It is on disk when this returns. */
  post(stream: string, op: ChannelOp | ContentOp | SelfOp | DirectoryOp | ControlOp, extra: { erase?: string[]; files?: string[] } = {}, key?: string): Event {
    // After a removal the first one to write makes the new key, instead of waiting for upkeep.
    const c = key ? undefined : this.channels.get(stream)
    if (c && c.kind !== 'public' && !this.channelKey(c) && this.isMember() && this.membersOf(c).has(this.myPerson)) this.rekeyChannel(stream)
    const k = key ? { id: key, key: this.contentKey(stream, key)! } : this.writingKey(stream)
    const seq = (this.vvOf(stream).get(this.me.id)?.seq ?? 0) + 1
    const aad = bodyAad({ ws: this.ws, stream, dev: this.me.id, seq, key: k.id })
    const plain = utf8(JSON.stringify(op))
    if (plain.length > 2 << 20) throw new Error('That is too long to send as one message.')
    return this.write(stream, k.id, encrypt(k.key, plain, aad), extra)
  }
  postControl(op: ControlOp, key?: string): Event {
    const e = this.post('control', op, {}, key)
    const why = this.state.rejected.get(e.id)
    if (why) throw new Error('That was not allowed: ' + why + '.')
    return e
  }
  private mail(to: Bundle[], letter: Letter, anonymous = false) {
    if (!to.length) return
    const box = seal(to, letter, this.ws + '|mail', anonymous)
    this.write('mail', '', utf8(JSON.stringify(box)))
  }

  // --- taking in events --------------------------------------------------------------------

  signerOf(e: Event): string | null {
    const s = this.signers.get(e.dev)
    if (s) return s
    if (e.stream !== 'control') return null
    const op = this.open(e) as ControlOp | null
    if (!op || !(op.t === 'create' || op.t === 'join' || op.t === 'device')) return null
    return bundleId(op.device.pub) === e.dev ? op.device.pub.s : null
  }
  signerOfStatement(dev: string): string | null { return this.signers.get(dev) ?? this.state.keepers.get(dev)?.pub.s ?? null }

  /** Keys can arrive in letters whose author we cannot check yet. A wrong key only fails to open things. */
  onLimbo(list: Event[]) {
    let got = false
    for (const e of list) if (e.stream === 'mail' && e.body && !this.isMemberReady()) got = this.readLetter(e, false) || got
    if (got) this.after(0, () => this.keysArrived())
  }
  private isMemberReady() { return this.state.people.size > 0 }

  accepted(stream: string, events: Event[], _link: Link | null, _plain?: unknown) {
    if (stream === 'control') return this.gotControl(events)
    if (stream === 'mail') {
      let got = false
      for (const e of events) got = this.readLetter(e, true) || got
      if (got) this.after(0, () => this.keysArrived())
      return
    }
    this.db.tx(() => { for (const e of events) this.take(e) })
  }

  /** Decrypts one event and files it. open: 0 locked, 1 done, 2 channel operation. */
  private take(e: Event) {
    const op = this.open(e)
    if (!op) {
      if (e.body) { if (e.stream !== this.selfStream) this.askForKey(e.stream, e.key) } else this.db.run('UPDATE events SET open=1 WHERE id=?', e.id)
      return
    }
    const ch = isChannelOp(op)
    this.db.run('UPDATE events SET open=? WHERE id=?', ch ? 2 : 1, e.id)
    if (e.stream === 'directory') {
      if (op.t === 'chan' && typeof op.stream === 'string' && !this.channels.has(op.stream)) { this.expected.add(op.stream); this.after(0, () => this.look([op.stream])) }
      if (op.t === 'emoji') this.gotEmoji(e, op)
      return
    }
    if (e.stream === this.selfStream) return this.selfOp(e, op)
    if (ch) {
      const l = this.chanOps.get(e.stream) ?? []
      l.push({ id: e.id, dev: e.dev, seq: e.seq, hlc: e.hlc, op })
      this.chanOps.set(e.stream, l)
      const was = this.channels.get(e.stream)
      this.settle(e.stream)
      if (!was || op.t === 'add' || op.t === 'drop') this.after(0, () => { this.look([e.stream]); this.unlock(); this.upkeepSoon() })
      if (op.t === 'drop') this.rebuildSoon(e.stream)
      this.changed('state')
      return
    }
    this.project(e, op as ContentOp)
  }

  private gotEmoji(e: Event, op: Extract<DirectoryOp, { t: 'emoji' }>) {
    const name = String(op.name).toLowerCase()
    if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(name)) return
    this.db.run('INSERT INTO emoji(name,img,by,hlc,off) VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET img=excluded.img,by=excluded.by,hlc=excluded.hlc,off=excluded.off WHERE excluded.hlc>hlc',
      name, photoOk(op.img) ? op.img : '', this.personOf(e.dev), e.hlc, op.off ? 1 : 0)
    this.changed('state')
  }
  setEmoji(name: string, img?: string, off = false) {
    this.need('member', 'add team emoji')
    const n = name.trim().toLowerCase().replace(/\s+/g, '-')
    if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(n)) throw new Error('Use a short name: letters, numbers, dashes.')
    this.post('directory', { t: 'emoji', name: n, img, off })
  }

  private noteControl(e: Event, op: ControlOp) {
    if (op.t === 'create' || op.t === 'join' || op.t === 'device') if (bundleId(op.device.pub) === e.dev) this.signers.set(e.dev, op.device.pub.s)
    this.control.push({ id: e.id, ws: e.ws, dev: e.dev, parents: e.parents, hlc: e.hlc, op })
    this.db.run('UPDATE events SET open=1 WHERE id=?', e.id)
  }

  private gotControl(events: Event[]) {
    let n = 0
    for (const e of events) {
      const op = this.open(e) as ControlOp | null
      if (op) { this.noteControl(e, op); n++ } else if (e.body) this.askForKey('control', e.key)
    }
    if (n) this.controlChanged()
  }

  private controlChanged() {
    const before = this.state
    this.state = replay(this.control)
    if (this.state.name && this.state.name !== this.info.name) { this.info.name = this.state.name; this.save() }
    this.gotIdentity()
    const goneBefore = new Set(goneDevices(before))
    const newlyGone = goneDevices(this.state).filter(d => !goneBefore.has(d) || before.devices.size === 0)
    const backAgain = [...goneBefore].some(d => !goneDevices(this.state).includes(d))
    for (const s of this.channels.keys()) this.settle(s)
    // A new role can open streams that were out of reach, for us or for the person it was given to.
    const roles = (s: ControlState) => [...s.people.values()].map(p => p.id + p.role).sort().join()
    if (before.people.size && roles(before) !== roles(this.state)) this.after(50, () => this.look(this.myStreams()))
    if (newlyGone.length || backAgain) {
      for (const [s, v] of this.vv) if (this.streamOrder(s) === 4 && (backAgain || newlyGone.some(d => v.has(d)))) this.rebuildSoon(s)
    }
    if (this.info.mode === 'member' && this.state.people.size) {
      const me = this.state.people.get(this.myPerson), dev = this.state.devices.get(this.me.id)
      const refused = !dev && this.control.some(e => e.dev === this.me.id && this.state.rejected.has(e.id) && (e.op.t === 'join' || e.op.t === 'device'))
      if ((me && !me.active) || (dev && !dev.active) || refused) {
        this.info.mode = 'removed'
        this.save()
        this.events.emit('removed')
      }
    }
    this.after(0, () => { this.reclassify(); this.retryLimbo() })
    this.upkeepSoon()
    this.changed('state')
    this.changed('people')
  }

  private readLetter(e: Event, checked: boolean): boolean {
    if (!e.body) return false
    let box: Sealed
    try { box = JSON.parse(text(e.body)) } catch { return false }
    for (const p of [this.info.mode === 'joining' ? null : this.me, ...[...this.identities].reverse(), this.invite]) {
      const l = p && unseal<Letter>(p, box, this.ws + '|mail')
      if (l) return this.takeLetter(l, checked)
    }
    return false
  }

  private takeLetter(l: Letter, checked: boolean): boolean {
    const before = this.keys.size
    const derived = (list: { stream: string; id: string; secret: string }[] | undefined) => {
      for (const d of list ?? []) { this.addKey(unb64(d.secret), 'derived', d.id + ':' + d.stream); if (!this.channels.has(d.stream)) this.expected.add(d.stream) }
    }
    if (l.k === 'epoch') {
      this.addKey(unb64(l.control), 'control')
      if (l.members) this.addKey(unb64(l.members), 'members')
      derived(l.derived)
    } else if (l.k === 'bundle') {
      for (const s of l.control) this.addKey(unb64(s), 'control')
      for (const s of l.members) this.addKey(unb64(s), 'members')
      derived(l.derived)
      for (const s of l.streams ?? []) { for (const k of s.keys) this.addKey(unb64(k), 'stream:' + s.stream); if (!this.channels.has(s.stream)) this.expected.add(s.stream) }
      if (l.identity && this.info.mode === 'joining' && this.info.inviteKind === 'device' && !this.identity) {
        const all = [...l.past ?? [], l.identity].map(s => principal(unb64(s)))
        this.saveIdentities(all, l.person ?? all[0].id)
        this.after(0, () => this.rereadMail())
      } else if (l.past) { this.offer(l.past); this.gotIdentity() }
    } else if (l.k === 'identity') {
      this.offer(l.seeds)
      this.gotIdentity()
    } else if (l.k === 'grant') {
      if (!checked) return false
      for (const s of l.keys) this.addKey(unb64(s), 'stream:' + l.stream)
      if (this.db.kv('out:' + l.stream)) this.expected.add(l.stream)
      if (!this.channels.has(l.stream)) this.expected.add(l.stream)
    } else if (l.k === 'guest') derived(l.derived)
    return this.keys.size > before
  }

  /** After news about our identity key: takes it up, or looks for the letter that brings it. */
  private gotIdentity() {
    if (this.meetIdentity()) this.after(0, () => { this.rereadMail(); this.keysArrived(); this.look([this.selfStream]) })
    const key = this.person()?.key
    if (key && this.info.mode === 'member' && !this.identities.some(p => p.id === key) && this.sought !== key) {
      this.sought = key
      this.after(0, () => this.rereadMail())
    }
  }
  private sought = ''

  /** Reads every letter again, after learning a new identity. */
  private rereadMail() {
    let got = false
    for (const r of this.db.all("SELECT * FROM events WHERE stream='mail' ORDER BY n")) got = this.readLetter(this.rowEvent(r), true) || got
    if (got) this.keysArrived()
  }

  private keysArrived() {
    this.unlock()
    this.retryLimbo()
    const s = [...this.expected].filter(x => !this.channels.has(x))
    if (this.info.mode === 'member') this.look(s)
    this.changed('state')
  }

  /** Asks around for streams we have just learned about. Only devices that can see them are told. */
  private look(streams: string[]) {
    this.announceAll(streams)
    this.revisit()
  }

  /** Tries again to open events that arrived before their key. */
  unlock() {
    const control = this.db.all("SELECT * FROM events WHERE open=0 AND stream='control' ORDER BY n").map(r => this.rowEvent(r)).filter(e => this.open(e))
    if (control.length) this.gotControl(control)
    this.db.tx(() => {
      for (const r of this.db.all("SELECT * FROM events WHERE open=0 AND stream NOT IN ('control','mail') ORDER BY n LIMIT 50000")) {
        const e = this.rowEvent(r)
        if (!e.body || this.contentKey(e.stream, e.key)) this.take(e)
      }
    })
  }

  private askForKey(stream: string, id: string) {
    const k = stream + '|' + id
    if (this.loading || !id || (this.asked.get(k) ?? 0) > Date.now() - 5000) return
    this.asked.set(k, Date.now())
    this.after(300, () => {
      if (this.contentKey(stream, id)) return
      for (const l of this.links) if (l.remote?.kind === 'member' && this.canSee(l.remote, stream)) l.send({ k: 'needkey', s: stream, id })
    })
  }

  private giveKey(l: Link, stream: string, id: string) {
    const p = this.state.people.get(l.remote!.person)
    if (l.remote!.kind !== 'member' || !p || !this.canSee(l.remote!, stream)) return
    const out: { id: string; secret: string; scope: string }[] = []
    const k = this.keys.get(id)
    if (stream === 'control' && k?.scope === 'control') out.push({ id, secret: b64(k.secret), scope: 'control' })
    else if (k?.scope === 'members') {
      const ep = this.state.epochs.find(e => e.members === id)
      if (!p.history && (!ep || hlcMs(ep.hlc) < p.joined)) return
      if (RANK[p.role] >= RANK.member) out.push({ id, secret: b64(k.secret), scope: 'members' })
      else out.push({ id: id + ':' + stream, secret: b64(this.derive(k.secret, stream)), scope: 'derived' })
    } else if (k?.scope === 'stream:' + stream) out.push({ id, secret: b64(k.secret), scope: k.scope })
    if (out.length) l.send({ k: 'keys', box: seal([l.remote!.pub], out, this.ws + '|keys') })
  }

  // --- channels ---------------------------------------------------------------------------------

  /** Works out a channel from its operations, in time order. */
  private settle(stream: string) {
    const ops = [...(this.chanOps.get(stream) ?? [])].sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.id < b.id ? -1 : 1))
    const meta = ops.find(o => o.op.t === 'meta')
    if (!meta || meta.op.t !== 'meta') return
    const c: Channel = {
      stream, conv: stream, kind: meta.op.kind, name: meta.op.name.slice(0, 80), topic: String(meta.op.topic ?? '').slice(0, 250), archived: !!meta.op.again?.archived,
      creator: meta.op.again?.by ?? this.personOf(meta.dev), created: meta.op.again?.at ?? hlcMs(meta.hlc), people: new Set(meta.op.kind === 'public' && !meta.op.again ? [] : meta.op.people),
      keys: meta.op.key ? [{ id: meta.op.key, people: meta.op.people, hlc: meta.hlc, without: meta.op.without ?? [], dev: meta.dev }] : [], cuts: new Map(), known: true,
    }
    for (const o of ops) {
      const by = this.personOf(o.dev), p = this.state.people.get(by)
      const inside = c.kind === 'public' ? !!p && (RANK[p.role] >= RANK.member || c.people.has(by)) : c.people.has(by)
      const op = o.op
      if (op.t === 'meta' || !p || o.hlc < meta.hlc) continue
      if (op.t === 'drop') {
        // Anyone inside may record that a removed person is out. Otherwise: yourself, the creator, or an admin.
        const gone = !this.state.people.get(op.person)?.active
        if (c.kind !== 'dm' && (op.person === by || (inside && (by === c.creator || RANK[p.role] >= RANK.admin || gone)))) {
          c.people.delete(op.person)
          c.cuts.set(op.person, op.cut ?? {})
        }
        continue
      }
      if (!inside) continue
      if (op.t === 'set' && c.kind !== 'dm') {
        if (RANK[p.role] < RANK.member) continue
        if (op.name !== undefined) c.name = String(op.name).slice(0, 80) || c.name
        if (op.topic !== undefined) c.topic = String(op.topic).slice(0, 250)
        if (op.archived !== undefined) c.archived = !!op.archived
      } else if (op.t === 'add' && c.kind !== 'dm' && RANK[p.role] >= RANK.member) {
        for (const x of op.people) { c.people.add(x); c.cuts.delete(x) }
      } else if (op.t === 'rekey') c.keys.push({ id: op.key, people: op.people, hlc: o.hlc, without: op.without ?? [], dev: o.dev })
    }
    const out = this.db.kv<string>('out:' + stream)
    if (out && !ops.some(o => o.op.t === 'add' && o.op.people.includes(this.myPerson) && o.hlc > out)) c.people.delete(this.myPerson)
    if (c.kind === 'dm') c.conv = 'dm-' + b64(sha256(utf8([...c.people].sort().join('|'))).subarray(0, 15))
    this.channels.set(stream, c)
    this.expected.delete(stream)
    const l = this.convs.get(c.conv) ?? []
    if (!l.includes(stream)) { l.push(stream); l.sort(); this.convs.set(c.conv, l) }
  }

  /** People who are in a channel now. */
  membersOf(c: Channel): Set<string> {
    const out = new Set<string>()
    for (const p of this.state.people.values()) if (p.active && (c.people.has(p.id) || (c.kind === 'public' && RANK[p.role] >= RANK.member))) out.add(p.id)
    return out
  }
  channelOf(conv: string): Channel {
    const s = this.convs.get(conv)?.[0]
    const c = s && this.channels.get(s)
    if (!c || !this.personSees(this.myPerson, c.stream)) throw new Error('That channel is not on this device.')
    return c
  }

  /** Everyone's devices, plus their identity keys so that a recovery kit can read it. Never a key that a removed device knows. */
  private bundlesFor(people: Iterable<string>): Bundle[] {
    const set = new Set(people)
    const out: Bundle[] = []
    for (const d of this.state.devices.values()) if (d.active && set.has(d.person) && this.state.people.get(d.person)?.active) out.push(d.pub)
    for (const id of set) { const p = this.state.people.get(id), k = p?.active && sealTo(this.state, p); if (k) out.push(k) }
    return out
  }
  private channelSecrets(stream: string): string[] { return [...this.keys.values()].filter(k => k.scope === 'stream:' + stream).map(k => b64(k.secret)) }
  private derivedFor(stream: string, all = true) {
    const { epoch } = currentEpoch(this.state)
    return [...this.keys].filter(([id, k]) => k.scope === 'members' && (all || id === epoch?.members)).map(([id, k]) => ({ stream, id, secret: b64(this.derive(k.secret, stream)) }))
  }

  createChannel(a: { name: string; topic: string; kind: ChannelKind; people: string[] }): string {
    if (this.state.people.size) this.need('member', 'create channels')
    const name = a.kind === 'dm' ? '' : a.name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 60)
    if (a.kind !== 'dm') {
      if (!name) throw new Error('Give the channel a name.')
      if ([...this.channels.values()].some(c => c.kind !== 'dm' && c.name === name && this.personSees(this.myPerson, c.stream))) throw new Error(`There is already a channel called ${name}.`)
    }
    const stream = 'c' + randomId(16)
    const people = [...new Set([this.myPerson, ...a.people])].filter(p => this.state.people.get(p)?.active)
    if (a.kind === 'public') {
      const { epoch } = currentEpoch(this.state)
      this.post(stream, { t: 'meta', kind: 'public', name, topic: a.topic, people: [], key: '' }, {}, epoch!.members)
      this.post('directory', { t: 'chan', stream })
    } else {
      const secret = random(32), id = this.addKey(secret, 'stream:' + stream)
      this.mail(this.bundlesFor(people), { k: 'grant', stream, keys: [b64(secret)] }, true)
      this.post(stream, { t: 'meta', kind: a.kind, name, topic: a.topic, people, key: id, without: this.removedOf(people) }, {}, id)
    }
    const conv = this.channels.get(stream)!.conv
    if (a.kind !== 'dm') this.setMark('join', conv, true)
    return conv
  }

  /** Opens the conversation with exactly these people, making it if needed. */
  direct(people: string[]): string {
    const all = [...new Set([this.myPerson, ...people])]
    for (const p of all) if (!this.state.people.has(p)) throw new Error('That person is not in this workspace.')
    const conv = 'dm-' + b64(sha256(utf8(all.sort().join('|'))).subarray(0, 15))
    if (this.convs.has(conv)) return conv
    return this.createChannel({ name: '', topic: '', kind: 'dm', people: all })
  }

  addToChannel(conv: string, people: string[]) {
    const c = this.channelOf(conv)
    if (c.kind === 'dm') throw new Error('Start a new group message to include more people.')
    const now = this.membersOf(c)
    const add = people.filter(p => !now.has(p) && this.state.people.get(p)?.active)
    if (!add.length) return
    if (c.kind === 'private') this.mail(this.bundlesFor(add), { k: 'grant', stream: c.stream, keys: this.channelSecrets(c.stream) }, true)
    else this.mail(this.bundlesFor(add), { k: 'guest', stream: c.stream, derived: this.derivedFor(c.stream) })
    this.post(c.stream, { t: 'add', people: add })
  }

  private cutFor(stream: string, person: string): Record<string, number> {
    const v = this.vvOf(stream)
    const out: Record<string, number> = {}
    for (const d of this.state.devices.values()) if (d.person === person && v.has(d.id)) out[d.id] = v.get(d.id)!.seq
    return out
  }

  dropFromChannel(conv: string, person: string) {
    const c = this.channelOf(conv)
    if (c.kind === 'dm') throw new Error('People cannot be removed from a direct message.')
    if (person !== this.myPerson && c.creator !== this.myPerson && RANK[this.role()] < RANK.admin) throw new Error('Only the person who made this channel, or an admin, can remove someone.')
    if (person === this.myPerson && c.kind === 'public') { this.setMark('join', conv, false); return }
    this.post(c.stream, { t: 'drop', person, cut: this.cutFor(c.stream, person) })
    if (person !== this.myPerson) this.rekeyChannel(c.stream)
    for (const l of this.links) if (l.remote?.kind === 'member' && l.remote.person === person) this.tellOut(l)
    this.changed('state')
  }

  /** Shows someone the signed event that took them out of a channel, since they no longer receive its events. */
  private tellOut(l: Link) {
    for (const c of this.channels.values()) {
      const p = l.remote!.person
      if (c.kind !== 'private' || c.people.has(p) || !c.cuts.has(p) || !this.personSees(this.myPerson, c.stream)) continue
      const op = [...(this.chanOps.get(c.stream) ?? [])].filter(o => o.op.t === 'drop' && o.op.person === p).sort((a, b) => (a.hlc < b.hlc ? 1 : -1))[0]
      const row = op && this.db.get('SELECT head,sig,body FROM events WHERE id=?', op.id)
      if (row?.body) l.send({ k: 'out', s: c.stream, bins: [row.head, row.sig, row.body] })
    }
  }
  private gotOut(stream: string, bins: Bytes[]) {
    const c = this.channels.get(stream)
    if (!c || !c.people.has(this.myPerson)) return
    const e = readEvent(bins[0], bins[1], bins[2])
    const op = this.open(e) as ChannelOp | null
    const k = this.signers.get(e.dev), by = this.state.people.get(this.personOf(e.dev))
    if (e.stream !== stream || !k || !by?.active || op?.t !== 'drop' || op.person !== this.myPerson || !verify(k, signedBytes(e.head), e.sig)) return
    if (by.id !== c.creator && RANK[by.role] < RANK.admin) return
    const last = [...(this.chanOps.get(stream) ?? [])].filter(o => o.op.t === 'add' && o.op.people.includes(this.myPerson)).sort((a, b) => (a.hlc < b.hlc ? 1 : -1))[0]
    if (last && last.hlc > e.hlc) return
    this.db.setKv('out:' + stream, e.hlc)
    this.settle(stream)
    this.changed('state')
  }

  private rekeyChannel(stream: string) {
    const c = this.channels.get(stream)
    if (!c || c.kind === 'public') return
    const people = [...this.membersOf(c)]
    const secret = random(32), id = this.addKey(secret, 'stream:' + stream)
    this.mail(this.bundlesFor(people), { k: 'grant', stream, keys: [b64(secret)] }, true)
    this.post(stream, { t: 'rekey', key: id, people, without: this.removedOf(people) }, {}, id)
  }

  // --- people ---------------------------------------------------------------------------------------

  createInvite(a: { role?: Role; uses?: number; days?: number; history?: boolean; channels?: string[]; kind?: 'person' | 'device' }): { id: string; link: string } {
    const kind = a.kind ?? 'person'
    if (kind === 'person' && this.state.invites !== 'members') this.need('admin', 'invite people'); else this.need('member', 'invite people')
    const role = kind === 'device' ? this.role() : a.role ?? 'member'
    const history = kind === 'device' || a.history !== false
    if (!history && RANK[role] >= RANK.member) { this.rotate(); this.describeAgain() }
    if (kind === 'device') this.needIdentity()
    const inv = principal()
    const { epoch } = currentEpoch(this.state)
    const secrets = (scope: string) => [...this.keys].filter(([, k]) => k.scope === scope)
    const member = RANK[role] >= RANK.member
    const channels = (a.channels ?? []).filter(c => this.channels.get(c)?.kind === 'public')
    this.mail([inv.pub], {
      k: 'bundle', control: secrets('control').map(([, k]) => b64(k.secret)),
      members: member ? secrets('members').filter(([id]) => history || id === epoch?.members).map(([, k]) => b64(k.secret)) : [],
      derived: member ? [] : channels.flatMap(c => this.derivedFor(c, history)),
      ...(kind === 'device' ? { identity: b64(this.identity!.seed), past: this.identities.slice(0, -1).map(p => b64(p.seed)), person: this.myPerson } : {}),
    })
    const now = this.clock.now()
    const exp = now + (kind === 'device' ? 15 * 60_000 : Math.min(a.days ?? 7, 90) * 86_400_000)
    this.postControl({ t: 'invite', pub: inv.pub, kind, role, uses: kind === 'device' ? 1 : a.uses ?? 1, exp, history, channels, ...(kind === 'device' ? { for: this.myPerson } : {}) })
    const link = this.makeLink(kind, b64(inv.seed))
    if (kind === 'person') this.db.setKv('invite:' + inv.id, this.vault.wrap(link))
    return { id: inv.id, link }
  }
  /** Says what the public channels are under the newest key, for people who do not get older keys. */
  private describeAgain() {
    for (const c of this.channels.values()) {
      if (c.kind !== 'public' || !this.personSees(this.myPerson, c.stream)) continue
      this.post('directory', { t: 'chan', stream: c.stream })
      this.post(c.stream, { t: 'meta', kind: 'public', name: c.name, topic: c.topic, people: [...c.people], key: '', again: { by: c.creator, at: c.created, archived: c.archived } })
    }
    for (const e of this.db.all("SELECT * FROM emoji WHERE off=0")) this.post('directory', { t: 'emoji', name: e.name, img: e.img || undefined })
  }
  inviteLink(id: string): string | null { const l = this.db.kv<string>('invite:' + id); return l ? this.vault.open(l) : null }

  private makeLink(kind: 'person' | 'device' | 'kit', seed: string): string {
    const a: InviteLink['a'] = []
    const mine = this.net.addr()
    const put = (n: string, x?: Addr) => { if (!a.some(y => y[0] === n)) a.push([n, x?.relay ?? '', (x?.direct ?? []).slice(0, 6)]) }
    for (const k of this.state.keepers.values()) if (k.active) put(k.node, this.addrs.get(k.node))
    put(this.net.id, mine)
    const others = [...this.links].filter(l => l.remote?.kind === 'member').slice(0, kind === 'kit' ? 6 : 2)
    for (const l of others) put(l.conn.remote, this.addrs.get(l.conn.remote))
    const j: InviteLink = { v: LINK_VERSION, w: this.ws, d: b64(this.disc()), s: seed, n: this.state.name, b: this.person()?.name ?? '', k: kind, a }
    return (kind === 'kit' ? 'muster-kit:' : `muster://${kind === 'device' ? 'device' : 'join'}/`) + b64(utf8(JSON.stringify(j)))
  }
  recoveryKit(): string {
    if (!this.identity) throw new Error('This device has no identity yet.')
    this.needIdentity()
    // Shared with our other devices, so that they all know which kit works.
    this.setMark('pref', 'kit', { key: this.identity.id, at: Date.now() })
    this.changed('state')
    return this.makeLink('kit', b64(this.identity.seed))
  }
  revokeInvite(id: string) { this.postControl({ t: 'revoke', invite: id }); this.db.setKv('invite:' + id, undefined) }

  /** True once enough has arrived to finish joining. */
  canFinish(): boolean {
    if (this.info.mode === 'joining') return !!this.state.inviteList.get(this.invite!.id) && (this.info.inviteKind !== 'device' || !!this.identity)
    // The letter with earlier keys arrives with the log. Without it our personal things would have no place.
    if (this.info.mode === 'recovering') { const p = this.person(); return !!p?.active && p.key === this.identity!.id && !!this.selfStream }
    return false
  }
  whyNot(): string {
    if (this.info.mode === 'recovering') return this.refused || [...this.state.people.values()].some(p => p.key !== this.identity!.id && p.keys.includes(this.identity!.id)) ? OLD_KIT : ''
    if (this.info.mode === 'removed') {
      const no = !this.state.devices.has(this.me.id) && this.control.find(e => e.dev === this.me.id && this.state.rejected.has(e.id))
      if (no && !this.info.inviteKind) return OLD_KIT
      return !no ? '' : no.op.t === 'join' ? 'The link you used stopped working while you were joining. Ask for a new one.' : 'Another device was being removed while you added this one, so it did not count. Add it again with a new link.'
    }
    const i = this.info.mode === 'joining' && this.state.inviteList.get(this.invite!.id)
    if (!i) return ''
    return i.revoked ? 'This invite was cancelled.' : i.used >= i.uses ? 'This invite was already used.' : i.exp < this.clock.now() ? 'This invite has expired.' : ''
  }

  /** Becomes a member: makes this device's keys and signs the join. Works with only an always-on device online. */
  finish(a: { person: string; device: string; kind?: DeviceCert['kind']; bot?: boolean }) {
    if (!this.canFinish()) throw new Error('Still connecting to the workspace.')
    const why = this.whyNot()
    if (why) throw new Error(why)
    const dev = principal()
    const who = this.identity ?? principal(), person = this.identity ? this.myPerson : who.id
    const joining = this.info.mode === 'joining'
    const fresh = !this.identity
    const cert = makeCert(who, dev, this.net.id, a.device, a.kind ?? 'laptop', this.clock.now(), person)
    const inv = this.invite
    const proof = inv ? b64(sign(inv, joinProof(inv.id, person, dev.id))) : ''
    this.info.device = this.vault.wrap(b64(dev.seed))
    this.info.person = person
    this.info.identity = this.vault.wrap(b64(who.seed))
    this.info.mode = 'member'
    delete this.info.invite
    this.save()
    this.me = dev
    if (fresh) this.setIdentities([who])
    if (!fresh) this.db.setKv('kept', who.id)
    this.db.setKv('admission', { cert, person: who.pub, invite: inv?.pub ?? null, proof })
    this.invite = null
    const { epoch } = currentEpoch(this.state)
    if (joining && fresh) this.post('control', { t: 'join', invite: inv!.id, proof, person: { pub: who.pub, name: a.person }, device: cert, ...(a.bot ? { bot: true } : {}) }, {}, epoch!.control)
    else this.post('control', { t: 'device', device: cert, ...(inv ? { invite: inv.id } : {}) }, {}, epoch!.control)
    if (this.state.rejected.size && !this.state.devices.has(dev.id)) throw new Error('The workspace did not accept this device.')
    if (fresh) this.keepKeysForRecovery()
    for (const l of [...this.links]) l.conn.close('joined')
    this.backoff.clear()
    this.changed('state')
  }

  /** Seals our keys to our own identity key, so a kit is enough to read history again. */
  private keepKeysForRecovery() {
    const s = (scope: string) => [...this.keys.values()].filter(k => k.scope === scope).map(k => b64(k.secret))
    const derived = [...this.keys].filter(([, k]) => k.scope === 'derived').map(([id, k]) => ({ id: id.split(':')[0], stream: id.split(':')[1], secret: b64(k.secret) }))
    const streams = new Map<string, string[]>()
    for (const k of this.keys.values()) if (k.scope.startsWith('stream:')) { const n = k.scope.slice(7); streams.set(n, [...streams.get(n) ?? [], b64(k.secret)]) }
    const past = this.identities.slice(0, -1).map(p => b64(p.seed))
    this.mail([this.identity!.pub], { k: 'bundle', control: s('control'), members: s('members'), derived, streams: [...streams].map(([stream, keys]) => ({ stream, keys })), ...(past.length ? { past } : {}) })
    this.db.setKv('kept', this.identity!.id)
  }

  /**
   * Gives us a new identity key after one of our devices was removed, since that device knew the old one.
   * The letter goes first: if we stop halfway, the log names no key that our devices cannot get.
   */
  private newIdentity() {
    const next = principal(), without = removedDevices(this.state, this.myPerson), seeds = [...this.identities, next].map(p => b64(p.seed))
    this.offered.set(b64(next.seed), next)
    this.mail([...this.state.devices.values()].filter(d => d.active && d.person === this.myPerson).map(d => d.pub), { k: 'identity', seeds })
    this.postControl({ t: 'identity', pub: next.pub, without, sig: b64(sign(next, identityBytes(this.ws, this.myPerson, this.me.id, next.pub, without))) })
    this.keepKeysForRecovery()
  }
  /** Keeps our identity key in order. Any of our devices can do this. */
  private ownIdentity() {
    const p = this.person()!, old = exposedTo(this.state, p)
    // An older version removed these without ending the key they know.
    for (const d of old) this.postControl({ t: 'undevice', device: d, cut: {}, renew: true })
    if (!this.person()!.key) this.newIdentity()
    if (old.length) { if (RANK[this.role()] >= RANK.member) this.rotate(); this.rekeyWith(this.myPerson) }
    const key = this.person()!.key
    if (this.identity!.id !== key) this.rereadMail()
    else if ((this.db.kv<string>('kept') ?? this.myPerson) !== key) this.keepKeysForRecovery()
  }
  private needIdentity() {
    if (!this.isMember()) return
    this.ownIdentity()
    if (this.identity!.id !== this.person()!.key) throw new Error('Your account key has just changed on another device and is still on its way. Try again in a moment.')
  }
  /** New keys for the private channels and direct messages we share with someone. */
  private rekeyWith(person: string) {
    for (const c of this.channels.values()) if (c.kind !== 'public' && this.membersOf(c).has(this.myPerson) && this.membersOf(c).has(person)) this.rekeyChannel(c.stream)
  }

  private cutAll(people: string[], devices?: string[]): Cut {
    const cut: Cut = {}
    for (const c of this.channels.values()) {
      if (!this.personSees(this.myPerson, c.stream)) continue
      const m: Record<string, number> = {}
      for (const [d, x] of this.vvOf(c.stream)) if (devices ? devices.includes(d) : people.includes(this.personOf(d))) m[d] = x.seq
      cut[cutName(c.stream)] = m
    }
    return cut
  }

  removePerson(id: string) {
    const p = this.state.people.get(id)
    const me = this.person()
    if (!p?.active || !me) throw new Error('That person is not in this workspace.')
    if (id !== me.id && !canManage(me, p)) throw new Error(RANK[p.role] >= RANK.admin ? 'Only an owner can remove an admin or owner.' : 'Only an owner or admin can remove people.')
    this.postControl({ t: 'remove', person: id, cut: this.cutAll([id]) })
    if (id === me.id) return
    this.rotate()
    this.cleanChannels()
  }
  leave() { this.removePerson(this.myPerson) }

  /** Also ends the identity key that the device knew, and makes the next one if the device was ours. */
  removeDevice(id: string) {
    const d = this.state.devices.get(id)
    if (!d?.active) throw new Error('That device is not in this workspace.')
    // Someone who signs out of their only device can come back with a kit, so that key has to stay good.
    const last = id === this.me.id && ![...this.state.devices.values()].some(x => x.active && x.person === d.person && x.id !== id)
    this.postControl({ t: 'undevice', device: id, cut: this.cutAll([], [id]), ...(last ? {} : { renew: true }) })
    if (id === this.me.id) return
    if (d.person === this.myPerson) this.newIdentity()
    this.rotate()
    this.rekeyWith(d.person)
  }
  /** Says that we compared these words with someone. They must still be the right ones. */
  vouch(person: string, words: string[]) {
    const now = this.wordsWith(person)
    if (!now.length || now.join(' ') !== words.join(' ')) throw new Error('The words have just changed, because one of you has a new account key. Compare them again.')
    this.postControl({ t: 'vouch', person, key: this.state.people.get(person)!.key })
  }
  /** Six words from both identity keys, or none while one of us is between two keys. */
  wordsWith(person: string): string[] {
    const mine = this.person()?.key, theirs = this.state.people.get(person)?.key
    return mine && theirs ? words(this.ws, mine, theirs) : []
  }

  setRole(id: string, role: Role) {
    const p = this.state.people.get(id)
    this.postControl({ t: 'role', person: id, role })
    // Someone who becomes a member needs the shared keys, and someone who becomes a guest must stop getting new ones.
    if (p && RANK[p.role] < RANK.member && RANK[role] >= RANK.member) {
      const s = (scope: string) => [...this.keys.values()].filter(k => k.scope === scope).map(k => b64(k.secret))
      this.mail(this.bundlesFor([id]), { k: 'bundle', control: [], members: s('members'), derived: [] })
    } else if (p && RANK[p.role] >= RANK.member && RANK[role] < RANK.member) this.rotate()
  }

  /** New shared keys for everyone who is still here. */
  rotate() {
    const control = random(32), members = random(32)
    const cid = this.addKey(control, 'control'), mid = this.addKey(members, 'members')
    const active = [...this.state.people.values()].filter(p => p.active)
    const full = this.bundlesFor(active.filter(p => RANK[p.role] >= RANK.member).map(p => p.id))
    const now = this.clock.now()
    const inv = [...this.state.inviteList.values()].filter(i => liveInvite(i, now))
    for (const i of inv) if (RANK[i.role] >= RANK.member) full.push(i.pub)
    this.mail(full, { k: 'epoch', control: b64(control), members: b64(members) })
    const guests = [...active.filter(p => RANK[p.role] < RANK.member).map(p => ({ to: this.bundlesFor([p.id]), ch: [...this.channels.values()].filter(c => c.kind === 'public' && c.people.has(p.id)).map(c => c.stream) })),
      ...inv.filter(i => RANK[i.role] < RANK.member).map(i => ({ to: [i.pub], ch: i.channels }))]
    for (const g of guests) this.mail(g.to, { k: 'epoch', control: b64(control), derived: g.ch.map(stream => ({ stream, id: mid, secret: b64(this.derive(members, stream)) })) })
    this.post('control', { t: 'epoch', control: cid, members: mid, without: goneDevices(this.state) }, {}, cid)
  }

  /** Takes removed people out of private channels we share with them, and changes those keys. */
  private cleanChannels() {
    for (const c of [...this.channels.values()]) {
      if (c.kind === 'public' || !this.membersOf(c).has(this.myPerson)) continue
      const gone = [...c.people].filter(p => { const x = this.state.people.get(p); return x && !x.active })
      if (c.kind === 'private') for (const p of gone) this.post(c.stream, { t: 'drop', person: p, cut: this.cutFor(c.stream, p) }, {}, this.channelKey(c)?.id ?? c.keys.at(-1)!.id)
      if (!this.channelKey(this.channels.get(c.stream)!)) this.rekeyChannel(c.stream)
    }
  }

  private upkeepTimer: NodeJS.Timeout | undefined
  upkeepSoon() {
    if (this.upkeepTimer || this.loading) return
    this.upkeepTimer = this.after(500 + Math.random() * 2500, () => { this.upkeepTimer = undefined; this.upkeep() })
  }
  /** Jobs any member's device does when it notices they are needed. */
  private upkeep() {
    if (!this.isMember()) return
    try {
      this.ownIdentity()
      if (currentEpoch(this.state).stale && RANK[this.role()] >= RANK.member) this.rotate()
      this.cleanChannels()
      this.guestAccess()
    } catch (e) { this.log('upkeep', e) }
    for (const l of this.links) if (l.remote?.kind === 'keeper') this.sendAcl(l)
  }
  /** Guests are let into the channels named in their invite by whoever can do it first. */
  private guestAccess() {
    if (RANK[this.role()] < RANK.member) return
    for (const p of this.state.people.values()) {
      if (!p.active || p.role !== 'guest') continue
      for (const s of p.channels) {
        const c = this.channels.get(s)
        if (c?.kind === 'public' && !c.people.has(p.id) && !c.cuts.has(p.id)) this.post(s, { t: 'add', people: [p.id] })
      }
    }
  }

  // --- messages ----------------------------------------------------------------------------------------

  send(conv: string, a: Outgoing): string {
    const c = this.channelOf(conv)
    if (c.archived) throw new Error('This channel is archived.')
    const body = a.text.replace(/\s+$/, '')
    if (body.length > MAX_TEXT) throw new Error('A message can have 40,000 characters. Send this one as a file.')
    if (!body && !a.files?.length && !a.sys && !a.poll && !a.fwd) throw new Error('Write something first.')
    if (a.poll) {
      const options = a.poll.options.map(o => o.trim().slice(0, 120)).filter(Boolean).slice(0, 10)
      if (!a.poll.q.trim() || options.length < 2) throw new Error('A poll needs a question and at least two answers.')
      a = { ...a, poll: { q: a.poll.q.trim().slice(0, 300), options, ...(a.poll.many ? { many: true } : {}) } }
    }
    if (a.all && RANK[this.role()] < RANK.member) a.all = false
    const op: ContentOp = { t: 'msg', text: body }
    for (const k of ['files', 'thread', 'also', 'to', 'all', 'sys', 'as', 'poll', 'links', 'fwd'] as const) if (a[k] !== undefined && a[k] !== false && !(Array.isArray(a[k]) && !(a[k] as any[]).length)) (op as any)[k] = a[k]
    const e = this.post(c.stream, op, { files: [...a.files ?? [], ...a.fwd?.files ?? []].map(f => f.id) })
    if (a.files?.length || a.fwd?.files?.length) this.files.offerAll()
    return e.id
  }
  private msgRow(id: string) {
    const m = this.db.get('SELECT * FROM messages WHERE id=?', id)
    if (!m) throw new Error('That message is not on this device.')
    return m
  }
  edit(id: string, t: string, to?: string[]) {
    const m = this.msgRow(id)
    if (m.person !== this.myPerson) throw new Error('You can only edit your own messages.')
    if (!t.trim()) throw new Error('A message cannot be empty. Delete it instead.')
    if (t.length > MAX_TEXT) throw new Error('A message can have 40,000 characters. Send this one as a file.')
    this.post(m.stream, { t: 'edit', of: id, text: t.replace(/\s+$/, ''), to })
  }
  canDelete(person: string, stream: string): boolean {
    if (person === this.myPerson) return true
    const p = this.state.people.get(person), c = this.channels.get(stream)
    return !!c && c.kind !== 'dm' && RANK[this.role()] >= RANK.admin && (!p || RANK[p.role] < RANK[this.role()] || this.role() === 'owner')
  }
  remove(id: string) {
    const m = this.msgRow(id)
    if (!this.canDelete(m.person, m.stream)) throw new Error('Only an owner or admin can delete someone else\'s message.')
    const own = m.person === this.myPerson
    this.post(m.stream, { t: 'del', of: id, ...(own ? {} : { c: this.headsOf('control') }) }, { erase: [id, ...this.editsOf(m.stream, id)] })
  }
  private editsOf(stream: string, id: string): string[] {
    return (this.db.kv<string[]>('edits:' + id) ?? []).filter(e => this.db.get('SELECT 1 x FROM events WHERE id=? AND stream=?', e, stream))
  }
  react(id: string, emoji: string, on: boolean) { this.post(this.msgRow(id).stream, { t: 'react', of: id, emoji: emoji.slice(0, 32), on }) }
  vote(id: string, pick: number[]) {
    const m = this.msgRow(id), poll = (JSON.parse(m.extra || '{}') as { poll?: Poll }).poll
    if (!poll) throw new Error('That message is not a poll.')
    if (this.db.get('SELECT 1 x FROM closed WHERE of=?', id)) throw new Error('This poll has ended.')
    const ok = [...new Set(pick)].filter(i => Number.isInteger(i) && i >= 0 && i < poll.options.length)
    this.post(m.stream, { t: 'vote', of: id, pick: poll.many ? ok : ok.slice(0, 1) })
  }
  closePoll(id: string) {
    const m = this.msgRow(id)
    if (m.person !== this.myPerson) throw new Error('Only the person who asked can end a poll.')
    this.post(m.stream, { t: 'close', of: id })
  }
  /** Copies a message into another conversation, with who said it and when. */
  forward(id: string, conv: string, text: string, to?: string[]): string {
    const m = this.msgRow(id)
    if (m.deleted) throw new Error('That message was deleted.')
    const files = JSON.parse(m.files) as FileRef[]
    const extra = JSON.parse(m.extra || '{}') as { fwd?: Forward; poll?: Poll }
    const fwd: Forward = extra.fwd && !m.text ? extra.fwd : { id, person: m.person, at: m.at, text: m.text || extra.poll?.q || '', conv: this.channels.get(m.stream)?.kind === 'public' ? m.conv : '', ...(files.length ? { files } : {}) }
    return this.send(conv, { text, fwd, to })
  }
  pin(id: string, on: boolean) { this.post(this.msgRow(id).stream, { t: 'pin', of: id, on }) }

  // --- turning operations into rows -------------------------------------------------------------------------

  /** Whether something a removed person wrote still counts. */
  private void(e: Event): boolean {
    const d = this.state.devices.get(e.dev), p = d && this.state.people.get(d.person)
    const c = this.channels.get(e.stream)
    const local = c?.cuts.get(d?.person ?? '')
    if (local && e.seq > (local[e.dev] ?? 0)) return true
    if (!d || !p) return true
    if (d.active && p.active) return false
    const name = cutName(e.stream)
    let max = -1
    for (const cut of [p.active ? null : p.cut, d.active ? null : d.cut]) {
      const m = cut?.[name]
      if (m) max = Math.max(max, m[e.dev] ?? 0)
    }
    if (max < 0) return c?.kind === 'public' && !p.active
    return e.seq > max
  }

  private project(e: Event, op: ContentOp) {
    if (this.void(e)) return
    const c = this.channels.get(e.stream)
    if (!c) { this.db.run('UPDATE events SET open=0 WHERE id=?', e.id); return }
    const person = this.personOf(e.dev), at = hlcMs(e.hlc), live = !this.loading
    switch (op.t) {
      case 'msg': {
        const row = this.db.get('SELECT n,arrived FROM events WHERE id=?', e.id)!
        const mine = person === this.myPerson
        const sent = op.as?.at || at
        const newer = !mine && !op.as && at < row.arrived - 5 * 60_000
          && this.db.get('SELECT 1 x FROM messages WHERE conv=? AND at>? AND arrived<? AND thread=? LIMIT 1', c.conv, at, row.arrived - 60_000, op.thread ?? '')
        const late = newer ? 1 : 0
        const mention = !mine && (op.to?.includes(this.myPerson) || (op.all && RANK[this.state.people.get(person)?.role ?? 'guest'] >= RANK.member)) ? 1 : 0
        const files = [...(op.files ?? []), ...(op.fwd?.files ?? [])].slice(0, 20)
        const extra = tidyExtra(op)
        const gone = this.db.kv<string>('deleted:' + e.id)
        this.db.run(`INSERT OR REPLACE INTO messages(n,id,stream,conv,dev,seq,person,hlc,at,arrived,disp,late,text,files,thread,also,sys,as_name,edited,deleted,mention,extra)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, row.n, e.id, e.stream, c.conv, e.dev, e.seq, person, e.hlc, sent, row.arrived,
          late ? row.arrived : op.as ? sent : Math.min(at, row.arrived), late, gone ? '' : String(op.text ?? ''), gone ? '[]' : JSON.stringify((op.files ?? []).slice(0, 20)), op.thread ?? '', op.also ? 1 : 0, op.sys ?? '', op.as?.name ?? '', '', gone ?? '', mention, gone || !extra ? '' : JSON.stringify(extra))
        if (gone) return
        for (const f of files) this.files.noteFile(f, e, c.conv, person, sent)
        this.index('msg', e.id, c.conv, [op.text, extra?.poll?.q, ...extra?.poll?.options ?? [], extra?.fwd?.text].filter(Boolean).join('\n'))
        if (!mine && !op.as) this.toInbox(e, op, c, person, !!late, row.arrived, live)
        this.changed('conv', c.conv)
        if (op.thread) this.changed('thread', op.thread)
        this.changed('unread')
        return
      }
      case 'edit': {
        const m = this.db.get('SELECT person,edited,deleted,conv,thread FROM messages WHERE id=? AND stream=?', op.of, e.stream)
        if (!m || m.person !== person) return
        this.db.setKv('edits:' + op.of, [...new Set([...(this.db.kv<string[]>('edits:' + op.of) ?? []), e.id])])
        if (m.deleted) { this.erase([e.id]); return }
        if (m.edited && m.edited >= e.hlc) return
        this.db.run('UPDATE messages SET text=?,edited=? WHERE id=?', String(op.text), e.hlc, op.of)
        this.db.run("DELETE FROM fts WHERE kind='msg' AND ref=?", op.of)
        this.index('msg', op.of, m.conv, op.text)
        this.changed('conv', m.conv)
        if (m.thread) this.changed('thread', m.thread)
        return
      }
      case 'del': {
        const m = this.db.get('SELECT person,conv,thread FROM messages WHERE id=? AND stream=?', op.of, e.stream)
        if (!m) return
        if (m.person !== person) {
          const r = roleAt(this.control, op.c ?? [], person)
          if (!r || RANK[r] < RANK.admin || c.kind === 'dm') return
        }
        this.db.setKv('deleted:' + op.of, e.id)
        this.db.run("UPDATE messages SET text='',files='[]',extra='',deleted=? WHERE id=?", e.id, op.of)
        this.db.run("DELETE FROM fts WHERE kind='msg' AND ref=?", op.of)
        this.db.run('DELETE FROM inbox WHERE msg=?', op.of)
        this.db.run('DELETE FROM pins WHERE of=?', op.of)
        this.files.dropFor(op.of)
        this.erase([op.of, ...(this.db.kv<string[]>('edits:' + op.of) ?? [])])
        this.changed('conv', m.conv)
        if (m.thread) this.changed('thread', m.thread)
        this.changed('files')
        return
      }
      case 'react': {
        this.db.run(`INSERT INTO reactions(of,person,emoji,hlc,"on",stream) VALUES(?,?,?,?,?,?) ON CONFLICT(of,person,emoji) DO UPDATE SET hlc=excluded.hlc,"on"=excluded."on" WHERE excluded.hlc>hlc`,
          op.of, person, String(op.emoji).slice(0, 32), e.hlc, op.on ? 1 : 0, e.stream)
        this.changed('conv', c.conv)
        const m = this.db.get('SELECT thread FROM messages WHERE id=?', op.of)
        if (m?.thread) this.changed('thread', m.thread)
        return
      }
      case 'vote': {
        const pick = Array.isArray(op.pick) ? op.pick.filter(i => Number.isInteger(i) && i >= 0 && i < 10).slice(0, 10) : []
        this.db.run('INSERT INTO votes(of,person,pick,hlc,stream) VALUES(?,?,?,?,?) ON CONFLICT(of,person) DO UPDATE SET pick=excluded.pick,hlc=excluded.hlc WHERE excluded.hlc>hlc', op.of, person, JSON.stringify(pick), e.hlc, e.stream)
        this.changed('conv', c.conv)
        return
      }
      case 'close': {
        const m = this.db.get('SELECT person FROM messages WHERE id=? AND stream=?', op.of, e.stream)
        if (m?.person === person) this.db.run('INSERT OR IGNORE INTO closed(of,stream,at) VALUES(?,?,?)', op.of, e.stream, at)
        this.changed('conv', c.conv)
        return
      }
      case 'pin':
        this.db.run(`INSERT INTO pins(of,stream,"on",by,hlc) VALUES(?,?,?,?,?) ON CONFLICT(of) DO UPDATE SET hlc=excluded.hlc,"on"=excluded."on",by=excluded.by WHERE excluded.hlc>hlc`, op.of, e.stream, op.on ? 1 : 0, person, e.hlc)
        this.changed('conv', c.conv)
        return
      case 'note': {
        const n = this.db.get('SELECT title_hlc FROM notes WHERE id=?', op.note)
        const title = String(op.title).slice(0, 120) || 'Untitled'
        if (!n) this.db.run("INSERT INTO notes(id,stream,conv,title,by,at,edited,editor,title_hlc,deleted,doc,text) VALUES(?,?,?,?,?,?,?,?,?,0,NULL,'')", op.note, e.stream, c.conv, title, person, at, at, person, e.hlc)
        else if (n.title_hlc < e.hlc) this.db.run('UPDATE notes SET title=?,title_hlc=? WHERE id=? AND stream=?', title, e.hlc, op.note, e.stream)
        this.indexNote(op.note)
        this.changed('notes', c.conv)
        return
      }
      case 'noteop': {
        const n = this.db.get('SELECT doc,deleted,edited FROM notes WHERE id=? AND stream=?', op.note, e.stream)
        if (!n || n.deleted) return
        const u = unb64(op.u)
        let merged: Uint8Array
        try { merged = n.doc ? Y.mergeUpdates([n.doc, u]) : u; Y.decodeUpdate(u) } catch { return }
        this.db.run('UPDATE notes SET doc=?,edited=max(edited,?),editor=CASE WHEN ?>=edited THEN ? ELSE editor END WHERE id=?', merged, at, at, person, op.note)
        this.events.emit('note', { note: op.note, u: op.u, dev: e.dev })
        this.indexSoon(op.note)
        this.changed('notes', c.conv)
        return
      }
      case 'notedel':
        this.db.run('UPDATE notes SET deleted=1,doc=NULL,text=\'\' WHERE id=? AND stream=?', op.note, e.stream)
        this.db.run("DELETE FROM fts WHERE kind='note' AND ref=?", op.note)
        this.changed('notes', c.conv)
    }
  }

  private index(kind: string, ref: string, conv: string, t: string) { if (t?.trim()) this.db.run('INSERT INTO fts(text,kind,ref,conv) VALUES(?,?,?,?)', t, kind, ref, conv) }
  private noteTimers = new Map<string, NodeJS.Timeout>()
  private indexSoon(note: string) {
    if (this.loading) return
    clearTimeout(this.noteTimers.get(note))
    this.noteTimers.set(note, this.after(800, () => this.indexNote(note)))
  }
  private indexNote(note: string) {
    const n = this.db.get('SELECT title,doc,conv FROM notes WHERE id=? AND deleted=0', note)
    if (!n) return
    let t = ''
    if (n.doc) {
      const d = new Y.Doc()
      Y.applyUpdate(d, n.doc)
      t = plainText(d.getXmlFragment('default'))
      d.destroy()
    }
    this.db.run('UPDATE notes SET text=? WHERE id=?', t, note)
    this.db.run("DELETE FROM fts WHERE kind='note' AND ref=?", note)
    this.index('note', note, n.conv, n.title + '\n' + t)
  }

  /** Forgets the contents of events for good. The signed headers stay, so the log still checks out. */
  erase(ids: string[]) { for (const id of ids) this.db.run('UPDATE events SET body=NULL,open=1 WHERE id=?', id) }

  private rebuildTimers = new Map<string, NodeJS.Timeout>()
  rebuildSoon(stream: string) {
    if (this.loading || this.rebuildTimers.has(stream)) return
    this.rebuildTimers.set(stream, this.after(0, () => { this.rebuildTimers.delete(stream); this.rebuild(stream) }))
  }
  /** Works out a channel's rows again from its events, for example after a removal. */
  rebuild(stream: string) {
    const quiet = this.loading
    this.loading = true
    this.db.tx(() => {
      for (const r of this.db.all('SELECT id FROM messages WHERE stream=?', stream)) this.db.run("DELETE FROM fts WHERE kind='msg' AND ref=?", r.id)
      for (const t of ['messages', 'reactions', 'pins', 'files', 'votes', 'closed']) this.db.run(`DELETE FROM ${t} WHERE stream=?`, stream)
      this.db.run('DELETE FROM notes WHERE stream=?', stream)
      if (stream === this.selfStream) this.db.run('DELETE FROM marks')
      for (const r of this.db.all('SELECT * FROM events WHERE stream=? AND open=1 ORDER BY n', stream)) {
        const e = this.rowEvent(r)
        const op = this.open(e)
        if (!op) {
          // The body was erased. Show that a message was here if we know who deleted it.
          continue
        }
        if (stream === this.selfStream) this.selfOp(e, op); else if (!isChannelOp(op)) this.project(e, op)
      }
      for (const r of this.db.all('SELECT id FROM notes WHERE stream=?', stream)) this.indexNote(r.id)
    })
    this.loading = quiet
    const c = this.channels.get(stream)
    if (c) { this.changed('conv', c.conv); this.changed('notes', c.conv); this.changed('files') }
    this.changed('unread')
  }

  // --- inbox and reading ------------------------------------------------------------------------------------------

  private toInbox(e: Event, op: Extract<ContentOp, { t: 'msg' }>, c: Channel, from: string, late: boolean, arrived: number, live: boolean) {
    const me = this.person()
    if (!me || op.sys || hlcMs(e.hlc) < me.joined) return
    const joined = c.kind !== 'public' || this.joined(c.conv)
    let why = ''
    if (op.to?.includes(me.id) || op.all) why = 'mention'
    else if (c.kind === 'dm') why = 'direct'
    else if (op.thread && this.db.get('SELECT 1 x FROM messages WHERE (id=? OR thread=?) AND person=? LIMIT 1', op.thread, op.thread, me.id)) why = 'reply'
    else if (late && joined) why = 'late'
    const read = !op.thread && (this.db.get('SELECT seq FROM reads WHERE stream=? AND dev=?', e.stream, e.dev)?.seq ?? 0) >= e.seq
    const done = read || this.mark('done', e.id) ? 1 : 0
    if (why) { this.db.run('INSERT OR IGNORE INTO inbox(msg,why,at,done) VALUES(?,?,?,?)', e.id, why, arrived, done); this.changed('inbox') }
    if (!live || done) return
    const level = this.mark('mute', c.conv) as string || 'mentions'
    const fresh = Date.now() - arrived < 60_000
    if (fresh && level !== 'none' && ((why && why !== 'late') || (level === 'all' && joined))) {
      this.events.emit('notify', { msg: e.id, conv: c.conv, thread: op.thread ?? '', why, from, name: this.state.people.get(from)?.name ?? '', channel: c.name, text: op.text || op.poll?.q || op.fwd?.text || (op.files?.length ? op.files[0].secs ? 'Voice message' : op.files[0].name : '') })
    }
  }

  markRead(conv: string) {
    for (const s of this.convs.get(conv) ?? []) {
      const v = this.plainVV(s)
      const moved: Record<string, number> = {}
      for (const [d, n] of Object.entries(v)) if (d !== this.me.id && (this.db.get('SELECT seq FROM reads WHERE stream=? AND dev=?', s, d)?.seq ?? 0) < n) moved[d] = n
      if (!Object.keys(moved).length) continue
      this.applyReads(s, moved)
      this.pendingReads.set(s, { ...this.pendingReads.get(s), ...moved })
    }
    if (this.pendingReads.size && !this.readTimer) this.readTimer = this.after(4000, () => this.flushReads())
  }
  private flushReads() {
    clearTimeout(this.readTimer)
    this.readTimer = undefined
    if (!this.pendingReads.size || !this.isMember()) return
    const vv = Object.fromEntries(this.pendingReads)
    this.pendingReads.clear()
    try { this.post(this.selfStream, { t: 'read', vv }) } catch (e) { this.log('reads', e) }
  }
  private applyReads(stream: string, vv: Record<string, number>) {
    for (const [d, n] of Object.entries(vv)) {
      this.db.run('INSERT INTO reads(stream,dev,seq) VALUES(?,?,?) ON CONFLICT(stream,dev) DO UPDATE SET seq=max(seq,excluded.seq)', stream, d, n)
      this.db.run("UPDATE inbox SET done=1 WHERE done=0 AND msg IN (SELECT id FROM messages WHERE stream=? AND dev=? AND seq<=? AND thread='')", stream, d, n)
    }
    this.changed('unread')
    this.changed('inbox')
  }
  done(ids: string[]) { if (ids.length) this.post(this.selfStream, { t: 'done', ids: ids.slice(0, 500) }) }
  readThread(root: string) {
    this.done(this.db.all('SELECT i.msg FROM inbox i JOIN messages m ON m.id=i.msg WHERE i.done=0 AND m.thread=?', root).map(r => r.msg))
  }

  /** Personal choices, shared only between your own devices. */
  mark(k: string, id: string): unknown { const r = this.db.get('SELECT v FROM marks WHERE k=? AND id=?', k, id); return r ? JSON.parse(r.v) : undefined }
  setMark(k: 'join' | 'star' | 'save' | 'mute' | 'hide' | 'pref', id: string, v: any) {
    this.post(this.selfStream, k === 'join' ? { t: 'join', conv: id, on: v } : k === 'star' ? { t: 'star', conv: id, on: v } : k === 'pref' ? { t: 'pref', k: id, v } : k === 'save' ? { t: 'save', msg: id, on: v } : k === 'hide' ? { t: 'hide', msg: id } : { t: 'mute', conv: id, level: v })
  }
  /** Keeps something for later, with an optional time to be reminded. */
  later(a: { msg?: string; text?: string; at?: number; done?: boolean; off?: boolean }): string {
    const id = a.msg ?? 'r' + randomId(9)
    if (a.msg?.length === 43) this.msgRow(a.msg)
    const old = this.mark('save', id) as Later | undefined
    this.post(this.selfStream, { t: 'save', msg: id, on: !a.off, at: a.at ?? (old && typeof old === 'object' ? old.at : undefined), done: a.done, text: a.text?.slice(0, 500) ?? (old && typeof old === 'object' ? old.text : undefined) })
    return id
  }

  // --- drafts and sending later ---------------------------------------------------------------

  setDraft(conv: string, thread: string, body: Outgoing | null) {
    const k = conv + '/' + thread
    if (body && (body.text.trim() || body.files?.length)) this.db.run('INSERT OR REPLACE INTO drafts(k,conv,thread,body,at) VALUES(?,?,?,?,?)', k, conv, thread, JSON.stringify(body), Date.now())
    else if (!this.db.get('SELECT 1 x FROM drafts WHERE k=?', k)) return
    else this.db.run('DELETE FROM drafts WHERE k=?', k)
    this.changed('drafts')
  }
  /** Keeps a message on this device until its time. It is not sent early, and needs this device to be on. */
  schedule(conv: string, a: Outgoing, at: number, id = randomId(9)): string {
    this.channelOf(conv)
    if (at < Date.now() - 60_000) throw new Error('Pick a time that has not passed.')
    this.db.run('INSERT OR REPLACE INTO scheduled(id,conv,thread,body,at,why) VALUES(?,?,?,?,?,?)', id, conv, a.thread ?? '', JSON.stringify(a), at, '')
    this.changed('drafts')
    return id
  }
  unschedule(id: string): Outgoing | null {
    const r = this.db.get('SELECT body FROM scheduled WHERE id=?', id)
    this.db.run('DELETE FROM scheduled WHERE id=?', id)
    this.changed('drafts')
    return r ? JSON.parse(r.body) : null
  }
  /** Sends what is due and rings reminders. Runs every few seconds. */
  tick() {
    if (!this.isMember()) return
    const now = Date.now()
    for (const r of this.db.all("SELECT * FROM scheduled WHERE at<=? AND why='' ORDER BY at", now)) {
      try { this.send(r.conv, JSON.parse(r.body)); this.db.run('DELETE FROM scheduled WHERE id=?', r.id) } catch (e) { this.db.run('UPDATE scheduled SET why=? WHERE id=?', (e as Error).message, r.id) }
      this.changed('drafts')
    }
    for (const r of this.db.all("SELECT id,v FROM marks WHERE k='save'")) {
      const v = JSON.parse(r.v) as Later | false
      if (!v || typeof v !== 'object' || v.done || !v.at || v.at > now || this.db.kv<number>('rang:' + r.id) === v.at) continue
      this.db.setKv('rang:' + r.id, v.at)
      const m = this.db.get('SELECT conv,thread,text,person FROM messages WHERE id=?', r.id)
      this.events.emit('notify', { msg: m ? r.id : '', conv: m?.conv ?? '', thread: m?.thread ?? '', why: 'reminder', from: m?.person ?? this.myPerson, name: 'Reminder', channel: '', text: v.text || m?.text || 'You asked to be reminded' })
      this.changed('marks')
    }
  }

  joined(conv: string): boolean {
    const v = this.mark('join', conv)
    if (v !== undefined) return !!v
    const c = this.channels.get(this.convs.get(conv)?.[0] ?? conv)
    return !!c && (c.kind !== 'public' || c.name === 'general' || c.creator === this.myPerson || c.people.has(this.myPerson))
  }
  private selfOp(e: Event, op: SelfOp) {
    const put = (k: string, id: string, v: unknown) =>
      this.db.run('INSERT INTO marks(k,id,v,hlc) VALUES(?,?,?,?) ON CONFLICT(k,id) DO UPDATE SET v=excluded.v,hlc=excluded.hlc WHERE excluded.hlc>hlc', k, id, JSON.stringify(v), e.hlc)
    if (op.t === 'read') for (const [s, v] of Object.entries(op.vv)) this.applyReads(s, v)
    else if (op.t === 'done') for (const id of op.ids) { put('done', id, true); this.db.run('UPDATE inbox SET done=1 WHERE msg=?', id) }
    else if (op.t === 'join' || op.t === 'star') put(op.t, op.conv, op.on)
    else if (op.t === 'mute') put('mute', op.conv, op.level)
    else if (op.t === 'save') put('save', op.msg, op.on ? { at: Number(op.at) || 0, done: !!op.done, text: op.text ?? '' } : false)
    else if (op.t === 'pref') put('pref', String(op.k).slice(0, 60), op.v)
    else if (op.t === 'hide') put('hide', op.msg, true)
    this.changed('inbox')
    this.changed('state')
    if (op.t === 'save' || op.t === 'hide') this.changed('marks')
  }

  // --- connections ------------------------------------------------------------------------------------------------------

  private wantsLink(node: string): boolean {
    if (this.info.mode === 'removed') return false
    if (this.info.mode !== 'member') return this.info.addrs.some(a => a[0] === node) || this.addrs.has(node)
    for (const k of this.state.keepers.values()) if (k.active && k.node === node) return true
    for (const d of this.state.devices.values()) if (d.node === node) return d.active && !!this.state.people.get(d.person)?.active
    return !this.state.devices.has(this.me.id) || this.state.people.size === 0
  }
  connectAll() {
    if (this.stopped || this.links.size >= this.maxLinks) return
    const nodes = new Set<string>()
    if (this.info.mode === 'member') {
      for (const k of this.state.keepers.values()) if (k.active) nodes.add(k.node)
      const rest = [...this.state.devices.values()].filter(d => d.active && d.id !== this.me.id && this.state.people.get(d.person)?.active).map(d => d.node)
      if (rest.length > this.maxLinks) rest.sort(() => Math.random() - 0.5)
      for (const n of rest) nodes.add(n)
    }
    if (this.info.mode === 'joining' || this.info.mode === 'recovering') for (const [n] of this.info.addrs) nodes.add(n)
    let room = this.maxLinks - this.links.size
    for (const n of nodes) if (room-- > 0) this.dial(n, this.addrs.get(n))
  }

  /** Saved soon after it changes, so a crash or a power cut does not make us forget where everyone is. */
  private learn(node: string, a: Addr & { at: number }) {
    this.addrs.set(node, a)
    this.learning ??= this.after(800, () => { this.learning = undefined; this.db.setKv('addrs', Object.fromEntries(this.addrs)) })
  }
  private learning: NodeJS.Timeout | undefined

  private sendAddr(l: Link) {
    if (!l.remote || (l.remote.kind !== 'member' && l.remote.kind !== 'keeper' && l.remote.kind !== 'invite' && l.remote.kind !== 'identity')) return
    const known = new Set([...this.state.devices.values()].filter(d => d.active).map(d => d.node).concat([...this.state.keepers.values()].filter(k => k.active).map(k => k.node)))
    const book = [...this.addrs].filter(([n, a]) => known.has(n) && n !== l.conn.remote && a.at > Date.now() - 14 * 86_400_000).slice(0, 200).map(([n, a]) => [n, a.relay, a.direct, a.at])
    l.send({ k: 'addr', me: this.net.addr(), book })
  }

  onReady(l: Link) {
    this.sendAddr(l)
    if (l.remote!.kind === 'member') {
      l.send({ k: 'here', active: this.active })
      this.presence.set(l.remote!.id, { active: true, at: Date.now() })
      this.sendHuddles(l)
      this.tellOut(l)
    }
    if (l.remote!.kind === 'keeper') { const a = this.db.kv('admission'); if (a) l.send({ k: 'enroll', a }) }
    this.files.linkUp(l)
    for (const [k] of this.asked) this.asked.set(k, 0)
    if (this.info.mode === 'member') this.unlockAsk()
    this.changed('peers')
  }
  private unlockAsk() { for (const r of this.db.all("SELECT DISTINCT stream,key FROM events WHERE open=0 AND body IS NOT NULL AND stream<>'mail' LIMIT 50")) this.askForKey(r.stream, r.key) }
  onLinkClosed(l: Link) {
    if (l.remote?.kind === 'member') {
      for (const [s, m] of this.huddles) if (m.delete(l.remote.id)) this.changed('huddle', s)
      this.db.setKv('seen:' + l.remote.person, Date.now())
    }
    this.files.linkDown(l)
    this.changed('peers')
  }

  onStatement(s: Statement) {
    const c = this.channels.get(s.stream)
    if (c) this.changed('reach', c.conv)
    this.files.onStatement(s)
  }
  onFork(_stream: string, dev: string) {
    this.log('two versions of history from', dev)
    this.changed('people')
  }
  mayState(): boolean { return this.info.mode === 'member' }
  fileList(stream: string): string[] { return this.files?.complete(stream) ?? [] }
  onBlob(l: Link, id: string) { this.files.onBlob(l, id) }
  onBlobMissing(l: Link, id: string) { this.files.onBlobMissing(l, id) }
  onDatagram(l: Link, d: Bytes) { this.tunnels.fromPeer(l, d) }

  /** Sends something short-lived to everyone connected who can see the stream. */
  tell(stream: string, f: Frame) { for (const l of this.links) if (l.remote?.kind === 'member' && this.canSee(l.remote, stream)) l.send(f) }

  setActive(active: boolean) {
    if (active === this.active) return
    this.active = active
    for (const l of this.links) if (l.remote?.kind === 'member') l.send({ k: 'here', active })
  }
  setTyping(conv: string, on: boolean, thread = '') { const c = this.channelOf(conv); this.tell(c.stream, { k: 'typing', s: c.stream, on, th: thread }) }

  onFrame(l: Link, f: Frame) {
    const r = l.remote!
    if (f.k === 'refused') {
      if (this.info.mode === 'recovering' && f.why === 'old kit') { this.refused = 'old kit'; this.changed('state') }
      return
    }
    if (f.k === 'addr') {
      const good = (a: any): Addr => ({ relay: String(a?.relay ?? '').slice(0, 200), direct: Array.isArray(a?.direct) ? a.direct.filter((x: unknown) => typeof x === 'string').slice(0, 12) : [] })
      this.learn(l.conn.remote, { ...good(f.me), at: Date.now() })
      if (r.kind !== 'stranger' || this.info.mode !== 'member') for (const [n, relay, direct, at] of Array.isArray(f.book) ? f.book.slice(0, 200) : []) {
        const old = this.addrs.get(n)
        if (typeof n === 'string' && n !== this.net.id && (!old || old.at < at)) this.learn(n, { ...good({ relay, direct }), at: Math.min(Number(at) || 0, Date.now()) })
      }
      return
    }
    if (r.kind === 'keeper') {
      if (f.k === 'kst') {
        this.keeperStats.set(r.id, { at: Date.now(), events: f.events, bytes: f.bytes, quota: f.quota, up: f.up, acl: f.acl })
        this.sendAcl(l)
        this.changed('peers')
      }
      return
    }
    if (r.kind === 'pair' && f.k === 'pair') return this.finishPairing(l, f)
    if (r.kind !== 'member') return
    switch (f.k) {
      case 'here': this.presence.set(r.id, { active: !!f.active, at: Date.now() }); return this.changed('peers')
      case 'typing': {
        const c = this.channels.get(String(f.s))
        if (!c || !this.canSee(r, c.stream)) return
        const k = c.conv + (f.th ? '/' + f.th : '')
        const m = this.typing.get(k) ?? new Map<string, number>()
        if (f.on) m.set(r.person, Date.now()); else m.delete(r.person)
        this.typing.set(k, m)
        this.changed('typing', k)
        if (f.on) this.after(6000, () => { if ((m.get(r.person) ?? 0) < Date.now() - 5500 && m.delete(r.person)) this.changed('typing', k) })
        return
      }
      case 'needkey': return this.giveKey(l, String(f.s), String(f.id))
      case 'keys': {
        const got = unseal<{ id: string; secret: string; scope: string }[]>(this.me, f.box, this.ws + '|keys')
        for (const k of got ?? []) if (k.scope === 'derived' ? k.id.includes(':') : keyId(unb64(k.secret)) === k.id) this.addKey(unb64(k.secret), k.scope, k.id)
        if (got?.length) this.keysArrived()
        return
      }
      case 'aw': {
        const c = this.channels.get(String(f.s))
        if (c && this.canSee(r, c.stream)) this.events.emit('awareness', { note: f.note, u: f.u, dev: r.id })
        return
      }
      case 'out': return this.gotOut(String(f.s), f.bins ?? [])
      case 'hud': return this.gotHuddle(l, f)
      case 'sig': if (typeof f.d === 'object') this.events.emit('signal', { from: r.id, person: r.person, stream: f.s, d: f.d }); return
    }
  }

  // --- huddles --------------------------------------------------------------------------------------------------------------

  private hudTimer: NodeJS.Timeout | undefined
  myHuddle = ''
  huddle(conv: string, on: boolean, m = { mic: true, cam: false, screen: false }) {
    const c = this.channelOf(conv)
    const h = this.huddles.get(c.stream) ?? new Map()
    this.huddles.set(c.stream, h)
    if (on) {
      if (this.myHuddle && this.myHuddle !== c.stream) this.huddle(this.channels.get(this.myHuddle)!.conv, false)
      const first = !h.size
      this.myHuddle = c.stream
      h.set(this.me.id, { person: this.myPerson, ...m, at: Date.now() })
      if (first) this.send(conv, { text: '', sys: 'huddle' })
      clearInterval(this.hudTimer)
      this.hudTimer = setInterval(() => this.hudBeat(), 4000)
      this.hudTimer.unref?.()
    } else {
      h.delete(this.me.id)
      if (this.myHuddle === c.stream) { this.myHuddle = ''; clearInterval(this.hudTimer) }
      this.tunnels.closeAll()
    }
    this.tell(c.stream, { k: 'hud', s: c.stream, on, ...m })
    this.changed('huddle', c.stream)
  }
  private hudBeat() {
    const me = this.huddles.get(this.myHuddle)?.get(this.me.id)
    if (me && !this.stopped) { me.at = Date.now(); this.tell(this.myHuddle, { k: 'hud', s: this.myHuddle, on: true, mic: me.mic, cam: me.cam, screen: me.screen }) }
  }
  private sendHuddles(l: Link) {
    const me = this.myHuddle && this.huddles.get(this.myHuddle)?.get(this.me.id)
    if (me && this.canSee(l.remote!, this.myHuddle)) l.send({ k: 'hud', s: this.myHuddle, on: true, mic: me.mic, cam: me.cam, screen: me.screen })
  }
  private gotHuddle(l: Link, f: Frame) {
    const c = this.channels.get(String(f.s))
    if (!c || !this.canSee(l.remote!, c.stream)) return
    const h = this.huddles.get(c.stream) ?? new Map()
    this.huddles.set(c.stream, h)
    const before = JSON.stringify([...h].map(([d, x]) => [d, x.mic, x.cam, x.screen]))
    if (f.on) h.set(l.remote!.id, { person: l.remote!.person, mic: !!f.mic, cam: !!f.cam, screen: !!f.screen, at: Date.now() }); else h.delete(l.remote!.id)
    if (before !== JSON.stringify([...h].map(([d, x]) => [d, x.mic, x.cam, x.screen]))) this.changed('huddle', c.stream)
  }
  signal(dev: string, stream: string, d: unknown): boolean {
    for (const l of this.links) if (l.remote?.kind === 'member' && l.remote.id === dev) { l.send({ k: 'sig', s: stream, d }); return true }
    return false
  }

  // --- notes ----------------------------------------------------------------------------------------------------------------------

  createNote(conv: string, title: string): string {
    const c = this.channelOf(conv), note = randomId(12)
    this.post(c.stream, { t: 'note', note, title: title.trim() || 'Untitled' })
    return note
  }
  noteRow(note: string) {
    const n = this.db.get('SELECT * FROM notes WHERE id=? AND deleted=0', note)
    if (!n) throw new Error('That note is not on this device.')
    return n
  }
  renameNote(note: string, title: string) { this.post(this.noteRow(note).stream, { t: 'note', note, title }) }
  editNote(note: string, u: string) { this.post(this.noteRow(note).stream, { t: 'noteop', note, u }) }
  deleteNote(note: string) {
    const n = this.noteRow(note)
    if (n.by !== this.myPerson && RANK[this.role()] < RANK.admin) throw new Error('Only the person who made this note, or an admin, can delete it.')
    this.post(n.stream, { t: 'notedel', note })
  }
  awareness(note: string, u: string) { const n = this.noteRow(note); this.tell(n.stream, { k: 'aw', s: n.stream, note, u }) }

  // --- always-on devices ---------------------------------------------------------------------------------------------------------

  pairing: { secret: string; until: number; done?: string } | null = null
  /** A code to type into the always-on device. */
  startPairing(): string {
    this.need('admin', 'add an always-on device')
    const secret = randomId(16)
    this.pairing = { secret, until: Date.now() + 15 * 60_000 }
    const a = this.net.addr()
    return 'muster-pair:' + b64(utf8(JSON.stringify({ v: 1, w: this.ws, d: b64(this.disc()), s: secret, a: [this.net.id, a.relay, a.direct.slice(0, 6)] })))
  }
  private finishPairing(l: Link, f: Frame) {
    const p = this.pairing
    if (!p || p.until < Date.now() || f.secret !== b64(hkdf(utf8(p.secret), 'muster/pair/1|' + l.remote!.id))) return l.conn.close('wrong code')
    this.pairing = { ...p, until: 0, done: l.remote!.id }
    this.learn(l.conn.remote, { ...f.addr, at: Date.now() })
    this.postControl({ t: 'keeper', pub: l.remote!.pub, node: l.conn.remote, name: String(f.name) })
    const { raw, sig } = this.acl()
    l.send({ k: 'paired', name: this.state.name, by: this.me.pub, bins: [raw, sig] })
    this.after(600, () => l.conn.close('paired'))
    this.changed('peers')
  }
  removeKeeper(id: string) {
    this.postControl({ t: 'unkeeper', id })
    for (const l of this.links) if (l.remote?.id === id) { this.sendAcl(l); this.after(500, () => l.conn.close('removed')) }
  }

  /** What an always-on device needs to decide whom to serve. No names, roles or channels. */
  private acl(): { raw: Bytes; sig: Bytes; n: number; hash: string } {
    const s = this.state
    const now = this.clock.now()
    const body = {
      people: [...s.people.values()].map(p => [p.id, p.pub, p.active ? 1 : 0, RANK[p.role] >= RANK.admin ? 1 : 0, p.key, p.keys.filter(k => k !== p.key)]),
      devices: [...s.devices.values()].map(d => [d.id, d.person, d.pub.s, d.node, d.active ? 1 : 0]),
      invites: [...s.inviteList.values()].filter(i => liveInvite(i, now)).map(i => [i.id, i.pub, i.exp, i.uses - i.used, i.for]),
      keepers: [...s.keepers.values()].map(k => [k.id, k.pub.s, k.node, k.active ? 1 : 0]),
    }
    const hash = b64(sha256(utf8(JSON.stringify(body))).subarray(0, 12))
    const raw = utf8(JSON.stringify({ v: 1, ws: this.ws, n: this.control.length, hash, ...body }))
    return { raw, sig: sign(this.me, pack('muster/acl/1', raw)), n: this.control.length, hash }
  }
  private sendAcl(l: Link) {
    if (RANK[this.role()] < RANK.admin || !this.isMember()) return
    const has = this.keeperStats.get(l.remote!.id)?.acl
    if (!has) return
    const a = this.acl()
    if (a.hash !== has.hash && a.n >= has.n) l.send({ k: 'acl', dev: this.me.id, bins: [a.raw, a.sig] })
  }
}

/** Copies only the known, well-formed parts of what someone else sent. */
function tidyExtra(op: Extract<ContentOp, { t: 'msg' }>): { poll?: Poll; links?: LinkCard[]; fwd?: Forward } | null {
  const out: { poll?: Poll; links?: LinkCard[]; fwd?: Forward } = {}
  if (op.poll && Array.isArray(op.poll.options)) out.poll = { q: String(op.poll.q).slice(0, 300), options: op.poll.options.slice(0, 10).map(o => String(o).slice(0, 120)), many: !!op.poll.many }
  const links = (Array.isArray(op.links) ? op.links : []).filter(l => /^https?:\/\//i.test(String(l?.url))).slice(0, 3)
  if (links.length) out.links = links.map(l => ({ url: String(l.url).slice(0, 2000), site: String(l.site ?? '').slice(0, 100), title: String(l.title ?? '').slice(0, 200), text: String(l.text ?? '').slice(0, 300), ...(photoOk(l.img) ? { img: l.img } : {}) }))
  if (op.fwd && typeof op.fwd.text === 'string') out.fwd = { id: String(op.fwd.id), person: String(op.fwd.person), at: Number(op.fwd.at) || 0, text: op.fwd.text.slice(0, 20_000), conv: String(op.fwd.conv ?? ''), ...(op.fwd.files ? { files: tidyFiles(op.fwd.files) } : {}) }
  return Object.keys(out).length ? out : null
}

/** What events in our personal stream call the key they use. */
const selfName = (key: string, person: string): string => (key === person ? 'self' : 'self:' + key)

export const cutName = (stream: string): string => b64(sha256(pack('muster/cut/1', stream)).subarray(0, 9))

function plainText(x: Y.XmlFragment | Y.XmlElement | Y.XmlText): string {
  if (x instanceof Y.XmlText) return (x.toDelta() as { insert?: unknown }[]).map(d => (typeof d.insert === 'string' ? d.insert : '')).join('')
  return x.toArray().map(c => plainText(c as Y.XmlElement)).join(x instanceof Y.XmlElement && !['doc', 'bulletList', 'orderedList', 'taskList'].includes(x.nodeName) ? '' : '\n')
}
export { bundleId }
