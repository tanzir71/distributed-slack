/** The first look at a file: a small picture made on the sender's device, carried inside the message. */

const SIDE = 720
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c }
const png = (c: HTMLCanvasElement) => new Promise<Blob | null>(ok => c.toBlob(ok, 'image/png'))

/** The first page of a PDF. The reader is only loaded when someone sends one. */
async function page(file: Blob): Promise<Blob | null> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  const task = lib.getDocument({ data: await file.arrayBuffer(), enableXfa: false, stopAtErrors: false })
  try {
    const p = await (await task.promise).getPage(1), one = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: SIDE / Math.max(one.width, one.height) }), c = canvas(v.width, v.height)
    await p.render({ canvas: c, viewport: v, background: '#fff' }).promise
    return await png(c)
  } finally { void task.destroy() }
}

/** A sheet, or the first lines of a text. Always on white, like paper. */
async function words(file: File): Promise<Blob | null> {
  const lines = (await file.slice(0, 6000).text()).replace(/\r/g, '').split('\n').slice(0, 24)
  if (!lines.join('').trim()) return null
  const c = canvas(SIDE, 460), g = c.getContext('2d')!, sheet = /\.(csv|tsv)$/i.test(file.name), code = !sheet && !/\.(txt|md|log)$/i.test(file.name)
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  if (sheet) {
    const rows = lines.filter(l => l.trim()).map(l => l.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).slice(0, 6).map(x => x.replace(/^"|"$/g, ''))), n = Math.max(3, rows[0].length), w = (SIDE - 44) / n, h = 46
    g.fillStyle = '#eef1ef'; g.fillRect(0, 0, SIDE, h); g.fillRect(0, 0, 44, c.height)
    g.strokeStyle = '#d5dad7'; g.lineWidth = 1.5; g.beginPath()
    for (let i = 0; i <= n; i++) { g.moveTo(44 + i * w, 0); g.lineTo(44 + i * w, c.height) }
    for (let y = h; y < c.height; y += h) { g.moveTo(0, y); g.lineTo(SIDE, y) }
    g.stroke()
    g.textBaseline = 'middle'
    for (let y = 0; y * h < c.height; y++) {
      g.font = '500 17px "Schibsted Grotesk Variable", sans-serif'; g.fillStyle = '#606964'; g.textAlign = 'center'
      if (y) g.fillText(String(y), 22, y * h + h / 2 + 1)
      else for (let i = 0; i < n; i++) g.fillText('ABCDEF'[i], 44 + (i + .5) * w, h / 2 + 1)
      if (!y || !rows[y - 1]) continue
      g.font = `${y === 1 ? 700 : 400} 21px "Schibsted Grotesk Variable", sans-serif`; g.fillStyle = '#161a18'
      rows[y - 1].forEach((t, i) => { const num = y > 1 && /^-?[\d.,]+%?$/.test(t); g.textAlign = num ? 'right' : 'left'; g.save(); g.beginPath(); g.rect(44 + i * w, y * h, w, h); g.clip(); g.fillText(t, 44 + (num ? (i + 1) * w - 12 : i * w + 12), y * h + h / 2 + 1); g.restore() })
    }
  } else {
    g.textBaseline = 'top'; g.fillStyle = '#161a18'; g.font = code ? '19px "JetBrains Mono Variable", monospace' : '22px "Schibsted Grotesk Variable", sans-serif'
    lines.forEach((l, i) => g.fillText(l.replace(/\t/g, '  ').slice(0, 90), 36, 32 + i * (code ? 28 : 32)))
  }
  return png(c)
}

/** A frame from just after the start, since many videos open on black. */
async function frame(file: Blob): Promise<Blob | null> {
  const v = document.createElement('video'), url = URL.createObjectURL(file)
  try {
    v.muted = true; v.preload = 'auto'; v.src = url
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no })
    await new Promise(ok => { v.onseeked = ok; v.currentTime = Math.min(1, (v.duration || 0) / 4) })
    const k = SIDE / Math.max(v.videoWidth, v.videoHeight), c = canvas(v.videoWidth * k, v.videoHeight * k)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    return await png(c)
  } finally { URL.revokeObjectURL(url) }
}

export const isDoc = (n: string, mime: string) => mime === 'application/pdf' || /^text\//.test(mime) || /\.(pdf|csv|tsv|md|txt|json|ts|tsx|js|py|go|rs|c|h|cpp|java|sh|ya?ml|toml|css|html|sql|log)$/i.test(n)

/** A picture to shrink, or nothing. A preview that fails, or takes too long, must never stop a file from being sent. */
export async function firstLook(file: File): Promise<Blob | null> {
  const make = file.type.startsWith('image/') ? Promise.resolve(file) : file.type === 'application/pdf' ? page(file) : file.type.startsWith('video/') ? frame(file) : isDoc(file.name, file.type) ? words(file) : Promise.resolve(null)
  return Promise.race([make.catch(() => null), new Promise<null>(ok => setTimeout(ok, 8000, null))])
}
