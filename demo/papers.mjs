// The demo team's papers: drawing sheets and documents, printed to PDF, with the small pictures the app would make.
// Run `node demo/papers.mjs` after changing them. Everything in them is made up.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const out = join(import.meta.dirname, 'content'), W = 420, H = 297
mkdirSync(join(out, 'papers'), { recursive: true })

// --- drawing in millimetres --------------------------------------------------------------------------
const n = x => +x.toFixed(2)
const line = (x1, y1, x2, y2, w = .25, more = '') => `<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" stroke-width="${w}" ${more}/>`
const path = (d, w = .25, more = '') => `<path d="${d}" stroke-width="${w}" ${more}/>`
const rect = (x, y, w, h, s = .25, more = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" stroke-width="${s}" ${more}/>`
const circ = (x, y, r, s = .25, more = '') => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" stroke-width="${s}" ${more}/>`
const text = (x, y, s, size = 2.5, more = '') => `<text x="${n(x)}" y="${n(y)}" font-size="${size}" ${more}>${s}</text>`
const mid = 'text-anchor="middle"', end = 'text-anchor="end"', bold = 'font-weight="700"', dash = 'stroke-dasharray="3 1.2"', chain = 'stroke-dasharray="8 1.4 1.4 1.4"', solid = 'fill="#111" stroke="none"', grey = 'stroke="#8b8f8d"'
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
/** A dimension with slanted ticks, along x or y. */
const dimx = (x1, x2, y, s, from = y + 6) => line(x1, y, x2, y, .13) + [x1, x2].map(x => line(x, from, x, y - 1.5, .1) + line(x - 1, y + 1, x + 1, y - 1, .35)).join('') + text((x1 + x2) / 2, y - 1, s, 2.3, mid)
const dimy = (y1, y2, x, s, from = x + 6) => line(x, y1, x, y2, .13) + [y1, y2].map(y => line(from, y, x - 1.5, y, .1) + line(x - 1, y + 1, x + 1, y - 1, .35)).join('') + `<text transform="translate(${n(x - 1)} ${n((y1 + y2) / 2)}) rotate(-90)" font-size="2.3" ${mid}>${s}</text>`
const bubble = (x, y, s) => circ(x, y, 3.6, .25, 'fill="#fff"') + text(x, y + 1.1, s, 3.2, mid)
const note = (x, y, s, tx, ty) => path(`M${n(tx)} ${n(ty)}L${n(x > tx ? x - 5 : x + 5)} ${n(y - .8)}H${n(x > tx ? x - 1 : x + 1)}`, .13) + circ(tx, ty, .5, 0, solid) + s.split('\n').map((l, i) => text(x, y + i * 3.1, l, 2.4, x > tx ? '' : end)).join('')
const level = (x, y, s) => path(`M${x} ${y}l-1.6 -2.4h3.2z`, .2) + line(x - 1.6, y - 2.4, x + 14, y - 2.4, .13) + text(x + 2.4, y - 3.1, s, 2.3)
const title = (x, y, k, s, scale) => circ(x + 4, y - 1.4, 4, .35) + text(x + 4, y - .1, k, 3.6, mid + ' ' + bold) + text(x + 11, y - 1.6, s, 3.4, bold) + text(x + 11, y + 1.8, scale, 2.3)
const north = (x, y, a = 0) => `<g transform="translate(${x} ${y}) rotate(${a})">${circ(0, 0, 6, .25)}${path('M0 -8L2.6 5L0 3Z', .2, 'fill="#111"')}${path('M0 -8L-2.6 5L0 3Z', .2, 'fill="#fff"')}${text(0, -9.4, 'N', 3.2, mid + ' ' + bold)}</g>`
const bar = (x, y, mm, labels) => labels.slice(0, -1).map((_, i) => rect(x + i * mm, y, mm, 1.6, .2, i % 2 ? 'fill="#fff"' : 'fill="#111"')).join('') + labels.map((s, i) => text(x + i * mm, y + 4.6, s, 2.1, mid)).join('')

let clips = 0
/** Hatching drawn as lines inside a shape. `f` gives the marks for a box. */
const inside = (d, box, f) => `<clipPath id="k${++clips}"><path d="${d}"/></clipPath><g clip-path="url(#k${clips})">${f(...box)}</g>`
const slant = (step, w = .2, way = 1) => (x, y, bw, bh) => path(range(0, Math.ceil((bw + bh) / step)).map(i => way > 0 ? `M${n(x + i * step)} ${n(y)}L${n(x + i * step - bh)} ${n(y + bh)}` : `M${n(x + bw - i * step)} ${n(y)}L${n(x + bw - i * step + bh)} ${n(y + bh)}`).join(''), w)
const ground = (gap, stone = true) => (x, y, bw, bh) => { let d = '', k = 0; for (let j = 0; j < bh; j += gap) for (let i = 0; i < bw; i += gap) { const r = Math.abs(Math.sin(++k * 12.9898) * 43758.5453) % 1, q = Math.abs(Math.sin(k * 78.233) * 12543.123) % 1, a = n(x + i + r * gap), b = n(y + j + q * gap); d += stone && r > .72 ? `M${a} ${b}l1.1 .3l-.8 .8z` : `M${a} ${b}h.05` } return path(d, .22, 'stroke="#555"') }
const box = (x, y, w, h) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`
const plain = (x, y, w, h) => `<rect x="${n(x)}" y="${n(y)}" width="${w}" height="${h}" fill="#fff" stroke="none"/>`

function sheet({ no, name, scale, rev, revs, notes, by, status, key = '' }, body) {
  const x = 352, w = 58
  const cell = (y, h, k, v, size = 3) => line(x, y, x + w, y, .2) + text(x + 2, y + 3.4, k, 1.9, 'fill="#606964"') + text(x + 2, y + h - 2, v, size, size > 3.4 ? bold : '')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none" stroke="#111" stroke-linecap="square" font-family="Arial, Helvetica, sans-serif">
  <style>text{fill:#111;stroke:none}</style><rect width="${W}" height="${H}" fill="#fff" stroke="none"/>
  ${body}
  <rect x="${x}" y="10" width="${w}" height="${H - 20}" fill="#fff" stroke-width=".7"/>${rect(10, 10, W - 20, H - 20, .7)}
  ${text(x + 2, 15.4, 'NOTES', 2.4, bold)}${notes.map((l, i) => text(x + (l[0] === ' ' ? 5 : 2), 20 + i * 3.6, l.trim(), 2.15)).join('')}${key}
  ${line(x, 142, x + w, 142, .2)}${text(x + 2, 146.6, 'REVISIONS', 2.4, bold)}${revs.map((r, i) => r.map((s, j) => text(x + [2, 8][j], 151.4 + i * 4, s, 2.15)).join('') + line(x, 153 + i * 4, x + w, 153 + i * 4, .1)).join('')}
  ${line(x, 182, x + w, 182, .5)}${text(x + 2, 192, 'Tidewater Studio', 5.4, bold)}${text(x + 2, 196.6, 'Marine and timber structures', 2.4)}
  ${cell(201, 10, 'PROJECT', 'Pier 7 deck renewal')}${cell(211, 14, 'DRAWING', name, 4.4)}${cell(225, 10, 'SCALE AT A3', scale)}${cell(235, 10, 'STATUS', status)}${cell(245, 10, 'DRAWN AND CHECKED', by)}
  ${line(x, 255, x + w, 255, .5)}${text(x + 2, 259, 'DRAWING NO.', 1.9, 'fill="#606964"')}${text(x + 2, 273, no, 11, bold)}${line(x + 42, 255, x + 42, 287, .2)}${text(x + 44, 259, 'REV', 1.9, 'fill="#606964"')}${text(x + 50, 273, rev, 11, mid + ' ' + bold)}${line(x, 278, x + w, 278, .2)}${text(x + 2, 283.6, 'Sample drawing. Not for construction.', 2.2)}
  </svg>`
}

