/** Moving in from Slack, and moving out again. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Writable } from 'node:stream'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { exportAll } from '../src/node/export.ts'
import { convert, importSlack } from '../src/node/slack.ts'
import { chan, Team, until, views } from './sim.ts'

const zip = (f: Record<string, unknown>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(typeof v === 'string' ? v : JSON.stringify(v))])))
const at = (s: number) => (1_700_000_000 + s) + '.000100'

test('Slack text becomes text that reads the same here', () => {
  const n = (id: string) => ({ U1: 'Dana Wu' })[id] ?? 'Someone'
  for (const [from, to] of [
    ['*bold* and _slanted_ and ~gone~', '**bold** and _slanted_ and ~~gone~~'], ['2*3*4', '2*3*4'], ['<@U1> see <#C9|drawings>', '@Dana Wu see #drawings'], ['<!here> and <!channel>', '@here and @channel'],
    ['<https://a.example/x|the plan> or <https://a.example/y>', '[the plan](https://a.example/x) or https://a.example/y'], ['`*not bold* &lt;b&gt;`', '`*not bold* <b>`'], ['a &amp;lt; b', 'a &lt; b'],
  ]) assert.equal(convert(from, n), to)
})

test('an export from Slack comes in with names, times and threads, and everything can leave again', async () => {
  const t = new Team(), a = await t.create('Maya')
  const slack = zip({
    'channels.json': [{ name: 'drawings', topic: { value: 'Latest sets' } }, { name: 'general' }], 'users.json': [{ id: 'U1', name: 'dana', profile: { real_name: 'Dana Wu', display_name: '' } }],
    'drawings/2023-11-14.json': [
      { type: 'message', user: 'U1', text: 'Set *C* is up', ts: at(0), thread_ts: at(0) }, { type: 'message', subtype: 'channel_join', user: 'U1', text: 'joined', ts: at(1) },
      { type: 'message', user: 'U9', text: 'Thanks', ts: at(5), thread_ts: at(0) }, { type: 'message', user: 'U1', text: '', ts: at(9), files: [{ name: 'c.pdf', url_private: 'https://files.example/c.pdf' }] },
    ],
    'general/2023-11-15.json': [{ type: 'message', username: 'Builds', text: 'Green', ts: at(90_000) }],
    '__MACOSX/channels.json': 'junk',
  })
  const ticks: number[] = []
  assert.deepEqual(await importSlack(a, slack, n => ticks.push(n)), { channels: 2, messages: 4 })
  assert.equal(ticks.at(-1), 4)
  const list = views.messages(a, { conv: chan(a, 'drawings') }).list.filter(m => !m.sys)
  assert.deepEqual(list.map(m => [m.as, m.text]), [['Dana Wu', 'Set **C** is up'], ['Dana Wu', '[c.pdf](https://files.example/c.pdf)']])
  assert.equal(list[0].at, 1_700_000_000_000)
  assert.deepEqual(views.thread(a, { root: list[0].id })!.replies.map(m => [m.as, m.text]), [['Someone', 'Thanks']])
  assert.equal([...a.channels.values()].filter(c => c.name === 'general').length, 1, 'a channel with the same name is reused')

  const f = await a.files.add({ name: 'levels.csv', mime: 'text/csv' }, (async function* () { yield strToU8('1,2,3') })())
  a.send(chan(a), { text: 'Our own words', files: [f] })
  const b = await t.join(a.createInvite({}).link, 'Ben')
  const dm = b.direct([b.myPerson]), secret = 'only for Ben'
  b.send(dm, { text: secret })
  await until('synced', () => a.links.size === 1)
  const parts: Buffer[] = []
  const out = new Writable({ highWaterMark: 64, write(c, _e, ok) { parts.push(Buffer.from(c)); setImmediate(ok) } }), done = new Promise(ok => out.on('finish', ok))
  await exportAll(a, out)
  await done
  const files = unzipSync(Buffer.concat(parts)), text = Object.values(files).map(x => strFromU8(x)).join('\n')
  assert.ok(files['workspace.json'] && files['Channels/drawings.json'] && files['Channels/general.json'], Object.keys(files).join())
  assert.equal(strFromU8(files['Files/levels.csv']), '1,2,3')
  assert.match(strFromU8(files['Channels/general.json']), /Our own words/)
  assert.ok(!text.includes(secret))
})

test('a file that is not an export is refused in plain words', async () => {
  const a = await new Team().create('Maya')
  await assert.rejects(importSlack(a, strToU8('not a zip'), () => {}), /could not be read/)
  await assert.rejects(importSlack(a, zip({ 'other.json': [] }), () => {}), /no channels\.json/)
})
