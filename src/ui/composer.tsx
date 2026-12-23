/** Where messages are written: rich text, mentions, emoji, files, voice, polls, commands and sending later. */
import { Extension, type Editor, type JSONContent } from '@tiptap/core'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Mention from '@tiptap/extension-mention'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import { PluginKey } from '@tiptap/pm/state'
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { FileRef, LinkCard } from '../core/ops.ts'
import { act, api, closeModal, combo, go, hub, length, list, openModal, plural, show, small, toast, ui, upload, useHub, useLive, useTick, whenLong, type Channel, type Message } from './lib.ts'
import { Avatar, Dialog, Emoji, Field, Icon, IconButton, menu, Switch, tip, useTeam, type Item, type Team } from './kit.tsx'
import { findEmoji, pickEmoji, used, useTone } from './emoji.tsx'
import { addressed, fromDoc, onlyEmoji, toDoc } from './text.ts'
import { startCall } from './call.ts'
import { InviteDialog } from './dialogs.tsx'

interface Part { id: number; name: string; url?: string; part: number; done: Promise<FileRef>; ref?: FileRef; stop: () => void }
interface Pick { key: string; left: ReactNode; label: ReactNode; note?: string; run: (p: SuggestionProps<any>) => void }
type Pop = { items: Pick[]; at: number; props: SuggestionProps<any>; hint: string } | null

const COMMANDS: { name: string; note: string; arg?: string }[] = [
  { name: 'remind', note: 'Remind you later, such as /remind 20m Call the yard', arg: '20m Call the yard' }, { name: 'poll', note: 'Ask a question with answers to choose from' }, { name: 'huddle', note: 'Start talking here' },
  { name: 'status', note: 'Say what you are doing', arg: 'On site' }, { name: 'who', note: 'See which devices hold this conversation' }, { name: 'invite', note: 'Add people to this channel or workspace' }, { name: 'topic', note: 'Change what this channel is about', arg: 'New topic' }, { name: 'note', note: 'Start a shared note', arg: 'Title' },
]

/** "20m", "2h", "3d", "tomorrow", or a time such as 14:30. Returns the time and what is left of the text. */
export function readWhen(s: string): { at: number; rest: string } | null {
  let m = /^(?:in\s+)?(\d{1,3})\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?)\b\s*/i.exec(s)
  if (m) return { at: Date.now() + Number(m[1]) * ({ m: 60_000, h: 3_600_000, d: 86_400_000 } as Record<string, number>)[m[2][0].toLowerCase()], rest: s.slice(m[0].length) }
  m = /^(tomorrow\b\s*)?(?:at\s+)?(\d{1,2}):(\d\d)\s*/i.exec(s) ?? /^(tomorrow)\b\s*/i.exec(s)
  if (!m) return null
  const d = new Date()
  d.setHours(m[2] ? Number(m[2]) : 9, m[3] ? Number(m[3]) : 0, 0, 0)
  if (m[1] || d.getTime() < Date.now()) d.setDate(d.getDate() + 1)
  return { at: d.getTime(), rest: s.slice(m[0].length) }
}
/** Sensible times to choose from, as of now. */
export function soon(): [string, number][] {
  const at = (days: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.getTime() }
  const now = new Date(), mon = (8 - now.getDay()) % 7 || 7
  return ([['In 20 minutes', Date.now() + 1_200_000], ['In 1 hour', Date.now() + 3_600_000], ...(now.getHours() < 16 ? [['This afternoon', at(0, 16)]] : []), ['Tomorrow morning', at(1, 9)], ['Monday morning', at(mon, 9)]] as [string, number][])
}
export function PickTime({ title, yes, run }: { title: string; yes: string; run: (at: number) => void }) {
  const d = new Date(Date.now() + 3_600_000), z = (n: number) => String(n).padStart(2, '0')
  const [v, set] = useState(`${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:00`)
  const at = new Date(v).getTime(), bad = !(at > Date.now())
  return <Dialog title={title} foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn gold" disabled={bad} onClick={() => { closeModal(); run(at) }}>{yes}</button></>}><Field label="Day and time" note={bad ? 'Choose a time that has not passed.' : undefined}><input type="datetime-local" value={v} onChange={e => set(e.target.value)} /></Field></Dialog>
}
function PollDialog({ conv, thread }: { conv: string; thread?: string }) {
  const [q, setQ] = useState(''), [o, setO] = useState(['', '']), [many, setMany] = useState(false)
  const ok = q.trim() && o.filter(x => x.trim()).length > 1
  return <Dialog title="Ask with a poll" foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn gold" disabled={!ok} onClick={async () => { if (await act('send', { conv, text: '', thread, poll: { q, options: o, many } })) closeModal() }}>Send poll</button></>}>
    <Field label="Question"><input autoFocus value={q} maxLength={300} onChange={e => setQ(e.target.value)} placeholder="Start at 06:15 on Thursday?" /></Field>
    <div className="fld"><span>Answers</span>{o.map((x, i) => <div className="row g8" key={i}><input className="grow" aria-label={`Answer ${i + 1}`} value={x} maxLength={100} onChange={e => setO(o.map((y, j) => (j === i ? e.target.value : y)))} onKeyDown={e => { if (e.key === 'Enter' && o.length < 10) { e.preventDefault(); setO([...o, '']) } }} />{o.length > 2 && <IconButton n="x" label="Remove" onClick={() => setO(o.filter((_, j) => j !== i))} />}</div>)}{o.length < 10 && <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setO([...o, ''])}>Add an answer</button>}</div>
    <div className="line"><div>People can pick more than one</div><Switch on={many} set={setMany} label="People can pick more than one" /></div>
  </Dialog>
}