// --- A-102, the deck: a plan over a long elevation ---------------------------------------------------------------
function deck() {
  const x0 = 66, b = 31, xs = range(0, 8).map(i => x0 + i * b), yA = 84, yC = 124, top = yA - 6, bot = yC + 6, last = xs[8], L = last + 7
  let s = ''
  // water, then the quay
  s += rect(x0 - 7, 80 - 26, 352 - x0 + 7, 98, 0, 'fill="#d6e8e6" stroke="none"') + path(`M10 60H${x0 - 7}V152H10`, .7, 'fill="#ecebe5"') + inside(box(10, 60, x0 - 17, 92), [10, 60, x0 - 17, 92], ground(3.4)) + path(`M${x0 - 10} 60V152`, .2) + plain(16, 103.4, 28, 11) + text(30, 108, 'NORTH QUAY', 3.4, mid) + text(30, 112.4, 'existing, retained', 2.3, mid)
  for (const y of [72, 140]) s += circ(x0 - 13, y, 1.6, .35) + circ(x0 - 13, y, .8, .2)
  // boards on the deck, broken off to show the frame
  s += rect(x0 - 5, top + 3, L - x0 + 7, bot - top, 0, 'fill="#16343c" fill-opacity=".22" stroke="none"') + rect(x0 - 7, top, L - x0 + 7, bot - top, .8, 'fill="#edc78c"') + rect(xs[4] + 10, top, L - xs[4] - 10, bot - top, .8, 'fill="#f8ead2"')
  for (let x = x0 - 5.6; x < xs[4] + 10; x += 1.4) s += line(x, top, x, bot, .1, 'stroke="#b27f3d"')
  s += path(`M${xs[4] + 10} ${top - 3}V${top + 18}l-3 3 6 4 -3 3V${bot + 3}`, .25)
  for (const y of range(0, 6).map(i => top + 4 + i * 7.33)) s += line(xs[4] + 11, y, L, y, .13) + line(xs[4] + 11, y + .9, L, y + .9, .13)
  xs.forEach((x, i) => {
    s += line(x, 62, x, bot + 10, .1, chain) + bubble(x, 58, i + 1)
    s += line(x - 1.5, top, x - 1.5, bot, .2, i < 5 ? dash : '') + line(x + 1.5, top, x + 1.5, bot, .2, i < 5 ? dash : '')
    for (const y of [yA, 104, yC]) s += circ(x, y, 2.1, .3, i > 4 ? 'fill="#fff"' : dash) + line(x - 2.8, y, x + 2.8, y, .1) + line(x, y - 2.8, x, y + 2.8, .1)
  })
  ;[['A', yA], ['B', 104], ['C', yC]].forEach(([k, y]) => { s += line(x0 - 6, y, L + 5, y, .1, chain) + bubble(L + 9, y, k) })
  for (let x = x0 - 4; x <= L; x += 5.2) s += rect(x - .5, top - .5, 1, 1, .2, 'fill="#111"') + rect(x - .5, bot - .5, 1, 1, .2, 'fill="#111"')
  // the crane in bay 6
  const cx = (xs[5] + xs[6]) / 2, cy = 104
  s += circ(cx, cy, 34, .25, dash) + `<g transform="translate(${n(cx)} ${cy}) rotate(-28)">${rect(-8, -5.5, 16, 2.6, .3, 'fill="#fff"')}${rect(-8, 2.9, 16, 2.6, .3, 'fill="#fff"')}${rect(-6, -3.4, 11, 6.8, .4, 'fill="#fff"')}${circ(0, 0, 2.2, .25)}${path('M2 -1.1L33 -.5V.5L2 1.1', .3, 'fill="#fff"')}${range(1, 9).map(i => line(2 + i * 3.1, -1, 3.6 + i * 3.1, .9, .13)).join('')}</g>`
  s += note(xs[6] + 6, 146, 'Crane moved to bay 6\nR 9.0 m, 35 t mobile', cx + 20, cy + 27.5) + note(108, 50, 'Ekki boards 190 x 50, 10 gap,\ntwo screws at each joist', xs[1] + 8, top + 8) + note(x0 + 60, 146, 'Pile C5: extend by 1.0 m', xs[4], yC + 1.6)
  xs.slice(0, -1).forEach((x, i) => { s += dimx(x, xs[i + 1], 71, '8 000', 74) })
  s += dimx(xs[0], last, 66.5, '64 000', 69) + dimy(yA, 104, x0 - 3, '5 000', x0 - 1) + dimy(104, yC, x0 - 3, '5 000', x0 - 1)
  s += title(14, 164, '1', 'Deck plan', '1 : 250') + north(330, 30, 32) + bar(80, 161, 12.4, ['0', '3.2', '6.4', '9.6', '12.8 m'])
  // elevation on grid C
  const d = 196
  s += path(`M10 ${d}H${x0 - 7}V268`, .7) + inside(box(10, d, x0 - 17, 72), [10, d, x0 - 17, 72], slant(2.6)) + rect(x0 - 7, d, L - x0 + 7, 1.6, .45, 'fill="#111"') + rect(x0 - 7, d + 1.6, L - x0 + 7, 2.4, .25, 'fill="#fff"')
  for (let x = x0 - 4; x <= L; x += 5.2) s += line(x, d, x, d - 4.6, .25)
  s += line(x0 - 4, d - 4.6, L, d - 4.6, .35) + line(x0 - 4, d - 2.4, L, d - 2.4, .13)
  const bed = x => 238 + (x - x0) * .05 + Math.sin(x / 19) * 1.7
  const floor = range(0, 60).map(i => x0 - 7 + i * 4.8).filter(x => x < 352).concat(352).map(x => `${n(x)} ${n(bed(x))}`).join('L')
  s += path(`M${x0 - 7} 210L${floor}V210Z`, 0, 'fill="#d6e8e6" stroke="none"') + path(`M${x0 - 7} 276L${floor}V276Z`, 0, 'fill="#ece2c9" stroke="none"')
  xs.forEach((x, i) => { const toe = 262 + (i === 4 ? 6 : 0) + i * .9; s += rect(x - 3, d + 4, 6, 2.6, .3, 'fill="#fff"') + path(`M${x - 1.5} ${d + 6.6}V${toe}L${x} ${toe + 2.6}L${x + 1.5} ${toe}V${d + 6.6}`, .35, 'fill="#fff"') + line(x, d - 8, x, toe + 5, .1, chain) + (i % 2 || i === 8 ? '' : path(`M${x + 1.5} ${d + 8}L${Math.min(L, x + b - 1.5)} ${d + 24}`, .18)) })
  const pts = range(0, 60).map(i => x0 - 7 + i * 4.8).filter(x => x < 352).concat(352)
  s += path('M' + pts.map(x => `${n(x)} ${n(bed(x))}`).join('L'), .5) + pts.filter((_, i) => i % 2).map(x => path(`M${n(x)} ${n(bed(x))}l-2 2.4M${n(x + 1.6)} ${n(bed(x + 1.6))}l-2 2.4`, .13)).join('')
  s += line(x0 - 7, 210, 344, 210, .2, dash) + line(x0 - 7, 226, 344, 226, .2, dash) + level(326, 210, 'MHWS +4.6') + level(326, 226, 'MLWS +0.4')
  s += title(14, 281, '2', 'Elevation on grid C', '1 : 250') + dimy(d, 226, x0 - 12, '7 500', x0 - 8)
  return sheet({ no: 'A-102', name: 'Deck plan', scale: '1 : 250', rev: 'C', by: 'IC / PN', status: 'For comment', notes: ['1. Levels in metres above chart datum.', '2. Dimensions in millimetres.', '3. Read with pile schedule S-201.', '4. Boards from certified stock only.', '5. No load on bays 1 to 5 while the', '    boards are open.', '6. Lifting stops above 9 m/s wind.', '7. Survey benchmark BM 4.212 on the', '    north quay bollard.'], revs: [['C', 'Crane to bay 6'], ['B', 'Pile C5 longer'], ['A', 'First issue']] }, s)
}

