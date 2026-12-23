/**
 * The desktop app, driven for real: two copies of it join each other, share a screen,
 * live in the tray, open links, and keep their keys locked.
 *
 *   npm run build && npm run test:desktop
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = resolve(fileURLToPath(new URL('../../', import.meta.url))), out = join(root, 'test/ui/out')
// Pass a path to a packaged Muster to test that instead of the build in dist/.
const packaged = process.argv[2], exe = packaged ?? createRequire(import.meta.url)('electron'), args = packaged ? [] : [root]
mkdirSync(out, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'muster-desk-')), sleep = ms => new Promise(ok => setTimeout(ok, ms)), apps = new Set()
const env = who => ({ ...process.env, MUSTER_DIR: join(tmp, who), MUSTER_NO_RELAYS: '1', MUSTER_TEST: '1' })
const boot = async who => {
  const app = await _electron.launch({ executablePath: exe, args: [...args, '--use-fake-device-for-media-stream'], env: env(who), timeout: 30_000 })
  apps.add(app)
  app.once('close', () => apps.delete(app))
  const page = await app.firstWindow()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', e => errors.push(`${who}: ${e.stack ?? e}`))
  return { who, app, page }
}
const errors = [], began = Date.now()
let failed = 0
const step = async (name, f) => {
  if (failed) return
  const t = Date.now()
  try { await f(); console.log(`ok    desktop ${name}  ${((Date.now() - t) / 1000).toFixed(1)} s`) } catch (e) { failed++; console.log(`FAIL  desktop ${name}\n${String(e.message ?? e).split('\n').slice(0, 12).join('\n')}`); for (const x of [maya, sam]) await x?.page.screenshot({ path: join(out, `fail-desktop-${x.who}.png`) }).catch(() => {}) }
}
const expect = (ok, why) => { if (!ok) throw new Error(why) }
const until = async (why, f, ms = 12_000) => { for (const end = Date.now() + ms; ;) { try { const v = await f(); if (v) return v } catch { /* not yet */ } if (Date.now() > end) throw new Error('Timed out: ' + why); await sleep(150) } }
let maya, sam, link = '', lockedLater

