/** Opens the app as Maya, with six colleagues running beside her. Nothing leaves this computer. */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '../src/node/server.ts'
import { team } from './team.ts'

const ui = join(import.meta.dirname, '../dist/ui')
if (!existsSync(ui)) { console.error('Build the interface first: npm run build'); process.exit(1) }
const dir = mkdtempSync(join(tmpdir(), 'muster-demo-'))
const d = await team(dir, { live: true })
const s = await serve(d.hub, { ui, port: Number(process.env.PORT) || 0, token: process.env.MUSTER_TOKEN })
console.log(`The demo is ready. Open this address in your browser:\n\n  ${s.url}\n\nYou are Maya. The other six are scripted, but each one is a real peer with its own keys and storage.\nPress Ctrl+C to stop. Everything is deleted then.`)
let stopping = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { if (stopping) return; stopping = true; await s.close(); await d.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit(0) })
