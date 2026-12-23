/** Read-only questions the interface asks. Everything is answered from this device. */
import { liveInvite, RANK, type Person } from './membership.ts'
import type { Channel, Later, Outgoing, Workspace } from './workspace.ts'
import type { Forward, LinkCard, Poll } from './ops.ts'

export interface Reach { n: number; of: number; people: string[]; kept: boolean; mine: boolean }

/** Who holds an event, as far as this device knows. Holding is not the same as having read. */
export function reach(w: Workspace, c: Channel, dev: string, seq: number): Reach {
  const members = w.membersOf(c)
  const have = new Set<string>()
  let kept = false, other = false
  for (const [d, s] of w.ackOf(c.stream)) {
    if ((s.vv[dev] ?? 0) < seq) continue
    const p = w.personOf(d)
    if (p && members.has(p)) { have.add(p); if (p === w.myPerson && d !== w.me.id) other = true }
    else if (w.state.keepers.get(d)?.active) kept = true
  }
  if (members.has(w.myPerson)) have.add(w.myPerson)
  return { n: have.size, of: members.size, people: [...have], kept, mine: other }
}

const personView = (w: Workspace, p: Person) => ({
  id: p.id, name: p.name, title: p.title, ...(p.until && p.until < Date.now() ? { status: '', emoji: '', until: 0 } : { status: p.status, emoji: p.emoji, until: p.until }), photo: p.photo, zone: p.zone, tone: p.tone, role: p.role, active: p.active, bot: p.bot, joined: p.joined,
  me: p.id === w.myPerson, checked: p.vouched.includes(w.myPerson), rekeyed: p.rekeyed, lapsed: p.lapsed.includes(w.myPerson), vouched: p.vouched.filter(x => x !== w.myPerson && w.state.people.get(x)?.active), online: online(w, p.id), away: away(w, p.id), seen: seen(w, p.id),
  devices: [...w.state.devices.values()].filter(d => d.person === p.id && d.active).length,
})
const online = (w: Workspace, id: string) => id === w.myPerson || [...w.links].some(l => l.remote?.kind === 'member' && l.remote.person === id)
const away = (w: Workspace, id: string) => {
  if (id === w.myPerson) return !w.active
  const l = [...w.links].filter(l => l.remote?.kind === 'member' && l.remote.person === id)
  return l.length > 0 && l.every(x => w.presence.get(x.remote!.id)?.active === false)
}
function seen(w: Workspace, id: string): number {
  let t = w.db.kv<number>('seen:' + id) ?? 0
  for (const m of w.acks.values()) for (const [d, s] of m) if (w.personOf(d) === id && s.at > t && s.at < Date.now() + 60_000) t = s.at
  return t
}

/** Where the person chose "Mark unread", if they did. */
const unreadFrom = (w: Workspace, conv: string) => { const id = w.mark('pref', 'unread:' + conv); return id ? w.db.get('SELECT id,disp FROM messages WHERE id=?', String(id)) : undefined }

export function unread(w: Workspace, conv: string): { count: number; mentions: number } {
  const joined = w.person()?.joined ?? 0
  let count = 0
  const from = unreadFrom(w, conv)
  if (from) count = w.db.get("SELECT count(*) c FROM messages WHERE conv=? AND disp>=? AND (thread='' OR also=1) AND deleted='' AND sys=''", conv, from.disp)!.c
  else
  for (const s of w.convs.get(conv) ?? []) for (const [d, x] of w.vvOf(s)) {
    if (w.personOf(d) === w.myPerson) continue
    const r = w.db.get('SELECT seq FROM reads WHERE stream=? AND dev=?', s, d)?.seq ?? 0
    if (r < x.seq) count += w.db.get("SELECT count(*) c FROM messages WHERE stream=? AND dev=? AND seq>? AND at>=? AND (thread='' OR also=1) AND deleted='' AND sys='' AND as_name=''", s, d, r, joined)!.c
  }
  const mentions = w.db.get("SELECT count(*) c FROM inbox i JOIN messages m ON m.id=i.msg WHERE i.done=0 AND m.conv=? AND i.why IN ('mention','direct') AND m.thread=''", conv)!.c
  return { count, mentions }
}

