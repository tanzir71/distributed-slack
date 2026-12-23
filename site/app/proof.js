/* The panel beside the hero window: one saved proof for each message. */
const all = [...document.querySelectorAll('[data-for]')], to = location.origin === 'null' ? '*' : location.origin, [prev, next] = document.querySelectorAll('.head button')
let at = 0
const show = i => { at = (i + all.length) % all.length; all.forEach((e, n) => { e.hidden = n !== at }); document.querySelector('#proofs').scrollTop = 0 }
const step = d => { show(at + d); parent.postMessage({ muster: 'pick', id: all[at].dataset.for }, to) }
prev.onclick = () => step(-1); next.onclick = () => step(1)
document.querySelectorAll('#proofs button, #proofs a').forEach(e => { e.tabIndex = -1 })
document.querySelectorAll('#proofs summary').forEach(e => { e.onclick = null })
addEventListener('message', e => { if (e.source === parent && e.data?.muster === 'show') { const i = all.findIndex(x => x.dataset.for === e.data.id); if (i >= 0) show(i) } })
parent.postMessage({ muster: 'proof', ids: all.map(e => e.dataset.for) }, to)
