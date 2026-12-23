/**
 * Events are the only thing peers replicate. An event is a signed header plus an encrypted body.
 * The header names the body by hash, so a body can be erased later while the log stays verifiable.
 */
import { b64, pack, sha256, text, utf8, type Bytes } from './bytes.ts'
import { sign, SUITE, type Principal } from './crypto.ts'
import { validHlc } from './clock.ts'

export interface Head {
  ws: string
  stream: string
  dev: string
  /** Position in this device's own chain for this stream, from 1. */
  seq: number
  /** The device's previous event in this stream, or ''. */
  prev: string
  /** The newest events the device had seen in this stream. */
  parents: string[]
  hlc: string
  /** Which key encrypts the body. '' means the body is a sealed box. */
  key: string
  bodyHash: string
  bodyLen: number
  /** Events whose bodies every device should erase. Readable by always-on devices, which must obey it too. */
  erase: string[]
  /** File ids the body refers to. */
  files: string[]
}

export interface Event extends Head {
  id: string
  head: Bytes
  sig: Bytes
  /** null once erased. */
  body: Bytes | null
}

export const eventId = (head: Bytes): string => b64(sha256(utf8('muster/event/1\0'), head))
export const signedBytes = (head: Bytes): Bytes => pack('muster/event-sig/1', head)
export const bodyHash = (body: Bytes): string => b64(sha256(utf8('muster/body/1\0'), body))
export const bodyAad = (h: Pick<Head, 'ws' | 'stream' | 'dev' | 'seq' | 'key'>): Bytes =>
  pack('muster/body/1', h.ws, h.stream, h.dev, h.seq, h.key)

export function makeEvent(by: Principal, h: Omit<Head, 'bodyHash' | 'bodyLen' | 'dev'>, body: Bytes): Event {
  const full: Head = { ...h, dev: by.id, bodyHash: bodyHash(body), bodyLen: body.length }
  const head = utf8(JSON.stringify([
    SUITE, full.ws, full.stream, full.dev, full.seq, full.prev, full.parents, full.hlc, full.key,
    full.bodyHash, full.bodyLen, full.erase, full.files,
  ]))
  return { ...full, id: eventId(head), head, sig: sign(by, signedBytes(head)), body }
}

const isId = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{3,64}$/.test(s)
const idList = (a: unknown, max: number): a is string[] => Array.isArray(a) && a.length <= max && a.every(isId)

/** Parses and checks the shape. The signature is checked separately, because it needs the device's key. */
export function readEvent(head: Bytes, sig: Bytes, body: Bytes | null): Event {
  if (head.length > 64_000 || sig.length !== 96) throw new Error('bad event size')
  const a = JSON.parse(text(head)) as unknown[]
  if (!Array.isArray(a) || a[0] !== SUITE || a.length !== 13) throw new Error('unknown event version')
  const [, ws, stream, dev, seq, prev, parents, hlc, key, bh, bl, erase, files] = a as any[]
  if (!isId(ws) || !isId(stream) || !isId(dev) || !Number.isSafeInteger(seq) || seq < 1) throw new Error('bad event')
  if ((seq === 1) !== (prev === '') || (prev !== '' && !isId(prev))) throw new Error('bad chain')
  if (!idList(parents, 200) || !validHlc(hlc) || typeof key !== 'string' || !isId(bh)) throw new Error('bad event')
  if (!Number.isSafeInteger(bl) || bl < 0 || bl > 4 << 20 || !idList(erase, 500) || !idList(files, 50)) throw new Error('bad event')
  if (body && (body.length !== bl || bodyHash(body) !== bh)) throw new Error('body does not match')
  return { ws, stream, dev, seq, prev, parents, hlc, key, bodyHash: bh, bodyLen: bl, erase, files, id: eventId(head), head, sig, body }
}
