import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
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

describe('HostCard data source badge (task 10.1)', () => {
  beforeEach(() => setLocale('en'))
  afterEach(() => setLocale('en'))

  it('reports ssh+http with the both label when every source is available', () => {
    const wrapper = mountCard({ online: true, ssh_ok: true })
    expect(wrapper.attributes('data-source')).toBe('ssh+http')
    expect(wrapper.find('.source-badge').text()).toBe(LOCALES.en.source.both)
    expect(wrapper.attributes('data-degraded')).toBe('false')
    expect(wrapper.find('.degraded-badge').exists()).toBe(false)
    expect(wrapper.find('a.host-card').classes()).not.toContain('card-degraded')
  })

  it('reports ssh-only, http-only and none states with lowercase data-source values', () => {
    const sshOnly = mountCard({ online: false, ssh_ok: true })
    expect(sshOnly.attributes('data-source')).toBe('ssh')
    expect(sshOnly.find('.source-badge').text()).toBe(LOCALES.en.source.ssh)

    const httpOnly = mountCard({ online: true, ssh_ok: false })
    expect(httpOnly.attributes('data-source')).toBe('http')
    expect(httpOnly.find('.source-badge').text()).toBe(LOCALES.en.source.http)

    const dead = mountCard({ online: false, ssh_ok: false })
    expect(dead.attributes('data-source')).toBe('none')
    expect(dead.find('.source-badge').text()).toBe(LOCALES.en.ui.unavailable)
  })

  it('marks a single missing source as degraded and recovers when it returns', async () => {
    const degradedHost = mountCard({ online: true, ssh_ok: false })
    expect(degradedHost.attributes('data-degraded')).toBe('true')
    expect(degradedHost.find('.degraded-badge').text()).toBe(LOCALES.en.source.degraded)
    expect(degradedHost.find('a.host-card').classes()).toContain('card-degraded')

    // recovery: ssh comes back
    await degradedHost.setProps({ host: baseHost({ online: true, ssh_ok: true }) })
    expect(degradedHost.attributes('data-degraded')).toBe('false')
    expect(degradedHost.find('.degraded-badge').exists()).toBe(false)
    expect(degradedHost.find('a.host-card').classes()).not.toContain('card-degraded')
    expect(degradedHost.attributes('data-source')).toBe('ssh+http')
  })

  it('is degraded when both sources are down', () => {
    const wrapper = mountCard({ online: false, ssh_ok: false })
    expect(wrapper.attributes('data-degraded')).toBe('true')
    expect(wrapper.find('.degraded-badge').exists()).toBe(true)
  })

  it('localizes source labels in en/ru/zh', async () => {
    const cases = [
      ['en', { online: true, ssh_ok: true }, 'source', 'both'],
      ['ru', { online: true, ssh_ok: true }, 'source', 'both'],
      ['zh', { online: true, ssh_ok: true }, 'source', 'both'],
      ['ru', { online: false, ssh_ok: true }, 'source', 'ssh'],
      ['zh', { online: false, ssh_ok: true }, 'source', 'ssh'],
      ['ru', { online: false, ssh_ok: false }, 'source', 'degraded']
    ]
    for (const [loc, host, section, key] of cases) {
      setLocale(loc)
      const wrapper = mountCard(host)
      await wrapper.vm.$nextTick()
      if (key === 'degraded') {
        expect(wrapper.find('.degraded-badge').text()).toBe(LOCALES[loc][section][key])
      } else {
        expect(wrapper.find('.source-badge').text()).toBe(LOCALES[loc][section][key])
      }
      wrapper.unmount()
    }
  })
})

describe('HostCard freshness badge (task 10.1)', () => {
  beforeEach(() => setLocale('en'))
  afterEach(() => setLocale('en'))

  it('shows a live badge by default (connected ws transport)', () => {
    const wrapper = mountCard({}, { connected: true, transport: 'ws' })
    const badge = wrapper.find('.freshness-badge')
    expect(badge.attributes('data-freshness')).toBe('live')
    expect(badge.text()).toBe(LOCALES.en.source.live)
    expect(badge.classes()).toContain('ok')
  })

  it('shows polling with the interval and updates when pollIntervalMs changes', async () => {
    const wrapper = mountCard({}, { connected: false, transport: 'polling', pollIntervalMs: 2000 })
    const badge = wrapper.find('.freshness-badge')
    expect(badge.attributes('data-freshness')).toBe('polling')
    expect(badge.text()).toBe(LOCALES.en.source.polling.replace('{interval}', '2s'))
    expect(badge.text()).toBe('polling · 2s')
    expect(badge.classes()).toContain('warn')

    await wrapper.setProps({ pollIntervalMs: 5000 })
    expect(wrapper.find('.freshness-badge').text()).toBe('polling · 5s')

    await wrapper.setProps({ pollIntervalMs: 1000 })
    expect(wrapper.find('.freshness-badge').text()).toBe('polling · 1s')
  })

  it('treats a disconnected ws transport as polling', () => {
    const wrapper = mountCard({}, { connected: false, transport: 'ws', pollIntervalMs: 2000 })
    expect(wrapper.find('.freshness-badge').attributes('data-freshness')).toBe('polling')
  })

  it('prefers the stale badge over polling/live', () => {
    const wrapper = mountCard({}, { connected: false, transport: 'polling', pollIntervalMs: 2000, stale: true })
    const badge = wrapper.find('.freshness-badge')
    expect(badge.attributes('data-freshness')).toBe('stale')
    expect(badge.text()).toBe(LOCALES.en.source.stale)
    expect(badge.classes()).toContain('dim')
  })

  it('localizes freshness labels in en/ru/zh', async () => {
    const cases = [
      ['en', {}, 'live'],
      ['ru', {}, 'live'],
      ['zh', {}, 'live'],
      ['ru', { transport: 'polling', pollIntervalMs: 2000 }, 'polling'],
      ['zh', { transport: 'polling', pollIntervalMs: 2000 }, 'polling'],
      ['ru', { stale: true }, 'stale'],
      ['zh', { stale: true }, 'stale']
    ]
    for (const [loc, extra, key] of cases) {
      setLocale(loc)
      const wrapper = mountCard({}, { connected: key === 'live', ...extra })
      await wrapper.vm.$nextTick()
      const badge = wrapper.find('.freshness-badge')
      if (key === 'polling') {
        expect(badge.text()).toBe(LOCALES[loc].source.polling.replace('{interval}', '2s'))
      } else {
        expect(badge.text()).toBe(LOCALES[loc].source[key])
      }
      wrapper.unmount()
    }
  })
})