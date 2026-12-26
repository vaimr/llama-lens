// Hero micro-chart helpers (design D-3): slice existing history series to the
// last ~60s and memoize by sample timestamp so 1Hz pushes without a new sample
// do not invalidate the chart.
const EMPTY = []

export function sliceRecentSeries(series, windowSec = 60) {
  if (!series || !Array.isArray(series.ts) || !Array.isArray(series.values)) return EMPTY
  const ts = series.ts
  const values = series.values
  const n = ts.length
  if (!n) return EMPTY
  const anchor = ts[n - 1]
  const out = []
  for (let i = 0; i < n; i++) {
    if (anchor - ts[i] > windowSec) continue
    const v = values[i]
    out.push([ts[i], v === undefined ? null : v])
  }
  return out
}

export function createSparkMemo(windowSec = 60) {
  let lastTs = null
  let lastLen = -1
  let cached = EMPTY
  return function sparkMemo(series) {
    if (!series || !Array.isArray(series.ts) || !series.ts.length) {
      if (cached.length) {
        lastTs = null
        lastLen = -1
        cached = EMPTY
      }
      return cached
    }
    const len = series.ts.length
    const ts = series.ts[len - 1]
    if (ts === lastTs && len === lastLen) return cached
    lastTs = ts
    lastLen = len
    cached = sliceRecentSeries(series, windowSec)
    return cached
  }
}

// Nearest sample index for a pointer position given as x ratio 0..1 over the
// chart width. Prefers the nearest non-null sample so the readout never shows
// an empty gap when a value is adjacent.
export function nearestPointIndex(points, ratio) {
  if (!points || !points.length) return -1
  const r = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0))
  const t0 = points[0][0]
  const t1 = points[points.length - 1][0]
  const targetT = t0 + (t1 - t0) * r
  let best = -1
  let bestDist = Infinity
  for (let i = 0; i < points.length; i++) {
    const v = points[i][1]
    if (v === null || v === undefined) continue
    const d = Math.abs(points[i][0] - targetT)
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}
