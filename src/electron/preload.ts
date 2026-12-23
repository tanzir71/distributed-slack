/** The only bridge between the page and the desktop. Small on purpose: no files, no processes, no raw channels. */
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('shell', {
  platform: process.platform,
  badge: (n: number) => ipcRenderer.send('badge', n),
  notify: (a: { title: string; body: string; tag: string; silent: boolean }) => ipcRenderer.send('notify', a),
  onOpen: (f: (a: { tag?: string; link?: string }) => void) => { ipcRenderer.on('open', (_e, a) => f(a)); ipcRenderer.send('ready') },
  onScreens: (f: (list: unknown[]) => Promise<string>) => { ipcRenderer.on('screens', (_e, n: number, list: unknown[]) => { void Promise.resolve(f(list)).then(v => ipcRenderer.send('screen', n, v), () => ipcRenderer.send('screen', n, '')) }) },
  startup: (on?: boolean) => ipcRenderer.invoke('startup', on),
  focused: () => ipcRenderer.invoke('focused'),
})
