/**
 * The part that members and always-on devices share: storing signed events, swapping missing ones
 * with other devices, and keeping track of who holds what. Nothing here can read a message.
 *
 * Two devices compare, for each stream, how far they have followed every author ("version vectors").
 * Each author's events form a hash chain, so "device D up to 41" names an exact set of events.
 */
import { mkdirSync, existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { b64, pack, random, sha256, text, unb64, utf8, type Bytes } from './bytes.ts'
import { bundleId, hmac, macOk, sign, verify, verifyAsync, type Bundle, type Principal } from './crypto.ts'
import { Clock } from './clock.ts'
import { readEvent, signedBytes, type Event } from './event.ts'
import { Store, type Row } from './store.ts'
import type { Addr, Conn, Path, Transport } from './transport.ts'
import type { Frame } from './frame.ts'

export type VV = Record<string, number>
export type RemoteRole = 'device' | 'keeper' | 'invite' | 'identity' | 'pair'

export interface Remote {
  /** What we make of the other side. 'stranger' may only bring us control events; 'gone' was removed. */
  kind: 'member' | 'keeper' | 'invite' | 'identity' | 'stranger' | 'gone' | 'pair'
  role: RemoteRole
  id: string
  pub: Bundle
  person: string
}

export interface Statement { dev: string; stream: string; n: number; at: number; vv: VV; files: string[] }

const CHUNK_EVENTS = 300
const CHUNK_BYTES = 768 << 10

const BEAT = 4000, SILENT = 13_000

export class Link {
  conn: Conn
  remote: Remote | null = null
  nonce = b64(random(18))
  theirs = ''
  since = Date.now()
  /** When anything last arrived. */
  last = Date.now()
  /** What the other side has, per stream. */
  known = new Map<string, Map<string, number>>()
  /** Newest statement number the other side has, per stream and device. */
  stated = new Map<string, Map<string, number>>()
  dirty = new Set<string>()
  /** Streams the other side offered that meant nothing to us at the time. */
  heard = new Map<string, [string, VV]>()
  pumping = false
  closed = false
  /** We turned the other side away and are only waiting for it to hear why. */
  refused = false
  blobWait = new Map<string, NodeJS.Timeout>()
  constructor(conn: Conn) { this.conn = conn }
  send(f: Frame, aside = false) {
    if (this.closed) return Promise.resolve()
    return this.conn.send(f, aside).catch(() => { this.conn.close('send failed') })
  }
}

export abstract class Replica {
  dir: string
  ws: string
  db: Store
  me: Principal
  net!: Transport
  clock: Clock
  links = new Set<Link>()
  vv = new Map<string, Map<string, { seq: number; id: string }>>()
  acks = new Map<string, Map<string, Statement>>()
  limbo = new Map<string, Event>()
  stopped = false
  private work: Promise<unknown> = Promise.resolve()
  private stmtTimers = new Map<string, NodeJS.Timeout>()
  private timers = new Set<NodeJS.Timeout>()
  dialing = new Set<string>()
  backoff = new Map<string, { at: number; wait: number }>()
  maxLinks = 24
  log: (...a: unknown[]) => void = () => {}

  constructor(dir: string, ws: string, me: Principal) {
    mkdirSync(join(dir, 'blobs'), { recursive: true })
    this.dir = dir
    this.ws = ws
    this.me = me
    this.db = new Store(join(dir, 'data.db'))
    this.clock = new Clock()
    for (const r of this.db.all('SELECT * FROM vv')) this.vvOf(r.stream).set(r.dev, { seq: r.seq, id: r.id })
    for (const r of this.db.all('SELECT raw FROM stmts')) { const s = this.parseStmt(r.raw); if (s) this.ackOf(s.stream).set(s.dev, s) }
    const last = this.db.get('SELECT max(hlc) h FROM events')
    if (last?.h) this.clock.see(last.h)
  }

  // What the two kinds of replica decide for themselves.
  abstract disc(): Bytes
  abstract classify(role: RemoteRole, id: string, pub: Bundle, link: Link): Remote | null
  /** Something to tell the other side before hanging up on it. */
  refusal(_role: RemoteRole, _id: string): string { return '' }
  /** May this side of the connection see this stream? */
  abstract canSee(r: Remote, stream: string): boolean
  abstract streamsFor(r: Remote): string[]
  /** The key that must have signed this event, or null if the author is not known yet. */
  abstract signerOf(e: Event): string | null
  abstract signerOfStatement(dev: string): string | null
  abstract accepted(stream: string, events: Event[], link: Link | null): void
  abstract hello(link: Link): { role: RemoteRole; who: Principal }
  onReady(_l: Link): void {}
  onLinkClosed(_l: Link): void {}
  onStatement(_s: Statement): void {}
  onFrame(_l: Link, _f: Frame): void {}
  onFork(_stream: string, _dev: string): void {}
  streamOrder(_s: string): number { return 5 }
  fileList(_stream: string): string[] { return [] }
  mayStore(_r: Remote, _bytes: number): boolean { return true }
  acceptsStream(_r: Remote, _stream: string): boolean { return false }

  vvOf(stream: string) { let v = this.vv.get(stream); if (!v) this.vv.set(stream, (v = new Map())); return v }
  ackOf(stream: string) { let v = this.acks.get(stream); if (!v) this.acks.set(stream, (v = new Map())); return v }
  plainVV(stream: string): VV { return Object.fromEntries([...this.vvOf(stream)].map(([d, x]) => [d, x.seq])) }
  after(ms: number, f: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.stopped) f() }, ms)
    this.timers.add(t)
    return t
  }

  async start(net: Transport) {
    this.net = net
    net.onConn = c => this.attach(c)
  }

  async stop() {
    this.stopped = true
    for (const t of [...this.timers, ...this.stmtTimers.values()]) clearTimeout(t)
    for (const l of [...this.links]) l.conn.close('shut down')
    await this.work.catch(() => {})
    await this.net?.close().catch(() => {})
    this.db.close()
  }

  /** Runs one state change at a time. */
  exclusive<T>(f: () => Promise<T> | T): Promise<T> {
    const p = this.work.then(() => { if (this.stopped) throw new Error('stopped'); return f() })
    this.work = p.catch(e => { if (!this.stopped) this.log('error', e) })
    return p
  }

  // --- connecting -------------------------------------------------------

  async dial(node: string, addr?: Addr): Promise<void> {
    if (this.stopped || node === this.net.id || this.dialing.has(node)) return
    if ([...this.links].some(l => l.conn.remote === node)) return
    const b = this.backoff.get(node)
    if (b && b.at > Date.now()) return
    this.dialing.add(node)
    try {
      const c = await Promise.race([
        this.net.connect(node, addr),
        new Promise<never>((_, no) => { const t = setTimeout(() => no(new Error('timed out')), 15_000); t.unref?.() }),
      ])
      this.backoff.delete(node)
      if (this.stopped) c.close(); else this.attach(c)
    } catch {
      const wait = Math.min((b?.wait ?? 1000) * 2, 60_000)
      this.backoff.set(node, { at: Date.now() + wait * (0.7 + Math.random() * 0.6), wait })
    } finally { this.dialing.delete(node) }
  }

  attach(conn: Conn) {
    const l = new Link(conn)
    this.links.add(l)
    const guard = this.after(12_000, () => { if (!l.remote) conn.close('no greeting') })
    conn.onFrame = f => {
      l.last = Date.now()
      try { this.receive(l, f) } catch (e) { this.log('bad frame', f.k, e); conn.close('bad frame') }
    }
    conn.onDatagram = d => { if (l.remote?.kind === 'member') this.onDatagram(l, d) }
    conn.onClose = why => {
      clearTimeout(guard)
      l.closed = true
      for (const t of l.blobWait.values()) clearTimeout(t)
      this.links.delete(l)
      if (l.remote && !this.stopped) this.onLinkClosed(l)
      this.log('link closed', why)
    }
    this.beat(l, Date.now())
    if (conn.outgoing) l.send({ k: 'h1', n: l.nonce, m: b64(this.greeting(l.nonce, this.net.id, conn.remote)) })
  }

  /** Notices within seconds when a laptop closes or a cable is pulled, long before the connection itself times out. */
  private beat(l: Link, was: number) {
    this.after(BEAT, () => {
      if (l.closed) return
      const now = Date.now()
      // We were asleep or busy ourselves, so silence says nothing about the other side.
      if (now - was > BEAT * 2) l.last = now
      if (now - l.last > SILENT) return l.conn.close('went quiet')
      if (l.remote) l.send({ k: 'hi' })
      this.beat(l, now)
    })
  }

  onDatagram(_l: Link, _d: Bytes) {}

  private greeting = (nonce: string, from: string, to: string): Bytes => hmac(this.disc(), 'muster/greet/1', this.ws, nonce, from, to)

  private authBytes(l: Link, mine: boolean, role: string, id: string): Bytes {
    const iAmFirst = l.conn.outgoing
    const [n1, n2] = iAmFirst ? [l.nonce, l.theirs] : [l.theirs, l.nonce]
    const [a, b] = iAmFirst ? [this.net.id, l.conn.remote] : [l.conn.remote, this.net.id]
    return pack('muster/auth/1', this.ws, n1, n2, a, b, mine === iAmFirst ? 'first' : 'second', role, id)
  }

  private introduce(l: Link, k: 'h2' | 'h3') {
    const { role, who } = this.hello(l)
    l.send({ k, n: l.nonce, role, pub: who.pub, sig: b64(sign(who, this.authBytes(l, true, role, who.id))) })
  }

  private receive(l: Link, f: Frame) {
    if (l.closed || l.refused || this.stopped) return
    if (!l.remote) return this.greet(l, f)
    switch (f.k) {
      case 'hi': return
      case 'st': return this.gotStatus(l, f.s)
      case 'vv': return this.gotVV(l, String(f.s), f.v, !!f.re)
      case 'ev': return this.gotEvents(l, f)
      case 'sm': return this.gotStatements(l, f.bins ?? [])
      case 'want': return this.gotWant(l, f)
      case 'blob': return void this.gotBlob(l, String(f.id), f.bins![0])
      case 'nope': return this.gotNope(l, f.ids)
      default: return this.onFrame(l, f)
    }
  }

  private greet(l: Link, f: Frame) {
    const out = l.conn.outgoing
    if (!out && f.k === 'h1' && !l.theirs) {
      if (!macOk(unb64(String(f.m)), this.greeting(String(f.n), l.conn.remote, this.net.id))) return l.conn.close('not for this workspace')
      l.theirs = String(f.n)
      return this.introduce(l, 'h2')
    }
    if ((out && f.k === 'h2' && !l.theirs) || (!out && f.k === 'h3' && l.theirs)) {
      if (out) l.theirs = String(f.n)
      const pub = f.pub as Bundle
      const id = bundleId(pub)
      if (!verify(pub.s, this.authBytes(l, false, f.role, id), unb64(String(f.sig)))) return l.conn.close('bad signature')
      if (out) this.introduce(l, 'h3')
      const r = this.classify(f.role, id, pub, l)
      if (!r) {
        const why = this.refusal(f.role, id)
        if (!why) return l.conn.close('not allowed')
        l.refused = true
        l.send({ k: 'refused', why })
        return void this.after(400, () => l.conn.close('not allowed'))
      }
      // Two devices may call each other at once. Both keep the call made by the smaller id.
      for (const o of this.links) {
        if (o === l || o.conn.remote !== l.conn.remote || !o.remote) continue
        const keepNew = (l.conn.outgoing ? this.net.id : l.conn.remote) < (o.conn.outgoing ? this.net.id : o.conn.remote) || Date.now() - o.since > 5000
        if (keepNew) o.conn.close('replaced'); else return l.conn.close('duplicate')
      }
      l.remote = r
      this.ready(l)
      return
    }
    l.conn.close('unexpected greeting')
  }

  ready(l: Link) {
    this.announce(l, this.streamsFor(l.remote!))
    this.onReady(l)
  }

  /** After a membership change, decide again what every connection may see. */
  reclassify() {
    for (const l of [...this.links]) {
      if (!l.remote) continue
      const r = this.classify(l.remote.role, l.remote.id, l.remote.pub, l)
      if (!r) { l.conn.close('not allowed'); continue }
      const changed = r.kind !== l.remote.kind
      l.remote = r
      if (changed) {
        if (r.kind === 'gone') { l.dirty.clear(); this.push(l, 'control'); this.after(1500, () => l.conn.close('removed')) }
        else this.ready(l)
      }
    }
    this.revisit()
  }

  // --- swapping events ----------------------------------------------------

  digest(stream: string): string {
    const v = [...this.vvOf(stream)].map(([d, x]) => d + ':' + x.seq + ':' + x.id).sort()
    return v.length ? b64(sha256(utf8(v.join('|'))).subarray(0, 12)) : ''
  }

  announce(l: Link, streams: string[]) {
    if (!streams.length) return
    for (let i = 0; i < streams.length; i += 200) {
      const s: Record<string, [string, VV]> = {}
      for (const id of streams.slice(i, i + 200)) {
        s[id] = [this.digest(id), Object.fromEntries([...this.ackOf(id)].map(([d, x]) => [d, x.n]))]
      }
      l.send({ k: 'st', s })
    }
  }
  announceAll(streams: string[]) {
    for (const l of this.links) if (l.remote) this.announce(l, streams.filter(s => this.canSee(l.remote!, s)))
  }

  private gotStatus(l: Link, s: Record<string, [string, VV]>) {
    const mine = new Set(this.streamsFor(l.remote!))
    for (const [id, [digest, ns]] of Object.entries(s).sort((a, b) => this.streamOrder(a[0]) - this.streamOrder(b[0]))) {
      if (!this.canSee(l.remote!, id) && !this.acceptsStream(l.remote!, id)) { if (l.heard.size < 5000) l.heard.set(id, [digest, ns]); continue }
      l.heard.delete(id)
      if (digest === this.digest(id)) {
        l.known.set(id, new Map([...this.vvOf(id)].map(([d, x]) => [d, x.seq])))
        // An always-on device never names a channel first, so without this the other side cannot tell that we are level.
        if (!mine.has(id)) l.send({ k: 'vv', s: id, v: this.plainVV(id) })
      } else l.send({ k: 'vv', s: id, v: this.plainVV(id), re: true })
      const st = new Map(Object.entries(ns ?? {}))
      l.stated.set(id, st)
      this.sendStatements(l, id)
    }
  }

  /** Looks again at streams we were offered before we knew we wanted them. */
  revisit() {
    for (const l of this.links) {
      if (!l.remote) continue
      const now = [...l.heard].filter(([id]) => this.canSee(l.remote!, id) || this.acceptsStream(l.remote!, id))
      if (now.length) this.gotStatus(l, Object.fromEntries(now))
    }
  }

  private gotVV(l: Link, stream: string, v: VV, reply: boolean) {
    if (!this.canSee(l.remote!, stream) && !this.acceptsStream(l.remote!, stream)) return
    l.known.set(stream, new Map(Object.entries(v).filter(([, n]) => Number.isSafeInteger(n))))
    if (reply) l.send({ k: 'vv', s: stream, v: this.plainVV(stream) })
    this.push(l, stream)
  }

  push(l: Link, stream: string) {
    if (!l.remote || !this.canSee(l.remote, stream) || !l.known.has(stream)) return
    l.dirty.add(stream)
    this.pump(l)
  }

  private async pump(l: Link) {
    if (l.pumping) return
    l.pumping = true
    try {
      while (l.dirty.size && !l.closed && !this.stopped) {
        const stream = [...l.dirty].sort((a, b) => this.streamOrder(a) - this.streamOrder(b))[0]
        const rows = this.missing(l, stream)
        if (!rows.length) { l.dirty.delete(stream); continue }
        const known = l.known.get(stream)!
        const bins: Bytes[] = []
        const have: number[] = []
        for (const r of rows) {
          bins.push(r.head, r.sig, r.body ?? new Uint8Array(0))
          have.push(r.body ? 1 : 0)
          known.set(r.dev, Math.max(known.get(r.dev) ?? 0, r.seq))
        }
        await l.send({ k: 'ev', s: stream, b: have, bins })
      }
    } catch (e) { if (!this.stopped) this.log('pump', e) } finally { l.pumping = false }
  }

  /** The next batch of events the other side lacks, in the order we stored them. */
  private missing(l: Link, stream: string): Row[] {
    const known = l.known.get(stream) ?? new Map<string, number>()
    let from = Infinity
    for (const [d, x] of this.vvOf(stream)) {
      const k = known.get(d) ?? 0
      if (k >= x.seq) continue
      const r = this.db.get('SELECT n FROM events WHERE stream=? AND dev=? AND seq=?', stream, d, k + 1)
      if (r && r.n < from) from = r.n
    }
    if (from === Infinity) return []
    const out: Row[] = []
    let bytes = 0
    const ahead = new Map(known)
    for (let at = from; ;) {
      const rows = this.db.all('SELECT n,dev,seq,head,sig,body FROM events WHERE stream=? AND n>=? ORDER BY n LIMIT ?', stream, at, CHUNK_EVENTS)
      for (const r of rows) {
        at = r.n + 1
        if (r.seq <= (ahead.get(r.dev) ?? 0)) continue
        out.push(r)
        ahead.set(r.dev, r.seq)
        bytes += r.head.length + r.sig.length + (r.body?.length ?? 0)
        if (out.length >= CHUNK_EVENTS || bytes > CHUNK_BYTES) return out
      }
      if (rows.length < CHUNK_EVENTS) return out
    }
  }

  private gotEvents(l: Link, f: Frame) {
    const stream = String(f.s)
    const r = l.remote!
    const open = this.canSee(r, stream) || this.acceptsStream(r, stream) || (r.kind === 'stranger' && (stream === 'control' || stream === 'mail'))
    if (!open) return
    const events: Event[] = []
    const bins = f.bins ?? []
    const known = l.known.get(stream) ?? new Map<string, number>()
    l.known.set(stream, known)
    for (let i = 0; i + 2 < bins.length; i += 3) {
      const e = readEvent(bins[i], bins[i + 1], f.b[i / 3] ? bins[i + 2] : null)
      if (e.stream !== stream || e.ws !== this.ws) throw new Error('event in the wrong place')
      known.set(e.dev, Math.max(known.get(e.dev) ?? 0, e.seq))
      events.push(e)
    }
    this.exclusive(() => this.ingest(events, l))
  }

  /** Checks and stores events. Anything that cannot be checked yet waits in limbo. */
  async ingest(events: Event[], l: Link | null): Promise<number> {
    let total = 0
    let todo = events
    // Control events can reveal the author of later ones, so go in rounds until nothing moves.
    for (let round = 0; todo.length && round < 200; round++) {
      const ready: Event[] = [], wait: Event[] = []
      const keys: string[] = []
      for (const e of todo) {
        const cur = this.vvOf(e.stream).get(e.dev)
        if (cur && e.seq <= cur.seq) { this.checkFork(e); this.limbo.delete(e.id); continue }
        const k = this.signerOf(e)
        if (k) { ready.push(e); keys.push(k) } else wait.push(e)
      }
      const ok = await Promise.all(ready.map((e, i) => verifyAsync(keys[i], signedBytes(e.head), e.sig)))
      if (this.stopped) return total
      const got = new Map<string, Event[]>()
      const now = this.clock.now()
      this.db.tx(() => {
        ready.forEach((e, i) => {
          if (!ok[i]) { this.log('bad signature', e.id); this.limbo.delete(e.id); return }
          if (!this.fits(e)) { wait.push(e); return }
          this.insert(e, now)
          this.limbo.delete(e.id)
          const g = got.get(e.stream); if (g) g.push(e); else got.set(e.stream, [e])
        })
      })
      let moved = 0
      for (const [stream, list] of [...got].sort((a, b) => this.streamOrder(a[0]) - this.streamOrder(b[0]))) {
        moved += list.length
        for (const e of list) this.clock.see(e.hlc)
        this.accepted(stream, list, l)
        this.spread(stream, l)
      }
      total += moved
      for (const e of wait) if (this.limbo.size < 50_000) this.limbo.set(e.id, e)
      this.onLimbo(wait)
      todo = moved || round === 0 ? [...this.limbo.values()] : []
      if (!moved && round > 0) break
      if (!moved && !this.limbo.size) break
    }
    return total
  }
  onLimbo(_e: Event[]) {}
  retryLimbo() { if (this.limbo.size) this.exclusive(() => this.ingest([...this.limbo.values()], null)) }

  private fits(e: Event): boolean {
    const cur = this.vvOf(e.stream).get(e.dev)
    if (e.seq !== (cur?.seq ?? 0) + 1 || e.prev !== (cur?.id ?? '')) return false
    return e.parents.every(p => this.db.get('SELECT 1 x FROM events WHERE id=?', p))
  }

  private checkFork(e: Event) {
    const r = this.db.get('SELECT id FROM events WHERE stream=? AND dev=? AND seq=?', e.stream, e.dev, e.seq)
    if (!r || r.id === e.id) return
    const k = this.signerOf(e)
    if (!k || !verify(k, signedBytes(e.head), e.sig)) return
    this.db.run('INSERT OR IGNORE INTO forks(stream,dev,seq,a,b) VALUES(?,?,?,?,?)', e.stream, e.dev, e.seq, r.id, e.id)
    this.onFork(e.stream, e.dev)
  }

  insert(e: Event, now: number) {
    this.db.run('INSERT INTO events(id,stream,dev,seq,hlc,key,head,sig,body,arrived) VALUES(?,?,?,?,?,?,?,?,?,?)',
      e.id, e.stream, e.dev, e.seq, e.hlc, e.key, e.head, e.sig, e.body, now)
    this.db.run('INSERT INTO vv(stream,dev,seq,id) VALUES(?,?,?,?) ON CONFLICT(stream,dev) DO UPDATE SET seq=excluded.seq,id=excluded.id', e.stream, e.dev, e.seq, e.id)
    for (const p of e.parents) this.db.run('DELETE FROM heads WHERE stream=? AND id=?', e.stream, p)
    this.db.run('INSERT OR IGNORE INTO heads(stream,id) VALUES(?,?)', e.stream, e.id)
    this.vvOf(e.stream).set(e.dev, { seq: e.seq, id: e.id })
  }
  headsOf(stream: string): string[] { return this.db.all('SELECT id FROM heads WHERE stream=? LIMIT 200', stream).map(r => r.id) }

  /** Passes new events on. Our own go out at once; others wait a moment, since they often arrive directly. */
  spread(stream: string, from: Link | null) {
    this.stateSoon(stream)
    const go = () => { for (const l of this.links) if (l !== from) this.push(l, stream) }
    if (from) this.after(150 + Math.random() * 350, go); else go()
  }

  // --- statements: who holds what -------------------------------------------

  stateSoon(stream: string) {
    if (this.stmtTimers.has(stream) || this.stopped) return
    this.stmtTimers.set(stream, setTimeout(() => {
      this.stmtTimers.delete(stream)
      if (!this.stopped) this.makeStatement(stream)
    }, 80))
  }

  mayState(): boolean { return true }

  private makeStatement(stream: string) {
    if (!this.mayState()) return
    const vv = this.plainVV(stream), files = this.fileList(stream)
    const last = this.ackOf(stream).get(this.me.id)
    if (last && JSON.stringify([last.vv, last.files]) === JSON.stringify([vv, files])) return
    const s: Statement = { dev: this.me.id, stream, n: (last?.n ?? 0) + 1, at: Date.now(), vv, files }
    const raw = utf8(JSON.stringify([1, this.ws, s.dev, s.stream, s.n, s.at, s.vv, s.files]))
    this.keepStatement(s, raw, sign(this.me, pack('muster/stmt/1', raw)))
    for (const l of this.links) this.sendStatements(l, stream)
  }

  parseStmt(raw: Bytes): Statement | null {
    try {
      const [v, ws, dev, stream, n, at, vv, files] = JSON.parse(text(raw))
      if (v !== 1 || ws !== this.ws || !Number.isSafeInteger(n) || typeof vv !== 'object' || !Array.isArray(files)) return null
      return { dev, stream, n, at, vv, files }
    } catch { return null }
  }

  private keepStatement(s: Statement, raw: Bytes, sig: Bytes) {
    this.db.run('INSERT INTO stmts(stream,dev,n,at,raw,sig) VALUES(?,?,?,?,?,?) ON CONFLICT(stream,dev) DO UPDATE SET n=excluded.n,at=excluded.at,raw=excluded.raw,sig=excluded.sig',
      s.stream, s.dev, s.n, s.at, raw, sig)
    this.ackOf(s.stream).set(s.dev, s)
    this.onStatement(s)
  }

  sendStatements(l: Link, stream: string) {
    if (!l.remote || !this.canSee(l.remote, stream)) return
    const st = l.stated.get(stream)
    if (!st) return
    const bins: Bytes[] = []
    for (const [d, s] of this.ackOf(stream)) {
      if ((st.get(d) ?? 0) >= s.n || d === l.remote.id) continue
      const r = this.db.get('SELECT raw,sig FROM stmts WHERE stream=? AND dev=?', stream, d)
      if (!r) continue
      bins.push(r.raw, r.sig)
      st.set(d, s.n)
    }
    if (bins.length) l.send({ k: 'sm', bins })
  }

  private gotStatements(l: Link, bins: Bytes[]) {
    const changed = new Set<string>()
    for (let i = 0; i + 1 < bins.length; i += 2) {
      const s = this.parseStmt(bins[i])
      if (!s || (!this.canSee(l.remote!, s.stream) && !this.acceptsStream(l.remote!, s.stream))) continue
      const seen = l.stated.get(s.stream)
      if (seen) seen.set(s.dev, Math.max(seen.get(s.dev) ?? 0, s.n))
      if ((this.ackOf(s.stream).get(s.dev)?.n ?? 0) >= s.n) continue
      const k = this.signerOfStatement(s.dev)
      if (!k || !verify(k, pack('muster/stmt/1', bins[i]), bins[i + 1])) continue
      this.keepStatement(s, bins[i], bins[i + 1])
      changed.add(s.stream)
      if (s.dev === l.remote!.id) {
        const known = l.known.get(s.stream)
        if (known) for (const [d, n] of Object.entries(s.vv)) known.set(d, Math.max(known.get(d) ?? 0, n))
      }
    }
    if (changed.size) this.after(400 + Math.random() * 600, () => { for (const o of this.links) if (o !== l) for (const s of changed) this.sendStatements(o, s) })
  }

  // --- blobs: encrypted file pieces, named by their hash ------------------------

  blobPath(id: string): string { return join(this.dir, 'blobs', id.slice(0, 2), id) }
  hasBlob(id: string): boolean { return !!this.db.get('SELECT 1 x FROM blobs WHERE id=?', id) }
  readBlob(id: string): Bytes | null {
    if (!/^[\w-]{43}$/.test(id) || !this.hasBlob(id)) return null
    try { return new Uint8Array(readFileSync(this.blobPath(id))) } catch { this.db.run('DELETE FROM blobs WHERE id=?', id); return null }
  }
  writeBlob(data: Bytes): string {
    const id = b64(sha256(data))
    if (this.hasBlob(id)) return id
    const p = this.blobPath(id)
    mkdirSync(join(p, '..'), { recursive: true })
    const tmp = p + '.' + b64(random(6))
    writeFileSync(tmp, data)
    renameSync(tmp, p)
    this.db.run('INSERT OR IGNORE INTO blobs(id,size,at) VALUES(?,?,?)', id, data.length, Date.now())
    return id
  }
  dropBlob(id: string) {
    this.db.run('DELETE FROM blobs WHERE id=?', id)
    const p = this.blobPath(id)
    if (/^[\w-]{43}$/.test(id) && existsSync(p)) try { unlinkSync(p) } catch { /* in use: harmless, it is encrypted */ }
  }

  private gotWant(l: Link, f: Frame) {
    if (l.remote!.kind !== 'member' && l.remote!.kind !== 'keeper') return
    const ids = (f.ids as string[]).slice(0, 64)
    const no = ids.filter(id => !this.hasBlob(id))
    if (no.length) l.send({ k: 'nope', ids: no })
    for (const id of ids) {
      if (no.includes(id)) continue
      const b = this.readBlob(id)
      if (b) l.send({ k: 'blob', id, bins: [b] }, true); else l.send({ k: 'nope', ids: [id] })
    }
  }
  private gotBlob(l: Link, id: string, data: Bytes) {
    const t = l.blobWait.get(id)
    if (t === undefined) return
    clearTimeout(t)
    l.blobWait.delete(id)
    if (!data || b64(sha256(data)) !== id) return this.onBlobMissing(l, id)
    if (!this.mayStore(l.remote!, data.length)) return
    this.writeBlob(data)
    this.onBlob(l, id)
  }
  private gotNope(l: Link, ids: string[]) {
    for (const id of ids) {
      const t = l.blobWait.get(id)
      if (t === undefined) continue
      clearTimeout(t)
      l.blobWait.delete(id)
      this.onBlobMissing(l, id)
    }
  }
  wantBlobs(l: Link, ids: string[]) {
    for (const id of ids) l.blobWait.set(id, setTimeout(() => { l.blobWait.delete(id); if (!this.stopped) this.onBlobMissing(l, id) }, 20_000))
    l.send({ k: 'want', ids })
  }
  onBlob(_l: Link, _id: string) {}
  onBlobMissing(_l: Link, _id: string) {}

  linkInfo(l: Link): Path { return l.conn.path() }
}
