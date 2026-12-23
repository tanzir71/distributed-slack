import '@fontsource-variable/schibsted-grotesk'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { openModal, openSpace, ui, useHub, useLive, useUi, toast } from './lib.ts'
import { Layers, restoreWidths, Safe, TeamProvider } from './kit.tsx'
import { openTag, Shell, useNotifications } from './shell.tsx'
import { warmUp } from './call.ts'
import { PickScreen } from './dialogs.tsx'
import { AddSpace, Joining, Start } from './start.tsx'

function App() {
  const h = useHub(), ws = useUi(u => u.ws), link = useUi(u => u.link)
  const [invite, setInvite] = useState('')
  useNotifications()
  useEffect(() => {
    if (!h || ui.ws) return
    const s = h.spaces.find(x => x.id === h.settings.last) ?? h.spaces[0]
    if (s) openSpace(s.id)
  }, [h])
  useEffect(() => window.shell?.onOpen(a => { if (a.tag) openTag(a.tag); if (a.link) { if (ui.ws) openModal(<AddSpace link={a.link} />); else setInvite(a.link) } }), [])
  useEffect(() => {
    if (!h) return
    const m = matchMedia('(prefers-color-scheme: dark)'), f = () => { document.documentElement.dataset.theme = h.settings.theme === 'system' ? (m.matches ? 'dark' : 'light') : h.settings.theme; document.documentElement.dataset.density = h.settings.density }
    f()
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [h?.settings.theme, h?.settings.density, !h])
  const bad = h?.spaces.length ? h.broken.length : 0
  useEffect(() => { if (bad) toast('Something on this computer did not open. Nothing was deleted.', { bad: true, action: 'Show', undo: () => openModal(<AddSpace />) }) }, [bad])
  useEffect(() => { const x = setTimeout(warmUp, 4000); return () => clearTimeout(x) }, [])
  useEffect(() => {
    if (!window.shell) return
    document.documentElement.classList.add('desk', window.shell.platform)
    window.shell.onScreens(list => new Promise(ok => openModal(<PickScreen list={list} done={ok} />)))
  }, [])
  if (!h) return link ? null : <div className="empty"><h2>Muster is not running</h2><p className="muted">Open it again. This page reconnects by itself.</p></div>
  const cur = h.spaces.find(s => s.id === ws)
  return <>{!h.spaces.length || (!cur && !ws) ? <Start key={invite} link={invite} /> : cur ? cur.mode === 'member' ? <Space key={ws} /> : <Joining key={ws} /> : null}{!cur && <Layers />}</>
}
function Space() {
  const s = useLive('summary', undefined, ['state', 'people', 'peers', 'unread', 'inbox', 'marks', 'drafts', 'hub', 'huddle:*'])
  if (!s || !s.people.some(p => p.id === s.me)) return null
  return <TeamProvider s={s}><Shell /><Layers /></TeamProvider>
}
restoreWidths()
createRoot(document.getElementById('app')!).render(<Safe><App /></Safe>)
