import { shallowRef, markRaw } from 'vue'

// Plain ring buffer for time-series samples. Deliberately non-reactive:
// callers hold it outside Vue's reactive graph and expose only summary
// fields / revision via a shallowRef.
export class RingBuffer {
  constructor(capacity = 4096) {
    this.capacity = Math.max(2, capacity | 0)
    this.ts = []
    this.values = []
    this.revision = 0
  }

  push(ts, value) {
    this.ts.push(ts)
    this.values.push(value)
    if (this.ts.length > this.capacity) {
      const drop = this.ts.length - this.capacity
      this.ts.splice(0, drop)
      this.values.splice(0, drop)
    }
    this.revision += 1
    return this
  }

  get length() {
    return this.ts.length
  }

  last() {
    const n = this.ts.length
    if (!n) return { ts: null, value: null }
    return { ts: this.ts[n - 1], value: this.values[n - 1] }
  }

  sliceRecent(windowSec, now) {
    const n = this.ts.length
    if (!n) return []
    const anchor = now !== undefined ? now : this.ts[n - 1]
    const out = []
    for (let i = 0; i < n; i++) {
      if (anchor - this.ts[i] > windowSec) continue
      const v = this.values[i]
      out.push([this.ts[i], v === undefined ? null : v])
    }
    return out
  }

  fromArrays(ts, values) {
    this.ts = Array.isArray(ts) ? ts.slice() : []
    this.values = Array.isArray(values) ? values.slice() : []
    if (this.ts.length > this.capacity) {
      this.ts = this.ts.slice(this.ts.length - this.capacity)
      this.values = this.values.slice(this.values.length - this.capacity)
    }
    this.revision += 1
  }

  toSeries() {
    return { ts: this.ts, values: this.values }
  }
}

// Store for host history payloads. Raw series live in a plain Map (not
// reactive); reactive consumers watch `state` (shallowRef) which only tracks
// revision + latest sample metadata, so dependency count stays constant as
// history grows.
export function createHistoryStore(capacity = 4096) {
  const raw = new Map()
  const rawState = { revision: 0, lastTs: null, lastValue: null, window: null }
  const state = shallowRef(rawState)

  function seriesFor(name) {
    let buf = raw.get(name)
    if (!buf) {
      buf = new RingBuffer(capacity)
      raw.set(name, buf)
    }
    return buf
  }

  function applySeries(name, ts, values) {
    const buf = seriesFor(name)
    buf.fromArrays(ts, values)
    return buf
  }

  // Recompute last-sample metadata, bump the revision and publish a fresh
  // shallow snapshot (one reactive trigger per mutation, independent of how
  // many samples moved).
  function syncState() {
    let lastTs = rawState.lastTs
    let lastValue = rawState.lastValue
    for (const buf of raw.values()) {
      const l = buf.last()
      if (l.ts !== null && (lastTs === null || l.ts > lastTs)) {
        lastTs = l.ts
        lastValue = l.value
      }
    }
    rawState.revision += 1
    rawState.lastTs = lastTs
    rawState.lastValue = lastValue
    state.value = { ...rawState } // new shallow snapshot, triggers once per call
  }

  function setSeries(name, ts, values) {
    const buf = applySeries(name, ts, values)
    syncState()
    return buf
  }

  function ingest(payload) {
    if (!payload || typeof payload !== 'object') return
    if (Array.isArray(payload.series)) {
      // Legacy array-of-series shape support
      for (const s of payload.series) {
        if (!s || !s.name) continue
        applySeries(s.name, s.ts, s.values)
      }
    } else if (payload.series && typeof payload.series === 'object') {
      for (const [name, s] of Object.entries(payload.series)) {
        if (!s) continue
        applySeries(name, s.ts, s.values)
      }
    }
    rawState.window = payload.window ?? rawState.window
    syncState()
  }

  function clear() {
    raw.clear()
    rawState.revision += 1
    rawState.lastTs = null
    rawState.lastValue = null
    state.value = { ...rawState }
  }

  // Returns a plain, non-proxied series object for chart consumption.
  function getSeries(name) {
    const buf = raw.get(name)
    if (!buf) return null
    return markRaw({ ts: buf.ts, values: buf.values })
  }

  function getRaw(name) {
    return raw.get(name) || null
  }

  function recent(name, windowSec = 60) {
    const buf = raw.get(name)
    return buf ? buf.sliceRecent(windowSec) : []
  }

  function summary(name) {
    const buf = raw.get(name)
    if (!buf || !buf.length) return { latest: null, avg: null, min: null, max: null, trend: 'flat' }
    let min = Infinity
    let max = -Infinity
    let sum = 0
    let count = 0
    for (const v of buf.values) {
      if (v === null || v === undefined || !Number.isFinite(Number(v))) continue
      const n = Number(v)
      sum += n
      count += 1
      if (n < min) min = n
      if (n > max) max = n
    }
    if (!count) return { latest: null, avg: null, min: null, max: null, trend: 'flat' }
    const l = buf.last().value
    const latest = l === null || l === undefined || !Number.isFinite(Number(l)) ? null : Number(l)
    return { latest, avg: sum / count, min, max, trend: 'flat', count }
  }

  return { state, ingest, setSeries, getSeries, getRaw, recent, summary, clear, raw }
}

// Tail-only sparkline memo: recompute only when the newest sample timestamp
// changes; unchanged sample timestamps reuse the cached array identity.
export function createTailMemo(windowSec = 60) {
  let lastTs = null
  let lastLen = -1
  let cached = []
  return function memo(series) {
    if (!series || !Array.isArray(series.ts) || !series.ts.length) {
      if (cached.length) {
        cached = []
        lastTs = null
        lastLen = -1
      }
      return cached
    }
    const len = series.ts.length
    const ts = series.ts[len - 1]
    if (ts === lastTs && len === lastLen) return cached
    lastTs = ts
    lastLen = len
    const out = []
    for (let i = 0; i < len; i++) {
      if (ts - series.ts[i] > windowSec) continue
      const v = series.values[i]
      out.push([series.ts[i], v === undefined ? null : v])
    }
    cached = out
    return cached
  }
}
