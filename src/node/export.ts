/** Writes everything this person can read to one zip: a JSON file per conversation, notes as text, and files. */
import type { Writable } from 'node:stream'
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate'
import type { Workspace } from '../core/workspace.ts'

export async function exportAll(w: Workspace, out: Writable): Promise<void> {
  let failed: Error | null = null
  const zip = new Zip((e, chunk, last) => { if (e) failed = e; else { out.write(chunk); if (last) out.end() } })
  const room = async () => { if (failed) throw failed; if (out.writableNeedDrain) await new Promise(r => out.once('drain', r)) }
  const put = async (name: string, s: string) => { const f = new ZipDeflate(name, { level: 6 }); zip.add(f); f.push(strToU8(s), true); await room() }
  const who = (id: string) => w.state.people.get(id)?.name ?? id
  const safe = (s: string) => s.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 100) || 'untitled'
  await put('workspace.json', JSON.stringify({ name: w.state.name, exported: new Date().toISOString(), people: [...w.state.people.values()].map(p => ({ id: p.id, name: p.name, title: p.title, role: p.role, active: p.active })) }, null, 2))
  for (const [conv, [s]] of w.convs) {
    const c = w.channels.get(s)
    if (!c || !w.personSees(w.myPerson, s)) continue
    const name = c.kind === 'dm' ? 'Direct messages/' + safe([...c.people].filter(p => p !== w.myPerson).map(who).join(', ') || 'Me') + ' ' + conv.slice(3, 9) : 'Channels/' + safe(c.name)
    const rows = w.db.all("SELECT * FROM messages WHERE conv=? AND deleted='' ORDER BY disp,n", conv)
    await put(name + '.json', JSON.stringify(rows.map(m => ({ id: m.id, at: new Date(m.at).toISOString(), from: m.as_name || who(m.person), text: m.text, thread: m.thread || undefined, files: JSON.parse(m.files).map((f: any) => f.name), ...JSON.parse(m.extra || '{}') })), null, 1))
    for (const n of w.db.all('SELECT title,text,id FROM notes WHERE conv=? AND deleted=0', conv)) await put(`Notes/${safe(n.title)} ${n.id.slice(0, 5)}.txt`, n.title + '\n\n' + n.text)
  }
  const seen = new Set<string>()
  for (const f of w.db.all('SELECT id,name FROM files WHERE have=2 GROUP BY id')) {
    let name = 'Files/' + safe(f.name)
    if (seen.has(name)) name = `Files/${f.id.slice(0, 6)} ${safe(f.name)}`
    seen.add(name)
    const e = new ZipPassThrough(name)
    zip.add(e)
    for await (const p of w.files.read(f.id)) { e.push(p); await room() }
    e.push(new Uint8Array(0), true)
    await room()
  }
  zip.end()
}