/** How many of each thing a channel holds, for its tabs. */
export function counts(w: Workspace, conv: string) {
  const n = (sql: string) => w.db.get(sql, conv)!.c as number
  return { notes: n('SELECT count(*) c FROM notes WHERE conv=? AND deleted=0'), files: n('SELECT count(DISTINCT id) c FROM files WHERE conv=?'), pins: n("SELECT count(*) c FROM pins p JOIN messages m ON m.id=p.of WHERE m.conv=? AND p.\"on\"=1 AND m.deleted=''") }
}

function channelView(w: Workspace, conv: string) {
  const c = w.channelOf(conv)
  const people = [...w.membersOf(c)]
  const last = w.db.get("SELECT max(disp) d FROM messages WHERE conv=?", conv)?.d ?? c.created
  return {
    id: conv, kind: c.kind, name: c.name, topic: c.topic, archived: c.archived, creator: c.creator, created: c.created, people, last,
    joined: w.joined(conv), star: !!w.mark('star', conv), mute: (w.mark('mute', conv) as string) ?? 'mentions', ...unread(w, conv),
    huddle: [...(w.huddles.get(c.stream)?.values() ?? [])].map(x => x.person),
  }
}

/** When the recovery kit that works now was last opened, or 0. And since when any older kit no longer works. */
function kit(w: Workspace) {
  const p = w.person(), k = w.mark('pref', 'kit') as { key?: string; at?: number } | undefined
  if (!p) return { kit: 0, kitOld: 0 }
  // Older versions only noted the time, on this device.
  const at = k && k.key === p.key ? Number(k.at) || 0 : p.key === p.id ? w.db.kv<number>('kit') ?? 0 : 0
  return { kit: at, kitOld: at ? 0 : p.rekeyed }
}

export function summary(w: Workspace) {
  const s = w.state
  const convs = []
  for (const id of w.convs.keys()) { try { convs.push(channelView(w, id)) } catch { /* not ours */ } }
  const me = w.person()
  return {
    id: w.ws, name: s.name || w.info.name, mode: w.info.mode, me: w.myPerson, device: w.me.id, role: w.role(), by: w.info.by ?? '',
    people: [...s.people.values()].map(p => personView(w, p)), channels: convs,
    keepers: [...s.keepers.values()].filter(k => k.active).map(k => {
      const st = w.keeperStats.get(k.id), l = [...w.links].find(l => l.remote?.id === k.id)
      return { id: k.id, name: k.name, added: k.at, online: !!l, stats: st ? { events: st.events, bytes: st.bytes, quota: st.quota, up: st.up, at: st.at } : null, rtt: l ? l.conn.path().rtt : null, last: Math.max(0, ...[...w.acks.values()].map(m => m.get(k.id)?.at ?? 0)) }
    }),
    inbox: w.db.get('SELECT count(*) c FROM inbox WHERE done=0')!.c as number,
    threads: w.db.get("SELECT count(DISTINCT m.thread) c FROM inbox i JOIN messages m ON m.id=i.msg WHERE i.done=0 AND m.thread<>''")!.c as number,
    drafts: (w.db.get('SELECT count(*) c FROM drafts')!.c as number) + (w.db.get('SELECT count(*) c FROM scheduled')!.c as number),
    drafted: w.db.all("SELECT conv FROM drafts WHERE thread=''").map(r => r.conv as string),
    due: later(w).filter(x => !x.done && x.at && x.at <= Date.now()).length,
    prefs: Object.fromEntries(w.db.all("SELECT id,v FROM marks WHERE k='pref'").map(r => [r.id, JSON.parse(r.v)])) as Record<string, any>,
    emoji: w.db.all('SELECT name,img FROM emoji WHERE off=0 ORDER BY name').map(r => ({ name: r.name as string, img: r.img as string })),
    canInvite: !!me && (RANK[me.role] >= RANK.admin || (s.invites === 'members' && RANK[me.role] >= RANK.member)), invites: s.invites,
    ...kit(w), waiting: w.db.get("SELECT count(*) c FROM events WHERE open=0 AND body IS NOT NULL AND stream NOT IN ('mail')")!.c as number,
    forks: w.db.all('SELECT DISTINCT dev FROM forks').map(f => w.personOf(f.dev)).filter(Boolean),
  }
}

