/* The hero window: a saved copy of the real interface. Choosing a message tells the page which proof to show. */
const list = document.querySelector('.msgs > .scroll'), all = [...document.querySelectorAll('.msg[data-m]')], to = location.origin === 'null' ? '*' : location.origin
/* scrollIntoView would move the whole page as well, so the list is moved by hand. */
const reveal = m => {
  const a = m.getBoundingClientRect(), b = list.getBoundingClientRect()
  if (a.top < b.top + 12) list.scrollTop -= b.top + 12 - a.top; else if (a.bottom > b.bottom) list.scrollTop += Math.min(a.bottom - b.bottom, a.top - b.top - 12)
}
const end = () => { list.scrollTop = list.scrollHeight; const m = document.querySelector('.msg.picked'); if (m) reveal(m) }
document.fonts.ready.then(end); addEventListener('load', end); addEventListener('resize', end)
const pick = (m, tell) => {
  for (const x of all) { x.classList.toggle('picked', x === m); x.setAttribute('aria-pressed', String(x === m)) }
  if (tell) parent.postMessage({ muster: 'pick', id: m.dataset.m }, to)
}
for (const m of all) {
  m.tabIndex = 0; m.setAttribute('role', 'button'); m.setAttribute('aria-label', 'Show the proof of: ' + m.innerText.replace(/\s+/g, ' ').slice(0, 80))
  m.onclick = e => { e.preventDefault(); pick(m, true) }
  m.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(m, true) } }
}
addEventListener('message', e => {
  if (e.source !== parent || e.data?.muster !== 'show') return
  const m = all.find(x => x.dataset.m === e.data.id); if (!m) return
  pick(m); reveal(m)
})
parent.postMessage({ muster: 'window' }, to)
