/**
 * The packaged app, as people get it: two copies start, join, talk, and come back after a restart.
 * Its debugging switches are off, so this drives the page only.
 *
 *   npx electron-builder --dir && node test/ui/packaged.mjs
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = resolve(fileURLToPath(new URL('../../', import.meta.url))), out = join(root, 'test/ui/out')
const exe = process.argv[2] ?? join(root, { win32: 'release/win-unpacked/Muster.exe', darwin: 'release/mac-arm64/Muster.app/Contents/MacOS/Muster', linux: 'release/linux-unpacked/distributed-slack' }[process.platform])
mkdirSync(out, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'muster-pack-')), sleep = ms => new Promise(ok => setTimeout(ok, ms)), running = new Set(), began = Date.now()
const free = () => new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) })
async function boot(who) {
  const port = await free(), p = spawn(exe, [`--remote-debugging-port=${port}`], { env: { ...process.env, MUSTER_DIR: join(tmp, who), MUSTER_NO_RELAYS: '1', MUSTER_TEST: '1' }, stdio: 'ignore' })
  running.add(p)
  p.once('exit', () => running.delete(p))
  let b
  for (let n = 0; ; n++) { try { b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); if (b.contexts()[0]?.pages().length) break; await b.close() } catch { /* starting */ } if (n > 60) throw new Error('The app did not open a window'); await sleep(250) }
  const page = b.contexts()[0].pages()[0]
  page.setDefaultTimeout(12_000)
  return { p, b, page }
}
const say = async (x, text) => { await x.page.locator('.side .nav', { hasText: 'general' }).click(); await x.page.locator('.main .area .tiptap').first().click(); await x.page.keyboard.type(text); await x.page.keyboard.press('Enter') }
let code = 0, maya, sam
try {
  ;[maya, sam] = await Promise.all([boot('Maya'), boot('Sam')])
  await maya.page.getByLabel('Your name').fill('Maya'); await maya.page.getByLabel('Workspace name').fill('Tidewater'); await maya.page.getByRole('button', { name: 'Create workspace' }).click()
  await maya.page.locator('.rail .item', { hasText: 'People' }).click(); await maya.page.getByRole('button', { name: 'Invite people' }).first().click(); await maya.page.locator('dialog[open]').getByRole('button', { name: 'Make a link' }).click()
  const link = (await maya.page.locator('dialog[open]').getByText(/^muster:\/\/join/).textContent()).trim()
  await maya.page.locator('dialog[open]').getByRole('button', { name: 'Done' }).click()
  await sam.page.getByRole('button', { name: 'Join with a link' }).click(); await sam.page.getByRole('textbox').first().fill(link); await sam.page.locator('.form button.gold').click()
  await sam.page.getByLabel('Your name').fill('Sam'); await sam.page.getByRole('button', { name: 'Start reading' }).click()
  await say(maya, 'Crane at six'); await sam.page.locator('.side .nav', { hasText: 'general' }).click(); await sam.page.locator('.msgs').getByText('Crane at six').waitFor()
  await say(sam, 'On my way'); await maya.page.locator('.msgs').getByText('On my way').waitFor()
  console.log('ok    packaged two copies join and talk')
  // Killed, not closed: what a power cut does.
  const gone = new Promise(ok => maya.p.once('exit', ok)); maya.p.kill(); await gone; await sleep(500)
  maya = await boot('Maya')
  await maya.page.locator('.side .nav', { hasText: 'general' }).click(); await maya.page.locator('.msgs').getByText('On my way').waitFor()
  await say(maya, 'Back again'); await sam.page.locator('.msgs').getByText('Back again').waitFor()
  await maya.page.screenshot({ path: join(out, 'packaged.png') })
  console.log('ok    packaged it survives being killed, and reconnects')
} catch (e) { code = 1; console.log('FAIL  packaged\n' + String(e.message ?? e).slice(0, 900)); for (const [n, x] of [['maya', maya], ['sam', sam]]) await x?.page.screenshot({ path: join(out, `fail-packaged-${n}.png`) }).catch(() => {}) }
for (const p of running) p.kill()
await sleep(700)
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { /* Windows may still hold a file */ }
console.log(`\n${code ? 'Failed' : 'All passed'} in ${((Date.now() - began) / 1000).toFixed(0)} s`)
process.exit(code)
