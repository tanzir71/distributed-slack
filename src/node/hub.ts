/** Every workspace on this device, plus this device's own settings. */
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { random, randomId } from '../core/bytes.ts'
import { irohTransport, type NetMode, type Transport } from '../core/transport.ts'
import { parseLink, plainVault, Workspace, type Options, type Vault } from '../core/workspace.ts'
import { unread } from '../core/views.ts'
import { unb64 } from '../core/bytes.ts'
import { writeSafe } from '../core/disk.ts'
import { Keeper } from '../keeper/keeper.ts'

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  density: 'comfortable' | 'compact'
  enterSends: boolean
  relays: 'default' | 'off' | 'custom'
  relayUrls: string[]
  lan: boolean
  /** Files up to this many megabytes download by themselves. */
  autoFetch: number
  linkPreviews: boolean
  sound: boolean
  notifyText: boolean
  quiet: { on: boolean; from: string; to: string }
  pausedUntil: number
  device: string
  order: string[]
  last: string
  tray: boolean
  skin: number
}
const DEFAULTS: Settings = {
  theme: 'system', density: 'comfortable', enterSends: true, relays: 'default', relayUrls: [], lan: true, autoFetch: 25, linkPreviews: true, sound: true, notifyText: true,
  quiet: { on: false, from: '19:00', to: '08:00' }, pausedUntil: 0, device: '', order: [], last: '', tray: true, skin: 0,
}

export interface HubOptions {
  vault?: Vault
  /** Makes the network connection for one workspace. Tests pass their own. */
  net?: (secret: Uint8Array) => Promise<Transport>
  relays?: NetMode['relays']
  log?: (...a: unknown[]) => void
}

export class Hub extends EventEmitter {
  dir: string
  opts: HubOptions
  vault: Vault
  settings: Settings
  spaces = new Map<string, Workspace>()
  /** Workspaces that could not be opened, with the reason. */
  broken = new Map<string, string>()
  /** Teams this computer holds locked messages for, as their always-on device. */
  keepers = new Map<string, Keeper>()

