import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import DetailTabs from '../components/DetailTabs.vue'

describe('detail section tabs', () => {
  it('renders counters only when the tab has a supplied count', () => {
    const wrapper = mount(DetailTabs, {
      props: {
        tabs: [
          { id: 'a', label: 'Alpha', count: 2 },
          { id: 'b', label: 'Beta', count: null },
          { id: 'c', label: 'Gamma', count: 0 }
        ],
        active: 'a',
        ariaLabel: 'Sections'
      }
    })
    const buttons = wrapper.findAll('.tab')
    expect(buttons).toHaveLength(3)
    expect(buttons[0].text()).toBe('Alpha2')
    expect(buttons[1].text()).toBe('Beta')
    expect(buttons[2].text()).toBe('Gamma0')
    expect(buttons[0].attributes('aria-selected')).toBe('true')
    expect(buttons[1].attributes('aria-selected')).toBe('false')
  })

  it('emits selection for a clicked tab', async () => {
    const wrapper = mount(DetailTabs, {
      props: { tabs: [{ id: 'tasks', label: 'Tasks', count: 3 }], active: '' }
    })
    await wrapper.find('.tab').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['tasks']])
  })
})
