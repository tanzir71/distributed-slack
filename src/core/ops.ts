/** What goes inside encrypted bodies, other than control operations. */
import type { Sealed } from './crypto.ts'

export interface FileRef {
  /** Hash of the encrypted manifest. */
  id: string
  key: string
  name: string
  mime: string
  size: number
  /** Small preview as a data URL, for images. */
  thumb?: string
  w?: number
  h?: number
  /** Seconds, for voice messages. */
  secs?: number
  /** Loudness from 0 to 100, for drawing a voice message. */
  wave?: number[]
}

export type ChannelKind = 'public' | 'private' | 'dm'

export interface Poll { q: string; options: string[]; many?: boolean }
/** A link preview, made on the sender's device so readers never contact the site. */
export interface LinkCard { url: string; site: string; title: string; text: string; img?: string }
/** Where a forwarded message came from. The text is copied, so people outside that channel can read it. */
export interface Forward { id: string; person: string; at: number; text: string; conv: string; files?: FileRef[] }

export type ChannelOp =
  /** `without` lists the removed devices of these people that were not given the key. */
  | { t: 'meta'; kind: ChannelKind; name: string; topic: string; people: string[]; key: string; without?: string[]; again?: { by: string; at: number; archived: boolean } }
  | { t: 'set'; name?: string; topic?: string; archived?: boolean }
  | { t: 'add'; people: string[] }
  | { t: 'drop'; person: string; cut: Record<string, number> }
  | { t: 'rekey'; key: string; people: string[]; without?: string[] }

export type ContentOp =
  | { t: 'msg'; text: string; files?: FileRef[]; thread?: string; also?: boolean; to?: string[]; all?: boolean; sys?: string; as?: { name: string; at: number }; poll?: Poll; links?: LinkCard[]; fwd?: Forward }
  | { t: 'vote'; of: string; pick: number[] }
  | { t: 'close'; of: string }
  | { t: 'edit'; of: string; text: string; to?: string[] }
  | { t: 'del'; of: string; c?: string[] }
  | { t: 'react'; of: string; emoji: string; on: boolean }
  | { t: 'pin'; of: string; on: boolean }
  | { t: 'note'; note: string; title: string }
  | { t: 'noteop'; note: string; u: string }
  | { t: 'notedel'; note: string }

export type SelfOp =
  | { t: 'read'; vv: Record<string, Record<string, number>> }
  | { t: 'join'; conv: string; on: boolean }
  | { t: 'mute'; conv: string; level: 'all' | 'mentions' | 'none' }
  | { t: 'star'; conv: string; on: boolean }
  /** Kept for later. `at` is when to be reminded; text is for reminders that are not about a message. */
  | { t: 'save'; msg: string; on: boolean; at?: number; done?: boolean; text?: string }
  | { t: 'pref'; k: string; v: unknown }
  | { t: 'hide'; msg: string }
  | { t: 'done'; ids: string[] }

export type DirectoryOp = { t: 'chan'; stream: string } | { t: 'emoji'; name: string; img?: string; off?: boolean }

/** Contents of sealed letters in the mail stream. */
export type Letter =
  | { k: 'epoch'; control: string; members?: string; derived?: { stream: string; id: string; secret: string }[] }
  /** `identity` is the seed of the key in use, for a new device. `past` holds the seeds before it, oldest first. */
  | { k: 'bundle'; control: string[]; members: string[]; derived: { stream: string; id: string; secret: string }[]; streams?: { stream: string; keys: string[] }[]; identity?: string; person?: string; past?: string[] }
  /** Identity seeds for a person's own devices, oldest first. The last one is new. */
  | { k: 'identity'; seeds: string[] }
  | { k: 'grant'; stream: string; keys: string[] }
  | { k: 'guest'; stream: string; derived: { stream: string; id: string; secret: string }[] }

export type { Sealed }

export const isChannelOp = (o: { t: string }): o is ChannelOp => ['meta', 'set', 'add', 'drop', 'rekey'].includes(o.t)

// --- what other members send is not trusted to have the right shape --------------------------------