// --- A-101, the site -----------------------------------------------------------------------------------------------
// Drawn in solid tones, because it is mostly seen small. Everything is set out from the root of the pier: x runs out to
// sea and y along the shore, turned to agree with the north arrow on A-102.
function site() {
  const turn = 32, ox = 128, oy = 156, c = Math.cos(turn * Math.PI / 180), k = Math.sin(turn * Math.PI / 180)
  const at = (x, y) => [ox + x * c + y * k, oy - x * k + y * c]
  const fill = (f, stroke = '') => `fill="${f}" ` + (stroke ? `stroke="${stroke}"` : 'stroke="none"')
  const shade = (d, by = 1) => `<path d="${d}" fill="#16343c" fill-opacity=".3" stroke="none" transform="translate(${.4 * by} ${4 * by})"/>`
  const ink = '#1d2a2e', red = '#cf3a24', white = 'style="fill:#fff"'
  // the shore is a straight wall by the quay, with a beach on either side
  const shore = y => y < -74 ? 15 * (1 - Math.cos((y + 74) / 25)) * .8 : y > 78 ? 11 * (1 - Math.cos((y - 78) / 19)) : 0
  const edge = (off, w = 0, f = shore) => range(-84, 100).map(i => { const y = i * 3; return `${n(f(y) * Math.max(0, 1 - off / 170) + off + w * Math.sin(y / 27 + off) + w * .5 * Math.sin(y / 11 + off * 2))} ${y}` })
  const sea = (off, w, f, line = '#6b9fa9') => path(`M${edge(off, w).join('L')}L460 300L460 -252Z`, .18, fill(f, line))
  let g = `<rect x="-260" y="-260" width="700" height="520" ${fill('#ece7da')}/>` + path(`M${edge(-9, 1.5).join('L')}L460 300L460 -252Z`, .2, fill('#e6d5ae'))
  g += sea(0, 0, '#d6e8e6', ink) + sea(24, 3, '#bfdbdb') + sea(54, 5, '#a3cace') + sea(92, 7, '#86b8bf') + sea(140, 9, '#6ba5af') + sea(196, 10, '#548f9b')
  // paving behind the wall, the roads, the green
  g += rect(-50, -74, 50, 152, .2, fill('#dedcd3', '#a9a89f'))
  const road = '#fbfaf6'
  g += rect(-63, -210, 13, 420, .25, fill(road, '#a9a89f')) + rect(-200, 16, 138, 10, .25, fill(road, '#a9a89f')) + rect(-117, -210, 9, 420, .25, fill(road, '#a9a89f')) + rect(-62.6, 16.2, 1, 9.6, 0, fill(road)) + rect(-116.8, 16.2, 8.6, 9.6, 0, fill(road))
  g += path('M-56.5 -200V200', .35, 'stroke="#b9b7ac" stroke-dasharray="5 4"') + rect(-105, -16, 38, 28, .2, fill('#c9d6b4', '#9fb286'))
  // roofs, lit from the north-west
  const roof = (x, y, w, h, tone = 0) => { const [a, b] = [['#5a6669', '#465154'], ['#a5574a', '#8a4539']][tone], long = h > w, m = Math.min(w, h) / 2, d = box(x, y, w, h)
    return shade(d) + path(d, .35, fill(a, ink)) + path(long ? `M${x} ${y + h}V${y}L${x + m} ${y + m}V${y + h - m}Z` : `M${x} ${y + h}H${x + w}L${x + w - m} ${y + m}H${x + m}Z`, .15, fill(b, ink)) + path(long ? `M${x + w} ${y}L${x + m} ${y + m}M${x + w} ${y + h}L${x + m} ${y + h - m}` : `M${x} ${y}L${x + m} ${y + m}M${x + w} ${y}L${x + w - m} ${y + m}`, .15, `stroke="${ink}"`) }
  g += roof(-43, -128, 24, 46, 1) + roof(-42, 54, 26, 20) + roof(-40, 108, 20, 28, 1)
  for (const [x, y, w, h, t] of [[-92, -104, 24, 34], [-92, -64, 24, 40], [-93, 32, 25, 42, 1], [-92, 80, 24, 28], [-92, 114, 24, 34], [-146, -58, 24, 34], [-146, -18, 24, 28], [-146, 32, 24, 30], [-146, 68, 24, 38], [-190, 32, 32, 22]]) g += roof(x, y, w, h, t)
  // slipway, trees, cars
  g += path('M-18 84H20V98H-18Z', .3, fill('#cfcdc4', ink)) + path(range(0, 8).map(i => `M${-14 + i * 4} 84V98`).join(''), .15, 'stroke="#85877f"')
  const tree = (x, y, r) => `<circle cx="${n(x + .3 * r / 3)}" cy="${n(y + r * .7)}" r="${r}" fill="#16343c" fill-opacity=".25" stroke="none"/>` + circ(x, y, r, .2, fill('#86a26b', '#5f7c48')) + circ(x - r * .22, y - r * .28, r * .5, 0, fill('#a4bc88'))
  for (const [x, y, r] of [[-99, -10, 3.6], [-90, -9, 4.2], [-81, -10.5, 3.4], [-73, -9, 3.8], [-99, 4, 4.2], [-88, 6, 3.4], [-75, 5.5, 4], [-14, -92, 3.6], [-15, -103, 4.2], [-13, -114, 3.4], [-12, -140, 4.2], [-22, -146, 3.6], [-34, -144, 4.4], [-13, 112, 3.4], [-12, 122, 3.9], [-46, 92, 3.4], [-37, 93, 3.9], [-28, 91.5, 3.3], [-101, -52, 3.6], [-101, -40, 4], [-101, -78, 3.4], [-101, 44, 3.6], [-101, 60, 4.1], [-101, 94, 3.7]]) g += tree(x, y, r)
  for (const [x, y, t] of [[-59.6, -92, '#fff'], [-53.4, -38, '#5a6669'], [-59.6, 62, '#5a6669'], [-53.4, 118, '#fff'], [-59.6, 132, '#a5574a']]) g += rect(x - 1.5, y, 3, 7, .2, `fill="${t}" stroke="${ink}" rx="1"`)
  // the quay
  const quay = box(-36, -42, 46, 84)
  g += shade(quay) + path(quay, .8, fill('#f2f0ea', ink)) + path('M7 -42V42', .25, 'stroke="#85877f"') + path(range(0, 9).map(i => `M10 ${-38 + i * 8.4}h1.8`).join(''), 1.1, `stroke="${ink}"`) + range(0, 5).map(i => circ(3.6, -35 + i * 14, 1.1, .35, fill('#fff', ink))).join('') + roof(-32, -37, 14, 18)
  // the pier: piles, shadow, boards, a heavier line at every pair of piles
  const deck = box(10, -13, 142, 26), bay = i => 14 + i * 16.6
  g += shade(deck, 1.5) + path(deck, .9, fill('#e2ae66', ink)) + path(range(1, 88).map(i => `M${n(10 + i * 1.6)} -13V13`).join(''), .12, 'stroke="#b27f3d"') + path(range(0, 8).map(i => `M${n(bay(i))} -13V13`).join(''), .4, 'stroke="#7d5420"') + range(0, 8).map(i => [-14, 14].map(y => circ(bay(i), y, 1.5, .3, fill('#6b4a22', ink))).join('')).join('')
  // boats: one working alongside, the rest on a pontoon
  const boat = (x, y, l, w, a, f = '#fff') => { const d = `M0 ${-w / 2}H${n(l * .62)}Q${n(l * .9)} ${n(-w * .45)} ${l} 0Q${n(l * .9)} ${n(w * .45)} ${n(l * .62)} ${w / 2}H0Q${n(-l * .04)} 0 0 ${-w / 2}Z`; return `<g transform="translate(${x} ${y}) rotate(${a})">${shade(d, .5)}${path(d, .4, fill(f, ink))}${rect(l * .16, -w * .27, l * .3, w * .54, .25, fill('#5a6669', ink))}</g>` }
  g += boat(94, 23, 34, 10, 0, '#cf3a24') + rect(8, 118, 80, 4, .35, fill('#d9b78a', ink))
  range(0, 5).forEach(i => { g += boat(22 + i * 12, 117, 16, 5.4, -90, i % 3 === 1 ? '#f2d9a6' : '#fff') + (i === 2 ? '' : boat(22 + i * 12, 123, 16, 5.4, 90, i === 4 ? '#f2d9a6' : '#fff')) })
  g += boat(212, 40, 42, 12.5, 134)
  // what this job is: the red line, the crane and its reach, the way in
  g += path('M-40 -48H16V-20H158V20H16V48H-40Z', 1.1, `stroke="${red}" stroke-linejoin="miter"`)
  const cx = bay(4) + 8.3
  g += circ(cx, 0, 18, .55, fill('#fff', ink) + ' fill-opacity=".26" stroke-dasharray="3 1.8"') + `<g transform="translate(${n(cx)} 0) rotate(-38)">${rect(-6, -4.4, 11, 8.8, .4, fill('#f0b429', ink))}${rect(-1, -1.3, 18, 2.6, .35, fill('#f0b429', ink))}${circ(0, 0, 2.3, .35, fill('#fff', ink))}</g>`
  g += path('M-61 32H-46', 2.2, `stroke="${red}" stroke-linecap="butt"`) + path('M-47 27.6L-39.4 32L-47 36.4Z', 0, fill(red))
  g += `<text transform="translate(-54.9 -76) rotate(90)" font-size="4.4" style="fill:#6b6a62">Harbour Road</text>`
  // words stay level
  const word = (x, y, s, size, more = '') => text(...at(x, y), s, size, `${mid} ${more}`), deep = 'style="fill:#17424c"'
  let s = `<g transform="translate(${ox} ${oy}) rotate(${-turn})">${g}</g>`
  s += text(292, 176, 'TIDAL', 10, `${mid} ${bold} letter-spacing="2.6" style="fill:#fff"`) + text(292, 188, 'BASIN', 10, `${mid} ${bold} letter-spacing="2.6" style="fill:#fff"`)
  for (const [x, y, t] of [[36, -62, '1.8'], [36, 72, '2.1'], [74, -74, '3.6'], [70, 60, '3.4'], [116, -50, '5.2'], [112, 62, '5.0'], [166, -28, '6.7'], [172, 60, '6.9']]) s += word(x, y, t, 4, deep)
  const tag = (p, t) => circ(...p, 5, .7, `fill="${ink}" stroke="#fff"`) + text(p[0], p[1] + 2.05, t, 5.8, `${mid} ${bold} ${white}`)
  s += tag(at(136, 0), '1') + tag(at(cx, -26), '2') + tag(at(-7, 24), '3') + tag(at(-54, 44), '4') + tag(at(110, 34), '5') + tag(at(-31, -105), '6') + tag(at(-29, 64), '7')
  s = inside(box(10, 10, 342, 277), [], () => s)
  s += rect(10, 268, 114, 19, .35, 'fill="#fff"') + title(16, 279, '1', 'Site plan', '1 : 500') + bar(62, 275.6, 15, ['0', '7.5', '15', '22.5 m']) + `<circle cx="334" cy="30" r="13.5" fill="#fff" stroke="none"/>` + north(334, 32.4)
  const list = ['Pier 7, deck renewed', 'Crane in bay 5, R 9.0 m', 'North quay, bollard BM 4.212', 'Site access', 'Work boat mooring', 'Fish market', 'Boathouse']
  const key = text(354, 54, 'KEY', 2.4, bold) + list.map((l, i) => circ(357, 60 + i * 7, 2.5, 0, `fill="${ink}" stroke="none"`) + text(357, 61 + i * 7, i + 1, 2.9, `${mid} ${bold} ${white}`) + text(361.6, 61 + i * 7, l, 2.7)).join('') + path('M354.6 110h5', 1.1, `stroke="${red}"`) + text(361.6, 111, 'Site boundary', 2.7) + text(354, 119, '2.1', 2.7, deep) + text(361.6, 119, 'Depth in metres', 2.7)
  return sheet({ no: 'A-101', name: 'Site plan', scale: '1 : 500', rev: 'A', by: 'IC / PN', status: 'Issued', key, notes: ['1. Levels in metres above chart datum.', '2. Depths from the harbour survey.', '3. Access through the fish market', '    gate, before 07:00 or after 11:00.', '4. No parking on the slipway.', '5. Keep the fairway clear at all times.'], revs: [['A', 'First issue']] }, s)
}

