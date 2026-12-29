import { describe, it, expect } from 'vitest'
import { computed, isReactive } from 'vue'
import { createHistoryStore, createTailMemo, RingBuffer } from '../historyStore'

function tsArray(n) {
  return Array.from({ length: n }, (_, i) => 1000 + i)
}
function valueArray(n) {
  return Array.from({ length: n }, (_, i) => i % 97)
}

describe('historyStore reactivity isolation (task 7.2 / design D10)', () => {
  it('returns raw, non-reactive series from getSeries', () => {
    const store = createHistoryStore()
    store.ingest({ series: { gen: { ts: [1, 2, 3], values: [4, 5, 6] } } })
    const s = store.getSeries('gen')
    expect(s).toBeTruthy()
    expect(isReactive(s)).toBe(false)
    expect(s.ts).toEqual([1, 2, 3])
    expect(s.values).toEqual([4, 5, 6])
    // underlying raw arrays are plain too
    expect(isReactive(store.getRaw('gen').ts)).toBe(false)
  })

  it('stays non-reactive after thousands of appended samples', () => {
    const store = createHistoryStore(8192)
    const N = 5000
    store.setSeries('gen', tsArray(N), valueArray(N))
    const s = store.getSeries('gen')
    expect(isReactive(s)).toBe(false)
    expect(s.ts).toHaveLength(N)
    expect(store.state.value.revision).toBeGreaterThan(0)
  })

  it('returns null for unknown series names', () => {
    const store = createHistoryStore()
    expect(store.getSeries('nope')).toBeNull()
  })

  it('bumps state revision per ingest while a revision-only computed tracks a constant dependency', () => {
    const store = createHistoryStore(8192)
    let runs = 0
    const rev = computed(() => {
      runs += 1
      return store.state.value.revision
    })

    // First read evaluates once (fresh store: revision 0)
    expect(rev.value).toBe(0)
    expect(runs).toBe(1)

    // 21 ingests, each carrying 5000 samples, read after every ingest:
    // exactly one re-evaluation per ingest regardless of sample count.
    const N = 5000
    for (let i = 1; i <= 21; i++) {
      store.ingest({ series: { gen: { ts: tsArray(N), values: valueArray(N) } } })
      expect(rev.value).toBe(i)
    }
    expect(store.state.value.revision).toBe(21)
    expect(runs).toBe(22) // initial read + one per ingest

    // The computed never reads raw arrays: mutating them directly (bypassing
    // ingest) must NOT trigger re-evaluation.
    const before = runs
    store.getRaw('gen').values.push(123)
    store.getRaw('gen').ts.push(99999)
    expect(rev.value).toBe(21)
    expect(runs).toBe(before)
  })

  it('exposes last timestamp/value metadata reactively', () => {
    const store = createHistoryStore()
    store.ingest({ series: { a: { ts: [10, 11], values: [1, 2] }, b: { ts: [12], values: [9] } } })
    const st = store.state.value
    expect(st.lastTs).toBe(12)
    expect(st.lastValue).toBe(9)
  })

  it('RingBuffer drops oldest samples beyond capacity and counts revisions', () => {
    const buf = new RingBuffer(4)
    for (let i = 0; i < 10; i++) buf.push(i, i * 2)
    expect(buf.length).toBe(4)
    expect(buf.ts).toEqual([6, 7, 8, 9])
    expect(buf.last()).toEqual({ ts: 9, value: 18 })
    expect(buf.revision).toBe(10)
  })
})

describe('createTailMemo (task 7.2)', () => {
  it('returns the same array identity for an unchanged last timestamp', () => {
    const memo = createTailMemo(60)
    const series = { ts: [10, 11, 12], values: [1, 2, 3] }
    const a = memo(series)
    const b = memo({ ts: [10, 11, 12], values: [1, 2, 3] })
    expect(a).toBe(b)
  })

  it('recomputes when a new sample arrives', () => {
    const memo = createTailMemo(60)
    const a = memo({ ts: [10, 11, 12], values: [1, 2, 3] })
    const b = memo({ ts: [10, 11, 13], values: [1, 2, 4] })
    expect(b).not.toBe(a)
    expect(b).toEqual([[10, 1], [11, 2], [13, 4]])
  })

  it('slices relative to the newest timestamp and handles empty input', () => {
    const memo = createTailMemo(60)
    const out = memo({ ts: [0, 30, 61], values: [0, 1, 2] })
    expect(out).toEqual([[30, 1], [61, 2]])
    expect(memo({ ts: [], values: [] })).toEqual([])
    expect(memo(null)).toEqual([])
  })
})