/** Shared parts: icons, faces, menus, dialogs, tips and toasts. */
import { Component, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { closeMenu, closeModal, dropToast, escape, openMenu, setUi, ui, useEscape, useUi, type Channel, type Person, type Spot, type Summary } from './lib.ts'
import type { Names } from './text.ts'

// --- icons ----------------------------------------------------------------------------

const raw = import.meta.glob('./icons/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const icons = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.slice(8, -4), v.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')]))
export const Icon = ({ n, s = 16 }: { n: string; s?: number }) => <svg viewBox="0 0 256 256" width={s} height={s} fill="currentColor" aria-hidden dangerouslySetInnerHTML={{ __html: icons[n] ?? icons.square }} />

/** A label that shows on hover, with its key. It is also the name for screen readers. */
export const tip = (label: string, key = '') => ({ 'data-tip': label + (key ? '|' + key : ''), 'aria-label': label })
export function IconButton({ n, label, k, s = 16, on, big, className = '', ...p }: { n: string; label: string; k?: string; s?: number; on?: boolean; big?: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return <button type="button" className={`ib ${on ? 'on' : ''} ${big ? 'big' : ''} ${className}`} aria-pressed={on} {...tip(label, k)} {...p}><Icon n={n} s={s} /></button>
}
export const Switch = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} />
export const Seg = <T extends string>({ v, set, of }: { v: T; set: (v: T) => void; of: [T, string][] }) => <div className="seg" role="radiogroup">{of.map(([k, l]) => <button type="button" role="radio" aria-checked={v === k} key={k} className={v === k ? 'on' : ''} onClick={() => set(k)}>{l}</button>)}</div>

// --- the workspace, for anything that needs names ------------------------------------------

export interface Team { s: Summary; people: Map<string, Person>; me: Person; channels: Map<string, Channel>; names: Names; img: Map<string, string>; title: (c: Channel | undefined) => string; name: (id: string) => string; others: (c: Channel) => Person[] }
const Ctx = createContext<Team | null>(null)
export const useTeam = () => useContext(Ctx)!
export function TeamProvider({ s, children }: { s: Summary; children: ReactNode }) {
  const t = useMemo<Team>(() => {
    const people = new Map(s.people.map(p => [p.id, p])), channels = new Map(s.channels.map(c => [c.id, c]))
    const name = (id: string) => people.get(id)?.name ?? 'Someone'
    const others = (c: Channel) => c.people.filter(p => p !== s.me).map(p => people.get(p)!).filter(Boolean)
    return {
      s, people, channels, name, others, me: people.get(s.me)!, img: new Map(s.emoji.map(e => [e.name, e.img])),
      title: c => (!c ? 'A place you cannot see' : c.kind !== 'dm' ? c.name : others(c).map(p => (others(c).length > 2 ? p.name.split(' ')[0] : p.name)).join(', ') || name(s.me) + ' (you)'),
      names: { people: [...s.people].sort((a, b) => b.name.length - a.name.length).map(p => ({ id: p.id, name: p.name })), channels: s.channels.filter(c => c.kind !== 'dm').map(c => ({ id: c.id, name: c.name })), emoji: new Set(s.emoji.map(e => e.name)) },
    }
  }, [s])
  return <Ctx value={t}>{children}</Ctx>
}

// --- people --------------------------------------------------------------------------------

