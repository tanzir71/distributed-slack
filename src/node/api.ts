/** Everything the interface can ask for. The interface imports only the types of this file. */
import { b64 } from '../core/bytes.ts'
import type { FileRef } from '../core/ops.ts'
import type { Role } from '../core/membership.ts'
import * as views from '../core/views.ts'
import * as depth from '../core/depth.ts'
import { parseLink, type Outgoing, type Workspace } from '../core/workspace.ts'
import type { Hub, Settings } from './hub.ts'
import { preview } from './preview.ts'

const ref = (f: FileRef): FileRef => ({
  id: String(f.id), key: String(f.key), name: String(f.name).slice(0, 200), mime: String(f.mime).slice(0, 100), size: Number(f.size) || 0,
  ...(typeof f.thumb === 'string' && f.thumb.length < 40_000 && f.thumb.startsWith('data:image/') ? { thumb: f.thumb } : {}),
  ...(f.w && f.h ? { w: Math.round(f.w), h: Math.round(f.h) } : {}), ...(f.secs ? { secs: Math.round(f.secs * 10) / 10 } : {}),
  ...(Array.isArray(f.wave) ? { wave: f.wave.slice(0, 80).map(n => Math.max(0, Math.min(100, Math.round(n)))) } : {}),
})
const outgoing = (a: Outgoing): Outgoing => ({ text: String(a.text ?? ''), files: a.files?.slice(0, 20).map(ref), thread: a.thread || undefined, also: a.also, to: a.to, all: a.all, poll: a.poll, links: a.links })

/** Questions and actions about the app as a whole. */
export const hubApi = {
  hub: (h: Hub) => h.view(),
  settings: (h: Hub, a: Partial<Settings>) => h.save(a),
  create: (h: Hub, a: { name: string; person: string; device: string }) => h.create(a),
  join: (h: Hub, a: { link: string }) => h.join(a.link),
  peek: (_h: Hub, a: { link: string }) => { const l = parseLink(a.link); return { name: l.n, by: l.b, kind: l.k } },
  finish: (h: Hub, a: { id: string; person: string; device: string }) => h.finish(a.id, a),
  keep: (h: Hub, a: { code: string; name: string; gb: number }) => h.keep(a),
  unkeep: (h: Hub, a: { id: string }) => h.unkeep(a.id),
  retry: (h: Hub, a: { id: string }) => h.load(a.id),
  forget: (h: Hub, a: { id: string }) => h.forget(a.id),
  preview: async (h: Hub, a: { url: string }) => { if (!h.settings.linkPreviews) return null; try { return await preview(a.url) } catch { return null } },
}

