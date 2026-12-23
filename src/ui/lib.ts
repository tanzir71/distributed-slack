/** The live connection to this device's own server, where we are in the app, and small helpers. */
import { firstLook } from './preview.ts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { HubApi, SpaceApi } from '../node/api.ts'
import type { FileRef } from '../core/ops.ts'

type Arg<F> = F extends (x: any, a: infer A) => any ? A : undefined
type Ret<F> = F extends (...a: any[]) => infer R ? Awaited<R> : never
type Args<F> = F extends (...a: infer P) => any ? P extends [any, infer A, ...any] ? [a: A] : [] : never
export type Q<K extends keyof SpaceApi> = Ret<SpaceApi[K]>
export type Summary = Q<'summary'>
export type Person = Summary['people'][number]
export type Channel = Summary['channels'][number]
export type Message = Q<'messages'>['list'][number]
export type FileState = Message['files'][number]
export type HubView = Ret<HubApi['hub']>

// --- connection -----------------------------------------------------------------

let sock: WebSocket | null = null
let seq = 0
const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>()
let queue: string[] = []
const pushes = new Set<(m: any) => void>()
export const onPush = (f: (m: any) => void) => { pushes.add(f); return () => { pushes.delete(f) } }

function connect() {
  const s = new WebSocket(location.origin.replace('http', 'ws') + '/live')
  s.onopen = () => { sock = s; setUi({ link: true }); for (const m of queue) s.send(m); queue = []; refetch(() => true); window.dispatchEvent(new Event('linked')) }
  s.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id) {
      const w = waiting.get(m.id)
      waiting.delete(m.id)
      if (m.err !== undefined) w?.no(new Error(m.err)); else w?.ok(m.v)
    } else {
      if (m.e === 'change') refetch(q => (q.ws === m.ws || !q.ws) && q.topics.some(t => t.endsWith('*') ? m.topics.some((x: string) => x.startsWith(t.slice(0, -1))) : m.topics.includes(t)))
      for (const f of pushes) f(m)
    }
  }
  s.onclose = () => {
    sock = null
    setUi({ link: false })
    for (const w of waiting.values()) w.no(new Error('Muster stopped running. Open it again.'))
    waiting.clear()
    setTimeout(connect, 1000)
  }
}
function call(m: string, ws: string, a: unknown): Promise<any> {
  return new Promise((ok, no) => {
    const id = ++seq, t = JSON.stringify({ id, m, ws, a })
    waiting.set(id, { ok, no })
    if (sock) sock.send(t); else queue.push(t)
  })
}
export const hub = <K extends keyof HubApi>(m: K, ...a: Args<HubApi[K]>): Promise<Ret<HubApi[K]>> => call(m, '', a[0])
/** Asks a workspace that may not be the one on screen. */
export const apiIn = <K extends keyof SpaceApi>(ws: string, m: K, ...a: Args<SpaceApi[K]>): Promise<Ret<SpaceApi[K]>> => call(m, ws, a[0])
export const api = <K extends keyof SpaceApi>(m: K, ...a: Args<SpaceApi[K]>): Promise<Ret<SpaceApi[K]>> => call(m, ui.ws, a[0])
/** Runs an action and shows the reason if it cannot be done. */
export async function act<K extends keyof SpaceApi>(m: K, ...a: Args<SpaceApi[K]>): Promise<Ret<SpaceApi[K]> | undefined> {
  try { return await api(m, ...a) } catch (e) { toast((e as Error).message, { bad: true }) }
}

// --- questions that stay up to date --------------------------------------------------

