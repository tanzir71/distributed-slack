/**
 * Finds teammates on the same local network, with no internet.
 *
 * Announcements are encrypted and tagged with a key only members have, and the tag changes every
 * hour. Someone listening learns that a device sent something, but not which workspace it belongs to.
 */
import { createSocket, type Socket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { concat, equal, text, utf8, type Bytes } from './bytes.ts'
import { decrypt, encrypt, hkdf, hmac } from './crypto.ts'

const GROUP = '239.255.77.85'
const PORT = 47885

export class Lan {
  sock: Socket | null = null
  timer: NodeJS.Timeout | undefined
  key: Bytes
  me: () => { node: string; direct: string[] }
  found: (node: string, direct: string[]) => void

  constructor(disc: Bytes, me: () => { node: string; direct: string[] }, found: (node: string, direct: string[]) => void) {
    this.key = hkdf(disc, 'muster/lan/1')
    this.me = me
    this.found = found
  }

  private tag = (hour: number) => hmac(this.key, 'tag', hour).subarray(0, 8)

  start() {
    const s = createSocket({ type: 'udp4', reuseAddr: true })
    this.sock = s
    s.on('error', () => this.stop())
    s.on('message', (m, from) => {
      if (m.length < 40 || m.length > 1400) return
      const hour = Math.floor(Date.now() / 3_600_000)
      const t = new Uint8Array(m.subarray(0, 8))
      if (![hour, hour - 1, hour + 1].some(h => equal(t, this.tag(h)))) return
      try {
        const d = JSON.parse(text(decrypt(this.key, new Uint8Array(m.subarray(8)), t)))
        if (d.n === this.me().node || !Array.isArray(d.p)) return
        const at = [from.address, ...(Array.isArray(d.a) ? d.a : [])].slice(0, 6)
        this.found(String(d.n), at.flatMap(ip => d.p.map((p: number) => `${ip}:${p}`)))
      } catch { /* not ours */ }
    })
    s.bind(PORT, () => {
      try { s.setMulticastTTL(1); s.setMulticastLoopback(true) } catch { /* keep going */ }
      for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) {
        if (i.family === 'IPv4' && !i.internal) try { s.addMembership(GROUP, i.address) } catch { /* no multicast there */ }
      }
      this.announce()
      this.timer = setInterval(() => this.announce(), 15_000)
      this.timer.unref?.()
    })
    s.unref()
  }

  announce() {
    if (!this.sock) return
    const me = this.me()
    const v4 = me.direct.filter(a => !a.startsWith('['))
    const ports = [...new Set(v4.map(a => Number(a.split(':').pop())))].slice(0, 3)
    const ips = [...new Set(v4.map(a => a.slice(0, a.lastIndexOf(':'))))].slice(0, 5)
    const tag = this.tag(Math.floor(Date.now() / 3_600_000))
    const msg = concat(tag, encrypt(this.key, utf8(JSON.stringify({ n: me.node, p: ports, a: ips })), tag))
    // One short-lived socket per interface, so each announcement really leaves through that interface.
    for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal) continue
      const out = createSocket('udp4')
      const done = () => { try { out.close() } catch { /* already closed */ } }
      out.on('error', done)
      out.bind(0, i.address, () => {
        try { out.setMulticastTTL(1); out.setMulticastLoopback(true); out.setMulticastInterface(i.address); out.send(msg, PORT, GROUP, done) } catch { done() }
      })
    }
  }

  stop() {
    clearInterval(this.timer)
    try { this.sock?.close() } catch { /* already closed */ }
    this.sock = null
  }
}
