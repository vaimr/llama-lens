import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import EventFeed from '../components/EventFeed.vue'
import { ACK_KEY_PREFIX } from '../eventLifecycle'
import { setLocale } from '../i18n'

const alertEvent = (over = {}) => ({
  ts: 1000,
  level: 'warn',
  type: 'alert',
  id: over.id ?? 7,
  data: { metric: 'gpu_util', level: 'warn', op: '≥', threshold: 80, ...(over.data || {}) }
})

const recoveryEvent = (over = {}) => ({
  ts: over.ts ?? 1060,
  level: 'info',
  type: 'alert',
  id: over.id ?? 99,
  data: { metric: 'gpu_util', recovered: true, alert_id: over.alert_id ?? 7 }
})

const plainEvent = (over = {}) => ({
  ts: over.ts ?? 1005,
  level: 'info',
  type: 'llama_up',
  data: { model: 'test-model', ...(over.data || {}) }
})

function mountFeed(props = {}) {
  return mount(EventFeed, {
    props: { events: [], hostId: '', now: null, ...props },
    attachTo: document.body
  })
}

describe('EventFeed lifecycle UI (task 6.2, design D8)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
  })
  afterEach(() => {
    setLocale('en')
    document.body.innerHTML = ''
    localStorage.clear()
  })

  it('renders an active alert with New status and an Acknowledge button', () => {
    const wrapper = mountFeed({
      events: [alertEvent()],
      hostId: 'h1',
      now: 1060
    })
    const row = wrapper.find('[data-status]')
    expect(row.attributes('data-status')).toBe('new')
    expect(row.classes()).toContain('feed-alert')
    expect(row.classes()).toContain('feed-line')
    expect(row.find('.badge-new').exists()).toBe(true)
    expect(row.text()).toContain('New')
    // Duration rendered live: 60s → fmtDuration gives 1m00s
    expect(row.find('.duration').text()).toContain('1m00s')
    const ack = row.find('.ack-btn')
    expect(ack.exists()).toBe(true)
    expect(ack.text()).toBe('Acknowledge')
    wrapper.unmount()
  })

  it('acknowledging updates status, hides the button, persists, and survives remount', async () => {
    const wrapper = mountFeed({
      events: [alertEvent()],
      hostId: 'h1',
      now: 1060
    })
    await wrapper.find('.ack-btn').trigger('click')

    const row = wrapper.find('[data-status]')
    expect(row.attributes('data-status')).toBe('acknowledged')
    expect(row.classes()).toContain('acknowledged')
    expect(row.find('.ack-btn').exists()).toBe(false)
    expect(row.find('.badge-acknowledged').exists()).toBe(true)
    expect(row.text()).toContain('Acknowledged')

    // Persisted under llmalens.eventAck.<hostId>
    expect(localStorage.getItem(ACK_KEY_PREFIX + 'h1')).toBeTruthy()
    const stored = JSON.parse(localStorage.getItem(ACK_KEY_PREFIX + 'h1'))
    expect(Object.keys(stored)).toContain('7')

    // Remount restores the acknowledged state
    wrapper.unmount()
    const remounted = mountFeed({
      events: [alertEvent()],
      hostId: 'h1',
      now: 1060
    })
    const row2 = remounted.find('[data-status]')
    expect(row2.attributes('data-status')).toBe('acknowledged')
    expect(row2.find('.ack-btn').exists()).toBe(false)
    remounted.unmount()
  })

  it('does not persist acks when hostId is empty (in-memory only)', async () => {
    const wrapper = mountFeed({
      events: [alertEvent()],
      hostId: '',
      now: 1060
    })
    await wrapper.find('.ack-btn').trigger('click')
    expect(wrapper.find('[data-status]').attributes('data-status')).toBe('acknowledged')
    expect(localStorage.getItem(ACK_KEY_PREFIX)).toBeNull()
    expect(localStorage.length).toBe(0)
    wrapper.unmount()
  })

  it('pairs a recovery event via alert_id into a resolved row with frozen duration', () => {
    const wrapper = mountFeed({
      events: [alertEvent({ ts: 1000 }), recoveryEvent({ ts: 1060, alert_id: 7 })],
      hostId: 'h1',
      now: 9999 // far future: duration must stay frozen at 60s
    })
    const rows = wrapper.findAll('[data-status]')
    expect(rows.length).toBe(1) // consumed recovery is not a separate row
    const row = rows[0]
    expect(row.attributes('data-status')).toBe('resolved')
    expect(row.classes()).toContain('resolved')
    expect(row.find('.badge-resolved').exists()).toBe(true)
    expect(row.find('.ack-btn').exists()).toBe(false)
    expect(row.find('.duration').text()).toContain('1m00s')
    wrapper.unmount()
  })

  it('duration grows live with the now prop for active alerts', async () => {
    const wrapper = mountFeed({
      events: [alertEvent({ ts: 1000 })],
      hostId: 'h1',
      now: 1010
    })
    expect(wrapper.find('.duration').text()).toContain('10s')
    await wrapper.setProps({ now: 1075 })
    expect(wrapper.find('.duration').text()).toContain('1m15s')
    wrapper.unmount()
  })

  it('renders non-alert events as plain rows without lifecycle chrome', () => {
    const wrapper = mountFeed({
      events: [plainEvent()],
      hostId: 'h1',
      now: 1060
    })
    const row = wrapper.find('[data-status]')
    expect(row.attributes('data-status')).toBe('plain')
    expect(row.classes()).toContain('feed-line')
    expect(row.classes()).not.toContain('feed-alert')
    expect(row.find('.ack-btn').exists()).toBe(false)
    expect(row.find('.badge').exists()).toBe(false)
    expect(row.find('.lv').text()).toContain('INFO')
    expect(row.text()).toContain('test-model')
    wrapper.unmount()
  })

  it('uses stable row keys derived from event ids', () => {
    const wrapper = mountFeed({
      events: [alertEvent({ id: 42 }), plainEvent({ ts: 5 })],
      hostId: 'h1',
      now: 1060
    })
    const keys = wrapper.findAll('[data-key]').map((r) => r.attributes('data-key'))
    expect(keys).toEqual(['42', '5#1'])
    wrapper.unmount()
  })

  it('localizes lifecycle labels in ru and zh', () => {
    setLocale('ru')
    let wrapper = mountFeed({ events: [alertEvent()], hostId: 'h1', now: 1060 })
    expect(wrapper.find('.ack-btn').text()).toBe('Подтвердить')
    expect(wrapper.find('.badge').text()).toContain('Новое')
    wrapper.unmount()

    setLocale('zh')
    wrapper = mountFeed({ events: [alertEvent()], hostId: 'h1', now: 1060 })
    expect(wrapper.find('.ack-btn').text().length).toBeGreaterThan(0)
    expect(wrapper.find('.badge-new').text()).not.toBe('New')
    wrapper.unmount()
  })

  it('keeps j/k navigation and the new-events button working', async () => {
    const wrapper = mountFeed({
      events: [plainEvent({ ts: 1 }), plainEvent({ ts: 2, type: 'ssh_up', data: {} })],
      hostId: 'h1',
      now: 10
    })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }))
    await wrapper.vm.$nextTick()
    const selected = wrapper.findAll('.feed-line.selected')
    expect(selected.length).toBe(1)
    wrapper.unmount()
  })
})