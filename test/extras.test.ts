import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chan, find, has, Team, until, views } from './sim.ts'

const pair = async (t: Team) => { const a = await t.create('Ada'); return [a, await t.join(a.createInvite({}).link, 'Ben')] as const }

test('polls: votes add up, can change, and stop when the poll ends', async () => {
  const t = new Team()
  const [a, b] = await pair(t)
  assert.throws(() => a.send(chan(a), { text: '', poll: { q: 'Only one?', options: ['Yes'] } }), /two answers/)
  const id = a.send(chan(a), { text: '', poll: { q: 'Gate at 06:15?', options: ['Yes', 'No', ' '] } })
  await until('b sees the poll', () => b.db.get('SELECT 1 x FROM messages WHERE id=?', id))
  const poll = (w: typeof a) => views.messages(w, { conv: chan(w) }).list.find(m => m.id === id)!.poll!
  assert.deepEqual(poll(b).options, ['Yes', 'No'])
  b.vote(id, [0]); a.vote(id, [0, 1])
  await until('both votes everywhere', () => [a, b].every(w => poll(w).votes[0].length === 2 && poll(w).votes[1].length === 0))
  b.vote(id, [1])
  await until('the changed vote', () => poll(a).votes[1].includes(b.myPerson) && poll(a).votes[0].length === 1)
  assert.throws(() => b.closePoll(id), /Only the person who asked/)
  a.closePoll(id)
  await until('ended', () => poll(b).ended)
  assert.throws(() => b.vote(id, [0]), /ended/)
  assert.equal(views.search(b, { q: 'gate' }).messages.length, 1, 'the question can be searched')
})

test('later, reminders and scheduled messages', async () => {
  const t = new Team()
  const [a, b] = await pair(t)
  const conv = chan(a), rang: any[] = []
  a.events.on('notify', n => rang.push(n))
  const id = a.send(conv, { text: 'File the permit' })
  a.later({ msg: id, at: Date.now() - 1000 })
  a.later({ text: 'Call the harbour office', at: Date.now() + 3_600_000 })
  a.tick(); a.tick()
  assert.equal(rang.length, 1, 'a reminder rings once')
  assert.equal(rang[0].why, 'reminder')
  assert.equal(views.later(a).length, 2)
  a.later({ msg: id, done: true })
  assert.equal(views.later(a).find(x => x.id === id)!.done, true)
  assert.throws(() => a.schedule(conv, { text: 'Too late' }, Date.now() - 120_000), /not passed/)
  // An hour ahead, then moved to now: a few milliseconds ahead would already be due on a slow computer.
  const due = a.schedule(conv, { text: 'Good morning' }, Date.now() + 3_600_000)
  a.tick()
  assert.equal(views.drafts(a).scheduled.length, 1, 'not sent early')
  a.schedule(conv, { text: 'Good morning' }, Date.now(), due)
  await until('sent on time', () => { a.tick(); return has(b, 'Good morning') })
  assert.equal(views.drafts(a).scheduled.length, 0)
  a.setDraft(conv, '', { text: 'Half a thou' })
  assert.equal(views.draft(a, conv, '')!.text, 'Half a thou')
  a.setDraft(conv, '', { text: ' ' })
  assert.equal(views.drafts(a).drafts.length, 0)
})

test('forwarding copies the words and files, and hides where a private message came from', async () => {
  const t = new Team()
  const [a, b] = await pair(t)
  const secret = a.createChannel({ name: 'invoices', topic: '', kind: 'private', people: [] })
  const file = await a.files.add({ name: 'quote.txt', mime: 'text/plain' }, (async function* () { yield new TextEncoder().encode('12,400 dollars') })())
  const id = a.send(secret, { text: 'The quote is in', files: [file] })
  a.forward(id, chan(a), 'See this')
  await until('b has the copy and its file', () => has(b, 'See this') && b.files.row(file.id)?.have === 2)
  const m = views.messages(b, { conv: chan(b) }).list.at(-1)!
  assert.equal(m.fwd!.text, 'The quote is in')
  assert.equal(m.fwd!.conv, '')
  assert.equal(JSON.stringify(m).includes(secret), false)
})

test('profiles, statuses that end, team emoji, and catch up order', async () => {
  const t = new Team()
  const [a, b] = await pair(t)
  const me = a.person()!
  a.postControl({ t: 'profile', name: me.name, title: 'Architect', status: 'On site', emoji: '🚧', until: Date.now() + 2000, tone: 3, photo: 'data:image/svg+xml;base64,AAAA', zone: 'Europe/Lisbon' })
  await until('b sees the status', () => views.summary(b).people.find(p => p.id === a.myPerson)!.status === 'On site')
  assert.equal(b.state.people.get(a.myPerson)!.photo, '', 'an SVG is not accepted as a photo')
  await until('the status ends by itself', () => views.summary(b).people.find(p => p.id === a.myPerson)!.status === '')
  a.setEmoji('Pier 7')
  await until('b has the team emoji', () => views.summary(b).emoji.some(e => e.name === 'pier-7'))
  const other = a.createChannel({ name: 'drawings', topic: '', kind: 'public', people: [] })
  await until('b knows the channel', () => b.convs.has(other))
  b.setMark('join', other, true)
  a.send(other, { text: 'Rev C is up' })
  a.send(b.direct([a.myPerson]) && a.direct([b.myPerson]), { text: 'A word?' })
  a.send(chan(a), { text: 'Can you look?', to: [b.myPerson] })
  await until('three things wait', () => views.catchUp(b).length === 3)
  assert.deepEqual(views.catchUp(b).map(x => x.why), ['mention', 'direct', 'channel'])
  b.markRead(chan(b))
  assert.equal(views.catchUp(b).length, 2)
  b.setMark('pref', 'unread:' + chan(b), find(b, 'Can you look?'))
  assert.equal(views.unread(b, chan(b)).count, 1, 'marked unread again')
})
