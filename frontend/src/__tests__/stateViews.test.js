import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, shallowRef, nextTick } from 'vue'
import { shallowMount } from '@vue/test-utils'
import PortalView from '../views/PortalView.vue'
import HostDetailView from '../views/HostDetailView.vue'
import { usePortalStream, useHostStream } from '../stream'
import { api } from '../api'
import { setLocale } from '../i18n'

vi.mock('../stream', () => ({
  usePortalStream: vi.fn(),
  useHostStream: vi.fn()
}))

vi.mock('../api', () => ({
  api: {
    hosts: vi.fn(),
    overview: vi.fn(),
    history: vi.fn(),
    events: vi.fn(),
    stats: vi.fn(),
    thresholds: vi.fn(),
    resetAllStats: vi.fn(),
    resetHostStats: vi.fn()
  }
}))

function portalStreamState(overrides = {}) {
  return {
    hosts: shallowRef([]),
    connected: ref(false),
    transport: ref('ws'),
    pollIntervalMs: ref(1000),
    lastUpdated: ref(null),
    stale: ref(false),
    status: ref('loading'),
    error: ref(null),
    retry: vi.fn(),
    ...overrides
  }
}

function hostStreamState(overrides = {}) {
  return {
    snapshot: ref(null),
    connected: ref(false),
    degraded: ref(false),
    mode: ref('ws'),
    setMode: vi.fn(),
    status: ref('loading'),
    error: ref(null),
    retry: vi.fn(),
    lastUpdated: ref(null),
    pollIntervalMs: ref(1000),
    stale: ref(false),
    transport: ref('ws'),
    ...overrides
  }
}

function mountPortal(state) {
  usePortalStream.mockReturnValue(state)
  return shallowMount(PortalView, {
    global: { stubs: { RouterLink: true } }
  })
}

function mountDetail(state, id = 'h1') {
  useHostStream.mockReturnValue(state)
  return shallowMount(HostDetailView, {
    props: { id },
    global: { stubs: { RouterLink: true } }
  })
}

const SNAP = {
  ts: 1000,
  host: { name: 'Host A' },
  llama: {
    online: true,
    speed_source: 'api',
    gen_speed_tps: 10,
    prompt_speed_tps: 0,
    model: { name: 'model.gguf' },
    log: { context: {}, mtp: {}, state: {} },
    slots: [],
    status: {},
    telemetry: {}
  },
  host_metrics: { reachable: true, gpus: [], cpu: {}, mem: {}, disk: {}, net: {} },
  alerts: [],
  events: [],
  thresholds: { mtp: { warn: 60, danger: 45 } },
  inverted_metrics: ['mtp']
}