// --- A-104, the stair -------------------------------------------------------------------------------------------------
function stair() {
  const k = 1 / 25, r = 171 * k, g = 280 * k, R = 1000 * k, x0 = 104, y0 = 172, N = 14, tx = x0 + (N - 1) * g, ty = y0 - N * r
  let s = ''
  s += inside(box(20, y0, x0 + 14, 8), [20, y0, x0 + 14, 8], slant(2.4)) + rect(20, y0, x0 + 14, 8, .6) + inside(box(20, y0 + 8, x0 + 14, 9), [20, y0 + 8, x0 + 14, 9], ground(2.6))
  s += inside(box(tx, ty, 340 - tx, 6) + box(tx + 6, ty + 6, 9, y0 - ty + 2), [tx, ty, 100, y0 - ty + 10], slant(1.5, .16, -1)) + path(`M${tx} ${ty}H340V${ty + 6}H${tx + 15}V${y0 + 8}H${tx + 6}V${ty + 6}H${tx}Z`, .6)
  s += path(`M${x0 - 4} ${y0}L${tx - 1} ${ty + 8}V${ty + 20}L${x0 + 15} ${y0}Z`, .35, 'fill="#fff"')
  for (let i = 0; i < N - 1; i++) { const x = x0 + i * g, y = y0 - (i + 1) * r; s += plain(x - 1, y, g + 1, 1.8) + inside(box(x - 1, y, g + 1, 1.8), [x - 1, y, g + 1, 1.8], slant(1, .14)) + rect(x - 1, y, g + 1, 1.8, .45) + line(x, y + 1.8, x, y + r, .13) + text(x + g / 2 + 2.4, y - 1, i + 1, 1.9, mid) + (i % 2 ? '' : line(x + g / 2, y, x + g / 2, y - R, .3)) }
  s += path(`M${x0 + g / 2 - 4} ${y0 - r - R + 2.4}L${tx - g / 2} ${ty + r - R}L${tx + 7} ${ty - R}H334V${ty}`, .9) + path(`M${x0 + g / 2} ${y0 - r - R / 2}L${tx - g / 2} ${ty + r - R / 2}L${tx + 7} ${ty - R / 2}H334`, .3) + range(0, 6).map(i => line(tx + 10 + i * 12, ty, tx + 10 + i * 12, ty - R, .3)).join('')
  s += dimx(x0, tx, y0 + 26, '13 goings of 280 = 3 640', y0 + 19) + dimy(ty, y0, 60, '14 risers of 171 = 2 394', 92) + dimy(ty - R, ty, 344, '1 000', 336)
  s += note(126, 70, 'Oak handrail, 48 round', x0 + 6 * g, y0 - 6.5 * r - R) + note(276, 130, 'Stringer PFC 200 x 90,\nhot dip galvanised', tx - 18, ty + 21) + note(206, 158, 'Ekki tread 280 x 44,\ngrit strip at the nosing', x0 + 4.7 * g, y0 - 5 * r + 1) + level(296, ty, '+6.900') + level(28, y0, '+4.506')
  s += title(14, 26, '1', 'Section A-A', '1 : 25') + bar(26, 34, 10, ['0', '0.25', '0.5', '0.75 m'])
  // plan
  const py = 218, ph = 36.8
  s += rect(x0, py, tx - x0, ph, .5) + range(0, 13).map(i => line(x0 + i * g, py, x0 + i * g, py + ph, .25) + (i < 13 ? line(x0 + i * g + 1.2, py, x0 + i * g + 1.2, py + ph, .08, grey) : '')).join('') + inside(box(tx, py - 5, 340 - tx, ph + 10), [tx, py - 5, 340 - tx, ph + 10], ground(3.4)) + rect(tx, py - 5, 340 - tx, ph + 10, .5)
  s += line(x0 - 4, py + 2, tx + 7, py + 2, .5) + line(x0 - 4, py + ph - 2, tx + 7, py + ph - 2, .5) + path(`M${x0 + 5} ${py + ph / 2}H${tx - 5}m-4 -2l4 2l-4 2`, .35) + text(x0 + 12, py + ph / 2 - 1.6, 'UP', 2.8, bold) + dimy(py, py + ph, x0 - 12, '920 clear', x0 - 5)
  s += title(14, 276, '2', 'Plan', '1 : 25')
  return sheet({ no: 'A-104', name: 'Stair, quay to deck', scale: '1 : 25', rev: 'A', by: 'PN / MO', status: 'For signature', notes: ['1. Dimensions in millimetres.', '2. All steel hot dip galvanised.', '3. Fixings in A4 stainless.', '4. Check all sizes on site before', '    making anything.', '5. Bracket details on A-118.', '6. Handrail continuous past the', '    first and last riser.'], revs: [['A', 'First issue']] }, s)
}

