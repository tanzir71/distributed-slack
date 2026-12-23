/**
 * End to end: real programs, real peer-to-peer connections, and a real browser for each person.
 * Nothing is mocked and no relay is used, so this also works with no internet.
 *
 *   npm run build && npm run test:ui            all parts, side by side
 *   npm run test:ui -- talk                     one part
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../../', import.meta.url)), out = join(root, 'test/ui/out')
if (!existsSync(join(root, 'dist/server.mjs'))) { console.error('Run npm run build first.'); process.exit(1) }
mkdirSync(out, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'muster-ui-'))
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
const running = new Set(), cast = {}
const BOT = 20_000 + Math.floor(Math.random() * 20_000)
const sleep = ms => new Promise(ok => setTimeout(ok, ms))

/** Starts a program and waits for a line that matches. */
function start(args, ready) {
  const p = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
  running.add(p)
  p.once('exit', () => running.delete(p))
  let text = ''
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`${args.slice(0, 2).join(' ')} did not start:\n${text}`)), 40_000)
    const see = d => { text += d; const m = ready.exec(text); if (m) { clearTimeout(t); ok({ p, m, text: () => text }) } }
    p.stdout.on('data', see); p.stderr.on('data', see)
    p.once('exit', c => { clearTimeout(t); no(new Error(`${args.slice(0, 2).join(' ')} stopped with ${c}:\n${text}`)) })
  })
}
const stop = p => new Promise(ok => { if (p.exitCode !== null) return ok(); p.once('exit', ok); p.kill() })

/** One person: their own program and their own browser window. */
async function person(part, name) {
  const me = { name, errors: [], dir: join(tmp, part, name) }
  me.boot = async () => {
    const s = await start(['dist/server.mjs', '--dir', me.dir, '--no-relays'], /(http:\/\/127\.0\.0\.1:\d+\/open\?t=\S+)/)
    me.proc = s.p
    me.ctx ??= await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write', 'notifications', 'microphone', 'camera'] })
    // So the test can ask WebRTC how a call is really doing.
    if (!me.page) await me.ctx.addInitScript(() => { window.pcs = []; const P = RTCPeerConnection; window.RTCPeerConnection = class extends P { constructor(...a) { super(...a); window.pcs.push(this) } } })
    me.page ??= await me.ctx.newPage()
    me.page.setDefaultTimeout(15_000)
    if (!me.listening) { me.listening = true; me.page.on('pageerror', e => me.errors.push(String(e.stack ?? e))); me.page.on('console', m => { if (m.type() === 'error' && !/ERR_CONNECTION|WebSocket|Failed to load resource/.test(m.text())) me.errors.push(m.text()) }) }
    await me.page.goto(s.m[1])
  }
  me.quit = () => stop(me.proc)
  me.nav = t => me.page.locator('.side .nav', { hasText: t }).first()
  me.open = async t => { await me.nav(t).click(); await me.page.locator('.main .head h3', { hasText: t }).waitFor() }
  me.box = () => me.page.locator('.main > .view .area .tiptap').first()
  me.write = async t => { await me.box().click(); await me.page.keyboard.type(t); await me.page.keyboard.press('Enter') }
  me.sees = (t, a = {}) => me.page.locator(a.in ?? '.msgs').getByText(t, { exact: false }).first().waitFor({ timeout: a.timeout ?? 20_000 })
  me.msg = t => me.page.locator('.msgs .msg', { hasText: t }).last()
  me.dialog = () => me.page.locator('dialog[open]').last()
  me.settings = async tab => { await me.page.keyboard.press('Escape'); await me.page.keyboard.press('Control+,'); await me.page.locator('.set nav .nav', { hasText: tab }).click() }
  ;(cast[part] ??= []).push(me)
  await me.boot()
  return me
}
async function create(p, ws) {
  await p.page.getByLabel('Your name').fill(p.name)
  await p.page.getByLabel('Workspace name').fill(ws)
  await p.page.getByRole('button', { name: 'Create workspace' }).click()
  await p.page.locator('.side').waitFor()
}
async function invite(p, a = {}) {
  await p.page.locator('.rail .item', { hasText: 'People' }).click()
  await p.page.getByRole('button', { name: 'Invite people' }).first().click()
  if (a.guest) { await p.dialog().getByRole('radio', { name: 'Guest' }).first().click(); await p.dialog().locator('.opts button', { hasText: a.guest }).click() }
  await p.dialog().getByRole('button', { name: 'Make a link' }).click()
  const link = await p.dialog().getByText(/^muster:\/\/join/).textContent()
  await p.dialog().getByRole('button', { name: 'Done' }).click()
  return link.trim()
}
async function join_(p, link, a = {}) {
  await p.page.getByRole('button', { name: a.kind ?? 'Join with a link' }).click()
  await p.page.locator('.form input').fill(link)
  await p.page.locator('.form button.go').click()
  if (!a.own) await p.page.getByLabel('Your name').fill(p.name)
  const go = p.page.getByRole('button', { name: a.own ? /^Continue as/ : 'Start reading' })
  await go.waitFor({ timeout: 40_000 })
  await go.click({ timeout: 40_000 })
  await p.page.locator('.side').waitFor()
}
const expect = (ok, why) => { if (!ok) throw new Error(why) }
async function until(why, f, ms = 20_000) {
  const end = Date.now() + ms
  let last
  for (;;) { try { last = await f(); if (last) return last } catch (e) { last = e.message } if (Date.now() > end) throw new Error(`Timed out: ${why} (last: ${JSON.stringify(last)})`); await sleep(150) }
}

