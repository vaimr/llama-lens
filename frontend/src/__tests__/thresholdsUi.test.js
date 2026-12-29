import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import HostCard from '../components/HostCard.vue'
import { setLocale } from '../i18n'

function baseHost(overrides = {}) {
  return {
    id: 'box1',
    name: 'gpu-box-01',
    online: true,
    ssh_ok: true,
    alerts_count: 0,
    alerts: [],
    model_name: 'Qwen3-30B-A3B',
    n_params: 30e9,
    gen_speed_tps: 42.1,
    prompt_speed_tps: 123.4,
    speed_spark: [],
    gpus: [{ index: 0, util_pct: 50, mem_pct: 40 }],
    cpu_pct: 30,
    mem_pct: 55,
    backend_type: 'llamacpp',
    ...overrides
  }
}

function mountCard(hostOverrides = {}) {
  return mount(HostCard, {
    props: { host: baseHost(hostOverrides) },
    global: { stubs: { 'router-link': RouterLinkStub } }
  })
}

function gpuParts(wrapper) {
  return {
    bar: wrapper.find('.gpu-row .bar > i'),
    val: wrapper.find('.gpu-row .gpu-val')
  }
}

describe('HostCard threshold-derived levels (task 10.3)', () => {
  beforeEach(() => {
    localStorage.clear()
    setLocale('en')
  })
  afterEach(() => {
    localStorage.clear()
    setLocale('en')
  })

  it('falls back to default thresholds (gpu warn 80 / danger 90) when host omits them', () => {
    const warn = mountCard({ gpus: [{ index: 0, util_pct: 85, mem_pct: 40 }] })
    let { bar, val } = gpuParts(warn)
    expect(bar.classes()).toContain('warn')
    expect(val.classes()).toContain('lv-warn')

    const danger = mountCard({ gpus: [{ index: 0, util_pct: 92, mem_pct: 40 }] })
    ;({ bar, val } = gpuParts(danger))
    expect(bar.classes()).toContain('danger')
    expect(val.classes()).toContain('lv-danger')

    const normal = mountCard({ gpus: [{ index: 0, util_pct: 50, mem_pct: 40 }] })
    ;({ bar, val } = gpuParts(normal))
    expect(bar.classes()).not.toContain('warn')
    expect(bar.classes()).not.toContain('danger')
    expect(val.classes()).not.toContain('lv-warn')
    expect(val.classes()).not.toContain('lv-danger')
  })

  it('honors non-default gpu_util overrides with boundary accuracy', () => {
    const thresholds = { gpu_util: { warn: 60, danger: 75 } }
    const cases = [
      [59.9, []],
      [60, ['warn']],
      [74.9, ['warn']],
      [75, ['danger']],
      [90, ['danger']]
    ]
    for (const [util, expected] of cases) {
      const wrapper = mountCard({ thresholds, gpus: [{ index: 0, util_pct: util, mem_pct: 40 }] })
      const { bar, val } = gpuParts(wrapper)
      for (const cls of expected) {
        expect(bar.classes(), `bar class for ${util}`).toContain(cls)
        expect(val.classes(), `val class for ${util}`).toContain(cls === 'warn' ? 'lv-warn' : 'lv-danger')
      }
      if (!expected.length) {
        expect(bar.classes()).not.toContain('warn')
        expect(bar.classes()).not.toContain('danger')
        expect(val.classes()).not.toContain('lv-warn')
        expect(val.classes()).not.toContain('lv-danger')
      }
    }
  })

  it('is not bound to hardcoded 80/90 (low thresholds flag mid values)', () => {
    // With hardcoded 80/90 comparisons 50% would be normal; resolved
    // thresholds {warn:10, danger:20} must flag it as danger.
    const wrapper = mountCard({
      thresholds: { gpu_util: { warn: 10, danger: 20 } },
      gpus: [{ index: 0, util_pct: 50, mem_pct: 40 }]
    })
    const { bar, val } = gpuParts(wrapper)
    expect(bar.classes()).toContain('danger')
    expect(val.classes()).toContain('lv-danger')
  })

  it('derives cpu/mem classes from resolved thresholds (warn 70 / danger 80 cpu)', async () => {
    const thresholds = { cpu: { warn: 70, danger: 80 }, mem: { warn: 50, danger: 60 } }
    const wrapper = mountCard({ thresholds, cpu_pct: 60, mem_pct: 40 })
    // compact hides the bottom row; expand first
    await wrapper.find('.density-toggle').trigger('click')
    const bolds = wrapper.findAll('.bottom b')
    expect(bolds[0].classes()).not.toContain('lv-warn') // cpu 60 < 70
    expect(bolds[1].classes()).not.toContain('lv-warn') // mem 40 < 50

    await wrapper.setProps({ host: baseHost({ thresholds, cpu_pct: 75, mem_pct: 55 }) })
    expect(wrapper.findAll('.bottom b')[0].classes()).toContain('lv-warn')
    expect(wrapper.findAll('.bottom b')[1].classes()).toContain('lv-warn')

    await wrapper.setProps({ host: baseHost({ thresholds, cpu_pct: 82, mem_pct: 66 }) })
    const after = wrapper.findAll('.bottom b')
    expect(after[0].classes()).toContain('lv-danger')
    expect(after[1].classes()).toContain('lv-danger')
  })

  it('derives gpu_mem classes for the VRAM text in expanded mode', async () => {
    const wrapper = mountCard({
      thresholds: { gpu_mem: { warn: 40, danger: 50 } },
      gpus: [{ index: 0, util_pct: 10, mem_pct: 45 }]
    })
    await wrapper.find('.density-toggle').trigger('click')
    expect(wrapper.find('.gpu-mem').classes()).toContain('lv-warn')

    await wrapper.setProps({ host: baseHost({ thresholds: { gpu_mem: { warn: 40, danger: 50 } }, gpus: [{ index: 0, util_pct: 10, mem_pct: 55 }] }) })
    expect(wrapper.find('.gpu-mem').classes()).toContain('lv-danger')

    await wrapper.setProps({ host: baseHost({ thresholds: { gpu_mem: { warn: 40, danger: 50 } }, gpus: [{ index: 0, util_pct: 10, mem_pct: 20 }] }) })
    expect(wrapper.find('.gpu-mem').classes()).not.toContain('lv-warn')
    expect(wrapper.find('.gpu-mem').classes()).not.toContain('lv-danger')
  })

  it('keeps null metrics unstyled and shows an em dash', () => {
    const wrapper = mountCard({
      thresholds: { gpu_util: { warn: 60, danger: 75 } },
      gpus: [{ index: 0, util_pct: null, mem_pct: null }],
      cpu_pct: null,
      mem_pct: null
    })
    const { bar, val } = gpuParts(wrapper)
    expect(val.text()).toBe('—')
    expect(bar.classes()).not.toContain('warn')
    expect(bar.classes()).not.toContain('danger')
    expect(val.classes()).not.toContain('lv-warn')
    expect(val.classes()).not.toContain('lv-danger')
  })

  it('accepts inverted_metrics from the host without affecting non-inverted keys', () => {
    const wrapper = mountCard({
      thresholds: { gpu_util: { warn: 60, danger: 75 }, mtp: { warn: 60, danger: 45 } },
      inverted_metrics: ['mtp'],
      gpus: [{ index: 0, util_pct: 65, mem_pct: 40 }]
    })
    const { bar, val } = gpuParts(wrapper)
    expect(bar.classes()).toContain('warn')
    expect(val.classes()).toContain('lv-warn')
  })
})