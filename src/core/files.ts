/**
 * Files. Each file is cut into pieces, each piece is encrypted with a key that only travels inside
 * the message, and pieces are named by their hash. Any device that holds a piece can hand it on.
 */
import { b64, pack, random, text, unb64, utf8, type Bytes } from './bytes.ts'
import { decrypt, encrypt } from './crypto.ts'
import type { Event } from './event.ts'
import type { FileRef } from './ops.ts'
import type { Link, Statement } from './replica.ts'
import type { Workspace } from './workspace.ts'

export const PIECE = 512 << 10
const AT_ONCE = 6
interface Manifest { v: 1; size: number; piece: number; ids: string[] }
interface Job { id: string; key: Bytes; manifest: Manifest | null; need: string[]; tried: Map<string, Set<Link>>; asked: boolean; total: number }

const manifestAad = pack('muster/manifest/1')
const pieceAad = (i: number) => pack('muster/piece/1', i)

export class FileStore {
  w: Workspace
  jobs = new Map<string, Job>()
  private byPiece = new Map<string, Job>()
  private offered = new Map<string, number>()
  constructor(w: Workspace) { this.w = w }

  /** Encrypts and stores a file from this computer. */
  async add(meta: { name: string; mime: string; thumb?: string; w?: number; h?: number; secs?: number; wave?: number[] }, source: AsyncIterable<Uint8Array>, max = 2 ** 31): Promise<FileRef> {
    const key = random(32)
    const ids: string[] = []
    let size = 0
    let held: Uint8Array[] = [], n = 0
    const flush = (all: boolean) => {
      let buf = Buffer.concat(held)
      while (buf.length >= PIECE || (all && buf.length)) {
        const p = buf.subarray(0, PIECE)
        ids.push(this.w.writeBlob(encrypt(key, p, pieceAad(ids.length))))
        buf = buf.subarray(PIECE)
      }
      held = buf.length ? [buf] : []
      n = buf.length
    }
    for await (const c of source) {
      size += c.length
      if (size > max) throw new Error('Files can be up to 2 GB.')
      held.push(c); n += c.length
      if (n >= PIECE) flush(false)
    }
    flush(true)
    const id = this.w.writeBlob(encrypt(key, utf8(JSON.stringify({ v: 1, size, piece: PIECE, ids } satisfies Manifest)), manifestAad))
    const ref: FileRef = { id, key: b64(key), name: meta.name.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200) || 'file', mime: meta.mime.slice(0, 100), size }
    if (meta.thumb && meta.thumb.length < 40_000 && meta.thumb.startsWith('data:image/')) ref.thumb = meta.thumb
    if (meta.w && meta.h) { ref.w = meta.w; ref.h = meta.h }
    if (meta.secs) ref.secs = meta.secs
    if (meta.wave?.length) ref.wave = meta.wave.slice(0, 80).map(n => Math.max(0, Math.min(100, Math.round(n))))
    return ref
  }

  private manifest(id: string, key: Bytes): Manifest | null {
    const b = this.w.readBlob(id)
    if (!b) return null
    try {
      const m = JSON.parse(text(decrypt(key, b, manifestAad))) as Manifest
      return m.v === 1 && Array.isArray(m.ids) && m.piece > 0 ? m : null
    } catch { return null }
  }

  noteFile(f: FileRef, e: Event, conv: string, person: string, at: number) {
    if (typeof f?.id !== 'string' || typeof f.key !== 'string') return
    const m = this.manifest(f.id, unb64(f.key))
    const have = m && m.ids.every(i => this.w.hasBlob(i)) ? 2 : 0
    this.w.db.run('INSERT OR REPLACE INTO files(id,msg,stream,conv,name,mime,size,key,by,at,have,ref) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      f.id, e.id, e.stream, conv, String(f.name), String(f.mime), Number(f.size) || 0, f.key, person, at, have, JSON.stringify(f))
    this.w.changed('files')
    if (have === 2) this.w.stateSoon(e.stream)
    else if ((Number(f.size) || 0) <= (this.w.opts.autoFetch ?? 25 << 20)) this.w.after(50, () => this.fetch(f.id))
  }

  row(id: string) { return this.w.db.get('SELECT * FROM files WHERE id=? LIMIT 1', id) }
  complete(stream: string): string[] { return this.w.db.all('SELECT DISTINCT id FROM files WHERE stream=? AND have=2 ORDER BY id', stream).map(r => r.id) }
  holders(stream: string, id: string): string[] {
    const out = new Set<string>()
    for (const [d, s] of this.w.ackOf(stream)) if (s.files.includes(id)) { const p = this.w.personOf(d); if (p && this.w.state.people.get(p)?.active) out.add(p) }
    return [...out]
  }
  keeperHas(stream: string, id: string): boolean {
    return [...this.w.ackOf(stream)].some(([d, s]) => this.w.state.keepers.get(d)?.active && s.files.includes(id))
  }

  // --- fetching ---------------------------------------------------------

  fetch(id: string) {
    const r = this.row(id)
    if (!r || r.have === 2) return
    let j = this.jobs.get(id)
    if (!j) { j = { id, key: unb64(r.key), manifest: null, need: [id], tried: new Map(), asked: true, total: 0 }; this.jobs.set(id, j) }
    j.tried.clear()
    this.plan(j)
    this.run()
    this.w.changed('files')
  }
  cancel(id: string) { const j = this.jobs.get(id); if (j) { this.jobs.delete(id); for (const n of j.need) this.byPiece.delete(n) } this.w.changed('files') }

  private plan(j: Job) {
    j.manifest ??= this.manifest(j.id, j.key)
    if (j.manifest) { j.need = [...new Set(j.manifest.ids)].filter(i => !this.w.hasBlob(i)); j.total = j.manifest.ids.length }
    else j.need = [j.id]
    for (const n of j.need) this.byPiece.set(n, j)
    if (j.manifest && !j.need.length) this.finish(j)
  }

  private finish(j: Job) {
    this.jobs.delete(j.id)
    this.w.db.run('UPDATE files SET have=2 WHERE id=?', j.id)
    for (const r of this.w.db.all('SELECT DISTINCT stream,conv FROM files WHERE id=?', j.id)) { this.w.stateSoon(r.stream); this.w.changed('conv', r.conv) }
    this.w.changed('files')
    this.offerAll()
  }

  progress(id: string): { have: number; total: number } | null {
    const j = this.jobs.get(id)
    return j ? { have: j.total - (j.manifest ? j.need.length : j.total), total: j.total } : null
  }

  /** Hands out pieces to connections that can probably supply them. */
  private run() {
    for (const j of this.jobs.values()) {
      const r = this.row(j.id)
      if (!r) { this.jobs.delete(j.id); continue }
      const links = [...this.w.links].filter(l => l.remote && (l.remote.kind === 'member' || l.remote.kind === 'keeper') && this.w.canSee(l.remote, r.stream))
      links.sort((a, b) => a.blobWait.size - b.blobWait.size)
      const inFlight = new Set(links.flatMap(l => [...l.blobWait.keys()]))
      for (const id of j.need) {
        if (inFlight.has(id)) continue
        const tried = j.tried.get(id)
        const l = links.filter(l => l.blobWait.size < AT_ONCE && !tried?.has(l)).sort((a, b) => a.blobWait.size - b.blobWait.size)[0]
        if (!l) { if (links.every(l => l.blobWait.size >= AT_ONCE)) return; continue }
        const t = tried ?? new Set<Link>()
        t.add(l)
        j.tried.set(id, t)
        this.w.wantBlobs(l, [id])
      }
    }
  }

  onBlob(l: Link, id: string) {
    const j = this.byPiece.get(id)
    if (j) {
      this.byPiece.delete(id)
      j.need = j.need.filter(x => x !== id)
      if (!j.manifest || !j.need.length) this.plan(j)
      this.w.changed('files')
    }
    void l
    this.run()
  }
  onBlobMissing(_l: Link, _id: string) { this.run() }
  linkUp(l: Link) {
    for (const j of this.jobs.values()) for (const s of j.tried.values()) s.delete(l)
    this.run()
  }
  linkDown(_l: Link) { this.w.after(200, () => this.run()) }

  onStatement(s: Statement) {
    if (this.w.state.keepers.has(s.dev)) return this.offerAll()
    if (s.dev === this.w.me.id || !s.files.length) return
    for (const j of this.jobs.values()) if (s.files.includes(j.id)) {
      const l = [...this.w.links].find(l => l.remote?.id === s.dev)
      if (l) for (const t of j.tried.values()) t.delete(l)
      this.run()
    }
  }

  /** Tells always-on devices about complete files they do not hold yet. They then ask for the pieces. */
  offerAll() {
    for (const l of this.w.links) {
      if (l.remote?.kind !== 'keeper') continue
      for (const r of this.w.db.all('SELECT DISTINCT id,stream,key,size FROM files WHERE have=2 ORDER BY at DESC LIMIT 500')) {
        const st = this.w.ackOf(r.stream).get(l.remote.id)
        const k = l.remote.id + r.id
        if (!st || st.files.includes(r.id) || (this.offered.get(k) ?? 0) > Date.now() - 60_000) continue
        const m = this.manifest(r.id, unb64(r.key))
        if (!m) continue
        this.offered.set(k, Date.now())
        l.send({ k: 'offer', s: r.stream, f: r.id, ids: [r.id, ...new Set(m.ids)] })
      }
    }
  }

  // --- reading ------------------------------------------------------------------

  async *read(id: string, from = 0, to = Infinity): AsyncGenerator<Bytes> {
    const r = this.row(id)
    if (!r) throw new Error('That file is not on this device.')
    const key = unb64(r.key), m = this.manifest(id, key)
    if (!m) throw new Error('That file is not on this device.')
    const last = Math.min(to, m.size - 1)
    for (let i = Math.floor(from / m.piece); i < m.ids.length && i * m.piece <= last; i++) {
      const b = this.w.readBlob(m.ids[i])
      if (!b) throw new Error('Part of that file is missing.')
      const p = decrypt(key, b, pieceAad(i)), start = i * m.piece
      yield p.subarray(Math.max(0, from - start), Math.min(p.length, last - start + 1))
      await new Promise(done => setImmediate(done))
    }
  }

  dropFor(msg: string) {
    for (const r of this.w.db.all('SELECT * FROM files WHERE msg=?', msg)) {
      this.w.db.run('DELETE FROM files WHERE id=? AND msg=?', r.id, msg)
      if (this.row(r.id)) continue
      this.cancel(r.id)
      const m = this.manifest(r.id, unb64(r.key))
      for (const i of m?.ids ?? []) this.w.dropBlob(i)
      this.w.dropBlob(r.id)
      this.w.stateSoon(r.stream)
    }
  }
}