interface Query { key: string; ws: string; m: string; a: unknown; topics: string[]; v: any; err: string; used: number; busy: boolean; again: boolean; subs: Set<() => void> }
const queries = new Map<string, Query>()
function refetch(which: (q: Query) => boolean) {
  for (const q of [...queries.values()]) if (which(q)) { if (q.subs.size) load(q); else queries.delete(q.key) }
}
async function load(q: Query) {
  if (q.busy) { q.again = true; return }
  q.busy = true
  try {
    const v = await call(q.m, q.ws, q.a)
    if (JSON.stringify(v) !== JSON.stringify(q.v) || q.err) { q.v = v; q.err = '' }
  } catch (e) { q.err = (e as Error).message }
  q.busy = false
  for (const f of q.subs) f()
  if (q.again) { q.again = false; load(q) }
}
function query(ws: string, m: string, a: unknown, topics: string[]): Query {
  const key = ws + m + JSON.stringify(a ?? null)
  let q = queries.get(key)
  if (!q) {
    q = { key, ws, m, a, topics, v: undefined, err: '', used: 0, busy: false, again: false, subs: new Set() }
    queries.set(key, q)
    if (queries.size > 120) for (const o of queries.values()) if (!o.subs.size && o !== q) { queries.delete(o.key); break }
  }
  q.topics = topics
  return q
}
function useQuery(ws: string, m: string, a: unknown, topics: string[], skip = false) {
  const q = query(ws, m, a, topics)
  const [, set] = useState(0)
  useEffect(() => {
    if (skip) return
    const f = () => set(n => n + 1)
    q.subs.add(f)
    if (q.v === undefined) load(q)
    return () => { q.subs.delete(f) }
  }, [q, skip])
  return q
}
/** An answer from this workspace that refreshes when any of the topics change. */
export function useLive<K extends keyof SpaceApi>(m: K, a: Arg<SpaceApi[K]>, topics: string[], skip = false): Ret<SpaceApi[K]> | undefined { return useQuery(ui.ws, m, a, topics, skip).v }
export function useLiveOr<K extends keyof SpaceApi>(m: K, a: Arg<SpaceApi[K]>, topics: string[]) { const q = useQuery(ui.ws, m, a, topics); return { v: q.v as Ret<SpaceApi[K]> | undefined, err: q.err } }
export const useHub = (): HubView | undefined => useQuery('', 'hub', undefined, ['hub', 'inbox', 'unread', 'marks', 'state']).v

// --- where we are ------------------------------------------------------------------

export type Panel = { k: 'thread'; root: string; at?: string } | { k: 'person'; id: string } | { k: 'who'; id: string } | { k: 'record'; id: string } | { k: 'device'; id: string } | { k: 'cell'; stream: string; dev: string } | { k: 'file'; id: string } | { k: 'about'; tab?: string } | { k: 'find'; q: string } | null
export interface Ui {
  link: boolean
  ws: string
  route: string[]
  panel: Panel
  modal: { key: number; el: React.ReactNode }[]
  menu: { key: number; at: Spot; el: React.ReactNode; wide?: boolean } | null
  toasts: Toast[]
  find: { open: boolean; q: string }
  view: { files: FileState[]; i: number; msg?: Message } | null
  call: { conv: string; big: boolean } | null
  noside: boolean
  held: string
  hop: number
}
export type Spot = { x: number; y: number; up?: boolean } | { el: Element; end?: boolean; up?: boolean }
interface Toast { id: number; text: string; bad?: boolean; undo?: () => void; action?: string }
export let ui: Ui = { link: false, ws: '', route: [], panel: null, modal: [], menu: null, toasts: [], find: { open: false, q: '' }, view: null, call: null, noside: false, held: '', hop: 0 }
const uiSubs = new Set<() => void>()
export function setUi(p: Partial<Ui>) { ui = { ...ui, ...p }; for (const f of uiSubs) f() }
export function useUi<T>(pick: (u: Ui) => T): T { return useSyncExternalStore(f => { uiSubs.add(f); return () => { uiSubs.delete(f) } }, () => pick(ui)) }

