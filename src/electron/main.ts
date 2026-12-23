/**
 * The desktop app: one window over the same small local server the browser version uses,
 * plus what only a desktop app can do. Tray, notifications, muster:// links, keys locked
 * by the operating system, and a word before quitting if a message exists nowhere else.
 */
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, powerSaveBlocker, safeStorage, screen, session, shell, Tray, type MenuItemConstructorOptions } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { onlyHere } from '../core/views.ts'
import { Hub } from '../node/hub.ts'
import { lockbox, type SystemLock } from '../node/lock.ts'
import { serve, type Served } from '../node/server.ts'

const here = dirname(fileURLToPath(import.meta.url)), mac = process.platform === 'darwin', hidden = process.argv.includes('--hidden')
const icon = (n: string) => nativeImage.createFromPath(join(here, 'icons', n + '.png'))
const linkIn = (args: string[]) => args.find(a => /^muster:\/\/(join|device)\//.test(a)) ?? ''

app.setName('Muster')
app.setAppUserModelId('app.muster.desktop')
if (process.env.MUSTER_DIR) app.setPath('userData', process.env.MUSTER_DIR)

/** Under test the window stays invisible and takes no focus, notifications are only written down, and the system is left alone. */
const testing = !!process.env.MUSTER_TEST, notes: object[] = []
if (app.isPackaged && !testing) app.setAsDefaultProtocolClient('muster')
if (testing) Object.assign(globalThis, { muster: { notes, show: () => show(), quit: () => app.quit() } })

let win: BrowserWindow | null = null, tray: Tray | null = null, hub: Hub, served: Served
let quitting = false, ready = false, waiting: { tag?: string; link?: string }[] = [], told = false, awake = -1

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => { show(); const link = linkIn(argv); if (link) open({ link }) })
  app.on('open-url', (e, url) => { e.preventDefault(); const link = linkIn([url]); if (link) open({ link }); if (app.isReady()) show() })
  app.whenReady().then(start).catch(e => { dialog.showErrorBox('Muster could not start', String(e?.message ?? e)); app.exit(1) })
}

/** Keys on disk are locked with the operating system's own key store, when it has one. */
const system: SystemLock = {
  wrap: s => safeStorage.encryptString(s).toString('base64'),
  open: s => safeStorage.decryptString(Buffer.from(s, 'base64')),
  // Windows: Chromium keeps its key in this file, and writes it up to ten seconds after making it.
  lasting() { try { return safeStorage.isEncryptionAvailable() && (process.platform !== 'win32' || !!JSON.parse(readFileSync(join(app.getPath('userData'), 'Local State'), 'utf8')).os_crypt?.encrypted_key) } catch { return false } },
}
let lock: ReturnType<typeof lockbox>

async function start() {
  mkdirSync(app.getPath('userData'), { recursive: true })
  lock = lockbox(join(app.getPath('userData'), 'lock.json'), system)
  hub = await Hub.open(join(app.getPath('userData'), 'data'), { vault: lock.vault, relays: process.env.MUSTER_NO_RELAYS ? 'off' : undefined, log: process.env.MUSTER_LOG ? console.error : undefined })
  served = await serve(hub, { ui: join(here, 'ui') })
  guard()
  menus()
  const first = linkIn(process.argv)
  if (first) waiting.push({ link: first })
  tray = new Tray(icon(mac ? 'tray-macTemplate' : 'tray'))
  tray.setToolTip('Muster')
  tray.on('click', show)
  hub.on('push', (m: { topics?: string[] }) => { if (m.topics?.includes('hub')) settle() })
  settle()
  // Connections made before sleep are dead. Dial again at once instead of waiting out the pauses.
  powerMonitor.on('resume', () => { for (const w of hub.spaces.values()) w.backoff.clear() })
  if (!hidden) show()
}

/** The window's own buttons sit on the same colour as the frame around the app. */
const paint = () => ({ ...(nativeTheme.shouldUseDarkColors ? { color: '#0e1112', symbolColor: '#b5bdb9' } : { color: '#edf0ee', symbolColor: '#474f4b' }), height: 43 })
nativeTheme.on('updated', () => { if (!win || win.isDestroyed()) return; win.setBackgroundColor(paint().color); if (!mac) win.setTitleBarOverlay(paint()) })

