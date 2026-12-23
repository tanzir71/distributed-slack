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

function sheet({ no, name, scale, rev, revs, notes, by, status }, body) {
  const x = 352, w = 58
  const cell = (y, h, k, v, size = 3) => line(x, y, x + w, y, .2) + text(x + 2, y + 3.4, k, 1.9, 'fill="#606964"') + text(x + 2, y + h - 2, v, size, size > 3.4 ? bold : '')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none" stroke="#111" stroke-linecap="square" font-family="Arial, Helvetica, sans-serif">
  <style>text{fill:#111;stroke:none}</style><rect width="${W}" height="${H}" fill="#fff" stroke="none"/>
  ${body}
  <rect x="${x}" y="10" width="${w}" height="${H - 20}" fill="#fff" stroke-width=".7"/>${rect(10, 10, W - 20, H - 20, .7)}
  ${text(x + 2, 15.4, 'NOTES', 2.4, bold)}${notes.map((l, i) => text(x + (l[0] === ' ' ? 5 : 2), 20 + i * 3.6, l.trim(), 2.15)).join('')}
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
  // the quay
  s += path(`M10 60H${x0 - 7}V152H10`, .7) + inside(box(10, 60, x0 - 17, 92), [10, 60, x0 - 17, 92], ground(3.4)) + path(`M${x0 - 10} 60V152`, .2) + plain(16, 103.4, 28, 11) + text(30, 108, 'NORTH QUAY', 3.4, mid) + text(30, 112.4, 'existing, retained', 2.3, mid)
  for (const y of [72, 140]) s += circ(x0 - 13, y, 1.6, .35) + circ(x0 - 13, y, .8, .2)
  // boards on the deck, broken off to show the frame
  s += rect(x0 - 7, top, L - x0 + 7, bot - top, .6)
  for (let x = x0 - 5.6; x < xs[4] + 10; x += 1.4) s += line(x, top, x, bot, .07, grey)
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
  xs.forEach((x, i) => { const toe = 262 + (i === 4 ? 6 : 0) + i * .9; s += rect(x - 3, d + 4, 6, 2.6, .3, 'fill="#fff"') + path(`M${x - 1.5} ${d + 6.6}V${toe}L${x} ${toe + 2.6}L${x + 1.5} ${toe}V${d + 6.6}`, .35, 'fill="#fff"') + line(x, d - 8, x, toe + 5, .1, chain) + (i % 2 || i === 8 ? '' : path(`M${x + 1.5} ${d + 8}L${Math.min(L, x + b - 1.5)} ${d + 24}`, .18)) })
  const pts = range(0, 58).map(i => x0 - 7 + i * 4.8).filter(x => x <= 344)
  s += path('M' + pts.map(x => `${n(x)} ${n(bed(x))}`).join('L'), .5) + pts.filter((_, i) => i % 2).map(x => path(`M${n(x)} ${n(bed(x))}l-2 2.4M${n(x + 1.6)} ${n(bed(x + 1.6))}l-2 2.4`, .13)).join('')
  s += line(x0 - 7, 210, 344, 210, .2, dash) + line(x0 - 7, 226, 344, 226, .2, dash) + level(326, 210, 'MHWS +4.6') + level(326, 226, 'MLWS +0.4')
  s += title(14, 281, '2', 'Elevation on grid C', '1 : 250') + dimy(d, 226, x0 - 12, '7 500', x0 - 8)
  return sheet({ no: 'A-102', name: 'Deck plan', scale: '1 : 250', rev: 'C', by: 'IC / PN', status: 'For comment', notes: ['1. Levels in metres above chart datum.', '2. Dimensions in millimetres.', '3. Read with pile schedule S-201.', '4. Boards from certified stock only.', '5. No load on bays 1 to 5 while the', '    boards are open.', '6. Lifting stops above 9 m/s wind.', '7. Survey benchmark BM 4.212 on the', '    north quay bollard.'], revs: [['C', 'Crane to bay 6'], ['B', 'Pile C5 longer'], ['A', 'First issue']] }, s)
}

// --- A-101, the site -----------------------------------------------------------------------------------------------
function site() {
  let s = ''
  const shore = k => `M10 ${n(176 + k * 1.1)}C50 ${n(170 + k)} 74 ${n(186 + k)} 104 ${n(176 + k)}S150 ${n(150 + k * .9)} 176 ${n(156 + k * .8)}S232 ${n(178 + k * .7)} 268 ${n(162 + k * .8)}S330 ${n(134 + k)} 352 ${n(140 + k)}`
  for (let i = 1; i <= 9; i++) s += path(shore(-i * 11), i % 3 ? .1 : .22, i % 3 ? grey : '')
  s += inside(`${shore(0)}V287H10Z`, [10, 130, 342, 157], ground(6, false)) + path(shore(0), .7) + path(shore(3), .15)
  ;[['-2.0', 300, 122], ['-4.0', 292, 88], ['-6.0', 60, 86]].forEach(([k, x, y]) => { s += `<rect x="${x - 4.5}" y="${y - 2.6}" width="9" height="3.6" fill="#fff" stroke="none"/>` + text(x, y, k, 2.3, mid) })
  // the road, the buildings, the quay
  s += path('M10 246C90 236 150 252 220 240S320 222 352 226', .3) + path('M10 257C90 247 150 263 220 251S320 233 352 237', .3) + path('M10 251.5C90 241.5 150 257.5 220 245.5S320 227.5 352 231.5', .13, dash) + `<text transform="translate(60 248.6) rotate(-3)" font-size="2.8">Harbour Road</text>`
  const house = (x, y, w, h, a, t) => `<g transform="translate(${x} ${y}) rotate(${a})">${rect(0, 0, w, h, .5, 'fill="#fff"')}${inside(box(0, 0, w, h), [0, 0, w, h], slant(1.7, .16))}${line(0, h / 2, w, h / 2, .13)}<rect x="${w / 2 - t.length * .75 - 1}" y="${h / 2 - 2.2}" width="${t.length * 1.5 + 2}" height="4.4" fill="#fff" stroke="none"/>${text(w / 2, h / 2 + .9, t, 2.4, mid)}</g>`
  s += house(30, 206, 44, 20, -3, 'Fish market') + house(92, 208, 26, 17, 3, 'Gate office') + house(236, 200, 36, 18, -8, 'Boathouse') + house(290, 186, 30, 20, -10, 'Chandlery') + house(40, 264, 30, 14, -3, 'Studio') + house(84, 264, 22, 14, 2, 'No. 12') + house(150, 266, 34, 13, 1, 'Ice works') + house(236, 256, 26, 15, -6, 'No. 31') + house(286, 246, 40, 16, -6, 'Customs house')
  s += path('M140 196L142 158L196 160L195 199Z', .7, 'fill="#fff"') + path('M143.5 159.5L194.5 161.5', .2) + text(168, 184, 'North quay', 3, mid) + ([[146, 163], [160, 163.6], [176, 164.2], [190, 164.8]].map(([x, y]) => circ(x, y, 1.1, .3)).join(''))
  // the pier
  s += `<g transform="translate(168 160) rotate(4)">${rect(-6, -128, 12, 128, .8, 'fill="#fff"')}${rect(-13, -142, 26, 14, .8, 'fill="#fff"')}${range(1, 63).map(i => line(-6, -i * 2, 6, -i * 2, .08, grey)).join('')}${range(0, 8).map(i => [-4.6, 0, 4.6].map(x => circ(x, -4 - i * 15, .8, .2, 'fill="#fff"')).join('')).join('')}${circ(0, -71.5, 18, .25, dash)}</g>`
  s += note(222, 44, 'Pier 7, deck renewed\nbays 1 to 8', 180, 52) + note(230, 96, 'Crane in bay 5\nR 9.0 m', 190.4, 94) + note(112, 128, 'Work boat mooring', 146, 118) + note(118, 146, 'BM 4.212\nbollard', 146, 162.2)
  s += path('M196 160L236 141V171', .25, chain) + `<text transform="translate(207 152.6) rotate(-25.4)" font-size="2.4">Site boundary</text>`
  s += path('M116 206C124 198 130 192 141 188M137.6 187.4L141 188L138.8 190.8', .5) + text(104, 193, 'Site access', 2.6, bold) + text(40, 58, 'TIDAL BASIN', 6, 'letter-spacing="2"')
  s += title(14, 26, '1', 'Site plan', '1 : 500') + north(330, 30, 4) + bar(18, 34, 15, ['0', '7.5', '15', '22.5 m'])
  return sheet({ no: 'A-101', name: 'Site plan', scale: '1 : 500', rev: 'A', by: 'IC / PN', status: 'Issued', notes: ['1. Levels in metres above chart datum.', '2. Depths from the harbour survey.', '3. Access through the fish market', '    gate, before 07:00 or after 11:00.', '4. No parking on the slipway.', '5. Keep the fairway clear at all times.'], revs: [['A', 'First issue']] }, s)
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
