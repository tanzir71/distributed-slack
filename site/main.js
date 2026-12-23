/* The project page: the window with its proofs, the network you can switch off, and the record you can break. */
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)]
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const icon = n => `<svg aria-hidden="true"><use href="#${n}"/></svg>`
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/* The download is for Windows only, so everyone else is sent to the demo. */
if (!/Win/.test(navigator.userAgentData?.platform ?? navigator.platform)) {
  for (const b of $$('[data-get]')) { b.href = '#get'; $('svg', b)?.remove(); ($('span', b) ?? b).textContent = 'Run it from the code' }
  $('#get .btn.white').href = 'https://github.com/tanzir71/distributed-slack'
}

/* The header is part of the green ground until the ground ends. */
new IntersectionObserver(([e]) => $('#bar').classList.toggle('on', !e.isIntersecting)).observe($('#sentinel'))
new IntersectionObserver(([e]) => $('#bar').classList.toggle('off', !e.isIntersecting), { rootMargin: '-68px 0px 0px' }).observe($('#top'))

/* ---------- The window and its proof ---------- */
{
  const frames = { window: $('#window'), proof: $('#proof') }, to = location.origin === 'null' ? '*' : location.origin
  let ids = [], now = ''
  const show = id => { now = id; for (const f of Object.values(frames)) f.contentWindow.postMessage({ muster: 'show', id }, to) }
  addEventListener('message', e => {
    const from = Object.keys(frames).find(k => frames[k].contentWindow === e.source); if (!from) return
    if (e.data?.muster === 'proof') { ids = e.data.ids; now ||= ids.at(-3); show(now) }
    else if (e.data?.muster === 'window') { if (now) show(now) }
    else if (e.data?.muster === 'pick') show(e.data.id)
  })
  /* The frames may have spoken before this script ran. */
  for (const f of Object.values(frames)) if (f.contentDocument?.readyState === 'complete') f.contentWindow.location.reload()
}

