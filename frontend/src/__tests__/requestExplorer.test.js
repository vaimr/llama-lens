import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import RequestExplorer from '../components/RequestExplorer.vue'
import { setLocale } from '../i18n'

const REQUESTS = [
  {
    id: 'r_1', path: '/v1/chat/completions', slot: 0, time: 1000, finish: 'stop',
    prompt_tokens: 1000, reused: 400, output_tokens: 120, prompt_ms: 250,
    decode_tok_s: 80, ttft_s: 0.25, drafts_offered: 10, drafts_accepted: 8, draft_len: 2.5
  },
  { id: 'r_2', path: '/v1/completions', slot: 1, time: 999 },
  { id: 'r_3', path: '/v1/responses', slot: 2, time: 998, finish: 'error' }
]

describe('request master-detail explorer', () => {
  afterEach(() => setLocale('en'))

  it('hides the toolbar and empty-state entirely when no requests are present', () => {
    const wrapper = mount(RequestExplorer, { props: { requests: [] } })
    expect(wrapper.find('.req-explorer').exists()).toBe(false)
  })

  it('shows lifecycle counters and filters the list', async () => {
    const wrapper = mount(RequestExplorer, { props: { requests: REQUESTS } })
    expect(wrapper.text()).toContain('All')
    expect(wrapper.text()).toContain('Active')
    expect(wrapper.text()).toContain('Errors')
    const buttons = wrapper.findAll('.re-filter')
    expect(buttons[0].text()).toContain('3')
    expect(buttons[1].text()).toContain('1')
    expect(buttons[2].text()).toContain('1')

    await buttons[1].trigger('click')
    expect(wrapper.findAll('.re-row')).toHaveLength(1)
    expect(wrapper.find('.re-row').text()).toContain('r_2')

    await buttons[2].trigger('click')
    expect(wrapper.find('.re-row').text()).toContain('r_3')
  })

  it('searches over request fields supplied by the server', async () => {
    const wrapper = mount(RequestExplorer, { props: { requests: REQUESTS } })
    await wrapper.find('input[type="search"]').setValue('responses')
    const rows = wrapper.findAll('.re-row')
    expect(rows).toHaveLength(1)
    expect(rows[0].text()).toContain('r_3')
    await wrapper.find('input[type="search"]').setValue('not-found')
    expect(wrapper.findAll('.re-row')).toHaveLength(0)
    expect(wrapper.find('.re-empty').text()).toContain('No requests match')
  })

  it('selects a row and renders only present metadata in the detail pane', async () => {
    const wrapper = mount(RequestExplorer, { props: { requests: REQUESTS } })
    await wrapper.findAll('.re-row')[1].trigger('click')
    expect(wrapper.emitted('update:selectedId')).toBeTruthy()
    expect(wrapper.emitted('update:selectedId').at(-1)).toEqual(['r_2'])
    const detail = wrapper.find('.re-detail').text()
    expect(detail).toContain('r_2')
    expect(detail).toContain('Active')
    expect(detail).not.toContain('TTFT')

    await wrapper.findAll('.re-row')[0].trigger('click')
    const rich = wrapper.find('.re-detail').text()
    expect(rich).toContain('TTFT')
    expect(rich).toContain('Cached')
    expect(rich).toContain('Draft acceptance')
    expect(rich).toContain('8 / 10 (80%)')
  })

  it('renders localized labels in ru and zh', () => {
    setLocale('ru')
    const ru = mount(RequestExplorer, { props: { requests: REQUESTS } })
    expect(ru.text()).toContain('Ошибки')
    setLocale('zh')
    const zh = mount(RequestExplorer, { props: { requests: REQUESTS } })
    expect(zh.text()).toContain('错误')
  })
})
