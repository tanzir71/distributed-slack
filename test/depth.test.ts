import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as depth from '../src/core/depth.ts'
import { chan, find, has, Team, until } from './sim.ts'

test('a message can be inspected: signed, chained, and copy by copy', async () => {
  const t = new Team()
  const a = await t.create('Ada'), b = await t.join(a.createInvite({ uses: 3 }).link, 'Ben')
  const id = a.send(chan(a), { text: 'Hello' })
  await until('b has it', () => has(b, 'Hello'))
  b.react(id, '👍', true)
  await until('a knows both hold it', () => { const v = depth.inspect(a, id); return v.copies.every(c => c.has) && v.after.length === 1 })
  for (const w of [a, b]) {
    const v = depth.inspect(w, id)
    assert.deepEqual(v.checks.map(c => [c.name, c.ok]), [['signature', true], ['id', true], ['body', true], ['chain', true], ['key', true]])
    assert.equal(v.device, 'Ada laptop')
    assert.equal(v.copies.length, 2)
    assert.equal(v.copies[0].wrote, true)
    assert.equal(v.key.scope, 'team')
    assert.equal(v.key.now, true)
    assert.equal(v.sig.length, 192)
  }
  // A person who cannot see a private channel cannot inspect it, even by id.
  const c = await t.join(a.createInvite({ uses: 1 }).link, 'Cy')
  const priv = a.createChannel({ name: 'secret', topic: '', kind: 'private', people: [b.myPerson] })
  const hush = a.send(priv, { text: 'Only us' })
  await until('b has the private one', () => has(b, 'Only us'))
  assert.equal(depth.inspect(b, hush).key.scope, 'channel')
  assert.equal(depth.inspect(b, hush).copies.length, 2)
  assert.throws(() => depth.inspect(c, hush), /not on this device/)
})

