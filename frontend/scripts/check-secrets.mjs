#!/usr/bin/env node
// Secret leakage guard (design D13 / task 8.1).
// Scans the built frontend bundle (frontend/dist) for private keys, credential
// patterns and literal values configured in the local .env file. Never logs
// the matched value or a secret-bearing line.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const frontendDir = resolve(scriptDir, '..')
const repoRoot = resolve(frontendDir, '..')

const args = process.argv.slice(2)
let distDir = join(frontendDir, 'dist')
let envPath = join(repoRoot, '.env')
let selfTest = false
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--dist' && args[i + 1]) {
    distDir = resolve(process.cwd(), args[i + 1])
    i++
  } else if (args[i] === '--env' && args[i + 1]) {
    envPath = resolve(process.cwd(), args[i + 1])
    i++
  } else if (args[i] === '--self-test') {
    selfTest = true
  }
}

const PATTERNS = [
  { name: 'private-key-block', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { name: 'aws-access-key-id', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'openai-style-key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9._-]{24,}\b/ },
  { name: 'hardcoded-password', re: /\b(?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i }
]

const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.json', '.map', '.txt', '.svg'])

function walk(dir, out = []) {
  let entries
  try { entries = readdirSync(dir) } catch (e) { return out }
  for (const name of entries) {
    const full = join(dir, name)
    let st
    try { st = statSync(full) } catch (e) { continue }
    if (st.isDirectory()) walk(full, out)
    else if (!name.includes('.') || TEXT_EXT.has(extname(name))) out.push(full)
  }
  return out
}

function parseEnvValues(path) {
  const values = []
  if (!existsSync(path)) return values
  const raw = readFileSync(path, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!value || value.length < 6) continue
    if (/^(changeme|change-me|example|placeholder|<.*>|\$\{.*\})$/i.test(value)) continue
    values.push({ key, value })
  }
  return values
}

function scanText(label, text, envValues) {
  const findings = []
  const lineStarts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lineStarts.push(i + 1)
  }
  const lineOf = (idx) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= idx) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
  for (const p of PATTERNS) {
    const re = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : p.re.flags + 'g')
    let m
    while ((m = re.exec(text))) {
      findings.push({ file: label, line: lineOf(m.index), rule: p.name })
      if (m.index === re.lastIndex) re.lastIndex++
    }
  }
  for (const { key, value } of envValues) {
    let from = 0
    while (true) {
      const idx = text.indexOf(value, from)
      if (idx === -1) break
      findings.push({ file: label, line: lineOf(idx), rule: `env-value:${key}` })
      from = idx + Math.max(1, value.length)
    }
  }
  return findings
}

function scanDir(dir, envValues) {
  const files = walk(dir)
  if (!files.length) return { files, findings: [] }
  let findings = []
  for (const full of files) {
    let text
    try { text = readFileSync(full, 'utf8') } catch (e) { continue }
    findings = findings.concat(scanText(relative(dir, full), text, envValues))
  }
  return { files, findings }
}

function runSelfTest() {
  const samples = [
    ['seeded-key.txt', '-----BEGIN RSA PRIVATE KEY-----\\nMIIE...'],
    ['seeded-env.js', 'const SECRET_VALUE = "s3cr3t-token-value-123";'],
    ['seeded-aws.js', 'const k = "AKIAABCDEFGHIJKLMNOP";']
  ]
  let ok = true
  for (const [name, text] of samples) {
    const envValues = name === 'seeded-env.js' ? [{ key: 'AI_SSH_PASS', value: 's3cr3t-token-value-123' }] : []
    const findings = scanText(name, text, envValues)
    if (!findings.length) {
      console.error(`check:secrets self-test FAILED: sample ${name} was not detected`)
      ok = false
    } else {
      console.log(`check:secrets self-test: seeded sample ${name} caught (${findings.map((f) => f.rule).join(', ')})`)
    }
  }
  if (!ok) process.exit(1)
  console.log('check:secrets self-test OK: all seeded leaks detected without printing values')
}

if (selfTest) {
  runSelfTest()
  process.exit(0)
}

if (!existsSync(distDir)) {
  console.error(`check:secrets: dist directory not found: ${distDir} (run npm run build first)`)
  process.exit(2)
}

const envValues = parseEnvValues(envPath)
const { files, findings } = scanDir(distDir, envValues)
if (findings.length) {
  console.error(`check:secrets: ${findings.length} potential secret finding(s) in built bundle:`)
  const seen = new Set()
  for (const f of findings.slice(0, 50)) {
    const line = `  ${f.file}:${f.line}  rule=${f.rule}`
    if (seen.has(line)) continue
    seen.add(line)
    console.error(line)
  }
  if (findings.length > 50) console.error(`  ... and ${findings.length - 50} more (values not logged)`)
  process.exit(1)
}
console.log(`check:secrets OK: ${files.length} dist file(s) scanned, ${envValues.length} configured env value(s) checked`)