// --- A-118, the bracket ---------------------------------------------------------------------------------------------------
function bracket() {
  let s = ''
  // front
  const fx = 46, fy = 50, w = 60, h = 90
  s += rect(fx, fy, w, h, .7, 'rx="3"') + [[10, 12], [50, 12], [10, 78], [50, 78]].map(([x, y]) => circ(fx + x, fy + y, 3.5, .5) + line(fx + x - 5.4, fy + y, fx + x + 5.4, fy + y, .1) + line(fx + x, fy + y - 5.4, fx + x, fy + y + 5.4, .1)).join('') + circ(fx + 30, fy + 30, 12.1, .7) + circ(fx + 30, fy + 30, 10.6, .35) + path(`M${fx + 24} ${fy + 41}V${fy + 74}H${fx + 36}V${fy + 41}`, .5) + line(fx + 30, fy - 7, fx + 30, fy + h + 7, .13, chain) + line(fx - 7, fy + 30, fx + w + 7, fy + 30, .13, chain)
  s += dimx(fx, fx + w, 38, '120', 47) + dimx(fx + 10, fx + 50, 32, '80', 46) + dimy(fy, fy + h, 30, '180', 43) + dimy(fy + 12, fy + 78, 37, '132', 43) + title(46, 158, '1', 'Front', '1 : 2')
  // side
  const sx = 160
  s += inside(box(sx, fy, 6, h), [sx, fy, 6, h], slant(2)) + rect(sx, fy, 6, h, .7) + path(`M${sx + 6} ${fy + 74}L${sx + 38} ${fy + 42}`, .6) + path(`M${sx + 6} ${fy + 62}L${sx + 28} ${fy + 40}`, .6) + circ(sx + 40, fy + 30, 12.1, .7, 'fill="#fff"') + circ(sx + 40, fy + 30, 10.6, .35) + rect(sx + 6, fy + 27, 22, 6, .6, 'fill="#fff"') + line(sx - 8, fy + 30, sx + 58, fy + 30, .13, chain) + line(sx + 40, fy + 12, sx + 40, fy + 48, .13, chain) + [12, 78].map(y => rect(sx - 14, fy + y - 3, 26, 6, .35, 'fill="#fff"') + rect(sx + 6, fy + y - 5, 4.6, 10, .45, 'fill="#fff"') + line(sx - 18, fy + y, sx + 15, fy + y, .1, chain)).join('')
  s += dimx(sx, sx + 40, 38, '80', 47) + dimx(sx, sx + 6, 146, '12', 143) + note(226, 60, 'Tube 48.3 x 3.2', sx + 51, fy + 26) + note(226, 126, 'M12 A4 bolt,\n70 deep', sx + 10, fy + 78) + title(160, 158, '2', 'Side', '1 : 2')
  // top
  const ty = 180
  s += inside(box(46, ty, 60, 6), [46, ty, 60, 6], slant(2)) + rect(46, ty, 60, 6, .7) + rect(70, ty + 6, 12, 22, .5) + rect(38, ty + 28, 76, 24.2, .7, 'fill="#fff"') + line(38, ty + 40, 114, ty + 40, .13, chain) + path(`M38 ${ty + 28}q-3 6 0 12t0 12M114 ${ty + 28}q3 6 0 12t0 12`, .35, 'fill="#fff"') + dimy(ty, ty + 40, 28, '80', 34) + title(46, 252, '3', 'Top', '1 : 2')
  // in the round
  const iso = (x, y, z) => [262 + (x - y) * .866, 224 + (x + y) * .5 - z], P = a => 'M' + a.map(q => iso(...q).map(n).join(' ')).join('L')
  s += path(P([[0, 0, 0], [0, 60, 0], [0, 60, 90], [0, 0, 90]]) + 'Z', .6, 'fill="#fff"') + path(P([[0, 60, 0], [6, 60, 0], [6, 60, 90], [0, 60, 90]]) + 'Z', .6, 'fill="#fff"') + path(P([[6, 0, 0], [6, 60, 0], [6, 60, 90], [6, 0, 90]]) + 'Z', .6, 'fill="#fff"') + path(P([[0, 0, 90], [0, 60, 90], [6, 60, 90], [6, 0, 90]]) + 'Z', .6, 'fill="#fff"')
  for (const [y, z] of [[10, 12], [50, 12], [10, 78], [50, 78]]) { const [a, b] = iso(6, y, z); s += `<ellipse cx="${n(a)}" cy="${n(b)}" rx="2.5" ry="4.3" stroke-width=".4" transform="rotate(30 ${n(a)} ${n(b)})"/>` }
  s += path(P([[6, 24, 30], [34, 24, 52], [34, 36, 52], [6, 36, 30]]) + 'Z', .5, 'fill="#fff"') + path(P([[6, 36, 30], [34, 36, 52], [34, 36, 62], [6, 36, 42]]) + 'Z', .5, 'fill="#fff"')
  { const [a, b] = iso(46, -20, 58), [c, d] = iso(46, 80, 58), ring = (x, y, k, w) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(8.55 * k)}" ry="${n(14.8 * k)}" transform="rotate(-30 ${n(x)} ${n(y)})" stroke-width="${w}" fill="#fff"/>`; s += ring(a, b, 1, .6) + `<path d="M${n(a - 7.4)} ${n(b - 12.8)}L${n(c - 7.4)} ${n(d - 12.8)}L${n(c + 7.4)} ${n(d + 12.8)}L${n(a + 7.4)} ${n(b + 12.8)}Z" fill="#fff" stroke="none"/>` + line(a - 7.4, b - 12.8, c - 7.4, d - 12.8, .6) + line(a + 7.4, b + 12.8, c + 7.4, d + 12.8, .6) + ring(c, d, 1, .6) + ring(c, d, .87, .35) }
  s += title(236, 281, '4', 'In place', 'Not to scale') + text(130, 230, '26 off, one at every post on grids A and C.', 2.8) + text(130, 235, 'Weld all round, 5 fillet. Grind flush at the tube.', 2.8)
  return sheet({ no: 'A-118', name: 'Handrail bracket', scale: '1 : 2', rev: 'B', by: 'TR / IC', status: 'For making', notes: ['1. Steel S355, hot dip galvanised', '    after welding.', '2. Remove all sharp edges.', '3. Holes 14 for M12.', '4. One trial piece first, please.'], revs: [['B', 'Plate now 12 thick'], ['A', 'First issue']] }, s)
}

