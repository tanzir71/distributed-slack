/** The interface's local server: other programs and websites on the same computer must not get in. */
import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { MemoryNet } from '../src/core/transport.ts'
import { b64, random } from '../src/core/bytes.ts'
import { Hub } from '../src/node/hub.ts'
import { isPublic, preview, readPage } from '../src/node/preview.ts'
import { serve, type Served } from '../src/node/server.ts'
import { chan, open, root, until, wait } from './sim.ts'

let hub: Hub, s: Served, id = '', cookie = '', port = 0
const net = new MemoryNet()
interface Reply { status: number; headers: Record<string, any>; body: string }
const call = (path: string, a: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}) => new Promise<Reply>((ok, no) => {
  // Not fetch, which would tidy the path and refuse to change Host.
  const r = request({ host: '127.0.0.1', port, path, method: a.method ?? 'GET', headers: { host: '127.0.0.1:' + port, ...a.headers } }, res => {
    const parts: Buffer[] = []
    res.on('data', c => parts.push(c)).on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts).toString() })).on('error', no)
  })
  r.on('error', no)
  r.end(a.body)
})

before(async () => {
  const ui = join(root, 'ui')
  mkdirSync(join(ui, 'assets'), { recursive: true })
  writeFileSync(join(ui, 'index.html'), '<title>the app</title>')
  writeFileSync(join(root, 'secret.txt'), 'outside the folder')
  hub = await Hub.open(join(root, 'hub'), { net: async () => net.join(b64(random(16))) })
  hub.save({ lan: false })
  id = await hub.create({ name: 'Tidewater', person: 'Maya', device: 'laptop' })
  s = await serve(hub, { ui })
  open.add({ stop: async () => { await s.close(); await hub.close() } })
  port = Number(new URL(s.origin).port)
  const r = await call(new URL(s.url).pathname + new URL(s.url).search)
  assert.equal(r.status, 302)
  assert.match(r.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/)
  cookie = r.headers['set-cookie'][0].split(';')[0]
})

