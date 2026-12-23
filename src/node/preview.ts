/**
 * Link previews. The sender's device reads the page once and puts the result in the message,
 * so nobody else contacts the site. Addresses inside private networks are refused, including
 * after a redirect, so a pasted link cannot be used to look around someone's office.
 */
import { lookup } from 'node:dns/promises'
import { request as http, type IncomingMessage } from 'node:http'
import { request as https } from 'node:https'
import { BlockList, isIP } from 'node:net'

const blocked = new BlockList()
for (const [net, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(net, n, 'ipv4')
// Only 2000::/3 is the public internet. These parts of it are tunnels, which can lead back inside, and examples.
const world = new BlockList()
world.addSubnet('2000::', 3, 'ipv6')
for (const [net, n] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) blocked.addSubnet(net, n, 'ipv6')

export function isPublic(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return !blocked.check(ip, 'ipv4')
  return v === 6 && world.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6')
}

async function get(url: string, max: number, accept: string, hops = 4): Promise<{ url: URL; type: string; body: Buffer }> {
  const u = new URL(url)
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('not a web address')
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('unusual port')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const all = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true })
  if (!all.length || !all.every(a => isPublic(a.address))) throw new Error('private address')
  const to = all[0]
  const res = await new Promise<IncomingMessage>((ok, no) => {
    // Connect to the address we checked, not to whatever a second lookup would say.
    const pinned = (_h: string, o: any, cb: any) => (o?.all ? cb(null, [to]) : cb(null, to.address, to.family))
    const r = (u.protocol === 'https:' ? https : http)(u, { lookup: pinned, timeout: 5000, headers: { accept, 'user-agent': 'Mozilla/5.0 (compatible; link preview)', 'accept-language': 'en' } }, ok)
    r.on('timeout', () => r.destroy(new Error('too slow')))
    r.on('error', no)
    r.end()
  })
  const status = res.statusCode ?? 0
  if (status >= 300 && status < 400 && res.headers.location && hops > 0) { res.destroy(); return get(new URL(res.headers.location, u).href, max, accept, hops - 1) }
  if (status !== 200) { res.destroy(); throw new Error('status ' + status) }
  const parts: Buffer[] = []
  let n = 0
  const stop = setTimeout(() => res.destroy(), 8000)
  try { for await (const c of res) { parts.push(c); if ((n += c.length) > max) break } } finally { clearTimeout(stop); res.destroy() }
  return { url: u, type: String(res.headers['content-type'] ?? ''), body: Buffer.concat(parts).subarray(0, max) }
}

const names: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' }
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => { try { return d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : names[n.toLowerCase()] ?? m } catch { return '' } }).replace(/\s+/g, ' ').trim()

export function readPage(html: string, base: URL): { site: string; title: string; text: string; image: string } {
  const head = html.slice(0, 400_000)
  const meta = new Map<string, string>()
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const at = (n: string) => { const m = new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? m[1] ?? m[2] ?? m[3] : '' }
    const k = (at('property') || at('name')).toLowerCase()
    if (k && !meta.has(k)) meta.set(k, decode(at('content')))
  }
  const title = meta.get('og:title') || meta.get('twitter:title') || decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? '')
  let image = meta.get('og:image') || meta.get('twitter:image') || ''
  try { image = image ? new URL(image, base).href : '' } catch { image = '' }
  return { site: meta.get('og:site_name') || base.hostname.replace(/^www\./, ''), title, text: meta.get('og:description') || meta.get('description') || '', image }
}

export async function preview(url: string) {
  const p = await get(url, 600_000, 'text/html,*/*;q=0.5')
  if (!/html/i.test(p.type)) throw new Error('not a page')
  const r = readPage(p.body.toString('utf8'), p.url)
  if (!r.title) throw new Error('nothing to show')
  let img = ''
  if (r.image) try {
    const i = await get(r.image, 3_000_000, 'image/*')
    const type = /^image\/(png|jpeg|webp|gif)/i.exec(i.type)?.[0]
    if (type) img = `data:${type};base64,${i.body.toString('base64')}`
  } catch { /* a preview without a picture is fine */ }
  return { url, site: r.site.slice(0, 100), title: r.title.slice(0, 200), text: r.text.slice(0, 300), img }
}
