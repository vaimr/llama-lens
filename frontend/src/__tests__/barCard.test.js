import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import BarCard from '../components/BarCard.vue'
import { setLocale } from '../i18n'

const SPARK = [
  [1000, 100],
  [1001, 400],
  [1002, 250]
]

describe('hero BarCard', () => {
  afterEach(() => setLocale('en'))

  it('uses a solid single-color bar for speed-style metrics', () => {
    const solid = mount(BarCard, { props: { title: 'gen', value: 300, unit: 'tok/s', barTone: 'solid' } })
    expect(solid.find('.bar > i').classes()).toContain('solid')
    const ramp = mount(BarCard, { props: { title: 'util', value: 50 } })
    expect(ramp.find('.bar > i').classes()).not.toContain('solid')
  })

  it('derives the scale max dynamically from the spark window when no bar-max is set', () => {
    const wrapper = mount(BarCard, { props: { title: 'gen', value: 400, spark: SPARK } })
    // nice max of 400 * 1.1 → 500
    expect(wrapper.find('.barcard-scale').text()).toContain('500')
    const capped = mount(BarCard, { props: { title: 'ctx', value: 400, barMax: 1000, spark: SPARK } })
    expect(capped.find('.barcard-scale').text()).toContain('1,000')
  })

  it('keeps one fixed-height readout line: hover swaps text in place without adding rows', async () => {
    const wrapper = mount(BarCard, {
      props: { title: 'gen', value: 250, spark: SPARK, now: 1002 }
    })
    const readout = wrapper.find('.barcard-readout')
    expect(readout.exists()).toBe(true)
    expect(wrapper.findAll('.barcard-hover, .barcard-foot')).toHaveLength(0)

    const svg = wrapper.find('svg.barcard-spark')
    // pointer at ~50% width selects the middle sample
    svg.element.getBoundingClientRect = () => ({ left: 0, width: 150, top: 0, right: 150, bottom: 22, height: 22 })
    await svg.trigger('pointermove', { clientX: 75 })
    expect(wrapper.find('.barcard-readout').classes()).toContain('hover')
    expect(wrapper.find('.barcard-readout').text()).toContain('400')
    // still exactly one readout row — no layout shift possible
    expect(wrapper.findAll('.barcard-readout')).toHaveLength(1)

    await svg.trigger('pointerleave')
    expect(wrapper.find('.barcard-readout').classes()).not.toContain('hover')
  })
})
