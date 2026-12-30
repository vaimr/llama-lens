import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, it, expect, afterEach } from 'vitest'
import LlamaStateCard from '../components/LlamaStateCard.vue'
import { setLocale, LOCALES } from '../i18n'

function baseLog(available) {
  return {
    available,
    state: { phase: 'idle', task_id: null },
    context: {},
    mtp: {}
  }
}

function mountCard({ backendType, available, synthesized }) {
  const log = baseLog(available)
  // gufo hosts: the backend marks API-synthesized state additively (D10).
  if (synthesized) log.synthesized = true
  return mount(LlamaStateCard, {
    props: {
      log,
      online: true,
      slots: [],
      backendType,
      speedSource: backendType === 'basalt' ? 'api' : (available ? 'log' : 'api')
    }
  })
}

describe('4.3 data-source badge', () => {
  afterEach(() => setLocale('en'))

  it('labels basalt synthesized state as API', () => {
    const wrapper = mountCard({ backendType: 'basalt', available: true })
    expect(wrapper.find('.badge').text()).toBe('API')
  })

  it('labels llama.cpp log stream as Log Live', () => {
    const wrapper = mountCard({ backendType: 'llamacpp', available: true })
    expect(wrapper.find('.badge').text()).toBe('Log Live')
  })

  it('labels llama.cpp missing log fallback as Fallback', () => {
    const wrapper = mountCard({ backendType: 'llamacpp', available: false })
    expect(wrapper.find('.badge').text()).toBe('Fallback')
  })

  it('keeps the API label for basalt even when log.available is false', () => {
    const wrapper = mountCard({ backendType: 'basalt', available: false })
    expect(wrapper.find('.badge').text()).toBe('API')
  })

  it('labels gufo API-synthesized state as API (synthesized marker)', () => {
    const wrapper = mountCard({ backendType: 'gufo', available: true, synthesized: true })
    expect(wrapper.find('.badge').text()).toBe('API')
  })

  it('labels gufo real-log state as Log Live when the synthesis marker is absent', () => {
    const wrapper = mountCard({ backendType: 'gufo', available: true })
    expect(wrapper.find('.badge').text()).toBe('Log Live')
  })

  it('labels gufo missing-log state as Fallback without the synthesis marker', () => {
    const wrapper = mountCard({ backendType: 'gufo', available: false })
    expect(wrapper.find('.badge').text()).toBe('Fallback')
  })

  it('ignores a synthesized marker for non-gufo backends (rules unchanged)', () => {
    const wrapper = mountCard({ backendType: 'llamacpp', available: true, synthesized: true })
    expect(wrapper.find('.badge').text()).toBe('Log Live')
  })

  it('renders localized labels in en/ru/zh for all three source kinds', async () => {
    const cases = [
      ['en', { backendType: 'llamacpp', available: true }, LOCALES.en.llamaState.source_log],
      ['en', { backendType: 'basalt', available: true }, LOCALES.en.llamaState.source_api],
      ['en', { backendType: 'llamacpp', available: false }, LOCALES.en.llamaState.source_fallback],
      ['ru', { backendType: 'llamacpp', available: true }, LOCALES.ru.llamaState.source_log],
      ['ru', { backendType: 'basalt', available: true }, LOCALES.ru.llamaState.source_api],
      ['ru', { backendType: 'llamacpp', available: false }, LOCALES.ru.llamaState.source_fallback],
      ['zh', { backendType: 'llamacpp', available: true }, LOCALES.zh.llamaState.source_log],
      ['zh', { backendType: 'basalt', available: true }, LOCALES.zh.llamaState.source_api],
      ['zh', { backendType: 'llamacpp', available: false }, LOCALES.zh.llamaState.source_fallback]
    ]
    for (const [loc, props, expected] of cases) {
      setLocale(loc)
      const wrapper = mountCard(props)
      await nextTick()
      expect(wrapper.find('.badge').text()).toBe(expected)
      wrapper.unmount()
    }
  })
})
