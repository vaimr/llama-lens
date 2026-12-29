import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import { nextTick } from 'vue'

const mocks = vi.hoisted(() => {
  const setOption = vi.fn()
  return {
    setOption,
    chart: { setOption, resize: vi.fn(), dispose: vi.fn() }
  }
})

vi.mock('../theme/echarts-dark', () => ({
  // Identifiable full-option shape so tests can distinguish rebuilds from
  // incremental data-only payloads.
  gaugeOption: (value, color, zones) => ({
    __full: true,
    animation: false,
    series: [{ type: 'gauge', data: [{ value }], pointer: { color }, zones: zones || null }]
  }),
  gaugeDataValue: (value) => {
    const has = value !== null && value !== undefined && Number.isFinite(value)
    const v = has ? Math.max(0, Math.min(100, value)) : 0
    return Math.round(v * 10) / 10
  },
  initChart: () => mocks.chart
}))

import GaugeCard from '../components/GaugeCard.vue'
import { themeState } from '../theme'
import { setLocale } from '../i18n'

function stubResizeObserver() {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

async function mountGauge(props = {}) {
  const wrapper = mount(GaugeCard, {
    props: { title: 'MTP', value: 42.5, unit: '%', ...props }
  })
  await nextTick()
  await nextTick()
  return wrapper
}

describe('GaugeCard incremental updates (task 7.1 / design D10)', () => {
  beforeAll(stubResizeObserver)
  afterEach(() => setLocale('en'))

  it('creates the gauge once with a full option on mount', async () => {
    const wrapper = await mountGauge()
    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [option] = mocks.setOption.mock.calls[0]
    expect(option.__full).toBe(true)
    wrapper.unmount()
  })

  it('sends data-only lazyUpdate payload for value changes with unchanged color', async () => {
    const wrapper = await mountGauge()
    mocks.setOption.mockClear()

    await wrapper.setProps({ value: 63.25 })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload, opts] = mocks.setOption.mock.calls[0]
    expect(payload).toEqual({ series: [{ data: [{ value: 63.3 }] }] })
    expect(opts).toEqual({ lazyUpdate: true })
    wrapper.unmount()
  })

  it('keeps incremental payloads for repeated value-only pushes', async () => {
    const wrapper = await mountGauge()
    mocks.setOption.mockClear()

    for (const v of [10, 20, 30]) {
      await wrapper.setProps({ value: v })
      await nextTick()
    }

    expect(mocks.setOption).toHaveBeenCalledTimes(3)
    for (const [payload, opts] of mocks.setOption.mock.calls) {
      expect(Object.keys(payload)).toEqual(['series'])
      expect(Object.keys(payload.series[0])).toEqual(['data'])
      expect(opts).toEqual({ lazyUpdate: true })
    }
    wrapper.unmount()
  })

  it('clamps and rounds incremental values like the full gauge option', async () => {
    const wrapper = await mountGauge()
    mocks.setOption.mockClear()

    await wrapper.setProps({ value: 150 })
    await nextTick()
    expect(mocks.setOption.mock.calls.at(-1)[0]).toEqual({ series: [{ data: [{ value: 100 }] }] })

    await wrapper.setProps({ value: -5 })
    await nextTick()
    expect(mocks.setOption.mock.calls.at(-1)[0]).toEqual({ series: [{ data: [{ value: 0 }] }] })
    wrapper.unmount()
  })

  it('rebuilds the full option when the level (color) changes', async () => {
    const wrapper = await mountGauge()
    mocks.setOption.mockClear()

    await wrapper.setProps({ level: 'warn' })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    const [payload, opts] = mocks.setOption.mock.calls[0]
    expect(payload.__full).toBe(true)
    expect(opts).toBeUndefined()
    wrapper.unmount()
  })

  it('rebuilds the full option on theme change', async () => {
    const wrapper = await mountGauge()
    mocks.setOption.mockClear()

    themeState.version++
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    expect(mocks.setOption.mock.calls[0][0].__full).toBe(true)
    wrapper.unmount()
  })

  it('rebuilds the full option when zones change', async () => {
    const wrapper = await mountGauge()
    mocks.setOption.mockClear()

    await wrapper.setProps({ zones: [[0.5, 'rgba(1,2,3,0.2)'], [1, 'rgba(4,5,6,0.3)']] })
    await nextTick()

    expect(mocks.setOption).toHaveBeenCalledTimes(1)
    expect(mocks.setOption.mock.calls[0][0].__full).toBe(true)
    wrapper.unmount()
  })

  it('stays incremental when zoneColors do not change the resolved color', async () => {
    const wrapper = await mountGauge({ zoneColors: [[0.5, '#111111'], [1, '#222222']] })
    mocks.setOption.mockClear()

    // value moves but stays in the same zone band → same color → incremental
    await wrapper.setProps({ value: 30 })
    await nextTick()
    const [payload, opts] = mocks.setOption.mock.calls.at(-1)
    expect(Object.keys(payload)).toEqual(['series'])
    expect(opts).toEqual({ lazyUpdate: true })

    // value crosses into the second band → color change → full rebuild
    await wrapper.setProps({ value: 70 })
    await nextTick()
    expect(mocks.setOption.mock.calls.at(-1)[0].__full).toBe(true)
    wrapper.unmount()
  })
})