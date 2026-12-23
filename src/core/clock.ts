/** Hybrid logical clock. Timestamps are strings that sort in order: 15 digits of ms, then a counter. */
export class Clock {
  ms = 0
  n = 0
  now: () => number
  constructor(now: () => number = Date.now) { this.now = now }

  tick(): string {
    const t = this.now()
    if (t > this.ms) { this.ms = t; this.n = 0 } else this.n++
    return stamp(this.ms, this.n)
  }

  /** Learn from another device's time. A clock more than five minutes ahead is not followed. */
  see(hlc: string) {
    const ms = hlcMs(hlc)
    if (ms > this.now() + 5 * 60_000) return
    const n = parseInt(hlc.slice(16), 36)
    if (ms > this.ms) { this.ms = ms; this.n = n } else if (ms === this.ms && n > this.n) this.n = n
  }
}

export const stamp = (ms: number, n: number): string => String(ms).padStart(15, '0') + '.' + n.toString(36).padStart(4, '0')
export const hlcMs = (hlc: string): number => Number(hlc.slice(0, 15))
export const validHlc = (h: unknown): h is string => typeof h === 'string' && /^\d{15}\.[0-9a-z]{4,8}$/.test(h)
