#!/usr/bin/env node
// Token discipline guard (design D3 / tasks 2.1).
// Fails when frontend components/views/global CSS hardcode raw colors instead
// of semantic tokens (var(...) / color-mix(...)) or when non-token theme CSS
// embeds color literals outside custom-property declarations.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const defaultRoot = resolve(scriptDir, '..', 'src')

const args = process.argv.slice(2)
let root = defaultRoot
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root' && args[i + 1]) {
    root = resolve(process.cwd(), args[i + 1])
    i++
  }
}

const SKIP_DIRS = new Set(['node_modules', '__tests__', 'dist', '.git', 'locales'])
// Theme token definition files own the raw palette by design.
const SKIP_FILES = new Set([
  'theme/index.js',
  'theme/echarts-dark.js'
])

function walk(dir, out = []) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch (e) {
    return out
  }
  for (const name of entries) {
    const full = join(dir, name)
    let st
    try { st = statSync(full) } catch (e) { continue }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue
      walk(full, out)
    } else if (/\.(vue|css)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
}

// Constant raw color literals: #rgb/#rrggbb/#rrggbbaa, rgb()/rgba()/hsl()/hsla()
// with numeric first arguments. Dynamic template strings such as rgba(${r},...)
// are intentionally not matched.
const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g
const FUNC_RE = /\b(?:rgba?|hsla?)\(\s*\d[^)]*\)/g

function scanVue(rel, text) {
  const findings = []
  // CSS inside <style> blocks: allow custom-property declarations.
  const withoutComments = stripCssComments(text)
  const lines = withoutComments.split(/\r?\n/)
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (/^--[\w-]+\s*:/.test(trimmed)) return // token declaration
    const hits = []
    let m
    HEX_RE.lastIndex = 0
    while ((m = HEX_RE.exec(line))) hits.push(m[0])
    FUNC_RE.lastIndex = 0
    while ((m = FUNC_RE.exec(line))) hits.push(m[0])
    for (const hit of hits) {
      findings.push({ file: rel, line: idx + 1, match: hit })
    }
  })
  return findings
}

function scanCss(rel, text) {
  // Token definition files (theme/*.css) may declare custom properties with
  // raw palette values; usage elsewhere in the same file must stay tokenized.
  const withoutComments = stripCssComments(text)
  const lines = withoutComments.split(/\r?\n/)
  const findings = []
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('--') && /^--[\w-]+\s*:/.test(trimmed)) return
    const hits = []
    let m
    HEX_RE.lastIndex = 0
    while ((m = HEX_RE.exec(line))) hits.push(m[0])
    FUNC_RE.lastIndex = 0
    while ((m = FUNC_RE.exec(line))) hits.push(m[0])
    for (const hit of hits) {
      findings.push({ file: rel, line: idx + 1, match: hit })
    }
  })
  return findings
}

function runSelfTest() {
  const seeded = [
    ['seeded-hex.vue', '.x { color: #ff00aa; }'],
    ['seeded-rgba.css', '.x { background: rgba(1, 2, 3, 0.5); }']
  ]
  let ok = true
  for (const [name, text] of seeded) {
    const hits = name.endsWith('.vue') ? scanVue(name, text) : scanCss(name, text)
    if (!hits.length) {
      console.error(`check:tokens self-test FAILED: seeded sample ${name} was not detected`)
      ok = false
    } else {
      console.log(`check:tokens self-test: seeded sample ${name} caught (${hits[0].match})`)
    }
  }
  const tokenDecl = scanCss('token.css', ':root {\n  --x: #ff00aa;\n}')
  if (tokenDecl.length) {
    console.error('check:tokens self-test FAILED: token declaration should be allowed')
    ok = false
  }
  if (!ok) process.exit(1)
  console.log('check:tokens self-test OK: raw color literals detected, token declarations allowed')
}

if (args.includes('--self-test')) {
  runSelfTest()
  process.exit(0)
}

function main() {
  const files = walk(root)
  if (!files.length) {
    console.error(`check:tokens: no .vue/.css files found under ${root}`)
    process.exit(2)
  }
  let findings = []
  for (const full of files) {
    const rel = relative(root, full)
    if (SKIP_FILES.has(rel)) continue
    const text = readFileSync(full, 'utf8')
    if (rel.endsWith('.vue')) findings = findings.concat(scanVue(rel, text))
    else findings = findings.concat(scanCss(rel, text))
  }
  if (findings.length) {
    console.error(`check:tokens: ${findings.length} raw color literal(s) found:`)
    for (const f of findings.slice(0, 80)) {
      console.error(`  ${f.file}:${f.line}  raw color ${f.match}`)
    }
    if (findings.length > 80) console.error(`  ... and ${findings.length - 80} more`)
    process.exit(1)
  }
  console.log(`check:tokens OK: ${files.length} file(s) scanned under ${relative(process.cwd(), root) || root}`)
}

main()
