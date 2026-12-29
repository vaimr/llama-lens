import { ref, watch, onScopeDispose, isRef } from 'vue'
import { formatNumber, formatPercent, formatTime } from './format'
import { prefersReducedMotion } from './motion'

// ---------------- 格式化 ----------------
// Defensive numeric coercion for poller fields: unwrap {"value":…,"unit":…}
// shapes and reject anything non-finite so components never crash on
// vendor-formatted telemetry (e.g. AMD amd-smi power dicts).
export function asNum(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'object') return 'value' in v ? asNum(v.value) : null
  if (typeof v === 'string') {
    const n = Number(v.replace('%', '').trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function fmtNum(v, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return formatNumber(v, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function fmtBytes(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let n = Number(v)
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  const text = n >= 100 || i === 0
    ? formatNumber(n, { maximumFractionDigits: 0 })
    : formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return `${text} ${units[i]}`
}

export function fmtPct(v, digits = 1) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return formatPercent(v, digits)
}

export function fmtParams(n) {
  if (!n) return '—'
  if (n >= 1e9) return `${formatNumber(n / 1e9, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}B`
  if (n >= 1e6) return `${formatNumber(n / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`
  return String(n)
}

export function fmtTokens(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  n = Number(n)
  if (n >= 1e6) return `${formatNumber(n / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`
  if (n >= 1e3) {
    const digits = n >= 1e4 ? 0 : 1
    return `${formatNumber(n / 1e3, { minimumFractionDigits: digits, maximumFractionDigits: digits })}k`
  }
  return formatNumber(Math.round(n), { maximumFractionDigits: 0 })
}

export function fmtGB(mb) {
  if (mb === null || mb === undefined || Number.isNaN(mb)) return '—'
  return `${formatNumber(mb / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}G`
}

export function fmtDuration(s) {
  if (s === null || s === undefined || Number.isNaN(s)) return '—'
  s = Math.floor(s)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`
  if (m > 0) return `${m}m${String(sec).padStart(2, '0')}s`
  return `${sec}s`
}

export function fmtClock(ts) {
  if (!ts) return '—'
  return formatTime(ts)
}

export function fmtTimeShort(ts) {
  if (!ts) return '—'
  return formatTime(ts)
}

// ---------------- 阈值级别 ----------------
// alerts: [{metric, level, ...}]；返回某指标的最高级别
export function alertLevel(alerts, metricPrefix) {
  if (!alerts) return 'normal'
  let level = 'normal'
  for (const a of alerts) {
    if (metricPrefix && !a.metric.startsWith(metricPrefix)) continue
    if (a.level === 'danger') return 'danger'
    if (a.level === 'warn') level = 'warn'
  }
  return level
}

export function alertOf(alerts, metric) {
  if (!alerts) return null
  return alerts.find((a) => a.metric === metric) || null
}

// Threshold classification mirroring backend alerts.evaluate_alerts.
// thresholds: { metric: { warn, danger } }, invertedMetrics: iterable of keys
// where values below threshold trigger alerts (mtp).
export function metricLevel(value, key, thresholds, invertedMetrics = [], fallbackKey = null) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'normal'
  const v = Number(value)
  const map = thresholds || {}
  const entry = map[key] || (fallbackKey ? map[fallbackKey] : null)
  if (!entry) return 'normal'
  const warn = entry.warn
  const danger = entry.danger
  const inverted = Array.isArray(invertedMetrics)
    ? invertedMetrics.includes(key) || (fallbackKey && invertedMetrics.includes(fallbackKey))
    : !!(invertedMetrics && (invertedMetrics.has ? (invertedMetrics.has(key) || (fallbackKey && invertedMetrics.has(fallbackKey))) : (invertedMetrics[key] || (fallbackKey && invertedMetrics[fallbackKey]))))
  if (inverted) {
    if (danger !== undefined && danger !== null && v < danger) return 'danger'
    if (warn !== undefined && warn !== null && v < warn) return 'warn'
  } else {
    if (danger !== undefined && danger !== null && v >= danger) return 'danger'
    if (warn !== undefined && warn !== null && v >= warn) return 'warn'
  }
  return 'normal'
}

export const FALLBACK_THRESHOLDS = {
  gpu_util: { warn: 80, danger: 90 },
  gpu_mem: { warn: 85, danger: 95 },
  gpu_temp: { warn: 75, danger: 85 },
  gpu_power: { warn: 85, danger: 95 },
  cpu: { warn: 80, danger: 90 },
  mem: { warn: 85, danger: 95 },
  disk: { warn: 80, danger: 90 },
  ctx: { warn: 80, danger: 90 },
  mtp: { warn: 80, danger: 65 }
}

export const FALLBACK_INVERTED = ['mtp']

export function levelClassFor(level) {
  if (level === 'danger') return 'danger'
  if (level === 'warn') return 'warn'
  return ''
}

export function textClassFor(level) {
  if (level === 'danger') return 'lv-danger'
  if (level === 'warn') return 'lv-warn'
  return ''
}

// ---------------- 条形图动态量程（1/2/2.5/5 × 10^n 取整） ----------------
export function niceMax(v) {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return 10
  const exp = Math.floor(Math.log10(v))
  const base = Math.pow(10, exp)
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * base >= v) return m * base
  }
  return 10 * base
}

// ---------------- sparkline（内联 SVG 路径） ----------------
export function sparkPath(points, w = 120, h = 28, pad = 2) {
  if (!points || points.length < 2) return ''
  let min = Infinity
  let max = -Infinity
  for (const p of points) {
    const v = p[1]
    if (v === null || v === undefined) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return ''
  if (max - min < 1e-9) { min -= 1; max += 1 }
  const t0 = points[0][0]
  const t1 = points[points.length - 1][0]
  const span = Math.max(1e-9, t1 - t0)
  let d = ''
  let started = false
  for (const [t, v] of points) {
    if (v === null || v === undefined) { started = false; continue }
    const x = pad + ((t - t0) / span) * (w - pad * 2)
    const y = h - pad - ((v - min) / (max - min)) * (h - pad * 2)
    d += started ? ` L${x.toFixed(1)},${y.toFixed(1)}` : `M${x.toFixed(1)},${y.toFixed(1)}`
    started = true
  }
  return d
}

// ---------------- count-up 数字动画（300ms rAF） ----------------
export function useCountUp(target, duration = 300) {
  const value = ref(0)
  let raf = 0
  // target 可能是 ref/computed 或普通值；getter 必须解包，
  // 否则 watcher 追踪不到值变化（回调只触发一次且拿到 ref 对象）
  const getter = () => (isRef(target) ? target.value : target)
  watch(
    getter,
    (to) => {
      if (typeof to !== 'number' || Number.isNaN(to)) {
        value.value = to
        return
      }
      if (prefersReducedMotion()) {
        cancelAnimationFrame(raf)
        raf = 0
        value.value = to
        return
      }
      const from = typeof value.value === 'number' ? value.value : 0
      if (from === to) { value.value = to; return }
      const t0 = performance.now()
      cancelAnimationFrame(raf)
      const step = (now) => {
        const k = Math.min(1, (now - t0) / duration)
        const eased = 1 - Math.pow(1 - k, 3)
        value.value = from + (to - from) * eased
        if (k < 1) raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    },
    { immediate: true }
  )
  onScopeDispose(() => cancelAnimationFrame(raf))
  return value
}
