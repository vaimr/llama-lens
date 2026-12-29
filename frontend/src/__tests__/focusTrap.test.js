import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { defineComponent, nextTick, ref, h } from 'vue'
import { useFocusTrap, getFocusable, FOCUSABLE_SELECTOR } from '../useFocusTrap'
import ShortcutHelp from '../components/ShortcutHelp.vue'

function dispatchKey(key, opts = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }))
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('useFocusTrap composable (task 4.4)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  function mountTrap() {
    const active = ref(false)
    const containerRef = ref(null)
    const escaped = ref(0)
    // The "outside" trigger lives in document.body, outside the mounted
    // component, so focus restoration survives unmount.
    const outside = document.createElement('button')
    outside.id = 'outside'
    outside.textContent = 'outside'
    document.body.appendChild(outside)
    const Host = defineComponent({
      setup() {
        useFocusTrap(containerRef, active, { onEscape: () => { escaped.value++ } })
        return () => h('div', [
          h('div', { ref: containerRef, id: 'trap' }, [
            h('button', { id: 'first' }, 'first'),
            h('button', { id: 'last' }, 'last')
          ])
        ])
      }
    })
    const wrapper = mount(Host, { attachTo: document.body })
    return { wrapper, active, containerRef, escaped, outside }
  }

  it('exports focusable selector and helper', () => {
    const el = document.createElement('div')
    el.innerHTML = '<button id="a">a</button><input disabled><a href="#x">x</a><span tabindex="0">s</span>'
    document.body.appendChild(el)
    const found = getFocusable(el)
    expect(found.length).toBe(3) // disabled input excluded
    expect(FOCUSABLE_SELECTOR).toContain('button')
    document.body.innerHTML = ''
  })

  it('moves focus inside on activation and traps Tab/Shift+Tab', async () => {
    const { wrapper, active } = mountTrap()
    const trap = document.getElementById('trap')
    const first = document.getElementById('first')
    const last = document.getElementById('last')

    active.value = true
    await nextTick()
    await tick()
    expect(trap.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toBe(first)

    // Tab on last → wraps to first
    last.focus()
    dispatchKey('Tab')
    expect(document.activeElement).toBe(first)

    // Shift+Tab on first → wraps to last
    first.focus()
    dispatchKey('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)

    // Tab inside (not on last) is left to the browser but must not throw
    first.focus()
    dispatchKey('Tab')
    wrapper.unmount()
  })

  it('calls onEscape on Escape and restores focus on deactivate', async () => {
    const { wrapper, active, escaped, outside } = mountTrap()
    outside.focus()

    active.value = true
    await nextTick()
    await tick()
    expect(escaped.value).toBe(0)

    dispatchKey('Escape')
    expect(escaped.value).toBe(1)

    active.value = false
    await nextTick()
    // Focus restored to the element focused before activation
    expect(document.activeElement).toBe(outside)
    wrapper.unmount()
  })

  it('restores focus on unmount while active', async () => {
    const { wrapper, active, outside } = mountTrap()
    outside.focus()
    active.value = true
    await nextTick()
    await tick()
    wrapper.unmount()
    expect(document.activeElement).toBe(outside)
  })
})

describe('ShortcutHelp focus trap integration (task 4.4)', () => {
  const HostApp = defineComponent({
    components: { ShortcutHelp },
    setup() {
      const open = ref(false)
      return () => h('div', [
        h('button', {
          id: 'trigger',
          onClick: () => { open.value = true }
        }, 'open help'),
        h(ShortcutHelp, {
          open: open.value,
          tabCount: 2,
          onClose: () => { open.value = false }
        })
      ])
    }
  })

  beforeEach(() => {
    document.body.innerHTML = ''
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('focus moves inside the dialog on open, cannot leave, Escape closes, focus returns', async () => {
    const wrapper = mount(HostApp, { attachTo: document.body })
    const trigger = document.getElementById('trigger')
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    // Open via the trigger click
    await wrapper.find('#trigger').trigger('click')
    await nextTick()
    await tick()

    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(dialog.element.contains(document.activeElement)).toBe(true)

    // Tab cycling stays inside
    const focusables = getFocusable(dialog.element)
    expect(focusables.length).toBeGreaterThan(0)
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    last.focus()
    dispatchKey('Tab')
    expect(document.activeElement).toBe(first)
    first.focus()
    dispatchKey('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)

    // Escape emits close → dialog unmounts, focus returns to trigger
    dispatchKey('Escape')
    await nextTick()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger)
    wrapper.unmount()
  })
})