await step('it opens to the first screen', async () => {
  ;[maya, sam] = await Promise.all([boot('Maya'), boot('Sam')])
  await maya.page.getByLabel('Your name').fill('Maya'); await maya.page.getByLabel('Workspace name').fill('Tidewater')
  await maya.page.getByRole('button', { name: 'Create workspace' }).click()
  await maya.page.locator('.side').waitFor()
})
await step('the page cannot reach Node, and the bridge is small', async () => {
  const r = await maya.page.evaluate(() => ({ req: typeof require, proc: typeof process, keys: Object.keys(window.shell).sort().join() }))
  expect(r.req === 'undefined' && r.proc === 'undefined', 'Node is reachable from the page')
  expect(r.keys === 'badge,focused,notify,onOpen,onScreens,platform,startup', 'the bridge changed: ' + r.keys)
})
await step('keys on disk are locked by the operating system', async () => {
  const dir = join(tmp, 'Maya/data/spaces'), f = readdirSync(dir)[0], all = readdirSync(join(dir, f)).filter(n => n.endsWith('.json')).map(n => JSON.parse(readFileSync(join(dir, f, n), 'utf8')))[0]
  const can = await maya.app.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable())
  for (const k of ['device', 'identity', 'node', 'disc']) expect(/^k:[\w-]+:/.test(all[k]), k + ' is stored in the open')
  if (can) lockedLater = until('the system takes over the key', () => { const { keys } = JSON.parse(readFileSync(join(tmp, 'Maya/lock.json'), 'utf8')); return keys.length === 1 && keys[0].os && !keys[0].raw }, 20_000)
})
await step('a link opened from outside lands in the running app', async () => {
  await maya.page.locator('.rail .item', { hasText: 'People' }).click(); await maya.page.getByRole('button', { name: 'Invite people' }).first().click()
  await maya.page.locator('dialog[open]').getByRole('button', { name: 'Make a link' }).click()
  link = (await maya.page.locator('dialog[open]').getByText(/^muster:\/\/join/).textContent()).trim()
  await maya.page.locator('dialog[open]').getByRole('button', { name: 'Done' }).click()
  // What the system does when someone clicks a muster:// link while Muster runs: it starts a second copy with the link.
  const second = spawn(exe, [...args, link], { env: env('Sam'), stdio: 'ignore' })
  await new Promise(ok => second.once('exit', ok))
  await sam.page.getByText('Maya invited you').waitFor()
  await sam.page.locator('.form button.gold').click()
  await sam.page.getByLabel('Your name').fill('Sam'); await sam.page.getByRole('button', { name: 'Start reading' }).click({ timeout: 40_000 })
  await sam.page.locator('.side .nav', { hasText: 'general' }).waitFor()
})
await step('closing the window keeps it running in the tray, and a mention still gets through', async () => {
  await sam.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await until('the window hides', () => sam.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1 && !BrowserWindow.getAllWindows()[0].isVisible()))
  await maya.page.locator('.side .nav', { hasText: 'general' }).click()
  await maya.page.locator('.main .area .tiptap').first().click(); await maya.page.keyboard.type('@Sa'); await maya.page.locator('.menu .mi', { hasText: 'Sam' }).waitFor(); await maya.page.keyboard.press('Enter'); await maya.page.keyboard.type('crane at six'); await maya.page.keyboard.press('Enter')
  const n = await until('a notification', () => sam.app.evaluate(() => globalThis.muster.notes.find(x => /crane at six/.test(x.body))))
  expect(/Maya/.test(n.title), 'the title does not say who: ' + n.title)
  await sam.app.evaluate(() => globalThis.muster.show())
})
await step('a screen can be picked and is shared', async () => {
  await maya.page.locator('.head').getByRole('button', { name: /Huddle/ }).first().click()
  await sam.page.locator('.side .nav', { hasText: 'general' }).click(); await sam.page.locator('.head').getByRole('button', { name: /Join/ }).first().click()
  await until('both are in', async () => (await maya.page.locator('.call .seat').count()) === 2 && !/connecting/.test(await maya.page.locator('.call .stage').textContent()))
  await maya.page.locator('.ctl button', { hasText: 'Share' }).click()
  const d = maya.page.locator('dialog[open]', { hasText: 'Share your screen' })
  await d.locator('.screens button').first().waitFor()
  await d.getByRole('button', { name: 'Share' }).click()
  await sam.page.getByText("Maya's screen").waitFor()
  await until('the picture arrives', () => sam.page.locator('.call video.fit').first().evaluate(v => v.videoWidth > 300))
  await maya.page.locator('.ctl .red').click(); await sam.page.locator('.ctl .red').click()
})
await step('saying no to sharing does no harm', async () => {
  await maya.page.locator('.head').getByRole('button', { name: /Huddle/ }).first().click()
  await maya.page.locator('.ctl button', { hasText: 'Share' }).click()
  await maya.page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click()
  await sleep(400)
  expect(await maya.page.locator('.call .seat').count() === 1 && !(await maya.page.locator('.call video.fit').count()), 'the call broke')
  await maya.page.locator('.ctl .red').click()
})
await step('the system has taken over the key by now', () => lockedLater)
await step('it quits cleanly and comes back with everything', async () => {
  const p = maya.app.process(), gone = new Promise(ok => p.once('exit', ok))
  await maya.app.evaluate(() => { setTimeout(() => globalThis.muster.quit(), 50) })
  expect(await Promise.race([gone.then(() => true), sleep(9000)]), 'it did not quit')
  maya = await boot('Maya')
  await maya.page.locator('.side .nav', { hasText: 'general' }).click()
  await maya.page.locator('.msgs').getByText('crane at six').waitFor()
  await maya.page.screenshot({ path: join(out, 'desktop.png') })
})
if (errors.length) { failed++; console.log('FAIL  errors in the page\n' + [...new Set(errors)].slice(0, 5).join('\n')) }
await Promise.all([...apps].map(a => Promise.race([a.close(), sleep(6000)]).catch(() => {})))
for (const a of apps) a.process().kill()
await sleep(400)
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { /* Windows may still hold a file */ }
console.log(`\n${failed ? 'Failed' : 'All passed'} in ${((Date.now() - began) / 1000).toFixed(0)} s`)
process.exit(failed ? 1 : 0)
