/**
 * Carries calls through the same connection as messages.
 *
 * Browsers find each other for calls with outside servers (STUN and TURN). Muster does not use any.
 * Instead, each side gives its own WebRTC engine a local address that this module listens on, and
 * packets hop over the already encrypted peer connection. If chat works between two people, calls do too.
 * WebRTC still encrypts the media itself, end to end.
 */
import { createSocket, type Socket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { concat, type Bytes } from './bytes.ts'
import type { Link } from './replica.ts'
import type { Workspace } from './workspace.ts'

interface Tunnel { dev: string; sock: Socket; port: number; to: { address: string; port: number } | null; id: number; parts: Map<number, { at: number; a?: Bytes; b?: Bytes }> }

export class Tunnels {
  w: Workspace
  open = new Map<string, Tunnel>()
  private seq = 0
  /** Packets that came before our end was ready. Without them a first call waits seconds for WebRTC to try again. */
  private early = new Map<string, { at: number; d: Bytes }[]>()
  constructor(w: Workspace) { this.w = w }

  private linkTo(dev: string) { return [...this.w.links].find(l => l.remote?.kind === 'member' && l.remote.id === dev) }

  /** Returns the addresses to hand to WebRTC as the other person's. */
  async start(dev: string): Promise<{ ips: string[]; port: number }> {
    let t = this.open.get(dev)
    if (!t) {
      const sock = createSocket('udp4')
      t = { dev, sock, port: 0, to: null, id: 0, parts: new Map() }
      this.open.set(dev, t)
      const tun = t
      sock.on('message', (m, from) => {
        if (!localAddress(from.address)) return
        const first = !tun.to
        tun.to = from
        if (first) this.flush(tun)
        this.toPeer(dev, new Uint8Array(m))
      })
      sock.on('error', () => this.close(dev))
      await new Promise<void>(done => sock.bind(0, '0.0.0.0', done))
      try { sock.setSendBufferSize(1 << 20); sock.setRecvBufferSize(1 << 20) } catch { /* default size is fine */ }
      t.port = sock.address().port
    }
    const ips = Object.values(networkInterfaces()).flatMap(l => l ?? []).filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address)
    return { ips: ips.length ? ips.slice(0, 4) : ['127.0.0.1'], port: t.port }
  }

  // Byte 0 is the kind: 1 whole packet, 2 first half, 3 second half. Halves carry a two-byte number.
  private toPeer(dev: string, m: Bytes) {
    const l = this.linkTo(dev)
    if (!l) return
    const max = l.conn.maxDatagram()
    if (m.length + 1 <= max) return l.conn.sendDatagram(concat(new Uint8Array([1]), m))
    const half = Math.ceil(m.length / 2), n = this.seq = (this.seq + 1) & 0xffff
    if (half + 3 > max) return
    l.conn.sendDatagram(concat(new Uint8Array([2, n >> 8, n & 255]), m.subarray(0, half)))
    l.conn.sendDatagram(concat(new Uint8Array([3, n >> 8, n & 255]), m.subarray(half)))
  }

  fromPeer(l: Link, d: Bytes) {
    const id = l.remote!.id, t = this.open.get(id)
    if (d.length < 2) return
    if (!t?.to) {
      const q = this.early.get(id) ?? []
      q.push({ at: Date.now(), d: d.slice() })
      this.early.set(id, q.slice(-40))
      return
    }
    this.take(t, d)
  }
  private flush(t: Tunnel) {
    const q = this.early.get(t.dev) ?? [], now = Date.now()
    this.early.delete(t.dev)
    for (const x of q) if (now - x.at < 5000) this.take(t, x.d)
  }
  private take(t: Tunnel, d: Bytes) {
    if (d[0] === 1) return this.deliver(t, d.subarray(1))
    if (d[0] !== 2 && d[0] !== 3) return
    const n = (d[1] << 8) | d[2], now = Date.now()
    const p = t.parts.get(n) ?? { at: now }
    if (d[0] === 2) p.a = d.subarray(3); else p.b = d.subarray(3)
    if (p.a && p.b) { t.parts.delete(n); return this.deliver(t, concat(p.a, p.b)) }
    t.parts.set(n, p)
    if (t.parts.size > 200) for (const [k, v] of t.parts) if (now - v.at > 1000) t.parts.delete(k)
  }
  private deliver(t: Tunnel, m: Bytes) { if (t.to) t.sock.send(m, t.to.port, t.to.address, () => {}) }

  close(dev: string) {
    const t = this.open.get(dev)
    if (!t) return
    this.open.delete(dev)
    try { t.sock.close() } catch { /* already closed */ }
  }
  closeAll() { for (const d of [...this.open.keys()]) this.close(d) }
  stop() { this.closeAll() }
}

/** Asking for the list takes about 15 ms on Windows, far too long to do for each packet of a call. */
let mine = new Set<string>(), asked = 0
function localAddress(ip: string): boolean {
  if (mine.has(ip)) return true
  if (Date.now() - asked < 2000) return false
  asked = Date.now()
  mine = new Set(['127.0.0.1', ...Object.values(networkInterfaces()).flatMap(l => l ?? []).map(i => i.address)])
  return mine.has(ip)
}
