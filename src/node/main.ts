/** Runs Muster without the desktop shell and prints an address to open in a browser. */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Hub } from './hub.ts'
import { serve } from './server.ts'

const { values: a } = parseArgs({ options: { dir: { type: 'string' }, port: { type: 'string' }, token: { type: 'string' }, 'no-relays': { type: 'boolean' }, log: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
if (a.help) {
  console.log('Usage: node dist/server.mjs [--dir folder] [--port 4400] [--no-relays] [--log]')
  process.exit(0)
}
const here = dirname(fileURLToPath(import.meta.url))
const ui = [join(here, 'ui'), join(here, '../../dist/ui')].find(existsSync)
if (!ui) throw new Error('The interface has not been built. Run: npm run build')
const hub = await Hub.open(a.dir ?? join(homedir(), '.muster'), { relays: a['no-relays'] ? 'off' : undefined, log: a.log ? console.error : undefined })
const s = await serve(hub, { ui, port: Number(a.port) || 0, token: a.token })
console.log('Muster is running. Open this address in your browser:\n\n  ' + s.url + '\n\nIt works on this computer only. Press Ctrl+C to stop.')
let stopping = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { if (stopping) return; stopping = true; await s.close(); await hub.close(); process.exit(0) })
