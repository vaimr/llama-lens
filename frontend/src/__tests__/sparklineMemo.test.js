import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import { nextTick } from 'vue'
import { createSparkMemo, sliceRecentSeries } from '../microchart'
import BarCard from '../components/BarCard.vue'

describe('createSparkMemo (tail-only memo)', () => {
  it('returns the cached array identity when the last timestamp is unchanged', () => {
    const memo = createSparkMemo(60)
    const a = memo({ ts: [10, 11, 12], values: [1, 2, 3] })
    // Same tail ts + length but a fresh object → must reuse the cache
    const b = memo({ ts: [10, 11, 12], values: [1, 2, 3] })
    expect(a).toBe(b)
  })

  it('recomputes when a new sample timestamp arrives', () => {
    const memo = createSparkMemo(60)
    const a = memo({ ts: [10, 11, 12], values: [1, 2, 3] })
    const b = memo({ ts: [10, 11, 13], values: [1, 2, 4] })
    expect(b).not.toBe(a)
    expect(b).toEqual([[10, 1], [11, 2], [13, 4]])
  })

  it('slices to the window relative to the newest sample', () => {
    const memo = createSparkMemo(60)
    const out = memo({ ts: [0, 30, 61, 62], values: [0, 1, 2, 3] })
    // anchor 62: 62-0 = 62 > 60 dropped; 62-30 = 32 kept
    expect(out).toEqual([[30, 1], [61, 2], [62, 3]])
  })

  it('keeps null values and resets on empty series', () => {
    const memo = createSparkMemo(60)
    const a = memo({ ts: [1, 2], values: [null, 3] })
    expect(a).toEqual([[1, null], [2, 3]])
    const empty = memo({ ts: [], values: [] })
    expect(empty).toEqual([])
    // after reset, the same series recomputes fresh
    const b = memo({ ts: [1, 2], values: [null, 3] })
    expect(b).toEqual([[1, null], [2, 3]])
  })

  it('matches sliceRecentSeries output', () => {
    const memo = createSparkMemo(60)
    const series = { ts: [5, 40, 90], values: [1, 2, 3] }
    expect(memo(series)).toEqual(sliceRecentSeries(series, 60))
  })
})

describe('BarCard sparkline path uses the tail memo', () => {
  it('renders the identical path when a push carries no new sample timestamp', async () => {
    const wrapper = mount(BarCard, {
      props: { title: 'Gen', value: 3, unit: 'tok/s', spark: [[1000, 1], [1001, 2], [1002, 3]] }
    })
    const d1 = wrapper.find('svg.barcard-spark path').attributes('d')
    expect(d1).toBeTruthy()

    // New array reference, same content/tail → memo cache → same path
    await wrapper.setProps({ spark: [[1000, 1], [1001, 2], [1002, 3]] })
    await nextTick()
    expect(wrapper.find('svg.barcard-spark path').attributes('d')).toBe(d1)

    // New tail timestamp → recompute → different path
    await wrapper.setProps({ spark: [[1000, 1], [1001, 2], [1003, 9]] })
    await nextTick()
    expect(wrapper.find('svg.barcard-spark path').attributes('d')).not.toBe(d1)
    wrapper.unmount()
  })

  it('renders no path for empty spark data', () => {
    const wrapper = mount(BarCard, { props: { title: 'Gen', value: 0, spark: [] } })
    expect(wrapper.find('svg.barcard-spark').exists()).toBe(false)
    wrapper.unmount()
  })
})