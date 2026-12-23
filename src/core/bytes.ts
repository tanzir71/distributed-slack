import { createHash, randomBytes as rb } from 'node:crypto'

export type Bytes = Uint8Array

const enc = new TextEncoder()
const dec = new TextDecoder()
export const utf8 = (s: string): Bytes => enc.encode(s)
export const text = (b: Bytes): string => dec.decode(b)
export const b64 = (b: Bytes): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64url')
export const unb64 = (s: string): Bytes => new Uint8Array(Buffer.from(s, 'base64url'))
export const hex = (b: Bytes): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('hex')
export const unhex = (s: string): Bytes => new Uint8Array(Buffer.from(s, 'hex'))
export const random = (n: number): Bytes => new Uint8Array(rb(n))
export const randomId = (n = 16): string => b64(random(n))

export function concat(...parts: Bytes[]): Bytes {
  let n = 0
  for (const p of parts) n += p.length
  const out = new Uint8Array(n)
  n = 0
  for (const p of parts) { out.set(p, n); n += p.length }
  return out
}

/** Length-prefixed concatenation, so that no two different inputs give the same bytes. */
export function pack(...parts: (Bytes | string | number)[]): Bytes {
  const out: Bytes[] = []
  for (const p of parts) {
    const b = typeof p === 'string' ? utf8(p) : typeof p === 'number' ? utf8(String(p)) : p
    out.push(u32(b.length), b)
  }
  return concat(...out)
}

export function u32(n: number): Bytes {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n)
  return b
}

export const sha256 = (...parts: Bytes[]): Bytes => {
  const h = createHash('sha256')
  for (const p of parts) h.update(p)
  return new Uint8Array(h.digest())
}

export const equal = (a: Bytes, b: Bytes): boolean =>
  a.length === b.length && Buffer.compare(a, b) === 0
