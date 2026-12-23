/** Reads a Slack export (the .zip an owner can download) into channels here. Files are linked, not copied. */
import { unzipSync, strFromU8 } from 'fflate'
import type { Workspace } from '../core/workspace.ts'

interface SlackMsg { type: string; subtype?: string; user?: string; username?: string; text?: string; ts: string; thread_ts?: string; files?: { name?: string; url_private?: string }[]; user_profile?: { real_name?: string } }

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** Slack's markup to ours. Code is left alone. */
export function convert(t: string, name: (id: string) => string): string {
  return t.split(/(```[\s\S]*?```|`[^`\n]+`)/).map((p, i) => {
    if (i % 2) return unescape(p)
    return unescape(p
      .replace(/<@([A-Z0-9]+)(?:\|([^>]+))?>/g, (_, id, l) => '@' + (l || name(id)))
      .replace(/<#[A-Z0-9]+\|([^>]*)>/g, '#$1')
      .replace(/<!(?:subteam\^\w+\|)?@?(\w+)[^>]*>/g, '@$1')
      .replace(/<((?:https?|mailto):[^|>]+)\|([^>]+)>/g, '[$2]($1)')
      .replace(/<((?:https?|mailto):[^>]+)>/g, '$1')
      .replace(/(^|[\s(])\*(\S(?:[^*\n]*\S)?)\*(?=$|[\s).,!?:;])/gm, '$1**$2**')
      .replace(/(^|[\s(])~(\S(?:[^~\n]*\S)?)~(?=$|[\s).,!?:;])/gm, '$1~~$2~~'))
  }).join('')
}

export async function importSlack(w: Workspace, zip: Uint8Array, tell: (done: number, of: number) => void): Promise<{ channels: number; messages: number }> {
  let files: Record<string, Uint8Array>
  let total = 0
  try {
    files = unzipSync(zip, { filter: f => { if (!f.name.endsWith('.json')) return false; total += f.originalSize; if (total > 1 << 30) throw new Error('too big'); return true } })
  } catch { throw new Error('That file could not be read. Choose the .zip that Slack gave you.') }
  const json = <T>(n: string): T | null => { const k = Object.keys(files).find(f => f === n || f.endsWith('/' + n) && f.split('/').length === 2); return k ? JSON.parse(strFromU8(files[k])) : null }
  const channels = json<{ name: string; topic?: { value: string }; purpose?: { value: string }; is_archived?: boolean }[]>('channels.json')
  if (!channels) throw new Error('That does not look like a Slack export. It has no channels.json.')
  const people = new Map((json<{ id: string; name: string; profile?: { real_name?: string; display_name?: string } }[]>('users.json') ?? []).map(u => [u.id, u.profile?.display_name || u.profile?.real_name || u.name]))
  const name = (id: string) => people.get(id) ?? 'Someone'
  const all = channels.map(c => ({
    c, days: Object.keys(files).filter(f => { const p = f.split('/'); return p.length >= 2 && p.at(-2) === c.name && /^\d{4}-\d\d-\d\d\.json$/.test(p.at(-1)!) }).sort(),
  }))
  const list = all.map(({ c, days }) => ({ c, msgs: days.flatMap(d => JSON.parse(strFromU8(files[d])) as SlackMsg[]).filter(m => m.type === 'message' && (m.text || m.files?.length) && !['channel_join', 'channel_leave', 'channel_topic', 'channel_purpose', 'channel_name'].includes(m.subtype ?? '')) }))
  const of = list.reduce((n, l) => n + l.msgs.length, 0)
  let done = 0
  for (const { c, msgs } of list) {
    const old = [...w.channels.values()].find(x => x.kind === 'public' && x.name === c.name)
    const conv = old?.conv ?? w.createChannel({ name: c.name, topic: c.topic?.value || c.purpose?.value || '', kind: 'public', people: [] })
    const ids = new Map<string, string>()
    for (const m of msgs.sort((a, b) => Number(a.ts) - Number(b.ts))) {
      const text = [convert(m.text ?? '', name), ...(m.files ?? []).map(f => (f.url_private ? `[${f.name ?? 'File'}](${f.url_private})` : f.name ?? ''))].filter(Boolean).join('\n').slice(0, 40_000)
      const thread = m.thread_ts && m.thread_ts !== m.ts ? ids.get(m.thread_ts) : undefined
      if (text.trim()) ids.set(m.ts, w.send(conv, { text, thread, as: { name: m.user ? name(m.user) : m.username ?? m.user_profile?.real_name ?? 'App', at: Math.round(Number(m.ts) * 1000) } }))
      if (++done % 50 === 0) { tell(done, of); await new Promise(r => setImmediate(r)) }
    }
  }
  tell(of, of)
  return { channels: list.length, messages: of }
}
