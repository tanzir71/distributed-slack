/**
 * Crypto suite 1.
 *
 * Signatures: ECDSA P-384 with SHA-384. Key wrapping: ECDH P-384 combined with ML-KEM-768.
 * Content: AES-256-GCM. Key derivation: HKDF-SHA-384.
 *
 * Every signed or encrypted object carries the suite number, so a later suite can be added
 * without guessing how older objects were made. This code has not been audited.
 */
import {
  createCipheriv, createDecipheriv, createHmac, createPrivateKey, createPublicKey, diffieHellman,
  hkdfSync, sign as nodeSign, timingSafeEqual, verify as nodeVerify, type KeyObject,
} from 'node:crypto'
import { p384 } from '@noble/curves/nist.js'
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js'
import { b64, concat, pack, random, sha256, unb64, utf8, type Bytes } from './bytes.ts'

export const SUITE = 1

export const hkdf = (secret: Bytes, info: string | Bytes, len = 32, salt: Bytes = new Uint8Array(0)): Bytes =>
  new Uint8Array(hkdfSync('sha384', secret, salt, typeof info === 'string' ? utf8(info) : info, len))

export const hmac = (key: Bytes, ...parts: (Bytes | string | number)[]): Bytes =>
  new Uint8Array(createHmac('sha256', key).update(pack(...parts)).digest())

export const macOk = (a: Bytes, b: Bytes): boolean => a.length === b.length && timingSafeEqual(a, b)

// Symmetric encryption. Output is nonce (12) | ciphertext | tag (16).

export function encrypt(key: Bytes, plain: Bytes, aad: Bytes): Bytes {
  const nonce = random(12)
  const c = createCipheriv('aes-256-gcm', key, nonce)
  c.setAAD(aad)
  const ct = c.update(plain)
  c.final()
  return concat(nonce, ct, c.getAuthTag())
}

export function decrypt(key: Bytes, box: Bytes, aad: Bytes): Bytes {
  if (box.length < 28) throw new Error('ciphertext too short')
  const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12), { authTagLength: 16 })
  d.setAAD(aad)
  d.setAuthTag(box.subarray(box.length - 16))
  const out = d.update(box.subarray(12, box.length - 16))
  d.final()
  return new Uint8Array(out)
}

// Keys. Every principal (device, person, invite, always-on device) is one 32-byte seed.

/** Public half: signing key, ECDH key, ML-KEM key, all base64url. */
export interface Bundle { s: string; e: string; m: string }

export interface Principal {
  id: string
  seed: Bytes
  pub: Bundle
  signKey: KeyObject
  dhKey: KeyObject
  kemSecret: Bytes
}

function pointToJwk(compressed: Bytes) {
  const raw = p384.Point.fromBytes(compressed).toBytes(false)
  return { kty: 'EC', crv: 'P-384', x: b64(raw.subarray(1, 49)), y: b64(raw.subarray(49, 97)) }
}

const pubCache = new Map<string, KeyObject>()
function publicKey(compressed: string): KeyObject {
  let k = pubCache.get(compressed)
  if (!k) {
    k = createPublicKey({ key: pointToJwk(unb64(compressed)), format: 'jwk' })
    if (pubCache.size > 5000) pubCache.clear()
    pubCache.set(compressed, k)
  }
  return k
}

function p384Pair(seed: Bytes, info: string): { priv: KeyObject; pub: string } {
  const d = p384.utils.randomSecretKey(hkdf(seed, info, 72))
  const pub = p384.getPublicKey(d, true)
  return { priv: createPrivateKey({ key: { ...pointToJwk(pub), d: b64(d) }, format: 'jwk' }), pub: b64(pub) }
}

export const bundleId = (b: Bundle): string =>
  b64(sha256(pack('muster/principal/1', unb64(b.s), unb64(b.e), unb64(b.m))).subarray(0, 20))