/* ---------- The network ---------- */
{
  const net = $('#net'), say = $('#sim-say'), sendB = $('#sim-send'), cutB = $('#sim-cut'), modes = $$('[data-mode]'), head = $('#holds thead'), rows = $('#holds tbody')
  /* Where each computer stands, in pixels from the middle. */
  const wide = [[0, -160], [166, -70], [166, 84], [0, 170], [-166, 84], [-166, -70]], tall = [[0, -170], [114, -76], [114, 88], [0, 182], [-114, 88], [-114, -76]]
  const names = ['You', 'Sam', 'Priya', 'Spare computer', 'Tomás', 'Wen'], faces = ['maya', 'sam', 'priya', '', 'tomas', 'wen'], KEEPER = 3, MID = 6, KEEP = 5
  const lines = [[1, 'Gate opens at 06:15'], [0, 'I can be there at six'], [4, 'Stair drawing is up'], [2, 'The pier head is clear'], [5, 'The permit came through'], [0, 'Who brings the radios?'], [1, 'I have two'], [2, 'Low water is at 07:55'], [4, 'Printed both copies'], [5, 'Seven people on the list'], [0, 'Boat leaves at half past'], [0, 'I will bring the drawings'], [0, 'Thanks, all'], [0, 'Meet at the fish market'], [0, 'Wind looks fine'], [0, 'See you Thursday']]
  const turn = {}
  const said = lines.slice(0, KEEP).map(l => [...l])
  let mode = 'peer', next = KEEP, touched = false, seen = false
  const all = () => new Set(Array.from({ length: next }, (_, i) => i))
  const nodes = names.map(name => ({ name, on: true, has: all(), way: new Set() })), mid = { name: '', on: true, has: all(), way: new Set() }
  const node = i => (i === MID ? mid : nodes[i])

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('aria-hidden', 'true'); net.append(svg)
  const seal = '<svg class="seal"><use href="#lock"/></svg>'
  const laptop = f => `<span class="dev lap"><span class="lid"><span class="scr ${f}"><img src="site/faces/${f}.webp" alt=""></span></span><span class="deck"></span></span>`
  const desk = `<span class="dev pc"><span class="lid"><span class="scr">${seal}</span></span><span class="neck"></span><span class="stand"></span></span>`
  const unit = '<span class="unit"><i></i><i></i><b></b></span>', rack = `<span class="dev rack">${unit.repeat(3)}</span>`, router = '<span class="dev hop"><span class="ant"></span><span class="ant"></span><span class="unit"><i></i><i></i><i></i><b></b></span></span>'
  const els = [...nodes, mid].map((n, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'node'
    b.innerHTML = `${i === MID ? `<span class="is-server">${rack}</span><span class="is-relay">${router}</span>` : i === KEEPER ? desk : laptop(faces[i])}<span class="nm">${n.name}</span><span class="st"></span>`
    b.onclick = () => { touched = true; flip(i) }
    net.append(b); return b
  })
  const pos = i => { const [x, y] = i === MID ? [0, -8] : (net.clientWidth < 460 ? tall : wide)[i]; return [x, y + (mode === 'server' ? 26 : 0)] }
  const px = i => { const [x, y] = pos(i); return [net.clientWidth / 2 + x, net.clientHeight / 2 - 24 + y] }
  const used = i => (mode === 'peer' ? i !== MID : mode === 'server' ? i !== KEEPER : true)
  /** Two computers can talk directly, or by way of what is in the middle. */
  const linked = (a, b) => used(a) && used(b) && node(a).on && node(b).on && (mode === 'peer' || (mode === 'relay' ? mid.on && a !== MID && b !== MID : a === MID || b === MID))
  const line = (a, b) => used(a) && used(b) && node(a).on && node(b).on && (mode === 'peer' || a === MID || b === MID)
  const pairs = [], hot = new Set(); for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) { const l = document.createElementNS('http://www.w3.org/2000/svg', 'path'); svg.append(l); pairs.push([a, b, l]) }

  /** The link between two computers: bent a little towards the middle, and cut where it would touch a computer or its name. */
  function curve(a, b) {
    const p = px(a), q = px(b), c = [net.clientWidth / 2, net.clientHeight / 2 - 20], apart = Math.min(b - a, 6 - b + a), k = a === MID || b === MID ? 0 : apart === 1 ? .06 : .3, m = [0, 1].map(i => { const h = (p[i] + q[i]) / 2; return h + (c[i] - h) * k })
    const at = t => [0, 1].map(i => (1 - t) ** 2 * p[i] + 2 * t * (1 - t) * m[i] + t * t * q[i]), inside = ([x, y], [cx, cy]) => Math.abs(x - cx) < 62 && y > cy - 44 && y < cy + 82
    let s = 0, e = 1; while (s < .5 && inside(at(s), p)) s += .01; while (e > .5 && inside(at(e), q)) e -= .01
    const mix = (u, v) => [0, 1].map(i => (1 - u) * (1 - v) * p[i] + (u * (1 - v) + v * (1 - u)) * m[i] + u * v * q[i])
    return { at: t => at(s + (e - s) * t), d: `M${at(s).map(r1)} Q${mix(s, e).map(r1)} ${at(e).map(r1)}` }
  }
  const r1 = x => x.toFixed(1)
  function place() {
    els.forEach((e, i) => { const [x, y] = px(i); e.style.left = x + 'px'; e.style.top = y + 'px' })
    for (const [a, b, l] of pairs) l.setAttribute('d', curve(a, b).d)
  }
  const last = () => Array.from({ length: KEEP }, (_, i) => next - KEEP + i)
  function draw() {
    const cut = mode !== 'peer' && !mid.on
    $('.nm', els[MID]).textContent = mid.name = mode === 'relay' ? 'Relay' : 'Their server'
    els[MID].dataset.kind = mode
    els.forEach((e, i) => {
      const n = node(i), behind = mode !== 'server' && last().some(m => !n.has.has(m)), dead = cut && i !== MID && n.on
      e.style.display = used(i) ? '' : 'none'
      e.className = 'node' + (!n.on ? ' off' : dead && mode === 'server' ? ' dead' : behind && !(i === MID) ? ' late' : '')
      e.setAttribute('aria-pressed', String(n.on))
      const st = !n.on ? (i === MID ? 'off' : 'closed') : dead ? (mode === 'server' ? 'cannot connect' : 'on its own') : i === MID ? (mode === 'relay' ? 'keeps nothing' : 'the only full copy') : behind ? 'catching up' : i === KEEPER ? 'cannot read it' : mode === 'server' ? 'connected' : 'up to date'
      $('.st', e).textContent = st; e.setAttribute('aria-label', `${n.name}, ${st}. ${n.on ? 'Switch off' : 'Switch on'}`)
    })
    for (const [a, b, l] of pairs) l.setAttribute('class', !line(a, b) ? 'off' : hot.has(l) ? 'hot' : '')
    sendB.disabled = mode === 'server' && (!mid.on || !nodes[0].on)
    const others = nodes.some((n, i) => i && i !== KEEPER && n.on), thing = mode === 'relay' ? 'the relay' : 'their server'
    cutB.textContent = mode !== 'peer' ? (mid.on ? `Turn ${thing} off` : `Turn ${thing} on`) : others ? 'Close the others' : 'Open them again'
    grid(cut)
  }
  function grid(cut) {
    const cols = mode === 'server' ? [MID, 0, 1, 2, 4, 5] : [0, 1, 2, 4, 5, KEEPER], short = i => (i === MID ? 'Their server' : i === KEEPER ? 'Spare' : node(i).name)
    head.innerHTML = '<tr><th scope="col">Message</th>' + cols.map(i => `<th scope="col">${short(i)}</th>`).join('') + '</tr>'
    const cell = (i, m) => {
      const n = node(i)
      if (mode === 'server' && i !== MID) return cut || !n.on ? ['no', '', 'No copy of its own'] : ['see', 'minus', 'Shown from their server']
      if (mode === 'server') return n.on ? ['', 'check', 'Has it'] : ['lost', 'x', 'Has it, but it is off']
      return n.has.has(m) ? ['', i === KEEPER ? 'lock' : 'check', i === KEEPER ? 'Holds it locked' : 'Has it'] : n.on ? ['wait', '', 'On its way'] : ['no', '', 'Not yet']
    }
    rows.innerHTML = last().map(m => `<tr><th scope="row"><b>${names[said[m][0]]}</b><span>${said[m][1]}</span></th>` + cols.map(i => { const [c, k, t] = cell(i, m); return `<td class="${c}" title="${short(i)}: ${t}">${k ? icon(k) : ''}<span class="vh">${t}</span></td>` }).join('') + '</tr>').join('')
  }
  function fly(a, b, done) {
    if (calm) return done()
    const p = document.createElement('div'); p.className = 'pkt'; net.append(p)
    const legs = mode === 'relay' ? [[a, MID], [MID, b]] : [[a, b]], used = legs.map(([x, y]) => pairs.find(([m, n]) => (m === x && n === y) || (m === y && n === x))[2])
    const at = legs.flatMap(([x, y]) => { const c = curve(x, y); return Array.from({ length: 13 }, (_, i) => { const [u, v] = c.at(i / 12); return { transform: `translate(${u}px,${v}px)` } }) }), [s, e] = [px(a), px(b)]
    for (const l of used) { hot.add(l); l.setAttribute('class', 'hot') }
    const end = () => { p.remove(); for (const l of used) { hot.delete(l); if (l.getAttribute('class') === 'hot') l.setAttribute('class', '') } }
    p.animate(at, { duration: (420 + Math.hypot(e[0] - s[0], e[1] - s[1]) * .9) * legs.length, easing: legs.length > 1 ? 'linear' : 'cubic-bezier(.45,0,.2,1)' }).finished.then(() => { end(); done() }, end)
  }
  /** Whoever misses a message gets it from someone connected who has it. */
  function sync() {
    let moved = 0
    for (let to = 0; to < 7; to++) if (used(to) && node(to).on && !(mode === 'relay' && to === MID)) for (const m of last()) {
      const n = node(to); if (n.has.has(m) || n.way.has(m)) continue
      const from = [MID, 0, 1, 2, 4, 5, KEEPER].find(f => f !== to && !(mode === 'relay' && f === MID) && linked(f, to) && node(f).has.has(m)); if (from === undefined) continue
      n.way.add(m); const was = mode
      setTimeout(() => fly(from, to, () => { n.way.delete(m); if (was !== mode) return; if (n.on && linked(from, to)) n.has.add(m); draw(); tell(); sync() }), calm ? 0 : 110 * moved++)
    }
  }
  let word = null
  function tell() {
    const people = nodes.filter((_, i) => i !== KEEPER), m = next - 1, having = people.filter(n => n.has.has(m)).length, on = people.filter(n => n.on), gaps = n => last().some(k => !n.has.has(k))
    let s
    if (mode === 'server') s = !mid.on ? 'Every computer is on, and nobody can send a thing. All they can do is wait for the server.' : !nodes[0].on ? 'You are closed. Open your computer to carry on.' : 'It works for as long as their server does. Turn it off.'
    else if (!on.length) s = nodes[KEEPER].on ? 'Everybody went home. The spare computer keeps the sealed messages for whoever comes back first.' : 'Everything is off. Each computer still has its own copy of all it received.'
    else if (mode === 'relay' && !mid.on) s = 'Nobody can reach anyone until a relay is back, but every computer still has its copy. You can read, search and write, and it goes out later.'
    else if (!nodes[0].on) s = having === 1 && nodes[0].has.has(m) && !nodes[KEEPER].has.has(m) ? 'Only you have the latest message, and you are closed. It goes out when you open again.' : 'You are closed. The others carry on without you.'
    else if (people.some(n => n.on && !n.has.has(m)) && nodes[0].has.has(m)) s = 'On its way.'
    else if (having === 1 && nodes[KEEPER].has.has(m)) s = 'You have it, and so does the spare computer. It passes the message on when someone opens theirs, even if you have left.'
    else if (having === 1) s = 'You are on your own. You can still read, search and write. It goes out when somebody is back.'
    else if (having < 5) s = `The latest message is on ${having} of 5 people’s computers. ${people.filter(n => !n.has.has(m)).map(n => n.name).join(' and ')} will get it from any of them.`
    else if (people.some(n => n.on && gaps(n))) s = 'Catching up.'
    else s = mode === 'relay' ? 'These computers cannot reach each other directly, so a relay passes the sealed messages on. It sees internet addresses, not messages.' : on.length < 5 ? 'On all 5 people’s computers. The closed ones already had it.' : 'On all 5 people’s computers. Close one, then send something.'
    if (s !== word) say.textContent = word = s
  }
  const pass = () => { draw(); tell(); sync() }
  function send(from = 0) {
    if (mode === 'server' && !linked(from, MID)) return
    const mine = lines.filter(l => l[0] === from); turn[from] = (turn[from] ?? 0) + 1; said[next] = mine[turn[from] % mine.length]
    node(from).has.add(next); if (mode === 'server') for (const n of [...nodes, mid]) n.has.add(next)
    next++; if (mode === 'server') { fly(from, MID, () => [0, 1, 2, 4, 5].forEach(i => { if (i !== from && linked(i, MID)) fly(MID, i, () => {}) })); draw(); tell() } else pass()
  }
  function flip(i) { const n = node(i); n.on = !n.on; pass() }
  sendB.onclick = () => { touched = true; if (!nodes[0].on) nodes[0].on = true; send() }
  cutB.onclick = () => {
    touched = true
    if (mode !== 'peer') return flip(MID)
    const any = nodes.some((n, i) => i && i !== KEEPER && n.on)
    nodes.forEach((n, i) => { if (i) n.on = !any }); nodes[0].on = true
    pass()
  }
  modes.forEach(b => { b.onclick = () => {
    touched = true; mode = b.dataset.mode; modes.forEach(x => x.setAttribute('aria-pressed', String(x === b))); $$('.pkt', net).forEach(p => p.remove())
    for (const n of [...nodes, mid]) { n.on = true; n.has = all(); n.way.clear() }
    place(); pass()
  } })
  new ResizeObserver(place).observe(net)
  place(); pass()
  /* Until someone touches it, a colleague writes now and then. */
  new IntersectionObserver(([e]) => { seen = e.isIntersecting }, { threshold: .4 }).observe(net)
  if (!calm) setInterval(() => { if (seen && !touched && !document.hidden) send([1, 4, 2, 5][next % 4]) }, 3600)
}