export function joinProgress(w: Workspace) {
  return {
    mode: w.info.mode, name: w.state.name || w.info.name, by: w.info.by ?? '', kind: w.info.inviteKind ?? 'kit', links: [...w.links].filter(l => l.remote).length,
    ready: w.canFinish(), why: w.whyNot(), people: w.state.people.size, person: w.person()?.name ?? '',
    channels: w.channels.size, messages: w.db.get('SELECT count(*) c FROM messages')!.c as number,
  }
}

function messageView(w: Workspace, m: any, replies = true) {
  const c = w.channels.get(m.stream)!
  const reactions: Record<string, string[]> = {}
  for (const r of w.db.all('SELECT person,emoji FROM reactions WHERE of=? AND "on"=1 ORDER BY hlc', m.id)) (reactions[r.emoji] ??= []).push(r.person)
  const th = replies ? w.db.get("SELECT count(*) c,max(disp) last FROM messages WHERE thread=? AND deleted=''", m.id)! : { c: 0, last: 0 }
  const files = (JSON.parse(m.files) as any[]).map(f => fileState(w, m.stream, f))
  const extra = JSON.parse(m.extra || '{}') as { poll?: Poll; links?: LinkCard[]; fwd?: Forward }
  let poll = null
  if (extra.poll) {
    const votes = extra.poll.options.map(() => [] as string[])
    for (const v of w.db.all('SELECT person,pick FROM votes WHERE of=? ORDER BY hlc', m.id)) for (const i of JSON.parse(v.pick) as number[]) votes[i]?.push(v.person)
    poll = { ...extra.poll, votes, ended: !!w.db.get('SELECT 1 x FROM closed WHERE of=?', m.id) }
  }
  const fwd = extra.fwd ? { id: extra.fwd.id, person: extra.fwd.person, at: extra.fwd.at, text: extra.fwd.text, conv: w.convs.has(extra.fwd.conv) ? extra.fwd.conv : '', files: (extra.fwd.files ?? []).map(f => fileState(w, m.stream, f)) } : null
  const save = w.mark('save', m.id) as Later | false | undefined
  return {
    id: m.id, conv: m.conv, person: m.person, at: m.at, arrived: m.arrived, disp: m.disp, late: !!m.late, text: m.text, files, thread: m.thread, also: !!m.also, sys: m.sys,
    as: m.as_name, edited: !!m.edited, deleted: !!m.deleted, mention: !!m.mention, reactions,
    replies: th.c as number, lastReply: th.last as number,
    repliers: th.c ? w.db.all("SELECT person,max(n) x FROM messages WHERE thread=? AND deleted='' GROUP BY person ORDER BY x DESC LIMIT 4", m.id).map(r => r.person) : [],
    poll, links: extra.links ?? [], fwd,
    pinned: !!w.db.get('SELECT "on" x FROM pins WHERE of=?', m.id)?.x, saved: !!save && !save.done, remind: save ? save.at : 0, reach: reachOf(w, c, m),
    canDelete: w.canDelete(m.person, m.stream), canEdit: m.person === w.myPerson && !m.sys,
  }
}
/** For a deleted message, reach counts devices that have carried out the deletion. */
function reachOf(w: Workspace, c: Channel, m: any): Reach {
  if (m.deleted) {
    const e = w.db.get('SELECT dev,seq FROM events WHERE id=?', m.deleted)
    if (e) return reach(w, c, e.dev, e.seq)
  }
  return reach(w, c, m.dev, m.seq)
}

const fileState = (w: Workspace, stream: string, f: any) => {
  const r = w.db.get('SELECT have FROM files WHERE id=? LIMIT 1', f.id)
  const holders = w.files.holders(stream, f.id)
  return {
    id: f.id, name: f.name, mime: f.mime, size: f.size, thumb: f.thumb, w: f.w, h: f.h, secs: f.secs, wave: f.wave as number[] | undefined, have: r?.have === 2, progress: w.files.progress(f.id),
    holders, kept: w.files.keeperHas(stream, f.id), of: w.channels.get(stream) ? w.membersOf(w.channels.get(stream)!).size : 0,
  }
}
export type MessageView = ReturnType<typeof messageView>

