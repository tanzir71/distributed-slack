/** The call screen, the small bar that stays while you do other things, and the ring for direct calls. */
import { useEffect, useRef, useState } from 'react'
import { first, goConv, length, list, openModal, openSpace, setUi, ui, useTick, useUi } from './lib.ts'
import { Avatar, Icon, IconButton, menu, tip, useTeam, type Item } from './kit.tsx'
import { cheer, leaveCall, startCall, toggleCam, toggleHand, toggleMic, toggleScreen, useCall, useDevice, type Call } from './call.ts'
import { Composer } from './composer.tsx'
import { InviteDialog, AddPeople } from './dialogs.tsx'
import { Reader } from './callchat.tsx'
import { pickEmoji } from './emoji.tsx'
import { chime } from './shell.tsx'
import { NotePage } from './notes.tsx'

function Video({ s, fit, flip }: { s: MediaStream; fit?: boolean; flip?: boolean }) {
  const r = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (r.current && r.current.srcObject !== s) r.current.srcObject = s }, [s])
  return <video ref={r} autoPlay playsInline muted className={fit ? 'fit' : ''} style={flip ? { transform: 'scaleX(-1)' } : undefined} />
}
interface Seat { dev: string; person: string; me: boolean; mic: boolean; cam: boolean; loud: boolean; hand: boolean; stream: MediaStream; state: string; path: string }
function seats(c: Call): Seat[] {
  return c.list.map(x => {
    const me = x.dev === c.me, p = c.peers.get(x.dev)
    return { dev: x.dev, person: x.person, me, mic: me ? c.mic : x.mic, cam: me ? c.cam : x.cam, loud: me ? c.loud : !!p?.loud, hand: me ? c.hand : !!p?.hand, stream: me ? c.camStream : p?.cam ?? new MediaStream(), state: me ? 'connected' : p?.state ?? 'new', path: x.path ? (x.path.kind === 'relay' ? 'Relay' : 'Direct') + (x.path.rtt > 1 ? `, ${Math.round(x.path.rtt)} ms` : '') : '' }
  })
}
function Tile({ s, c }: { s: Seat; c: Call }) {
  const t = useTeam(), p = t.people.get(s.person)
  return <div className={'seat ' + (s.loud ? 'loud' : '')} title={s.path}>{s.cam && s.stream.getVideoTracks().length ? <Video s={s.stream} flip={s.me} /> : <Avatar p={p} k={c.list.length > 6 ? 'l' : 'xl'} />}
    <span className="nm">{!s.mic && <Icon n="mic-off" s={13} />}{s.me ? 'You' : first(p?.name ?? '')}{s.state !== 'connected' && <span style={{ color: 'var(--f-muted)' }}>{s.state === 'failed' || s.state === 'disconnected' ? 'reconnecting' : 'connecting'}</span>}</span>{s.hand && <span className="hand"><Icon n="hand" /></span>}{c.flying.filter(f => f.dev === s.dev).map(f => <span key={f.id} className="fly">{f.e}</span>)}</div>
}
export function CallView() {
  const c = useCall(), t = useTeam()
  const [side, setSide] = useState<'' | 'chat' | 'people' | 'notes'>('')
  useTick(1000)
  if (!c) return null
  const all = seats(c), ch = t.channels.get(c.conv), title = ch?.kind === 'dm' ? t.title(ch) : '#' + t.title(ch)
  const sharing = c.list.filter(x => (x.dev === c.me ? c.screen : x.screen)).map(x => ({ dev: x.dev, me: x.dev === c.me, person: x.person, s: x.dev === c.me ? c.screenStream : c.peers.get(x.dev)?.screen })).filter(x => x.s)
  const show = sharing[0], n = all.length, cols = n < 2 ? 1 : n < 5 ? 2 : n < 10 ? 3 : 4
  const devices = async (el: Element) => {
    const d = await navigator.mediaDevices.enumerateDevices(), of = (k: string, u: 'mic' | 'cam' | 'speaker', l: string): Item[] => { const x = d.filter(y => y.kind === k && y.deviceId && y.deviceId !== 'communications'); return x.length ? [{ title: l }, ...x.map(y => ({ label: y.label || l, on: (localStorage.getItem('use:' + u) ?? 'default') === y.deviceId, run: () => void useDevice(u, y.deviceId) }))] : [] }
    menu({ el, up: true }, [...of('audioinput', 'mic', 'Microphone'), ...of('audiooutput', 'speaker', 'Speaker'), ...of('videoinput', 'cam', 'Camera'), '-', { label: document.fullscreenElement ? 'Leave full screen' : 'Full screen', icon: 'expand', run: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()) }])
  }
  const B = (ic: string, l: string, run: (e: React.MouseEvent) => void, k = '', cls = '') => <button key={l} className={cls} onClick={run} {...(k ? tip(l, k) : {})}><Icon n={ic} s={20} />{l}</button>
  const path = all.find(s => !s.me && s.path)?.path
  return <div className="call"><div className="stage">
    <div className="row g12"><button className="ib" style={{ color: 'var(--f-text)' }} {...tip('Make small', 'Esc')} onClick={() => setUi({ call: { ...ui.call!, big: false } })}><Icon n="chevron-down" /></button><span className="strong">{title}</span><span className="meta" style={{ color: 'var(--f-muted)' }}>{length((Date.now() - c.since) / 1000)}</span><span className="grow" /><span className="small" style={{ color: 'var(--f-muted)' }}>{path ?? (n < 2 ? 'Waiting for others' : 'Connecting')}</span></div>
    {show ? <><div className="tiles2" style={{ gridTemplateColumns: '1fr' }}><div className="seat"><Video s={show.s!} fit /><span className="nm"><Icon n="screen" s={13} />{show.me ? 'You are sharing your screen' : `${first(t.name(show.person))}'s screen`}</span></div></div><div className="strip">{all.map(s => <Tile key={s.dev} s={s} c={c} />)}</div></> :
      <div className="tiles2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{all.map(s => <Tile key={s.dev} s={s} c={c} />)}</div>}
    <div className="ctl">{B(c.mic ? 'mic' : 'mic-off', c.mic ? 'Mute' : 'Unmute', () => void toggleMic(), '', c.mic ? '' : 'off')}{B(c.cam ? 'video' : 'video-off', 'Camera', () => void toggleCam(), '', c.cam ? '' : 'off')}{B('screen', c.screen ? 'Stop' : 'Share', () => void toggleScreen(), '', c.screen ? 'gold' : '')}{B('react', 'React', e => pickEmoji({ el: e.currentTarget, up: true }, cheer))}{B('hand', c.hand ? 'Lower' : 'Hand', toggleHand, '', c.hand ? 'gold' : '')}{ch && ch.kind !== 'dm' && B('user-plus', 'Invite', () => openModal(ch.kind === 'private' ? <AddPeople c={ch} /> : <InviteDialog conv={ch.id} />))}{B('chats', 'Chat', () => setSide(side ? '' : 'chat'), '', side ? 'gold' : '')}{B('more', 'More', e => void devices(e.currentTarget))}{B('leave', 'Leave', () => void leaveCall(), '', 'red')}</div>
  </div>
    {side && ch && <aside className="panel" style={side === 'notes' ? { '--panel': '620px' } as React.CSSProperties : undefined}><nav className="tabrow" style={{ height: 48 }}>{(['chat', 'people', 'notes'] as const).map(k => <button key={k} className={'t ' + (side === k ? 'on' : '')} onClick={() => setSide(k)}>{{ chat: 'Chat', people: `People ${n}`, notes: 'Notes' }[k]}</button>)}<span className="grow" /><IconButton n="x" label="Close" onClick={() => setSide('')} /></nav>
      {side === 'chat' ? <><Reader conv={ch.id} /><div className="area"><Composer conv={ch.id} c={ch} place={`Write to ${title}`} /></div></> : side === 'notes' ? <NotePage conv={ch.id} id="" /> : <div className="scroll" style={{ padding: 8 }}>{all.map(s => <div key={s.dev} className="row g12" style={{ padding: 8 }}><Avatar p={t.people.get(s.person)} k="m" /><span className="grow">{t.name(s.person)}<span className="small muted" style={{ display: 'block' }}>{s.me ? 'You' : s.path || 'Connecting'}</span></span>{s.hand && <Icon n="hand" />}<Icon n={s.mic ? 'mic' : 'mic-off'} /></div>)}{ch.people.filter(p => !all.some(s => s.person === p)).map(p => <div key={p} className="row g12 faint" style={{ padding: 8 }}><Avatar p={t.people.get(p)} k="m" dot /><span className="grow">{t.name(p)}</span></div>)}</div>}</aside>}
  </div>
}
/** Sits under the sidebar during a call, so you can keep working. */
export function Dock() {
  const c = useCall(), t = useTeam(), big = useUi(u => u.call?.big)
  useTick(1000)
  if (!c || big) return null
  const loud = seats(c).find(s => s.loud), ch = t.channels.get(c.conv), here = c.ws === ui.ws
  return <div className="dock"><button className="grow" style={{ minWidth: 0 }} onClick={() => { if (!here) openSpace(c.ws); setUi({ call: { conv: c.conv, big: true } }) }}><span className="strong cut" style={{ display: 'block' }}>{here && ch ? t.title(ch) : 'Other workspace'}</span><span className="cut" style={{ color: 'var(--f-muted)', display: 'block' }}>{loud ? (loud.me ? 'You are' : first(t.name(loud.person)) + ' is') + ' talking' : `${c.list.length} in, ${length((Date.now() - c.since) / 1000)}`}</span></button><IconButton n={c.mic ? 'mic' : 'mic-off'} label={c.mic ? 'Mute' : 'Unmute'} big onClick={() => void toggleMic()} /><IconButton n="expand" label="Open the call" big onClick={() => setUi({ call: { conv: c.conv, big: true } })} /><IconButton n="leave" label="Leave" big className="red" onClick={() => void leaveCall()} /></div>
}
/** Someone started a huddle in a direct message. */
export function Incoming() {
  const t = useTeam(), c = useCall()
  const [no, setNo] = useState<string[]>([])
  const ring = t.s.channels.find(x => x.kind === 'dm' && x.huddle.length && !x.huddle.includes(t.s.me) && c?.conv !== x.id && !no.includes(x.id) && x.mute !== 'none')
  useEffect(() => { if (!ring) return; chime(); const a = setInterval(chime, 2500), b = setTimeout(() => setNo(n => [...n, ring.id]), 30_000); return () => { clearInterval(a); clearTimeout(b) } }, [ring?.id])
  useEffect(() => { const live = t.s.channels.filter(x => x.huddle.length).map(x => x.id); if (no.some(n => !live.includes(n))) setNo(no.filter(n => live.includes(n))) }, [t.s.channels])
  if (!ring) return null
  const p = t.people.get(ring.huddle[0])
  return <div className="isle" role="alertdialog" aria-label="Incoming huddle" style={{ position: 'fixed', right: 24, bottom: 24, zIndex: 65, width: 320, padding: 16 }}><div className="row g12"><Avatar p={p} k="l" /><span className="grow"><span className="strong">{list(ring.huddle.map(t.name))}</span><span className="small muted" style={{ display: 'block' }}>would like to talk</span></span></div><div className="row g8" style={{ marginTop: 14 }}><button className="btn gold grow" onClick={() => { goConv(ring.id); void startCall(ring.id) }}><Icon n="headset" />Join</button><button className="btn grow" style={{ background: 'none', borderColor: 'var(--f-track)' }} onClick={() => setNo([...no, ring.id])}>Not now</button></div></div>
}
