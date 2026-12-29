import { describe, it, expect, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import StatusIndicator from '../components/StatusIndicator.vue'
import ErrorBoundary from '../components/ErrorBoundary.vue'
import { setLocale, LOCALES } from '../i18n'

describe('StatusIndicator (task 4.1)', () => {
  afterEach(() => setLocale('en'))

  it('maps online/offline/warning to distinct shapes and localized labels', () => {
    const cases = [
      ['online', 'circle'],
      ['offline', 'diamond'],
      ['warning', 'triangle']
    ]
    for (const [state, shape] of cases) {
      const wrapper = mount(StatusIndicator, { props: { state } })
      const root = wrapper.find('[role="img"]')
      expect(root.exists()).toBe(true)
      expect(root.attributes('data-state')).toBe(state)
      expect(root.attributes('data-shape')).toBe(shape)
      expect(root.attributes('aria-label')).toBe(LOCALES.en.status[state])
      expect(wrapper.find('svg').exists()).toBe(true)
    }
  })

  it('renders localized aria-labels in ru and zh and supports unknown fallback', () => {
    for (const loc of ['ru', 'zh']) {
      setLocale(loc)
      for (const state of ['online', 'offline', 'warning']) {
        const wrapper = mount(StatusIndicator, { props: { state } })
        expect(wrapper.find('[role="img"]').attributes('aria-label')).toBe(LOCALES[loc].status[state])
      }
    }
    setLocale('en')
    const unknown = mount(StatusIndicator, { props: { state: 'bogus' } })
    expect(unknown.find('[role="img"]').attributes('data-state')).toBe('unknown')
    expect(unknown.find('[role="img"]').attributes('aria-label')).toBe(LOCALES.en.status.unknown)
  })

  it('uses a custom label when supplied', () => {
    const wrapper = mount(StatusIndicator, { props: { state: 'warning', label: 'SSH down' } })
    expect(wrapper.find('[role="img"]').attributes('aria-label')).toBe('SSH down')
  })
})

describe('ErrorBoundary (task 5.4)', () => {
  afterEach(() => setLocale('en'))

  it('isolates a throwing subtree and recovers via Retry', async () => {
    let shouldThrow = true
    const Sibling = {
      template: '<div class="sibling">sibling ok</div>'
    }
    const Flaky = {
      setup() {
        return () => {
          if (shouldThrow) throw new Error('render exploded')
          return null
        }
      },
      template: '<div class="flaky">recovered</div>'
    }
    // Use a render function component for the throwing child so errors occur in render.
    const Throwing = {
      render() {
        if (shouldThrow) throw new Error('render exploded')
        return null
      }
    }
    const Host = {
      components: { ErrorBoundary, Throwing, Sibling },
      template: '<div><Sibling /><ErrorBoundary><Throwing /></ErrorBoundary></div>'
    }
    const wrapper = mount(Host)
    await nextTick()
    expect(wrapper.find('.sibling').exists()).toBe(true)
    expect(wrapper.find('.sibling').text()).toBe('sibling ok')
    expect(wrapper.find('.error-boundary').exists()).toBe(true)
    expect(wrapper.text()).toContain(LOCALES.en.boundary.title)
    expect(wrapper.text()).toContain(LOCALES.en.boundary.retry)

    shouldThrow = false
    await wrapper.find('.eb-retry').trigger('click')
    await nextTick()
    expect(wrapper.find('.error-boundary').exists()).toBe(false)
    expect(wrapper.find('.sibling').exists()).toBe(true)
  })

  it('localizes fallback copy in ru and zh', async () => {
    const Throwing = { render() { throw new Error('boom') } }
    for (const loc of ['ru', 'zh']) {
      setLocale(loc)
      const wrapper = mount({
        components: { ErrorBoundary, Throwing },
        template: '<ErrorBoundary><Throwing /></ErrorBoundary>'
      })
      await nextTick()
      expect(wrapper.text()).toContain(LOCALES[loc].boundary.title)
      expect(wrapper.find('.eb-retry').text()).toBe(LOCALES[loc].boundary.retry)
    }
  })
})
