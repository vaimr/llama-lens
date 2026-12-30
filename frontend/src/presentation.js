import { heatColor } from './theme'
import { formatNumber } from './format'

function fmtSeconds(n) {
  const v = Number(n)
  if (!Number.isFinite(v) || v <= 0) return '1'
  return formatNumber(v, { minimumFractionDigits: 0, maximumFractionDigits: 1 })
}

// Hero speed qualifiers (design D-1): aggregation window + slot scope,
// composed from snapshot data and i18n strings.
export function composeSpeedQualifiers(llama, pushInterval, t, kind = 'gen') {
  const l = llama || {}
  const slots = Array.isArray(l.slots) ? l.slots : []
  const total = slots.length
  const active = slots.filter((s) => s && s.is_processing).length
  const windowText = kind === 'gen' && l.speed_source === 'log'
    ? t('hostDetail.qualifier_window_log')
    : t('hostDetail.qualifier_window_tick', { seconds: fmtSeconds(pushInterval) })
  const scopeText = total > 0
    ? t('hostDetail.qualifier_slots_scope', { active, total })
    : t('hostDetail.qualifier_all_slots')
  return [windowText, scopeText]
}

// Heat coloring (design D-2): current/best → ramp position; idle/unknown
// returns '' so the figure renders in the plain text color.
export function speedHeatRatio(current, best, active) {
  if (!active) return null
  if (current === null || current === undefined) return null
  if (best === null || best === undefined) return null
  const c = Number(current)
  const b = Number(best)
  if (!Number.isFinite(c) || !Number.isFinite(b) || c <= 0 || b <= 0) return null
  return Math.min(1, c / b)
}

export function speedHeatColor(current, best, active, theme) {
  const ratio = speedHeatRatio(current, best, active)
  if (ratio === null) return ''
  return heatColor(ratio, theme) || ''
}

export function anySlotProcessing(llama) {
  const slots = (llama && llama.slots) || []
  return slots.some((s) => s && s.is_processing)
}

export function formatAge(seconds, t) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return ''
  const s = Math.max(0, Math.round(seconds))
  return t('barCard.age_ago', { seconds: s })
}

// Data-source badge (design D-8): three derived labels
// log stream / API-synthesized / slot-diff fallback.
// logSynthesized (optional): true when the backend marks the log state as
// API-synthesized (add-gufo-support D10); only gufo consults it.
export function dataSourceKind({ logAvailable, backendType, speedSource, logSynthesized }) {
  if (backendType === 'basalt') return 'api'
  if (backendType === 'gufo') return logSynthesized ? 'api' : (logAvailable ? 'log' : 'fallback')
  if (logAvailable) return 'log'
  return 'fallback'
}