function Popup({ pop, set }: { pop: NonNullable<Pop>; set: (p: Pop) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const r = pop.props.clientRect?.(), el = ref.current
    if (!r || !el) return
    el.style.left = Math.max(12, Math.min(r.left - 12, innerWidth - el.offsetWidth - 12)) + 'px'
    el.style.top = (r.top - el.offsetHeight - 6 > 8 ? r.top - el.offsetHeight - 6 : r.bottom + 6) + 'px'
    el.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  })
  return createPortal(<div ref={ref} className="isle menu scroll" style={{ width: pop.hint === 'Commands' ? 480 : 360, maxHeight: 316 }} onMouseDown={e => e.preventDefault()}>
    <div className="mt">{pop.hint}</div>
    {pop.items.map((x, i) => <button key={x.key} className={'mi ' + (i === pop.at ? 'on' : '')} onMouseEnter={() => set({ ...pop, at: i })} onClick={() => x.run(pop.props)}>{x.left}<span className="grow cut">{x.label}</span>{x.note && <span className="small muted cut" style={{ maxWidth: pop.hint === 'Commands' ? 340 : 170 }}>{x.note}</span>}</button>)}
  </div>, document.body)
}

export interface ComposerProps { conv: string; c?: Channel; thread?: string; place: string; edit?: Message; done?: () => void; drop?: React.RefObject<((f: File[]) => void) | null>; focus?: boolean; onSent?: () => void; slim?: boolean }
let partId = 1

