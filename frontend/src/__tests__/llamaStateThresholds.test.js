import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import LlamaStateCard from '../components/LlamaStateCard.vue'
import { setLocale, LOCALES } from '../i18n'

function decodingLog(acceptance) {
  return {
    available: true,
    state: {
      phase: 'decoding',
      task_id: null,
      tg_3s_tps: 12.34,
      tg_tps: 11.11,
      n_decoded: 500,
      n_remain: -1,
      started_at: null,
      prompt_progress: null
    },
    context: {},
    mtp: {
      acceptance,
      accepted: acceptance === null || acceptance === undefined ? null : Math.round(acceptance * 100),
      generated: 100
    }
  }
}

function mountState(acceptance = 0.5, extraProps = {}) {
  return mount(LlamaStateCard, {
    props: {
      log: decodingLog(acceptance),
      online: true,
      slots: [],
      backendType: 'llamacpp',
      speedSource: 'log',
      ...extraProps
    }
  })
}

function mtpVal(wrapper) {
  return wrapper.find('.mtp-val')
}

describe('LlamaStateCard MTP threshold levels (task 10.3)', () => {
  beforeEach(() => setLocale('en'))
  afterEach(() => setLocale('en'))

  it('uses default inverted mtp thresholds (warn 80 / danger 65) when props are null', () => {
    expect(mtpVal(mountState(0.5)).classes()).toContain('lv-danger') // 50 < 65
    expect(mtpVal(mountState(0.7)).classes()).toContain('lv-warn') // 65 <= 70 < 80
    const normal = mtpVal(mountState(0.85))
    expect(normal.classes()).not.toContain('lv-warn')
    expect(normal.classes()).not.toContain('lv-danger')
  })

  it('applies overridden thresholds {warn: 60, danger: 45} with inverted mtp', () => {
    const thresholds = { mtp: { warn: 60, danger: 45 } }
    const inverted = ['mtp']
    // 50% -> between danger(45) and warn(60) => warn
    expect(mtpVal(mountState(0.5, { thresholds, invertedMetrics: inverted })).classes()).toContain('lv-warn')
    // 44% -> below danger => danger
    expect(mtpVal(mountState(0.44, { thresholds, invertedMetrics: inverted })).classes()).toContain('lv-danger')
    // 70% -> above warn => normal, no level class
    const normal = mtpVal(mountState(0.7, { thresholds, invertedMetrics: inverted }))
    expect(normal.classes()).not.toContain('lv-warn')
    expect(normal.classes()).not.toContain('lv-danger')
  })

  it('checks boundaries of the overridden inverted thresholds', () => {
    const props = { thresholds: { mtp: { warn: 60, danger: 45 } }, invertedMetrics: ['mtp'] }
    expect(mtpVal(mountState(0.6, props)).classes()).not.toContain('lv-warn') // 60 >= warn -> normal
    expect(mtpVal(mountState(0.599, props)).classes()).toContain('lv-warn') // 59.9 < 60
    expect(mtpVal(mountState(0.45, props)).classes()).toContain('lv-warn') // 45 >= danger -> warn band
    expect(mtpVal(mountState(0.449, props)).classes()).toContain('lv-danger') // 44.9 < 45
  })

  it('respects the inverted flag from props (non-inverted mtp flags high values)', () => {
    const props = { thresholds: { mtp: { warn: 60, danger: 45 } }, invertedMetrics: [] }
    // 50% is above danger(45) in normal direction => danger
    expect(mtpVal(mountState(0.5, props)).classes()).toContain('lv-danger')
    // 30% is below everything => normal
    const low = mtpVal(mountState(0.3, props))
    expect(low.classes()).not.toContain('lv-warn')
    expect(low.classes()).not.toContain('lv-danger')
  })

  it('renders no level class and keeps the row hidden when acceptance is null', () => {
    const wrapper = mountState(null)
    // kv row is v-if hidden for null acceptance
    expect(wrapper.find('.kv .mtp-val').exists()).toBe(false)
  })

  it('formats the acceptance percent with the active locale', () => {
    setLocale('en')
    expect(mtpVal(mountState(0.5)).text()).toContain('50.0%')
    setLocale('ru')
    expect(mtpVal(mountState(0.5)).text()).toContain('50,0%')
    setLocale('zh')
    expect(mtpVal(mountState(0.5)).text()).toContain('50.0%')
  })

  it('keeps rendering the source badge and decoding stats alongside threshold levels', () => {
    const wrapper = mountState(0.5, { thresholds: { mtp: { warn: 60, danger: 45 } }, invertedMetrics: ['mtp'] })
    expect(wrapper.find('.badge').text()).toBe(LOCALES.en.llamaState.source_log)
    expect(wrapper.find('.phase').text()).toBe(LOCALES.en.llamaState.generating)
    expect(mtpVal(wrapper).classes()).toContain('lv-warn')
  })
})