/** Helpers for running several people in one process over a pretend network. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { b64, random } from '../src/core/bytes.ts'
import { MemoryNet } from '../src/core/transport.ts'
import { Workspace, type Options } from '../src/core/workspace.ts'
import { Keeper } from '../src/keeper/keeper.ts'
import * as views from '../src/core/views.ts'

export const root = mkdtempSync(join(tmpdir(), 'muster-test-'))
let count = 0
/** Whatever has files open. It is stopped before the folder is removed. */
export const open = new Set<{ stop(): Promise<void> }>()
after(async () => { for (const w of open) await w.stop().catch(() => {}); rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) })

export const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
export async function until(what: string, f: () => unknown, ms = 6000): Promise<void> {
  const end = Date.now() + ms
  for (;;) {
    let last: unknown
    try { if (f()) return } catch (e) { last = e }
    if (Date.now() > end) throw new Error('timed out waiting until ' + what + (last ? ': ' + (last as Error).message : ''))
    await wait(15)
  }
}

export class Team {
  net = new MemoryNet()
  all: Workspace[] = []
  opts: Options = { lan: false, log: process.env.LOG ? console.log : undefined }

  dir() { return join(root, 'w' + ++count) }
  node() { return { id: b64(random(16)), secret: random(32) } }

  async create(person = 'Maya', name = 'Tidewater'): Promise<Workspace> {
    const node = this.node()
    const w = Workspace.create(this.dir(), { name, person, device: person + ' laptop', node }, this.opts)
    await w.start(this.net.join(node.id))
    return this.track(w)
  }
  async begin(link: string, dir = this.dir()): Promise<Workspace> {
    const node = this.node()
    const w = Workspace.join(dir, link, node, this.opts)
    await w.start(this.net.join(node.id))
    return this.track(w)
  }
  async join(link: string, person: string): Promise<Workspace> {
    const w = await this.begin(link)
    await until(person + ' can finish joining', () => w.canFinish())
    w.finish({ person, device: person + ' laptop' })
    await until(person + ' is a member', () => w.isMember() && w.convs.size > 0)
    return w
  }
  /** Closes and opens again from disk, as after quitting the app. */
  async restart(w: Workspace): Promise<Workspace> {
    const { dir } = w, id = w.net.id
    await this.quit(w)
    return this.reopen(dir, id)
  }
  async quit(w: Workspace) { await w.stop(); open.delete(w); this.all = this.all.filter(x => x !== w) }
  async reopen(dir: string, id: string): Promise<Workspace> {
    const n = new Workspace(dir, Workspace.read(dir), this.opts)
    await n.start(this.net.join(id))
    return this.track(n)
  }
  async keeper(admin: Workspace): Promise<Keeper> {
    const node = this.node()
    const k = await Keeper.pair(this.dir(), admin.startPairing(), { name: 'Studio Mac mini', quota: 2 ** 30, node: node.secret, net: this.net.join(node.id) })
    open.add(k)
    await until('the always-on device is known', () => admin.state.keepers.size === 1)
    return k
  }
  track(w: Workspace) { this.all.push(w); open.add(w); return w }
  split(a: Workspace[], b: Workspace[], on = true) { for (const x of a) for (const y of b) this.net.block(x.net.id, y.net.id, on); if (!on) for (const x of [...a, ...b]) { x.backoff.clear(); x.connectAll() } }
}

export const chan = (w: Workspace, name = 'general'): string => {
  for (const [conv, s] of w.convs) { const c = w.channels.get(s[0]); if (c?.name === name && c.kind !== 'dm') return conv }
  throw new Error('no channel ' + name)
}
export const texts = (w: Workspace, name = 'general'): string[] => views.messages(w, { conv: name.startsWith('dm-') || name.length === 23 ? name : chan(w, name), limit: 200 }).list.map(m => m.text)
export const find = (w: Workspace, text: string) => {
  const r = w.db.get('SELECT id FROM messages WHERE text=?', text)
  if (!r) throw new Error('no message ' + text)
  return r.id as string
}
export const has = (w: Workspace, text: string) => !!w.db.get('SELECT 1 x FROM messages WHERE text=?', text)
export { views }
