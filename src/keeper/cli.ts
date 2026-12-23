/** Runs an always-on device: node src/keeper/cli.ts pair <code>, then node src/keeper/cli.ts */
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { random, unb64 } from '../core/bytes.ts'
import { irohTransport, type NetMode } from '../core/transport.ts'
import { Keeper } from './keeper.ts'

const HELP = `An always-on device keeps messages for people who are away. It cannot read them.

  keeper pair <code>   Connect to a workspace. Get the code in Muster under Settings, Always-on device.
  keeper               Start again after a restart.

Options
  --name <name>        What people see. Default: this computer's name.
  --space <GB>         The most disk space to use. Default: 20.
  --dir <folder>       Where to store things. Default: ~/.muster-keeper
  --port <number>      A fixed UDP port, if you open one in your router.
  --relay <url>        Use your own relay. Repeat for more than one.
  --no-relays          Only connect directly. Everyone must be able to reach this device's address.
`
const { values: a, positionals: [verb, code] } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, space: { type: 'string' }, dir: { type: 'string' }, port: { type: 'string' }, relay: { type: 'string', multiple: true }, 'no-relays': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
})
const fail = (m: string): never => { console.error(m); process.exit(1) }
if (a.help || (verb && verb !== 'pair')) { console.log(HELP); process.exit(a.help ? 0 : 1) }

const dir = a.dir ?? join(homedir(), '.muster-keeper')
const space = Number(a.space ?? 20)
if (!(space > 0)) fail('--space needs a number of gigabytes, such as 20.')
const mode: NetMode = { relays: a['no-relays'] ? 'off' : a.relay?.length ? a.relay : 'default', port: Number(a.port) || undefined }

let keeper: Keeper
if (verb === 'pair') {
  if (!code) fail('Add the code from Muster: keeper pair muster-pair:...')
  if (Keeper.exists(dir)) fail(`${dir} already serves a workspace. Choose another folder with --dir.`)
  const node = random(32), net = await irohTransport(node, mode)
  console.log('Connecting to Muster...')
  try {
    keeper = await Keeper.pair(dir, code, { name: (a.name ?? hostname()).slice(0, 40), quota: space * 2 ** 30, node, net })
  } catch (e) { await net.close().catch(() => {}); fail((e as Error).message) }
  console.log('Paired.')
} else {
  if (!Keeper.exists(dir)) fail(`There is no workspace in ${dir} yet.\n\n${HELP}`)
  keeper = Keeper.load(dir)
  if (a.space) keeper.conf.quota = space * 2 ** 30
  await keeper.start(await irohTransport(unb64(keeper.conf.node), mode))
}

keeper!.findNearby()

const size = (n: number) => (n < 1 << 20 ? Math.round(n / 1024) + ' KB' : n < 2 ** 30 ? (n / (1 << 20)).toFixed(1) + ' MB' : (n / 2 ** 30).toFixed(2) + ' GB')
let said = ''
const report = () => {
  const s = `${keeper!.links.size} connected, ${size(keeper!.used())} of ${size(keeper!.conf.quota)} used`
  if (s !== said) console.log(`${new Date().toLocaleTimeString()}  ${said = s}`)
}
console.log(`${keeper!.conf.name} is on. Leave this running. Press Ctrl+C to stop.`)
setInterval(report, 5000)
let stopping = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { if (stopping) return; stopping = true; void keeper!.stop().finally(() => process.exit(0)) })
