import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import ShortcutHelp from '../components/ShortcutHelp.vue'
import { setLocale } from '../i18n'

describe('shortcut help overlay', () => {
  afterEach(() => setLocale('en'))

  it('is closed unless open is true', () => {
    const wrapper = mount(ShortcutHelp, { props: { open: false, tabCount: 3 } })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('lists navigation, section shortcuts only when tabs exist, copy and help', () => {
    const noTabs = mount(ShortcutHelp, { props: { open: true, tabCount: 0 } })
    expect(noTabs.text()).toContain('Navigate the event stream')
    expect(noTabs.text()).not.toContain('Jump to a section')
    expect(noTabs.text()).toContain('Copy selected request or model path')

    const withTabs = mount(ShortcutHelp, { props: { open: true, tabCount: 4 } })
    expect(withTabs.text()).toContain('Jump to a section')
    expect(withTabs.find('.sc-list').text()).toContain('4')
  })

  it('emits close from the close button and backdrop', async () => {
    const wrapper = mount(ShortcutHelp, { props: { open: true, tabCount: 3 } })
    await wrapper.find('.sc-close').trigger('click')
    await wrapper.find('.sc-backdrop').trigger('click')
    expect(wrapper.emitted('close').length).toBeGreaterThanOrEqual(2)
  })

  it('renders localized labels in ru and zh', () => {
    setLocale('ru')
    expect(mount(ShortcutHelp, { props: { open: true } }).text()).toContain('Горячие клавиши')
    setLocale('zh')
    expect(mount(ShortcutHelp, { props: { open: true } }).text()).toContain('键盘快捷键')
  })
})