test('records changed on this disk are caught', async () => {
  const t = new Team()
  const a = await t.create('Ada'), b = await t.join(a.createInvite({}).link, 'Ben')
  const one = a.send(chan(a), { text: 'One' }), two = a.send(chan(a), { text: 'Two' }), three = a.send(chan(a), { text: 'Three' })
  await until('b has them', () => has(b, 'Three'))
  assert.deepEqual((await depth.verifyLog(b)).bad, [])
  const flip = (x: Uint8Array) => { const y = new Uint8Array(x); y[y.length - 1] ^= 1; return y }
  const row = (id: string) => b.db.get('SELECT * FROM events WHERE id=?', id)!
  b.db.run('UPDATE events SET body=? WHERE id=?', flip(row(one).body), one)
  b.db.run('UPDATE events SET sig=? WHERE id=?', flip(row(two).sig), two)
  const head = new TextDecoder().decode(row(three).head)
  b.db.run('UPDATE events SET head=? WHERE id=?', new TextEncoder().encode(head.replace(/"\d{15}\./, m => '"' + String(Number(m.slice(1, 16)) + 1).padStart(15, '0') + '.')), three)
  const why = Object.fromEntries((await depth.verifyLog(b)).bad.map(x => [x.id, x.why]))
  assert.deepEqual(why, { [one]: 'body', [two]: 'signature', [three]: 'header' })
  const bad = (id: string) => depth.inspect(b, id).checks.filter(c => c.ok === false).map(c => c.name)
  assert.deepEqual(bad(one), ['body'])
  assert.deepEqual(bad(two), ['signature'])
  assert.deepEqual(bad(three), ['signature', 'id'])
})

test('the log is checked in parts, and erased bodies do not count as damage', async () => {
  const t = new Team()
  const a = await t.create('Ada')
  const ids = Array.from({ length: 12 }, (_, i) => a.send(chan(a), { text: 'Note ' + i }))
  a.remove(ids[3])
  let from = 0, checked = 0, erased = 0, parts = 0, all = 0
  do { const r = await depth.verifyLog(a, from, 5); assert.deepEqual(r.bad, []); checked += r.checked; erased += r.erased; from = r.next; all = r.total; parts++ } while (from)
  assert.equal(checked, all)
  assert.equal(erased, 1)
  assert.ok(parts > 2)
  assert.equal(depth.inspect(a, ids[3]).checks.find(c => c.name === 'body')!.ok, null)
  assert.equal(depth.inspect(a, ids[3]).after.at(-1)!.what, 'deleted')
})

test('the network view shows routes, and how far behind a device is', async () => {
  const t = new Team()
  const a = await t.create('Ada'), b = await t.join(a.createInvite({ uses: 2 }).link, 'Ben')
  await t.keeper(a)
  a.send(chan(a), { text: 'Everyone' })
  const node = (w: typeof a, name: string) => depth.network(w).nodes.find(n => n.name === name)!
  await until('all level', () => ['Ben laptop', 'Studio Mac mini'].every(n => { const x = node(a, n); return x.online && x.have === x.of && x.of > 0 }))
  assert.equal(node(a, 'Ada laptop').here, true)
  assert.equal(node(a, 'Ben laptop').route!.kind, 'lan')
  await until('the keeper reports its store', () => (node(a, 'Studio Mac mini') as any).store?.events > 0)
  await t.quit(b)
  await until('b is gone', () => !node(a, 'Ben laptop').online)
  a.send(chan(a), { text: 'While Ben is away' })
  a.send(chan(a), { text: 'And another' })
  const n = node(a, 'Ben laptop')
  assert.equal(n.of - n.have, 2)
  await until('the keeper has them', () => node(a, 'Studio Mac mini').have === node(a, 'Studio Mac mini').of)
  const v = depth.coverage(a), i = v.devices.findIndex(d => d.name === 'Ben laptop'), r = v.rows.find(r => r.conv === chan(a))!
  assert.equal(r.all - r.cells[i].have, 2)
})

test('coverage leaves out channels a person cannot see', async () => {
  const t = new Team()
  const a = await t.create('Ada'), link = a.createInvite({ uses: 3 }).link, b = await t.join(link, 'Ben')
  await t.join(link, 'Cy')
  await until('a knows both', () => a.state.people.size === 3)
  const priv = a.createChannel({ name: 'secret', topic: '', kind: 'private', people: [b.myPerson] })
  const v = depth.coverage(a), row = v.rows.find(r => r.conv === priv)!
  const may = Object.fromEntries(v.devices.map((d, i) => [d.name, row.cells[i].may]))
  assert.deepEqual(may, { 'Ada laptop': true, 'Ben laptop': true, 'Cy laptop': false })
})

test('the activity list records joins, removals and key changes', async () => {
  const t = new Team()
  const a = await t.create('Ada'), link = a.createInvite({ uses: 3 }).link, b = await t.join(link, 'Ben')
  await until('a knows b', () => a.state.people.size === 2)
  const before = depth.keys(a).team.length
  a.removePerson(b.myPerson)
  await until('a new key', () => depth.keys(a).team.length > before && !depth.keys(a).stale)
  const l = depth.activity(a).list, kinds = l.map(x => x.t)
  for (const k of ['create', 'invite', 'join', 'remove', 'epoch', 'channel']) assert.ok(kinds.includes(k), k)
  assert.ok(l.every((x, i) => !i || l[i - 1].at >= x.at))
  assert.equal(l.find(x => x.t === 'remove')!.target, b.myPerson)
  const now = depth.keys(a).team[0]
  assert.equal(now.now, true)
  assert.deepEqual(now.without.map(d => d.name), ['Ben laptop'])
  assert.equal(depth.keys(a).team.filter(k => k.now).length, 1)
  // Nothing secret comes out of the technical views.
  const out = JSON.stringify([depth.keys(a), depth.activity(a), depth.network(a), depth.coverage(a), depth.pulse(a)])
  for (const k of a.keys.values()) assert.ok(!out.includes(Buffer.from(k.secret).toString('base64url')))
})

test('the pulse counts what arrived and what is stored', async () => {
  const t = new Team()
  const a = await t.create('Ada'), b = await t.join(a.createInvite({}).link, 'Ben')
  a.send(chan(a), { text: 'One' }); a.send(chan(a), { text: 'Two' })
  await until('b has them', () => has(b, 'Two') && !!find(b, 'Two'))
  const p = depth.pulse(b)
  assert.equal(p.hours.length, 24)
  assert.equal(p.hours.reduce((n, h) => n + h.mine + h.theirs, 0), p.records)
  assert.equal(p.messages, 2)
  assert.ok(p.hours.at(-1)!.theirs > 0 && p.bytes > 1000)
})