export const initials = (n: string) => { const w = n.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/); return ((w[0]?.[0] ?? '?') + (w.length > 1 ? w.at(-1)![0] : w[0]?.[1] ?? '')).toUpperCase() }
export function Avatar({ p, k = '', dot, name }: { p?: Person; k?: string; dot?: boolean; name?: string }) {
  const n = p?.name ?? name ?? '?'
  return <span className={`av t${((p?.tone || n.length) + 6) % 7 + 1} ${p?.photo ? 'photo' : ''} ${k}`} style={p?.photo ? { backgroundImage: `url(${p.photo})` } : undefined} aria-hidden>{p?.photo ? '' : initials(n)}{dot && p && <i className={'dot ' + (!p.online ? 'off' : p.away ? 'away' : '')} />}</span>
}
const LOCK = 'M12 2.5A4.75 4.75 0 0 0 7.25 7.25V10H6.5A2 2 0 0 0 4.5 12v7.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V12a2 2 0 0 0-2-2h-.75V7.25A4.75 4.75 0 0 0 12 2.5Zm2.5 7.5h-5V7.25a2.5 2.5 0 0 1 5 0Z'
const SOLID = {
  laptop: 'M6 4.5A2.5 2.5 0 0 0 3.5 7v9h17V7A2.5 2.5 0 0 0 18 4.5ZM1.5 17.5h21V18a2.5 2.5 0 0 1-2.5 2.5H4A2.5 2.5 0 0 1 1.5 18Z',
  desktop: 'M4.5 3.5A2.5 2.5 0 0 0 2 6v8.5A2.5 2.5 0 0 0 4.5 17h15a2.5 2.5 0 0 0 2.5-2.5V6a2.5 2.5 0 0 0-2.5-2.5ZM10 18.25h4V19.5h2.5V21h-9V19.5H10Z',
  keeper: 'M4.5 3.5A2.5 2.5 0 0 0 2 6v8.5A2.5 2.5 0 0 0 4.5 17h15a2.5 2.5 0 0 0 2.5-2.5V6a2.5 2.5 0 0 0-2.5-2.5ZM12 5.7a2.3 2.3 0 0 0-2.3 2.3v1.2h-.5v4.6h5.6V9.2h-.5V8A2.3 2.3 0 0 0 12 5.7Zm-1 3.5V8a1 1 0 0 1 2 0v1.2ZM10 18.25h4V19.5h2.5V21h-9V19.5H10Z',
}
const kindOf = (kind: string) => (kind === 'keeper' || kind === 'server' ? 'keeper' : kind === 'desktop' ? 'desktop' : 'laptop')
/** People are round and devices are square, everywhere. */
export const Dev = ({ kind, on = true, k = '' }: { kind: string; on?: boolean; k?: string }) => { const s = k === 's' ? 13 : k === 'l' ? 26 : 17; return <span className={`dev ${k} ${on ? '' : 'off'}`} aria-hidden><svg viewBox="0 0 24 24" width={s} height={s} fill="currentColor"><path fillRule="evenodd" d={SOLID[kindOf(kind)]} /></svg></span> }
/** A device as it stands on a desk: its owner on the screen, or only a lock where nobody can read. */
export const Machine = ({ kind, p, on = true, big }: { kind: string; p?: Person; on?: boolean; big?: boolean }) => { const k = kindOf(kind); return <span className={`mach ${k === 'laptop' ? 'lap' : 'pc'} ${on ? '' : 'off'} ${big ? 'big' : ''}`} aria-hidden><span className="lid">{k === 'keeper' || !p ? <span className="scr lock"><svg viewBox="0 0 24 24" fill="currentColor"><path d={LOCK} /></svg></span> : <Avatar p={p} k="scr" />}</span><span className="foot" /></span> }
export const Faces = ({ ids, k = 's', max = 3 }: { ids: string[]; k?: string; max?: number }) => { const t = useTeam(); return <span className="faces">{ids.slice(0, max).map(i => <Avatar key={i} p={t.people.get(i)} k={k} />)}</span> }
export const ChanIcon = ({ c, s = 16 }: { c: Channel; s?: number }) => { const t = useTeam(); const o = t.others(c); return c.kind === 'dm' ? <Avatar p={o[0] ?? t.me} k={s < 20 ? 's' : 'm'} dot /> : <Icon n={c.archived ? 'folder' : c.kind === 'private' ? 'lock' : 'hash'} s={s} /> }
/** Team emoji show as a picture, or as a small word when they have none. */
export const Emoji = ({ e }: { e: string }) => { const t = useTeam(); const n = /^:(.+):$/.exec(e)?.[1]; if (!n) return <>{e}</>; const img = t.img.get(n); return img ? <img className="tm" src={img} alt={e} title={e} /> : <span className="tm">{n}</span> }

// --- menus ------------------------------------------------------------------------------------

