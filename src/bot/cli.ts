/**
 * A member that posts what other programs send it over HTTP.
 * It joins with an invite like anyone else, so it can only read and write where it has been added.
 */
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { random, randomId } from '../core/bytes.ts'
import { irohTransport, type NetMode } from '../core/transport.ts'
import { Workspace } from '../core/workspace.ts'

const HELP = `Posts messages into Muster from other programs.

  bot join <invite link> --name Builds   Join a workspace as a bot.
  bot                                    Start again after a restart.

Then send it messages from the same computer:

  curl http://127.0.0.1:4500/general -H "Authorization: Bearer <token>" -d "Build 214 passed"

A JSON body with "text" works too, so tools that post to Slack webhooks can use it.

Options
  --name <name>    What people see. Default: Bot.
  --port <number>  The port to listen on. Default: 4500.
  --dir <folder>   Where to store things. Default: ~/.muster-bot
  --no-relays      Only connect directly.
`
const { values: a, positionals: [verb, link] } = parseArgs({ allowPositionals: true, options: { name: { type: 'string' }, port: { type: 'string' }, dir: { type: 'string' }, 'no-relays': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
const fail = (m: string): never => { console.error(m); process.exit(1) }
if (a.help || (verb && verb !== 'join')) { console.log(HELP); process.exit(a.help ? 0 : 1) }

const dir = a.dir ?? join(homedir(), '.muster-bot'), mode: NetMode = { relays: a['no-relays'] ? 'off' : 'default' }
let w: Workspace
if (verb === 'join') {
  if (!link) fail('Add an invite link: bot join "muster://..." --name Builds')
  if (Workspace.exists(dir)) fail(`${dir} is already in a workspace. Choose another folder with --dir.`)
  const secret = random(32), net = await irohTransport(secret, mode)
  w = Workspace.join(dir, link, { id: net.id, secret }, {})
  await w.start(net)
  console.log('Connecting...')
  for (const end = Date.now() + 60_000; !w.canFinish(); await new Promise(ok => setTimeout(ok, 200))) {
    if (Date.now() > end) { await w.stop(); fail('Nobody in that workspace answered. Someone has to be online. The invite may also have run out.') }
  }
  w.finish({ person: (a.name ?? 'Bot').slice(0, 60), device: 'bot', bot: true })
} else {
  if (!Workspace.exists(dir)) fail(`There is no workspace in ${dir} yet.\n\n${HELP}`)
  w = new Workspace(dir, Workspace.read(dir), {})
  await w.start(await irohTransport(w.nodeSecret(), mode))
}

// Its channels and their keys arrive a moment after it joins.
for (const end = Date.now() + 20_000; !w.canPost() && Date.now() < end; await new Promise(ok => setTimeout(ok, 100)));

const tokenFile = join(dir, 'token')
if (!existsSync(tokenFile)) { mkdirSync(dir, { recursive: true }); writeFileSync(tokenFile, randomId(24), { mode: 0o600 }) }
const token = readFileSync(tokenFile, 'utf8').trim()
const allowed = (h = '') => { const x = Buffer.from(h), y = Buffer.from('Bearer ' + token); return x.length === y.length && timingSafeEqual(x, y) }

const http = createServer(async (req, res) => {
  const end = (code: number, text: string) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text + '\n') }
  try {
    if (req.method !== 'POST') return end(405, 'Send a POST with the message as the body.')
    // A web page cannot set this header without asking first, and this server never says yes.
    if (!allowed(req.headers.authorization)) return end(401, 'The token is missing or wrong.')
    let body = ''
    for await (const c of req.setEncoding('utf8')) if ((body += c).length > 40_000) return end(413, 'That message is too long.')
    let text = body.trim()
    if (text.startsWith('{')) try { const j = JSON.parse(text); if (typeof j.text === 'string') text = j.text } catch { /* plain text that starts with a brace */ }
    if (!text) return end(400, 'The message is empty.')
    const name = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname.slice(1)).replace(/^#/, '')
    const c = [...w.channels.values()].find(c => c.kind !== 'dm' && c.name === name && !c.archived)
    if (!c) return end(404, `This bot is not in a channel called "${name}".`)
    w.send(c.conv, { text })
    end(200, 'ok')
  } catch (e) { end(500, (e as Error).message) }
})
const port = Number(a.port) || 4500
http.once('error', e => fail((e as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `Port ${port} is in use. Choose another with --port.` : e.message))
http.listen(port, '127.0.0.1', () => console.log(`${w.state.people.get(w.myPerson)?.name ?? 'The bot'} is in ${w.state.name}.\n\n  curl http://127.0.0.1:${port}/general -H "Authorization: Bearer ${token}" -d "Hello"\n\nPress Ctrl+C to stop.`))
let stopping = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { if (stopping) return; stopping = true; http.close(); void w.stop().finally(() => process.exit(0)) })
