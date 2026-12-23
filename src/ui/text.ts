/** The text format of messages: a small, familiar Markdown. One parser feeds both the reader and the editor. */
import type { JSONContent } from '@tiptap/core'

export type Inline =
  | { t: 'text'; s: string } | { t: 'code'; s: string } | { t: 'b' | 'i' | 's'; c: Inline[] } | { t: 'link'; href: string; c: Inline[] }
  | { t: 'at'; id: string; name: string } | { t: 'ch'; id: string; name: string } | { t: 'emo'; name: string }
export type Block =
  | { t: 'p'; c: Inline[] } | { t: 'h'; n: number; c: Inline[] } | { t: 'code'; lang: string; s: string } | { t: 'quote'; b: Block[] }
  | { t: 'ul' | 'ol' | 'todo'; start: number; items: { done: boolean; b: Block[] }[] }
/** Names that can be mentioned, longest first, so "Wen Li" wins over "Wen". */
export interface Names { people: { id: string; name: string }[]; channels: { id: string; name: string }[]; emoji: Set<string> }

const URL_END = /[.,:;!?'"\])}]+$/
const edge = (s: string | undefined) => !s || /[\s\p{P}\p{S}]/u.test(s)

const short = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
/** Every pattern has a limit, so a message made of thousands of unclosed marks cannot freeze a screen. */
export function inline(s: string, n: Names, level = 0): Inline[] {
  const out: Inline[] = []
  let text = ''
  const flush = () => { if (text) { out.push({ t: 'text', s: text }); text = '' } }
  const put = (x: Inline) => { flush(); out.push(x) }
  for (let i = 0; i < s.length;) {
    const c = s[i], rest = s.slice(i), before = s[i - 1]
    let m: RegExpExecArray | null
    if (c === '\\' && /[*_~`[\]\\]/.test(s[i + 1] ?? '')) { text += s[i + 1]; i += 2; continue }
    if (c === '`' && (m = /^`([^`\n]{1,4000})`/.exec(rest))) { put({ t: 'code', s: m[1] }); i += m[0].length; continue }
    if (c === '[' && (m = /^\[([^\]\n]{1,500})\]\(((?:https?:\/\/|mailto:)[^\s)]{1,2000})\)/.exec(rest))) { put({ t: 'link', href: m[2], c: [{ t: 'text', s: m[1] }] }); i += m[0].length; continue }
    if (c === '*' && (m = /^\*\*(?=\S)([\s\S]{0,2000}?\S)\*\*/.exec(rest))) { put({ t: 'b', c: level < DEEP ? inline(m[1], n, level + 1) : [{ t: 'text', s: m[1] }] }); i += m[0].length; continue }
    if (c === '~' && (m = /^~~(?=\S)([\s\S]{0,2000}?\S)~~/.exec(rest))) { put({ t: 's', c: level < DEEP ? inline(m[1], n, level + 1) : [{ t: 'text', s: m[1] }] }); i += m[0].length; continue }
    if ((c === '*' || c === '_') && edge(before) && (m = c === '*' ? /^\*(?=[^\s*])([^*\n]{0,1000}?[^\s*])\*(?!\*)/.exec(rest) : /^_(?=[^\s_])([^_\n]{0,1000}?[^\s_])_/.exec(rest)) && edge(rest[m[0].length])) { put({ t: 'i', c: level < DEEP ? inline(m[1], n, level + 1) : [{ t: 'text', s: m[1] }] }); i += m[0].length; continue }
    if (c === 'h' && edge(before) && (m = /^https?:\/\/[^\s<>]{1,2000}/.exec(rest))) {
      let u = m[0]
      const tail = URL_END.exec(u)?.[0]
      if (tail && !(tail.startsWith(')') && u.includes('('))) u = u.slice(0, -tail.length)
      if (u.length > 9) { put({ t: 'link', href: u, c: [{ t: 'text', s: short(u) }] }); i += u.length; continue }
    }
    if (c === '@' && edge(before)) {
      const low = rest.slice(1).toLowerCase()
      if (/^everyone\b/.test(low)) { put({ t: 'at', id: 'all', name: 'everyone' }); i += 9; continue }
      const p = n.people.find(p => low.startsWith(p.name.toLowerCase()) && !/[\p{L}\p{N}]/u.test(low[p.name.length] ?? ''))
      if (p) { put({ t: 'at', id: p.id, name: p.name }); i += 1 + p.name.length; continue }
    }
    if (c === '#' && edge(before) && (m = /^#([\p{L}\p{N}_-]+)/u.exec(rest))) {
      const ch = n.channels.find(x => x.name === m![1].toLowerCase())
      if (ch) { put({ t: 'ch', id: ch.id, name: ch.name }); i += m[0].length; continue }
    }
    if (c === ':' && (m = /^:([a-z0-9_+-]{1,32}):/.exec(rest)) && n.emoji.has(m[1])) { put({ t: 'emo', name: m[1] }); i += m[0].length; continue }
    text += c
    i++
  }
  flush()
  return out
}

const ITEM = /^(\s*)(?:([-*•])|(\d{1,4})[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/

/** Nesting deeper than this is shown as plain text. Nobody writes it on purpose. */
const DEEP = 8
export function parse(src: string, n: Names, level = 0): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n'), out: Block[] = []
  const ends = lines.flatMap((x, i) => (/^```\s*$/.test(x) ? [i] : []))
  for (let i = 0; i < lines.length;) {
    const l = lines[i]
    const fence = /^```\s*([^`]*)$/.exec(l)
    if (fence) {
      while (ends.length && ends[0] <= i) ends.shift()
      const end = ends[0]
      if (end) { out.push({ t: 'code', lang: fence[1].trim(), s: lines.slice(i + 1, end).join('\n') }); i = end + 1; continue }
    }
    if (level < DEEP && /^>\s?/.test(l)) {
      const q: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''))
      out.push({ t: 'quote', b: parse(q.join('\n'), n, level + 1) })
      continue
    }
    const head = /^(#{1,3})\s+(.+)$/.exec(l)
    if (head) { out.push({ t: 'h', n: head[1].length, c: inline(head[2], n) }); i++; continue }
    const m = level < DEEP ? ITEM.exec(l) : null
    if (m && (m[2] || m[3])) {
      const kind = m[4] !== undefined ? 'todo' : m[3] ? 'ol' : 'ul', deep = m[1].length
      const items: { done: boolean; b: Block[] }[] = []
      while (i < lines.length) {
        const x = ITEM.exec(lines[i])
        if (!x || x[1].length !== deep || (x[4] !== undefined ? 'todo' : x[3] ? 'ol' : 'ul') !== kind) break
        const body = [x[5]]
        i++
        while (i < lines.length && lines[i].trim() && /^\s*/.exec(lines[i])![0].length > deep) body.push(lines[i++])
        const inner = body.slice(1), cut = inner.length ? Math.min(...inner.map(y => /^\s*/.exec(y)![0].length)) : 0
        items.push({ done: /x/i.test(x[4] ?? ''), b: [{ t: 'p', c: inline(body[0], n) }, ...(inner.length ? parse(inner.map(y => y.slice(cut)).join('\n'), n, level + 1) : [])] })
      }
      out.push({ t: kind, start: Number(m[3] ?? 1), items })
      continue
    }
    out.push({ t: 'p', c: inline(l, n) })
    i++
  }
  return out
}

/** Plain words only, for previews in lists and notifications. */
export function plain(src: string): string {
  return src.slice(0, 4000).replace(/```[^\n]*\n([\s\S]*?)```/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/\[([^\]\n]+)\]\((?:https?|mailto):[^\s)]+\)/g, '$1').replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1').replace(/~~(\S(?:.*?\S)?)~~/g, '$1')
    .replace(/(^|[\s(])[*_](\S(?:[^*_\n]*?\S)?)[*_](?=$|[\s.,!?:;)])/g, '$1$2').replace(/^\s*(?:>|[-*] (?:\[[ xX]\] )?|#{1,3} )\s?/gm, '').replace(/\s*\n+\s*/g, ' ').trim()
}
export const onlyEmoji = (s: string) => { const t = s.replace(/\s/g, ''); return !!t && t.length < 40 && /^(?:\p{RGI_Emoji})+$/v.test(t) && [...new Intl.Segmenter().segment(t)].length <= 6 }

// --- editor ------------------------------------------------------------------------------

type Mark = { type: string; attrs?: Record<string, unknown> }
function toInline(c: Inline[], marks: Mark[] = []): JSONContent[] {
  return c.flatMap((x): JSONContent[] => {
    const m = marks.length ? { marks } : {}
    if (x.t === 'text') return x.s ? [{ type: 'text', text: x.s, ...m }] : []
    if (x.t === 'code') return [{ type: 'text', text: x.s, marks: [{ type: 'code' }] }]
    if ('c' in x && x.t !== 'link') return toInline(x.c, [...marks, { type: x.t === 'b' ? 'bold' : x.t === 'i' ? 'italic' : 'strike' }])
    if (x.t === 'link') return toInline(x.c, [...marks, { type: 'link', attrs: { href: x.href } }])
    if ('id' in x) return [{ type: 'mention', attrs: { id: x.id, label: x.name, mentionSuggestionChar: x.t === 'at' ? '@' : '#' } }]
    return [{ type: 'text', text: `:${x.name}:`, ...m }]
  })
}
const toBlock = (b: Block): JSONContent => {
  if (b.t === 'p') return { type: 'paragraph', content: toInline(b.c) }
  if (b.t === 'h') return { type: 'heading', attrs: { level: b.n }, content: toInline(b.c) }
  if (b.t === 'code') return { type: 'codeBlock', attrs: { language: b.lang || null }, content: b.s ? [{ type: 'text', text: b.s }] : [] }
  if (b.t === 'quote') return { type: 'blockquote', content: b.b.map(toBlock) }
  const item = b.t === 'todo' ? 'taskItem' : 'listItem'
  return { type: b.t === 'ul' ? 'bulletList' : b.t === 'ol' ? 'orderedList' : 'taskList', ...(b.t === 'ol' ? { attrs: { start: b.start } } : {}), content: b.items.map(i => ({ type: item, ...(b.t === 'todo' ? { attrs: { checked: i.done } } : {}), content: i.b.map(toBlock) })) }
}
export const toDoc = (s: string, n: Names): JSONContent => ({ type: 'doc', content: parse(s, n).map(toBlock) })

function fromInline(c: JSONContent[] = []): string {
  let out = ''
  for (let i = 0; i < c.length; i++) {
    const x = c[i]
    if (x.type === 'hardBreak') { out += '\n'; continue }
    if (x.type === 'mention') { out += (x.attrs?.mentionSuggestionChar ?? '@') + x.attrs?.label; continue }
    if (x.type === 'image') { out += x.attrs?.alt ?? ''; continue }
    let t = x.text ?? ''
    const has = (n: string) => x.marks?.some(m => m.type === n)
    if (!t) continue
    if (has('code')) { out += '`' + t + '`'; continue }
    // Marks have to hug the words, so spaces move outside them.
    const lead = /^\s*/.exec(t)![0], tail = t.trim() ? /\s*$/.exec(t)![0] : ''
    t = t.trim()
    if (t) {
      if (has('strike')) t = `~~${t}~~`
      if (has('italic')) t = `_${t}_`
      if (has('bold')) t = `**${t}**`
      const link = x.marks?.find(m => m.type === 'link')?.attrs?.href as string | undefined
      if (link) t = link.replace(/\/$/, '') === t.replace(/\/$/, '') ? t : short(link) === t ? link : `[${t}](${link})`
    }
    out += lead + t + tail
  }
  return out
}
export function fromDoc(d: JSONContent, pad = ''): string {
  return (d.content ?? []).map((b): string => {
    switch (b.type) {
      case 'codeBlock': return '```' + (b.attrs?.language ?? '') + '\n' + fromInline(b.content) + '\n```'
      case 'blockquote': return fromDoc(b).split('\n').map(l => '> ' + l).join('\n')
      case 'heading': return '#'.repeat(b.attrs?.level ?? 1) + ' ' + fromInline(b.content)
      case 'bulletList': case 'orderedList': case 'taskList':
        return (b.content ?? []).map((it, i) => {
          const mark = b.type === 'orderedList' ? `${(b.attrs?.start ?? 1) + i}. ` : b.type === 'taskList' ? `- [${it.attrs?.checked ? 'x' : ' '}] ` : '- '
          return fromDoc(it).split('\n').map((l, j) => (j ? '  ' : mark) + l).join('\n')
        }).join('\n')
      case 'table': return (b.content ?? []).map(r => (r.content ?? []).map(c => fromDoc(c).replace(/\n/g, ' ')).join(' | ')).join('\n')
      case 'image': return b.attrs?.alt ?? ''
      default: return fromInline(b.content)
    }
  }).join('\n' + pad)
}
/** Who a message is addressed to. */
export function addressed(d: JSONContent): { to: string[]; all: boolean } {
  const to = new Set<string>()
  const walk = (x: JSONContent) => { if (x.type === 'mention' && (x.attrs?.mentionSuggestionChar ?? '@') === '@') to.add(x.attrs!.id); x.content?.forEach(walk) }
  walk(d)
  const all = to.delete('all')
  return { to: [...to], all }
}
