import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { nextTick } from 'vue'

const mocks = vi.hoisted(() => {
  const setOption = vi.fn()
  return {
    setOption,
    chart: { setOption, resize: vi.fn(), dispose: vi.fn() }
  }
})

vi.mock('../theme/echarts-dark', () => ({
  baseOption: () => ({ xAxis: {}, yAxis: {}, tooltip: {}, grid: {} }),
  lineSeries: (name, data, color, opts = {}) => ({ name, type: 'line', data, ...opts }),
  initChart: () => mocks.chart,
  gaugeOption: () => ({ __full: true, series: [] }),
  gaugeDataValue: (value) => {
    const has = value !== null && value !== undefined && Number.isFinite(value)
    const v = has ? Math.max(0, Math.min(100, value)) : 0
    return Math.round(v * 10) / 10
  }
}))

import TrendChart from '../components/TrendChart.vue'
import GaugeCard from '../components/GaugeCard.vue'
import BarCard from '../components/BarCard.vue'
import SlotTable from '../components/SlotTable.vue'
import { fmtNum } from '../utils'
import { setLocale, t } from '../i18n'

function stubResizeObserver() {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

const RISING = { name: 'gen', ts: [100, 101, 102], values: [10, 20, 30] }
const SPARK = [
  [1000, 100],
  [1001, 400],
  [1002, 250]
]

function draftSlot(extra = {}) {
  return {
    id: 0,
    is_processing: true,
    n_ctx: 4096,
    n_prompt_tokens: 1000,
    n_prompt_tokens_processed: 600,
    n_prompt_tokens_cache: 400,
    n_decoded: 200,
    accept_pos: [0.731, 0.555],
    ...extra
  }
}

describe('chart accessibility (task 4.3 / design D6)', () => {
  beforeAll(stubResizeObserver)
  beforeEach(() => setLocale('en'))
  afterEach(() => setLocale('en'))

  describe('TrendChart', () => {
    it('exposes role=img with a localized summary and hides the chart body from AT', async () => {
      const wrapper = mount(TrendChart, {
        props: { title: 'Gen speed', unit: 'tok/s', series: [RISING] }
      })
      await nextTick()
      await nextTick()

      const plot = wrapper.find('[role="img"]')
      expect(plot.exists()).toBe(true)
      const label = plot.attributes('aria-label')
      // Full localized summary: title + latest/avg/min/max + trend (+ window)
      const expected = t('charts.summary', {
        title: 'Gen speed',
        latest: '30 tok/s',
        avg: '20 tok/s',
        min: '10 tok/s',
        max: '30 tok/s',
        trend: t('charts.trend_up')
      }) + ` (${t('charts.window', { window: '2s' })})`
      expect(label).toBe(expected)
      // chart body (canvas host) hidden from AT
      expect(wrapper.find('.trend-body').attributes('aria-hidden')).toBe('true')
      wrapper.unmount()
    })

    it('renders an sr-only recent-values table with localized headers', async () => {
      const wrapper = mount(TrendChart, {
        props: { title: 'Gen speed', unit: 'tok/s', series: [RISING] }
      })
      await nextTick()
      await nextTick()

      const table = wrapper.find('table.sr-only')
      expect(table.exists()).toBe(true)
      expect(table.find('caption').text()).toBe(t('charts.recent_values'))
      const headers = table.findAll('thead th').map((n) => n.text())
      expect(headers).toEqual([t('charts.time'), t('charts.value')])
      const rows = table.findAll('tbody tr')
      expect(rows).toHaveLength(3)
      // single series → no row header column
      expect(rows[0].findAll('th')).toHaveLength(0)
      expect(rows[0].findAll('td')).toHaveLength(2)
      wrapper.unmount()
    })

    it('includes a series row header when multiple series are present', async () => {
      const wrapper = mount(TrendChart, {
        props: {
          title: 'Mem',
          series: [
            { name: 'used', ts: [100], values: [10] },
            { name: 'cache', ts: [100], values: [5] }
          ]
        }
      })
      await nextTick()
      await nextTick()
      const rows = wrapper.findAll('table.sr-only tbody tr')
      expect(rows).toHaveLength(2)
      expect(rows[0].find('th[scope="row"]').text()).toBe('used')
      wrapper.unmount()
    })

    it.each([
      ['ru', 'рост'],
      ['zh', '上升']
    ])('updates the accessible name on locale switch to %s', async (loc, trendWord) => {
      const wrapper = mount(TrendChart, {
        props: { title: 'Gen speed', series: [RISING] }
      })
      await nextTick()
      await nextTick()

      setLocale(loc)
      await nextTick()

      const label = wrapper.find('[role="img"]').attributes('aria-label')
      expect(label).toContain(trendWord)
      expect(label).toContain(t('charts.trend_up'))
      wrapper.unmount()
    })

    it('reports no-data summary for empty series', async () => {
      const wrapper = mount(TrendChart, { props: { title: 'Empty', series: [] } })
      await nextTick()
      await nextTick()
      const label = wrapper.find('[role="img"]').attributes('aria-label')
      expect(label).toContain(t('charts.no_data'))
      expect(wrapper.find('table.sr-only').exists()).toBe(false)
      wrapper.unmount()
    })
  })

  describe('GaugeCard', () => {
    it('labels the gauge with a localized summary and hides the canvas + decorative spark', async () => {
      const wrapper = mount(GaugeCard, {
        props: { title: 'MTP', value: 62.5, unit: '%', spark: SPARK }
      })
      await nextTick()
      await nextTick()

      const plot = wrapper.find('.gcard-plot[role="img"]')
      expect(plot.exists()).toBe(true)
      expect(plot.attributes('aria-label')).toBe(
        t('charts.gauge_summary', { title: 'MTP', value: '62.5', unit: '%' })
      )
      expect(wrapper.find('.gcard-chart').attributes('aria-hidden')).toBe('true')

      const spark = wrapper.find('svg.gcard-spark[role="img"]')
      expect(spark.exists()).toBe(true)
      const sparkLabel = spark.attributes('aria-label')
      expect(sparkLabel).toContain('MTP')
      expect(sparkLabel).toContain('last 60 seconds')
      expect(sparkLabel).toContain(t('charts.trend_up'))
      expect(spark.find('path').attributes('aria-hidden')).toBe('true')
      wrapper.unmount()
    })

    it('updates the gauge accessible name when the value changes', async () => {
      const wrapper = mount(GaugeCard, { props: { title: 'MTP', value: 10, unit: '%' } })
      await nextTick()
      await nextTick()
      await wrapper.setProps({ value: 88 })
      await nextTick()
      const label = wrapper.find('.gcard-plot').attributes('aria-label')
      expect(label).toContain('88.0')
      wrapper.unmount()
    })
  })

  describe('BarCard', () => {
    it('labels the inline sparkline with a localized summary and hides the decorative path', () => {
      const wrapper = mount(BarCard, {
        props: { title: 'Gen', value: 300, unit: 'tok/s', spark: SPARK }
      })
      const svg = wrapper.find('svg.barcard-spark[role="img"]')
      expect(svg.exists()).toBe(true)
      const label = svg.attributes('aria-label')
      expect(label).toContain('Gen')
      expect(label).toContain('last 60 seconds')
      expect(label).toContain(t('charts.trend_up'))
      expect(svg.find('path').attributes('aria-hidden')).toBe('true')
      wrapper.unmount()
    })

    it('renders no spark label when there is no spark data', () => {
      const wrapper = mount(BarCard, { props: { title: 'Gen', value: 0 } })
      expect(wrapper.find('svg.barcard-spark').exists()).toBe(false)
      wrapper.unmount()
    })
  })

  describe('SlotTable', () => {
    function expectedCompositionLabel(n) {
      const summary = [
        `${t('slotTable.seg_cached')} ${fmtNum(400)}`,
        `${t('slotTable.seg_read')} ${fmtNum(600)}`,
        `${t('slotTable.seg_generated')} ${fmtNum(200)}`
      ].join(' · ')
      return t('slotA11y.composition_label', { n, summary })
    }
    function expectedPositionsLabel(n) {
      // Component formats via locale-aware fmtNum(p * 100, 1)
      const summary = [
        t('slotA11y.position_value', { position: 1, value: fmtNum(0.731 * 100, 1) }),
        t('slotA11y.position_value', { position: 2, value: fmtNum(0.555 * 100, 1) })
      ].join(' · ')
      return t('slotA11y.histogram_label', { n, summary })
    }

    it('labels composition and histogram strips with localized summaries', () => {
      const wrapper = mount(SlotTable, { props: { slots: [draftSlot()] } })

      const bar = wrapper.find('.ctx-bar[role="img"]')
      expect(bar.exists()).toBe(true)
      expect(bar.attributes('aria-label')).toBe(expectedCompositionLabel(1))
      // decorative segments hidden from AT
      for (const seg of wrapper.findAll('.ctx-seg')) {
        expect(seg.attributes('aria-hidden')).toBe('true')
      }

      const hist = wrapper.find('.pos-hist[role="img"]')
      expect(hist.exists()).toBe(true)
      expect(hist.attributes('aria-label')).toBe(expectedPositionsLabel(1))
      for (const b of wrapper.findAll('.pos-bar')) {
        expect(b.attributes('aria-hidden')).toBe('true')
      }
      wrapper.unmount()
    })

    it('uses the localized prompt-tokens and slot keys', () => {
      const wrapper = mount(SlotTable, { props: { slots: [draftSlot()] } })
      expect(wrapper.text()).toContain(t('slotA11y.prompt_tokens'))
      expect(wrapper.find('.panel-title').text()).toBe(t('slotA11y.slot', { n: 1 }))
      wrapper.unmount()
    })

    it('localizes composition/histogram labels in ru and zh', () => {
      setLocale('ru')
      let wrapper = mount(SlotTable, { props: { slots: [draftSlot()] } })
      expect(wrapper.find('.ctx-bar').attributes('aria-label')).toBe(expectedCompositionLabel(1))
      expect(wrapper.find('.pos-hist').attributes('aria-label')).toBe(expectedPositionsLabel(1))
      expect(wrapper.find('.panel-title').text()).toBe(t('slotA11y.slot', { n: 1 }))
      wrapper.unmount()

      setLocale('zh')
      wrapper = mount(SlotTable, { props: { slots: [draftSlot()] } })
      expect(wrapper.find('.ctx-bar').attributes('aria-label')).toBe(expectedCompositionLabel(1))
      expect(wrapper.find('.pos-hist').attributes('aria-label')).toBe(expectedPositionsLabel(1))
      expect(wrapper.find('.panel-title').text()).toBe(t('slotA11y.slot', { n: 1 }))
      wrapper.unmount()
    })
  })
})