/* ---------- The record ---------- */
{
  const words = $('#words'), box = $('#fields'), read = $('#read'), checks = $('#checks'), verdict = $('#verdict'), hexOf = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  let maker, raw, broken = '', seenBy = 'mate', turn = 0
  const ask = { signature: ['Signed by the device that sent it', 'The signature does not match'], id: ['Its name is the hash of its header', 'Its name no longer fits its header'], body: ['The sealed text matches its fingerprint', 'The sealed text was changed'], chain: ['Follows record 1 from the same device', 'Does not follow record 1'], key: ['Opens with the channel’s key', 'Asks for another key'] }
  const change = {
    clock: r => ({ ...r, head: swap(r.head, /"(\d{15})\./, (_, d) => `"${String(d - 3_600_000).padStart(15, '0')}.`) }),
    who: r => ({ ...r, head: swap(r.head, maker.me.id, 'W3nLiPretend' + maker.me.id.slice(12)) }),
    body: r => { const body = r.body.slice(); body[20] ^= 1; return { ...r, body } },
  }
  const swap = (b, a, z) => new TextEncoder().encode(new TextDecoder().decode(b).replace(a, z))
  const when = h => new Date(+h.slice(0, 15)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  async function draw() {
    const r = broken ? change[broken](raw) : raw, e = maker.read(r), all = maker.check(r), bad = all.filter(([, ok]) => !ok), text = seenBy === 'mate' ? await maker.open(r) : null
    checks.innerHTML = all.map(([n, ok]) => `<li class="${ok ? '' : 'bad'}">${icon(ok ? 'check' : 'x')}<span>${ask[n][ok ? 0 : 1]}</span></li>`).join('')
    verdict.className = 'verdict' + (bad.length ? ' bad' : '')
    verdict.innerHTML = bad.length ? `<b>Caught</b><span>${bad.length === 1 ? 'One check fails' : bad.length + ' checks fail'}, so every teammate’s computer refuses this record.</span>` : '<b>Unchanged since it was written</b><span>Any teammate’s computer can check this on its own.</span>'
    read.className = 'read' + (bad.length && seenBy === 'mate' ? ' bad' : '')
    read.innerHTML = seenBy === 'spare' ? `${icon('lock')}<div><b>It cannot read this</b><p class="muted">A spare computer has no key. It can check the signature, keep the record and pass it on. It sees which device wrote, when, and how much.</p></div>`
      : bad.length ? `${icon('x')}<div><b>Nothing is shown</b><p class="muted">The record is thrown away before anyone sees it.</p></div>`
        : `<img class="face" src="site/faces/maya.webp" alt=""><div><b>You</b><time>${when(e.hlc)}</time><p>${esc(JSON.parse(text).text) || '<span class="muted">An empty message</span>'}</p></div>`
    const hit = (k, v) => (broken === k ? `<mark>${v}</mark>` : v), body = hexOf(r.body), at = 40
    box.innerHTML = [
      ['stream', e.stream, 'Which conversation. A random name that says nothing.'],
      ['dev', hit('who', e.dev), 'Which device wrote it. The name comes from its keys.', 'who'],
      ['seq', e.seq, 'Its second record in this conversation.'],
      ['prev', e.prev, 'The record before it. If one goes missing, it shows.'],
      ['hlc', hit('clock', e.hlc), 'When, in an order all computers agree on.', 'clock'],
      ['key', e.key, 'Which key opens the text. Never the key itself.'],
      ['bodyHash', e.bodyHash, `The fingerprint of the sealed text, ${e.bodyLen} bytes.`],
      ['signature', `<span class="cut">${hexOf(r.sig)}</span>`, 'Made over everything above with the device’s own key.'],
      ['body', `<span class="cut">${broken === 'body' ? `${body.slice(0, at)}<mark>${body.slice(at, at + 2)}</mark>${body.slice(at + 2)}` : body}</span>`, 'Your message, sealed. Its length shows, its words do not.', 'body'],
    ].map(([k, v, m, b]) => `<div class="${b && b === broken ? 'hit' : ''}"><dt>${k}</dt><dd class="v">${v}</dd><dd class="m">${m}</dd></div>`).join('')
  }
  async function make() {
    const mine = ++turn, r = await maker.make(words.value); if (mine !== turn) return
    raw = r; press(''); await draw()
  }
  const press = k => { broken = k; $$('[data-break]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.break === k))) }
  $$('[data-break]').forEach(b => { b.onclick = () => { if (!raw) return; press(broken === b.dataset.break ? '' : b.dataset.break); void draw() } })
  $$('[data-seen]').forEach(b => { b.onclick = () => { seenBy = b.dataset.seen; $$('[data-seen]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); if (raw) void draw() } })
  words.addEventListener('input', () => { if (maker) void make() })
  /* The code is fetched when the section comes near. */
  new IntersectionObserver(async (es, o) => {
    if (!es.some(e => e.isIntersecting)) return
    o.disconnect()
    try { const { Maker } = await import('./record.js'); maker = new Maker(); await make() } catch { verdict.className = 'verdict bad'; verdict.innerHTML = '<b>This browser cannot run it</b><span>It needs a recent browser and a secure page.</span>' }
  }, { rootMargin: '900px' }).observe($('#record'))
}

/* ---------- Copy ---------- */
$('#copy').onclick = async e => {
  const b = e.currentTarget
  try { await navigator.clipboard.writeText($('#cmd').textContent); b.textContent = 'Copied' } catch { getSelection().selectAllChildren($('#cmd')); b.textContent = 'Press Ctrl C' }
  setTimeout(() => { b.textContent = 'Copy' }, 1800)
}
