/* The project page: the recording, the network you can switch off, the tour, and the encrypted message. */
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)]
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

/* The download is for Windows only, so everyone else is sent to the instructions. */
if (!/Win/.test(navigator.userAgentData?.platform ?? navigator.platform)) {
  const b = $('#get-button')
  b.href = '#get'; $('.icon', b).remove(); $('.hint', b).remove(); $('span', b).textContent = 'Try the demo'
}

/* ---------- The recording ---------- */
{
  const film = $('#film'), play = $('#film-play'), parts = $$('.chapters [data-at]'), at = parts.map(b => +b.dataset.at)
  let stopped = calm
  const paint = () => {
    const end = film.duration || 20
    parts.forEach((b, i) => { const a = at[i], z = at[i + 1] ?? end; b.style.setProperty('--p', Math.min(1, Math.max(0, (film.currentTime - (i ? a : 0)) / (z - (i ? a : 0))))) })
    if (!film.paused) requestAnimationFrame(paint)
  }
  const sync = () => { play.classList.toggle('on', !film.paused); play.setAttribute('aria-label', film.paused ? 'Play the recording' : 'Pause the recording'); paint() }
  film.addEventListener('play', sync); film.addEventListener('pause', sync); film.addEventListener('seeked', paint)
  const start = () => film.play().catch(() => {})
  play.onclick = () => { stopped = !film.paused; if (stopped) film.pause(); else start() }
  parts.forEach((b, i) => { b.onclick = () => { film.currentTime = at[i]; stopped = false; start() } })
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !stopped) start(); else film.pause() }, { threshold: .25 }).observe(film)
}