test('nothing is served without the secret', async () => {
  for (const path of ['/', '/index.html', `/export/${id}`, `/file/${id}/x`]) assert.equal((await call(path)).status, 403, path)
  assert.equal((await call('/open?t=wrong')).status, 403)
  assert.equal((await call('/', { headers: { cookie: cookie.slice(0, -1) + '!' } })).status, 403)
  assert.equal((await call('/', { headers: { cookie } })).body, '<title>the app</title>')
})
test('a website that points its own name at this computer is refused', async () => {
  assert.equal((await call('/', { headers: { cookie, host: 'evil.example:' + port } })).status, 421)
  assert.equal((await call(new URL(s.url).pathname + new URL(s.url).search, { headers: { host: 'evil.example' } })).status, 421)
})
test('only the app itself can change things', async () => {
  const path = `/upload?ws=${id}&name=a.txt&mime=text/plain`
  for (const origin of ['', 'null', 'https://evil.example', 'http://127.0.0.1:1']) assert.equal((await call(path, { method: 'POST', body: 'x', headers: { cookie, ...(origin ? { origin } : {}) } })).status, 403, origin)
  assert.equal((await call(path, { method: 'POST', body: 'x', headers: { cookie, origin: s.origin } })).status, 200)
  assert.equal((await call('/', { method: 'DELETE', headers: { cookie, origin: s.origin } })).status, 405)
})
test('the live connection has the same guards', async () => {
  const dial = (headers: Record<string, string>, origin?: string) => new Promise<string>(ok => {
    const w = new WebSocket(s.origin.replace('http', 'ws') + '/live', { headers, origin })
    w.on('open', () => { w.close(); ok('open') }).on('error', () => ok('refused'))
  })
  assert.equal(await dial({ cookie }, s.origin), 'open')
  assert.equal(await dial({ cookie }, 'https://evil.example'), 'refused')
  assert.equal(await dial({ cookie }), 'refused')
  assert.equal(await dial({}, s.origin), 'refused')
})
test('the live connection answers only the requests it knows', async () => {
  const w = new WebSocket(s.origin.replace('http', 'ws') + '/live', { headers: { cookie }, origin: s.origin })
  await new Promise(ok => w.once('open', ok))
  const ask = (m: object) => new Promise<any>(ok => { const f = (d: Buffer) => { const r = JSON.parse(String(d)); if ('id' in r) { w.off('message', f); ok(r) } }; w.on('message', f); w.send(JSON.stringify(m)) })
  for (const m of ['constructor', '__proto__', 'toString', 'nope']) for (const ws of [undefined, id]) assert.match((await ask({ id: 1, m, ws })).err, /Unknown request/, m)
  assert.match((await ask({ id: 2, m: 'summary', ws: 'other' })).err, /not on this device/)
  assert.equal((await ask({ id: 3, m: 'hub' })).v.spaces.length, 1)
  w.close()
})
test('a window that dies in a call leaves it, and one that comes straight back stays', async () => {
  const w = hub.space(id), conv = chan(w), size = () => w.huddles.get(w.convs.get(conv)![0])?.size ?? 0
  const join = async () => {
    const s1 = new WebSocket(s.origin.replace('http', 'ws') + '/live', { headers: { cookie }, origin: s.origin })
    await new Promise(ok => s1.once('open', ok))
    s1.send(JSON.stringify({ id: 1, m: 'huddle', ws: id, a: { conv, on: true, mic: true } }))
    await until('it is in the call', () => size() === 1)
    return s1
  }
  const first = await join()
  first.terminate()
  await wait(500)
  const second = await join()
  await wait(3200)
  assert.equal(size(), 1)
  second.terminate()
  await until('it has left', () => size() === 0, 5000)
})
test('paths cannot leave the interface folder', async () => {
  for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/....//secret.txt', '/C:/Windows/win.ini', '/%00', '/%']) {
    const r = await call(p, { headers: { cookie } })
    assert.doesNotMatch(r.body, /outside the folder|\[fonts\]/, p)
  }
})
test('files come back whole or in part, and never run as a page', async () => {
  const w = hub.space(id), body = '<script>alert(1)</script>'
  const send = async (name: string, mime: string) => {
    const f = JSON.parse((await call(`/upload?ws=${id}&name=${encodeURIComponent(name)}&mime=${encodeURIComponent(mime)}`, { method: 'POST', body, headers: { cookie, origin: s.origin } })).body)
    w.send(chan(w), { text: '', files: [f] })
    return `/file/${id}/${f.id}`
  }
  const html = await send('Plan "A" é.html', 'text/html')
  const r = await call(html, { headers: { cookie } })
  assert.equal(r.body, body)
  assert.equal(r.headers['content-type'], 'application/octet-stream')
  assert.match(r.headers['content-disposition'], /^attachment; .*%C3%A9\.html$/)
  assert.match(r.headers['content-security-policy'], /^sandbox/)
  assert.equal(r.headers['x-content-type-options'], 'nosniff')
  assert.match((await call(await send('a.svg', 'image/svg+xml'), { headers: { cookie } })).headers['content-disposition'], /^attachment/)
  const text = await send('a.txt', 'text/plain')
  const part = await call(text, { headers: { cookie, range: 'bytes=1-6' } })
  assert.deepEqual([part.status, part.body, part.headers['content-range']], [206, 'script', `bytes 1-6/${body.length}`])
  assert.equal((await call(text, { headers: { cookie, range: 'bytes=-9' } })).body, '</script>')
  assert.equal((await call(text, { headers: { cookie, range: 'bytes=999-' } })).status, 416)
  assert.equal((await call(`/file/${id}/nope`, { headers: { cookie } })).status, 404)
})

test('link previews never contact a private address', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.100.1.1', '0.0.0.0', '255.255.255.255', '::1', '::', '::127.0.0.1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001::1', 'fe80::1', 'fd00::1', 'fec0::1', 'ff02::1', 'example']) assert.equal(isPublic(ip), false, ip)
  for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700::1111']) assert.equal(isPublic(ip), true, ip)
  let hits = 0
  const { createServer } = await import('node:http')
  const inside = createServer((_q, r) => { hits++; r.end('<title>printer</title>') })
  await new Promise<void>(ok => inside.listen(0, '127.0.0.1', ok))
  const p = (inside.address() as { port: number }).port
  for (const u of [`http://127.0.0.1:${p}/`, `http://localhost:${p}/`, 'http://localhost/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'file:///etc/passwd', 'ftp://example.com/']) await assert.rejects(preview(u), /private address|unusual port|not a web address/, u)
  assert.equal(hits, 0)
  inside.close()
})
test('a page is read for its title, text and picture', () => {
  const r = readPage(`<title>Old &amp; plain</title><meta property="og:title" content="Tide tables &#8211; May"><meta content='Heights &lt;in metres&gt;' name=description><meta property=og:image content=/a.png>`, new URL('https://www.example.com/x/y'))
  assert.deepEqual(r, { site: 'example.com', title: 'Tide tables – May', text: 'Heights <in metres>', image: 'https://www.example.com/a.png' })
})
