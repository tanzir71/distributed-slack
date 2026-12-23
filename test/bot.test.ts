/** The bot, run the way people run it, over a real connection between two programs. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { b64, random } from '../src/core/bytes.ts'
import { irohTransport } from '../src/core/transport.ts'
import { Workspace } from '../src/core/workspace.ts'
import { chan, has, open, root, until, views } from './sim.ts'

test('a bot joins with an invite and posts what other programs send it', { timeout: 60_000 }, async t => {
  const secret = random(32), net = await irohTransport(secret, { relays: 'off' })
  const w = Workspace.create(join(root, 'bot-host'), { name: 'Tidewater', person: 'Maya', device: 'laptop', node: { id: net.id, secret } }, { lan: false })
  await w.start(net)
  open.add(w)
  let out = ''
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  const bot = spawn(process.execPath, ['src/bot/cli.ts', 'join', w.createInvite({ uses: 1 }).link, '--name', 'Builds', '--port', String(port), '--dir', join(root, 'bot'), '--no-relays'], { stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => new Promise(ok => { bot.once('exit', ok); if (!bot.kill()) ok(0) }))
  bot.stdout.on('data', d => { out += d }); bot.stderr.on('data', d => { out += d })
  await until('the bot is ready', () => /Bearer (\S+?)"/.test(out), 40_000).catch(e => { throw new Error(e.message + '\n' + out) })
  const token = /Bearer (\S+?)"/.exec(out)![1]
  const post = async (path: string, body: string, auth = 'Bearer ' + token, method = 'POST') => (await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { authorization: auth }, ...(method === 'POST' ? { body } : {}) })).status
  assert.equal(await post('/general', 'Build 214 passed'), 200)
  await until('it arrives', () => has(w, 'Build 214 passed'), 10_000)
  assert.equal(await post('/%23general', JSON.stringify({ text: 'From a webhook' })), 200)
  await until('that arrives too', () => has(w, 'From a webhook'), 10_000)
  const m = views.messages(w, { conv: chan(w) }).list.find(x => x.text === 'Build 214 passed')!
  assert.deepEqual([w.state.people.get(m.person)!.name, w.state.people.get(m.person)!.bot], ['Builds', true])
  assert.deepEqual([await post('/general', 'x', 'Bearer wrong'), await post('/general', 'x', ''), await post('/nope', 'x'), await post('/general', ' '), await post('/general', 'x'.repeat(41_000)), await post('/general', '', undefined, 'GET')], [401, 401, 404, 400, 413, 405])
})
