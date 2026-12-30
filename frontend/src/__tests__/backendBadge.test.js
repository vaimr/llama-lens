import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import HostCard from '../components/HostCard.vue'
import TopBar from '../components/TopBar.vue'
import { setLocale, LOCALES } from '../i18n'

// add-gufo-support task 5.1: gufo badge on portal card + detail header,
// llama.cpp/basalt labels unchanged, missing backend_type → no badge.

function mountHostCard(backendType) {
  const host = {
    id: 'box1',
    name: 'gpu-box-01',
    online: true,
    ssh_ok: true,
    alerts_count: 0,
    alerts: [],
    model_name: 'Qwen3-30B-A3B',
    n_params: 30e9,
    gen_speed_tps: 42.1,
    prompt_speed_tps: 0,
    speed_spark: [],
    gpus: [],
    cpu_pct: 30,
    mem_pct: 55
  }
  if (backendType !== null && backendType !== undefined) host.backend_type = backendType
  return mount(HostCard, {
    props: { host },
    global: { stubs: { 'router-link': RouterLinkStub } }
  })
}

function mountTopBar(backendType) {
  const props = { hostName: 'gpu-box-01', llamaOnline: true, sshOk: true, stats: null }
  if (backendType !== null && backendType !== undefined) props.backendType = backendType
  return mount(TopBar, {
    props,
    global: { stubs: { 'router-link': RouterLinkStub } }
  })
}

function badgeTexts(wrapper) {
  return wrapper.findAll('.badge').map((n) => n.text())
}

describe('backend badge (task 5.1: gufo added, existing unchanged)', () => {
  afterEach(() => setLocale('en'))

  it('labels gufo hosts as gufo on the portal card and the detail header', () => {
    const card = mountHostCard('gufo')
    expect(card.find('.backend-badge').exists()).toBe(true)
    expect(card.find('.backend-badge').text()).toBe(LOCALES.en.backend.gufo)
    card.unmount()
    const top = mountTopBar('gufo')
    expect(badgeTexts(top)).toContain(LOCALES.en.backend.gufo)
    top.unmount()
  })

  it('keeps llama.cpp and basalt badge labels exactly as before', () => {
    const cardL = mountHostCard('llamacpp')
    expect(cardL.find('.backend-badge').text()).toBe('llama.cpp')
    cardL.unmount()
    const cardB = mountHostCard('basalt')
    expect(cardB.find('.backend-badge').text()).toBe('basalt')
    cardB.unmount()
    const topL = mountTopBar('llamacpp')
    expect(badgeTexts(topL)).toContain('llama.cpp')
    topL.unmount()
    const topB = mountTopBar('basalt')
    expect(badgeTexts(topB)).toContain('basalt')
    topB.unmount()
  })

  it('renders no backend badge when backend_type is missing (old payloads)', () => {
    const card = mountHostCard(null)
    expect(card.find('.backend-badge').exists()).toBe(false)
    card.unmount()
    const top = mountTopBar(null)
    const texts = badgeTexts(top)
    expect(texts).not.toContain('gufo')
    expect(texts).not.toContain('llama.cpp')
    expect(texts).not.toContain('basalt')
    top.unmount()
  })

  it('localizes the gufo badge in en/ru/zh (engine name untranslated)', async () => {
    for (const loc of ['en', 'ru', 'zh']) {
      setLocale(loc)
      const card = mountHostCard('gufo')
      await card.vm.$nextTick()
      expect(card.find('.backend-badge').text()).toBe(LOCALES[loc].backend.gufo)
      card.unmount()
      const top = mountTopBar('gufo')
      expect(badgeTexts(top)).toContain(LOCALES[loc].backend.gufo)
      top.unmount()
    }
  })
})