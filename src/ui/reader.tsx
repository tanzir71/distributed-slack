/** Shows what is inside a message: text, pictures, files, voice, polls and link cards. */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { act, copy, ext, fileUrl, goConv, length, list, plural, setUi, show, size, toast, whenLong, type FileState, type Message } from './lib.ts'
import { Avatar, Emoji, Icon, IconButton, tip, useTeam, type Team } from './kit.tsx'
import { inline, onlyEmoji, parse, type Block, type Inline } from './text.ts'

function drawInline(c: Inline[], t: Team, k = ''): ReactNode[] {
  return c.map((x, i): ReactNode => {
    const key = k + i
    switch (x.t) {
      case 'text': return x.s
      case 'code': return <code key={key}>{x.s}</code>
      case 'b': return <b key={key} style={{ fontWeight: 600 }}>{drawInline(x.c, t, key)}</b>
      case 'i': return <em key={key}>{drawInline(x.c, t, key)}</em>
      case 's': return <s key={key}>{drawInline(x.c, t, key)}</s>
      case 'link': return <a key={key} href={x.href} target="_blank" rel="noreferrer noopener" title={x.href}>{drawInline(x.c, t, key)}</a>
      case 'at': return x.id === 'all' ? <span key={key} className="at me">@everyone</span> : <button key={key} className={'at' + (x.id === t.s.me ? ' me' : '')} onClick={() => show({ k: 'person', id: x.id })}>@{x.name}</button>
      case 'ch': return <button key={key} className="at ch" onClick={() => goConv(x.id)}>#{x.name}</button>
      case 'emo': return <Emoji key={key} e={`:${x.name}:`} />
    }
  })
}
function Code({ lang, s }: { lang: string; s: string }) {
  return <div className="pre"><header><span className="meta grow cut">{lang || 'Code'}</span><IconButton n="copy" label="Copy" s={14} onClick={() => copy(s)} /></header><pre className="scroll">{s}</pre></div>
}
function drawBlocks(b: Block[], t: Team): ReactNode[] {
  return b.map((x, i): ReactNode => {
    switch (x.t) {
      case 'p': return <p key={i}>{drawInline(x.c, t)}</p>
      case 'h': return <p key={i} style={{ fontWeight: 600 }}>{drawInline(x.c, t)}</p>
      case 'code': return <Code key={i} lang={x.lang} s={x.s} />
      case 'quote': return <blockquote key={i}>{drawBlocks(x.b, t)}</blockquote>
      case 'todo': return <ul key={i} className="todo">{x.items.map((y, j) => <li key={j}><input type="checkbox" checked={y.done} readOnly tabIndex={-1} style={{ pointerEvents: 'none' }} aria-label={y.done ? 'Done' : 'Not done'} /><div className={y.done ? 'did' : ''}>{drawBlocks(y.b, t)}</div></li>)}</ul>
      default: { const T = x.t; return <T key={i} start={x.t === 'ol' ? x.start : undefined}>{x.items.map((y, j) => <li key={j}>{drawBlocks(y.b, t)}</li>)}</T> }
    }
  })
}
export const Body = memo(function Body({ text, edited, k = '' }: { text: string; edited?: boolean; k?: string }) {
  const t = useTeam()
  const tree = useMemo(() => drawBlocks(parse(text, t.names), t), [text, t.names])
  return <div className={`body ${onlyEmoji(text) ? 'jumbo' : ''} ${k}`}>{tree}{edited && <span className="small faint">Edited</span>}</div>
}, (a, b) => a.text === b.text && a.edited === b.edited && a.k === b.k)
/** One line of a message, for lists. */
export const Line = ({ text }: { text: string }) => { const t = useTeam(); return <>{drawLine(inline(text.replace(/```\w*|\n+/g, ' '), t.names))}</> }
const drawLine = (c: Inline[]): ReactNode[] => c.map((x, i) => (x.t === 'text' || x.t === 'code' ? x.s : 'c' in x ? <span key={i}>{drawLine(x.c)}</span> : x.t === 'emo' ? <Emoji key={i} e={`:${x.name}:`} /> : (x.t === 'ch' ? '#' : '@') + x.name))

// --- files ---------------------------------------------------------------------------------

export const isPic = (f: FileState) => /^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(f.mime)
export const openFile = (f: FileState, all: FileState[] = [f], msg?: Message) => setUi({ view: { files: all, i: Math.max(0, all.findIndex(x => x.id === f.id)), msg } })
export function save(f: FileState) {
  if (!f.have) { void act('fetchFile', { id: f.id }); toast(f.holders.length || f.kept ? 'Fetching it first. Save again in a moment.' : 'Nobody who is online has this file yet.'); return }
  const a = document.createElement('a')
  a.href = fileUrl(f, true); a.download = f.name
  a.click()
}
export function fileLine(f: FileState): string {
  if (f.have) return `${size(f.size)}, on ${f.holders.length || 1} of ${f.of}`
  if (f.progress) return f.progress.total ? `${Math.round(f.progress.have / f.progress.total * 100)}% of ${size(f.size)}` : `Looking for it, ${size(f.size)}`
  return `${size(f.size)}, not on this device`
}
function FetchButton({ f }: { f: FileState }) {
  return f.progress ? <IconButton n="x" label="Stop" big onClick={e => { e.stopPropagation(); void act('cancelFile', { id: f.id }) }} /> : <IconButton n="download" label={f.have ? 'Save a copy' : 'Get it'} big onClick={e => { e.stopPropagation(); if (f.have) save(f); else void act('fetchFile', { id: f.id }) }} />
}
export function Files({ files, msg }: { files: FileState[]; msg?: Message }) {
  const pics = files.filter(isPic), voice = files.filter(f => f.secs && f.mime.startsWith('audio/')), vids = files.filter(f => f.mime.startsWith('video/') && f.have), rest = files.filter(f => !pics.includes(f) && !voice.includes(f) && !vids.includes(f))
  return <>
    {!!pics.length && <div className={'gal ' + (pics.length === 1 ? 'one' : '')}>{pics.map(f => <button key={f.id} onClick={() => { if (!f.have && !f.progress) void act('fetchFile', { id: f.id }); openFile(f, pics, msg) }}>
      <img className="pic" src={f.have ? fileUrl(f) : f.thumb} alt={f.name} style={pics.length === 1 && f.w && f.h ? { aspectRatio: `${f.w}/${f.h}` } : undefined} loading="lazy" />
      <span className="cap"><span className="grow cut">{f.name}</span><span className="muted">{f.have ? `On ${f.holders.length || 1} of ${f.of}` : fileLine(f)}</span></span></button>)}</div>}
    {vids.map(f => <video key={f.id} controls preload="metadata" src={fileUrl(f)} style={{ maxWidth: 460, width: '100%', maxHeight: 340, background: '#101413', borderRadius: 12 }} />)}
    {voice.map(f => <Voice key={f.id} f={f} />)}
    {!!rest.length && <div className="docs">{rest.map(f => <div key={f.id} className={'file ' + (f.thumb ? 'seen' : '')} role="button" tabIndex={0} onClick={() => openFile(f, [f], msg)} onKeyDown={e => { if (e.key === 'Enter') openFile(f, [f], msg) }}>
      {f.thumb && <img className="look" src={f.thumb} alt="" loading="lazy" />}<div className="line"><span className="ext">{ext(f.name)}</span><span className="grow col"><span className="cut label">{f.name}</span><span className="small muted cut">{fileLine(f)}</span></span><FetchButton f={f} /></div></div>)}</div>}
  </>
}

let playing: HTMLAudioElement | null = null
export function Voice({ f }: { f: FileState }) {
  const [at, set] = useState(0), [on, setOn] = useState(false), [rate, setRate] = useState(1)
  const a = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => a.current?.pause(), [])
  const wave = f.wave?.length ? f.wave : Array(40).fill(20)
  const get = () => {
    if (!a.current) {
      const x = a.current = new Audio(fileUrl(f))
      x.ontimeupdate = () => set(x.currentTime); x.onended = () => { setOn(false); set(0) }; x.onpause = () => setOn(false)
      x.onplay = () => { if (playing && playing !== x) playing.pause(); playing = x; setOn(true) }
    }
    return a.current
  }
  const go = async () => {
    if (!f.have) { void act('fetchFile', { id: f.id }); return }
    const x = get()
    if (on) x.pause(); else { x.playbackRate = rate; try { await x.play() } catch { toast('This recording could not be played.', { bad: true }) } }
  }
  const part = at / (f.secs || 1)
  return <div className="voice"><button className="go" {...tip(!f.have ? 'Get it' : on ? 'Pause' : 'Play')} onClick={go}><Icon n={!f.have ? 'download' : on ? 'pause-fill' : 'play-fill'} /></button>
    <div className="wave" onClick={e => { if (!f.have) return; const r = e.currentTarget.getBoundingClientRect(), x = get(); x.currentTime = (e.clientX - r.left) / r.width * (f.secs ?? 0); set(x.currentTime) }}>{wave.map((h, i) => <i key={i} className={i / wave.length < part ? 'y' : ''} style={{ height: Math.max(2, h * .26) }} />)}</div>
    <span className="meta">{length(on || at ? at : f.secs ?? 0)}</span><button className="tag" {...tip('Speed')} onClick={() => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); if (a.current) a.current.playbackRate = r }}>{rate}x</button></div>
}

// --- the rest ------------------------------------------------------------------------------------

function PollBox({ m }: { m: Message }) {
  const t = useTeam(), p = m.poll!
  const voters = new Set(p.votes.flat()), most = Math.max(...p.votes.map(v => v.length))
  const mine = p.votes.flatMap((v, i) => (v.includes(t.s.me) ? [i] : []))
  return <div className="poll"><div className="strong">{p.q}</div>
    {p.options.map((o, i) => { const v = p.votes[i], me = mine.includes(i); return <button key={i} disabled={p.ended} className={`opt ${me ? 'mine' : ''} ${p.ended && v.length && v.length === most ? 'top' : ''}`} aria-pressed={me} onClick={() => act('vote', { id: m.id, pick: me ? mine.filter(x => x !== i) : p.many ? [...mine, i] : [i] })} {...(v.length ? { 'data-tip': list(v.map(t.name)) } : {})}>
      <span className="fill" style={{ width: (voters.size ? v.length / voters.size * 100 : 0) + '%' }} />{me && <Icon n="check" s={14} />}<span className="grow cut" style={{ textAlign: 'left' }}>{o}</span><span className="faces">{v.slice(0, 4).map(x => <Avatar key={x} p={t.people.get(x)} k="s" />)}</span><span className="meta">{v.length}</span></button> })}
    <div className="row g12 small muted"><span>{plural(voters.size, 'vote')}{p.many ? ', pick as many as you like' : ''}{p.ended ? ', ended' : ''}</span>{!p.ended && m.person === t.s.me && <button className="link" onClick={() => act('closePoll', { id: m.id })}>End poll</button>}</div></div>
}
export function Attachments({ m }: { m: Message }) {
  const t = useTeam()
  return <div className="kids">
    {m.fwd && <div className="fwd"><div className="row g8"><Avatar p={t.people.get(m.fwd.person)} k="s" /><span className="label">{t.name(m.fwd.person)}</span></div>{m.fwd.text && <Body text={m.fwd.text} />}{!!m.fwd.files.length && <div className="kids"><Files files={m.fwd.files} /></div>}
      <div className="small muted">{m.fwd.conv ? <>From <button className="link" onClick={() => goConv(m.fwd!.conv, m.fwd!.id)}>{(c => (c?.kind === 'dm' ? 'a direct message' : '#' + t.title(c)))(t.channels.get(m.fwd.conv))}</button>, </> : 'From a private conversation, '}{whenLong(m.fwd.at)}</div></div>}
    {m.poll && <PollBox m={m} />}
    <Files files={m.files} msg={m} />
    {m.links.map(l => <a key={l.url} className="card" href={l.url} target="_blank" rel="noreferrer noopener"><span className="grow col g2"><span className="small muted cut">{l.site}</span><span className="strong cut">{l.title}</span>{l.text && <span className="small muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{l.text}</span>}</span>{l.img && <img src={l.img} alt="" />}</a>)}
  </div>
}
