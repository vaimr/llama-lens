import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, it, expect, afterEach } from 'vitest'
import EventFeed from '../components/EventFeed.vue'
import {
  isEditableTarget, shouldIgnoreShortcut, nextEventSelection, shortcutAction
} from '../keyboard'

const EVENTS = [
  { ts: 1000, level: 'info', type: 'llama_up', data: {} },
  { ts: 1001, level: 'info', type: 'ssh_up', data: {} },
  { ts: 1002, level: 'info', type: 'model_change', data: { from: 'a', to: 'b' } }
]

function dispatchKey(key) {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

describe('4.2 keyboard event-stream selection', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('identifies editable targets for the shortcut guard', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const ce = document.createElement('div')
    ce.setAttribute('contenteditable', 'true')
    const plain = document.createElement('div')
    expect(isEditableTarget(input)).toBe(true)
    expect(isEditableTarget(textarea)).toBe(true)
    expect(isEditableTarget(ce)).toBe(true)
    expect(isEditableTarget(plain)).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
    expect(shouldIgnoreShortcut(input)).toBe(true)
  })

  it('moves selection with j/k and clamps at bounds', () => {
    expect(nextEventSelection(null, 3, 'k')).toBe(2)
    expect(nextEventSelection(2, 3, 'k')).toBe(1)
    expect(nextEventSelection(1, 3, 'j')).toBe(2)
    expect(nextEventSelection(2, 3, 'j')).toBe(2)
    expect(nextEventSelection(0, 3, 'k')).toBe(0)
    expect(nextEventSelection(0, 0, 'j')).toBeNull()
  })

  it('shows the hint chip and navigates the event list via window keys', async () => {
    const wrapper = mount(EventFeed, {
      props: { events: EVENTS },
      attachTo: document.body
    })
    expect(wrapper.find('.hint').text()).toBe('j / k navigate')
    dispatchKey('k')
    await nextTick()
    let sel = wrapper.findAll('.feed-line.selected')
    expect(sel.length).toBe(1)
    expect(sel[0].text()).toContain('Model changed')
    dispatchKey('k')
    await nextTick()
    sel = wrapper.findAll('.feed-line.selected')
    expect(sel[0].text()).toContain('SSH reconnected')
    dispatchKey('j')
    await nextTick()
    sel = wrapper.findAll('.feed-line.selected')
    expect(sel[0].text()).toContain('Model changed')
    wrapper.unmount()
  })

  it('ignores shortcuts while an input has focus', async () => {
    const wrapper = mount(EventFeed, {
      props: { events: EVENTS },
      attachTo: document.body
    })
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    expect(document.activeElement).toBe(input)
    dispatchKey('k')
    await nextTick()
    expect(wrapper.findAll('.feed-line.selected').length).toBe(0)
    input.blur()
    wrapper.unmount()
  })

  it('does not navigate the feed when a help overlay disables it', async () => {
    const wrapper = mount(EventFeed, {
      props: { events: EVENTS, enabled: false },
      attachTo: document.body
    })
    dispatchKey('k')
    await nextTick()
    expect(wrapper.findAll('.feed-line.selected').length).toBe(0)
    wrapper.unmount()
  })

  it('maps the expanded detail-view shortcut surface', () => {
    expect(shortcutAction('?', { tabCount: 3 })).toEqual({ type: 'help' })
    expect(shortcutAction('Escape')).toEqual({ type: 'escape' })
    expect(shortcutAction('c')).toEqual({ type: 'copy' })
    expect(shortcutAction('1', { tabCount: 3 })).toEqual({ type: 'tab', index: 0 })
    expect(shortcutAction('3', { tabCount: 3 })).toEqual({ type: 'tab', index: 2 })
    expect(shortcutAction('4', { tabCount: 3 })).toBeNull()
    expect(shortcutAction('j', { tabCount: 3 })).toBeNull()
  })
})
