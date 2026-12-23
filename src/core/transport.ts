/** What the sync engine needs from a network. Two versions: iroh for real use, and memory for simulations. */
import { decodeFrame, encodeFrame, MAX_FRAME, type Frame } from './frame.ts'
import { b64, random, type Bytes } from './bytes.ts'
import { hkdf } from './crypto.ts'

export interface Addr { relay: string; direct: string[] }
export interface Path { kind: 'direct' | 'lan' | 'relay'; rtt: number }

export interface Conn {
  /** The other side's network id, proven by the transport's own handshake. */
  remote: string
  outgoing: boolean
  /** Frames arrive in order, unless sent with `aside`, which uses a stream of its own. */
  send(f: Frame, aside?: boolean): Promise<void>
  sendDatagram(b: Bytes): void
  maxDatagram(): number
  path(): Path
  close(reason?: string): void
  onFrame: (f: Frame) => void
  onDatagram: (b: Bytes) => void
  onClose: (reason: string) => void
}

export interface Transport {
  id: string
  addr(): Addr
  connect(node: string, addr?: Addr): Promise<Conn>
  onConn: (c: Conn) => void
  close(): Promise<void>
}

export type NetMode = { relays: 'default' | 'off' | string[]; port?: number }

// --- iroh ---------------------------------------------------------------

const ALPN = new TextEncoder().encode('muster/1')
type Iroh = typeof import('@number0/iroh')
let irohLib: Promise<Iroh> | undefined
const iroh = (): Promise<Iroh> => (irohLib ??= import('@number0/iroh').then((m: any) => m.Endpoint ? m : m.default))

const isPrivate = (ip: string): boolean =>
  /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1|\[?f[cd]|\[?fe80)/i.test(ip)

export async function irohTransport(secret: Bytes, mode: NetMode): Promise<Transport> {
  const I = await iroh()
  // The same port every time, worked out from the device's own secret, so addresses others saved keep working.
  const h = hkdf(secret, 'muster/port/1'), usual = 20_000 + ((h[0] << 16) | (h[1] << 8) | h[2]) % 28_000
  const open = (port: number) => {
    const b = I.Endpoint.builder()
    if (mode.relays === 'off') { b.applyMinimal(); b.relayMode(I.RelayMode.disabled()) }
    else { b.applyN0(); if (Array.isArray(mode.relays)) b.relayMode(I.RelayMode.customFromUrls(mode.relays)) }
    b.secretKey(secret)
    b.alpns([ALPN])
    if (port) b.bindAddr('0.0.0.0:' + port)
    return b.bind()
  }
  const ep = mode.port ? await open(mode.port) : await open(usual).catch(() => open(0))
  let closed = false

  const wrap = async (c: InstanceType<Iroh['Connection']>, outgoing: boolean): Promise<Conn> => {
    const bi = outgoing ? await c.openBi() : await c.acceptBi()
    let dead = false
    let queue: Promise<unknown> = Promise.resolve()
    const conn: Conn = {
      remote: c.remoteId().toString(), outgoing,
      onFrame() {}, onDatagram() {}, onClose() {},
      async send(f, aside) {
        const data = encodeFrame(f)
        if (aside) {
          const s = await c.openUni()
          await s.writeAll(data)
          await s.finish()
          return
        }
        const p = queue.then(() => bi.send.writeAll(data))
        queue = p.catch(() => {})
        await p
      },
      sendDatagram(d) { try { c.sendDatagram(d) } catch { /* full or closed: datagrams may be lost */ } },
      maxDatagram: () => c.maxDatagramSize() ?? 0,
      path() {
        const ps = c.paths()
        const p = ps.find(x => x.isSelected) ?? ps[0]
        const kind = !p ? 'direct' : p.isRelay ? 'relay' : isPrivate(p.remoteAddr) ? 'lan' : 'direct'
        return { kind, rtt: Math.round(p?.rttMs ?? c.rtt() ?? 0) }
      },
      close(reason = 'bye') { try { c.close(0n, new TextEncoder().encode(reason)) } catch { /* already closed */ } },
    }
    const end = (why: string) => { if (!dead) { dead = true; conn.onClose(why) } }
    const readFrame = async (r: InstanceType<Iroh['RecvStream']>) => {
      const h = await r.readExact(4)
      const n = new DataView(h.buffer, h.byteOffset).getUint32(0)
      if (n > MAX_FRAME) throw new Error('frame too big')
      return decodeFrame(await r.readExact(n))
    }
    // An incoming bi stream only shows up once the opener writes, so both sides greet with an empty frame.
    if (outgoing) await conn.send({ k: 'open' })
    ;(async () => { for (;;) { const f = await readFrame(bi.recv); if (f.k !== 'open') conn.onFrame(f) } })()
      .catch(e => { conn.close('stream ended'); end(String(e?.message ?? e)) })
    ;(async () => {
      for (;;) {
        const u = await c.acceptUni()
        readFrame(u).then(f => conn.onFrame(f)).catch(() => {})
      }
    })().catch(() => {})
    ;(async () => { for (;;) conn.onDatagram(await c.readDatagram()) })().catch(() => {})
    c.closed().then(end, () => end('closed'))
    return conn
  }

  const t: Transport = {
    id: ep.id().toString(),
    addr() {
      const a = ep.addr()
      return { relay: a.relayUrl() ?? '', direct: a.directAddresses() }
    },
    async connect(node, addr) {
      const a = new I.EndpointAddr(I.EndpointId.fromString(node), addr?.relay || null, addr?.direct ?? [])
      const c = await ep.connect(a, ALPN)
      return wrap(c, true)
    },
    onConn() {},
    async close() { closed = true; await ep.close() },
  }
  ;(async () => {
    while (!closed) {
      const inc = await ep.acceptNext()
      if (!inc) break
      inc.accept().then(a => a.connect()).then(c => wrap(c, false)).then(c => t.onConn(c)).catch(() => {})
    }
  })().catch(() => {})
  return t
}

// --- memory ---------------------------------------------------------------

/** A network inside one process, with cuts and delays, for tests that need many peers quickly. */
export class MemoryNet {
  nodes = new Map<string, MemoryTransport>()
  blocked = new Set<string>()
  delay = 0
  conns = new Set<{ a: string; b: string; close: () => void }>()

  join(id = b64(random(16))): Transport {
    const t = new MemoryTransport(this, id)
    this.nodes.set(id, t)
    return t
  }
  private key = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a)
  /** Stops two nodes from talking, or allows it again. */
  block(a: string, b: string, on = true) {
    if (on) this.blocked.add(this.key(a, b)); else this.blocked.delete(this.key(a, b))
    if (on) for (const c of [...this.conns]) if (this.key(c.a, c.b) === this.key(a, b)) c.close()
  }
  isBlocked(a: string, b: string) { return this.blocked.has(this.key(a, b)) }
}

