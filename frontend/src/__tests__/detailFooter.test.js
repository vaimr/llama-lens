import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import DetailFooter from '../components/DetailFooter.vue'

const EVENTS = [
  { ts: 1000, level: 'info', type: 'llama_up', data: {} },
  { ts: 1005, level: 'warn', type: 'model_change', data: { from: 'a', to: 'b' } }
]

describe('4.1 footer ticker and totals', () => {
  it('shows the newest event and emits focus-events on activation', async () => {
    const wrapper = mount(DetailFooter, {
      props: { events: EVENTS, stats: null }
    })
    const ticker = wrapper.find('.ticker')
    expect(ticker.classes()).toContain('event')
    expect(ticker.text()).toContain('Model changed: a → b')
    await ticker.trigger('click')
    expect(wrapper.emitted('focus-events')).toHaveLength(1)
  })

  it('shows the empty-state placeholder when there are no events', () => {
    const wrapper = mount(DetailFooter, {
      props: { events: [], stats: null }
    })
    const ticker = wrapper.find('.ticker')
    expect(ticker.classes()).toContain('empty')
    expect(ticker.text()).toBe('No events yet')
  })

  it('shows the unavailable state when events payload is unavailable', () => {
    const wrapper = mount(DetailFooter, {
      props: { events: null, stats: null }
    })
    const ticker = wrapper.find('.ticker')
    expect(ticker.classes()).toContain('unavailable')
    expect(ticker.text()).toBe('Events unavailable')
  })

  it('renders session totals from task 1.3 keys', () => {
    const wrapper = mount(DetailFooter, {
      props: {
        events: EVENTS,
        stats: { requests: 5, processed_tokens: 1200, generated_tokens: 340 }
      }
    })
    const text = wrapper.find('.totals').text()
    expect(text).toContain('Requests 5')
    expect(text).toContain('Prompt 1,200')
    expect(text).toContain('Generated 340')
  })

  it('hides totals when stats are absent (no fabricated zeros)', () => {
    const wrapper = mount(DetailFooter, {
      props: { events: EVENTS, stats: null }
    })
    expect(wrapper.find('.totals').exists()).toBe(false)
  })

  it('renders an expanded keyboard legend and emits help requests', async () => {
    const wrapper = mount(DetailFooter, {
      props: { events: EVENTS, stats: null, tabCount: 3 }
    })
    const keys = wrapper.find('.footer-keys')
    expect(keys.text()).toContain('j k navigate')
    expect(keys.text()).toContain('1–3 sections')
    expect(keys.text()).toContain('c copy')
    expect(keys.text()).toContain('? help')
    await keys.find('button').trigger('click')
    expect(wrapper.emitted('show-help')).toHaveLength(1)
  })

  it('hides numbered section hints when no tabs are available', () => {
    const wrapper = mount(DetailFooter, {
      props: { events: EVENTS, stats: null, tabCount: 0 }
    })
    expect(wrapper.find('.footer-keys').text()).not.toContain('sections')
  })
})
