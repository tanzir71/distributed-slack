/** Replaces a small file so that a crash or power cut leaves the old one or the new one, never half of either. */
import { closeSync, fsyncSync, openSync, renameSync, writeSync } from 'node:fs'

export function writeSafe(path: string, data: string) {
  const tmp = path + '.new', f = openSync(tmp, 'w', 0o600), bytes = Buffer.from(data)
  try { for (let at = 0; at < bytes.length;) at += writeSync(f, bytes, at); fsyncSync(f) } finally { closeSync(f) }
  for (let n = 0; ; n++) {
    // On Windows a virus scanner may hold the file for a moment.
    try { return renameSync(tmp, path) } catch (e) { if (n > 9 || !/^(EPERM|EACCES|EBUSY)$/.test((e as NodeJS.ErrnoException).code ?? '')) throw e }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
  }
}