  private constructor(dir: string, opts: HubOptions) {
    super()
    this.dir = dir
    this.opts = opts
    this.vault = opts.vault ?? plainVault
    let saved = {}
    try { saved = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) } catch { /* first run */ }
    this.settings = { ...DEFAULTS, device: hostname().slice(0, 40), ...saved }
  }

  static async open(dir: string, opts: HubOptions = {}): Promise<Hub> {
    mkdirSync(join(dir, 'spaces'), { recursive: true, mode: 0o700 })
    const h = new Hub(dir, opts)
    const at = join(dir, 'keepers')
    await Promise.all([...readdirSync(join(dir, 'spaces')).filter(n => Workspace.exists(h.path(n))), ...(existsSync(at) ? readdirSync(at).filter(n => Keeper.exists(join(at, n))) : [])].map(n => h.load(n)))
    return h
  }
  /** Opens one workspace or keeper from disk. If it will not open, it is listed as broken and left alone. */
  async load(id: string) {
    const at = join(this.dir, 'keepers', id)
    try {
      if (!/^[\w-]+$/.test(id) || this.spaces.has(id) || this.keepers.has(id)) return
      if (Workspace.exists(this.path(id))) await this.launch(id, new Workspace(this.path(id), Workspace.read(this.path(id)), this.options()))
      else {
        const k = Keeper.load(at)
        await k.start(await this.network(unb64(k.conf.node)))
        this.hold(id, k)
      }
      this.broken.delete(id)
    } catch (e) { this.broken.set(id, e instanceof SyntaxError || /not a database|malformed/.test((e as Error).message) ? 'Its files on this computer are damaged.' : (e as Error).message); this.opts.log?.('could not open', id, e) }
    this.emit('push', { e: 'change', ws: '', topics: ['hub'] })
  }

  /** Makes this computer the always-on device for a team, with the code an admin made. */
  async keep(a: { code: string; name: string; gb: number }) {
    if (!/^\s*muster-pair:[\w-]+\s*$/.test(a.code)) throw new Error('That is not a pairing code. It starts with muster-pair:')
    const id = randomId(9), node = random(32), net = await this.network(node)
    try { this.hold(id, await Keeper.pair(join(this.dir, 'keepers', id), a.code.trim(), { name: a.name.trim().slice(0, 40) || this.settings.device, quota: Math.max(1, a.gb) * 2 ** 30, node, net })) } catch (e) {
      await net.close().catch(() => {})
      rmSync(join(this.dir, 'keepers', id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      throw e
    }
    this.save()
    return id
  }
  private hold(id: string, k: Keeper) { this.keepers.set(id, k); if (this.settings.lan && !this.opts.net) k.findNearby() }
  async unkeep(id: string) {
    const k = this.keepers.get(id)
    if (!k) return
    this.keepers.delete(id)
    await k.stop()
    rmSync(join(this.dir, 'keepers', id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    this.save()
  }

  path(id: string) { return join(this.dir, 'spaces', id) }
  private options(): Options {
    return { vault: this.vault, lan: this.settings.lan, log: this.opts.log, autoFetch: this.settings.autoFetch << 20 }
  }
  private async network(secret: Uint8Array): Promise<Transport> {
    if (this.opts.net) return this.opts.net(secret)
    const s = this.settings
    return irohTransport(secret, { relays: this.opts.relays ?? (s.relays === 'off' ? 'off' : s.relays === 'custom' && s.relayUrls.length ? s.relayUrls : 'default') })
  }

  private async launch(id: string, w: Workspace, net?: Transport) {
    await w.start(net ?? await this.network(w.nodeSecret()))
    this.spaces.set(id, w)
    w.events.on('change', (topics: string[]) => this.emit('push', { e: 'change', ws: id, topics }))
    for (const e of ['notify', 'note', 'awareness', 'signal', 'removed']) w.events.on(e, (d: object = {}) => this.emit('push', { ...d, e, ws: id }))
    w.events.on('removed', () => this.emit('push', { e: 'change', ws: id, topics: ['hub'] }))
    this.emit('push', { e: 'change', ws: id, topics: ['hub'] })
  }

  space(id: string): Workspace {
    const w = this.spaces.get(id)
    if (!w) throw new Error('That workspace is not on this device.')
    return w
  }

  save(patch: Partial<Settings> = {}) {
    const netBefore = JSON.stringify([this.settings.relays, this.settings.relayUrls, this.settings.lan])
    for (const k of Object.keys(patch) as (keyof Settings)[]) if (k in DEFAULTS) (this.settings as any)[k] = patch[k]
    writeSafe(join(this.dir, 'settings.json'), JSON.stringify(this.settings, null, 2))
    for (const w of this.spaces.values()) w.opts.autoFetch = this.settings.autoFetch << 20
    this.emit('push', { e: 'change', ws: '', topics: ['hub'] })
    if (netBefore !== JSON.stringify([this.settings.relays, this.settings.relayUrls, this.settings.lan])) void this.reconnect()
  }
  /** Opens every workspace again, after a change to how we connect. */
  private async reconnect() {
    for (const [id, w] of [...this.spaces]) {
      await w.stop()
      await this.launch(id, new Workspace(this.path(id), Workspace.read(this.path(id)), this.options()))
    }
  }

  async create(a: { name: string; person: string; device: string }): Promise<string> {
    if (!a.person.trim()) throw new Error('Enter your name.')
    if (!a.name.trim()) throw new Error('Give the workspace a name.')
    const id = randomId(9), secret = random(32), net = await this.network(secret)
    const w = Workspace.create(this.path(id), { name: a.name.trim().slice(0, 60), person: a.person.trim().slice(0, 60), device: a.device, node: { id: net.id, secret } }, this.options())
    await this.launch(id, w, net)
    this.save({ last: id, order: [...this.settings.order, id] })
    return id
  }
  async join(link: string): Promise<string> {
    const l = parseLink(link)
    for (const [id, w] of this.spaces) if (w.ws === l.w) {
      if (w.info.mode === 'removed' || w.info.mode !== 'member') await this.forget(id)
      else throw new Error(`You are already in ${w.info.name} on this device.`)
    }
    const id = randomId(9), secret = random(32), net = await this.network(secret)
    await this.launch(id, Workspace.join(this.path(id), link, { id: net.id, secret }, this.options()), net)
    return id
  }
  finish(id: string, a: { person: string; device: string }) {
    this.space(id).finish({ person: a.person.trim().slice(0, 60), device: a.device })
    this.save({ last: id, order: [...this.settings.order.filter(x => x !== id), id] })
  }
  /** Deletes a workspace from this device only. */
  async forget(id: string) {
    const w = this.spaces.get(id)
    if (w) { this.spaces.delete(id); await w.stop() }
    this.broken.delete(id)
    if (/^[\w-]+$/.test(id)) for (const p of [this.path(id), join(this.dir, 'keepers', id)]) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    this.save({ order: this.settings.order.filter(x => x !== id), last: this.settings.last === id ? '' : this.settings.last })
  }

  view() {
    const order = this.settings.order
    return {
      settings: this.settings,
      keeping: [...this.keepers].map(([id, k]) => ({ id, name: k.conf.name, people: k.acl.people.filter(p => p[2]).length, on: [...k.links].filter(l => l.remote?.kind === 'member').length, used: k.used(), quota: k.conf.quota })),
      broken: [...this.broken].map(([id, why]) => ({ id, why })),
      spaces: [...this.spaces].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99)).map(([id, w]) => {
        let count = 0, mentions = 0
        if (w.info.mode === 'member') {
          mentions = w.db.get('SELECT count(*) c FROM inbox WHERE done=0')!.c as number
          for (const c of w.convs.keys()) if (w.joined(c) && w.mark('mute', c) !== 'none') { count += unread(w, c).count; if (count) break }
        }
        return { id, name: w.state.name || w.info.name, mode: w.info.mode, mentions, unread: count > 0 }
      }),
    }
  }

  async close() { await Promise.all([...this.spaces.values(), ...this.keepers.values()].map(w => w.stop().catch(e => this.opts.log?.(e)))) }
}