/* ---------- The network ---------- */
{
  const net = $('#net'), say = $('#sim-say'), sendB = $('#sim-send'), cutB = $('#sim-cut'), modes = $$('.seg button')
  const wide = [[50, 15], [83, 32], [83, 73], [50, 85], [17, 73], [17, 32]], tall = [[50, 13], [81, 34], [81, 65], [50, 85], [19, 65], [19, 34]]
  const names = ['You', 'Sam', 'Priya', 'Spare computer', 'Tomás', 'Wen'], KEEPER = 3, SERVER = 6
  const widths = [74, 48, 84, 58, 38, 78, 52, 66], KEEP = 5
  /* Who wrote each message, in the colours the app gives them. */
  const tints = ['#86aedf', '#9aa2ad', '#c9ae8a', '', '#7db0b2', '#6cc08f'], by = [1, 0, 4, 2, 5]
  let mode = 'peer', next = 5, touched = false, seen = false, fresh = 0
  const all = () => new Set(Array.from({ length: next }, (_, i) => i))
  const nodes = names.map(name => ({ name, on: true, has: all(), way: new Set() }))
  const server = { name: 'Their server', on: true, has: all(), way: new Set() }

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('aria-hidden', 'true'); net.append(svg)
  const node = n => typeof n === 'number' ? n === SERVER ? server : nodes[n] : n
  const els = [...nodes, server].map((n, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'node' + (i === KEEPER || i === SERVER ? ' box' : '')
    b.innerHTML = '<span class="scr" aria-hidden="true"></span><span class="nm"></span><span class="st"></span>'
    $('.nm', b).textContent = n.name; b.onclick = () => { touched = true; flip(i) }
    net.append(b); return b
  })
  const pos = i => { if (i === SERVER) return [50, 49]; return (net.clientWidth < 700 ? tall : wide)[i] }
  const px = i => { const [x, y] = pos(i); return [x / 100 * net.clientWidth, y / 100 * net.clientHeight] }
  const used = i => mode === 'server' ? i !== KEEPER : i !== SERVER
  const linked = (a, b) => used(a) && used(b) && node(a).on && node(b).on && (mode === 'peer' || a === SERVER || b === SERVER)
  const pairs = []; for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) { const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); svg.append(l); pairs.push([a, b, l]) }

  function place() {
    els.forEach((e, i) => { const [x, y] = pos(i); e.style.left = x + '%'; e.style.top = y + '%' })
    for (const [a, b, l] of pairs) { const [x1, y1] = px(a), [x2, y2] = px(b); l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2) }
  }
  function draw() {
    const last = Array.from({ length: KEEP }, (_, i) => next - KEEP + i)
    els.forEach((e, i) => {
      const n = node(i), cut = mode === 'server' && i !== SERVER && !server.on
      e.hidden = !used(i)
      e.style.display = used(i) ? '' : 'none'
      e.classList.toggle('off', !n.on); e.classList.toggle('dead', cut)
      e.setAttribute('aria-pressed', String(n.on))
      const behind = last.filter(m => !n.has.has(m)).length
      const status = !n.on ? i === SERVER ? 'off' : 'closed' : cut ? 'cannot connect' : behind ? 'catching up' : i === KEEPER ? 'cannot read it' : 'up to date'
      $('.st', e).textContent = status
      e.setAttribute('aria-label', `${n.name}, ${status}. ${n.on ? 'Close' : 'Open'}`)
      $('.scr', e).innerHTML = last.map(m => `<i class="${n.has.has(m) ? m >= next - fresh ? 'new' : '' : 'gap'}" style="--w:${widths[m % widths.length]}%;--c:${tints[by[m]]}"></i>`).join('')
    })
    for (const [a, b, l] of pairs) l.setAttribute('class', linked(a, b) ? '' : 'off')
    sendB.disabled = mode === 'server' && (!server.on || !nodes[0].on)
    const others = nodes.some((n, i) => i && i !== KEEPER && n.on)
    cutB.textContent = mode === 'server' ? server.on ? 'Turn their server off' : 'Turn it back on' : others ? 'Close the others' : 'Open them again'
  }
  function fly(a, b, done) {
    if (calm) return done()
    const p = document.createElement('div'), [x1, y1] = px(a), [x2, y2] = px(b); p.className = 'pkt'; net.append(p)
    const t = 420 + Math.hypot(x2 - x1, y2 - y1) * .9
    p.animate([{ transform: `translate(${x1}px,${y1}px)` }, { transform: `translate(${x2}px,${y2}px)` }], { duration: t, easing: 'cubic-bezier(.45,0,.2,1)' }).finished.then(() => { p.remove(); done() }, () => p.remove())
  }
  /** Everyone who misses a message gets it from someone connected who has it. */
  function sync() {
    let moved = 0
    for (let to = 0; to < 7; to++) if (used(to) && node(to).on) for (let m = next - KEEP; m < next; m++) {
      const n = node(to); if (n.has.has(m) || n.way.has(m)) continue
      const from = [SERVER, 0, 1, 2, 4, 5, KEEPER].find(f => f !== to && linked(f, to) && node(f).has.has(m)); if (from === undefined) continue
      n.way.add(m)
      setTimeout(() => fly(from, to, () => { n.way.delete(m); if (n.on && linked(from, to)) n.has.add(m); draw(); tell(); sync() }), calm ? 0 : 110 * moved++)
    }
  }
  let word = null
  function tell() {
    const people = nodes.filter((_, i) => i !== KEEPER), m = next - 1, having = people.filter(n => n.has.has(m)).length, on = people.filter(n => n.on)
    const gaps = n => { for (let k = next - KEEP; k < next; k++) if (!n.has.has(k)) return true; return false }
    let s
    if (mode === 'server') s = !server.on ? 'Every computer is on, and nobody can talk. All they can do is wait for the server.' : !nodes[0].on ? 'You are closed. Open your computer to carry on.' : 'It works, as long as their server does. Turn it off.'
    else if (!on.length) s = nodes[KEEPER].on ? 'Everybody went home. The spare computer keeps the encrypted messages for whoever comes back first.' : 'Everything is off. Each computer still has its own copy of all it received.'
    else if (!nodes[0].on) s = having === 1 && !nodes[KEEPER].has.has(m) ? 'Only you have the latest message, and you are closed. It goes out when you open again.' : 'You are closed. The others carry on without you.'
    else if (people.some((n, i) => n.on && !n.has.has(m)) && nodes[0].has.has(m)) s = 'On its way.'
    else if (having === 1 && nodes[KEEPER].has.has(m)) s = 'You have it, and so does the spare computer. It passes the message on when someone opens theirs, even if you have left.'
    else if (having === 1) s = 'You are on your own. You can still read, search and write. It goes out when somebody is back.'
    else if (having < 5) { const miss = people.filter(n => !n.has.has(m)).map(n => n.name); s = `The latest message is on ${having} of 5 people’s computers. ${miss.join(' and ')} will get it from any of them.` }
    else if (people.some(n => n.on && gaps(n))) s = 'Catching up.'
    else s = on.length < 5 ? "On all 5 people’s computers. The closed ones already had it." : "On all 5 people’s computers. Close one, then send something."
    if (s !== word) say.textContent = word = s
  }
  const pass = () => { draw(); tell(); sync() }
  function send(from = 0) {
    if (mode === 'server' && !linked(from, SERVER)) return
    node(from).has.add(next); by[next] = from; next++; fresh = Math.min(KEEP, fresh + 1); if (fresh > 1 && settled()) fresh = 1
    pass()
  }
  const settled = () => nodes.every((n, i) => { if (!used(i)) return true; for (let m = next - KEEP; m < next - 1; m++) if (!n.has.has(m)) return false; return true })
  function flip(i) { const n = node(i); n.on = !n.on; if (mode === 'server' && i === SERVER && n.on) n.way.clear(); pass() }
  sendB.onclick = () => { touched = true; if (!nodes[0].on) nodes[0].on = true; send() }
  cutB.onclick = () => {
    touched = true
    if (mode === 'server') return flip(SERVER)
    const any = nodes.some((n, i) => i && i !== KEEPER && n.on)
    nodes.forEach((n, i) => { if (i) n.on = !any }); nodes[0].on = true
    pass()
  }
  modes.forEach(b => { b.onclick = () => {
    touched = true; mode = b.dataset.mode; modes.forEach(x => x.setAttribute('aria-pressed', String(x === b)))
    for (const n of [...nodes, server]) { n.on = true; n.has = all(); n.way.clear() }
    fresh = 0; pass()
  } })
  new ResizeObserver(place).observe(net)
  place(); pass()
  /* Until someone touches it, a colleague writes now and then. */
  new IntersectionObserver(([e]) => { seen = e.isIntersecting }, { threshold: .4 }).observe(net)
  if (!calm) setInterval(() => { if (seen && !touched && !document.hidden) send([1, 4, 2, 5][next % 4]) }, 3600)
}

