import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub } from '../src/node/hub.ts'
import { lockbox, type SystemLock } from '../src/node/lock.ts'
import { until } from './sim.ts'

/** A key store that hands out a key at once and only saves it later, as Chromium does on Windows. */
class Late implements SystemLock {
  saved = ''
  key = ''
  boot() { this.key = this.saved || Math.random().toString(36) }
  persist() { this.saved = this.key }
  wrap(s: string) { return JSON.stringify([this.key, s]) }
  open(s: string) { const [k, v] = JSON.parse(s); if (k !== this.key) throw new Error('wrong key'); return v }
  lasting() { return !!this.saved }
}

test('a crash before the system saves its key does not lock anyone out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'muster-lock-')), file = join(dir, 'lock.json'), os = new Late()
  os.boot()
  let box = lockbox(file, os)
  const secret = box.vault.wrap('my secret')
  assert.ok(!secret.includes('my secret'))
  box.stop()
  // The power goes out. The system never saved its key and makes a new one.
  os.boot()
  box = lockbox(file, os)
  assert.equal(box.vault.open(secret), 'my secret')
  // Now it is saved, so the key on disk is handed over and no longer readable without the system.
  os.persist()
  assert.ok(box.settle())
  assert.ok(!('raw' in JSON.parse(readFileSync(file, 'utf8')).keys[0]))
  box.stop()
  os.boot()
  box = lockbox(file, os)
  assert.equal(box.vault.open(secret), 'my secret')
  box.stop()
  rmSync(dir, { recursive: true, force: true })
})

test('a key store that is closed for now is not mistaken for a new start', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'muster-lock-')), os = new Late()
  os.boot(); os.persist()
  let shut = false
  const sys: SystemLock = { wrap: s => os.wrap(s), lasting: () => !shut && os.lasting(), open: s => { if (shut) throw new Error('locked'); return os.open(s) } }
  let box = lockbox(join(dir, 'lock.json'), sys), hub = await Hub.open(join(dir, 'data'), { vault: box.vault, relays: 'off' })
  const id = await hub.create({ name: 'Tidewater', person: 'Maya', device: 'Laptop' })
  await hub.close(); box.stop()
  shut = true
  box = lockbox(join(dir, 'lock.json'), sys); hub = await Hub.open(join(dir, 'data'), { vault: box.vault, relays: 'off' })
  assert.equal(hub.spaces.size, 0)
  assert.match(hub.view().broken[0].why, /key store/)
  shut = false
  await hub.load(id as unknown as string)
  await until('it opens', () => hub.spaces.size === 1 && !hub.broken.size)
  await hub.close(); box.stop()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})
