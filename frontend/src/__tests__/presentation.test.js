import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import BarCard from '../components/BarCard.vue'
import { locale, setLocale, t } from '../i18n'
import {
  composeSpeedQualifiers, speedHeatRatio, speedHeatColor, dataSourceKind
} from '../presentation'
import { heatColor, heatRamp, chartTheme, setTheme } from '../theme'
import {
  sliceRecentSeries, createSparkMemo, nearestPointIndex
} from '../microchart'

const IDLE_SNAP = {
  llama: {
    speed_source: 'api',
    slots: [{ is_processing: false }, { is_processing: false }],
    gen_speed_tps: 0,
    prompt_speed_tps: 0,
    session_best_gen_tps: 0,
    session_best_prompt_tps: 0
  },
  push_interval: 1
}

describe('2.1 hero speed qualifiers', () => {
  afterEach(() => setLocale('en'))

  const expected = {
    en: ['last 1 s', '0/2 slots busy'],
    ru: ['последние 1 с', '0/2 слотов занято'],
    zh: ['最近 1 秒', '0/2 个槽位运行中']
  }

  for (const loc of ['en', 'ru', 'zh']) {
    it(`renders window and scope qualifier chips on an idle host (${loc})`, async () => {
      setLocale(loc)
      const qualifiers = composeSpeedQualifiers(
        IDLE_SNAP.llama, IDLE_SNAP.push_interval, t, 'gen'
      )
      expect(qualifiers).toEqual(expected[loc])
      const wrapper = mount(BarCard, {
        props: {
          title: 'Token Generation Speed',
          value: 0,
          unit: 'tok/s',
          qualifiers
        }
      })
      const chips = wrapper.findAll('.qual').map((n) => n.text())
      expect(chips).toEqual(expected[loc])
    })
  }

  it('uses the 3 s log window for generation when speed_source is log', () => {
    const snap = {
      ...IDLE_SNAP.llama,
      speed_source: 'log',
      slots: [{ is_processing: true }]
    }
    const q = composeSpeedQualifiers(snap, 1, t, 'gen')
    expect(q[0]).toBe('3 s avg')
    expect(q[1]).toBe('1/1 slots busy')
  })

  it('falls back to all slots scope when slot list is absent', () => {
    const q = composeSpeedQualifiers({ speed_source: 'api' }, 1, t, 'prompt')
    expect(q).toEqual(['last 1 s', 'all slots'])
  })
})

function luminance(hex) {
  const rgb = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255)
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)))
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}
function contrast(a, b) {
  let x = luminance(a)
  let y = luminance(b)
  if (x < y) [x, y] = [y, x]
  return (x + 0.05) / (y + 0.05)
}