/* ---------- The tour ---------- */
{
  const tabs = $$('[role=tab]'), panel = $('#shot'), img = $('img', panel), src = $('source', panel)
  const alt = {
    catchup: img.alt,
    threads: 'A channel in Muster with a poll, a link preview and a voice message, and a thread with a tide chart open beside it.',
    notes: 'A shared note in Muster called Thursday visit plan, with a checklist and a timetable.',
    search: 'Search in Muster for the word crane, with six messages, a note, and the conversation around the first result.',
    files: 'The files page in Muster: drawings, documents and pictures, each with the number of people who have it.',
  }
  const show = t => {
    const k = t.id.slice(2)
    tabs.forEach(x => { x.setAttribute('aria-selected', String(x === t)); x.tabIndex = x === t ? 0 : -1 })
    src.srcset = `site/${k}-dark.webp`; img.src = `site/${k}-light.webp`; img.alt = alt[k]; panel.setAttribute('aria-labelledby', t.id)
  }
  tabs.forEach((t, i) => {
    t.onclick = () => show(t)
    t.onkeydown = e => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); show(n) }
  })
  new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); const dark = matchMedia('(prefers-color-scheme: dark)').matches; for (const k in alt) new Image().src = `site/${k}-${dark ? 'dark' : 'light'}.webp` } }, { rootMargin: '600px' }).observe(panel)
}

/* ---------- The encrypted message ---------- */
{
  const plain = $('#plain'), hex = $('#hex'), size = $('#size')
  let turn = 0
  const run = async () => {
    const mine = ++turn, key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: crypto.getRandomValues(new Uint8Array(12)) }, key, new TextEncoder().encode(plain.value)))
    if (mine !== turn) return
    size.textContent = out.length + ' bytes'
    const h = [...out].map(b => b.toString(16).padStart(2, '0')).join('')
    hex.textContent = h.length > 260 ? h.slice(0, 260) + '…' : h
  }
  if (globalThis.crypto?.subtle) { plain.addEventListener('input', () => void run()); void run() }
}

/* ---------- Copy ---------- */
$('#copy').onclick = async e => {
  const b = e.currentTarget
  try { await navigator.clipboard.writeText($('#cmd').textContent); b.textContent = 'Copied' } catch { getSelection().selectAllChildren($('#cmd')); b.textContent = 'Press Ctrl C' }
  setTimeout(() => { b.textContent = 'Copy' }, 1800)
}
