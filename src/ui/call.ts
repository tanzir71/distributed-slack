/**
 * Calls. One WebRTC connection per other device, each carried by the peer connection that chat already uses
 * (see src/core/tunnel.ts), so there is no outside call server.
 *
 * Every connection has the same four lanes from the start: microphone, camera, screen, screen sound.
 * Turning something on or off swaps the track in its lane, so nothing has to be negotiated again.
 */
import { useSyncExternalStore } from 'react'
import { apiIn, onPush, setUi, toast, ui, type Q } from './lib.ts'

export interface Peer { dev: string; person: string; pc: RTCPeerConnection; g: string; cam: MediaStream; screen: MediaStream; audio: HTMLAudioElement; sound: HTMLAudioElement; hand: boolean; loud: boolean; state: string; tries: number }
export interface Call {
  ws: string; conv: string; stream: string; me: string; since: number
  mic: boolean; cam: boolean; screen: boolean; hand: boolean; loud: boolean
  peers: Map<string, Peer>; list: Q<'inHuddle'>['list']; flying: { id: number; dev: string; e: string }[]
  tracks: { mic?: MediaStreamTrack; cam?: MediaStreamTrack; screen?: MediaStreamTrack; sound?: MediaStreamTrack }
  camStream: MediaStream; screenStream: MediaStream
}
let call: Call | null = null, version = 0, timer = 0, meter: { ctx: AudioContext; an: AnalyserNode } | null = null
const subs = new Set<() => void>()
const changed = () => { version++; for (const f of subs) f() }
export const useCall = (): Call | null => { useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => version); return call }
export const inCall = () => call
/** A call belongs to the workspace it started in, also while another one is on screen. */
const at = <K extends Parameters<typeof apiIn>[1]>(m: K, a: any) => { if (!call) throw new Error('The call has ended.'); return (apiIn as any)(call.ws, m, a) }