const visible = "NOT EXISTS (SELECT 1 FROM marks k WHERE k.k='hide' AND k.id=m.id)"

export function messages(w: Workspace, a: { conv: string; before?: number; around?: string; limit?: number; order?: 'arrived' | 'sent' }) {
  const c = w.channelOf(a.conv)
  const limit = Math.min(a.limit ?? 60, 1000)
  const col = a.order === 'sent' ? 'at' : 'disp'
  let before = a.before ?? Number.MAX_SAFE_INTEGER
  if (a.around) {
    const m = w.db.get(`SELECT ${col} x FROM messages WHERE id=?`, a.around)
    if (m) before = w.db.get(`SELECT max(x) x FROM (SELECT ${col} x FROM messages m WHERE conv=? AND ${col}>=? AND (thread='' OR also=1) ORDER BY ${col} LIMIT ?)`, a.conv, m.x, limit >> 1)!.x + 1
  }
  const rows = w.db.all(`SELECT * FROM messages m WHERE conv=? AND ${col}<? AND (thread='' OR also=1) AND ${visible} ORDER BY ${col} DESC, n DESC LIMIT ?`, a.conv, before, limit)
  const newest = w.db.get(`SELECT max(${col}) x FROM messages WHERE conv=? AND (thread='' OR also=1)`, a.conv)!.x ?? 0
  // The first thing not read yet, for the "New" line.
  const joined = w.person()?.joined ?? 0
  let firstNew = ''
  const reads = new Map<string, number>()
  for (const s of w.convs.get(a.conv) ?? []) for (const r of w.db.all('SELECT dev,seq FROM reads WHERE stream=?', s)) reads.set(s + r.dev, r.seq)
  for (const m of rows) if (m.person !== w.myPerson && m.at >= joined && m.seq > (reads.get(m.stream + m.dev) ?? 0) && !m.deleted && !m.sys && !m.as_name) firstNew = m.id
  const from = unreadFrom(w, a.conv)
  if (from) firstNew = from.id
  rows.reverse()
  return { list: rows.map(m => messageView(w, m)), more: rows.length === limit, atEnd: !rows.length || rows.at(-1)![col] >= newest, firstNew, people: w.membersOf(c).size }
}

/** The first message on or after a moment, for jumping to a date. */
export function firstAt(w: Workspace, a: { conv: string; at: number }): string {
  w.channelOf(a.conv)
  const q = (op: string, dir: string) => w.db.get(`SELECT id FROM messages m WHERE conv=? AND disp${op}? AND (thread='' OR also=1) AND ${visible} ORDER BY disp ${dir} LIMIT 1`, a.conv, a.at)?.id
  return q('>=', 'ASC') ?? q('<', 'DESC') ?? ''
}

export function thread(w: Workspace, a: { root: string }) {
  const root = w.db.get('SELECT * FROM messages WHERE id=?', a.root)
  if (!root) throw new Error('That message is not on this device.')
  w.channelOf(root.conv)
  const rows = w.db.all(`SELECT * FROM messages m WHERE thread=? AND ${visible} ORDER BY disp,n`, a.root)
  return { root: messageView(w, root), replies: rows.map(m => messageView(w, m, false)) }
}

export function threads(w: Workspace) {
  const rows = w.db.all(`SELECT thread, max(disp) last FROM messages WHERE thread<>'' AND thread IN (
    SELECT thread FROM messages WHERE person=? AND thread<>'' UNION SELECT id FROM messages WHERE person=?) GROUP BY thread ORDER BY last DESC LIMIT 60`, w.myPerson, w.myPerson)
  return rows.flatMap(r => {
    const m = w.db.get('SELECT * FROM messages WHERE id=?', r.thread)
    if (!m) return []
    const last = w.db.all('SELECT * FROM messages WHERE thread=? ORDER BY disp DESC,n DESC LIMIT 2', r.thread).reverse()
    return [{ root: messageView(w, m), last: last.map(x => messageView(w, x, false)), unread: w.db.get('SELECT count(*) c FROM inbox i JOIN messages m ON m.id=i.msg WHERE i.done=0 AND m.thread=?', r.thread)!.c as number }]
  })
}