export function Composer({ conv, c, thread = '', place, edit, done, drop, focus = true, onSent, slim }: ComposerProps) {
  const t = useTeam(), h = useHub(), toned = useTone()
  const team = useRef(t); team.current = t
  const [pop, setPop] = useState<Pop>(null)
  const popRef = useRef<Pop>(null); popRef.current = pop
  const [parts, setParts] = useState<Part[]>([]), [cards, setCards] = useState<LinkCard[]>([]), [also, setAlso] = useState(false), [on, setOn] = useState(false), [rec, setRec] = useState(false), [sending, setSending] = useState(false)
  const [fmt, setFmt] = useState(() => localStorage.getItem('fmt') !== '0' && !thread && !edit && !slim)
  const seen = useRef(new Set<string>()), saveTimer = useRef(0), typed = useRef(0), sendRef = useRef<(at?: number) => void>(() => {}), loaded = useRef(false)
  const picker = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null)
  const enterSends = useRef(true); enterSends.current = h?.settings.enterSends ?? true

  const suggest = (char: string, key: string, hint: string, items: (q: string) => Pick[], extra: object = {}) => (editor: Editor) => Suggestion<Pick, Pick>({
    editor, char, pluginKey: new PluginKey('sug' + key), allowedPrefixes: [' ', '(', '\n'], ...extra,
    items: ({ query }) => items(query),
    command: ({ props, range }) => props.run({ editor, range } as SuggestionProps<any>),
    render: () => {
      const up = (props: SuggestionProps<Pick, Pick>) => setPop(props.items.length && props.editor.isFocused ? { items: props.items, at: Math.min(popRef.current?.at ?? 0, props.items.length - 1), props, hint } : null)
      return {
        onStart: p => { popRef.current = null; up(p) }, onUpdate: up, onExit: () => setPop(null),
        onKeyDown: ({ event }) => {
          const p = popRef.current
          if (!p) return false
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { setPop({ ...p, at: (p.at + (event.key === 'ArrowDown' ? 1 : -1) + p.items.length) % p.items.length }); return true }
          if (event.key === 'Enter' || event.key === 'Tab') { p.items[p.at].run(p.props); return true }
          if (event.key === 'Escape') { setPop(null); event.stopPropagation(); return true }
          return false
        },
      }
    },
  })
  const put = (p: SuggestionProps<any>, content: JSONContent | JSONContent[] | string) => p.editor.chain().focus().insertContentAt(p.range, content).run()

  const edRef = useRef<Editor | null>(null)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: false, horizontalRule: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' }, dropcursor: false }),
      TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder: () => place }),
      Mention.configure({ renderText: ({ node }) => (node.attrs.mentionSuggestionChar ?? '@') + node.attrs.label, renderHTML: ({ node }) => ['span', { class: node.attrs.mentionSuggestionChar === '#' ? 'at ch' : 'at', 'data-type': 'mention' }, (node.attrs.mentionSuggestionChar ?? '@') + node.attrs.label], suggestion: { char: '\u0000', items: () => [] } }),
      Extension.create({
        name: 'pickers',
        addProseMirrorPlugins() {
          const { editor } = this
          return [
            suggest('@', 'at', 'People', q => {
              const T = team.current, ch = T.channels.get(conv), low = q.toLowerCase()
              const here = new Set(ch?.people)
              const ps = T.s.people.filter(p => p.active && p.id !== T.s.me && p.name.toLowerCase().split(' ').concat(p.name.toLowerCase()).some(w => w.startsWith(low))).sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)).slice(0, 8)
                .map((p): Pick => ({ key: p.id, left: <Avatar p={p} k="m" dot />, label: p.name, note: !here.has(p.id) && ch ? 'Not in this channel' : p.status || (p.online ? p.title : 'Offline'), run: s => put(s, [{ type: 'mention', attrs: { id: p.id, label: p.name, mentionSuggestionChar: '@' } }, { type: 'text', text: ' ' }]) }))
              return ch?.kind !== 'dm' && 'everyone'.startsWith(low) ? [...ps, { key: 'all', left: <Icon n="users" s={20} />, label: 'everyone', note: `Tells all ${ch?.people.length ?? 0} people`, run: s => put(s, [{ type: 'mention', attrs: { id: 'all', label: 'everyone', mentionSuggestionChar: '@' } }, { type: 'text', text: ' ' }]) }] : ps
            }, { allowSpaces: false })(editor),
            suggest('#', 'ch', 'Channels', q => team.current.s.channels.filter(x => x.kind !== 'dm' && !x.archived && x.name.includes(q.toLowerCase())).slice(0, 8).map(x => ({ key: x.id, left: <Icon n={x.kind === 'private' ? 'lock' : 'hash'} />, label: x.name, note: x.topic, run: s => put(s, [{ type: 'mention', attrs: { id: x.id, label: x.name, mentionSuggestionChar: '#' } }, { type: 'text', text: ' ' }]) })))(editor),
            suggest(':', 'emo', 'Emoji', q => (/^[a-z0-9_+-]{2,}$/i.test(q) ? findEmoji(q, team.current.s.emoji.map(e => e.name), 8).map(x => ({ key: x.e, left: <span style={{ fontSize: 20, width: 24, textAlign: 'center' }}>{x.e.startsWith(':') ? <Emoji e={x.e} /> : x.e}</span>, label: `:${x.name}:`, run: (s: SuggestionProps<any>) => { used(team.current.s, x.e); put(s, toned(x.e) + ' ') } })) : []))(editor),
            ...(edit ? [] : [suggest('/', 'cmd', 'Commands', q => COMMANDS.filter(x => x.name.startsWith(q.toLowerCase()) && !(x.name === 'topic' && team.current.channels.get(conv)?.kind === 'dm')).map(x => ({ key: x.name, left: <span className="kbd">/</span>, label: x.name, note: x.note, run: s => { if (x.arg) put(s, `/${x.name} `); else { s.editor.chain().focus().deleteRange(s.range).run(); void command('/' + x.name) } } })), { startOfLine: true })(editor)]),
          ]
        },
      }),
    ],
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': place, spellcheck: 'true' },
      handleKeyDown: (_v, e) => {
        if (popRef.current || e.isComposing) return false
        const ed = edRef.current!
        if (e.key === 'Enter') {
          const mod = e.ctrlKey || e.metaKey, code = ed.isActive('codeBlock'), inList = ed.isActive('listItem') || ed.isActive('taskItem')
          if (mod || (enterSends.current && !e.shiftKey && !code)) { e.preventDefault(); sendRef.current(); return true }
          if (e.shiftKey && !code) { if (inList) return ed.commands.splitListItem(ed.isActive('taskItem') ? 'taskItem' : 'listItem') || ed.commands.liftListItem(ed.isActive('taskItem') ? 'taskItem' : 'listItem'); return ed.commands.splitBlock() }
          return false
        }
        if (e.key === 'Escape' && edit) { done?.(); return true }
        if (e.key === 'ArrowUp' && !edit && ed.isEmpty) { window.dispatchEvent(new CustomEvent('edit-last', { detail: { conv, thread } })); return true }
        return false
      },
      handlePaste: (_v, e) => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length && !e.clipboardData?.getData('text/plain')) { add(f); return true } return false },
      handleDrop: (_v, e) => !!(e as DragEvent).dataTransfer?.files.length,
      transformPastedHTML: s => s.replace(/<(img|h\d)[^>]*>/gi, x => (/^<h/i.test(x) ? '<p>' : '')).replace(/<\/h\d>/gi, '</p>'),
    },
    content: edit ? toDoc(edit.text, t.names) : '',
    onFocus: () => setOn(true), onBlur: () => { setOn(false); setPop(null); stopTyping() },
    onUpdate: ({ editor: ed }) => {
      if (edit || !loaded.current) return
      clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => saveDraft(ed), 500)
      if (!ed.isEmpty && Date.now() - typed.current > 3000) { typed.current = Date.now(); void api('typing', { conv, on: true, thread: thread || undefined }) }
      if (ed.isEmpty) stopTyping()
      findLinks(ed)
    },
  }, [conv, thread, edit?.id])
  edRef.current = editor

  const stopTyping = () => { if (typed.current) { typed.current = 0; void api('typing', { conv, on: false, thread: thread || undefined }).catch(() => {}) } }
  const partsRef = useRef(parts); partsRef.current = parts
  const saveDraft = (ed: Editor) => { const text = fromDoc(ed.getJSON()); void api('setDraft', { conv, thread, body: text.trim() || partsRef.current.length ? { text, files: partsRef.current.flatMap(p => (p.ref ? [p.ref] : [])), also } : null }).catch(() => {}) }

  // Editing starts at once, or the first keys someone types would land in the box they came from.
  useLayoutEffect(() => { if (editor && edit) { editor.commands.setTextSelection(editor.state.doc.content.size); editor.view.dom.focus() } }, [editor])

  // What was being written here before.
  useEffect(() => {
    if (!editor || edit) return
    loaded.current = false
    let live = true
    void api('draft', { conv, thread }).then(d => {
      if (!live || editor.isDestroyed) return
      if (d?.text && editor.isEmpty) editor.commands.setContent(toDoc(d.text, team.current.names))
      if (d?.files?.length) setParts(d.files.map(f => ({ id: partId++, name: f.name, url: f.thumb, part: 1, done: Promise.resolve(f), ref: f, stop() {} })))
      loaded.current = true
      if (focus && !ui.find.open && !ui.modal.length) editor.commands.focus('end')
    })
    return () => { live = false; clearTimeout(saveTimer.current); if (loaded.current && !editor.isDestroyed) saveDraft(editor); stopTyping() }
  }, [editor, conv, thread])
  useEffect(() => { if (loaded.current && editor && !edit) saveDraft(editor) }, [parts.length, parts.every(p => p.ref)])

  const linkTimer = useRef(0)
  const findLinks = (ed: Editor) => {
    clearTimeout(linkTimer.current)
    if (!h?.settings.linkPreviews) return
    linkTimer.current = window.setTimeout(async () => {
      if (ed.isDestroyed) return
      const u = /(?:^|[\s(])(https?:\/\/[^\s<>)]{4,})/.exec(ed.getText())?.[1]
      if (!u || seen.current.has(u)) return
      seen.current.add(u)
      const p = await hub('preview', { url: u })
      if (!p || ed.isDestroyed || !ed.getText().includes(u)) return
      const img = p.img ? await small(await (await fetch(p.img)).blob(), 320) : ''
      if (ed.isDestroyed) return
      const now = ed.getText()
      setCards(x => [...x.filter(y => now.includes(y.url)), { ...p, img: img || undefined }].slice(0, 3))
    }, 700)
  }

  const add = (files: File[]) => {
    for (const f of files.slice(0, 20 - parts.length)) {
      const id = partId++
      const u = upload(f, part => setParts(x => x.map(p => (p.id === id ? { ...p, part } : p))))
      u.done.then(ref => setParts(x => x.map(p => (p.id === id ? { ...p, part: 1, ref } : p))), e => { setParts(x => x.filter(p => p.id !== id)); if (e.message !== 'stopped') toast(`${f.name}: ${e.message}`, { bad: true }) })
      setParts(x => [...x, { id, name: f.name, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined, part: 0, ...u }])
    }
    editor?.commands.focus()
  }
  useEffect(() => { if (drop) drop.current = add })

  const reset = () => { editor?.commands.clearContent(true); setParts([]); setCards([]); setAlso(false); seen.current.clear(); clearTimeout(saveTimer.current); stopTyping() }
  async function command(text: string): Promise<boolean> {
    const m = /^\/(\w+)\s*([\s\S]*)$/.exec(text)
    if (!m || !COMMANDS.some(x => x.name === m[1])) return false
    const arg = m[2].trim()
    switch (m[1]) {
      case 'remind': {
        const w = readWhen(arg)
        if (!w || !w.rest.trim()) { toast('Say when and what, such as /remind 20m Call the yard.', { bad: true }); return true }
        await act('keep', { text: w.rest.trim(), at: w.at }); toast(`Muster will remind you ${whenLong(w.at)}.`)
        break
      }
      case 'poll': openModal(<PollDialog conv={conv} thread={thread || undefined} />); break
      case 'huddle': startCall(conv); break
      case 'status': await act('profile', { status: arg.slice(0, 80), emoji: '', until: 0 }); toast(arg ? 'Status set' : 'Status cleared'); break
      case 'who': show({ k: 'about', tab: 'devices' }); break
      case 'invite': openModal(<InviteDialog conv={conv} />); break
      case 'topic': await act('setChannel', { conv, topic: arg }); break
      case 'note': { const id = await act('createNote', { conv, title: arg || 'Untitled' }); if (id) go(['c', conv, 'notes', id]); break }
    }
    reset()
    return true
  }

  sendRef.current = async at => {
    if (!editor || sending) return
    const doc = editor.getJSON(), text = fromDoc(doc).replace(/^\s*\n|\s+$/g, '')
    if (edit) {
      if (text && text !== edit.text) await act('edit', { id: edit.id, text, to: addressed(doc).to })
      return done?.()
    }
    if (!text && !parts.length) return
    if (text.startsWith('/') && await command(text)) return
    if (text.length > 40_000) return toast('That message is too long. Put it in a note or a file.', { bad: true })
    const { to, all } = addressed(doc)
    setSending(true)
    try {
      const files = await Promise.all(parts.map(p => p.done)), links = cards.filter(x => text.includes(x.url))
      const body = { conv, text, files: files.length ? files : undefined, thread: thread || undefined, also: also || undefined, to: to.length ? to : undefined, all: all || undefined, links: links.length ? links : undefined }
      if (at) { await api('schedule', { ...body, at }); toast(`Will send ${whenLong(at)}.`, { action: 'See it', undo: () => go(['drafts', 'scheduled']) }) } else await api('send', body)
      reset()
      onSent?.()
      const away = to.filter(p => c && c.kind !== 'dm' && !c.people.includes(p))
      if (away.length && c && c.kind !== 'public') toast(`${list(away.map(t.name))} cannot see this channel.`, { action: 'Add them', undo: () => void act('addPeople', { conv, people: away }) })
    } catch (e) { toast((e as Error).message, { bad: true }) }
    setSending(false)
    editor.commands.focus()
  }
  const laterMenu = (el: Element) => menu({ el, end: true, up: true }, [{ title: 'Send later' }, ...soon().map(([l, at]): Item => ({ label: l, note: whenLong(at), icon: 'clock', run: () => sendRef.current(at) })), { label: 'Another time', icon: 'calendar', run: () => openModal(<PickTime title="Send later" yes="Schedule" run={at => sendRef.current(at)} />) }, '-', { title: h && t.s.keepers.length ? 'This device has to be on at that time.' : 'This device has to be on and online at that time.' }])

  const st = useEditorState({ editor, selector: ({ editor: e }) => (e ? { empty: e.isEmpty, bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), link: e.isActive('link'), ol: e.isActive('orderedList'), ul: e.isActive('bulletList'), todo: e.isActive('taskList'), quote: e.isActive('blockquote'), code: e.isActive('code'), pre: e.isActive('codeBlock') } : null) })
  const ch = () => editor!.chain().focus()
  const setLink = () => openModal(<LinkDialog v={editor!.getAttributes('link').href ?? ''} run={v => { if (!v) ch().extendMarkRange('link').unsetLink().run(); else if (editor!.state.selection.empty && !editor!.isActive('link')) ch().insertContent({ type: 'text', text: v.replace(/^https?:\/\//, ''), marks: [{ type: 'link', attrs: { href: v } }] }).run(); else ch().extendMarkRange('link').setLink({ href: v }).run() }} />)
  const F = (n: string, l: string, k: string, on: boolean | undefined, run: () => void) => <IconButton n={n} label={l} k={combo(k)} on={on} onMouseDown={e => e.preventDefault()} onClick={run} />
  const can = !st?.empty || !!parts.length

  return <div className="grow" ref={box}>
    {rec ? <Recorder cancel={() => setRec(false)} done={async (f, secs, wave) => { setRec(false); const u = upload(f, () => {}); try { const ref = await u.done; await api('send', { conv, thread: thread || undefined, text: '', files: [{ ...ref, secs, wave }] }); onSent?.() } catch (e) { toast((e as Error).message, { bad: true }) } }} /> :
    <div className={'comp ' + (on ? 'focus ' : '') + (slim ? 'slim' : '')}>
      {fmt && editor && st && <div className="fmt">{F('bold', 'Bold', 'Ctrl B', st.bold, () => ch().toggleBold().run())}{F('italic', 'Italic', 'Ctrl I', st.italic, () => ch().toggleItalic().run())}{F('strike', 'Strike through', 'Ctrl Shift S', st.strike, () => ch().toggleStrike().run())}<i />{F('link', 'Link', 'Ctrl U', st.link, setLink)}{F('list-number', 'Numbered list', 'Ctrl Shift 7', st.ol, () => ch().toggleOrderedList().run())}{F('list', 'List', 'Ctrl Shift 8', st.ul, () => ch().toggleBulletList().run())}{F('checklist', 'Checklist', 'Ctrl Shift 9', st.todo, () => ch().toggleTaskList().run())}<i />{F('quote', 'Quote', 'Ctrl Shift B', st.quote, () => ch().toggleBlockquote().run())}{F('code', 'Code', 'Ctrl E', st.code, () => ch().toggleCode().run())}{F('code-block', 'Code block', 'Ctrl Alt C', st.pre, () => ch().toggleCodeBlock().run())}</div>}
      <EditorContent editor={editor} className={onlyEmoji(editor && !editor.isDestroyed ? editor.getText() : '') ? 'big' : ''} />
      {!!(parts.length || cards.length) && <div className="tray">{parts.map(p => <div className="it" key={p.id}>{p.url ? <img src={p.url} alt="" /> : <span className="ext">{p.name.split('.').pop()!.slice(0, 4).toUpperCase()}</span>}<span className="cut">{p.name}</span><IconButton n="x" s={12} label="Remove" onClick={() => { p.stop(); setParts(parts.filter(x => x !== p)) }} />{!p.ref && <span className="prog" style={{ width: p.part * 100 + '%' }} />}</div>)}
        {cards.map(x => <div className="it" key={x.url} style={{ maxWidth: 320 }}>{x.img ? <img src={x.img} alt="" /> : <span className="ext"><Icon n="link" /></span>}<span className="col" style={{ minWidth: 0 }}><span className="cut label">{x.title}</span><span className="cut faint">{x.site}</span></span><IconButton n="x" s={12} label="Leave out the preview" onClick={() => setCards(cards.filter(y => y !== x))} /></div>)}</div>}
      <div className="acts">
        {!edit && !slim && <IconButton n="plus" label="Add something" onClick={e => menu({ el: e.currentTarget, up: true }, [{ label: 'Files or pictures', icon: 'attach', run: () => picker.current?.click() }, { label: 'Poll', icon: 'poll', run: () => openModal(<PollDialog conv={conv} thread={thread || undefined} />) }, { label: 'Voice message', icon: 'mic', run: () => setRec(true) }, { label: 'Shared note', icon: 'notes', run: () => void command('/note') }, { label: 'Reminder', icon: 'clock', run: () => editor?.chain().focus().insertContent('/remind ').run() }, { label: 'Code block', icon: 'code-block', run: () => ch().toggleCodeBlock().run() }])} />}
        {!slim && <IconButton n="text" label={fmt ? 'Hide formatting' : 'Show formatting'} on={fmt} onClick={() => { setFmt(!fmt); localStorage.setItem('fmt', fmt ? '0' : '1') }} />}
        <IconButton n="react" label="Emoji" onClick={e => pickEmoji({ el: e.currentTarget, up: true }, x => editor?.chain().focus().insertContent(x + ' ').run())} />
        {!slim && <IconButton n="at" label="Mention someone" onClick={() => editor?.chain().focus().insertContent((editor.getText().endsWith(' ') || editor.isEmpty ? '' : ' ') + '@').run()} />}
        {!edit && <><IconButton n="attach" label="Attach files" onClick={() => picker.current?.click()} /><IconButton n="mic" label="Voice message" onClick={() => setRec(true)} />{!thread && !slim && <IconButton n="poll" label="Poll" className="facts" onClick={() => openModal(<PollDialog conv={conv} />)} />}</>}
        <input ref={picker} type="file" multiple hidden onChange={e => { add([...(e.target.files ?? [])]); e.target.value = '' }} />
        {!slim && <span className="grow" />}
        {edit ? <div className="row g8"><button className="btn" onClick={done}>Cancel</button><button className="btn gold" onClick={() => sendRef.current()}>Save</button></div> :
          <div className="send"><button {...tip(sending ? 'Finishing the files' : 'Send', enterSends.current ? 'Enter' : combo('Ctrl Enter'))} disabled={!can || sending} onClick={() => sendRef.current()}><Icon n="send" /></button><button {...tip('Send later')} disabled={!can || sending} onClick={e => laterMenu(e.currentTarget)}><Icon n="chevron-down" s={14} /></button></div>}
      </div>
    </div>}
    {thread && !edit && <label className="row g8 small muted" style={{ marginTop: 8, cursor: 'pointer', width: 'fit-content' }}><input type="checkbox" checked={also} onChange={e => setAlso(e.target.checked)} />Also send to {c?.kind === 'dm' ? 'the conversation' : c?.name}</label>}
    {pop && <Popup pop={pop} set={setPop} />}
  </div>
}

function LinkDialog({ v, run }: { v: string; run: (v: string) => void }) {
  const [x, set] = useState(v)
  const ok = () => { const u = x.trim(); closeModal(); run(u && !/^(https?:|mailto:)/i.test(u) ? 'https://' + u : u) }
  return <Dialog title="Link" foot={<>{v && <button className="btn danger" onClick={() => { closeModal(); run('') }}>Remove link</button>}<button className="btn gold" onClick={ok}>Save</button></>}><Field label="Web address"><input autoFocus value={x} onChange={e => set(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') ok() }} placeholder="https://" /></Field></Dialog>
}

function Recorder({ cancel, done }: { cancel: () => void; done: (f: File, secs: number, wave: number[]) => void }) {
  const [secs, setSecs] = useState(0), [bars, setBars] = useState<number[]>([])
  const r = useRef<{ rec: MediaRecorder; stream: MediaStream; ctx: AudioContext; keep: boolean; at: number; loud: number[] } | null>(null)
  useEffect(() => {
    let gone = false, timer = 0
    void (async () => {
      let stream: MediaStream
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } }) } catch { toast('Muster could not use the microphone. Check its permission.', { bad: true }); return cancel() }
      if (gone) return stream.getTracks().forEach(t => t.stop())
      const ctx = new AudioContext(), an = ctx.createAnalyser(), buf = new Uint8Array(an.fftSize = 512), out: Blob[] = [], rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32_000 })
      ctx.createMediaStreamSource(stream).connect(an)
      const s = r.current = { rec, stream, ctx, keep: false, at: Date.now(), loud: [] as number[] }
      rec.ondataavailable = e => out.push(e.data)
      rec.onstop = () => {
        const len = (Date.now() - s.at) / 1000
        stream.getTracks().forEach(t => t.stop()); void ctx.close()
        if (!s.keep) return
        const n = 40, top = Math.max(1, ...s.loud), wave = Array.from({ length: n }, (_, i) => { const p = s.loud.slice(Math.floor(i * s.loud.length / n), Math.max(Math.floor(i * s.loud.length / n) + 1, Math.floor((i + 1) * s.loud.length / n))); return Math.round(Math.max(...p, 0) / top * 100) })
        done(new File(out, 'Voice message.webm', { type: 'audio/webm' }), len, wave)
      }
      rec.start(1000)
      timer = window.setInterval(() => {
        an.getByteTimeDomainData(buf)
        s.loud.push(Math.max(...buf.map(x => Math.abs(x - 128))))
        setBars(s.loud.slice(-60)); setSecs((Date.now() - s.at) / 1000)
        if (Date.now() - s.at > 600_000) stop(true)
      }, 90)
    })()
    return () => { gone = true; clearInterval(timer); if (r.current?.rec.state === 'recording') r.current.rec.stop() }
  }, [])
  const stop = (keep: boolean) => { if (!r.current) return; r.current.keep = keep; r.current.rec.stop(); if (!keep) cancel() }
  return <div className="comp focus"><div className="row g12" style={{ padding: 10 }}><button className="btn" onClick={() => stop(false)}><Icon n="trash" />Delete</button><div className="row g2 grow" style={{ height: 30, overflow: 'hidden', justifyContent: 'flex-end' }}>{bars.map((b, i) => <i key={i} style={{ width: 3, height: Math.max(2, b / 128 * 60), maxHeight: 30, background: 'var(--text)', flex: 'none' }} />)}</div><span className="meta">{length(secs)}</span><button className="btn gold" autoFocus onClick={() => stop(true)}><Icon n="send" />Send</button></div></div>
}

/** The line under the box: who will get this now, who later, and who is typing. */
export function Hint({ c, thread }: { c: Channel; thread?: string }) {
  const t = useTeam()
  useTick(30_000)
  const typers = useLive('typers', { conv: c.id, thread }, ['typing:' + c.id + (thread ? '/' + thread : '')]) ?? []
  if (typers.length) return <div className="hint" role="status"><Faces2 ids={typers} t={t} />{typers.length > 3 ? 'Several people are typing' : `${list(typers.map(t.name))} ${typers.length > 1 ? 'are' : 'is'} typing`}</div>
  if (thread) return null
  const others = t.others(c).filter(p => p.active && !p.bot), here = others.filter(p => p.online), gone = others.filter(p => !p.online), keeper = t.s.keepers.find(k => k.online)
  const online = !!here.length || !!keeper || t.s.people.some(p => p.online && p.id !== t.s.me)
  if (!others.length) return <div className="hint">Only you can read this for now.</div>
  if (!online) return <div className="hint">Nobody else is online. Read, search and write as usual. Messages send when someone connects.</div>
  const names = gone.length > 3 ? plural(gone.length, 'person', 'people') : list(gone.map(p => p.name.split(' ')[0]))
  if (c.kind === 'dm' && others.length === 1) {
    const p = others[0]
    if (p.online) return <div className="hint">{p.name} is {p.away ? 'away' : 'online'}{p.zone && p.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone ? `, ${new Intl.DateTimeFormat(navigator.language, { hour: '2-digit', minute: '2-digit', timeZone: p.zone }).format()} there` : ''}.</div>
    return <div className="hint">{p.name} is offline. {keeper ? `${keeper.name} will hold this until they are back.` : p.seen ? `Last here ${whenLong(p.seen)}. It sends when you are both online.` : 'It sends when you are both online.'}</div>
  }
  return <div className="hint">{gone.length ? <>{here.length + 1} of {others.length + 1} are online. {keeper ? `${keeper.name} will pass it to ${names}.` : `${names.replace(/^./, x => x.toUpperCase())} will get it from anyone here when back.`}</> : `Everyone is online.`}</div>
}
const Faces2 = ({ ids, t }: { ids: string[]; t: Team }) => <span className="faces">{ids.slice(0, 3).map(i => <Avatar key={i} p={t.people.get(i)} k="s" />)}</span>