/** Questions and actions inside one workspace. */
export const spaceApi = {
  summary: (w: Workspace) => views.summary(w),
  progress: (w: Workspace) => views.joinProgress(w),
  messages: (w: Workspace, a: Parameters<typeof views.messages>[1]) => views.messages(w, a),
  firstAt: (w: Workspace, a: { conv: string; at: number }) => views.firstAt(w, a),
  thread: (w: Workspace, a: { root: string }) => views.thread(w, a),
  threads: (w: Workspace) => views.threads(w),
  inbox: (w: Workspace) => views.inbox(w),
  catchUp: (w: Workspace) => views.catchUp(w),
  later: (w: Workspace) => views.later(w),
  drafts: (w: Workspace) => views.drafts(w),
  draft: (w: Workspace, a: { conv: string; thread: string }) => views.draft(w, a.conv, a.thread),
  setDraft: (w: Workspace, a: { conv: string; thread: string; body: Outgoing | null }) => w.setDraft(a.conv, a.thread, a.body && outgoing(a.body)),
  pinned: (w: Workspace, a: { conv: string }) => views.pinned(w, a.conv),
  files: (w: Workspace, a: { conv?: string; q?: string }) => views.files(w, a),
  notes: (w: Workspace, a: { conv?: string }) => views.notes(w, a.conv),
  counts: (w: Workspace, a: { conv: string }) => views.counts(w, a.conv),
  search: (w: Workspace, a: { q: string; limit?: number }) => views.search(w, a),
  whoHas: (w: Workspace, a: { id: string }) => views.whoHas(w, a.id),
  onlyHere: (w: Workspace) => views.onlyHere(w),
  devices: (w: Workspace) => views.devices(w),
  invites: (w: Workspace) => views.invites(w),
  safetyWords: (w: Workspace, a: { person: string }) => views.safetyWords(w, a.person),

  inspect: (w: Workspace, a: { id: string }) => depth.inspect(w, a.id),
  verifyLog: (w: Workspace, a: { from?: number }) => depth.verifyLog(w, Number(a?.from) || 0),
  network: (w: Workspace) => depth.network(w),
  coverage: (w: Workspace) => depth.coverage(w),
  activity: (w: Workspace, a: { limit?: number }) => depth.activity(w, { limit: Math.min(5000, Number(a?.limit) || 500) }),
  keys: (w: Workspace) => depth.keys(w),
  pulse: (w: Workspace, a: { hours?: number }) => depth.pulse(w, Math.max(1, Math.min(336, Math.round(Number(a?.hours) || 24)))),

  send: (w: Workspace, a: Outgoing & { conv: string }) => { const id = w.send(a.conv, outgoing(a)); w.setDraft(a.conv, a.thread ?? '', null); return id },
  edit: (w: Workspace, a: { id: string; text: string; to?: string[] }) => w.edit(a.id, a.text, a.to),
  remove: (w: Workspace, a: { id: string }) => w.remove(a.id),
  hide: (w: Workspace, a: { id: string }) => w.setMark('hide', a.id, true),
  react: (w: Workspace, a: { id: string; emoji: string; on: boolean }) => w.react(a.id, a.emoji, a.on),
  vote: (w: Workspace, a: { id: string; pick: number[] }) => w.vote(a.id, a.pick),
  closePoll: (w: Workspace, a: { id: string }) => w.closePoll(a.id),
  forward: (w: Workspace, a: { id: string; conv: string; text: string; to?: string[] }) => w.forward(a.id, a.conv, a.text, a.to),
  pin: (w: Workspace, a: { id: string; on: boolean }) => w.pin(a.id, a.on),
  keep: (w: Workspace, a: Parameters<Workspace['later']>[0]) => w.later(a),
  schedule: (w: Workspace, a: Outgoing & { conv: string; at: number }) => { const id = w.schedule(a.conv, outgoing(a), a.at); w.setDraft(a.conv, a.thread ?? '', null); return id },
  unschedule: (w: Workspace, a: { id: string }) => w.unschedule(a.id),
  done: (w: Workspace, a: { ids: string[] }) => w.done(a.ids),
  markRead: (w: Workspace, a: { conv: string; clear?: boolean }) => { if (a.clear && w.mark('pref', 'unread:' + a.conv)) w.setMark('pref', 'unread:' + a.conv, null); w.markRead(a.conv) },
  markUnread: (w: Workspace, a: { conv: string; id: string }) => w.setMark('pref', 'unread:' + a.conv, a.id),
  readThread: (w: Workspace, a: { root: string }) => w.readThread(a.root),
  typing: (w: Workspace, a: { conv: string; on: boolean; thread?: string }) => w.setTyping(a.conv, a.on, a.thread),
  typers: (w: Workspace, a: { conv: string; thread?: string }) => [...(w.typing.get(a.conv + (a.thread ? '/' + a.thread : ''))?.keys() ?? [])].filter(p => p !== w.myPerson),
  active: (w: Workspace, a: { on: boolean }) => w.setActive(a.on),
  star: (w: Workspace, a: { conv: string; on: boolean }) => w.setMark('star', a.conv, a.on),
  mute: (w: Workspace, a: { conv: string; level: 'all' | 'mentions' | 'none' }) => w.setMark('mute', a.conv, a.level),
  follow: (w: Workspace, a: { conv: string; on: boolean }) => w.setMark('join', a.conv, a.on),
  pref: (w: Workspace, a: { k: string; v: unknown }) => w.setMark('pref', a.k, a.v),

  createChannel: (w: Workspace, a: { name: string; topic: string; kind: 'public' | 'private'; people: string[] }) => w.createChannel(a),
  direct: (w: Workspace, a: { people: string[] }) => w.direct(a.people),
  addPeople: (w: Workspace, a: { conv: string; people: string[] }) => w.addToChannel(a.conv, a.people),
  dropPerson: (w: Workspace, a: { conv: string; person: string }) => w.dropFromChannel(a.conv, a.person),
  setChannel: (w: Workspace, a: { conv: string; name?: string; topic?: string; archived?: boolean }) => { const c = w.channelOf(a.conv); w.post(c.stream, { t: 'set', ...(a.name !== undefined ? { name: a.name.trim().toLowerCase().replace(/\s+/g, '-') } : {}), ...(a.topic !== undefined ? { topic: a.topic } : {}), ...(a.archived !== undefined ? { archived: a.archived } : {}) }) },

  invite: (w: Workspace, a: Parameters<Workspace['createInvite']>[0]) => w.createInvite(a),
  revoke: (w: Workspace, a: { id: string }) => w.revokeInvite(a.id),
  setRole: (w: Workspace, a: { person: string; role: Role }) => w.setRole(a.person, a.role),
  removePerson: (w: Workspace, a: { person: string }) => w.removePerson(a.person),
  removeDevice: (w: Workspace, a: { id: string }) => { w.removeDevice(a.id); return true },
  leave: (w: Workspace) => w.leave(),
  rename: (w: Workspace, a: { name: string }) => { w.postControl({ t: 'rename', name: a.name.trim() }) },
  policy: (w: Workspace, a: { invites: 'admins' | 'members' }) => { w.postControl({ t: 'policy', invites: a.invites }) },
  vouch: (w: Workspace, a: { person: string; words: string[] }) => { w.vouch(a.person, a.words); return true },
  profile: (w: Workspace, a: { name?: string; title?: string; status?: string; emoji?: string; until?: number; tone?: number; photo?: string; zone?: string }) => {
    const p = w.person()
    if (!p) return
    const next = { name: a.name?.trim() || p.name, title: a.title ?? p.title, status: a.status ?? p.status, emoji: a.emoji ?? p.emoji, until: a.until ?? p.until, tone: a.tone ?? p.tone, zone: a.zone ?? p.zone, ...(a.photo !== undefined ? { photo: a.photo } : {}) }
    w.postControl({ t: 'profile', ...next })
  },
  emoji: (w: Workspace, a: { name: string; img?: string; off?: boolean }) => w.setEmoji(a.name, a.img, a.off),
  kit: (w: Workspace) => w.recoveryKit(),
  pair: (w: Workspace) => w.startPairing(),
  removeKeeper: (w: Workspace, a: { id: string }) => w.removeKeeper(a.id),

  note: (w: Workspace, a: { id: string }) => { const n = w.noteRow(a.id); return { id: n.id as string, conv: n.conv as string, title: n.title as string, by: n.by as string, edited: n.edited as number, editor: n.editor as string, doc: n.doc ? b64(n.doc) : '' } },
  createNote: (w: Workspace, a: { conv: string; title: string; doc?: string }) => { const id = w.createNote(a.conv, a.title); if (a.doc) w.editNote(id, a.doc); return id },
  renameNote: (w: Workspace, a: { id: string; title: string }) => w.renameNote(a.id, a.title),
  editNote: (w: Workspace, a: { id: string; u: string }) => w.editNote(a.id, a.u),
  deleteNote: (w: Workspace, a: { id: string }) => w.deleteNote(a.id),
  awareness: (w: Workspace, a: { id: string; u: string }) => w.awareness(a.id, a.u),

  fetchFile: (w: Workspace, a: { id: string }) => w.files.fetch(a.id),
  cancelFile: (w: Workspace, a: { id: string }) => w.files.cancel(a.id),

  huddle: (w: Workspace, a: { conv: string; on: boolean; mic: boolean; cam: boolean; screen: boolean }) => w.huddle(a.conv, a.on, a),
  inHuddle: (w: Workspace, a: { conv: string }) => { const s = w.channelOf(a.conv).stream; return { stream: s, me: w.me.id, list: [...(w.huddles.get(s) ?? [])].map(([dev, x]) => ({ dev, person: x.person, mic: x.mic, cam: x.cam, screen: x.screen, path: [...w.links].find(l => l.remote?.id === dev)?.conn.path() ?? null })) } },
  tunnel: (w: Workspace, a: { dev: string }) => w.tunnels.start(a.dev),
  signal: (w: Workspace, a: { dev: string; stream: string; d: unknown }) => w.signal(a.dev, a.stream, a.d),
}

export type HubApi = typeof hubApi
export type SpaceApi = typeof spaceApi