export type Item = { label: ReactNode; icon?: string; left?: ReactNode; k?: string; note?: string; run?: () => void; bad?: boolean; on?: boolean; off?: boolean; stay?: boolean } | { title: string } | '-' | false | null | undefined
export const menu = (at: Spot, items: Item[]) => openMenu(at, <Items items={items} />)
export function Items({ items }: { items: Item[] }) {
  const list = items.filter(Boolean) as Exclude<Item, false | null | undefined>[]
  const [at, set] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  const can = list.flatMap((x, i) => (typeof x === 'object' && 'label' in x && !x.off && x.run ? [i] : []))
  const pick = (i: number) => { const x = list[i]; if (x && typeof x === 'object' && 'label' in x && x.run) { if (!x.stay) closeMenu(); x.run() } }
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = can.indexOf(at); set(can[(j + (e.key === 'ArrowDown' ? 1 : j < 0 ? 0 : -1) + can.length) % can.length]) }
      else if ((e.key === 'Enter' || e.key === ' ') && at >= 0) { e.preventDefault(); e.stopPropagation(); pick(at) }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { const i = list.findIndex(x => typeof x === 'object' && 'label' in x && x.k?.toLowerCase() === e.key.toLowerCase()); if (i >= 0) { e.preventDefault(); e.stopPropagation(); pick(i) } }
    }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  })
  useEffect(() => { box.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at])
  return <div ref={box} role="menu">{list.map((x, i) => x === '-' ? <hr key={i} /> : 'title' in x ? <div key={i} className="mt">{x.title}</div> :
    <button key={i} role="menuitem" disabled={x.off} className={`mi ${at === i ? 'on' : ''} ${x.bad ? 'bad' : ''}`} onMouseEnter={() => set(i)} onClick={() => pick(i)}>
      {x.left ?? (x.icon && <Icon n={x.icon} />)}<span className="grow">{x.label}{x.note && <span className="small muted" style={{ display: 'block' }}>{x.note}</span>}</span>{x.on && <Icon n="check" />}{x.k && <span className="kbd">{x.k}</span>}
    </button>)}</div>
}
function MenuBox() {
  const m = useUi(u => u.menu)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!m || !el) return
    const fit = () => {
      const w = el.offsetWidth, h = el.offsetHeight
      let x: number, y: number
      if ('el' in m.at) {
        const r = m.at.el.getBoundingClientRect()
        x = m.at.end ? r.right - w : r.left
        y = m.at.up ? r.top - h - 4 : r.bottom + 4
        if (y + h > innerHeight - 12) y = r.top - h - 4
        if (y < 12) y = r.bottom + 4 + h < innerHeight ? r.bottom + 4 : Math.max(12, innerHeight - h - 12)
      } else { x = m.at.x; y = m.at.up ? m.at.y - h : m.at.y }
      el.style.left = Math.max(12, Math.min(x, innerWidth - w - 12)) + 'px'
      el.style.top = Math.max(12, Math.min(y, innerHeight - h - 12)) + 'px'
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(el)
    return () => o.disconnect()
  }, [m])
  useEffect(() => {
    if (!m) return
    const f = (e: Event) => { if (!ref.current?.contains(e.target as Node)) closeMenu() }
    const t = setTimeout(() => { window.addEventListener('mousedown', f, true); window.addEventListener('blur', closeMenu) })
    return () => { clearTimeout(t); window.removeEventListener('mousedown', f, true); window.removeEventListener('blur', closeMenu) }
  }, [m])
  useEscape(closeMenu, !!m)
  return m && <div key={m.key} ref={ref} className="isle menu scroll">{m.el}</div>
}

// --- dialogs -------------------------------------------------------------------------------------