const PARTS = {
  /** Two people use every part of the app together. */
  async talk(step) {
    const [maya, sam] = await Promise.all([person('talk', 'Maya'), person('talk', 'Sam')])
    await step('one person makes a workspace', () => create(maya, 'Tidewater'))
    await step('another joins with a link', async () => { await join_(sam, await invite(maya)); await sam.nav('general').waitFor() })
    await step('a formatted message arrives', async () => {
      await maya.open('general'); await sam.open('general')
      await maya.write('The crane is **booked** for `06:40`')
      await sam.sees('The crane is')
      expect(await sam.msg('The crane is').locator('strong, b').textContent() === 'booked', 'bold was lost')
      expect(await sam.msg('The crane is').locator('code').textContent() === '06:40', 'code was lost')
    })
    await step('the sender sees whose devices have it, and that the record checks out', async () => {
      await maya.msg('The crane is').hover(); await maya.msg('The crane is').getByRole('button', { name: 'Details and proof' }).click()
      const p = maya.page.locator('.panel')
      await until('both devices have said so', async () => /2 of 2 devices/.test(await p.textContent()))
      const t = await p.textContent()
      expect(/Signed by/.test(t) && /Everyone has it/.test(t) && !(await p.locator('.chk.bad').count()), 'the proof is missing: ' + t.slice(0, 200))
      // Nothing under a message that has reached everyone.
      expect(!(await maya.msg('The crane is').locator('.reach').count()), 'a finished message still shows a status')
      await maya.page.keyboard.press('Escape')
    })
    await step('the network pages agree with that', async () => {
      await maya.page.locator('.rail .item', { hasText: 'Network' }).click()
      await until('every device has everything', async () => /All 2 devices have everything/.test(await maya.page.locator('.net').textContent()))
      await maya.page.getByRole('button', { name: 'Check the whole log' }).click()
      await maya.page.getByText(/Every signature and hash matches/).waitFor()
      for (const [tab, want] of [['Coverage', /Every channel is complete on every device/], ['Activity', /Joined with/], ['Keys and trust', /You have checked 0 of 1 teammate/]]) {
        await maya.page.locator('.head .tabs .t', { hasText: tab }).click()
        await until(tab + ' has loaded', async () => want.test(await maya.page.locator('.net').textContent()))
      }
      await maya.page.locator('.head .tabs .t', { hasText: 'Activity' }).click()
      await maya.page.locator('.tbl tbody tr', { hasText: 'Joined with' }).first().click()
      await until('the record opens', async () => /Signed by/.test(await maya.page.locator('.panel').textContent()))
      await maya.page.keyboard.press('Escape'); await maya.open('general')
    })
    await step('typing shows on the other side', async () => {
      await sam.box().click(); await sam.page.keyboard.type('One mom')
      await maya.page.locator('.hint', { hasText: 'Sam is typing' }).waitFor()
      await sam.page.keyboard.press('Control+a'); await sam.page.keyboard.press('Delete')
    })
    await step('a reaction arrives and can be taken back', async () => {
      const m = sam.msg('The crane is')
      await m.hover(); await m.locator('.bar button').first().click()
      await maya.msg('The crane is').locator('.reacts button', { hasText: '1' }).waitFor()
      await m.locator('.reacts button').first().click()
      await until('it is gone', async () => !(await maya.msg('The crane is').locator('.reacts button', { hasText: '1' }).count()))
    })
    await step('a thread stays out of the channel', async () => {
      await sam.msg('The crane is').hover(); await sam.page.keyboard.press('t')
      const box = sam.page.locator('.panel .tiptap'); await box.click(); await sam.page.keyboard.type('Gate opens at 06:15'); await sam.page.keyboard.press('Enter')
      await maya.msg('The crane is').getByText('1 reply').click()
      await maya.sees('Gate opens at 06:15', { in: '.panel' })
      expect(!(await maya.page.locator('.msgs .msg', { hasText: 'Gate opens' }).count()), 'the reply is also in the channel')
      await sam.page.keyboard.press('Escape'); await maya.page.keyboard.press('Escape')
    })
    await step('an edit and a delete reach everyone', async () => {
      await maya.write('Bring bots'); await sam.sees('Bring bots')
      await maya.box().click(); await maya.page.keyboard.press('ArrowUp')
      await maya.page.locator('.msgs .msg .tiptap').waitFor(); await maya.page.keyboard.press('Control+a'); await maya.page.keyboard.type('Bring boots'); await maya.page.keyboard.press('Enter')
      await sam.sees('Bring boots')
      await maya.msg('Bring boots').hover(); await maya.page.keyboard.press('Delete')
      await maya.dialog().getByRole('button', { name: /Delete/ }).click()
      await sam.sees('This message was deleted')
      expect(!(await sam.page.getByText('Bring boots').count()), 'the text is still there')
    })
    await step('a mention counts in Catch up, and Done clears it', async () => {
      await sam.page.locator('.rail .item', { hasText: 'People' }).click()
      await maya.box().click(); await maya.page.keyboard.type('@Sa'); await maya.page.locator('.menu .mi', { hasText: 'Sam' }).waitFor(); await maya.page.keyboard.press('Enter'); await maya.page.keyboard.type('can you check the tide?'); await maya.page.keyboard.press('Enter')
      await sam.nav('general').locator('.badge', { hasText: '1' }).waitFor()
      await sam.page.locator('.nav.catch').click()
      await sam.page.locator('.cu .q', { hasText: 'can you check the tide' }).waitFor()
      await sam.page.locator('.keys button', { hasText: 'Done' }).click()
      await sam.page.getByText('You are caught up').waitFor()
      expect(!(await sam.nav('general').locator('.badge').count()), 'the badge is still there')
    })
    await step('pictures and files copy across', async () => {
      await maya.page.locator('.main > .view input[type=file]').setInputFiles([{ name: 'low-water.jpg', mimeType: 'image/jpeg', buffer: readFileSync(join(root, 'demo/content/photos/low-water.jpg')) }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Low water is 07:55') }])
      await maya.page.locator('.tray .it').nth(1).waitFor()
      await until('uploads finish', async () => !(await maya.page.locator('.tray .prog').count()))
      await maya.write('Two files')
      await sam.open('general'); await sam.sees('Two files')
      await until('the picture draws', () => sam.msg('Two files').locator('img').first().evaluate(i => i.complete && i.naturalWidth > 100))
      await sam.msg('Two files').getByText('notes.txt').waitFor()
    })
    await step('a PDF and a sheet show what is in them', async () => {
      await maya.page.locator('.main > .view input[type=file]').setInputFiles([{ name: 'A-118.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(root, 'demo/content/papers/A-118 Bracket.pdf')) }, { name: 'hours.csv', mimeType: 'text/csv', buffer: Buffer.from('Project,Hours\nPier 7,41\n') }, { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a PDF at all') }])
      await maya.page.locator('.tray .it').nth(2).waitFor()
      await until('uploads finish', async () => !(await maya.page.locator('.tray .prog').count()))
      await maya.write('Three papers')
      const pages = sam.msg('Three papers').locator('.file img.look')
      await sam.sees('Three papers'); await pages.nth(1).waitFor()
      // The first page must have ink on it: a blank white picture would mean the reader did not run.
      for (const i of [0, 1]) await until('the page draws', () => pages.nth(i).evaluate(async img => { await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let k = 0; k < d.length; k += 4) if (d[k] < 170) ink++; return c.width > 300 && ink > 500 }))
      expect(await pages.count() === 2, 'the broken PDF should have no page picture')
      await sam.msg('Three papers').getByText('broken.pdf').waitFor()
    })
    await step('a poll counts votes from both', async () => {
      await maya.box().click(); await maya.page.keyboard.type('/poll'); await maya.page.keyboard.press('Enter')
      const d = maya.dialog(), f = d.locator('input:not([type=checkbox])')
      await f.nth(0).fill('Boat or van?'); await f.nth(1).fill('Boat'); await f.nth(2).fill('Van')
      await d.locator('footer .go').click()
      await sam.sees('Boat or van?')
      await sam.msg('Boat or van?').getByText('Boat', { exact: true }).click()
      await maya.msg('Boat or van?').getByText('Van', { exact: true }).click()
      await until('two votes on both', async () => /2 votes/.test(await sam.msg('Boat or van?').textContent()) && /2 votes/.test(await maya.msg('Boat or van?').textContent()))
    })
    await step('a private channel shows only to the people in it', async () => {
      await maya.page.locator('.side .sec', { hasText: 'Channels' }).hover()
      await maya.page.locator('.side .sec', { hasText: 'Channels' }).locator('button').last().click()
      await maya.dialog().getByLabel('Name').fill('hiring'); await maya.dialog().getByText('Only people you add').click()
      await maya.dialog().getByRole('button', { name: 'Create channel' }).click()
      await maya.nav('hiring').waitFor()
      await sleep(700)
      expect(!(await sam.nav('hiring').count()), 'Sam can see it before being added')
      if (await maya.page.locator('dialog[open]').count()) await maya.page.keyboard.press('Escape')
      await maya.open('hiring')
      await maya.page.getByRole('button', { name: /Add people/ }).first().click()
      await maya.dialog().getByText('Sam').first().click()
      await maya.dialog().locator('footer .go').click()
      await sam.nav('hiring').waitFor()
      await maya.write('Two good applications'); await sam.open('hiring'); await sam.sees('Two good applications')
    })
    await step('a note takes edits from both at once', async () => {
      await maya.page.locator('.tabrow button, .tabs button, .main .t', { hasText: 'Notes' }).first().click()
      await maya.page.getByRole('button', { name: /new note|Start a note|New note/i }).first().click()
      const a = maya.page.locator('.paper .tiptap'); await a.waitFor()
      await maya.page.locator('.paper .title').fill('Questions'); await a.click(); await maya.page.keyboard.type('From Maya. ')
      await sam.page.locator('.rail .item', { hasText: 'Notes' }).click()
      await sam.page.locator('.note-list .n', { hasText: 'Questions' }).click()
      const b = sam.page.locator('.paper .tiptap'); await b.getByText('From Maya.').waitFor()
      await b.click(); await sam.page.keyboard.press('Control+End')
      await Promise.all([sam.page.keyboard.type('And from Sam.', { delay: 20 }), maya.page.keyboard.type('More from Maya. ', { delay: 20 })])
      await until('the same text on both', async () => { const [x, y] = await Promise.all([a.evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('.collaboration-carets__caret, .collaboration-carets__label').forEach(n => n.remove()); return c.textContent }), b.evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('.collaboration-carets__caret, .collaboration-carets__label').forEach(n => n.remove()); return c.textContent })]); return x === y && x.includes('And from Sam.') && x.includes('More from Maya.') })
    })
    await step('a huddle carries sound, video and a screen both ways', async () => {
      await maya.open('general'); await sam.open('general')
      await maya.page.locator('.head').getByRole('button', { name: /Huddle/ }).first().click()
      await sam.page.locator('.head').getByRole('button', { name: /Join/ }).first().click()
      for (const p of [maya, sam]) await until(p.name + ' is connected', async () => (await p.page.locator('.call .seat').count()) === 2 && !/connecting/.test(await p.page.locator('.call .stage').textContent()))
      await sam.page.locator('.ctl button', { hasText: 'Camera' }).click()
      const moving = (p, sel) => until('video frames arrive for ' + p.name, () => p.page.locator(sel).first().evaluate(async v => { const n = () => v.getVideoPlaybackQuality().totalVideoFrames, a = n(); await new Promise(ok => setTimeout(ok, 600)); return v.videoWidth > 0 && n() > a }))
      await moving(maya, '.call .seat video')
      await until('the call is quick and sharp', async () => {
        const q = await sam.page.evaluate(async () => { const r = [...(await window.pcs.at(-1).getStats()).values()]; return [r.find(x => x.type === 'candidate-pair' && x.nominated).currentRoundTripTime * 1000, r.find(x => x.type === 'outbound-rtp' && x.kind === 'video' && x.frameWidth).frameWidth] })
        return q[0] < 60 && q[1] >= 960
      })
      await until('Sam is heard', () => maya.page.locator('.call .seat.loud', { hasText: 'Sam' }).count())
      await maya.page.locator('.ctl button', { hasText: 'Share' }).click()
      await sam.page.getByText("Maya's screen").waitFor()
      await moving(sam, '.call video.fit')
      await sam.page.screenshot({ path: join(out, 'call.png') })
      await sam.page.locator('.ctl button', { hasText: 'Hand' }).click()
      await maya.page.locator('.call .hand').waitFor()
      await maya.page.locator('.ctl .red').click()
      await until('Sam is alone', async () => (await sam.page.locator('.call .seat').count()) === 1)
      await sam.page.locator('.ctl .red').click()
    })
    await step('a direct message rings nobody else, and search finds it', async () => {
      await maya.page.locator('.rail .item', { hasText: 'People' }).click(); await maya.page.locator('.tile', { hasText: 'Sam' }).click()
      await maya.page.locator('.panel').getByRole('button', { name: 'Message' }).click()
      await maya.box().waitFor(); await maya.write('The combination is walrus')
      await sam.nav('Maya').locator('.badge').waitFor()
      await sam.page.keyboard.press('Control+k'); await sam.page.keyboard.type('walrus')
      await sam.page.keyboard.press('Enter'); await sam.sees('The combination is walrus')
    })
  },

  /** Messages reach people who were away, through the always-on device. And a bot. */
  async away(step) {
    const [maya, sam] = await Promise.all([person('away', 'Maya'), person('away', 'Sam')])
    let keeper, bot
    await step('two people and an always-on device', async () => {
      await create(maya, 'Tidewater')
      await join_(sam, await invite(maya))
      await maya.settings('Always-on')
      await maya.page.getByRole('button', { name: 'Add an always-on device' }).click()
      const cmd = await maya.page.getByText(/keeper -- pair muster-pair:/).textContent()
      keeper = await start(['src/keeper/cli.ts', 'pair', /muster-pair:[\w-]+/.exec(cmd)[0], '--name', 'Studio mini', '--dir', join(tmp, 'away/keeper'), '--no-relays'], /is on\. Leave this running/)
      await until('it shows as on', async () => /Studio mini\s*On/.test((await maya.page.locator('.set').textContent()).replace(/\s+/g, ' ')))
      await sam.page.getByText('Studio mini is on').waitFor()
    })
    await step('a message waits for someone who is away', async () => {
      await sam.quit()
      await maya.open('general'); await maya.write('Are you there, Sam?')
      await maya.page.locator('.hint', { hasText: 'Studio mini will hold' }).or(maya.page.locator('.hint', { hasText: 'Studio mini will pass' })).waitFor({ timeout: 25_000 })
      await until('the always-on device has it', async () => /always-on/.test(await maya.msg('Are you there').textContent()))
    })
    await step('it arrives while the sender is offline', async () => {
      await maya.quit()
      await sam.boot(); await sam.open('general'); await sam.sees('Are you there, Sam?', { timeout: 40_000 })
      await sam.write('I am now')
    })
    await step('and the answer comes back the same way', async () => {
      await until('the always-on device has it', async () => /always-on/.test(await sam.msg('I am now').textContent()))
      await sam.quit(); await maya.boot(); await maya.open('general'); await maya.sees('I am now', { timeout: 40_000 })
    })
    await step('writing works with nobody online', async () => {
      await stop(keeper.p)
      // The keeper was stopped, not shut down, so its silence is only noticed when the connection times out.
      await until('it says so', async () => /Nobody else is online/.test(await maya.page.locator('.side .sync').textContent()), 45_000)
      await maya.write('Talking to myself'); await maya.sees('Talking to myself')
      await maya.page.screenshot({ path: join(out, 'offline.png') })
    })
    await step('a bot joins and posts what it is sent', async () => {
      const link = await invite(maya)
      bot = await start(['src/bot/cli.ts', 'join', link, '--name', 'Builds', '--port', String(BOT), '--dir', join(tmp, 'away/bot'), '--no-relays'], /Bearer ([\w-]+)"/)
      const post = (h, body, c = 'general') => fetch('http://127.0.0.1:' + BOT + '/' + c, { method: 'POST', headers: h, body }), key = { authorization: 'Bearer ' + bot.m[1] }
      expect((await post({}, 'no')).status === 401, 'it answers without the token')
      expect((await post(key, 'no', 'nowhere')).status === 404, 'it accepts a channel that does not exist')
      const sent = await post(key, JSON.stringify({ text: 'Build **214** passed' })); expect(sent.status === 200, 'it refuses a good message: ' + sent.status + ' ' + await sent.text())
      await maya.open('general'); await maya.sees('214')
      await maya.msg('214').locator('.tag', { hasText: 'App' }).waitFor()
    })
  },

  /** One person on two devices, a guest, a recovery kit, and removing someone. */
  async devices(step) {
    const [maya, laptop, guest] = await Promise.all([person('devices', 'Maya'), person('devices', 'Maya laptop'), person('devices', 'Jonas')])
    await step('a second device gets the whole history', async () => {
      await create(maya, 'Tidewater')
      await maya.open('general'); await maya.write('Written before the laptop'); await maya.sees('Written before')
      await maya.settings('Your devices')
      await maya.page.getByRole('button', { name: 'Add a device' }).click()
      const link = (await maya.page.getByText(/^muster:\/\/device/).first().textContent()).trim()
      await join_(laptop, link, { kind: 'Add this device to an account you have', own: true })
      await laptop.open('general'); await laptop.sees('Written before the laptop')
      await maya.page.keyboard.press('Escape'); await maya.open('general')
      await laptop.write('From the laptop'); await maya.sees('From the laptop')
      expect(!(await maya.nav('general').locator('.badge').count()), 'my own message counts as new')
    })
    await step('a guest sees only the chosen channel', async () => {
      await maya.page.locator('.side .sec', { hasText: 'Channels' }).hover()
      await maya.page.locator('.side .sec', { hasText: 'Channels' }).locator('button').last().click()
      await maya.dialog().getByLabel('Name').fill('cranes'); await maya.dialog().getByRole('button', { name: 'Create channel' }).click()
      await maya.nav('cranes').waitFor()
      if (await maya.page.locator('dialog[open]').count()) await maya.page.keyboard.press('Escape')
      await join_(guest, await invite(maya, { guest: 'cranes' }))
      await guest.nav('cranes').waitFor(); await sleep(800)
      expect(!(await guest.nav('general').count()), 'the guest can see general')
      await maya.open('cranes'); await maya.write('Hello Jonas'); await guest.open('cranes'); await guest.sees('Hello Jonas')
    })
    await step('safety words match on both sides', async () => {
      const words = async (p, who) => { await p.page.locator('.rail .item', { hasText: 'People' }).click(); await p.page.locator('.tile', { hasText: who }).first().click(); await p.page.locator('.panel').getByRole('button', { name: /See the words|Check it is/ }).first().click(); await p.dialog().locator('.words6 span').nth(5).waitFor(); const t = (await p.dialog().locator('.words6 span').allTextContents()).join(' '); await p.page.keyboard.press('Escape'); return t }
      const [a, b] = [await words(maya, 'Jonas'), await words(guest, 'Maya')]
      expect(a && a === b, `they differ: ${a} / ${b}`)
    })
    await step('someone who is removed is told, and gets nothing more', async () => {
      await maya.page.locator('.rail .item', { hasText: 'People' }).click(); await maya.page.locator('.tile', { hasText: 'Jonas' }).first().click()
      await maya.page.locator('.panel').getByRole('button', { name: 'More' }).click()
      await maya.page.locator('.menu .mi', { hasText: /Remove/ }).click()
      await maya.dialog().getByRole('button', { name: /Remove/ }).click()
      await guest.page.getByText('You are no longer in').waitFor()
    })
    await step('a spare computer becomes the always-on device, inside the app', async () => {
      await guest.page.getByRole('button', { name: /Remove it from this device/ }).click()
      await maya.settings('Always-on'); await maya.page.getByRole('button', { name: 'Add an always-on device' }).click()
      const code = (await maya.page.getByText(/^muster-pair:/).textContent()).trim()
      await guest.page.getByRole('button', { name: 'Keep this computer on for a team' }).click()
      await guest.page.getByLabel('Pairing code').fill(code); await guest.page.getByLabel('Name for this computer').fill('Old laptop')
      await guest.page.getByRole('button', { name: 'Keep it on for them' }).click()
      await guest.page.getByText('Old laptop is on').waitFor({ timeout: 30_000 })
      await maya.page.locator('.side .sync', { hasText: 'Old laptop is on' }).waitFor()
      await until('it counts who is connected', async () => /[12] connected/.test(await guest.page.locator('.start .form').textContent()))
    })
    await step('it all holds after a restart', async () => {
      await Promise.all([maya.quit(), laptop.quit()])
      await Promise.all([maya.boot(), laptop.boot()])
      await maya.open('general'); await maya.sees('From the laptop')
      await maya.write('Back again'); await laptop.open('general'); await laptop.sees('Back again', { timeout: 40_000 })
    })
    const kit = async () => (await maya.dialog().getByText(/^muster-kit:/).textContent()).trim()
    let old = '', fresh = ''
    await step('removing a device asks for a new recovery kit', async () => {
      await maya.settings('Your devices')
      await maya.page.locator('.line', { hasText: 'Recovery kit' }).getByRole('button', { name: 'Open' }).click()
      old = await kit(); await maya.page.keyboard.press('Escape')
      await maya.page.getByRole('button', { name: 'Remove', exact: true }).click()
      await maya.dialog().getByText('your account gets a new key').waitFor()
      await sleep(400); await maya.page.screenshot({ path: join(out, 'remove-device.png') })
      await maya.dialog().getByRole('button', { name: 'Remove', exact: true }).click()
      await maya.dialog().getByText('no longer works').waitFor()
      await maya.dialog().getByRole('button', { name: 'Later' }).click()
      await maya.page.getByText('A kit from before that no longer works').waitFor()
      await maya.nav('Catch up').click()
      await maya.page.locator('.kitnote').waitFor()
      await maya.page.screenshot({ path: join(out, 'new-kit-note.png') })
      await maya.page.locator('.kitnote button').click()
      await maya.dialog().getByRole('button', { name: 'Open the new kit' }).click()
      fresh = await kit(); await maya.page.keyboard.press('Escape')
      expect(fresh !== old, 'the kit is still the old one')
      await maya.page.locator('.kitnote').waitFor({ state: 'detached' })
      await laptop.page.getByText('You are no longer in').waitFor()
    })
    await step('the old kit is refused with a reason, and the new one works', async () => {
      const restore = async text => { await laptop.page.getByRole('button', { name: 'Restore from a recovery kit' }).click(); await laptop.page.locator('.form input').fill(text); await laptop.page.locator('.form button.go').click() }
      await laptop.page.getByRole('button', { name: /Remove it from this device/ }).click()
      await restore(old)
      await laptop.page.getByText('This recovery kit is out of date').waitFor({ timeout: 40_000 })
      await laptop.page.screenshot({ path: join(out, 'old-kit.png') })
      expect(!(await laptop.page.locator('.form button.go').count()), 'the old kit can go on')
      await laptop.page.getByRole('button', { name: 'Cancel' }).click()
      await restore(fresh)
      await laptop.page.getByRole('button', { name: /^Continue as Maya/ }).click({ timeout: 40_000 })
      await laptop.open('general'); await laptop.sees('Back again', { timeout: 40_000 })
      await laptop.write('Restored from the new kit'); await maya.open('general'); await maya.sees('Restored from the new kit')
    })
  },
}