class MemoryTransport implements Transport {
  net: MemoryNet
  id: string
  onConn: (c: Conn) => void = () => {}
  open = new Set<Conn>()
  constructor(net: MemoryNet, id: string) { this.net = net; this.id = id }
  addr(): Addr { return { relay: '', direct: ['memory'] } }
  async connect(node: string): Promise<Conn> {
    const other = this.net.nodes.get(node)
    if (!other || this.net.isBlocked(this.id, node)) throw new Error('unreachable')
    const mk = (remote: string, outgoing: boolean): Conn => ({
      remote, outgoing, onFrame() {}, onDatagram() {}, onClose() {}, async send() {}, sendDatagram() {},
      maxDatagram: () => 1200, path: () => ({ kind: 'lan', rtt: 0 }), close() {},
    })
    const a = mk(node, true), b = mk(this.id, false)
    let dead = false
    const close = (why = 'bye') => {
      if (dead) return
      dead = true
      this.net.conns.delete(rec)
      this.open.delete(a); other.open.delete(b)
      setImmediate(() => { a.onClose(why); b.onClose(why) })
    }
    const rec = { a: this.id, b: node, close }
    const link = (to: Conn) => async (f: Frame) => {
      if (dead) throw new Error('closed')
      const data = encodeFrame(f).slice(4)
      const go = () => { if (!dead) to.onFrame(decodeFrame(data)) }
      if (this.net.delay) setTimeout(go, this.net.delay); else setImmediate(go)
    }
    a.send = link(b); b.send = link(a)
    a.sendDatagram = d => setImmediate(() => !dead && b.onDatagram(d))
    b.sendDatagram = d => setImmediate(() => !dead && a.onDatagram(d))
    a.close = b.close = close
    this.net.conns.add(rec)
    this.open.add(a); other.open.add(b)
    setImmediate(() => other.onConn(b))
    return a
  }
  async close() {
    this.net.nodes.delete(this.id)
    for (const c of [...this.open]) c.close('shut down')
  }
}
