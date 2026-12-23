/**
 * Refreshes what the project page shows of the app: npm run site
 * It starts the demo team, opens the real interface, and saves the hero window, the proof panels and the pictures.
 * Nothing here is drawn by hand, so the page cannot show something the app does not do.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const root = new URL('../', import.meta.url), at = p => new URL(p, root), W = 1180, H = 760
mkdirSync(at('site/app/'), { recursive: true })

// --- the record demo, from the app's own code ------------------------------------------------------
await build({ entryPoints: ['site/src/record.ts'], bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: 'site/record.js', alias: { 'node:crypto': './site/src/node-crypto.ts' }, inject: ['site/src/buffer.ts'], logLevel: 'warning', legalComments: 'none' })
if (process.argv.includes('--code')) process.exit()

// --- the demo team ---------------------------------------------------------------------------------------
let url = process.env.MUSTER_DEMO, demo
if (!url) {
  demo = spawn(process.execPath, ['demo/run.ts'], { cwd: root, env: { ...process.env, PORT: '4488', MUSTER_TOKEN: 'page' }, stdio: ['ignore', 'pipe', 'inherit'] })
  url = await new Promise((ok, no) => { demo.stdout.on('data', d => { const m = /(http:\/\/127\.0\.0\.1:\d+\/open\?t=\S+)/.exec(String(d)); if (m) ok(m[1]) }); demo.on('exit', () => no(new Error('The demo stopped'))) })
}
const browser = await chromium.launch({ channel: 'chrome' })
const open = async (theme, width = W, height = H, scale = 2) => {
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: theme, reducedMotion: 'reduce' }), p = await c.newPage()
  await p.goto(url); await p.waitForSelector('.rail'); await p.waitForTimeout(700)
  // The demo keeps one theme for everybody who opens it, so set it here and hold it.
  await p.evaluate(t => { const h = document.documentElement; h.dataset.theme = t; new MutationObserver(() => { if (h.dataset.theme !== t) h.dataset.theme = t }).observe(h, { attributes: true }) }, theme)
  return p
}
const chan = async (p, name) => { await p.locator('.side .nav', { hasText: name }).first().evaluate(e => e.click()); await p.waitForTimeout(600) }
const rail = async (p, name) => { await p.locator('.rail .item', { hasText: name }).first().click(); await p.waitForTimeout(500) }
/** Chrome writes PNG or JPEG; the page wants WebP. */
const webp = async (p, png, q = .86) => Buffer.from((await p.evaluate(async ([d, q]) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', q) }, [png.toString('base64'), q])).split(',')[1], 'base64')

// --- the hero window --------------------------------------------------------------------------------------
async function hero() {
  const p = await open('light')
  await chan(p, 'site-visits')
  const ids = await p.evaluate(() => [...document.querySelectorAll('.msgs .msg')].slice(-6).map(m => m.dataset.m))
  const panels = []; let top
  for (const id of ids) {
    const m = p.locator(`.msgs .msg[data-m="${id}"]`); await m.scrollIntoViewIfNeeded(); await m.hover()
    await m.getByRole('button', { name: 'Details and proof' }).click(); await p.waitForSelector('.insp'); await p.waitForTimeout(350)
    panels.push([id, await p.evaluate(() => { const e = document.querySelector('.insp').cloneNode(true); e.classList.remove('scroll'); return e.outerHTML })])
    top ??= await p.evaluate(() => { const h = document.querySelector('.panel > .head').cloneNode(true); h.lastElementChild.remove(); h.querySelectorAll('[data-tip]').forEach(e => e.removeAttribute('data-tip')); return h.outerHTML })
    await p.keyboard.press('Escape'); await p.waitForTimeout(120)
  }
  await p.mouse.move(2, 2); await p.evaluate(() => { document.activeElement?.blur(); const m = document.querySelector('.msgs'); m.scrollTop = m.scrollHeight }); await p.waitForTimeout(400)
  const { html, pics } = await p.evaluate(async keep => {
    const pics = [], names = new Map(), live = document.querySelector('.app'), app = live.cloneNode(true), was = [...live.querySelectorAll('img')], now = [...app.querySelectorAll('img')]
    for (const [i, e] of was.entries()) {
      const shown = e.closest('.msg'); if (shown && !keep.includes(shown.dataset.m)) continue
      const key = (e.currentSrc || e.src) + e.clientWidth * (e.clientWidth > 90)
      if (!names.has(key)) { const t = new Image(); t.src = e.currentSrc || e.src; await t.decode(); const w = Math.min(t.naturalWidth, Math.max(e.clientWidth, 44) * 2), c = document.createElement('canvas'); c.width = w; c.height = Math.round(t.naturalHeight * w / t.naturalWidth); c.getContext('2d').drawImage(t, 0, 0, c.width, c.height); names.set(key, `p${pics.length}.webp`); pics.push(c.toDataURL('image/webp', .84)) }
      now[i].src = names.get(key); now[i].removeAttribute('srcset'); now[i].removeAttribute('loading')
    }
    for (const m of app.querySelectorAll('.msgs .msg')) if (!keep.includes(m.dataset.m)) m.remove()
    // Only the last day is shown, so what comes before it goes too.
    for (let e = app.querySelector('.msgs .msg'), first = true; !e.classList.contains('msgs'); e = e.parentElement, first = false) while (e.previousElementSibling && !(first && e.previousElementSibling.classList.contains('rule'))) e.previousElementSibling.remove()
    app.querySelectorAll('.bar,.grab,.rule.new').forEach(e => e.remove())
    app.querySelectorAll('[id]').forEach(e => { if (!e.id.startsWith('m-')) e.removeAttribute('id') })
    // It is a picture, not a second app: only the messages can be chosen.
    app.querySelectorAll('.top,.rail,.side,.main .head,.area').forEach(e => e.setAttribute('inert', ''))
    app.querySelectorAll('.msgs a,.msgs button').forEach(e => e.setAttribute('tabindex', '-1'))
    app.querySelectorAll('[data-tip]').forEach(e => e.removeAttribute('data-tip'))
    return { html: app.outerHTML, pics }
  }, ids)
  const css = readdirSync(at('dist/ui/assets/')).filter(f => /^index.*\.css$/.test(f)).map(f => readFileSync(at('dist/ui/assets/' + f), 'utf8')).join('')
  const fonts = {}; writeFileSync(at('site/app/app.css'), css.replace(/@font-face\s*{[^}]*}/g, x => { const n = /([\w-]+-latin-wght-normal)-[\w-]{8}\.woff2/.exec(x)?.[1]; if (!n) return ''; const f = n.replace(/^.*\//, ''); fonts[f] = 1; copyFileSync(at(`node_modules/@fontsource-variable/${f.replace('-latin-wght-normal', '')}/files/${f}.woff2`), at(`site/fonts/${f}.woff2`)); return x.replace(/url\([^)]*\)/g, `url(../fonts/${f}.woff2)`) }))
  for (const [i, d] of pics.entries()) writeFileSync(at(`site/app/p${i}.webp`), Buffer.from(d.split(',')[1], 'base64'))
  const page = (title, body, script) => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex">\n<title>${title}</title>\n<link rel="stylesheet" href="app.css">\n<link rel="stylesheet" href="frame.css">\n<script>document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'</script>\n</head>\n<body>\n${body}\n<script src="${script}"></script>\n</body>\n</html>\n`
  writeFileSync(at('site/app/window.html'), page('Muster, with an invented team', html, 'window.js'))
  writeFileSync(at('site/app/proof.html'), page('What the proof panel says', `<div class="panel" id="panel">${top}<div class="scroll" id="proofs">${panels.map(([id, h]) => h.replace('<div class="insp', `<div data-for="${id}" hidden class="insp`)).join('\n')}</div></div>`, 'proof.js'))
  console.log('hero window', ids.length, 'messages,', pics.length, 'pictures,', Math.round(html.length / 1024), 'KB; fonts:', Object.keys(fonts).join(' '))
  await p.context().close()
}

// --- the pictures, in both themes ----------------------------------------------------------------------------
const shots = {
  catchup: async p => { await chan(p, 'Catch up'); await p.locator('.queue .q', { hasText: 'Method statement' }).first().click(); await p.waitForTimeout(500); return p.locator('.main') },
  search: async p => { await p.locator('.find').click(); await p.keyboard.type('crane'); await p.waitForTimeout(700); return p.locator('.over .isle, .over > div').first() },
  notes: async p => { await rail(p, 'Notes'); await p.getByText('Thursday visit plan').first().click(); await p.waitForTimeout(700); return p.locator('.main .view') },
  files: async p => { await rail(p, 'Files'); await p.waitForTimeout(500); return p.locator('.main') },
}
const coverage = async p => { await rail(p, 'Network'); await p.locator('.head .tabs .t', { hasText: 'Coverage' }).first().click(); await p.waitForTimeout(500) }
/** Each is taken at about the size the page shows it, so its text stays readable there. */
const sizes = { catchup: [1480, 700], search: [640, 900], notes: [1180, 660], files: [1480, 820] }
const shoot = async (name, theme) => {
  const p = await open(theme, ...sizes[name]); const el = await shots[name](p); await el.evaluate(e => { e.style.borderRadius = 0; e.style.boxShadow = 'none' }); await p.mouse.move(2, 2); await p.evaluate(() => document.activeElement?.blur()); await p.waitForTimeout(200)
  writeFileSync(at(`site/${name}-${theme}.webp`), await webp(p, await el.screenshot()))
  await p.context().close()
}
// --- the larger pictures for the README and the docs -------------------------------------------------------------
const details = async p => { await chan(p, 'site-visits'); const m = p.locator('.msgs .msg', { hasText: 'Flew the drone' }); await m.hover(); await m.getByRole('button', { name: 'Details and proof' }).click(); await p.waitForTimeout(500) }
const big = { channel: ['light', details], dark: ['dark', async p => chan(p, 'site-visits')], 'catch-up': ['light', shots.catchup], notes: ['light', shots.notes], search: ['light', shots.search], network: ['light', async p => rail(p, 'Network')], coverage: ['light', coverage] }
const doc = async name => {
  const [theme, go] = big[name], p = await open(theme, 1440, 900, 1.5); await go(p); await p.mouse.move(2, 2); if (name !== 'search') await p.evaluate(() => document.activeElement?.blur()); await p.waitForTimeout(250)
  writeFileSync(at(`docs/images/${name}.png`), await p.screenshot()); await p.context().close()
}

// --- the picture shown when someone shares the link: the top of the page itself --------------------------------------
async function card() {
  const kind = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2' }
  const web = createServer((q, s) => { const f = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html'; try { if (!/^(index\.html|site\/[\w/.-]+)$/.test(f) || f.includes('..')) throw 0; s.writeHead(200, { 'content-type': kind[f.split('.').pop()] ?? 'text/plain' }).end(readFileSync(at(f))) } catch { s.writeHead(404).end() } })
  await new Promise(ok => web.listen(0, '127.0.0.1', ok))
  const p = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })).newPage()
  await p.goto(`http://127.0.0.1:${web.address().port}/`)
  await p.addStyleTag({ content: '.bar nav, .bar .btn, .under .acts { display: none !important; } .hero h1 { font-size: 84px; } .hero { margin-top: -96px !important; padding-top: 124px !important; } .bar .wrap, .hero .wrap { width: 1072px !important; } .bar .wrap { height: 96px; } .show { margin-top: 40px; } .proof { right: -24px; }' })
  await p.waitForTimeout(900); writeFileSync(at('site/card.png'), await p.screenshot()); await p.context().close(); web.close()
}

try {
  const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(','), want = n => !only || only.includes(n)
  const jobs = [...(want('hero') ? [hero] : []), ...Object.keys(shots).flatMap(n => (want(n) ? ['light', 'dark'].map(t => () => shoot(n, t)) : [])), ...(want('card') && !want('hero') ? [card] : []), ...(want('docs') ? Object.keys(big).map(n => () => doc(n)) : [])]
  // Four at a time: each one is a whole browser window.
  await Promise.all(Array.from({ length: 4 }, async () => { for (let j; (j = jobs.shift());) await j() }))
  if (want('card') && want('hero')) await card() // needs the new window
} finally { await browser.close(); demo?.kill() }
console.log('Saved into site/ and docs/images/')
