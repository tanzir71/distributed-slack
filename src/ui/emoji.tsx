/** Emoji: search, the picker, and the ones you use most. */
import { useMemo, useRef, useState } from 'react'
import data from './emoji.json' with { type: 'json' }
import { act, api, closeMenu, hub, openMenu, openModal, closeModal, small, toast, useHub, type Spot, type Summary } from './lib.ts'
import { Dialog, Emoji, Field, Icon, tip, useTeam, type Team } from './kit.tsx'

type Row = [char: string, group: number, names: string[], words: string, skins?: string[]]
const all = data as unknown as Row[]
const GROUPS: [string, string, number[]][] = [['react', 'Smileys', [0]], ['hand', 'People', [1]], ['sun', 'Nature', [3]], ['star', 'Food', [4]], ['external', 'Travel', [5]], ['bolt', 'Activities', [6]], ['key', 'Objects', [7]], ['hash', 'Symbols', [8]], ['flag', 'Flags', [9]]]
const byName = new Map(all.flatMap(e => e[2].map(n => [n, e] as const)))
const byChar = new Map(all.flatMap(e => [e[0], ...(e[4] ?? [])].map(c => [c, e] as const)))

export const emojiName = (e: string) => (e.startsWith(':') ? e.slice(1, -1) : byChar.get(e)?.[2][0] ?? '')
export const tone = (e: Row, skin: number) => (skin && e[4]?.[skin - 1]) || e[0]
export function findEmoji(q: string, team: string[], max = 60): { e: string; name: string }[] {
  q = q.toLowerCase().replace(/[\s:]+/g, '_').replace(/^_|_$/g, '')
  const words = q.replace(/_/g, ' '), hits: { e: string; name: string; r: number }[] = []
  for (const n of team) if (n.includes(q)) hits.push({ e: `:${n}:`, name: n, r: n.startsWith(q) ? 0 : 2 })
  for (const x of all) {
    const n = x[2].find(n => n === q) ?? x[2].find(n => n.startsWith(q)) ?? x[2].find(n => n.includes(q))
    const r = n ? (n === q ? -1 : n.startsWith(q) ? 1 : 3) : x[3].split(' ').some(w => w.startsWith(words)) || (words.includes(' ') && x[3].includes(words)) ? 4 : -9
    if (r > -9) hits.push({ e: x[0], name: n ?? x[2][0], r })
  }
  return hits.sort((a, b) => a.r - b.r).slice(0, max)
}

const START = ['✅', '👀', '🙌', '👍', '🎉', '❤️', '😂', '🙏', '🔥']
export function often(s: Summary, n = 9): string[] {
  const used = (s.prefs.emoji ?? {}) as Record<string, number>
  return [...new Set([...Object.entries(used).sort((a, b) => b[1] - a[1]).map(x => x[0]), ...START])].slice(0, n)
}
/** Counts a use, on all of your devices. Older uses slowly fade. */
export function used(s: Summary, e: string) {
  const u = { ...(s.prefs.emoji ?? {}) } as Record<string, number>
  for (const k of Object.keys(u)) u[k] = Math.round(u[k] * 97) / 100
  u[e] = (u[e] ?? 0) + 1
  void api('pref', { k: 'emoji', v: Object.fromEntries(Object.entries(u).filter(x => x[1] > .2).sort((a, b) => b[1] - a[1]).slice(0, 30)) })
}

export const pickEmoji = (at: Spot, done: (e: string) => void) => openMenu(at, <Picker done={e => { closeMenu(); done(e) }} />)

