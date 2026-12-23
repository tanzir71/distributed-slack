import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chan, find, has, Team, until, views, wait } from './sim.ts'
import type { Workspace } from '../src/core/workspace.ts'

async function* pieces(b: Buffer) { for (let i = 0; i < b.length; i += 65_536) yield b.subarray(i, i + 65_536) }
const read = async (w: Workspace, id: string, a?: number, b?: number) => { const l: Uint8Array[] = []; for await (const c of w.files.read(id, a, b)) l.push(c); return Buffer.concat(l) }

test('files travel encrypted, whole, and from whoever has them', async () => {
  const t = new Team()
  const a = await t.create('Ada')
  const link = a.createInvite({ uses: 3 }).link
  const b = await t.join(link, 'Ben')
  const data = randomBytes(3_300_000)
  const f = await a.files.add({ name: 'plan.pdf', mime: 'application/pdf' }, pieces(data))
  a.send(chan(a), { text: '', files: [f] })
  await until('b has the file', () => b.files.row(f.id)?.have === 2)
  assert.ok(data.equals(await read(b, f.id)))
  assert.ok(data.subarray(600_000, 1_700_001).equals(await read(b, f.id, 600_000, 1_700_000)))
  await until('a knows b holds it', () => views.files(a).list[0].holders.length === 2)
  const c = await t.begin(link)
  await until('ready', () => c.canFinish())
  t.split([a], [c])
  c.finish({ person: 'Cy', device: 'x' })
  await until('c gets it from b alone', () => c.files.row(f.id)?.have === 2, 9000)
  assert.ok(data.equals(await read(c, f.id)))
})

test('big files wait until asked for, and deleting removes the pieces', async () => {
  const t = new Team()
  t.opts.autoFetch = 1000
  const a = await t.create('Ada')
  const b = await t.join(a.createInvite({}).link, 'Ben')
  const data = randomBytes(1_200_000)
  const f = await a.files.add({ name: 'video.mp4', mime: 'video/mp4' }, pieces(data))
  const id = a.send(chan(a), { text: 'See this', files: [f] })
  await until('b sees the message', () => has(b, 'See this'))
  await wait(300)
  assert.equal(b.files.row(f.id)!.have, 0)
  b.files.fetch(f.id)
  await until('fetched', () => b.files.row(f.id)!.have === 2)
  const blobs = () => b.db.get('SELECT count(*) c FROM blobs')!.c
  assert.ok(blobs() > 2)
  a.remove(id)
  await until('gone', () => !b.files.row(f.id) && blobs() === 0)
})

test('notes edited by two people at once keep both edits', async () => {
  const Y = await import('yjs')
  const { b64 } = await import('../src/core/bytes.ts')
  const t = new Team()
  const a = await t.create('Ada')
  const b = await t.join(a.createInvite({}).link, 'Ben')
  const note = a.createNote(chan(a), 'Site visit')
  await until('b has the note', () => views.notes(b, chan(b)).length === 1)
  const write = (w: Workspace, text: string) => {
    const d = new Y.Doc()
    const doc = w.noteRow(note).doc
    if (doc) Y.applyUpdate(d, doc)
    const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(text)])
    d.once('update', (u: Uint8Array) => w.editNote(note, b64(u)))
    d.getXmlFragment('default').push([p])
  }
  t.split([a], [b])
  write(a, 'Bring boots')
  write(b, 'Bring helmets')
  t.split([a], [b], false)
  const found = (w: Workspace) => views.search(w, { q: 'bring' }).notes[0]?.snippet ?? ''
  await until('both edits on both', () => [a, b].every(w => { w['indexNote'](note); const x = w.noteRow(note).text; return x.includes('boots') && x.includes('helmets') }))
  assert.ok(found(a))
  assert.equal(a.noteRow(note).text, b.noteRow(note).text)
})

test('an always-on device carries messages and files between people who never meet, and reads nothing', async () => {
  const t = new Team()
  // Long names: a short one like Ada turns up by chance in about 1 of 20 stretches of random key text this long.
  const a = await t.create('Adaline Marchetti')
  const k = await t.keeper(a)
  const link = a.createInvite({ uses: 3 }).link
  const b = await t.begin(link)
  t.split([a], [b])
  await until('b hears from the always-on device', () => b.canFinish(), 9000)
  b.finish({ person: 'Benedikt Osterhagen', device: 'x' })
  await until('let in', () => b.convs.size > 0, 9000)
  b.send(chan(b), { text: 'Left for Ada' })
  const f = await b.files.add({ name: 'harbour-survey.bin', mime: 'application/octet-stream' }, pieces(randomBytes(900_000)))
  b.send(chan(b), { text: 'With a file', files: [f] })
  await until('b sees that the always-on device keeps it', () => views.whoHas(b, find(b, 'Left for Ada')).reach.kept)
  await until('and the file', () => b.files.keeperHas(chan(b), f.id), 9000)
  await t.quit(b)
  await until('a gets it all', () => has(a, 'Left for Ada') && a.files.row(f.id)?.have === 2, 9000)
  assert.equal(a.state.people.size, 2)
  // Search everything the always-on device stored for readable text.
  const rows = k.db.all('SELECT head,body FROM events')
  const all = Buffer.concat(rows.flatMap(r => [r.head, r.body ?? Buffer.alloc(0)])).toString('latin1') + JSON.stringify(k.db.all('SELECT * FROM kv'))
  for (const word of ['Left for Ada', 'general', 'Adaline', 'Marchetti', 'Benedikt', 'Osterhagen', 'Tidewater', 'harbour-survey']) assert.equal(all.includes(word), false, word + ' is visible to the always-on device')
  const id = find(a, 'With a file')
  a.setRole(a.state.people.values().next().value!.id, 'owner')
  a.remove(id)
  await until('deletion reaches the always-on device', () => k.db.get('SELECT body FROM events WHERE id=?', id)!.body === null && !k.fileList(chan(a)).includes(f.id))
})

test('the always-on device still takes new messages after a reconnect with nothing new', async () => {
  const t = new Team()
  const a = await t.create('Ada')
  const k = await t.keeper(a)
  const kept = (text: string) => views.whoHas(a, find(a, text)).reach.kept
  a.send(chan(a), { text: 'Before' })
  await until('it keeps the first', () => kept('Before'))
  for (const l of [...a.links, ...k.links]) l.conn.close('cable pulled')
  await until('both ends notice', () => ![...a.links, ...k.links].some(l => l.remote))
  await until('they find each other again', () => [...a.links].some(l => l.remote?.kind === 'keeper'), 9000)
  await new Promise(ok => setTimeout(ok, 600))
  a.send(chan(a), { text: 'After' })
  await until('it keeps the second', () => kept('After'), 5000)
})

test('a removed person is turned away by the always-on device too', async () => {
  const t = new Team()
  const a = await t.create('Ada')
  const k = await t.keeper(a)
  const b = await t.join(a.createInvite({}).link, 'Ben')
  await until('the always-on device knows Ben', () => [...k.links].filter(l => l.remote?.kind === 'member').length === 2, 9000)
  a.removePerson(b.myPerson)
  await until('not served any more', () => [...k.links].filter(l => l.remote?.kind === 'member').length === 1, 9000)
  a.send(chan(a), { text: 'Later' })
  await wait(300)
  assert.equal(b.vv.get(chan(a))!.get(a.me.id)!.seq < a.vv.get(chan(a))!.get(a.me.id)!.seq, true)
})
