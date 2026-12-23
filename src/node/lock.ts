/**
 * Locks the secrets a device keeps on disk. One random key locks them all, and the operating system's
 * key store locks that key.
 *
 * Some systems hand out a key at once but save it seconds later. A crash in between would lock people
 * out for good. So the key is only handed over once the system has it on disk for certain.
 */
import { existsSync, readFileSync } from 'node:fs'
import { b64, random, unb64, utf8, type Bytes } from '../core/bytes.ts'
import { decrypt, encrypt } from '../core/crypto.ts'
import { writeSafe } from '../core/disk.ts'
import type { Vault } from '../core/workspace.ts'

export interface SystemLock {
  wrap(s: string): string
  open(s: string): string
  /** True once the system has saved its own key, so that what it locks can be opened after a crash. */
  lasting(): boolean
}
interface Saved { id: string; os?: string; raw?: string }

export function lockbox(file: string, os: SystemLock): { vault: Vault; settle(): boolean; stop(): void } {
  const known = new Map<string, Bytes>(), aad = (id: string) => utf8('muster/lock/' + id)
  let keys: Saved[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).keys : []
  const save = () => writeSafe(file, JSON.stringify({ v: 1, keys }, null, 2))
  const key = (id: string) => {
    let k = known.get(id)
    if (k) return k
    const s = keys.find(x => x.id === id)
    try { k = unb64(s!.raw ?? os.open(s!.os!)) } catch { throw new Error('This computer’s key store did not give back the key that unlocks it.') }
    known.set(id, k)
    return k
  }
  /** The first key that opens. A key that does not is kept, because the key store may only be locked for now. */
  const current = () => {
    for (const s of keys) try { return [s.id, key(s.id)] as const } catch { /* try the next */ }
    const id = b64(random(6)), k = random(32)
    known.set(id, k)
    keys = [...keys, { id, raw: b64(k) }]
    if (!settle()) save()
    return [id, k] as const
  }
  function settle() {
    if (!os.lasting()) return false
    const raw = keys.filter(k => k.raw)
    if (!raw.length) return true
    keys = keys.map(k => { if (!k.raw) return k; const s = os.wrap(k.raw); return os.open(s) === k.raw ? { id: k.id, os: s } : k })
    save()
    return true
  }
  const timer = setInterval(() => { if (keys.length && settle()) clearInterval(timer) }, 500)
  timer.unref?.()
  return {
    settle, stop: () => clearInterval(timer),
    vault: {
      wrap(s) { const [id, k] = current(); return `k:${id}:${b64(encrypt(k, utf8(s), aad(id)))}` },
      open(s) { const m = /^k:([\w-]+):([\w-]+)$/.exec(s); return m ? new TextDecoder().decode(decrypt(key(m[1]), unb64(m[2]), aad(m[1]))) : s },
    },
  }
}
