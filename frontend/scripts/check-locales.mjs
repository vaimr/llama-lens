import { pathToFileURL } from 'node:url'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const locales = ['en', 'ru', 'zh']

function flatten(obj, prefix = '', out = new Set()) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flatten(v, key, out)
    } else {
      out.add(key)
    }
  }
  return out
}

const sets = {}
for (const loc of locales) {
  const mod = await import(pathToFileURL(resolve(root, 'src/locales', `${loc}.js`)).href)
  sets[loc] = flatten(mod.default)
}

const union = new Set()
for (const loc of locales) for (const k of sets[loc]) union.add(k)

let missing = 0
for (const loc of locales) {
  const gaps = [...union].filter((k) => !sets[loc].has(k)).sort()
  if (gaps.length) {
    missing += gaps.length
    console.error(`[${loc}] missing ${gaps.length} key(s):`)
    for (const k of gaps) console.error(`  - ${k}`)
  }
}

if (missing) {
  console.error(`Locale parity check FAILED: ${missing} missing key(s).`)
  process.exit(1)
}
console.log(`Locale parity OK: ${union.size} keys present in ${locales.join(', ')}.`)
