/** Shared notes. Everyone edits the same document at once, and edits made offline merge by themselves. */
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import { Placeholder } from '@tiptap/extensions'
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import { useEffect, useRef, useState } from 'react'
import { act, api, go, goConv, list, onPush, openModal, show, toast, ui, useLive, useLiveOr, useUi, when, whenLong } from './lib.ts'
import { Avatar, Confirm, Empty, Icon, IconButton, menu, useTeam } from './kit.tsx'
import { SidePanel } from './conversation.tsx'
import { fromDoc, toDoc } from './text.ts'

const to64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
const from64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

/** All notes, or one channel's, with the open one beside the list. */
export function NotePage({ conv = '', id }: { conv?: string; id: string }) {
  const t = useTeam(), v = useLive('notes', { conv }, conv ? ['notes:' + conv, 'state'] : ['state', ...t.s.channels.map(c => 'notes:' + c.id)]), panel = useUi(u => u.panel)
  const [q, setQ] = useState('')
  const open = (n: string) => go(conv ? ['c', conv, 'notes', n] : ['notes', n])
  const make = async (c: string) => { const n = await act('createNote', { conv: c, title: 'Untitled' }); if (n) open(n) }
  const add = (el: Element) => (conv ? void make(conv) : menu({ el }, [{ title: 'Share it with' }, ...t.s.channels.filter(c => !c.archived && (c.joined || c.kind === 'dm')).sort((a, b) => b.last - a.last).slice(0, 14).map(c => ({ label: t.title(c), icon: c.kind === 'dm' ? 'user' : c.kind === 'private' ? 'lock' : 'hash', run: () => void make(c.id) }))]))
  const all = v?.filter(n => (n.title + n.excerpt).toLowerCase().includes(q.toLowerCase())) ?? [], cur = id || all[0]?.id
  return <><div className="row grow" style={{ alignItems: 'stretch', minHeight: 0, flex: 1 }}>
    <aside className="note-list"><header className="head" style={{ padding: '0 8px 0 14px', background: 'var(--bg)' }}>{conv ? <span className="label grow">In this channel</span> : <h3 className="grow">Notes</h3>}<IconButton n="plus" label="New note" big onClick={e => add(e.currentTarget)} /></header>
      {(v?.length ?? 0) > 5 && <div style={{ padding: 8 }}><input style={{ width: '100%', height: 32, fontSize: 13 }} value={q} placeholder="Find a note" aria-label="Find a note" onChange={e => setQ(e.target.value)} /></div>}
      <div className="scroll" style={{ flex: 1 }}>{all.map(n => <button key={n.id} className={'n ' + (cur === n.id ? 'on' : '')} onClick={() => open(n.id)}><Icon n="notes" /><span className="grow"><span className="label cut" style={{ display: 'block' }}>{n.title}</span><span className="small muted cut" style={{ display: 'block' }}>{conv ? n.excerpt || 'Empty' : t.title(t.channels.get(n.conv))}</span><span className="small faint">{t.name(n.editor).split(' ')[0]}, {when(n.edited)}</span></span></button>)}</div></aside>
    {cur ? <Note key={cur} id={cur} /> : <div className="view">{v && <Empty icon="notes" title="No notes yet"><p>Plans, checklists and minutes that everyone can edit at the same time. They work offline too.</p><button className="btn gold" onClick={e => add(e.currentTarget)}><Icon n="plus" />New note</button></Empty>}</div>}
  </div>{!conv && panel && <SidePanel />}</>
}

function Note({ id }: { id: string }) {
  const { v, err } = useLiveOr('note', { id }, [])
  if (err) return <div className="view"><Empty icon="notes" title="This note is gone"><p>{err}</p></Empty></div>
  return v ? <Open id={id} conv={v.conv} start={v.doc} title={v.title} /> : <div className="view" />
}