function Picker({ done }: { done: (e: string) => void }) {
  const t = useTeam(), h = useHub()
  const [q, setQ] = useState(''), [at, setAt] = useState<{ e: string; name: string } | null>(null), [i, setI] = useState(0)
  const [skin, setSkin] = useState(h?.settings.skin ?? 0)
  const list = useRef<HTMLDivElement>(null)
  const team = t.s.emoji.map(e => e.name)
  const hits = useMemo(() => (q ? findEmoji(q, team, 90) : []), [q])
  const top = useMemo(() => often(t.s, 18), [])
  const take = (e: string) => { used(t.s, e); done(e) }
  const cell = (e: string, name: string, n = -1) => <button key={e + n} aria-label={name} className={q && n === i ? 'on' : ''} onMouseEnter={() => setAt({ e, name })} onClick={() => take(e)}>{e.startsWith(':') ? <Emoji e={e} /> : e}</button>
  return <div className="emo" style={{ margin: -4 }}>
    <div className="find"><Icon n="search" /><input autoFocus value={q} placeholder="Find an emoji" onChange={e => { setQ(e.target.value); setI(0) }} onKeyDown={e => {
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 9, ArrowUp: -9 }[e.key]
      if (d && q) { e.preventDefault(); setI(Math.max(0, Math.min(hits.length - 1, i + d))) }
      if (e.key === 'Enter' && hits[i]) { e.preventDefault(); const x = byChar.get(hits[i].e); take(x ? tone(x, skin) : hits[i].e) }
    }} />
      <button {...tip('Skin tone')} onClick={() => { const n = (skin + 1) % 6; setSkin(n); void hub('settings', { skin: n }) }}>{tone(byName.get('wave')!, skin)}</button></div>
    {!q && <div className="cats"><button {...tip('Used most')} onClick={() => list.current!.scrollTo(0, 0)}><Icon n="clock" /></button>{GROUPS.map(([ic, l], g) => <button key={l} {...tip(l)} onClick={() => list.current!.querySelector(`[data-g="${g}"]`)?.scrollIntoView()}><Icon n={ic} /></button>)}</div>}
    <div className="list scroll" ref={list}>
      {q ? <div className="grid">{hits.map((x, n) => { const r = byChar.get(x.e); return cell(r ? tone(r, skin) : x.e, x.name, n) })}{!hits.length && <p className="small muted" style={{ gridColumn: '1/-1', padding: 12 }}>Nothing found for "{q}".</p>}</div> : <>
        <h4>Used most</h4><div className="grid">{top.map(e => cell(e, emojiName(e)))}</div>
        <h4>Your team</h4><div className="words">{team.map(n => cell(`:${n}:`, n))}{t.s.role !== 'guest' && <button className="chip" style={{ height: 28, borderColor: 'var(--f-track)' }} onClick={() => openModal(<AddEmoji />)}><Icon n="plus" s={12} />Add</button>}</div>
        {GROUPS.map(([, l, gs], g) => <div key={l} data-g={g} style={{ contentVisibility: 'auto', containIntrinsicSize: '328px 900px' }}><h4>{l}</h4><div className="grid">{all.filter(e => gs.includes(e[1])).map(e => cell(tone(e, skin), e[2][0]))}</div></div>)}
      </>}
    </div>
    <div className="prev">{at ? <><span style={{ fontSize: 20 }}>{at.e.startsWith(':') ? <Emoji e={at.e} /> : at.e}</span><span className="cut">:{at.name}:</span></> : <span className="muted">Pick one, or type to search</span>}</div>
  </div>
}

function AddEmoji() {
  const [name, setName] = useState(''), [img, setImg] = useState('')
  return <Dialog title="Add a team emoji" foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn gold" disabled={!name.trim()} onClick={async () => { try { await api('emoji', { name, img: img || undefined }); closeModal(); toast(`Added :${name.trim().toLowerCase().replace(/\s+/g, '-')}:`) } catch (e) { toast((e as Error).message, { bad: true }) } }}>Add it</button></>}>
    <Field label="Name" note="People type this between colons, such as :pier-7:"><input value={name} maxLength={32} onChange={e => setName(e.target.value)} placeholder="pier-7" /></Field>
    <Field label="Picture" note="Without a picture, the name shows as a small gold label."><div className="row g12"><label className="btn"><Icon n="image" />{img ? 'Change' : 'Choose a picture'}<input type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) setImg(await small(f)) }} /></label>{img && <img src={img} width={32} height={32} alt="" style={{ objectFit: 'contain' }} />}</div></Field>
  </Dialog>
}

export function react(t: Team, id: string, e: string, reactions: Record<string, string[]>) {
  const on = !reactions[e]?.includes(t.s.me)
  if (on) used(t.s, e)
  void act('react', { id, emoji: e, on })
}
/** The skin tone people chose, applied to an emoji. */
export const useTone = () => { const h = useHub(); return (e: string) => { const r = byChar.get(e); return r ? tone(r, h?.settings.skin ?? 0) : e } }
