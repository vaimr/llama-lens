import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import ThemeSwitcher from '../components/ThemeSwitcher.vue'
import { settings, setSimplified, SIMPLIFIED_KEY } from '../settings'
import { themeState, setTheme } from '../theme'
import { getFocusable } from '../useFocusTrap'

function dispatchKey(key, opts = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }))
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('ThemeSwitcher simplified toggle (task 3.2)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    setSimplified(false)
    setTheme('aurora')
  })
  afterEach(() => {
    setSimplified(false)
    document.body.innerHTML = ''
    localStorage.clear()
  })

  it('renders a toggle with aria-pressed and localized label', () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="simplified-toggle"]')
    expect(btn.exists()).toBe(true)
    expect(btn.text()).toBe('Simplified')
    expect(btn.attributes('aria-pressed')).toBe('false')
    expect(btn.attributes('title')).toBe('Standard mode')
    wrapper.unmount()
  })

  it('toggles simplified mode, persists to localStorage and sets data-simplified', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="simplified-toggle"]')

    await btn.trigger('click')
    expect(settings.simplified).toBe(true)
    expect(btn.attributes('aria-pressed')).toBe('true')
    expect(btn.attributes('title')).toBe('Simplified mode')
    expect(localStorage.getItem(SIMPLIFIED_KEY)).toBe('true')
    expect(document.documentElement.getAttribute('data-simplified')).toBe('true')

    await btn.trigger('click')
    expect(settings.simplified).toBe(false)
    expect(btn.attributes('aria-pressed')).toBe('false')
    expect(localStorage.getItem(SIMPLIFIED_KEY)).toBe('false')
    expect(document.documentElement.hasAttribute('data-simplified')).toBe(false)
    wrapper.unmount()
  })

  it('keeps the desktop theme select behavior', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    const select = wrapper.find('select')
    expect(select.exists()).toBe(true)
    await select.setValue('nord')
    expect(themeState.id).toBe('nord')
    expect(document.documentElement.getAttribute('data-theme')).toBe('nord')
    wrapper.unmount()
  })
})

describe('ThemeSwitcher mobile menu (tasks 3.4/4.4)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    setSimplified(false)
    setTheme('aurora')
  })
  afterEach(() => {
    setSimplified(false)
    document.body.innerHTML = ''
    localStorage.clear()
  })

  it('mobile button opens a focus-trapped menu with theme choices and the toggle', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="theme-mobile-btn"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('aria-label')).toBe('Open theme menu')
    expect(btn.attributes('aria-haspopup')).toBe('menu')
    expect(btn.attributes('aria-expanded')).toBe('false')

    btn.element.focus()
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')

    const menu = wrapper.find('[data-testid="theme-menu"]')
    expect(menu.exists()).toBe(true)
    expect(menu.attributes('role')).toBe('menu')
    await tick()
    // Initial focus inside the menu
    expect(menu.element.contains(document.activeElement)).toBe(true)

    // Theme items present (menuitemradio)
    const items = menu.findAll('[role="menuitemradio"]')
    expect(items.length).toBeGreaterThan(1)
    // Simplified toggle inside the menu
    expect(menu.find('[data-testid="simplified-toggle-menu"]').exists()).toBe(true)

    // Tab trap: focus last item, Tab wraps to first
    const focusables = getFocusable(menu.element)
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    last.focus()
    dispatchKey('Tab')
    expect(document.activeElement).toBe(first)
    first.focus()
    dispatchKey('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)

    wrapper.unmount()
  })

  it('selecting a theme from the menu switches theme and closes, restoring focus', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="theme-mobile-btn"]')
    btn.element.focus()
    await btn.trigger('click')
    await tick()

    const nordItem = wrapper.find('[data-testid="theme-item-nord"]')
    expect(nordItem.exists()).toBe(true)
    await nordItem.trigger('click')
    expect(themeState.id).toBe('nord')
    expect(wrapper.find('[data-testid="theme-menu"]').exists()).toBe(false)
    expect(btn.attributes('aria-expanded')).toBe('false')
    // Focus returned to the trigger
    expect(document.activeElement).toBe(btn.element)
    wrapper.unmount()
  })

  it('Escape closes the menu and returns focus to the trigger', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    const btn = wrapper.find('[data-testid="theme-mobile-btn"]')
    btn.element.focus()
    await btn.trigger('click')
    await tick()
    expect(wrapper.find('[data-testid="theme-menu"]').exists()).toBe(true)

    dispatchKey('Escape')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="theme-menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(btn.element)
    wrapper.unmount()
  })

  it('backdrop click closes the menu', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    await wrapper.find('[data-testid="theme-mobile-btn"]').trigger('click')
    expect(wrapper.find('[data-testid="theme-backdrop"]').exists()).toBe(true)
    await wrapper.find('[data-testid="theme-backdrop"]').trigger('click')
    expect(wrapper.find('[data-testid="theme-menu"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('simplified toggle inside the mobile menu works', async () => {
    const wrapper = mount(ThemeSwitcher, { attachTo: document.body })
    await wrapper.find('[data-testid="theme-mobile-btn"]').trigger('click')
    const menuToggle = wrapper.find('[data-testid="simplified-toggle-menu"]')
    await menuToggle.trigger('click')
    expect(settings.simplified).toBe(true)
    expect(menuToggle.attributes('aria-pressed')).toBe('true')
    expect(localStorage.getItem(SIMPLIFIED_KEY)).toBe('true')
    wrapper.unmount()
  })
})