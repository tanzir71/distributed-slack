import { concat, text, u32, utf8, type Bytes } from './bytes.ts'

/** A wire message: small JSON plus binary parts. */
export interface Frame { k: string; bins?: Bytes[]; [key: string]: any }

export const MAX_FRAME = 16 << 20

export function encodeFrame(f: Frame): Bytes {
  const { bins = [], ...json } = f
  const j = utf8(JSON.stringify({ ...json, _b: bins.map(b => b.length) }))
  const size = 4 + j.length + bins.reduce((n, b) => n + b.length, 0)
  return concat(u32(size), u32(j.length), j, ...bins)
}

/** Takes a frame without its leading length. */
export function decodeFrame(b: Bytes): Frame {
  const jl = new DataView(b.buffer, b.byteOffset).getUint32(0)
  if (jl > b.length - 4) throw new Error('bad frame')
  const { _b, ...f } = JSON.parse(text(b.subarray(4, 4 + jl)))
  if (typeof f.k !== 'string' || !Array.isArray(_b)) throw new Error('bad frame')
  const bins: Bytes[] = []
  let at = 4 + jl
  for (const n of _b) {
    if (!Number.isSafeInteger(n) || n < 0 || at + n > b.length) throw new Error('bad frame')
    bins.push(b.slice(at, at + n))
    at += n
  }
  return { ...f, bins } as Frame
}
