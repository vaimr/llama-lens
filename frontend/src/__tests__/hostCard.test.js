import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import HostCard from '../components/HostCard.vue'
import { setLocale, LOCALES } from '../i18n'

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

function mountCard(hostOverrides = {}, extraProps = {}) {
  return mount(HostCard, {
    props: { host: baseHost(hostOverrides), ...extraProps },
    global: { stubs: { 'router-link': RouterLinkStub } }
  })
}

// Reduced-motion stub makes useCountUp apply the target value synchronously,
// so speed text assertions are deterministic.
function stubReducedMotion() {
  window.matchMedia = vi.fn((query) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {}
  }))
}

describe('HostCard base rendering', () => {
  afterEach(() => setLocale('en'))

  it('keeps the router-link root with card classes and host identity', () => {
    const wrapper = mountCard()
    const root = wrapper.find('a.host-card')
    expect(root.exists()).toBe(true)
    expect(root.classes()).toContain('glass')
    expect(wrapper.find('.hostname').text()).toBe('gpu-box-01')
    expect(wrapper.find('.model-name').text()).toBe('Qwen3-30B-A3B')
    expect(wrapper.find('.alert-badge').exists()).toBe(false)
  })

  it('shows the alert count badge only when there are alerts', () => {
    expect(mountCard({ alerts_count: 0 }).find('.alert-badge').exists()).toBe(false)
    const wrapper = mountCard({ alerts_count: 3 })
    expect(wrapper.find('.alert-badge').text()).toBe('3')
  })
})

describe('HostCard speed formatting', () => {
  beforeEach(() => stubReducedMotion())
  afterEach(() => {
    delete window.matchMedia
    setLocale('en')
  })

  it('formats generation speed with the active locale (EN 42.1)', async () => {
    setLocale('en')
    const wrapper = mountCard({ online: true, gen_speed_tps: 42.1 })
    expect(wrapper.find('.speed-num .big').text()).toBe('42.1')
    expect(wrapper.find('.speed-num .unit').text()).toBe(LOCALES.en.units.tok_s)
  })

  it('formats generation speed with the active locale (RU comma decimal)', async () => {
    setLocale('ru')
    const wrapper = mountCard({ online: true, gen_speed_tps: 42.1 })
    expect(wrapper.find('.speed-num .big').text()).toBe('42,1')
  })

  it('counts speed down to zero for offline hosts (muted)', () => {
    const wrapper = mountCard({ online: false, gen_speed_tps: 42.1 })
    expect(wrapper.find('.speed-num .big').text()).toBe('0.0')
    expect(wrapper.find('.speed').classes()).toContain('muted')
  })
})

describe('HostCard status indicator (task 4.1)', () => {
  afterEach(() => setLocale('en'))

  it('replaces the color-only dot with a StatusIndicator (role=img)', () => {
    const wrapper = mountCard({ online: true, ssh_ok: true })
    expect(wrapper.find('.dot').exists()).toBe(false)
    const si = wrapper.find('[role="img"]')
    expect(si.exists()).toBe(true)
    expect(si.attributes('data-state')).toBe('online')
    expect(si.attributes('data-shape')).toBe('circle')
  })

  it('maps online -> circle, ssh-only -> warning triangle, neither -> offline diamond', () => {
    const online = mountCard({ online: true, ssh_ok: true }).find('[role="img"]')
    expect(online.attributes('data-state')).toBe('online')
    expect(online.attributes('data-shape')).toBe('circle')

    const sshOnly = mountCard({ online: false, ssh_ok: true }).find('[role="img"]')
    expect(sshOnly.attributes('data-state')).toBe('warning')
    expect(sshOnly.attributes('data-shape')).toBe('triangle')

    const dead = mountCard({ online: false, ssh_ok: false }).find('[role="img"]')
    expect(dead.attributes('data-state')).toBe('offline')
    expect(dead.attributes('data-shape')).toBe('diamond')
  })

  it('localizes the aria-label via status.* in en/ru/zh for all three states', async () => {
    const cases = [
      ['en', { online: true, ssh_ok: true }, 'online'],
      ['en', { online: false, ssh_ok: true }, 'warning'],
      ['en', { online: false, ssh_ok: false }, 'offline'],
      ['ru', { online: true, ssh_ok: true }, 'online'],
      ['ru', { online: false, ssh_ok: true }, 'warning'],
      ['ru', { online: false, ssh_ok: false }, 'offline'],
      ['zh', { online: true, ssh_ok: true }, 'online'],
      ['zh', { online: false, ssh_ok: true }, 'warning'],
      ['zh', { online: false, ssh_ok: false }, 'offline']
    ]
    for (const [loc, host, state] of cases) {
      setLocale(loc)
      const wrapper = mountCard(host)
      await wrapper.vm.$nextTick()
      const si = wrapper.find('[role="img"]')
      expect(si.attributes('data-state')).toBe(state)
      expect(si.attributes('aria-label')).toBe(LOCALES[loc].status[state])
      wrapper.unmount()
    }
  })
})