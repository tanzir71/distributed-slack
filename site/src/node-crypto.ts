/** The few parts of node:crypto that a Muster record needs, for browsers. The page's own demo is the only user. */
import { p384 } from '@noble/curves/nist.js'
import { sha256, sha384 } from '@noble/hashes/sha2.js'
import { hmac } from '@noble/hashes/hmac.js'
import { hkdf } from '@noble/hashes/hkdf.js'

type Bytes = Uint8Array
const un = (s: string): Bytes => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
const algo = (n: string) => (n === 'sha384' ? sha384 : sha256)

export const randomBytes = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n))
export const createHash = (n: string) => { const h = algo(n).create(), me = { update(b: Bytes) { h.update(b); return me }, digest: () => h.digest() }; return me }
export const createHmac = (n: string, key: Bytes) => { const h = hmac.create(algo(n), key), me = { update(b: Bytes) { h.update(b); return me }, digest: () => h.digest() }; return me }
export const hkdfSync = (n: string, secret: Bytes, salt: Bytes, info: Bytes, len: number): Bytes => hkdf(algo(n), secret, salt, info, len)
export const timingSafeEqual = (a: Bytes, b: Bytes) => { let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return !d }

interface Jwk { x: string; y: string; d?: string }
interface Key { pub: Bytes; priv?: Bytes }
const key = ({ key: k }: { key: Jwk }): Key => ({ pub: new Uint8Array([4, ...un(k.x), ...un(k.y)]), priv: k.d ? un(k.d) : undefined })
export const createPrivateKey = key
export const createPublicKey = key
/** ECDSA with SHA-384 and a 96-byte signature, the same as Node's 'ieee-p1363' encoding. */
export const sign = (_: string, data: Bytes, o: { key: Key }): Bytes => p384.sign(data, o.key.priv!, { lowS: false })
export const verify = (_: string, data: Bytes, o: { key: Key }, sig: Bytes): boolean => p384.verify(sig, data, o.key.pub, { lowS: false })

const no = (): never => { throw new Error('Not part of this page') }
export { no as createCipheriv, no as createDecipheriv, no as diffieHellman }