describe('PortalView data states (task 5.4)', () => {
  beforeEach(() => {
    setLocale('en')
    api.history.mockResolvedValue({ series: {} })
    vi.stubGlobal('requestAnimationFrame', undefined)
  })

  it('loading shows skeletons with aria-busy/loading label', () => {
    const wrapper = mountPortal(portalStreamState())
    expect(wrapper.attributes('data-state')).toBe('loading')
    expect(wrapper.findAll('.skeleton').length).toBeGreaterThan(0)
    expect(wrapper.find('.portal-error').exists()).toBe(false)
    expect(wrapper.find('.portal-empty').exists()).toBe(false)
    wrapper.unmount()
  })

  it('error shows localized error + Retry calling retry()', async () => {
    const state = portalStreamState({ status: ref('error'), error: ref('network down') })
    const wrapper = mountPortal(state)
    expect(wrapper.attributes('data-state')).toBe('error')
    const panel = wrapper.find('.portal-error')
    expect(panel.exists()).toBe(true)
    expect(panel.attributes('role')).toBe('alert')
    expect(panel.text()).toContain('network down')
    await wrapper.find('.retry-btn').trigger('click')
    expect(state.retry).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('empty shows illustration + config-help CTA and opens/closes config dialog', async () => {
    const wrapper = mountPortal(portalStreamState({ status: ref('ready') }))
    expect(wrapper.attributes('data-state')).toBe('empty')
    const empty = wrapper.find('.portal-empty')
    expect(empty.exists()).toBe(true)
    expect(empty.find('.empty-illustration').exists()).toBe(true)
    await wrapper.find('.config-cta').trigger('click')
    await nextTick()
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(dialog.text()).toContain('config/hosts.yaml')
    await wrapper.find('.config-done').trigger('click')
    await nextTick()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('success renders host cards and stats panel without state panels', () => {
    const hosts = [{ id: 'h1', name: 'Host A', online: true, ssh_ok: true }]
    const wrapper = mountPortal(portalStreamState({
      status: ref('ready'),
      hosts: shallowRef(hosts)
    }))
    expect(wrapper.attributes('data-state')).toBe('ready')
    expect(wrapper.findAllComponents({ name: 'HostCard' })).toHaveLength(1)
    expect(wrapper.findAllComponents({ name: 'StatsPanel' })).toHaveLength(1)
    expect(wrapper.find('.portal-error').exists()).toBe(false)
    expect(wrapper.find('.portal-empty').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('HostDetailView data states (tasks 5.3/5.4)', () => {
  beforeEach(() => {
    setLocale('en')
    api.history.mockResolvedValue({ series: {} })
  })

  it('loading shows skeleton + aria-busy', () => {
    const wrapper = mountDetail(hostStreamState())
    expect(wrapper.find('main').attributes('aria-busy')).toBe('true')
    expect(wrapper.findAll('.skeleton').length).toBeGreaterThanOrEqual(3)
    expect(wrapper.find('[data-state="error"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('error shows Retry (calls retry) and back link', async () => {
    const state = hostStreamState({
      status: ref('error'),
      error: ref('GET /api/hosts/h1/overview → 500')
    })
    const wrapper = mountDetail(state)
    const panel = wrapper.find('[data-state="error"]')
    expect(panel.exists()).toBe(true)
    expect(panel.attributes('role')).toBe('alert')
    expect(panel.text()).toContain('500')
    await wrapper.find('.retry-btn').trigger('click')
    expect(state.retry).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.back-link').exists()).toBe(true)
    wrapper.unmount()
  })

  it('unknown host (404) shows unknown-host state with back link', () => {
    const state = hostStreamState({
      status: ref('error'),
      error: ref('GET /api/hosts/missing/overview → 404')
    })
    const wrapper = mountDetail(state, 'missing')
    const panel = wrapper.find('[data-state="unknown-host"]')
    expect(panel.exists()).toBe(true)
    expect(panel.text()).toContain('Host not found')
    expect(panel.text()).toContain('missing')
    expect(panel.find('.back-link').exists()).toBe(true)
    wrapper.unmount()
  })

  it('paused watermark renders even without a snapshot', () => {
    const state = hostStreamState({ status: ref('ready'), mode: ref('paused') })
    const wrapper = mountDetail(state)
    expect(wrapper.find('.paused-watermark').exists()).toBe(true)
    expect(wrapper.find('.paused-watermark').text()).toBe('Paused')
    wrapper.unmount()
  })

  it('success renders detail sections and inline error retry banner', () => {
    const state = hostStreamState({
      status: ref('ready'),
      snapshot: ref(SNAP),
      transport: ref('ws'),
      connected: ref(true),
      error: ref('temporary failure')
    })
    useHostStream.mockReturnValue(state)
    const wrapper = shallowMount(HostDetailView, {
      props: { id: 'h1' },
      global: { stubs: { RouterLink: true, LlamaStateCard: false } }
    })
    expect(wrapper.find('main').attributes('aria-busy')).toBe('false')
    expect(wrapper.find('[data-error="detail"]').exists()).toBe(true)
    expect(wrapper.find('#overview').exists()).toBe(true)
    // Thresholds passed to LlamaStateCard (declared props, task 10.3).
    const llamaCard = wrapper.findComponent({ name: 'LlamaStateCard' })
    expect(llamaCard.exists()).toBe(true)
    expect(llamaCard.props('thresholds')).toMatchObject({ mtp: { warn: 60, danger: 45 } })
    expect(llamaCard.props('invertedMetrics')).toEqual(['mtp'])
    wrapper.unmount()
  })

  it('names the unreachable banner by engine for offline gufo hosts', () => {
    const mk = (backendType) => {
      const llama = { ...SNAP.llama, online: false }
      if (backendType) llama.backend_type = backendType
      return { ...SNAP, llama, host_metrics: { ...SNAP.host_metrics, reachable: false } }
    }
    const g = mountDetail(hostStreamState({ status: ref('ready'), snapshot: ref(mk('gufo')) }))
    expect(g.find('.banner-danger').text()).toBe('Host unreachable (gufo offline + SSH disconnected)')
    g.unmount()
    const l = mountDetail(hostStreamState({ status: ref('ready'), snapshot: ref(mk('llamacpp')) }))
    expect(l.find('.banner-danger').text()).toBe('Host unreachable (llama offline + SSH disconnected)')
    l.unmount()
  })

  it('names the trend engine group per backend type (task 5.4)', () => {
    const cases = [
      ['llamacpp', 'llama'],
      ['basalt', 'basalt'],
      ['gufo', 'gufo'],
      [null, 'llama'] // backend_type missing → default llama label
    ]
    for (const [backendType, expected] of cases) {
      const llama = { ...SNAP.llama }
      if (backendType !== null) llama.backend_type = backendType
      const snap = { ...SNAP, llama }
      const wrapper = mountDetail(hostStreamState({
        status: ref('ready'),
        snapshot: ref(snap)
      }))
      const groups = wrapper.findAll('.trend-group')
      expect(groups.length).toBeGreaterThan(0)
      expect(groups[0].text()).toBe(expected)
      wrapper.unmount()
    }
  })
})
