/**
 * An invented studio of seven people, for trying the app and for the interface tests.
 * Every person is a real peer with their own keys and database. Only the network between them is
 * pretend, so that all seven fit in one process. Their history is written with the clock wound back.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as Y from 'yjs'
import { b64, random } from '../src/core/bytes.ts'
import { MemoryNet } from '../src/core/transport.ts'
import type { FileRef } from '../src/core/ops.ts'
import { Workspace, type Outgoing } from '../src/core/workspace.ts'
import { Hub } from '../src/node/hub.ts'
import { spaceApi } from '../src/node/api.ts'
import { Keeper } from '../src/keeper/keeper.ts'

const realNow = Date.now
let shift = 0
const DAY = 86_400_000, MIN = 60_000
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(what: string, f: () => unknown, ms = 6000) {
  const end = performance.now() + ms
  while (true) {
    try { if (f()) return } catch { /* not yet */ }
    if (performance.now() > end) throw new Error('The demo got stuck waiting until ' + what)
    await wait(4)
  }
}
/** Minutes ago, or days ago with a time of day. */
type When = number | [days: number, time: string]
const at = (w: When) => {
  if (typeof w === 'number') return realNow() - w * MIN
  const d = new Date(realNow() - w[0] * DAY), [h, m] = w[1].split(':').map(Number)
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

const pdf = (title: string, lines: string[]) => {
  const text = `BT /F1 20 Tf 60 770 Td (${title}) Tj /F1 11 Tf 0 -34 Td ${lines.map(l => `(${l.replace(/[()\\]/g, '\\$&')}) Tj 0 -18 Td`).join(' ')} ET`
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>', `<</Length ${text.length}>>stream\n${text}\nendstream`]
  let out = '%PDF-1.4\n'
  const pos = objs.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return p })
  const x = out.length
  return Buffer.from(out + `xref\n0 6\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, 'latin1')
}
/** A hummed tune, so the voice message has something to play. */
function hum(secs: number) {
  const rate = 8000, n = rate * secs, b = Buffer.alloc(44 + n * 2), wave: number[] = []
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  const loud = (t: number) => Math.max(.06, Math.abs(Math.sin(t * 1.9) * Math.sin(t * .55 + 1)) * (.55 + .45 * Math.sin(t * 7.3)))
  for (let i = 0, ph = 0; i < n; i++) { const t = i / rate; ph += 2 * Math.PI * (130 + 30 * Math.sin(t * 1.3) + 14 * Math.sin(t * 3.1)) / rate; b.writeInt16LE(Math.round(9000 * loud(t) * (Math.sin(ph) + .4 * Math.sin(2 * ph) + .2 * Math.sin(3 * ph)) / 1.6), 44 + i * 2) }
  for (let i = 0; i < 56; i++) wave.push(100 * loud(i * secs / 56))
  return { b, wave }
}

export interface Demo { hub: Hub; id: string; me: Workspace; people: Record<string, Workspace>; keeper: Keeper; net: MemoryNet; conv: Record<string, string>; stop(): Promise<void> }

export async function team(dir: string, opts: { live?: boolean; log?: (...a: unknown[]) => void } = {}): Promise<Demo> {
  const net = new MemoryNet(), content = join(import.meta.dirname, 'content')
  const plain = { lan: false }
  Date.now = () => realNow() + shift
  const goto = (w: When) => { shift = Math.min(0, Math.max(shift, at(w) - realNow())) }
  shift = at([16, '09:00']) - realNow()

  const hub = await Hub.open(join(dir, 'maya'), { net: async () => net.join() })
  hub.save({ device: 'Maya’s laptop', lan: false, linkPreviews: false, theme: 'light' })
  const id = await hub.create({ name: 'Tidewater Studio', person: 'Maya Okafor', device: 'Maya’s laptop' })
  const maya = hub.space(id), P: Record<string, Workspace> = { maya }
  const names: Record<string, [string, string, number, string]> = {
    maya: ['Maya Okafor', 'Lead architect', 1, ''], priya: ['Priya Nair', 'Structural engineer', 3, 'Asia/Kolkata'], sam: ['Sam Whitlock', 'Site manager', 5, 'Europe/London'], wen: ['Wen Li', 'Permits and planning', 6, 'Asia/Singapore'],
    tomas: ['Tomás Rivera', 'Detailing', 2, 'America/Mexico_City'], ines: ['Inès Caron', 'Drawings and models', 4, 'Europe/Paris'], jonas: ['Jonas Berg', 'Crane hire, Berg Lift', 7, 'Europe/Oslo'],
  }
  const conv: Record<string, string> = {}
  for (const [n, s] of maya.convs) conv[maya.channels.get(s[0])!.name] = n
  const mk = (name: string, topic: string, kind: 'public' | 'private' = 'public', people: string[] = []) => { conv[name] = maya.createChannel({ name, topic, kind, people }) }
  mk('site-visits', 'Pier 7 visits, access and tides')
  mk('drawings', 'Issued sheets, and what changed on them')
  mk('permits', 'Harbour office, planning, fire')
  mk('lunch', 'Where and when')

  const join1 = async (k: string, link: string) => {
    const node = { id: b64(random(16)), secret: random(32) }
    const w = Workspace.join(join(dir, k), link, node, plain)
    await w.start(net.join(node.id))
    await until(names[k][0] + ' can join', () => w.canFinish())
    w.finish({ person: names[k][0], device: names[k][0].split(' ')[0] + '’s laptop' })
    await until(names[k][0] + ' is in', () => w.isMember() && w.convs.size > 0)
    P[k] = w
  }
  const link = maya.createInvite({ role: 'member', uses: 10, days: 60, history: true }).link
  const guest = maya.createInvite({ role: 'guest', uses: 1, days: 60, history: true, channels: [conv['site-visits']] }).link
  await Promise.all(['priya', 'sam', 'wen', 'tomas', 'ines', 'jonas'].map(k => join1(k, k === 'jonas' ? guest : link)))
  for (const k in names) { const [, title, tone, zone] = names[k]; spaceApi.profile(P[k], { title, tone, zone }) }
  const who = (k: string) => P[k].myPerson
  await until('everyone knows everyone', () => Object.values(P).every(w => w.state.people.size === 7 && [...w.state.people.values()].every(p => p.title)))
  maya.setRole(who('priya'), 'admin')
  mk('invoices', 'Fees and hours, by project', 'private', [who('wen')])
  mk('hiring', 'Two technicians by spring', 'private', [who('priya'), who('sam')])
  const node = random(32), kt = net.join()
  const keeper = await Keeper.pair(join(dir, 'keeper'), maya.startPairing(), { name: 'Studio Mac mini', quota: 200 * 2 ** 30, node, net: kt })
  conv.priya = maya.direct([who('priya')]); conv.sam = maya.direct([who('sam')]); conv.tomas = maya.direct([who('tomas')]); conv.jonas = maya.direct([who('jonas')]); conv.wen = maya.direct([who('wen'), who('ines')])

  const ids: Record<string, string> = {}
  const has = (w: Workspace, m: string) => !!w.db.get('SELECT 1 x FROM messages WHERE id=?', m)
  const ready = (k: string, c: string) => until(`${k} can see ${c}`, () => P[k].convs.has(conv[c]))
  const mentions = (text: string) => Object.keys(names).filter(k => text.includes('@' + names[k][0])).map(who)
  async function say(when: When, k: string, c: string, text: string, o: Partial<Outgoing> & { id?: string; in?: string } = {}) {
    goto(when)
    await ready(k, c)
    const { id: key, in: root, ...rest } = o
    if (root) await until('the thread is there', () => has(P[k], ids[root]))
    const m = P[k].send(conv[c], { text, to: mentions(text), ...rest, ...(root ? { thread: ids[root] } : {}) })
    if (key) ids[key] = m
    return m
  }
  const each = async (key: string, f: (w: Workspace, id: string) => void, ks: string[]) => { for (const k of ks) { await until('the message arrives', () => has(P[k], ids[key])); f(P[k], ids[key]) } }
  const react = (key: string, emoji: string, ...ks: string[]) => each(key, (w, m) => w.react(m, emoji, true), ks)
  const thumb = (n: string) => 'data:image/webp;base64,' + readFileSync(join(content, n + '.thumb.webp')).toString('base64')
  const file = (k: string, name: string, mime: string, data: Buffer, more: object = {}): Promise<FileRef> => P[k].files.add({ name, mime, ...more }, (async function* () { yield data })())
  const pic = (k: string, n: string, w: number, h: number) => file(k, n + '.png', 'image/png', readFileSync(join(content, n + '.png')), { thumb: thumb(n), w, h })
  const poll = async (key: string, votes: Record<string, number>) => { for (const k in votes) await each(key, (w, m) => w.vote(m, [votes[k]]), [k]) }

  // --- two weeks of work ----------------------------------------------------------------------------
  await say([15, '09:04'], 'maya', 'general', 'Morning all. This is our new place to talk. Everything we write here stays on our own laptops and the Mac mini in the studio.', { id: 'hello' })
  await react('hello', '👋', 'priya', 'sam', 'wen', 'tomas', 'ines')
  await say([15, '09:12'], 'tomas', 'general', 'Works on the train, too. I wrote this in a tunnel.')
  await say([15, '09:40'], 'priya', 'general', 'Pinning the survey benchmark so nobody has to ask again: **BM 4.212 m** on the north quay bollard.', { id: 'bm' })
  await each('bm', (w, m) => w.pin(m, true), ['maya'])
  await say([14, '10:15'], 'wen', 'permits', 'The harbour office wants three things for the crane licence:\n\n1. Method statement\n2. Lift plan with the crane radius\n3. Proof of insurance from Berg Lift', { id: 'three' })
  await say([14, '10:31'], 'sam', 'permits', 'I have the first two half done. @Jonas Berg is sending the third.', { in: 'three' })
  await say([13, '11:02'], 'ines', 'drawings', 'Issued today: **A-101** site plan, **A-102** deck plan, **S-201** pile schedule. PDF only until the levels are agreed.', { files: [await file('ines', 'A-101 Site plan.pdf', 'application/pdf', pdf('A-101 Site plan', ['Pier 7, Tidewater Studio', 'Scale 1:200 at A1', 'Levels in metres above chart datum'])), await file('ines', 'A-102 Deck plan.pdf', 'application/pdf', pdf('A-102 Deck plan', ['Rev B', 'Bays 1 to 8', 'Crane shown in bay 5']))] })
  await say([13, '11:20'], 'priya', 'drawings', 'S-201 has pile C5 at 11.8 m. The borehole says rock at 12.6 m, so it needs another metre.')
  await say([13, '11:24'], 'ines', 'drawings', 'Good catch. Rev B in an hour.')
  await say([12, '09:15'], 'sam', 'site-visits', 'First visit done. Access is through the fish market gate, before 07:00 or after 11:00.\n\n- Hard hats and life jackets are in the blue box\n- Tell the gate office your number plate\n- **No parking** on the slipway', { id: 'access' })
  await each('access', (w, m) => w.pin(m, true), ['sam'])
  await react('access', '🙏', 'maya', 'wen', 'ines')
  await say([12, '16:40'], 'jonas', 'site-visits', 'Our 35 tonne crane fits through the gate with 20 cm to spare. We measured twice.')
  await say([11, '12:02'], 'tomas', 'lunch', 'Dumplings?')
  await say([11, '12:03'], 'ines', 'lunch', 'Always.')
  await say([9, '14:10'], 'priya', 'site-visits', 'Pile C5 has a hairline crack, 0.3 mm, on the seaward face. Not urgent, but I want to look at it again at low water.', { id: 'crack' })
  await say([9, '14:22'], 'maya', 'site-visits', 'Thanks for finding it. Can we put the next visit on a spring tide?', { in: 'crack' })
  await say([9, '14:30'], 'sam', 'site-visits', 'Thursday week is 0.4 m. That is as low as it gets this month.', { in: 'crack' })
  await say([8, '10:00'], 'maya', 'hiring', 'Two applications look strong. Notes are in the tab above, please add yours by Friday.')
  await say([8, '10:44'], 'priya', 'hiring', 'Read both. I would meet the second one first.')
  await say([7, '09:30'], 'wen', 'invoices', 'November is out: 41 hours on Pier 7, 12 on the boathouse.', { files: [await file('wen', 'Hours November.csv', 'text/csv', Buffer.from('Project,Person,Hours\nPier 7,Priya,17\nPier 7,Sam,14\nPier 7,Inès,10\nBoathouse,Tomás,12\n'))] })
  await say([6, '15:12'], 'tomas', 'drawings', 'Handrail brackets, checked against the last batch. The spacing rule is just this:\n\n```js\nconst posts = Math.ceil(length / 1.2) + 1\nconst gap = length / (posts - 1)\n```', { id: 'rail' })
  await react('rail', '👍', 'ines', 'priya')
  await say([5, '11:30'], 'wen', 'general', 'I am in Singapore until the 14th, so mornings here are your nights. The Mac mini will hold things for me.')
  await say([4, '13:05'], 'sam', 'general', 'Studio keys: the spare set is back in the drawer.')
  await say([3, '16:48'], 'priya', 'priya', 'Do you have ten minutes tomorrow for the pile report?')
  await say([3, '16:55'], 'maya', 'priya', 'Yes, 10:00. I will bring the borehole logs.')
  await say([2, '10:20'], 'sam', 'sam', 'The gate office moved. It is the green door now.')
  await say([2, '10:26'], 'maya', 'sam', 'Good to know, thank you.')
  await say([2, '11:00'], 'ines', 'wen', 'Both of you: the model is slow because of the crane. I will split it out tonight.')
  await say([1, '09:10'], 'jonas', 'jonas', 'Insurance papers attached. Valid until June.', { files: [await file('jonas', 'Berg Lift insurance.pdf', 'application/pdf', pdf('Certificate of insurance', ['Berg Lift', 'Mobile cranes up to 60 tonnes', 'Valid until 30 June']))] })
  await say([1, '09:32'], 'maya', 'jonas', 'Thank you, passed on to the harbour office.')
  await say([1, '14:20'], 'sam', 'permits', 'Method statement v3 is ready for a last read.', { files: [await file('sam', 'Method statement v3.pdf', 'application/pdf', pdf('Method statement', ['Lifting the deck panels at Pier 7', '1. Crane set up in bay 6 at low water', '2. Banksman on the quay at all times', '3. Stop work above 9 m/s wind']))] })
  await say([1, '16:05'], 'maya', 'site-visits', 'Who is coming on Thursday? Jonas needs numbers for the boat.')
  await say([1, '16:11'], 'ines', 'site-visits', 'Me, if there is a lift.')

  // --- notes ------------------------------------------------------------------------------------------
  const note = async (k: string, c: string, title: string, build: (f: Y.XmlFragment) => void) => {
    await ready(k, c)
    const n = P[k].createNote(conv[c], title), d = new Y.Doc()
    d.transact(() => build(d.getXmlFragment('default')))
    P[k].editNote(n, b64(Y.encodeStateAsUpdate(d)))
    return n
  }
  const el = (tag: string, kids: (Y.XmlElement | Y.XmlText | string)[] = [], attrs: Record<string, unknown> = {}) => { const e = new Y.XmlElement(tag); for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v as string); e.insert(0, kids.map(x => (typeof x === 'string' ? new Y.XmlText(x) : x))); return e }
  const p = (s: string) => el('paragraph', s ? [s] : []), h = (s: string) => el('heading', [s], { level: 2 }), todo = (list: [boolean, string][]) => el('taskList', list.map(([on, s]) => el('taskItem', [p(s)], { checked: on }))), ul = (l: string[]) => el('bulletList', l.map(s => el('listItem', [p(s)]))), row = (tag: string, cells: string[]) => el('tableRow', cells.map(s => el(tag, [p(s)])))
  goto([1, '16:30'])
  conv['note'] = await note('priya', 'site-visits', 'Thursday visit plan', f => f.insert(0, [
    p('Low water is 07:55 at 0.4 m. We have the crane from 06:40 to 09:10.'), h('Before we go'), todo([[true, 'Rev C of the deck plan printed, two copies'], [true, 'Tell the gate office: 7 people, 2 cars'], [false, 'Charge the total station'], [false, 'Crane change on the permit, Maya']]),
    h('On site'), el('table', [row('tableHeader', ['Time', 'What', 'Who']), row('tableCell', ['06:15', 'Gate opens', 'Sam']), row('tableCell', ['06:40', 'Crane in bay 6', 'Jonas']), row('tableCell', ['07:30', 'Crack at pile C5', 'Priya']), row('tableCell', ['09:10', 'Everyone off the deck', 'Sam'])]),
    h('If the wind is over 9 m/s'), p('We still do the survey, but nothing is lifted. Sam makes that call on the quay at 06:30.'),
  ]))
  await note('sam', 'site-visits', 'What to bring', f => f.insert(0, [ul(['Boots with a grip, the deck is weed', 'Hard hat and life jacket, spares in the blue box', 'Something warm: it is always colder than the forecast'])]))
  await note('maya', 'hiring', 'Technician interviews', f => f.insert(0, [h('Questions for both'), ul(['A drawing they are proud of, and one that went wrong', 'How they check their own work'])]))
  await note('wen', 'permits', 'Who to call at the harbour office', f => f.insert(0, [p('Ask for temporary works, not planning. They answer before 10:00.')]))

  // --- Maya has read everything up to here ----------------------------------------------------------------
  goto(190)
  await until('Maya has it all', () => Object.values(P).filter(w => w !== P.jonas).every(w => w.db.get('SELECT count(*) n FROM messages WHERE conv=?', conv.general)!.n === maya.db.get('SELECT count(*) n FROM messages WHERE conv=?', conv.general)!.n))
  const today = [160, 139, 108, 84]
  await say(150, 'priya', 'site-visits', 'Rev C of the deck plan is up, with the crane moved to bay 6. @Sam Whitlock, can you confirm the tide window for Thursday?', { id: 'rev', files: [await pic('priya', 'pier-7-plan', 1200, 800), await pic('priya', 'pier-7-section', 1200, 800)] })
  await react('rev', '👍', 'sam', 'wen', 'tomas', 'maya')
  await react('rev', '👀', 'ines', 'wen')
  await say(today[1], 'sam', 'site-visits', 'Low water is 07:55, so yes. The chart is from this morning.', { in: 'rev', id: 'tide', files: [await pic('sam', 'tide-thursday', 1200, 740)] })
  await react('tide', '🌊', 'priya', 'maya', 'tomas')
  await say(today[2], 'wen', 'site-visits', '@Maya Okafor, is the crane on the permit for bay 6? The harbour office asks before they start the clock.', { in: 'rev', id: 'ask' })
  await say(46, 'sam', 'site-visits', 'Crane slot is 06:40 to 09:10, so the gate opens at 06:15.', { id: 'gate', poll: { q: 'Can you be at the gate for 06:15?', options: ['Yes', 'I need a lift', 'Not this time'] } })
  await poll('gate', { priya: 0, tomas: 0, wen: 0, ines: 1, jonas: 2 })
  await until('Maya sees the poll', () => has(maya, ids.gate))
  for (const c of maya.convs.keys()) maya.markRead(c)
  maya.readThread(ids.crack)
  const nephew = await say(44, 'jonas', 'site-visits', 'I send my nephew instead. He is better with the radio than me.')
  await until('Maya sees it', () => has(maya, nephew))
  maya.markRead(conv['site-visits'])

  // Two people close their laptops. What follows reaches them later, through the Mac mini.
  goto(40)
  await until('the last messages reach everyone', () => ['ines', 'jonas'].every(k => has(P[k], ids.gate)))
  await wait(400)
  for (const k of ['ines', 'jonas']) await P[k].stop()

  await say(34, 'tomas', 'tomas', 'I marked up the handrail detail. Can you look before I send it to the fabricator?')
  await say(30, 'priya', 'drawings', '@Maya Okafor, A-104 has the new stair. It needs your name on it.', { files: [await file('priya', 'A-104 Stair.pdf', 'application/pdf', pdf('A-104 Stair', ['Rev A', '14 risers at 171 mm']))] })
  await say(28, 'priya', 'drawings', '@Maya Okafor, A-112 is the same but for the ramp.')
  await say(27, 'tomas', 'drawings', 'And A-118 is the bracket, @Maya Okafor. No rush on that one.', { files: [await file('tomas', 'A-118 Bracket.dxf', 'image/vnd.dxf', Buffer.from('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n120\n21\n0\n0\nENDSEC\n0\nEOF\n'))] })
  await say(22, 'wen', 'site-visits', 'The harbour office says ten working days, not five.', { links: [{ url: 'https://harbour-office.example/temporary-works', site: 'harbour-office.example', title: 'Temporary works in tidal areas', text: 'What to send, who signs it, and how long each step takes.' }] })
  const v = hum(24)
  await say(17, 'tomas', 'site-visits', '', { files: [await file('tomas', 'Voice message.wav', 'audio/wav', v.b, { secs: 24, wave: v.wave })] })
  await say(14, 'sam', 'permits', 'Method statement is in review, no changes asked for yet.')
  await say(9, 'priya', 'general', 'Friday lunch is at the fish place again. Say so by Thursday if you want the quiet table.', { id: 'fish' })
  await react('fish', '🐟', 'sam', 'tomas')
  shift = 0

  // --- Maya's own arrangements -------------------------------------------------------------------------------
  await until('Maya has the last message', () => has(maya, ids.fish))
  maya.setMark('star', conv['site-visits'], true); maya.setMark('star', conv.tomas, true); maya.setMark('mute', conv.lunch, 'none')
  maya.setDraft(conv.invoices, '', { text: 'Can we split the November hours by phase? The client asked for' })
  maya.schedule(conv.general, { text: 'Reminder: timesheets before you leave today, please.' }, Math.max(at([0, '16:30']), realNow() + 90 * MIN))
  maya.later({ msg: ids.three, at: realNow() + 3 * 3_600_000 }); maya.later({ msg: ids.crack }); maya.later({ text: 'Call the fabricator about the brackets', at: realNow() + DAY })
  spaceApi.profile(P.priya, { status: 'On site', emoji: '🦺', until: realNow() + 4 * 3_600_000 })
  spaceApi.profile(P.wen, { status: 'In Singapore', emoji: '🌏' })
  maya.postControl({ t: 'vouch', person: who('priya'), on: true } as never)
  for (const k of ['sam', 'tomas']) await until(k + ' sees the channel', () => P[k].convs.has(conv['site-visits']))
  P.sam.huddle(conv['site-visits'], true)
  await until('the huddle is known', () => P.tomas.huddles.get(P.tomas.channelOf(conv['site-visits']).stream)?.size)
  P.tomas.huddle(conv['site-visits'], true)
  for (const k in P) if (k !== 'maya' && k !== 'ines' && k !== 'jonas') P[k].setActive(k !== 'wen')

  if (opts.live) alive(maya, P, conv)
  return { hub, id, me: maya, people: P, keeper, net, conv, async stop() { for (const k in P) if (k !== 'maya' && k !== 'ines' && k !== 'jonas') await P[k].stop(); await keeper.stop(); await hub.close(); Date.now = realNow } }
}

/** The others answer a little, so that typing, replies and reactions can be seen. */
function alive(maya: Workspace, P: Record<string, Workspace>, conv: Record<string, string>) {
  const lines = ['On it.', 'Good. I will write it into the plan.', 'Give me ten minutes, I am on the quay.', 'Yes, that works for me.']
  const seen = new Set<string>(maya.db.all('SELECT id FROM messages').map(r => r.id))
  let n = 0
  maya.events.on('change', (topics: string[]) => {
    if (!topics.some(t => t.startsWith('conv:') || t.startsWith('thread:'))) return
    for (const m of maya.db.all('SELECT id,conv,thread,person,sys FROM messages WHERE person=? ORDER BY hlc DESC LIMIT 3', maya.myPerson)) {
      if (seen.has(m.id)) continue
      seen.add(m.id)
      if (m.sys) continue
      const c = maya.channelOf(m.conv), online = ['priya', 'sam', 'tomas', 'wen'].filter(k => P[k].convs.has(m.conv))
      const k = online[n++ % online.length]
      if (!k) continue
      if (c.kind === 'dm' || m.thread) {
        setTimeout(() => P[k].setTyping(m.conv, true, m.thread), 900)
        setTimeout(() => { P[k].setTyping(m.conv, false, m.thread); P[k].send(m.conv, { text: lines[n % lines.length], thread: m.thread || undefined }) }, 3600)
      } else setTimeout(() => { if (P[k].db.get('SELECT 1 x FROM messages WHERE id=?', m.id)) P[k].react(m.id, ['👍', '🙌', '✅'][n % 3], true) }, 1500)
    }
  })
}