export function Dialog({ title, children, foot, wide, onClose = closeModal }: { title: ReactNode; children: ReactNode; foot?: ReactNode; wide?: boolean; onClose?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEscape(onClose)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const el = ref.current!
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus],input,textarea,.in button') ?? el).focus()
    return () => back?.focus?.()
  }, [])
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab') return
    const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,select,a[href],[tabindex="0"]')].filter(x => x.offsetParent)
    const to = e.shiftKey ? all.at(-1) : all[0]
    if (document.activeElement === (e.shiftKey ? all[0] : all.at(-1))) { e.preventDefault(); to?.focus() }
  }
  return <div className="over" style={{ padding: 32, alignItems: 'center' }} onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <dialog open ref={ref} aria-modal className={wide ? 'wide' : ''} tabIndex={-1} onKeyDown={trap} aria-label={typeof title === 'string' ? title : undefined}>
      <header><h2 className="grow cut">{title}</h2><IconButton n="x" label="Close" k="Esc" big onClick={onClose} /></header>
      <div className="in scroll">{children}</div>
      {foot && <footer>{foot}</footer>}
    </dialog>
  </div>
}
export function Confirm({ title, text, yes, bad, run }: { title: string; text: ReactNode; yes: string; bad?: boolean; run: () => unknown }) {
  return <Dialog title={title} foot={<><button className="btn" onClick={closeModal}>Cancel</button><button autoFocus className={'btn ' + (bad ? 'danger fill' : 'go')} onClick={() => { closeModal(); run() }}>{yes}</button></>}><div className="muted">{text}</div></Dialog>
}
export const Field = ({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) => <label className="fld"><span>{label}</span>{children}{note && <small>{note}</small>}</label>
export function CopyBox({ text }: { text: string }) {
  const [done, set] = useState(false)
  return <div className="copy"><code>{text}</code><button className="btn" onClick={async () => { await navigator.clipboard.writeText(text); set(true); setTimeout(set, 1600, false) }}><Icon n={done ? 'check' : 'copy'} />{done ? 'Copied' : 'Copy'}</button></div>
}
/** Choose people by typing part of a name. */
export function PeoplePicker({ v, set, skip = [], max = 50, hint = 'Type a name' }: { v: string[]; set: (v: string[]) => void; skip?: string[]; max?: number; hint?: string }) {
  const t = useTeam()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const found = t.s.people.filter(p => p.active && !v.includes(p.id) && !skip.includes(p.id) && (p.name + ' ' + p.title).toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  const add = (p?: Person) => { if (p && v.length < max) { set([...v, p.id]); setQ(''); setAt(0) } }
  return <div className="col" style={{ gap: 8 }}>
    <div className="pick">{v.map(id => <span className="one" key={id}><Avatar p={t.people.get(id)} k="m" />{t.name(id)}<button type="button" aria-label={'Remove ' + t.name(id)} onClick={() => set(v.filter(x => x !== id))}><Icon n="x" s={12} /></button></span>)}
      <input autoFocus value={q} placeholder={v.length ? '' : hint} onChange={e => { setQ(e.target.value); setAt(0) }} onKeyDown={e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, found.length - 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) }
        else if (e.key === 'Enter' && found.length && (q || !v.length)) { e.preventDefault(); add(found[at]) } else if (e.key === 'Backspace' && !q) set(v.slice(0, -1))
      }} /></div>
    <div className="opts scroll">{found.slice(0, 40).map((p, i) => <button type="button" key={p.id} className={i === at ? 'on' : ''} onClick={() => add(p)}><Avatar p={p} k="m" dot /><span className="grow cut">{p.name}{p.title && <span className="muted">, {p.title}</span>}</span>{p.bot && <span className="tag">App</span>}{p.role === 'guest' && <span className="tag">Guest</span>}</button>)}
      {!found.length && <div className="small muted" style={{ padding: 10 }}>{q ? 'Nobody by that name.' : 'Everyone is already here.'}</div>}</div>
  </div>
}
export const Empty = ({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) => <div className="empty"><Icon n={icon} s={22} /><h2>{title}</h2><div className="muted col g12" style={{ alignItems: 'flex-start' }}>{children}</div></div>

/** If something inside fails to draw, only this part is lost, not the whole window. A new `k` tries again. */
export class Safe extends Component<{ k?: unknown; small?: boolean; children: ReactNode }, { bad: boolean; k: unknown }> {
  state = { bad: false, k: this.props.k }
  static getDerivedStateFromError() { return { bad: true } }
  static getDerivedStateFromProps(p: { k?: unknown }, s: { bad: boolean; k: unknown }) { return p.k === s.k ? null : { bad: false, k: p.k } }
  componentDidCatch(e: unknown) { console.error(e) }
  render() {
    if (!this.state.bad) return this.props.children
    if (this.props.small) return <div className="muted small" style={{ padding: "6px 20px 6px 66px" }}>This message cannot be shown.</div>
    return <Empty icon="info" title="This page ran into a problem"><span>Your messages are safe on this computer.</span><button className="btn" onClick={() => this.setState({ bad: false })}>Try again</button></Empty>
  }
}

// --- tips, toasts ----------------------------------------------------------------------------------

function Tip() {
  const [t, set] = useState<{ text: string; k: string; r: DOMRect } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer = 0, cur: Element | null = null, warm = 0
    const hide = () => { clearTimeout(timer); cur = null; set(x => { if (x) warm = Date.now(); return null }) }
    const over = (e: Event) => {
      const el = (e.target as Element).closest?.('[data-tip]') ?? null
      if (el === cur) return
      hide()
      if (!el) return
      cur = el
      timer = window.setTimeout(() => { if (!el.isConnected || ui.menu) return; const [text, k = ''] = (el.getAttribute('data-tip') ?? '').split('|'); set({ text, k, r: el.getBoundingClientRect() }) }, Date.now() - warm < 300 ? 40 : 450)
    }
    document.addEventListener('mouseover', over)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('scroll', hide, true)
    return () => { document.removeEventListener('mouseover', over); document.removeEventListener('mousedown', hide, true); document.removeEventListener('keydown', hide, true); document.removeEventListener('scroll', hide, true) }
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!t || !el) return
    const w = el.offsetWidth, h = el.offsetHeight
    el.style.left = Math.max(8, Math.min(t.r.left + t.r.width / 2 - w / 2, innerWidth - w - 8)) + 'px'
    el.style.top = (t.r.top - h - 6 > 4 ? t.r.top - h - 6 : t.r.bottom + 6) + 'px'
  }, [t])
  return t && <div ref={ref} className="isle tip" role="tooltip">{t.text}{t.k && <span className="kbd">{t.k}</span>}</div>
}
export function Layers() {
  const modal = useUi(u => u.modal), toasts = useUi(u => u.toasts)
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && escape()) { e.preventDefault(); e.stopPropagation() } }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [])
  return <>
    {modal.map(m => <div key={m.key}>{m.el}</div>)}
    <MenuBox /><Tip />
    <div className="toasts" role="status" aria-live="polite">{toasts.map(t => <div key={t.id} className={'isle toast ' + (t.bad ? 'bad' : '')}><span>{t.text}</span>{t.undo && <button onClick={() => { dropToast(t.id); t.undo!() }}>{t.action ?? 'Undo'}</button>}<button aria-label="Dismiss" onClick={() => dropToast(t.id)}><Icon n="x" s={14} /></button></div>)}</div>
  </>
}

/** A thin strip that changes a panel's width, remembered on this device. */
export function Grab({ name, min, max, from }: { name: string; min: number; max: number; from: 'left' | 'right' }) {
  return <div className="grab" role="separator" aria-orientation="vertical" onPointerDown={e => {
    const el = e.currentTarget, box = el.parentElement!.getBoundingClientRect()
    el.setPointerCapture(e.pointerId)
    const mv = (x: PointerEvent) => { const w = Math.max(min, Math.min(max, from === 'left' ? x.clientX - box.left : box.right - x.clientX)); document.documentElement.style.setProperty('--' + name, w + 'px'); try { localStorage.setItem('w:' + name, String(w)) } catch { /* fine */ } }
    el.addEventListener('pointermove', mv)
    el.addEventListener('pointerup', () => el.removeEventListener('pointermove', mv), { once: true })
  }} />
}
export const restoreWidths = () => { for (const n of ['side', 'panel']) { const v = localStorage.getItem('w:' + n); if (v) document.documentElement.style.setProperty('--' + n, v + 'px') } }
export { setUi, ui }