// --- papers ---------------------------------------------------------------------------------------------------------------
const a4 = (css, body) => `<style>*{box-sizing:border-box;margin:0}body{width:210mm;min-height:297mm;background:#fff;color:#1b1f1d;font:10.4pt/1.5 Arial,Helvetica,sans-serif;padding:20mm 20mm 14mm;position:relative}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:2mm 2.4mm;border:.2mm solid #b9c0bc}th{background:#eef1ef;font-weight:700}h2{font-size:12.5pt;margin:6mm 0 2mm}li{margin-bottom:1.2mm}footer{position:absolute;left:20mm;right:20mm;bottom:10mm;display:flex;justify-content:space-between;font-size:7.6pt;color:#606964;border-top:.2mm solid #b9c0bc;padding-top:2mm}${css}</style>${body}`
const method = a4('h1{font-size:23pt;line-height:1.12;margin:5mm 0 2mm}.top{display:flex;justify-content:space-between;border-bottom:.7mm solid #1b1f1d;padding-bottom:3mm;font-size:9.5pt}.top b{font-size:12pt}ol{padding-left:6mm}', `
<div class="top"><span><b>Tidewater Studio</b><br>Marine and timber structures</span><span style="text-align:right">Pier 7 deck renewal<br>MS-03, version 3</span></div>
<h1>Method statement:<br>lifting the deck panels</h1><p style="color:#474f4b">Eight panels of 1.9 tonnes, bays 5 to 8, one tide.</p>
<h2>People</h2><table><tr><th>Lift supervisor</th><th>Crane</th><th>Banksman</th><th>First aid</th></tr><tr><td>Sam Whitlock</td><td>Berg Lift, 35 t mobile</td><td>Priya Nair</td><td>Tomás Rivera</td></tr></table>
<h2>Order of work</h2><ol><li>Gate opens at 06:15. Everyone signs in at the green door and gets a radio.</li><li>Crane sets up in bay 6 by 06:40, on mats, with the outriggers fully out.</li><li>Trial lift of one panel to 300 mm. Hold for two minutes, then check the slings.</li><li>Lift panels 1 to 8 in order. Nobody stands on the deck below a load.</li><li>Fix each panel at four corners before the hook is released.</li><li>Everyone is off the deck by 09:10, before the tide turns the work boat.</li></ol>
<h2>Stop the lift if</h2><table><tr><th style="width:44%">What</th><th>Limit</th><th>Who decides</th></tr><tr><td>Wind at the jib</td><td>9 m/s, or any gust over 12</td><td>Lift supervisor</td></tr><tr><td>Water above the lower brace</td><td>+1.9 m on the staff</td><td>Banksman</td></tr><tr><td>Radio contact is lost</td><td>At once</td><td>Anyone</td></tr></table>
<h2>If something goes wrong</h2><p>Lower the load, clear the deck and meet at the muster point by the gate office. Sam counts people against the sign-in sheet.</p>
<footer><span>Sample document, made for the Muster demo</span><span>Page 1 of 1</span></footer>`)
const cover = a4('body{padding:0 0 14mm}.band{background:#173a5e;color:#fff;padding:16mm 20mm 13mm}.band b{font-size:19pt;display:block}.in{padding:12mm 20mm}h1{font-size:21pt;margin-bottom:3mm}td:first-child{width:38%;color:#474f4b;background:#f3f5f7}td{border-color:#c8d0d8;padding:2.7mm 3mm}', `
<div class="band"><b>Nordhaven Mutual</b>Marine and plant cover</div><div class="in"><h1>Certificate of insurance</h1><p style="margin-bottom:7mm">This confirms that the cover below is in force for the business named, on the dates shown.</p>
<table><tr><td>Business</td><td><b>Berg Lift</b>, mobile crane hire</td></tr><tr><td>Policy</td><td>NM 0000 0000 (sample)</td></tr><tr><td>In force</td><td>1 July to 30 June</td></tr><tr><td>Machines</td><td>Mobile cranes up to 60 tonnes, with operator</td></tr><tr><td>Where</td><td>Harbours, quays and piers, including work over water</td></tr><tr><td>Public liability</td><td>10 000 000 for any one event</td></tr><tr><td>Lifted goods</td><td>500 000 for any one lift</td></tr><tr><td>Excess</td><td>2 500</td></tr></table>
<h2 style="margin-top:9mm">What the site must do</h2><ul style="padding-left:5mm"><li>Give the crane operator the ground pressures before set-up.</li><li>Keep a written lift plan on site, signed by the supervisor.</li><li>Tell us within two days if a load is dropped or a machine is damaged.</li></ul></div>
<footer><span>Sample document, made for the Muster demo</span><span>Page 1 of 1</span></footer>`)

