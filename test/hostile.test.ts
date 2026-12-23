/** A member whose program sends nonsense on purpose. Nobody else's may break. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chan, has, Team, until, views, wait } from './sim.ts'

const JUNK: unknown[] = [undefined, null, 0, -1, NaN, 1e308, '', 'x', 'x'.repeat(200_000), [], [null], [{}], {}, { length: 5 }, true, ['__proto__'], { toString: 1 }, '\u202egpj.exe', [[[]]]]
const FIELDS: Record<string, string[]> = {
  msg: ['text', 'files', 'thread', 'also', 'to', 'all', 'sys', 'as', 'poll', 'links', 'fwd'], edit: ['of', 'text', 'to'], del: ['of', 'c'], react: ['of', 'emoji', 'on'], vote: ['of', 'pick'], close: ['of'], pin: ['of', 'on'],
  note: ['note', 'title'], noteop: ['note', 'u'], notedel: ['note'], meta: ['kind', 'name', 'topic', 'people', 'key', 'again', 'without'], set: ['name', 'topic'], add: ['people'], drop: ['person', 'cut'], rekey: ['key', 'people', 'without'], odd: ['x'],
}
const CONTROL: Record<string, string[]> = {
  profile: ['name', 'title', 'status', 'tone', 'emoji', 'until', 'photo', 'zone'], vouch: ['person', 'on'], device: ['device', 'invite', 'person'], join: ['device', 'invite', 'person', 'name', 'cert'], epoch: ['id', 'members'], invite: ['id', 'pub', 'role', 'uses', 'exp', 'kind', 'channels'],
  role: ['person', 'role'], remove: ['person', 'cut', 'device'], create: ['device', 'name', 'person'], rename: ['name'], keeper: ['node', 'name', 'on'], uninvite: ['id'], identity: ['pub', 'without', 'sig'], undevice: ['device', 'cut', 'renew'], odd: ['x'],
}

test('malformed operations of every kind leave everyone else working', async () => {
  const t = new Team()
  const a = await t.create('Ada'), link = a.createInvite({ uses: 3 }).link, b = await t.join(link, 'Ben'), m = await t.join(link, 'Mal')
  await until('introduced', () => [a, b, m].every(w => w.state.people.size === 3 && w.links.size === 2))
  const conv = chan(a), real = a.send(conv, { text: 'Before the storm' })
  await until('all have it', () => [b, m].every(w => has(w, 'Before the storm')))
  const stream = m.convs.get(conv)![0]
  let sent = 0
  const send = (s: string, op: any) => { try { m.post(s, op); sent++ } catch { /* the sender's own program may refuse */ } }
  for (const [kinds, to] of [[FIELDS, [stream]], [CONTROL, ['control', 'directory']]] as const) for (const s of to) for (const [k, fields] of Object.entries(kinds)) for (const [i, f] of fields.entries()) for (const j of JUNK) {
    if ((sent + i) % 3) { sent++; continue }
    const base: any = { t: k, of: real, note: 'n1', person: a.myPerson, text: 'junk' }
    base[f] = j
    send(s, base)
  }
  for (const j of JUNK) { send(stream, j); send('control', j); send('directory', j) }
  await wait(300)
  assert.ok([a, b].every(w => w.isMember() && w.state.people.size === 3 && w.state.people.get(a.myPerson)!.role === 'owner'), 'membership was damaged')
  a.send(conv, { text: 'After the storm' })
  await until('the others still talk', () => has(b, 'After the storm'), 15_000)
  b.send(conv, { text: 'Still here' })
  await until('and answer', () => has(a, 'Still here'))
  for (const w of [a, b]) {
    const v = views.messages(w, { conv, limit: 5000 }) as any
    JSON.stringify(views.summary(w))
    for (const x of v.list) { assert.equal(typeof x.text, 'string'); assert.ok(x.text.length <= 40_000 && Array.isArray(x.files)); for (const f of x.files) assert.ok(typeof f.name === 'string' && !/\u202e/.test(f.name)) }
  }
  const again = await t.restart(b)
  await until('it opens again', () => has(again, 'After the storm'))
})
