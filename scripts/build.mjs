/** Builds the interface and bundles the programs. Run with: npm run build */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { build as bundle } from 'esbuild'
import { build as vite } from 'vite'

const read = f => JSON.parse(readFileSync(new URL('../node_modules/emojibase-data/en/' + f, import.meta.url), 'utf8'))

/** One line per emoji: character, names, words to search by, and skin tone versions. */
function emoji() {
  const names = read('shortcodes/github.json')
  const list = read('data.json').filter(e => e.group !== undefined && e.group !== 2 && e.version <= 15).sort((a, b) => a.order - b.order).map(e => {
    const n = [names[e.hexcode] ?? e.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')].flat()
    return [e.emoji, e.group, n, [...new Set([e.label, ...(e.tags ?? [])])].join(' ').toLowerCase(), ...(e.skins ? [e.skins.filter(s => !Array.isArray(s.tone)).map(s => s.emoji)] : [])]
  })
  const text = JSON.stringify(list), file = new URL('../src/ui/emoji.json', import.meta.url)
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text)
}

const only = process.argv[2]
mkdirSync('dist', { recursive: true })
emoji()
const node = { bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['@number0/iroh', 'electron'], logLevel: 'warning', banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } }
const jobs = []
if (only !== 'node') jobs.push(vite({ logLevel: 'warn' }))
if (only !== 'ui') {
  const entry = { server: 'src/node/main.ts', keeper: 'src/keeper/cli.ts', bot: 'src/bot/cli.ts', main: 'src/electron/main.ts' }
  for (const [out, f] of Object.entries(entry)) if (existsSync(f)) jobs.push(bundle({ ...node, entryPoints: [f], outfile: `dist/${out}.mjs` }))
  cpSync('src/electron/icons', 'dist/icons', { recursive: true })
  if (existsSync('src/electron/preload.ts')) jobs.push(bundle({ ...node, banner: {}, format: 'cjs', entryPoints: ['src/electron/preload.ts'], outfile: 'dist/preload.cjs' }))
}
await Promise.all(jobs)
console.log('Built into dist/')