const enc = (r: string[]) => '#' + r.map(encodeURIComponent).join('/')
/** Moves to a place in the app, and remembers it for Back. */
export function go(route: string[], panel?: Panel) {
  const p = panel === undefined ? (route[0] === ui.route[0] && route[1] === ui.route[1] ? ui.panel : null) : panel
  if (JSON.stringify([route, p]) === JSON.stringify([ui.route, ui.panel])) { setUi({ hop: ui.hop + 1, find: { open: false, q: ui.find.q } }); return }
  history.pushState({ route, panel: p, ws: ui.ws }, '', enc(route))
  try { if (route[0] !== 'c' || !route[3]) localStorage.setItem('at:' + ui.ws, JSON.stringify(route)) } catch { /* private window */ }
  setUi({ route, panel: p, hop: ui.hop + 1, find: { open: false, q: ui.find.q }, call: ui.call && { ...ui.call, big: false } })
}
export const show = (panel: Panel) => go(ui.route, panel)
export const goConv = (conv: string, msg?: string) => go(msg ? ['c', conv, '', msg] : ['c', conv])
/** Opens a message where it lives: in its channel, or in its thread. */
export function goMessage(m: { id: string; conv: string; thread: string }) {
  if (m.thread) go(['c', m.conv, '', m.thread], { k: 'thread', root: m.thread, at: m.id }); else goConv(m.conv, m.id)
}
window.addEventListener('popstate', e => { const s = e.state as { route: string[]; panel: Panel; ws: string } | null; if (s?.route) setUi({ route: s.route, panel: s.panel, ws: s.ws, hop: ui.hop + 1 }) })
export function openSpace(ws: string) {
  let route = ['up']
  try { route = JSON.parse(localStorage.getItem('at:' + ws) ?? 'null') ?? route } catch { /* start fresh */ }
  history.replaceState({ route, panel: null, ws }, '', enc(route))
  setUi({ ws, route, panel: null, view: null, call: ui.call && { ...ui.call, big: false }, find: { open: false, q: '' } })
  if (ws) void hub('settings', { last: ws })
}

// --- layers -------------------------------------------------------------------------

let keys = 1
export const openMenu = (at: Spot, el: React.ReactNode) => setUi({ menu: { key: keys++, at, el } })
export const closeMenu = () => { if (ui.menu) setUi({ menu: null }) }
export function openModal(el: React.ReactNode) { setUi({ modal: [...ui.modal, { key: keys++, el }], menu: null }) }
export const closeModal = () => setUi({ modal: ui.modal.slice(0, -1) })
export function toast(text: string, a: { bad?: boolean; undo?: () => void; action?: string } = {}) {
  const id = keys++
  setUi({ toasts: [...ui.toasts.slice(-2), { id, text, ...a }] })
  setTimeout(() => dropToast(id), a.undo || a.bad ? 7000 : 3200)
}
export const dropToast = (id: number) => setUi({ toasts: ui.toasts.filter(t => t.id !== id) })
const escapes: (() => void)[] = []
/** While shown, Escape closes this first. */
export function useEscape(f: () => void, on = true) {
  const r = useRef(f)
  r.current = f
  useEffect(() => { if (!on) return; const g = () => r.current(); escapes.push(g); return () => { escapes.splice(escapes.indexOf(g), 1) } }, [on])
}
export const escape = () => { const f = escapes.at(-1); if (f) f(); return !!f }

// --- time ----------------------------------------------------------------------------

const lang = navigator.language
const fmt = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat(lang, o); return (t: number) => f.format(t) }
export const clock = fmt({ hour: '2-digit', minute: '2-digit' })
const dayName = fmt({ weekday: 'long' }), dayMonth = fmt({ day: 'numeric', month: 'long' }), dayShort = fmt({ day: 'numeric', month: 'short' }), full = fmt({ day: 'numeric', month: 'long', year: 'numeric' }), week = fmt({ weekday: 'short' })
export const exact = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const startOf = (t: number) => new Date(t).setHours(0, 0, 0, 0)
const ago = (t: number) => Math.round((startOf(Date.now()) - startOf(t)) / 86_400_000)
export function day(t: number): string {
  const n = ago(t)
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n > 1 && n < 7 ? dayName(t) : new Date(t).getFullYear() === new Date().getFullYear() ? dayMonth(t) : full(t)
}
/** Short: a time today, a day name this week, otherwise a date. */
export function when(t: number): string { const n = ago(t); return n === 0 ? clock(t) : n === 1 ? 'Yesterday' : n > 1 && n < 7 ? week(t) : dayShort(t) }
export const whenLong = (t: number) => { const n = ago(t); return (n === 0 ? 'today' : n === 1 ? 'yesterday' : n === -1 ? 'tomorrow' : Math.abs(n) < 7 ? dayName(t) : dayShort(t)) + ' at ' + clock(t) }
export const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const localTime = (zone: string) => { try { return new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(Date.now()) } catch { return '' } }
/** Draws again every so often, for times that move on. */
export function useTick(ms: number) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set(n => n + 1), ms); return () => clearInterval(t) }, [ms]) }