export function whoHas(w: Workspace, id: string) {
  const m = w.db.get('SELECT * FROM messages WHERE id=?', id)
  if (!m) throw new Error('That message is not on this device.')
  const c = w.channelOf(m.conv), r = reachOf(w, w.channels.get(m.stream)!, m)
  const people = [...w.membersOf(c)].map(p => {
    const l = [...w.links].find(l => l.remote?.kind === 'member' && l.remote.person === p)
    return { person: p, has: r.people.includes(p), online: online(w, p), path: l ? l.conn.path().kind : '', device: l ? w.state.devices.get(l.remote!.id)?.name ?? '' : '', seen: seen(w, p) }
  })
  people.sort((a, b) => Number(b.has) - Number(a.has) || Number(b.online) - Number(a.online))
  return { message: messageView(w, m), reach: r, people, keepers: [...w.state.keepers.values()].filter(k => k.active).map(k => k.name) }
}

export function inbox(w: Workspace) {
  return w.db.all(`SELECT i.why,i.done,i.at got,m.* FROM inbox i JOIN messages m ON m.id=i.msg WHERE m.deleted='' ORDER BY i.done, i.at DESC LIMIT 100`)
    .filter(r => w.convs.has(r.conv)).map(r => ({ why: r.why as string, done: !!r.done, got: r.got as number, message: messageView(w, r) }))
}
/** Messages kept for later, and reminders. */
export function later(w: Workspace) {
  return w.db.all("SELECT id,v,hlc FROM marks WHERE k='save' AND v<>'false' ORDER BY hlc DESC LIMIT 300").flatMap(r => {
    const v = JSON.parse(r.v) as Later
    const m = w.db.get('SELECT * FROM messages WHERE id=?', r.id)
    if (m ? m.deleted || !w.convs.has(m.conv) : !v.text) return []
    return [{ id: r.id as string, at: v.at, done: v.done, text: v.text, message: m ? messageView(w, m) : null }]
  })
}
export function drafts(w: Workspace) {
  return {
    drafts: w.db.all('SELECT * FROM drafts ORDER BY at DESC').filter(r => w.convs.has(r.conv)).map(r => ({ conv: r.conv as string, thread: r.thread as string, at: r.at as number, body: JSON.parse(r.body) as Outgoing })),
    scheduled: w.db.all('SELECT * FROM scheduled ORDER BY at').map(r => ({ id: r.id as string, conv: r.conv as string, thread: r.thread as string, at: r.at as number, why: r.why as string, body: JSON.parse(r.body) as Outgoing })),
  }
}
export const draft = (w: Workspace, conv: string, thread: string): Outgoing | null => { const r = w.db.get('SELECT body FROM drafts WHERE k=?', conv + '/' + thread); return r ? JSON.parse(r.body) : null }

/** Everything new for you, most pressing first: one entry per conversation or thread. */
export function catchUp(w: Workspace) {
  const out = new Map<string, { key: string; conv: string; thread: string; why: string; count: number; ids: string[]; last: MessageView; at: number }>()
  for (const r of w.db.all("SELECT i.why,m.* FROM inbox i JOIN messages m ON m.id=i.msg WHERE i.done=0 AND m.deleted='' ORDER BY m.disp LIMIT 400")) {
    if (!w.convs.has(r.conv)) continue
    const key = r.conv + '/' + r.thread, x = out.get(key)
    const rank = (y: string) => ['late', 'reply', 'direct', 'mention'].indexOf(y)
    if (x) { x.count++; x.ids.push(r.id); if (rank(r.why) >= rank(x.why)) x.why = r.why; x.last = messageView(w, r); x.at = r.disp } else out.set(key, { key, conv: r.conv, thread: r.thread, why: r.why, count: 1, ids: [r.id], last: messageView(w, r), at: r.disp })
  }
  for (const conv of w.convs.keys()) {
    const c = w.channels.get(w.convs.get(conv)![0])
    if (!c || c.kind === 'dm' || c.archived || out.has(conv + '/') || !w.joined(conv) || w.mark('mute', conv) === 'none' || !w.personSees(w.myPerson, c.stream)) continue
    const u = unread(w, conv)
    if (!u.count) continue
    const m = w.db.get("SELECT * FROM messages WHERE conv=? AND deleted='' AND sys='' AND (thread='' OR also=1) ORDER BY disp DESC LIMIT 1", conv)
    if (m) out.set(conv + '/', { key: conv + '/', conv, thread: '', why: 'channel', count: u.count, ids: [], last: messageView(w, m), at: m.disp })
  }
  const order = ['mention', 'direct', 'reply', 'late', 'channel']
  return [...out.values()].sort((a, b) => order.indexOf(a.why) - order.indexOf(b.why) || b.at - a.at)
}
export function pinned(w: Workspace, conv: string) {
  w.channelOf(conv)
  return w.db.all(`SELECT m.*,p.by pby,p.hlc phlc FROM pins p JOIN messages m ON m.id=p.of WHERE m.conv=? AND p."on"=1 AND m.deleted='' ORDER BY p.hlc DESC`, conv).map(m => ({ by: m.pby as string, message: messageView(w, m) }))
}