const want = process.argv.slice(2).filter(a => a in PARTS), began = Date.now()
let bad = 0
await Promise.all((want.length ? want : Object.keys(PARTS)).map(async part => {
  let failed = false
  const step = async (name, f) => {
    if (failed) return
    const t = Date.now()
    try { await f(); console.log(`ok    ${part.padEnd(8)}${name}  ${((Date.now() - t) / 1000).toFixed(1)} s`) } catch (e) {
      failed = true; bad++
      console.log(`FAIL  ${part.padEnd(8)}${name}\n${String(e.message ?? e).split('\n').slice(0, 12).join('\n')}`)
      await Promise.all((cast[part] ?? []).map(p => p.page.screenshot({ path: join(out, `fail-${part}-${p.name}.png`) }).catch(() => {})))
    }
  }
  try { await PARTS[part](step) } catch (e) { bad++; console.log(`FAIL  ${part}  ${e.message}`) }
  for (const p of cast[part] ?? []) if (p.errors.length) { bad++; console.log(`FAIL  ${part.padEnd(8)}errors in ${p.name}'s window\n${[...new Set(p.errors)].slice(0, 5).join('\n')}`) }
}))
await browser.close()
await Promise.all([...running].map(stop))
await sleep(300)
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* Windows may still hold a file */ }
console.log(`\n${bad ? bad + ' failed' : 'All passed'} in ${((Date.now() - began) / 1000).toFixed(0)} s`)
process.exit(bad ? 1 : 0)