const all = [['A-101 Site plan', site(), 1], ['A-102 Deck plan', deck(), 1], ['A-104 Stair', stair(), 1], ['A-118 Bracket', bracket(), 1], ['Method statement v3', method], ['Berg Lift insurance', cover]]
const b = await chromium.launch({ channel: 'chrome' })
await Promise.all(all.map(async ([name, html, wide]) => {
  const p = await b.newPage({ viewport: wide ? { width: 1440, height: 1018 } : { width: 794, height: 1123 }, deviceScaleFactor: wide ? 1 : 1.3 })
  await p.setContent(`<!doctype html><meta charset="utf-8"><title>${name}</title>` + (wide ? `<style>body{margin:0}svg{display:block;width:100vw}@page{size:420mm 297mm;margin:0}@media print{svg{width:420mm;height:296.8mm}}</style>${html}` : `<style>@page{size:A4;margin:0}</style>${html}`))
  writeFileSync(join(out, 'papers', name + '.pdf'), await p.pdf({ preferCSSPageSize: true, printBackground: true }))
  const shot = (await p.screenshot()).toString('base64')
  const small = await p.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); for (let side = 720, q = .8; ; side *= .85, q = .7) { const k = side / Math.max(i.width, i.height), c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); const u = c.toDataURL('image/webp', q); if (u.length < 38_000) return u } }, 'data:image/png;base64,' + shot)
  writeFileSync(join(out, 'papers', name + '.thumb.webp'), Buffer.from(small.split(',')[1], 'base64'))
  if (process.argv[2]) writeFileSync(join(process.argv[2], name.replace(/ /g, '-') + '.png'), Buffer.from(shot, 'base64'))
}))
// The photos (see CREDITS.md) get theirs too.
const p = await b.newPage()
for (const name of ['low-water', 'pier-head', 'crane-barge', 'rusted-post', 'north-quay-bollard']) {
  const u = await p.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const k = 480 / i.width, c = document.createElement('canvas'); c.width = 480; c.height = i.height * k; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); let q = .8, u; do u = c.toDataURL('image/webp', q); while (u.length > 30_000 && (q -= .08) > .2); return u }, 'data:image/jpeg;base64,' + readFileSync(join(out, 'photos', name + '.jpg')).toString('base64'))
  writeFileSync(join(out, 'photos', name + '.thumb.webp'), Buffer.from(u.split(',')[1], 'base64'))
}
// The sheet of hours, drawn by the app's own code.
const hours = 'Project,Person,Phase,Hours\nPier 7,Priya,Survey,17\nPier 7,Sam,Site,14\nPier 7,Inès,Drawings,10\nBoathouse,Tomás,Joinery,12\n'
writeFileSync(join(out, 'papers', 'Hours November.csv'), hours)
const { outputFiles: [app] } = await build({ entryPoints: [join(import.meta.dirname, '../src/ui/preview.ts')], bundle: true, write: false, format: 'iife', globalName: 'look', external: ['pdfjs-dist', 'pdfjs-dist/*'] })
await p.addStyleTag({ content: `@font-face{font-family:"Schibsted Grotesk Variable";font-weight:400 900;src:url(data:font/woff2;base64,${readFileSync(join(import.meta.dirname, '../node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2')).toString('base64')})}` })
await p.addScriptTag({ content: app.text })
const seen = await p.evaluate(async text => { await document.fonts.load('700 21px "Schibsted Grotesk Variable"'); const i = await createImageBitmap(await look.firstLook(new File([text], 'Hours November.csv', { type: 'text/csv' }))), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', .8) }, hours)
writeFileSync(join(out, 'papers', 'Hours November.thumb.webp'), Buffer.from(seen.split(',')[1], 'base64'))
await b.close()
