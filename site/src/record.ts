/**
 * The page's message demo. It makes a real Muster record in the visitor's browser with the app's own
 * code from src/core, and checks it the way the app does. Built into site/record.js by `npm run site`.
 */
import { Clock } from '../../src/core/clock.ts'
import { concat, hex, random, randomId, utf8, type Bytes } from '../../src/core/bytes.ts'
import { keyId, principal, verify, type Principal } from '../../src/core/crypto.ts'
import { bodyAad, bodyHash, eventId, makeEvent, readEvent, signedBytes, type Event } from '../../src/core/event.ts'

export interface Raw { id: string; head: Bytes; sig: Bytes; body: Bytes }
export type Check = [name: 'signature' | 'id' | 'body' | 'chain' | 'key', ok: boolean]

export class Maker {
  me: Principal = principal()
  ws = randomId()
  stream = randomId()
  secret = random(32)
  key = keyId(this.secret)
  clock = new Clock()
  first: Event | null = null

  async #event(text: string, prev: Event | null): Promise<Event> {
    const at = { ws: this.ws, stream: this.stream, dev: this.me.id, seq: prev ? prev.seq + 1 : 1, key: this.key }
    const nonce = random(12), k = await crypto.subtle.importKey('raw', this.secret as BufferSource, 'AES-GCM', false, ['encrypt'])
    const out = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource, additionalData: bodyAad(at) as BufferSource }, k, utf8(JSON.stringify({ t: 'msg', text })) as BufferSource)
    return makeEvent(this.me, { ws: at.ws, stream: at.stream, seq: at.seq, key: at.key, prev: prev?.id ?? '', parents: prev ? [prev.id] : [], hlc: this.clock.tick(), erase: [], files: [] }, concat(nonce, new Uint8Array(out)))
  }

  /** Signs and encrypts a message as the second record from this browser. */
  async make(text: string): Promise<Raw> {
    this.first ??= await this.#event('Joined', null)
    const { id, head, sig, body } = await this.#event(text, this.first)
    return { id, head, sig, body: body! }
  }

  /** What a teammate with the channel key reads. Null when it does not open. */
  async open(r: Raw): Promise<string | null> {
    try {
      const e = readEvent(r.head, r.sig, r.body), k = await crypto.subtle.importKey('raw', this.secret as BufferSource, 'AES-GCM', false, ['decrypt'])
      const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.body.subarray(0, 12) as BufferSource, additionalData: bodyAad(e) as BufferSource }, k, r.body.subarray(12) as BufferSource)
      return new TextDecoder().decode(out)
    } catch { return null }
  }

  /** The same five questions the app asks of a stored record. */
  check(r: Raw): Check[] {
    let e: Event | null = null
    try { e = readEvent(r.head, r.sig, null) } catch { /* a header that cannot be read fails every check that needs it */ }
    return [
      ['signature', verify(this.me.pub.s, signedBytes(r.head), r.sig)],
      ['id', eventId(r.head) === r.id],
      ['body', !!e && bodyHash(r.body) === e.bodyHash && r.body.length === e.bodyLen],
      ['chain', !!e && e.prev === this.first!.id && e.seq === this.first!.seq + 1],
      ['key', !!e && e.key === this.key],
    ]
  }

  read = (r: Raw): Event | null => { try { return readEvent(r.head, r.sig, null) } catch { return null } }
}
export { hex }
