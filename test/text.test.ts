import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromDoc, parse, plain, toDoc, type Names } from '../src/ui/text.ts'

const n: Names = { people: [{ id: 'p1', name: 'Wen Li' }, { id: 'p2', name: 'Wen' }], channels: [{ id: 'c1', name: 'site-visits' }], emoji: new Set(['crane']) }
const flat = (s: string) => JSON.stringify(parse(s, n))

test('formatting survives the trip through the editor', () => {
  for (const s of [
    'Plain words', '**bold** and _slanted_ and ~~gone~~', 'Run `npm test` first', '```js\nconst a = 1\n```', '> quoted\n> twice', '- one\n- two\n  - deeper', '1. first\n2. second', '- [ ] open\n- [x] done',
    '@Wen Li see #site-visits', '[the plan](https://example.com/a_(b))'.replace('_(b)', ''), 'https://example.com/path?q=1', '# Heading', 'a\n\nb', 'snake_case_name and 2*3*4',
  ]) assert.equal(fromDoc(toDoc(s, n)), s)
})
test('the longest name wins, and an unknown one stays text', () => {
  assert.match(flat('@Wen Li, hello'), /"id":"p1"/)
  assert.match(flat('@Wen, hello'), /"id":"p2"/)
  assert.doesNotMatch(flat('@Nobody mail@wen.example #nope'), /"t":"(at|ch)"/)
})
test('only web and mail addresses become links', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x']) assert.doesNotMatch(flat(`[click](${bad}) ${bad}`), /"t":"link"/)
  assert.match(flat('see https://example.com/a, or not'), /"href":"https:\/\/example\.com\/a"/)
})
test('hostile messages neither crash nor freeze anyone', () => {
  const N = 40_000
  for (const [name, s] of Object.entries({
    quotes: '>'.repeat(N), 'spaced quotes': '> '.repeat(N / 2), stars: '**a '.repeat(N / 4), 'single stars': '*a '.repeat(N / 3), tildes: '~~a '.repeat(N / 4), underscores: '_a '.repeat(N / 3), ticks: '`a\n'.repeat(N / 3), brackets: '[a'.repeat(N / 2), 'link starts': '[a]('.repeat(N / 4),
    fences: '```a\n'.repeat(N / 5), lists: Array.from({ length: 280 }, (_, i) => ' '.repeat(i) + '- a').join('\n').slice(0, N), ats: '@Wen'.repeat(N / 4), backslashes: '\\'.repeat(N), nested: '**'.repeat(N / 4) + 'a' + '**'.repeat(N / 4), colons: ':a'.repeat(N / 2), blank: '\n'.repeat(N), spaces: ' '.repeat(N) + 'x', dots: 'https://a' + '.'.repeat(N),
  })) for (const [what, f] of [['reading', () => parse(s, n)], ['shortening', () => plain(s)], ['editing', () => toDoc(s, n)]] as const) {
    const t = performance.now()
    f()
    const ms = performance.now() - t
    assert.ok(ms < 400, `${what} "${name}" took ${ms.toFixed(0)} ms`)
  }
})
