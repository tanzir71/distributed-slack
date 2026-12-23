/**
 * The always-on device. It stores and passes on what members send, and cannot read any of it:
 * it is never given a content key. It knows which devices to serve from a list signed by an admin.
 */
import { existsSync, readFileSync, mkdirSync, statfsSync } from 'node:fs'
import { writeSafe } from '../core/disk.ts'
import { join } from 'node:path'
import { b64, pack, text, unb64, utf8, type Bytes } from '../core/bytes.ts'
import { bundleId, hkdf, principal, verify, type Bundle, type Principal } from '../core/crypto.ts'
import type { Event } from '../core/event.ts'
import { certBytes, joinProof, type DeviceCert } from '../core/membership.ts'
import { Link, Replica, type Remote, type RemoteRole, type Statement } from '../core/replica.ts'
import type { Frame } from '../core/frame.ts'
import type { Addr, Transport } from '../core/transport.ts'
import { Lan } from '../core/lan.ts'

interface Acl {
  v: 1; ws: string; n: number; hash: string
  /** Id, newest identity key, active, admin, id of the key in use ('' for none), ids of earlier keys. Older versions leave out the last two. */
  people: [string, Bundle, number, number, string?, string[]?][]
  devices: [string, string, string, string, number][]
  invites: [string, Bundle, number, number, string][]
  keepers: [string, string, string, number][]
}
interface Config { v: 1; ws: string; disc: string; seed: string; node: string; name: string; addrs: [string, Addr][]; quota: number; since: number }

const STREAMS_PER_DEVICE = 3000
const keyOf = (p: Acl['people'][number]): string => p[4] ?? p[0]

export class Keeper extends Replica {
  conf: Config
  acl: Acl
  extra: { device: [string, string, string, string]; person: [string, Bundle]; at: number; invite: string }[]
  usedInvites = new Map<string, number>()
  pieces = new Map<string, { stream: string; need: Set<string>; ids: string[] }>()
  private who: Principal

  constructor(dir: string, conf: Config) {
    const me = principal(unb64(conf.seed))
    super(dir, conf.ws, me)
    this.who = me
    this.conf = conf
    this.maxLinks = 200
    this.db.db.exec(`
      CREATE TABLE IF NOT EXISTS files(stream TEXT, id TEXT, ids TEXT, full INTEGER, at INTEGER, PRIMARY KEY(stream, id)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS erased(id TEXT PRIMARY KEY) WITHOUT ROWID;
    `)
    this.acl = this.db.kv<Acl>('acl') ?? { v: 1, ws: conf.ws, n: 0, hash: '', people: [], devices: [], invites: [], keepers: [] }
    this.extra = this.db.kv('extra') ?? []
    for (const [k, v] of Object.entries(this.db.kv<Record<string, number>>('used') ?? {})) this.usedInvites.set(k, v)
  }

  static path(dir: string) { return join(dir, 'keeper.json') }
  static exists(dir: string) { return existsSync(Keeper.path(dir)) }
  static load(dir: string): Keeper { return new Keeper(dir, JSON.parse(readFileSync(Keeper.path(dir), 'utf8'))) }

