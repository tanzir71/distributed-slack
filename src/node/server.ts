/**
 * Serves the interface to one browser window on this computer.
 *
 * It listens on 127.0.0.1 only. Other programs and websites on the same computer could still try to
 * reach it, so every request needs a secret cookie, the right Host, and (for anything that changes
 * something) the right Origin.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { timingSafeEqual } from 'node:crypto'
import { extname, join, normalize } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import { randomId } from '../core/bytes.ts'
import { hubApi, spaceApi } from './api.ts'
import { exportAll } from './export.ts'
import type { Hub } from './hub.ts'
import { importSlack } from './slack.ts'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg' }
/** File types that are safe to show inside the app. Everything else downloads. */
const INLINE = /^(image\/(png|jpeg|gif|webp|avif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf|text\/plain)$/

export interface Served { url: string; origin: string; close(): Promise<void> }

export async function serve(hub: Hub, a: { ui: string; port?: number; token?: string }): Promise<Served> {
  const token = a.token ?? randomId(24)
  let origin = '', host = '', cookie = ''
  const csp = () => `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src 'self' ${origin.replace('http', 'ws')}; frame-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  const same = (x: string) => x.length === token.length && timingSafeEqual(Buffer.from(x), Buffer.from(token))
  const known = (r: IncomingMessage) => r.headers.host === host && (r.headers.cookie ?? '').split(/;\s*/).some(c => c.startsWith(cookie + '=') && same(c.slice(cookie.length + 1)))
  const end = (res: ServerResponse, code: number, text = '') => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text) }

  const http = createServer((req, res) => {
    handle(req, res).catch(e => { hub.opts.log?.('request', req.url, e); if (!res.headersSent) end(res, 400, (e as Error).message); else res.destroy() })
  })

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('cross-origin-resource-policy', 'same-origin')
    if (req.headers.host !== host) return end(res, 421)
    const u = new URL(req.url ?? '/', origin)
    if (u.pathname === '/open') {
      if (!same(u.searchParams.get('t') ?? '')) return end(res, 403, 'This link is out of date. Open Muster again.')
      res.writeHead(302, { 'set-cookie': `${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/`, location: '/' + (u.searchParams.get('go') ? '#' + u.searchParams.get('go') : '') })
      return void res.end()
    }
    if (!known(req)) return end(res, 403, 'Open Muster from its own window, or with the address it printed.')
    if (req.method === 'POST') {
      if (req.headers.origin !== origin) return end(res, 403)
      if (u.pathname === '/upload') return upload(req, res, u)
      if (u.pathname === '/import') return slack(req, res, u)
      return end(res, 404)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(res, 405)
    const parts = u.pathname.split('/')
    if (parts[1] === 'file') return file(req, res, parts[2], parts[3], u.searchParams.has('dl'))
    if (parts[1] === 'export') {
      const w = hub.space(parts[2])
      res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': disposition(true, `${w.state.name || 'Workspace'} export.zip`) })
      return exportAll(w, res)
    }
    let p = join(a.ui, normalize(decodeURIComponent(u.pathname)).replace(/^([/\\]|\.\.)+/, ''))
    if (!p.startsWith(a.ui)) return end(res, 404)
    if (!existsSync(p) || statSync(p).isDirectory()) p = join(a.ui, 'index.html')
    res.writeHead(200, {
      'content-type': TYPES[extname(p)] ?? 'application/octet-stream', 'content-security-policy': csp(),
      'cache-control': u.pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-store',
      'permissions-policy': 'camera=(self), microphone=(self), display-capture=(self), geolocation=()',
    })
    createReadStream(p).pipe(res)
  }

  const disposition = (dl: boolean, name: string) => `${dl ? 'attachment' : 'inline'}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`

  async function upload(req: IncomingMessage, res: ServerResponse, u: URL) {
    const w = hub.space(u.searchParams.get('ws') ?? '')
    const f = await w.files.add({ name: u.searchParams.get('name') || 'file', mime: u.searchParams.get('mime') || 'application/octet-stream' }, req)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(f))
  }
  async function slack(req: IncomingMessage, res: ServerResponse, u: URL) {
    const w = hub.space(u.searchParams.get('ws') ?? '')
    const parts: Buffer[] = []
    let n = 0
    for await (const c of req) { parts.push(c); if ((n += c.length) > 1 << 30) throw new Error('That export is larger than 1 GB.') }
    const r = await importSlack(w, Buffer.concat(parts), (done, of) => push({ e: 'import', ws: u.searchParams.get('ws'), done, of }))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(r))
  }

  async function file(req: IncomingMessage, res: ServerResponse, ws: string, id: string, dl: boolean) {
    const w = hub.space(ws), r = w.files.row(id)
    if (!r || r.have !== 2) return end(res, 404, 'That file is not on this device yet.')
    const size = r.size as number, mime = String(r.mime).toLowerCase().split(';')[0].trim()
    const inline = !dl && INLINE.test(mime)
    let from = 0, to = size - 1, code = 200
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    if (range && size && (range[1] || range[2])) {
      if (range[1]) { from = +range[1]; if (range[2]) to = Math.min(+range[2], to) } else from = Math.max(0, size - +range[2])
      if (from > to) { res.setHeader('content-range', `bytes */${size}`); return end(res, 416) }
      code = 206
      res.setHeader('content-range', `bytes ${from}-${to}/${size}`)
    }
    res.writeHead(code, {
      'content-type': inline ? (mime === 'text/plain' ? 'text/plain; charset=utf-8' : mime) : 'application/octet-stream', 'content-length': size ? to - from + 1 : 0, 'accept-ranges': 'bytes',
      'content-disposition': disposition(!inline, r.name), 'cache-control': 'private, max-age=3600',
      // A PDF needs the browser's own viewer, which a sandbox would block.
      'content-security-policy': mime === 'application/pdf' && inline ? `default-src 'none'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'` : `sandbox; default-src 'none'; img-src 'self'; media-src 'self'; frame-ancestors 'self'`,
    })
    if (req.method === 'HEAD' || !size) return void res.end()
    for await (const p of w.files.read(id, from, to)) {
      if (res.destroyed) return
      if (!res.write(p)) await new Promise<void>(ok => { res.once('drain', ok); res.once('close', ok) })
    }
    res.end()
  }

  // --- the live connection ---------------------------------------------------------

  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 << 20 })
  const open = new Set<WebSocket>()
  /** Which window is in which call. */
  const calls = new Map<WebSocket, { ws: string; conv: string }>()
  /** A window that closed or crashed leaves its call. The page connects again after a second, so a hiccup does not count. */
  const gone = (s: WebSocket) => {
    open.delete(s)
    const c = calls.get(s)
    calls.delete(s)
    if (c) setTimeout(() => { if (![...calls.values()].some(x => x.ws === c.ws)) try { hub.space(c.ws).huddle(c.conv, false) } catch { /* the workspace or channel is gone too */ } }, 3000).unref()
  }
  http.on('upgrade', (req, sock, head) => {
    if (req.url !== '/live' || !known(req) || req.headers.origin !== origin) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return void sock.destroy() }
    wss.handleUpgrade(req, sock, head, s => {
      open.add(s)
      s.on('close', () => gone(s))
      s.on('error', () => {})
      s.on('message', async raw => {
        let id = 0
        try {
          const m = JSON.parse(String(raw)) as { id: number; m: string; ws?: string; a?: any }
          id = m.id
          let v: unknown
          if (m.ws) {
            if (!Object.hasOwn(spaceApi, m.m)) throw new Error('Unknown request ' + m.m)
            v = await (spaceApi as any)[m.m](hub.space(m.ws), m.a ?? {})
            if (m.m === 'huddle') { if (m.a?.on) calls.set(s, { ws: m.ws, conv: String(m.a.conv) }); else calls.delete(s) }
          } else {
            if (!Object.hasOwn(hubApi, m.m)) throw new Error('Unknown request ' + m.m)
            v = await (hubApi as any)[m.m](hub, m.a ?? {})
          }
          s.send(JSON.stringify({ id, v }))
        } catch (e) { hub.opts.log?.('api', e); s.send(JSON.stringify({ id, err: (e as Error).message })) }
      })
    })
  })
  const push = (m: unknown) => { const t = JSON.stringify(m); for (const s of open) if (s.bufferedAmount < 8 << 20) s.send(t) }
  hub.on('push', push)

  await new Promise<void>((ok, no) => { http.once('error', no); http.listen(a.port ?? 0, '127.0.0.1', ok) })
  const port = (http.address() as { port: number }).port
  host = '127.0.0.1:' + port
  origin = 'http://' + host
  cookie = 'muster_' + port
  return {
    origin, url: `${origin}/open?t=${token}`,
    async close() { hub.off('push', push); for (const s of open) s.terminate(); http.closeAllConnections(); await new Promise(ok => http.close(ok)) },
  }
}