export function files(w: Workspace, a: { conv?: string; q?: string } = {}) {
  const rows = w.db.all(`SELECT f.*, max(f.at) latest FROM files f WHERE (?='' OR f.conv=?) AND (?='' OR lower(f.name) LIKE ? ESCAPE '\\') GROUP BY f.id ORDER BY latest DESC LIMIT 300`,
    a.conv ?? '', a.conv ?? '', a.q ?? '', '%' + (a.q ?? '').toLowerCase().replace(/[%_\\]/g, '\\$&') + '%')
  const t = w.db.get('SELECT count(DISTINCT id) c FROM files')!, b = w.db.get('SELECT coalesce(sum(size),0) s FROM blobs')!
  return { list: rows.map(r => ({ ...fileState(w, r.stream, JSON.parse(r.ref)), msg: r.msg, conv: r.conv, by: r.by, at: r.at })), count: t.c as number, bytes: b.s as number }
}

export function notes(w: Workspace, conv = '') {
  return w.db.all("SELECT * FROM notes WHERE (?='' OR conv=?) AND deleted=0 ORDER BY edited DESC", conv, conv).filter(n => w.convs.has(n.conv) && w.personSees(w.myPerson, n.stream))
    .map(n => ({ id: n.id as string, conv: n.conv as string, title: n.title as string, by: n.by as string, at: n.at as number, edited: n.edited as number, editor: n.editor as string, excerpt: String(n.text).slice(0, 140) }))
}

const quote = (q: string) => q.trim().split(/\s+/).filter(Boolean).slice(0, 12).map((t, i, l) => `"${t.replace(/"/g, '""')}"` + (i === l.length - 1 ? '*' : '')).join(' ')

/** A day written as 2026-12-01, today or yesterday. */
function day(v: string): number {
  const d = new Date(); d.setHours(0, 0, 0, 0)
  if (v === 'today') return d.getTime()
  if (v === 'yesterday') return d.getTime() - 86_400_000
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v)
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0
}

