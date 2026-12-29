import { fmtNum, fmtTokens } from './utils'
import { formatNumber } from './format'

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

function isText(v) {
  return v !== null && v !== undefined && String(v).trim() !== ''
}

// Request lifecycle classification from the fields basalt actually exposes.
// Unknown/missing finish is treated as active (not fabricated as success).
export function requestCategory(r) {
  const finish = String((r && r.finish) || '').trim().toLowerCase()
  if (!finish || finish === 'active' || finish === 'running' ||
      finish === 'pending' || finish === 'queued') return 'active'
  if (/(error|fail|abort|cancel|timeout|reject)/.test(finish)) return 'error'
  return 'ok'
}

export function requestKey(r) {
  if (!r) return ''
  if (isText(r.id)) return String(r.id)
  if (isNum(r.time)) return `t${r.time}-${isNum(r.slot) ? r.slot : 'x'}`
  return ''
}

// All / Active / Errors + free-text search over fields the server supplied.
export function filterRequests(requests, filter = 'all', query = '') {
  const list = Array.isArray(requests) ? requests : []
  const q = String(query || '').trim().toLowerCase()
  return list.filter((r) => {
    if (!r || typeof r !== 'object') return false
    if (filter === 'active' && requestCategory(r) !== 'active') return false
    if (filter === 'errors' && requestCategory(r) !== 'error') return false
    if (!q) return true
    const hay = [r.id, r.path, r.model, r.finish, r.slot]
      .filter((v) => isText(v))
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

export function requestCounts(requests) {
  const list = Array.isArray(requests) ? requests : []
  let active = 0
  let errors = 0
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const c = requestCategory(r)
    if (c === 'active') active += 1
    else if (c === 'error') errors += 1
  }
  return { all: list.length, active, errors }
}

// Compact "last request" strip under the hero numbers. Every part is gated on
// a field the backend actually sent; no placeholders for unknown values.
export function lastRequestParts(req, t) {
  if (!req || typeof req !== 'object') return []
  const parts = []
  if (isNum(req.prompt_tokens)) {
    parts.push(t('lastRequest.prompt', { n: fmtNum(req.prompt_tokens) }))
  }
  if (isNum(req.prompt_ms)) {
    parts.push(t('lastRequest.read', { s: formatNumber(req.prompt_ms / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }))
  }
  if (isNum(req.prompt_tokens) && req.prompt_tokens > 0 && isNum(req.reused)) {
    const pct = Math.max(0, Math.min(100, (req.reused / req.prompt_tokens) * 100))
    parts.push(t('lastRequest.cached', { pct: formatNumber(pct, { maximumFractionDigits: 0 }) }))
  }
  if (isNum(req.output_tokens)) {
    parts.push(t('lastRequest.output', { n: fmtNum(req.output_tokens) }))
  }
  if (isNum(req.decode_tok_s)) {
    parts.push(t('lastRequest.rate', { rate: formatNumber(req.decode_tok_s, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }))
  }
  if (isNum(req.ttft_s)) {
    parts.push(t('lastRequest.ttft', { s: formatNumber(req.ttft_s, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }))
  }
  return parts
}

// llama.cpp fallback: the log poller keeps the last prompt line it saw.
export function lastPrefillParts(lastPrefill, now, t) {
  if (!lastPrefill || typeof lastPrefill !== 'object') return []
  const parts = []
  if (isNum(lastPrefill.n_tokens)) {
    parts.push(t('lastRequest.prompt', { n: fmtTokens(lastPrefill.n_tokens) }))
  }
  if (isNum(lastPrefill.speed)) {
    parts.push(t('lastRequest.rate', { rate: formatNumber(lastPrefill.speed, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }))
  }
  if (isNum(lastPrefill.ts) && isNum(now) && now >= lastPrefill.ts) {
    parts.push(t('lastRequest.ago', { s: formatNumber(now - lastPrefill.ts, { maximumFractionDigits: 0 }) }))
  }
  return parts
}