export async function startCall(conv: string, a: { cam?: boolean } = {}) {
  if (call?.conv === conv && call.ws === ui.ws) return setUi({ call: { conv, big: true } })
  if (call) await leaveCall()
  const warm = warmUp()
  const c: Call = { ws: ui.ws, conv, stream: '', me: '', since: Date.now(), mic: true, cam: false, screen: false, hand: false, loud: false, peers: new Map(), list: [], flying: [], tracks: {}, camStream: new MediaStream(), screenStream: new MediaStream() }
  call = c
  setUi({ call: { conv, big: true } })
  changed()
  try { c.tracks.mic = (await navigator.mediaDevices.getUserMedia({ audio: { deviceId: saved('mic'), echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).getAudioTracks()[0] } catch { c.mic = false; toast('No microphone. You can listen, and others will see you as muted.', { bad: true }) }
  if (call !== c) return c.tracks.mic?.stop()
  listen()
  await warm
  if (call !== c) return
  try { await flags() } catch (e) { toast((e as Error).message, { bad: true }); return void leaveCall() }
  await refresh()
  timer = window.setInterval(tick, 200)
  if (a.cam) void toggleCam()
}
let warmed: Promise<unknown> | undefined
/**
 * The first WebRTC object on a page freezes it for a second or more while the browser asks the graphics
 * card which video formats it can encode. This asks the same thing without freezing anything.
 */
export const warmUp = () => warmed ??= navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video: { contentType: 'video/VP8', width: 1280, height: 720, bitrate: 2_000_000, framerate: 30 } }).catch(() => {})
const saved = (k: string) => { const v = localStorage.getItem('use:' + k); return v ? { ideal: v } : undefined }
const flags = () => at('huddle', { conv: call!.conv, on: true, mic: call!.mic, cam: call!.cam, screen: call!.screen })
function listen() {
  void meter?.ctx.close()
  meter = null
  if (!call?.tracks.mic) return
  const ctx = new AudioContext(), an = ctx.createAnalyser()
  an.fftSize = 512
  ctx.createMediaStreamSource(new MediaStream([call.tracks.mic])).connect(an)
  meter = { ctx, an }
}

export async function leaveCall() {
  const c = call
  if (!c) return
  call = null
  clearInterval(timer)
  for (const p of c.peers.values()) drop(p)
  for (const t of Object.values(c.tracks)) t?.stop()
  void meter?.ctx.close()
  meter = null
  setUi({ call: null })
  changed()
  await apiIn(c.ws, 'huddle', { conv: c.conv, on: false, mic: false, cam: false, screen: false }).catch(() => {})
}
function drop(p: Peer) { p.pc.onconnectionstatechange = null; p.pc.close(); p.audio.srcObject = null; p.sound.srcObject = null; p.audio.remove(); p.sound.remove() }

/** Matches our connections to who is in the call. The device with the lower id makes the offer. */
async function refresh() {
  const c = call
  if (!c) return
  const r = await apiIn(c.ws, 'inHuddle', { conv: c.conv })
  if (call !== c) return
  c.stream = r.stream; c.me = r.me; c.list = r.list
  for (const [dev, p] of c.peers) if (!r.list.some(x => x.dev === dev)) { drop(p); c.peers.delete(dev); fit() }
  for (const x of r.list) if (x.dev !== r.me && !c.peers.has(x.dev) && r.me < x.dev) void offer(x.dev, x.person)
  changed()
}

function peer(dev: string, person: string, g: string): Peer {
  const c = call!
  const old = c.peers.get(dev)
  if (old) drop(old)
  const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' })
  const el = () => { const a = new Audio(); a.autoplay = true; const id = localStorage.getItem('use:speaker'); if (id && 'setSinkId' in a) void (a as any).setSinkId(id).catch(() => {}); return a }
  const p: Peer = { dev, person, pc, g, cam: new MediaStream(), screen: new MediaStream(), audio: el(), sound: el(), hand: old?.hand ?? false, loud: false, state: 'new', tries: old?.tries ?? 0 }
  c.peers.set(dev, p)
  pc.onconnectionstatechange = () => {
    p.state = pc.connectionState
    if (p.state === 'connected') { p.tries = 0; if (c.hand) void tell(dev, { t: 'hand', on: true }) }
    if (p.state === 'failed' && c.me < dev && call === c && p.tries < 6) { p.tries++; setTimeout(() => { if (call === c && c.peers.get(dev) === p) void offer(dev, person) }, 800 * p.tries) }
    changed()
  }
  return p
}
const LANES = ['mic', 'cam', 'screen', 'sound'] as const
function lanes(p: Peer) {
  const tr = p.pc.getTransceivers()
  LANES.forEach((k, i) => {
    const t = tr[i]
    if (!t) return
    t.direction = 'sendrecv'
    void t.sender.replaceTrack(call!.tracks[k] ?? null)
    if (k === 'mic') p.audio.srcObject = new MediaStream([t.receiver.track])
    else if (k === 'sound') p.sound.srcObject = new MediaStream([t.receiver.track])
    else { const s = k === 'cam' ? p.cam : p.screen; if (!s.getTracks().includes(t.receiver.track)) s.addTrack(t.receiver.track) }
  })
  fit()
}
/** Everyone sends to everyone, so the more people there are, the less each stream may use. */
function fit() {
  const n = Math.max(1, call!.peers.size), cam = n < 2 ? 1_700_000 : n < 4 ? 900_000 : 350_000, screen = n < 4 ? 2_500_000 : 1_200_000
  for (const p of call!.peers.values()) for (const [i, max] of [[1, cam], [2, screen]]) {
    const s = p.pc.getTransceivers()[i]?.sender
    if (!s) continue
    try {
      const q = s.getParameters()
      if (!q.encodings[0] || q.encodings[0].maxBitrate === max) continue
      q.encodings[0].maxBitrate = max
      if (i === 2) q.degradationPreference = 'maintain-resolution'
      else q.encodings[0].scaleResolutionDownBy = n < 4 ? 1 : 2
      void s.setParameters(q).catch(() => {})
    } catch { /* the default is fine */ }
  }
}
/** Browsers guess 300 kbit/s at first and take many seconds to find out it is more. Calls would start blurred. */
const brisk = (sdp: string) => sdp.replace(/^a=rtpmap:(\d+) VP8\/90000\r?\n/gm, (l, pt) => `${l}a=fmtp:${pt} x-google-start-bitrate=${Math.max(300, Math.round(1500 / Math.max(1, call!.peers.size)))}\r\n`)
const tell = (dev: string, d: unknown) => at('signal', { dev, stream: call!.stream, d })
/** Our own addresses are useless to the other side. It uses its local end of the tunnel instead. */
const clean = (sdp: string) => sdp.replace(/^a=(candidate|end-of-candidates).*\r?\n/gm, '')
async function reach(p: Peer) {
  const { ips, port } = await at('tunnel', { dev: p.dev })
  for (const [i, ip] of ips.entries()) await p.pc.addIceCandidate({ candidate: `candidate:${i + 1} 1 udp ${2130706431 - i} ${ip} ${port} typ host`, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {})
}
async function offer(dev: string, person: string) {
  const p = peer(dev, person, Math.random().toString(36).slice(2))
  p.pc.addTransceiver('audio'); p.pc.addTransceiver('video'); p.pc.addTransceiver('video'); p.pc.addTransceiver('audio')
  lanes(p)
  try { await p.pc.setLocalDescription(await p.pc.createOffer()); await tell(dev, { t: 'offer', g: p.g, sdp: clean(p.pc.localDescription!.sdp) }) } catch { /* they left, or the next refresh tries again */ }
}
onPush(m => {
  if (!call || m.ws !== call.ws) return
  if (m.e === 'removed') return void leaveCall()
  if (m.e === 'change' && m.topics.some((t: string) => t.startsWith('huddle:') || t === 'peers')) void refresh().catch(() => {})
  if (m.e === 'signal' && (m.stream === call.stream || !call.stream)) void signalled(m.from, m.person, m.d).catch(() => {})
})
async function signalled(dev: string, person: string, d: any) {
  const c = call!
  if (d.t === 'offer' && typeof d.sdp === 'string') {
    const p = peer(dev, person, d.g)
    await p.pc.setRemoteDescription({ type: 'offer', sdp: brisk(d.sdp) })
    lanes(p)
    await p.pc.setLocalDescription(await p.pc.createAnswer())
    fit()
    await tell(dev, { t: 'answer', g: d.g, sdp: clean(p.pc.localDescription!.sdp) })
    return reach(p)
  }
  const p = c.peers.get(dev)
  if (!p) return
  if (d.t === 'answer' && d.g === p.g && p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription({ type: 'answer', sdp: brisk(d.sdp) }); fit(); return reach(p) }
  if (d.t === 'hand') { p.hand = !!d.on; changed() }
  if (d.t === 'react' && typeof d.e === 'string' && d.e.length < 40) fly(dev, d.e)
}
let ids = 1
function fly(dev: string, e: string) { const c = call!, id = ids++; c.flying.push({ id, dev, e }); changed(); setTimeout(() => { c.flying = c.flying.filter(x => x.id !== id); changed() }, 2400) }
export function cheer(e: string) { if (!call) return; fly(call.me, e); for (const d of call.peers.keys()) void tell(d, { t: 'react', e }) }
export function toggleHand() { if (!call) return; call.hand = !call.hand; for (const d of call.peers.keys()) void tell(d, { t: 'hand', on: call.hand }); changed() }

function swap(k: (typeof LANES)[number], t: MediaStreamTrack | undefined) {
  const c = call!
  if (c.tracks[k] && c.tracks[k] !== t) c.tracks[k]!.stop()
  c.tracks[k] = t
  for (const p of c.peers.values()) void p.pc.getTransceivers()[LANES.indexOf(k)]?.sender.replaceTrack(t ?? null)
  const s = k === 'cam' ? c.camStream : k === 'screen' ? c.screenStream : null
  if (s) { s.getTracks().forEach(x => s.removeTrack(x)); if (t) s.addTrack(t) }
}
export async function toggleMic() {
  const c = call
  if (!c) return
  if (!c.tracks.mic) { try { swap('mic', (await navigator.mediaDevices.getUserMedia({ audio: { deviceId: saved('mic'), echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).getAudioTracks()[0]); listen() } catch { return toast('Muster could not use the microphone. Check its permission.', { bad: true }) } }
  c.mic = !c.mic
  c.tracks.mic!.enabled = c.mic
  changed()
  void flags()
}
export async function toggleCam() {
  const c = call
  if (!c) return
  if (c.cam) { c.cam = false; swap('cam', undefined) } else {
    try { const t = (await navigator.mediaDevices.getUserMedia({ video: { deviceId: saved('cam'), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 30 } } })).getVideoTracks()[0]; if (call !== c) return t.stop(); swap('cam', t); c.cam = true; t.onended = () => { if (c.cam) void toggleCam() } } catch { return toast('Muster could not use the camera. It may be in use, or not allowed.', { bad: true }) }
  }
  changed()
  void flags()
}
export async function toggleScreen() {
  const c = call
  if (!c) return
  if (c.screen) { c.screen = false; swap('screen', undefined); swap('sound', undefined) } else {
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 30 } }, audio: true }), t = s.getVideoTracks()[0]
      if (call !== c) return s.getTracks().forEach(x => x.stop())
      t.contentHint = 'detail'
      swap('screen', t); swap('sound', s.getAudioTracks()[0]); c.screen = true
      t.onended = () => { if (c.screen && call === c) void toggleScreen() }
    } catch (e) { if ((e as Error).name !== 'NotAllowedError') toast('Muster could not share the screen.', { bad: true }); return }
  }
  changed()
  void flags()
}
export async function useDevice(kind: 'mic' | 'cam' | 'speaker', id: string) {
  localStorage.setItem('use:' + kind, id)
  const c = call
  if (!c) return
  if (kind === 'speaker') for (const p of c.peers.values()) for (const a of [p.audio, p.sound]) void (a as any).setSinkId?.(id).catch(() => {})
  if (kind === 'mic' && c.tracks.mic) { const t = (await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id }, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).getAudioTracks()[0]; t.enabled = c.mic; swap('mic', t); listen() }
  if (kind === 'cam' && c.cam) { swap('cam', (await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id } } })).getVideoTracks()[0]) }
  changed()
}

const buf = new Uint8Array(512)
let beat = 0
function tick() {
  const c = call
  if (!c) return
  let diff = false
  if (meter && c.mic) { meter.an.getByteTimeDomainData(buf); const l = Math.max(...buf) > 128 + 12; if (l !== c.loud) { c.loud = l; diff = true } } else if (c.loud) { c.loud = false; diff = true }
  for (const p of c.peers.values()) {
    const s = p.pc.getTransceivers()[0]?.receiver.getSynchronizationSources()[0]
    const l = !!s && performance.timeOrigin + performance.now() - s.timestamp < 700 && (s.audioLevel ?? 0) > .015
    if (l !== p.loud) { p.loud = l; diff = true }
  }
  if (++beat % 25 === 0) void refresh().catch(() => {})
  if (diff) changed()
}
// The engine drops us from the call when this page goes away. After a hiccup we have to say that we are still here.
window.addEventListener('linked', () => { if (call?.stream) void Promise.resolve(flags()).catch(() => {}) })
window.addEventListener('pagehide', () => { if (call) void leaveCall() })
