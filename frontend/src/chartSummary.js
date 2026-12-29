import { t } from './i18n'
import { formatNumber, formatTime } from './format'

function numericValues(series) {
  if (!series || !Array.isArray(series.ts) || !Array.isArray(series.values)) return []
  const out = []
  for (let i = 0; i < series.ts.length; i++) {
    const v = series.values[i]
    if (v !== null && v !== undefined && Number.isFinite(Number(v))) out.push(Number(v))
  }
  return out
}

// Returns a summary for one or more series. For multi-series charts, the
// summary aggregates all finite values so screen-reader users still get a
// meaningful trend description.
export function summarizeSeries(series, { decimals = 1, points = 20 } = {}) {
  const list = Array.isArray(series) ? series : [series]
  const all = []
  const rows = []
  for (const s of list) {
    if (!s) continue
    const vals = numericValues(s)
    for (const v of vals) all.push(v)
    const ts = Array.isArray(s.ts) ? s.ts : []
    const values = Array.isArray(s.values) ? s.values : []
    for (let i = 0; i < ts.length; i++) {
      const v = values[i]
      if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
        rows.push({ ts: ts[i], value: Number(v), series: s.name || '' })
      }
    }
  }
  if (!all.length) {
    return {
      empty: true, latest: null, avg: null, min: null, max: null, trend: 'flat',
      recent: [], summary: t('charts.no_data')
    }
  }
  const first = all[0]
  const latest = all[all.length - 1]
  const min = Math.min(...all)
  const max = Math.max(...all)
  const avg = all.reduce((a, b) => a + b, 0) / all.length
  let trend = 'flat'
  if (Math.abs(latest - first) > 1e-9 && max - min > 1e-9) {
    trend = latest > first ? 'up' : 'down'
  }
  const recent = rows.slice(-points)
  return {
    empty: false,
    latest,
    avg,
    min,
    max,
    trend,
    recent,
    count: all.length,
    decimals
  }
}

export function localizedSummary(series, { title = '', window = '', unit = '', decimals = 1, points = 20 } = {}) {
  const s = summarizeSeries(series, { decimals, points })
  const trend = t(`charts.trend_${s.trend}`)
  const fmt = (v) => (v === null || v === undefined ? '—' : `${formatNumber(v, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${unit ? ` ${unit}` : ''}`)
  if (s.empty) {
    return { ...s, summary: `${title}${window ? ` (${t('charts.window', { window })})` : ''}: ${t('charts.no_data')}`, trendLabel: trend }
  }
  const base = t('charts.summary', {
    title: title || t('charts.value'),
    latest: fmt(s.latest),
    avg: fmt(s.avg),
    min: fmt(s.min),
    max: fmt(s.max),
    trend
  })
  const summary = window ? `${base} (${t('charts.window', { window })})` : base
  return { ...s, summary, trendLabel: trend }
}

export function sparkSummary(series, { title = '', unit = '', decimals = 1 } = {}) {
  const s = summarizeSeries(series, { decimals })
  const trend = t(`charts.trend_${s.trend}`)
  const fmt = (v) => (v === null || v === undefined ? '—' : `${formatNumber(v, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${unit ? ` ${unit}` : ''}`)
  if (s.empty) return `${title}: ${t('charts.no_data')}`
  return t('charts.spark_summary', {
    title: title || t('charts.value'),
    latest: fmt(s.latest),
    avg: fmt(s.avg),
    min: fmt(s.min),
    max: fmt(s.max),
    trend
  })
}

export function formatRecentTimestamp(ts) {
  return formatTime(ts)
}
