import { wordlist } from '@scure/bip39/wordlists/english.js'
import { pack, sha256 } from './bytes.ts'

/** Six words, 66 bits, from the identity keys of two people. Both of them get the same six. */
export function words(ws: string, a: string, b: string): string[] {
  const h = sha256(pack('muster/words/2', ws, ...[a, b].sort()))
  let bits = 0n
  for (const b of h.subarray(0, 9)) bits = (bits << 8n) | BigInt(b)
  return Array.from({ length: 6 }, (_, i) => wordlist[Number((bits >> BigInt(61 - i * 11)) & 2047n)])
}
