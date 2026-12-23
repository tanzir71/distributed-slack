/// <reference types="vite/client" />
declare module '*.css'
declare module '@fontsource-variable/schibsted-grotesk'
declare module '@fontsource-variable/jetbrains-mono'
interface ScreenSource { id: string; name: string; screen: boolean; pic: string; icon: string }
interface Window {
  /** Present when running inside the desktop app. */
  shell?: {
    platform: string
    badge(n: number): void
    notify(n: { title: string; body: string; tag: string; silent: boolean }): void
    onOpen(f: (a: { tag?: string; link?: string }) => void): void
    onScreens(f: (list: ScreenSource[]) => Promise<string>): void
    startup(on?: boolean): Promise<boolean>
    focused(): Promise<boolean>
  }
}
