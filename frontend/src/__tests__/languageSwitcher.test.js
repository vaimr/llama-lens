import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import LanguageSwitcher from '../components/LanguageSwitcher.vue'
import { locale, setLocale, SUPPORTED } from '../i18n'

function dispatchKey(key, opts = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }))
}

describe('LanguageSwitcher (task 4.2)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })
  afterEach(() => {
    setLocale('en')
    document.body.innerHTML = ''
  })

  it('renders visible segmented buttons for every supported locale', () => {
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    const segments = wrapper.findAll('.lang-segment')
    expect(segments.length).toBe(SUPPORTED.length)
    // Labels come from language.* (EN / РУ / ZH in the active locale)
    segments.forEach((s) => expect(s.text().length).toBeGreaterThan(0))
    // Each segment carries a localized aria-label mentioning the language label
    segments.forEach((s, i) => {
      expect(s.attributes('aria-label')).toContain('Language')
      expect(s.attributes('aria-pressed')).toBe(locale.value === SUPPORTED[i] ? 'true' : 'false')
    })
    wrapper.unmount()
  })

  it('marks only the active locale as pressed and switches on click', async () => {
    setLocale('en')
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    let pressed = wrapper.findAll('.lang-segment').filter((s) => s.attributes('aria-pressed') === 'true')
    expect(pressed.length).toBe(1)
    expect(pressed[0].text()).toContain('EN')

    await wrapper.findAll('.lang-segment')[1].trigger('click')
    expect(locale.value).toBe('ru')
    pressed = wrapper.findAll('.lang-segment').filter((s) => s.attributes('aria-pressed') === 'true')
    expect(pressed.length).toBe(1)
    expect(pressed[0].text()).toContain('РУ')

    await wrapper.findAll('.lang-segment')[2].trigger('click')
    expect(locale.value).toBe('zh')
    wrapper.unmount()
  })

  it('mobile toggle opens the menu, focuses inside, and reflects aria-expanded', async () => {
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="lang-mobile-btn"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('aria-haspopup')).toBe('menu')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="lang-menu"]').exists()).toBe(false)

    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')
    const menu = wrapper.find('[data-testid="lang-menu"]')
    expect(menu.exists()).toBe(true)
    expect(menu.attributes('role')).toBe('menu')
    // Initial focus moved inside the menu
    await new Promise((r) => setTimeout(r, 0))
    expect(menu.element.contains(document.activeElement)).toBe(true)

    const items = menu.findAll('[role="menuitemradio"]')
    expect(items.length).toBe(SUPPORTED.length)
    wrapper.unmount()
  })

  it('traps Tab/Shift+Tab inside the menu and cannot escape', async () => {
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="lang-mobile-btn"]')
    await btn.trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    const menu = wrapper.find('[data-testid="lang-menu"]')
    const items = menu.findAll('[role="menuitemradio"]')
    const last = items[items.length - 1].element

    // Focus the last item, press Tab → wraps to first
    last.focus()
    dispatchKey('Tab')
    expect(document.activeElement).toBe(items[0].element)

    // Focus the first item, Shift+Tab → wraps to last
    items[0].element.focus()
    dispatchKey('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)
    wrapper.unmount()
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="lang-mobile-btn"]')
    btn.element.focus()
    await btn.trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.find('[data-testid="lang-menu"]').exists()).toBe(true)

    dispatchKey('Escape')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="lang-menu"]').exists()).toBe(false)
    expect(btn.attributes('aria-expanded')).toBe('false')
    // Focus returned to the trigger
    expect(document.activeElement).toBe(btn.element)
    wrapper.unmount()
  })

  it('switching locale from the mobile menu closes the menu', async () => {
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="lang-mobile-btn"]')
    await btn.trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    const ruItem = wrapper.find('[data-testid="lang-menu-item-ru"]')
    expect(ruItem.exists()).toBe(true)
    await ruItem.trigger('click')
    expect(locale.value).toBe('ru')
    expect(wrapper.find('[data-testid="lang-menu"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('backdrop click closes the menu', async () => {
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    await wrapper.find('[data-testid="lang-mobile-btn"]').trigger('click')
    expect(wrapper.find('[data-testid="lang-backdrop"]').exists()).toBe(true)
    await wrapper.find('[data-testid="lang-backdrop"]').trigger('click')
    expect(wrapper.find('[data-testid="lang-menu"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('renders both variants regardless of matchMedia (CSS controls visibility)', () => {
    // jsdom has no matchMedia; component must not crash and must render
    // both desktop segments and the mobile button.
    const wrapper = mount(LanguageSwitcher, { attachTo: document.body })
    expect(wrapper.findAll('.lang-segment').length).toBe(SUPPORTED.length)
    expect(wrapper.find('[data-testid="lang-mobile-btn"]').exists()).toBe(true)
    wrapper.unmount()
  })
})