const SHADES = ['--av1', '--av2', '--av3', '--av5', '--av6', '--av7']
function Open({ id, conv, start, title }: { id: string; conv: string; start: string; title: string }) {
  const t = useTeam(), c = t.channels.get(conv), row = useLive('notes', { conv }, ['notes:' + conv])?.find(n => n.id === id)
  const [doc] = useState(() => { const d = new Y.Doc(); if (start) Y.applyUpdate(d, from64(start), 'remote'); return d })
  const [aw] = useState(() => new Awareness(doc)), [here, setHere] = useState<string[]>([]), [name, setName] = useState(title)
  const typing = useRef(false), who = useRef(new Map<string, number[]>())

  useEffect(() => {
    let buf: Uint8Array[] = [], timer = 0
    const flush = () => { clearTimeout(timer); timer = 0; if (buf.length) { const u = Y.mergeUpdates(buf); buf = []; void api('editNote', { id, u: to64(u) }).catch(e => toast(e.message, { bad: true })) } }
    // Typing is grouped into one saved change every half second or so.
    const up = (u: Uint8Array, origin: unknown) => { if (origin === 'remote') return; buf.push(u); if (!timer) timer = window.setTimeout(flush, 600) }
    doc.on('update', up)
    const cursors = ({ added, updated, removed }: any, origin: unknown) => {
      setHere([...new Set([...aw.getStates().entries()].filter(([k, s]) => k !== doc.clientID && s.user).map(([, s]) => s.user.id as string))])
      if (origin !== 'remote') void api('awareness', { id, u: to64(encodeAwarenessUpdate(aw, [...added, ...updated, ...removed])) }).catch(() => {})
    }
    aw.on('update', cursors)
    const off = onPush(m => {
      if (m.ws !== ui.ws || m.note !== id) return
      if (m.e === 'note') Y.applyUpdate(doc, from64(m.u), 'remote')
      if (m.e === 'awareness') { try { applyAwarenessUpdate(aw, from64(m.u), 'remote'); who.current.set(m.dev, []) } catch { /* from a newer version */ } }
    })
    // Anything saved between reading the note and listening for changes.
    void api('note', { id }).then(n => { if (n.doc) Y.applyUpdate(doc, from64(n.doc), 'remote') }).catch(() => {})
    const bye = () => { flush(); removeAwarenessStates(aw, [doc.clientID], 'local') }
    window.addEventListener('pagehide', bye)
    return () => { bye(); window.removeEventListener('pagehide', bye); off(); doc.off('update', up); aw.off('update', cursors); aw.destroy() }
  }, [doc])
  useEffect(() => { if (!typing.current && row) setName(row.title) }, [row?.title])

  const shade = getComputedStyle(document.documentElement).getPropertyValue(SHADES[t.me.tone % SHADES.length]).trim()
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ undoRedo: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }), TaskList, TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell, Image.configure({ allowBase64: true }), Placeholder.configure({ placeholder: 'Write something. Everyone in the channel can edit it.' }),
      Collaboration.configure({ document: doc }), CollaborationCaret.configure({ provider: { awareness: aw }, user: { name: t.me.name.split(' ')[0], color: shade, id: t.s.me } }),
    ],
    editorProps: {
      attributes: { 'aria-label': 'Note', spellcheck: 'true' },
      handlePaste: (_v, e) => { const f = [...(e.clipboardData?.files ?? [])].find(f => f.type.startsWith('image/')); if (f && !e.clipboardData?.getData('text/plain')) { void picture(f); return true } return false },
      handleClick: (_v, _p, e) => { const a = (e.target as Element).closest('a'); if (a && (e.ctrlKey || e.metaKey)) { window.open(a.href, '_blank', 'noopener'); return true } return false },
    },
  }, [doc])
  const ed = useRef<Editor | null>(null)
  ed.current = editor
  useEffect(() => {
    const text = sessionStorage.getItem('note:' + id)
    if (text && editor) { sessionStorage.removeItem('note:' + id); editor.commands.setContent(toDoc(text, t.names)) }
  }, [editor])
  /** Pictures live inside the note, made small enough to travel with it. */
  async function picture(f: File) {
    try {
      const b = await createImageBitmap(f)
      for (let side = 1400, q = .82; side > 200; side *= .75, q = .7) {
        const k = Math.min(1, side / Math.max(b.width, b.height)), cv = document.createElement('canvas')
        cv.width = b.width * k; cv.height = b.height * k
        cv.getContext('2d')!.drawImage(b, 0, 0, cv.width, cv.height)
        const src = cv.toDataURL('image/webp', q)
        if (src.length < 400_000) return void ed.current?.chain().focus().setImage({ src, alt: f.name }).run()
      }
    } catch { toast('That picture could not be opened.', { bad: true }) }
  }
  const st = useEditorState({ editor, selector: ({ editor: e }) => (e ? { h: [1, 2, 3].find(n => e.isActive('heading', { level: n })) ?? 0, bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), todo: e.isActive('taskList'), quote: e.isActive('blockquote'), pre: e.isActive('codeBlock'), table: e.isActive('table'), undo: e.can().undo?.() } : null) })
  const ch = () => editor!.chain().focus(), file = useRef<HTMLInputElement>(null)
  const F = (n: string, l: string, k: string, on: boolean | undefined, run: () => void) => <IconButton key={n} n={n} label={l} k={k} on={on} onMouseDown={e => e.preventDefault()} onClick={run} />
  const heads = ['Text', 'Large heading', 'Heading', 'Small heading']
  const post = async () => { if (!editor || !c) return; const text = `**${name}**\n${fromDoc(editor.getJSON())}`.slice(0, 39_000); if (await act('send', { conv, text })) toast('Posted a copy', { action: 'Go there', undo: () => goConv(conv) }) }
  const rename = () => { typing.current = false; if (name.trim() && name !== row?.title) void act('renameNote', { id, title: name.trim() }); else if (!name.trim()) setName(row?.title ?? title) }
  const names = here.map(t.name)
  return <div className="view">
    <div className="row g2" style={{ height: 48, borderBottom: '1px solid var(--border)', padding: '0 12px', flex: 'none' }}>
      <button className="btn quiet" style={{ padding: '0 8px', width: 128, justifyContent: 'space-between' }} onClick={e => menu({ el: e.currentTarget }, heads.map((l, n) => ({ label: l, on: st?.h === n, run: () => (n ? ch().setHeading({ level: n as 1 }).run() : ch().setParagraph().run()) })))}>{heads[st?.h ?? 0]}<Icon n="chevron-down" s={12} /></button>
      {editor && st && <>{F('bold', 'Bold', 'Ctrl B', st.bold, () => ch().toggleBold().run())}{F('italic', 'Italic', 'Ctrl I', st.italic, () => ch().toggleItalic().run())}{F('strike', 'Strike through', 'Ctrl Shift S', st.strike, () => ch().toggleStrike().run())}{F('list', 'List', 'Ctrl Shift 8', st.ul, () => ch().toggleBulletList().run())}{F('list-number', 'Numbered list', 'Ctrl Shift 7', st.ol, () => ch().toggleOrderedList().run())}{F('checklist', 'Checklist', 'Ctrl Shift 9', st.todo, () => ch().toggleTaskList().run())}{F('quote', 'Quote', 'Ctrl Shift B', st.quote, () => ch().toggleBlockquote().run())}{F('code-block', 'Code block', 'Ctrl Alt C', st.pre, () => ch().toggleCodeBlock().run())}{F('image', 'Picture', '', false, () => file.current?.click())}
        <IconButton n="grid" label="Table" on={st.table} onClick={e => (st.table ? menu({ el: e.currentTarget }, [{ label: 'Add a row', icon: 'plus', run: () => ch().addRowAfter().run() }, { label: 'Add a column', icon: 'plus', run: () => ch().addColumnAfter().run() }, { label: 'Delete row', icon: 'minus', run: () => ch().deleteRow().run() }, { label: 'Delete column', icon: 'minus', run: () => ch().deleteColumn().run() }, { label: 'Delete table', icon: 'trash', bad: true, run: () => ch().deleteTable().run() }]) : ch().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())} />{F('undo', 'Undo my change', 'Ctrl Z', false, () => ch().undo().run())}</>}
      <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void picture(f); e.target.value = '' }} />
      <span className="grow" />
      <span className="faces" style={{ marginRight: 8 }}>{here.slice(0, 4).map(p => <button key={p} data-tip={t.name(p) + ' is here'} onClick={() => show({ k: 'person', id: p })}><Avatar p={t.people.get(p)} k="m" /></button>)}</span>
      <button className="btn gold" onClick={post}><Icon n="send" />Post{c?.kind === 'dm' ? '' : ' to channel'}</button>
      <IconButton n="more" label="More" big onClick={e => menu({ el: e.currentTarget, end: true }, [{ label: 'Copy as text', icon: 'copy', run: () => { void navigator.clipboard.writeText(name + '\n\n' + fromDoc(editor!.getJSON())); toast('Copied') } }, { label: 'Go to ' + t.title(c), icon: 'hash', run: () => goConv(conv) }, '-', { label: 'Delete note', icon: 'trash', bad: true, off: row?.by !== t.s.me && t.me.role !== 'owner' && t.me.role !== 'admin', run: () => openModal(<Confirm bad title="Delete this note?" yes="Delete" text="It disappears for everyone as their devices hear about it." run={async () => { await act('deleteNote', { id }); go(ui.route[0] === 'c' ? ['c', conv, 'notes'] : ['notes']) }} />) }])} />
    </div>
    <div className="scroll" style={{ flex: 1 }} onClick={e => { if (e.target === e.currentTarget) editor?.commands.focus('end') }}><div className="paper">
      <textarea className="title" rows={1} value={name} maxLength={200} aria-label="Title" onFocus={e => { typing.current = true; if (name === 'Untitled') e.target.select() }} onChange={e => setName(e.target.value.replace(/\n/g, ''))} onBlur={rename} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); rename(); editor?.commands.focus('start') } }} />
      <div className="small muted" style={{ margin: '10px 0 22px' }}>{names.length ? `${list(names)} ${names.length > 1 ? 'are' : 'is'} here now. ` : ''}{row ? `Last edited by ${row.editor === t.s.me ? 'you' : t.name(row.editor)} ${whenLong(row.edited)}.` : ''}</div>
      <EditorContent editor={editor} />
    </div></div>
  </div>
}
