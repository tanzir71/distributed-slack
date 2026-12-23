/** Only what src/core/bytes.ts asks of Buffer. */
type Bytes = Uint8Array
const wrap = (b: Bytes) => Object.assign(b, {
  toString: (as?: string) => as === 'hex' ? Array.from(b, x => x.toString(16).padStart(2, '0')).join('') : as === 'base64url' ? btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '') : new TextDecoder().decode(b),
})
export const Buffer = {
  from(v: string | ArrayBuffer | Bytes, a?: string | number, len?: number) {
    if (typeof v !== 'string') return wrap(v instanceof Uint8Array ? v : new Uint8Array(v, a as number, len))
    return wrap(a === 'hex' ? Uint8Array.from(v.match(/../g) ?? [], h => parseInt(h, 16)) : Uint8Array.from(atob(v.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)))
  },
  compare(a: Bytes, b: Bytes) { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return a.length - b.length },
}
