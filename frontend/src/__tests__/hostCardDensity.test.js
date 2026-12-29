import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import HostCard from '../components/HostCard.vue'
import { setLocale, LOCALES } from '../i18n'

const DENSITY_KEY = 'llamalens.portal.density'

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
    speed_spark: [
      [0, 10],
      [1, 20],
      [2, 15]
    ],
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

function stubMobileWidth(matches) {
  window.matchMedia = vi.fn((query) => ({
    matches: matches && query.includes('(max-width: 768px)'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {}
  }))
}

describe('HostCard density modes (task 3.3)', () => {
  beforeEach(() => {
    localStorage.clear()
    setLocale('en')
  })
  afterEach(() => {
    delete window.matchMedia
    localStorage.clear()
    setLocale('en')
  })

  it('defaults to compact with data-density="compact" and hides expanded-only content', () => {
    const wrapper = mountCard()
    expect(wrapper.attributes('data-density')).toBe('compact')
    // visible in compact
    expect(wrapper.find('[role="img"]').exists()).toBe(true)
    expect(wrapper.find('.hostname').exists()).toBe(true)
    expect(wrapper.find('.backend-badge').exists()).toBe(true)
    expect(wrapper.find('.model').exists()).toBe(true)
    expect(wrapper.find('.speed').exists()).toBe(true)
    expect(wrapper.find('.gpu-row').exists()).toBe(true)
    expect(wrapper.find('.gpu-row .bar').exists()).toBe(true)
    // hidden in compact
    expect(wrapper.find('.prefill').exists()).toBe(false)
    expect(wrapper.find('svg.spark').exists()).toBe(false)
    expect(wrapper.find('.gpu-mem').exists()).toBe(false)
    expect(wrapper.find('.bottom').exists()).toBe(false)
  })

  it('hides connection notes in compact and shows them in expanded', async () => {
    const compact = mountCard({ online: false, ssh_ok: false })
    expect(compact.find('.bottom').exists()).toBe(false)
    expect(compact.text()).not.toContain(LOCALES.en.hostCard.ssh_disconnected)
    expect(compact.text()).not.toContain(LOCALES.en.hostCard.llama_offline)

    await compact.find('.density-toggle').trigger('click')
    expect(compact.find('.bottom').exists()).toBe(true)
    expect(compact.text()).toContain(LOCALES.en.hostCard.ssh_disconnected)
    expect(compact.text()).toContain(LOCALES.en.hostCard.llama_offline)
  })

  it('toggles to expanded showing prefill, sparkline, CPU/MEM row and VRAM text', async () => {
    const wrapper = mountCard()
    expect(wrapper.find('.density-toggle').attributes('aria-expanded')).toBe('false')
    await wrapper.find('.density-toggle').trigger('click')
    expect(wrapper.attributes('data-density')).toBe('expanded')
    expect(wrapper.find('.density-toggle').attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('.prefill').exists()).toBe(true)
    expect(wrapper.find('svg.spark').exists()).toBe(true)
    expect(wrapper.find('.gpu-mem').exists()).toBe(true)
    expect(wrapper.find('.gpu-mem').text()).toContain(LOCALES.en.hostCard.vram)
    expect(wrapper.find('.bottom').exists()).toBe(true)
    expect(wrapper.find('.bottom').text()).toContain(LOCALES.en.hostCard.cpu)
    expect(wrapper.find('.bottom').text()).toContain(LOCALES.en.hostCard.mem)
  })

  it('toggle button is accessible: aria-expanded + localized aria-label (en/ru/zh)', async () => {
    for (const loc of ['en', 'ru', 'zh']) {
      setLocale(loc)
      localStorage.removeItem(DENSITY_KEY) // each locale iteration starts compact
      const wrapper = mountCard()
      const btn = wrapper.find('.density-toggle')
      expect(btn.attributes('aria-label')).toBe(LOCALES[loc].density.expand)
      expect(btn.attributes('aria-expanded')).toBe('false')
      await btn.trigger('click')
      expect(wrapper.find('.density-toggle').attributes('aria-label')).toBe(LOCALES[loc].density.collapse)
      expect(wrapper.find('.density-toggle').attributes('aria-expanded')).toBe('true')
      wrapper.unmount()
    }
  })

  it('toggle click does not navigate the card link and prevents default', async () => {
    const wrapper = mountCard()
    const root = wrapper.find('a.host-card')
    let rootClicks = 0
    const onRootClick = () => { rootClicks++ }
    root.element.addEventListener('click', onRootClick)

    const ev = new Event('click', { bubbles: true, cancelable: true })
    wrapper.find('.density-toggle').element.dispatchEvent(ev)
    await wrapper.vm.$nextTick()

    expect(ev.defaultPrevented).toBe(true)
    expect(rootClicks).toBe(0)
    root.element.removeEventListener('click', onRootClick)
    // the toggle itself still worked
    expect(wrapper.attributes('data-density')).toBe('expanded')
  })

  it('persists the preference to localStorage and restores it on remount', async () => {
    const wrapper = mountCard()
    expect(localStorage.getItem(DENSITY_KEY)).toBe(null)
    await wrapper.find('.density-toggle').trigger('click')
    expect(localStorage.getItem(DENSITY_KEY)).toBe('expanded')

    const reloaded = mountCard()
    expect(reloaded.attributes('data-density')).toBe('expanded')
    await reloaded.find('.density-toggle').trigger('click')
    expect(localStorage.getItem(DENSITY_KEY)).toBe('compact')
    const reloaded2 = mountCard()
    expect(reloaded2.attributes('data-density')).toBe('compact')
  })

  it('ignores invalid stored values and falls back to compact', () => {
    localStorage.setItem(DENSITY_KEY, 'banana')
    const wrapper = mountCard()
    expect(wrapper.attributes('data-density')).toBe('compact')
  })

  it('survives localStorage access errors (privacy mode)', async () => {
    const getSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const setSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    let wrapper
    expect(() => { wrapper = mountCard() }).not.toThrow()
    expect(wrapper.attributes('data-density')).toBe('compact')
    expect(() => wrapper.find('.density-toggle').trigger('click')).not.toThrow()
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('data-density')).toBe('expanded')
    getSpy.mockRestore()
    setSpy.mockRestore()
  })

  it('defaults to compact on mobile width when no preference is stored', () => {
    stubMobileWidth(true)
    const wrapper = mountCard()
    expect(wrapper.attributes('data-density')).toBe('compact')
  })

  it('still honors an explicit stored expanded preference on mobile width', () => {
    stubMobileWidth(true)
    localStorage.setItem(DENSITY_KEY, 'expanded')
    const wrapper = mountCard()
    expect(wrapper.attributes('data-density')).toBe('expanded')
  })
})