/** Follows settings: theme, tray menu, and staying awake while this computer holds messages for a team. */
function settle() {
  nativeTheme.themeSource = hub.settings.theme
  const paused = hub.settings.pausedUntil > Date.now()
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Muster', click: show },
    { label: paused ? 'Turn notifications on' : 'Pause notifications for 1 hour', click: () => hub.save({ pausedUntil: paused ? 0 : Date.now() + 3_600_000 }) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]))
  if (hub.keepers.size && awake < 0) awake = powerSaveBlocker.start('prevent-app-suspension')
  if (!hub.keepers.size && awake >= 0) { powerSaveBlocker.stop(awake); awake = -1 }
}

// --- the window --------------------------------------------------------------------

const place = () => join(app.getPath('userData'), 'window.json')
function bounds() {
  try {
    const b = JSON.parse(readFileSync(place(), 'utf8')), a = screen.getDisplayMatching(b).workArea
    if (b.x + 80 < a.x + a.width && b.y + 40 < a.y + a.height && b.x + b.width > a.x + 80 && b.y >= a.y - 10) return b as { x: number; y: number; width: number; height: number; max?: boolean }
  } catch { /* first run, or the screen is gone */ }
  const a = screen.getPrimaryDisplay().workArea
  return { width: Math.min(1360, a.width - 40), height: Math.min(860, a.height - 40) }
}
function show() {
  if (!served) return
  if (win && testing) return win.showInactive()
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return }
  const b = bounds() as ReturnType<typeof bounds> & { max?: boolean }
  const w = win = new BrowserWindow({
    ...b, minWidth: 640, minHeight: 480, show: false, title: 'Muster', icon: icon('icon'), backgroundColor: paint().color,
    titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 14 }, ...(mac ? {} : { titleBarOverlay: paint() }),
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  })
  w.setMenuBarVisibility(false)
  if (b.max) w.maximize()
  if (testing) w.setOpacity(0)
  w.once('ready-to-show', () => testing ? w.showInactive() : w.show())
  const keep = () => { if (!w.isMinimized() && !w.isDestroyed()) try { writeFileSync(place(), JSON.stringify({ ...w.getNormalBounds(), max: w.isMaximized() })) } catch { /* not important */ } }
  w.on('close', e => {
    keep()
    if (quitting || !hub.settings.tray) return
    e.preventDefault()
    w.hide()
    if (!told && !hub.settings.pausedUntil) { told = true; try { readFileSync(join(app.getPath('userData'), 'told')) } catch { writeFileSync(join(app.getPath('userData'), 'told'), ''); say({ title: 'Muster is still running', body: 'It passes on messages from here. Quit it from the tray.', tag: '', silent: true }) } }
  })
  w.on('closed', () => { win = null; ready = false })
  w.webContents.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) ready = false })
  w.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') setTimeout(() => { if (!w.isDestroyed()) w.webContents.reload() }, 500) })
  w.webContents.on('context-menu', (_e, p) => {
    const word: MenuItemConstructorOptions[] = p.misspelledWord ? [...p.dictionarySuggestions.slice(0, 5).map(s => ({ label: s, click: () => w.webContents.replaceMisspelling(s) })), { label: 'Add to dictionary', click: () => w.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' }] : []
    const edit: MenuItemConstructorOptions[] = p.isEditable ? [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] : p.selectionText ? [{ role: 'copy' }] : []
    const link: MenuItemConstructorOptions[] = /^https?:/.test(p.linkURL) && !p.linkURL.startsWith(served.origin) ? [{ label: 'Open link', click: () => outside(p.linkURL) }] : []
    const all = [...word, ...link, ...edit]
    if (all.length) Menu.buildFromTemplate(all).popup({ window: w })
  })
  void w.loadURL(served.url)
}
function open(a: { tag?: string; link?: string }) { if (win && ready) win.webContents.send('open', a); else waiting.push(a) }
const outside = (url: string) => { if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url) }