export const MAX_TEXT = 40_000
/** Removes characters that hide, or that turn text around so that "gpj.exe" reads as "exe.jpg". */
export const clean = (s: unknown, max: number): string =>
  (typeof s === 'string' || typeof s === 'number' ? String(s) : '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '').trim().slice(0, max)
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
const isId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100
const ids = (x: unknown, max = 1000) => (Array.isArray(x) ? x.filter(isId).slice(0, max) : [])
const num = (x: unknown, max: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(x, max) : 0)
const FAR = 8.64e15

export function tidyFile(f: any): FileRef | null {
  if (!f || !/^[\w-]{43}$/.test(String(f.id)) || !/^[\w-]{40,50}$/.test(String(f.key))) return null
  const out: FileRef = { id: f.id, key: f.key, name: clean(f.name, 200) || 'file', mime: clean(f.mime, 100) || 'application/octet-stream', size: num(f.size, 2 ** 50) }
  if (typeof f.thumb === 'string' && f.thumb.length < 60_000 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(f.thumb)) out.thumb = f.thumb
  if (num(f.w, 1) && num(f.h, 1)) { out.w = num(f.w, 50_000); out.h = num(f.h, 50_000) }
  if (num(f.secs, 1)) out.secs = num(f.secs, 86_400)
  if (Array.isArray(f.wave)) out.wave = f.wave.slice(0, 200).map((n: unknown) => num(n, 100))
  return out
}
export const tidyFiles = (x: unknown): FileRef[] => (Array.isArray(x) ? x.slice(0, 20).map(tidyFile).filter(f => f !== null) : [])

/** Copies only the known, well-formed parts of a channel's operation. Anything else becomes an operation that does nothing. */
export function tidy(o: any): ChannelOp | ContentOp | { t: '' } {
  const none = { t: '' } as const
  switch (o?.t) {
    case 'meta': return ['public', 'private', 'dm'].includes(o.kind) ? { t: 'meta', kind: o.kind, name: clean(o.name, 80), topic: clean(o.topic, 250), people: ids(o.people), key: str(o.key, 100), ...(o.without ? { without: ids(o.without, 5000) } : {}), ...(o.again && isId(o.again.by) ? { again: { by: o.again.by, at: num(o.again.at, FAR), archived: !!o.again.archived } } : {}) } : none
    case 'set': return { t: 'set', ...(o.name !== undefined ? { name: clean(o.name, 80) } : {}), ...(o.topic !== undefined ? { topic: clean(o.topic, 250) } : {}), ...(o.archived !== undefined ? { archived: !!o.archived } : {}) }
    case 'add': return { t: 'add', people: ids(o.people) }
    case 'drop': return isId(o.person) ? { t: 'drop', person: o.person, cut: Object.fromEntries(Object.entries(o.cut && typeof o.cut === 'object' ? o.cut : {}).filter(([k, v]) => isId(k) && Number.isSafeInteger(v) && (v as number) >= 0).slice(0, 5000)) as Record<string, number> } : none
    case 'rekey': return isId(o.key) ? { t: 'rekey', key: o.key, people: ids(o.people), ...(o.without ? { without: ids(o.without, 5000) } : {}) } : none
    case 'msg': return {
      t: 'msg', text: str(o.text, MAX_TEXT), files: tidyFiles(o.files), also: !!o.also, all: !!o.all, ...(isId(o.thread) ? { thread: o.thread } : {}), ...(o.to ? { to: ids(o.to) } : {}), ...(o.sys ? { sys: str(o.sys, 100) } : {}),
      ...(o.as && typeof o.as === 'object' ? { as: { name: clean(o.as.name, 60) || 'Someone', at: num(o.as.at, FAR) } } : {}), ...(o.poll ? { poll: o.poll } : {}), ...(o.links ? { links: o.links } : {}), ...(o.fwd ? { fwd: o.fwd } : {}),
    }
    case 'edit': return isId(o.of) ? { t: 'edit', of: o.of, text: str(o.text, MAX_TEXT), ...(o.to ? { to: ids(o.to) } : {}) } : none
    case 'vote': return isId(o.of) ? { t: 'vote', of: o.of, pick: Array.isArray(o.pick) ? o.pick.slice(0, 10) : [] } : none
    case 'close': return isId(o.of) ? { t: 'close', of: o.of } : none
    case 'del': return isId(o.of) ? { t: 'del', of: o.of, ...(o.c ? { c: ids(o.c) } : {}) } : none
    case 'react': return isId(o.of) && clean(o.emoji, 40) ? { t: 'react', of: o.of, emoji: str(o.emoji, 40), on: !!o.on } : none
    case 'pin': return isId(o.of) ? { t: 'pin', of: o.of, on: !!o.on } : none
    case 'note': return isId(o.note) ? { t: 'note', note: o.note, title: clean(o.title, 120) } : none
    case 'noteop': return isId(o.note) && typeof o.u === 'string' ? { t: 'noteop', note: o.note, u: o.u } : none
    case 'notedel': return isId(o.note) ? { t: 'notedel', note: o.note } : none
  }
  return none
}