  /** Pairs with the admin's app that showed the code, then returns a keeper ready to start. */
  static async pair(dir: string, code: string, a: { name: string; quota: number; node: Bytes; net: Transport }): Promise<Keeper> {
    const m = /^\s*muster-pair:([\w-]+)\s*$/.exec(code)
    if (!m) throw new Error('That is not a pairing code. Copy the whole line from Muster.')
    const j = JSON.parse(text(unb64(m[1])))
    const me = principal()
    const conf: Config = {
      v: 1, ws: j.w, disc: j.d, seed: b64(me.seed), node: b64(a.node), name: a.name, quota: a.quota, since: Date.now(),
      addrs: [[j.a[0], { relay: j.a[1], direct: j.a[2] }]],
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const k = new Keeper(dir, conf)
    await k.start(a.net, false)
    const conn = await a.net.connect(j.a[0], conf.addrs[0][1])
    const done = new Promise<void>((ok, no) => {
      const t = setTimeout(() => no(new Error('Muster did not answer. Keep the pairing window open and try again.')), 25_000)
      k.pairing = { secret: j.s, ok: () => { clearTimeout(t); ok() }, no: e => { clearTimeout(t); no(e) } }
    })
    k.attach(conn)
    try { await done } catch (e) { k.pairing = null; await k.stop().catch(() => {}); throw e }
    k.pairing = null
    writeSafe(Keeper.path(dir), JSON.stringify(conf, null, 2))
    k.run()
    return k
  }
  pairing: { secret: string; ok: () => void; no: (e: Error) => void } | null = null

  async start(net: Transport, run = true) {
    await super.start(net)
    if (run) this.run()
  }
  private run() {
    const loop = () => {
      for (const [n, a] of this.targets()) if (this.links.size < this.maxLinks) this.dial(n, a)
      this.after(3000, loop)
    }
    loop()
    const beat = () => { for (const l of this.links) this.status(l); this.after(60_000, beat) }
    beat()
  }
  private lan: Lan | null = null
  /** Lets people on the same network find this device, and the other way round, whatever its address is today. */
  findNearby() {
    this.lan = new Lan(this.disc(), () => ({ node: this.net.id, direct: this.net.addr().direct }), (node, direct) => {
      if (this.stopped || !this.acl.devices.some(d => d[3] === node && d[4])) return
      this.backoff.delete(node)
      void this.dial(node, { relay: '', direct })
    })
    this.lan.start()
  }
  async stop() { this.lan?.stop(); await super.stop() }

  private targets(): [string, Addr | undefined][] {
    const known = new Map(this.db.kv<[string, Addr][]>('addrs') ?? this.conf.addrs)
    const nodes = this.acl.devices.filter(d => d[4]).map(d => d[3])
    if (!nodes.length) return [...known]
    return nodes.map(n => [n, known.get(n)])
  }

  disc(): Bytes { return unb64(this.conf.disc) }
  hello(): { role: RemoteRole; who: Principal } { return { role: this.pairing ? 'pair' : 'keeper', who: this.who } }

  private personActive(id: string) { return this.acl.people.some(p => p[0] === id && p[2] === 1) || this.extra.some(x => x.person[0] === id) }
  classify(role: RemoteRole, id: string, pub: Bundle, l: Link): Remote | null {
    const r = { role, id, pub, person: '' }
    if (this.pairing) return { ...r, kind: 'pair' }
    if (role === 'device') {
      const d = this.acl.devices.find(d => d[0] === id)
      if (d) return d[3] !== l.conn.remote ? null : { ...r, person: d[1], kind: d[4] && this.personActive(d[1]) ? 'member' : 'gone' }
      const x = this.extra.find(x => x.device[0] === id)
      if (x) return x.device[3] === l.conn.remote ? { ...r, person: x.device[1], kind: 'member' } : null
      return { ...r, kind: 'stranger' }
    }
    if (role === 'invite') {
      const i = this.acl.invites.find(i => i[0] === id)
      return i && i[2] > Date.now() && i[3] > (this.usedInvites.get(id) ?? 0) ? { ...r, kind: 'invite' } : null
    }
    if (role === 'identity') { const p = this.acl.people.find(p => keyOf(p) === id && p[2] === 1); return p ? { ...r, person: p[0], kind: 'identity' } : null }
    if (role === 'keeper') return this.acl.keepers.some(k => k[0] === id && k[3] && k[2] === l.conn.remote) ? { ...r, kind: 'keeper' } : null
    return null
  }

  refusal(role: RemoteRole, id: string): string { return role === 'identity' && this.acl.people.some(p => p[5]?.includes(id)) ? 'old kit' : '' }
  canSee(r: Remote, stream: string): boolean {
    if (r.kind === 'member' || r.kind === 'keeper') return true
    return (stream === 'control' || stream === 'mail') && (r.kind === 'invite' || r.kind === 'identity' || (r.kind === 'gone' && stream === 'control'))
  }
  // A stream's id is random and only its members know it, so we never volunteer one.
  streamsFor(r: Remote): string[] { return r.kind === 'keeper' ? [...this.vv.keys()] : ['control', 'mail', ...(r.kind === 'member' ? ['directory'] : [])] }
  acceptsStream(r: Remote): boolean { return r.kind === 'member' && this.vv.size < STREAMS_PER_DEVICE * Math.max(1, this.acl.devices.length) }
  streamOrder(s: string): number { return s === 'mail' ? 0 : s === 'control' ? 1 : s === 'directory' ? 2 : 4 }

  signerOf(e: Event): string | null { return this.signerOfStatement(e.dev) }
  signerOfStatement(dev: string): string | null {
    return this.acl.devices.find(d => d[0] === dev)?.[2] ?? this.extra.find(x => x.device[0] === dev)?.device[2] ?? this.acl.keepers.find(k => k[0] === dev)?.[1] ?? null
  }
  private ownerOf(dev: string): string { return this.acl.devices.find(d => d[0] === dev)?.[1] ?? this.extra.find(x => x.device[0] === dev)?.device[1] ?? '' }

  accepted(_stream: string, events: Event[]) {
    for (const e of events) {
      if (this.db.get('SELECT 1 x FROM erased WHERE id=?', e.id)) this.db.run('UPDATE events SET body=NULL WHERE id=?', e.id)
      if (e.erase.length) this.eraseFor(e)
    }
  }
  /** Honours deletion: by the author of the message, or by an admin. */
  private eraseFor(e: Event) {
    const by = this.ownerOf(e.dev)
    const admin = this.acl.people.some(p => p[0] === by && p[3] === 1)
    for (const id of e.erase) {
      const t = this.db.get('SELECT dev,stream,head FROM events WHERE id=?', id)
      if (t && t.stream !== e.stream) continue
      if (t && this.ownerOf(t.dev) !== by && !admin) continue
      if (!t) { this.db.run('INSERT OR IGNORE INTO erased(id) VALUES(?)', id); continue }
      this.db.run('UPDATE events SET body=NULL WHERE id=?', id)
      const files = JSON.parse(text(t.head))[12] as string[]
      for (const f of files) this.dropFile(e.stream, f)
    }
  }
  private dropFile(stream: string, id: string) {
    const r = this.db.get('SELECT ids FROM files WHERE stream=? AND id=?', stream, id)
    if (!r) return
    this.db.run('DELETE FROM files WHERE stream=? AND id=?', stream, id)
    if (!this.db.get('SELECT 1 x FROM files WHERE id=?', id)) for (const b of JSON.parse(r.ids)) this.dropBlob(b)
    this.stateSoon(stream)
  }
  fileList(stream: string): string[] { return this.db?.all('SELECT id FROM files WHERE stream=? AND full=1 ORDER BY id', stream).map(r => r.id) ?? [] }

  used(): number { return (this.db.get('SELECT coalesce(sum(size),0) s FROM blobs')!.s as number) + (this.db.get('SELECT coalesce(sum(length(body)+length(head)+96),0) s FROM events')!.s as number) }
  mayStore(_r: Remote, bytes: number): boolean {
    if (this.used() + bytes > this.conf.quota) return false
    try { const f = statfsSync(this.dir); return f.bavail * f.bsize > 500 << 20 } catch { return true }
  }

  private status(l: Link) {
    if (l.remote?.kind !== 'member') return
    l.send({ k: 'kst', events: this.db.get('SELECT count(*) c FROM events')!.c, bytes: this.used(), quota: this.conf.quota, up: this.conf.since, acl: { n: this.acl.n, hash: this.acl.hash } })
  }
  onReady(l: Link) {
    if (l.remote!.kind === 'pair') {
      l.send({ k: 'pair', secret: b64(hkdf(utf8(this.pairing!.secret), 'muster/pair/1|' + this.me.id)), name: this.conf.name, addr: this.net.addr() })
      return
    }
    this.status(l)
    if (l.remote!.kind !== 'gone') {
      const known = new Map(this.db.kv<[string, Addr][]>('addrs') ?? this.conf.addrs)
      const now = Date.now()
      l.send({ k: 'addr', me: this.net.addr(), book: [...known].filter(([n]) => this.acl.devices.some(d => d[3] === n && d[4])).map(([n, a]) => [n, a.relay, a.direct, now - 60_000]) })
    }
  }

  onFrame(l: Link, f: Frame) {
    const r = l.remote!
    if (f.k === 'paired' && this.pairing) {
      const by = f.by as Bundle
      if (!this.takeAcl(f.bins![0], f.bins![1], by.s, true)) return this.pairing.no(new Error('Muster sent a list that does not check out.'))
      return this.pairing.ok()
    }
    if (f.k === 'addr' && (r.kind === 'member' || r.kind === 'invite')) {
      const known = new Map(this.db.kv<[string, Addr][]>('addrs') ?? this.conf.addrs)
      known.set(l.conn.remote, { relay: String(f.me?.relay ?? ''), direct: (f.me?.direct ?? []).slice(0, 12).map(String) })
      return this.db.setKv('addrs', [...known].slice(-500))
    }
    if (f.k === 'enroll') return this.enroll(l, f.a)
    if (r.kind !== 'member') return
    if (f.k === 'acl') {
      const dev = this.acl.devices.find(d => d[0] === f.dev)
      const admin = dev?.[4] === 1 && this.acl.people.some(p => p[0] === dev[1] && p[2] === 1 && p[3] === 1)
      if (admin && this.takeAcl(f.bins![0], f.bins![1], dev[2], false)) {
        for (const x of this.links) this.status(x)
        this.reclassify()
        this.retryLimbo()
      }
      return
    }
    if (f.k === 'offer') return this.offered(l, String(f.s), String(f.f), f.ids)
  }

  private takeAcl(raw: Bytes, sig: Bytes, signer: string, first: boolean): boolean {
    if (!verify(signer, pack('muster/acl/1', raw), sig)) return false
    const a = JSON.parse(text(raw)) as Acl
    if (a.v !== 1 || a.ws !== this.ws || (!first && a.n < this.acl.n)) return false
    this.acl = a
    this.db.setKv('acl', a)
    // Someone who was let in early stays only while the identity key that signed for the device is the one in use.
    this.extra = this.extra.filter(x => !a.devices.some(d => d[0] === x.device[0]) && x.at > Date.now() - 7 * 86_400_000 && !a.people.some(p => p[0] === x.person[0] && (!p[2] || keyOf(p) !== bundleId(x.person[1]))))
    this.db.setKv('extra', this.extra)
    return true
  }

  /** Lets in someone who just joined, before an admin's app has sent a new list. */
  private enroll(l: Link, a: { cert: DeviceCert; person: Bundle; invite: Bundle | null; proof: string }) {
    if (l.remote!.kind !== 'stranger' || !a?.cert) return
    const dev = bundleId(a.cert.pub), person = String(a.cert.person)
    if (dev !== l.remote!.id || a.cert.node !== l.conn.remote || !verify(a.person.s, certBytes(a.cert), unb64(a.cert.sig))) return
    let via = ''
    const known = this.acl.people.find(p => p[0] === person)
    // The list says which identity key a person uses now. For someone new, the first key is also their id.
    if (bundleId(a.person) !== (known ? keyOf(known) : person)) return
    if (known) { if (!known[2]) return } else {
      if (!a.invite) return
      via = bundleId(a.invite)
      const i = this.acl.invites.find(i => i[0] === via)
      const used = this.usedInvites.get(via) ?? 0
      if (!i || i[2] < Date.now() || used >= i[3] || i[4]) return
      if (!verify(a.invite.s, joinProof(via, person, dev), unb64(a.proof))) return
      this.usedInvites.set(via, used + 1)
      this.db.setKv('used', Object.fromEntries(this.usedInvites))
    }
    this.extra.push({ device: [dev, person, a.cert.pub.s, a.cert.node], person: [person, a.person], at: Date.now(), invite: via })
    this.db.setKv('extra', this.extra)
    this.reclassify()
    this.retryLimbo()
  }

  // --- files ------------------------------------------------------------------------

  private offered(l: Link, stream: string, file: string, ids: string[]) {
    if (!Array.isArray(ids) || ids.length > 10_000 || !ids.every(i => /^[\w-]{43}$/.test(i)) || !this.vv.has(stream)) return
    if (this.db.get('SELECT full FROM files WHERE stream=? AND id=?', stream, file)?.full) return
    this.db.run('INSERT INTO files(stream,id,ids,full,at) VALUES(?,?,?,0,?) ON CONFLICT(stream,id) DO UPDATE SET ids=excluded.ids', stream, file, JSON.stringify(ids), Date.now())
    this.pieces.set(stream + '|' + file, { stream, ids, need: new Set(ids.filter(i => !this.hasBlob(i))) })
    this.more(l)
  }
  private more(l: Link) {
    for (const [k, p] of this.pieces) {
      for (const id of p.need) if (this.hasBlob(id)) p.need.delete(id)
      if (!p.need.size) {
        this.pieces.delete(k)
        this.db.run('UPDATE files SET full=1 WHERE stream=? AND id=?', p.stream, k.slice(p.stream.length + 1))
        this.stateSoon(p.stream)
        continue
      }
      const room = 6 - l.blobWait.size
      const flying = new Set([...this.links].flatMap(x => [...x.blobWait.keys()]))
      const next = [...p.need].filter(i => !flying.has(i)).slice(0, Math.max(0, room))
      if (next.length) this.wantBlobs(l, next)
    }
  }
  onBlob(l: Link) { this.more(l) }
  onBlobMissing(l: Link, id: string) { for (const [k, p] of this.pieces) if (p.need.has(id)) this.pieces.delete(k); void l }
  onStatement(_s: Statement) {}
}