/** The window shows our own pages and nothing else. Everything outside opens in the browser. */
function guard() {
  const ours = (url: string) => { try { return new URL(url).origin === served.origin } catch { return false } }
  app.on('web-contents-created', (_e, c) => {
    c.setWindowOpenHandler(({ url }) => { if (ours(url)) return { action: 'allow', overrideBrowserWindowOptions: { titleBarStyle: 'default', autoHideMenuBar: true, webPreferences: { preload: undefined, sandbox: true } } }; outside(url); return { action: 'deny' } })
    c.on('will-navigate', e => { if (!ours(e.url)) { e.preventDefault(); outside(e.url) } })
    c.on('will-attach-webview', e => e.preventDefault())
  })
  const s = session.defaultSession, may = ['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'display-capture', 'speaker-selection', 'pointerLock']
  s.setPermissionRequestHandler((c, p, ok) => ok(ours(c.getURL()) && may.includes(p)))
  s.setPermissionCheckHandler((_c, p, origin) => ours(origin) && may.includes(p))
  s.setDisplayMediaRequestHandler((req, answer) => {
    // Calling back with nothing is how Electron says no. It throws in the page as a refusal.
    const no = () => { try { answer({}) } catch { /* the page hears about it */ } }
    if (!req.frame || !ours(req.frame.url)) return no()
    void (async () => {
      const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 480, height: 300 }, fetchWindowIcons: true })
      const pick = await ask(list.filter(x => !x.thumbnail.isEmpty()).map(x => ({ id: x.id, name: x.name, screen: x.id.startsWith('screen'), pic: x.thumbnail.toDataURL(), icon: x.appIcon && !x.appIcon.isEmpty() ? x.appIcon.resize({ width: 32 }).toDataURL() : '' })))
      const it = list.find(x => x.id === pick)
      if (it) answer({ video: it }); else no()
    })().catch(no)
  }, { useSystemPicker: true })
}
let asked = 0
/** Lets the person choose a screen or window, in the app's own style. */
function ask(list: object[]): Promise<string> {
  const n = ++asked
  return new Promise(ok => {
    const f = (e: Electron.IpcMainEvent, id: number, v: unknown) => { if (id !== n || !mine(e)) return; ipcMain.off('screen', f); ok(typeof v === 'string' ? v : '') }
    ipcMain.on('screen', f)
    win?.webContents.send('screens', n, list)
  })
}

// --- what the page may ask for --------------------------------------------------------

const mine = (e: { senderFrame: Electron.WebFrameMain | null; sender: Electron.WebContents }) => !!win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame && new URL(e.senderFrame.url).origin === served.origin
ipcMain.on('ready', e => { if (!mine(e)) return; ready = true; for (const a of waiting.splice(0)) win!.webContents.send('open', a) })
ipcMain.on('badge', (e, n: unknown) => {
  if (!mine(e)) return
  const c = Math.max(0, Math.floor(Number(n)) || 0)
  if (process.platform === 'win32') win!.setOverlayIcon(c ? icon('badge') : null, c ? `${c} new for you` : '')
  else app.setBadgeCount(c)
  tray?.setToolTip(c ? `Muster, ${c} new for you` : 'Muster')
})
const said = new Set<Notification>()
function say(a: { title: string; body: string; tag: string; silent: boolean }) {
  if (testing) return void notes.push(a)
  const n = new Notification({ title: a.title.slice(0, 120), body: a.body.slice(0, 400), silent: a.silent, icon: icon('icon') })
  // Kept until closed, or the click handler would be collected with it.
  said.add(n)
  n.on('click', () => { said.delete(n); show(); if (a.tag) open({ tag: a.tag }) })
  n.on('close', () => said.delete(n))
  if (said.size > 40) said.delete([...said][0])
  n.show()
}
ipcMain.on('notify', (e, a: any) => { if (mine(e) && a) say({ title: String(a.title ?? ''), body: String(a.body ?? ''), tag: String(a.tag ?? ''), silent: !!a.silent }) })
ipcMain.handle('focused', e => mine(e) && !!win?.isFocused())
ipcMain.handle('startup', (e, on?: unknown) => {
  if (!mine(e)) return false
  if (typeof on === 'boolean' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] })
  return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
})

// --- leaving ---------------------------------------------------------------------------

app.on('window-all-closed', () => { if (!mac && !hub?.settings.tray) app.quit() })
app.on('activate', show)
let closing = false
app.on('before-quit', e => {
  if (closing || !hub) return
  e.preventDefault()
  if (quitting) return
  quitting = true
  void (async () => {
    const left = [...hub.spaces.values()].filter(w => w.info.mode === 'member').flatMap(w => onlyHere(w))
    if (left.length && !testing) {
      const n = left.length, r = await dialog.showMessageBox({ type: 'question', title: 'Muster', message: n === 1 ? 'One message has not reached anyone yet' : `${n} messages have not reached anyone yet`, detail: 'They leave this computer when Muster is running and someone else is online. Quit now and they wait until next time.', buttons: ['Keep running', 'Quit anyway'], defaultId: 0, cancelId: 0 })
      if (r.response === 0) { quitting = false; return }
    }
    await Promise.race([Promise.all([served?.close(), hub.close(), lock.stop()]), new Promise(ok => setTimeout(ok, 4000))]).catch(() => {})
    closing = true
    app.quit()
  })()
})

function menus() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CmdOrCtrl+=', visible: false }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions])] },
    { role: 'windowMenu' },
  ]))
}