describe('2.2 heat coloring', () => {
  it('maps current/best to ramp ratio and plain when idle/unknown', () => {
    expect(speedHeatRatio(80, 100, true)).toBeCloseTo(0.8)
    expect(speedHeatRatio(120, 100, true)).toBe(1)
    expect(speedHeatRatio(80, 100, false)).toBeNull()
    expect(speedHeatRatio(null, 100, true)).toBeNull()
    expect(speedHeatRatio(80, 0, true)).toBeNull()
    expect(speedHeatColor(80, 100, false)).toBe('')
    expect(speedHeatColor(80, 100, true)).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('builds the ramp from theme tokens (0 → dim, 1 → red)', () => {
    setTheme('aurora')
    const theme = chartTheme()
    const ramp = heatRamp(theme)
    expect(ramp).toEqual([theme.dim, theme.cyan, theme.amber, theme.red])
    expect(heatColor(0, theme)).toBe(theme.dim)
    expect(heatColor(1, theme)).toBe(theme.red)
    expect(heatColor(0.5, theme)).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('heat ramp is legible across all 9 themes', () => {
    const ids = ['aurora', 'terminal', 'light', 'monokai', 'nord',
      'dracula', 'synthwave', 'tokyonight', 'matrix']
    for (const id of ids) {
      setTheme(id)
      const theme = chartTheme()
      expect(theme.bg).toMatch(/^#[0-9a-f]{6}$/)
      for (const r of [0, 0.25, 0.5, 0.75, 1]) {
        const color = heatColor(r, theme)
        expect(color).toMatch(/^#[0-9a-f]{6}$/)
        expect(contrast(color, theme.bg)).toBeGreaterThanOrEqual(3)
      }
    }
    setTheme('aurora')
  })

  it('applies the heat color on the value and leaves plain text when empty', async () => {
    const hot = mount(BarCard, {
      props: { title: 'Gen', value: 50, heatColor: '#ff0000' }
    })
    expect(hot.find('.num').attributes('style')).toContain('color: rgb(255, 0, 0)')
    const plain = mount(BarCard, {
      props: { title: 'Gen', value: 0, heatColor: '' }
    })
    expect(plain.find('.num').attributes('style') || '').not.toContain('color')
  })
})

describe('2.3 micro-charts', () => {
  const series = {
    ts: [900, 920, 940, 960, 980, 1000],
    values: [1, null, 3, 4, 5, 6]
  }

  it('slices the last ~60s around the latest sample', () => {
    const pts = sliceRecentSeries(series, 60)
    expect(pts.map((p) => p[0])).toEqual([940, 960, 980, 1000])
    expect(pts[0][1]).toBe(3)
    expect(sliceRecentSeries({ ts: [100, 170], values: [1, 2] }, 60))
      .toEqual([[170, 2]])
    expect(sliceRecentSeries(null, 60)).toEqual([])
  })

  it('memoizes by last sample timestamp and skips unchanged samples', () => {
    const memo = createSparkMemo(60)
    const first = memo(series)
    expect(first.length).toBe(4)
    const sameNewObject = {
      ts: [...series.ts], values: [...series.values]
    }
    const second = memo(sameNewObject)
    expect(second).toBe(first)
    const appended = {
      ts: [...series.ts, 1020],
      values: [...series.values, 7]
    }
    const third = memo(appended)
    expect(third).not.toBe(first)
    expect(third.length).toBe(4)
    expect(third[third.length - 1][0]).toBe(1020)
  })

  it('finds the nearest non-null sample for a hover ratio', () => {
    const pts = sliceRecentSeries(series, 60)
    expect(nearestPointIndex(pts, 0)).toBe(0)
    expect(nearestPointIndex(pts, 1)).toBe(3)
    expect(nearestPointIndex([], 0.5)).toBe(-1)
  })

  it('shows sample value and age on hover', async () => {
    const wrapper = mount(BarCard, {
      props: {
        title: 'Gen',
        value: 30,
        spark: [[940, 10], [960, 20], [970, 30]],
        now: 1000
      }
    })
    const svg = wrapper.find('svg.barcard-spark')
    expect(svg.exists()).toBe(true)
    svg.element.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 150, bottom: 20, width: 150, height: 20
    })
    await svg.trigger('pointermove', { clientX: 150 })
    await nextTick()
    const readout = wrapper.find('.barcard-readout')
    expect(readout.exists()).toBe(true)
    expect(readout.text()).toContain('30.0')
    expect(readout.text()).toContain('30s ago')
    await svg.trigger('pointerleave')
    await nextTick()
    // line stays in place (no layout shift); only the hover state ends
    expect(wrapper.find('.barcard-readout').classes()).not.toContain('hover')
    expect(wrapper.find('.barcard-readout').text()).not.toContain('30s ago')
  })
})

describe('dataSourceKind (task 5.4: gufo synthesis marker)', () => {
  it('keeps basalt always API and other backends unchanged', () => {
    expect(dataSourceKind({ logAvailable: true, backendType: 'basalt' })).toBe('api')
    expect(dataSourceKind({ logAvailable: false, backendType: 'basalt' })).toBe('api')
    expect(dataSourceKind({ logAvailable: true, backendType: 'llamacpp' })).toBe('log')
    expect(dataSourceKind({ logAvailable: false, backendType: 'llamacpp' })).toBe('fallback')
    expect(dataSourceKind({ logAvailable: false, backendType: '' })).toBe('fallback')
    // the marker never changes non-gufo outcomes
    expect(dataSourceKind({ logAvailable: true, backendType: 'llamacpp', logSynthesized: true })).toBe('log')
  })

  it('maps gufo by synthesis marker first, then log availability', () => {
    expect(dataSourceKind({ logAvailable: true, backendType: 'gufo', logSynthesized: true })).toBe('api')
    expect(dataSourceKind({ logAvailable: false, backendType: 'gufo', logSynthesized: true })).toBe('api')
    expect(dataSourceKind({ logAvailable: true, backendType: 'gufo' })).toBe('log')
    expect(dataSourceKind({ logAvailable: true, backendType: 'gufo', logSynthesized: false })).toBe('log')
    expect(dataSourceKind({ logAvailable: false, backendType: 'gufo' })).toBe('fallback')
    expect(dataSourceKind({ logAvailable: false, backendType: 'gufo', logSynthesized: false })).toBe('fallback')
  })
})
