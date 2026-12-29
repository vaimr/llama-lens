import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import { nextTick } from 'vue'

// Spy chart instance shared with the mocked theme module (hoisted so the
// vi.mock factory can reference it).
const mocks = vi.hoisted(() => {
  const setOption = vi.fn()
  return {
    setOption,
    chart: { setOption, resize: vi.fn(), dispose: vi.fn() }
  }
})

vi.mock('../theme/echarts-dark', () => ({
  baseOption: () => ({
    backgroundColor: 'transparent',
    xAxis: { type: 'time' },
    yAxis: { type: 'value' },
    tooltip: { trigger: 'axis' },
    grid: { left: 52 }
  }),
  lineSeries: (name, data, color, opts = {}) => ({
    name,
    type: 'line',
    data,
    lineStyle: { color },
    ...opts
  }),
  initChart: () => mocks.chart,
  gaugeOption: () => ({ __gauge: true, series: [] })
}))

import TrendChart, { buildUpdateSeries } from '../components/TrendChart.vue'
import { themeState } from '../theme'
import { setLocale } from '../i18n'

function stubResizeObserver() {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

function series(ts, values, extra = {}) {
  return [{ name: 'gen', ts, values, ...extra }]
}

async function mountTrend(props = {}) {
  const wrapper = mount(TrendChart, {
    props: { title: 'Gen speed', unit: 'tok/s', series: series([100, 101, 102], [10, 20, 30]), ...props }
  })
  await nextTick()
  await nextTick()
  return wrapper
}

describe('TrendChart incremental updates (task 7.1 / design D10)', () => {
  beforeAll(stubResizeObserver)
  afterEach(() => setLocale('en'))

  it('builds the full option once on mount', async () => {
    const wrapper = await mountTrend()
    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [option, opts] = mocks.setOption.mock.calls[0]
    // full option carries axes/grid/tooltip, not just series
    expect(option.tooltip).toBeTruthy()
    expect(option.xAxis).toBeTruthy()
    expect(option.grid).toBeTruthy()
    expect(option.series).toHaveLength(1)
    expect(option.series[0].name).toBe('gen')
    expect(option.series[0].data).toEqual([[100000, 10], [101000, 20], [102000, 30]])
    expect(opts).toEqual({ replaceMerge: ['series'] })
    wrapper.unmount()
  })

  it('sends a series-data-only lazyUpdate payload when only data changes', async () => {
    const wrapper = await mountTrend()
    mocks.setOption.mockClear()

    await wrapper.setProps({
      series: series([100, 101, 102, 103], [10, 20, 30, 40])
    })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload, opts] = mocks.setOption.mock.calls[0]
    // ONLY the series key, each entry ONLY data — no axes/grid/tooltip rebuild
    expect(Object.keys(payload)).toEqual(['series'])
    expect(Object.keys(payload.series[0])).toEqual(['data'])
    expect(payload.series[0].data).toEqual([[100000, 10], [101000, 20], [102000, 30], [103000, 40]])
    expect(opts).toEqual({ lazyUpdate: true })
    wrapper.unmount()
  })

  it('keeps data-only updates incremental across repeated same-shape pushes', async () => {
    const wrapper = await mountTrend()
    mocks.setOption.mockClear()

    for (let i = 0; i < 5; i++) {
      await wrapper.setProps({
        series: series([100, 101, 102], [10, 20, 30 + i])
      })
      await nextTick()
    }

    expect(mocks.setOption).toHaveBeenCalledTimes(5)
    for (const [payload, opts] of mocks.setOption.mock.calls) {
      expect(Object.keys(payload)).toEqual(['series'])
      expect(Object.keys(payload.series[0])).toEqual(['data'])
      expect(opts).toEqual({ lazyUpdate: true })
    }
    wrapper.unmount()
  })

  it.each([
    ['name', { name: 'prompt', ts: [100, 101, 102], values: [1, 2, 3] }],
    ['color', { name: 'gen', ts: [100, 101, 102], values: [1, 2, 3], color: '#ff0000' }],
    ['step', { name: 'gen', ts: [100, 101, 102], values: [1, 2, 3], step: true }],
    ['area', { name: 'gen', ts: [100, 101, 102], values: [1, 2, 3], area: true }],
    ['stack', { name: 'gen', ts: [100, 101, 102], values: [1, 2, 3], stack: 'mem' }],
    ['markLine', { name: 'gen', ts: [100, 101, 102], values: [1, 2, 3], markLine: { data: [{ yAxis: 5 }] } }]
  ])('rebuilds the full option on structural %s change', async (_label, s) => {
    const wrapper = await mountTrend()
    mocks.setOption.mockClear()

    await wrapper.setProps({ series: [s] })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload, opts] = mocks.setOption.mock.calls[0]
    // full option: named series + axes/tooltip present, no lazyUpdate
    expect(payload.tooltip).toBeTruthy()
    expect(payload.series[0].name).toBe(s.name)
    expect(opts).toEqual({ replaceMerge: ['series'] })
    wrapper.unmount()
  })

  it('rebuilds the full option when the series count changes', async () => {
    const wrapper = await mountTrend()
    mocks.setOption.mockClear()

    await wrapper.setProps({
      series: [
        { name: 'gen', ts: [100], values: [1] },
        { name: 'prompt', ts: [100], values: [2] }
      ]
    })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload] = mocks.setOption.mock.calls[0]
    expect(payload.tooltip).toBeTruthy()
    expect(payload.series).toHaveLength(2)
    expect(payload.legend).toBeTruthy()
    wrapper.unmount()
  })

  it('treats yMax/yMin changes as structural (full rebuild)', async () => {
    const wrapper = await mountTrend()
    mocks.setOption.mockClear()

    await wrapper.setProps({ yMax: 100, yMin: 0 })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload] = mocks.setOption.mock.calls[0]
    expect(payload.yAxis.max).toBe(100)
    expect(payload.yAxis.min).toBe(0)
    expect(payload.tooltip).toBeTruthy()
    wrapper.unmount()
  })

  it('rebuilds the full option on theme version change', async () => {
    const wrapper = await mountTrend()
    mocks.setOption.mockClear()

    themeState.version++
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload] = mocks.setOption.mock.calls[0]
    expect(payload.tooltip).toBeTruthy()
    expect(payload.series[0].name).toBe('gen')
    wrapper.unmount()
  })

  it('buildUpdateSeries maps ts to ms pairs and keeps nulls', () => {
    const out = buildUpdateSeries([
      { name: 'a', ts: [1, 2], values: [null, 3] },
      { name: 'b', ts: [], values: [] }
    ])
    expect(out).toEqual([
      { data: [[1000, null], [2000, 3]] },
      { data: [] }
    ])
  })
})