export function principal(seed: Bytes = random(32)): Principal {
  const sign = p384Pair(seed, 'muster/sign/1')
  const dh = p384Pair(seed, 'muster/dh/1')
  const kem = ml_kem768.keygen(hkdf(seed, 'muster/kem/1', 64))
  const pub = { s: sign.pub, e: dh.pub, m: b64(kem.publicKey) }
  return { id: bundleId(pub), seed, pub, signKey: sign.priv, dhKey: dh.priv, kemSecret: kem.secretKey }
}

export const sign = (p: Principal, data: Bytes): Bytes =>
  new Uint8Array(nodeSign('sha384', data, { key: p.signKey, dsaEncoding: 'ieee-p1363' }))

export function verify(signPub: string, data: Bytes, sig: Bytes): boolean {
  try {
    return nodeVerify('sha384', data, { key: publicKey(signPub), dsaEncoding: 'ieee-p1363' }, sig)
  } catch { return false }
}

/** Runs on the libuv thread pool, so a long catch-up does not freeze the app. */
export const verifyAsync = (signPub: string, data: Bytes, sig: Bytes): Promise<boolean> =>
  new Promise(done => {
    try {
      nodeVerify('sha384', data, { key: publicKey(signPub), dsaEncoding: 'ieee-p1363' }, sig, (e, ok) => done(!e && ok))
    } catch { done(false) }
  })

// Sealed boxes: one payload, readable by several principals.

export interface Sealed {
  v: number
  /** Ephemeral ECDH public key. */
  e: string
  /** Per recipient: id (left out when recipients should stay private), KEM ciphertext, wrapped key. */
  r: { i?: string; c: string; k: string }[]
  /** The payload under the wrapped key. */
  x: string
}

const kek = (dh: Bytes, kem: Bytes, eph: string, ct: string, to: string, ctx: string): Bytes =>
  hkdf(concat(dh, kem), sha256(pack('muster/seal/1', eph, ct, to, ctx)))

export function seal(to: Bundle[], payload: unknown, ctx: string, anonymous = false): Sealed {
  const eph = p384Pair(random(32), 'muster/eph/1')
  const key = random(32)
  const aad = pack('muster/seal/1', ctx)
  const r = to.map(b => {
    const id = bundleId(b)
    const kem = ml_kem768.encapsulate(unb64(b.m))
    const dh = new Uint8Array(diffieHellman({ privateKey: eph.priv, publicKey: publicKey(b.e) }))
    const c = b64(kem.cipherText)
    const k = b64(encrypt(kek(dh, kem.sharedSecret, eph.pub, c, id, ctx), key, aad))
    return anonymous ? { c, k } : { i: id, c, k }
  })
  if (anonymous) r.sort((a, b) => (a.c < b.c ? -1 : 1))
  return { v: SUITE, e: eph.pub, r, x: b64(encrypt(key, utf8(JSON.stringify(payload)), aad)) }
}

export function unseal<T = unknown>(p: Principal, box: Sealed, ctx: string): T | null {
  if (box?.v !== SUITE || !Array.isArray(box.r)) return null
  const aad = pack('muster/seal/1', ctx)
  let dh: Bytes | undefined
  for (const r of box.r) {
    if (r.i && r.i !== p.id) continue
    try {
      dh ??= new Uint8Array(diffieHellman({ privateKey: p.dhKey, publicKey: publicKey(box.e) }))
      const kem = ml_kem768.decapsulate(unb64(r.c), p.kemSecret)
      const key = decrypt(kek(dh, kem, box.e, r.c, p.id, ctx), unb64(r.k), aad)
      return JSON.parse(Buffer.from(decrypt(key, unb64(box.x), aad)).toString('utf8')) as T
    } catch { /* not for us, or damaged */ }
  }
  return null
}

/** Names a symmetric key without revealing it. */
export const keyId = (secret: Bytes): string => b64(sha256(pack('muster/key/1', secret)).subarray(0, 12))