export function search(w: Workspace, a: { q: string; limit?: number }) {
  let q = a.q.trim(), from = '', where = '', has = '', since = 0, until = Infinity
  q = q.replace(/(?:^|\s)(from|in|has|before|after|on):(\S+)/g, (_, k, v: string) => {
    v = v.toLowerCase()
    if (k === 'from') from = v; else if (k === 'in') where = v.replace(/^#/, ''); else if (k === 'has') has = v
    else { const d = day(v); if (d) { if (k !== 'before') since = k === 'on' ? d : d + 86_400_000; if (k !== 'after') until = k === 'on' ? d + 86_400_000 : d } }
    return ''
  }).trim()
  const people = from ? [...w.state.people.values()].filter(p => p.name.toLowerCase().replace(/\s+/g, '.').includes(from)).map(p => p.id) : null
  const inConv = where ? [...w.convs.keys()].filter(c => w.channels.get(w.convs.get(c)![0])?.name === where) : null
  const can = (c: string) => w.convs.has(c) && (!inConv || inConv.includes(c))
  const lim = Math.min(a.limit ?? 40, 200)
  const count = w.db.get('SELECT count(*) c FROM messages')!.c as number
  let msgs: { id: string; conv: string; person: string; at: number; thread: string; snippet: string }[] = [], ns: { id: string; conv: string; title: string; at: number; snippet: string }[] = []
  const fits = (m: any) => (!people || people.includes(m.person)) && m.at >= since && m.at < until
    && (!has || (has === 'file' || has === 'image' ? m.files !== '[]' && (has === 'file' || m.files.includes('"mime":"image/')) : has === 'link' ? /https?:\/\//.test(m.text) : has === 'poll' ? String(m.extra).startsWith('{"poll"') : has === 'pin' ? !!w.db.get('SELECT 1 x FROM pins WHERE of=? AND "on"=1', m.id) : true))
  if (q) {
    const hits = w.db.all(`SELECT kind,ref,conv,snippet(fts,0,char(2),char(3),'…',18) s FROM fts WHERE fts MATCH ? ORDER BY rank LIMIT 600`, quote(q))
    for (const h of hits) {
      if (!can(h.conv)) continue
      if (h.kind === 'msg' && msgs.length < lim) {
        const m = w.db.get('SELECT * FROM messages WHERE id=?', h.ref)
        if (m && fits(m)) msgs.push({ id: m.id, conv: m.conv, person: m.person, at: m.at, thread: m.thread, snippet: h.s })
      } else if (h.kind === 'note' && !people && ns.length < 20) {
        const n = w.db.get('SELECT id,conv,title,edited FROM notes WHERE id=?', h.ref)
        if (n) ns.push({ id: n.id, conv: n.conv, title: n.title, at: n.edited, snippet: h.s })
      }
    }
  } else if (people || inConv || has || since || until < Infinity) {
    msgs = w.db.all("SELECT * FROM messages WHERE deleted='' AND sys='' ORDER BY at DESC LIMIT 4000").filter(m => can(m.conv) && fits(m)).slice(0, lim).map(m => ({ id: m.id, conv: m.conv, person: m.person, at: m.at, thread: m.thread, snippet: String(m.text).slice(0, 200) }))
  }
  const fl = q ? files(w, { q }).list.filter(f => can(f.conv) && (!people || people.includes(f.by))).slice(0, 12) : []
  return { count, messages: msgs, notes: ns, files: fl }
}

export function devices(w: Workspace) {
  const links = [...w.links].filter(l => l.remote?.kind === 'member')
  return {
    mine: [...w.state.devices.values()].filter(d => d.person === w.myPerson && d.active).map(d => ({ id: d.id, name: d.name, kind: d.kind, here: d.id === w.me.id, online: d.id === w.me.id || links.some(l => l.remote!.id === d.id), added: d.at })),
    links: [...w.state.people.values()].filter(p => p.active && p.id !== w.myPerson).map(p => {
      const l = links.find(l => l.remote!.person === p.id)
      return { person: p.id, path: l ? l.conn.path() : null, device: l ? w.state.devices.get(l.remote!.id)?.name ?? '' : '', seen: seen(w, p.id) }
    }),
    addr: w.net?.addr(),
  }
}

export function invites(w: Workspace) {
  const now = Date.now()
  return [...w.state.inviteList.values()].filter(i => i.kind === 'person' && liveInvite(i, now)).map(i => ({ id: i.id, role: i.role, uses: i.uses, used: i.used, exp: i.exp, by: i.by, history: i.history, link: w.inviteLink(i.id) }))
}

/** Words I and one other person can compare aloud, to check that nobody sits between us. None while one of us is changing keys. */
export const safetyWords = (w: Workspace, person: string): string[] => w.wordsWith(person)

/** My recent messages that exist nowhere else. */
export function onlyHere(w: Workspace) {
  return w.db.all("SELECT * FROM messages WHERE person=? AND dev=? AND deleted='' AND sys='' AND arrived>? ORDER BY n DESC LIMIT 50", w.myPerson, w.me.id, Date.now() - 14 * 86_400_000)
    .filter(m => { const r = reach(w, w.channels.get(m.stream)!, m.dev, m.seq); return r.of > 1 && r.n < 2 && !r.kept && !r.mine }).map(m => ({ id: m.id, conv: m.conv, text: m.text }))
}
