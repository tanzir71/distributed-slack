import test from 'node:test'
import assert from 'node:assert/strict'
import { decrypt, verify } from '../src/core/crypto.ts'
import { bodyAad, readEvent, signedBytes } from '../src/core/event.ts'
import { text } from '../src/core/bytes.ts'
import type { Maker as MakerType } from '../site/src/record.ts'

const { Maker } = await import(new URL('../site/record.js', import.meta.url).href) as { Maker: typeof MakerType }

test('the record made on the project page is one the app accepts', async () => {
  const m = new Maker(), r = await m.make('Written in a browser'), e = readEvent(r.head, r.sig, r.body)
  assert.equal(e.id, r.id)
  assert.equal(e.dev, m.me.id)
  assert.equal(e.seq, 2)
  assert.ok(verify(m.me.pub.s, signedBytes(r.head), r.sig), 'Node accepts the signature')
  assert.deepEqual(JSON.parse(text(decrypt(m.secret, r.body, bodyAad(e)))), { t: 'msg', text: 'Written in a browser' })
  assert.ok(m.check(r).every(([, ok]) => ok))
  assert.deepEqual(JSON.parse((await m.open(r))!), { t: 'msg', text: 'Written in a browser' })
})

test('changing it on the page fails the checks it should', async () => {
  const m = new Maker(), r = await m.make('Untouched'), failed = (x: typeof r) => m.check(x).filter(([, ok]) => !ok).map(([n]) => n)
  const body = r.body.slice(); body[20] ^= 1
  assert.deepEqual(failed({ ...r, body }), ['body'])
  assert.equal(await m.open({ ...r, body }), null)
  const head = new TextEncoder().encode(text(r.head).replace(/"0(\d{14})\./, (_, d) => `"0${String(Number(d) - 3_600_000).padStart(14, '0')}.`))
  assert.notDeepEqual(head, r.head)
  assert.deepEqual(failed({ ...r, head }), ['signature', 'id'])
})