// --- words ----------------------------------------------------------------------------

export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString(lang)} ${n === 1 ? one : many}`
export const list = (a: string[]) => (a.length < 2 ? a[0] ?? '' : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))
export const first = (n: string) => n.split(' ')[0]
export const size = (b: number) => (b < 1000 ? b + ' B' : b < 1e6 ? (b / 1e3).toFixed(b < 1e4 ? 1 : 0) + ' KB' : b < 1e9 ? (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + ' MB' : (b / 1e9).toFixed(1) + ' GB')
export const ext = (n: string) => (/\.([a-z0-9]{1,5})$/i.exec(n)?.[1] ?? 'file').toUpperCase()
export const mac = /mac/i.test(navigator.platform)
export const combo = (s: string) => (mac ? s.replace('Ctrl', '⌘').replace('Alt', '⌥').replace('Shift', '⇧').replace(/ /g, '') : s)
export const fileUrl = (f: { id: string }, dl = false) => `/file/${ui.ws}/${f.id}${dl ? '?dl' : ''}`
export async function copy(text: string, said = 'Copied') { try { await navigator.clipboard.writeText(text); toast(said) } catch { toast('The browser did not allow copying.', { bad: true }) } }

// --- files ------------------------------------------------------------------------------

/** A small picture kept inside the message, so there is something to show before the file arrives. */
async function shrink(file: Blob, max: number, limit: number): Promise<{ thumb: string; w: number; h: number } | null> {
  try {
    const b = await createImageBitmap(file)
    for (let side = max, q = .8; side > 60; side = Math.round(side * .75), q = .7) {
      const k = Math.min(1, side / Math.max(b.width, b.height)), c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k))
      c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height)
      const thumb = c.toDataURL('image/webp', q)
      if (thumb.length < limit) return { thumb, w: b.width, h: b.height }
    }
  } catch { /* not a picture this browser can open */ }
  return null
}
export const photo = async (f: Blob) => {
  const b = await createImageBitmap(f), s = Math.min(b.width, b.height)
  const c = document.createElement('canvas')
  c.width = c.height = 192
  c.getContext('2d')!.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 192, 192)
  return (await shrink(await new Promise<Blob>(ok => c.toBlob(x => ok(x!), 'image/png')), 192, 38_000))?.thumb ?? ''
}
export const small = async (f: Blob, side = 64) => (await shrink(f, side, 20_000))?.thumb ?? ''
export function upload(file: File, tell: (part: number) => void): { done: Promise<FileRef>; stop: () => void } {
  const x = new XMLHttpRequest()
  const done = new Promise<FileRef>((ok, no) => {
    x.open('POST', `/upload?ws=${encodeURIComponent(ui.ws)}&name=${encodeURIComponent(file.name)}&mime=${encodeURIComponent(file.type || 'application/octet-stream')}`)
    x.upload.onprogress = e => tell(e.loaded / Math.max(1, e.total))
    x.onload = () => (x.status === 200 ? ok(JSON.parse(x.responseText)) : no(new Error(x.responseText || 'The file could not be read.')))
    x.onerror = () => no(new Error('The file could not be read.'))
    x.onabort = () => no(new Error('stopped'))
    x.send(file)
  })
  // Pictures and videos keep their real size, so the space for them is right before they arrive. Pages get more detail, since they hold text.
  const pic = file.type.startsWith('image/'), look = firstLook(file).then(b => (b ? shrink(b, pic ? 480 : 720, pic ? 30_000 : 38_000) : null))
  return { done: Promise.all([done, look]).then(([f, p]) => (p ? { ...f, thumb: p.thumb, ...(pic ? { w: p.w, h: p.h } : {}) } : f)), stop: () => x.abort() }
}

connect()
