import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, afterEach } from 'vitest'
import CopyButton from '../components/CopyButton.vue'
import ModelInfoCard from '../components/ModelInfoCard.vue'
import LlamaStateCard from '../components/LlamaStateCard.vue'
import { copyText } from '../clipboard'
import { setLocale } from '../i18n'

function setClipboard(value) {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
    writable: true
  })
}

function spyExec(impl) {
  if (typeof document.execCommand !== 'function') {
    document.execCommand = () => false
  }
  return vi.spyOn(document, 'execCommand').mockImplementation(impl)
}

describe('4.4 clipboard fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    setClipboard(undefined)
    setLocale('en')
  })

  it('uses navigator.clipboard.writeText when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboard({ writeText })
    const exec = spyExec(() => true)
    expect(await copyText('hello')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
    expect(exec).not.toHaveBeenCalled()
  })

  it('falls back to textarea + execCommand when clipboard API is missing', async () => {
    setClipboard(undefined)
    let selectedValue = ''
    const exec = spyExec((cmd) => {
      const ta = document.querySelector('textarea')
      selectedValue = ta ? ta.value : ''
      return cmd === 'copy'
    })
    const wrapper = mount(CopyButton, { props: { value: '/models/qwen.gguf' } })
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(exec).toHaveBeenCalledWith('copy')
    expect(selectedValue).toBe('/models/qwen.gguf')
    expect(wrapper.find('button').text()).toBe('Copied')
    wrapper.unmount()
  })

  it('falls back when clipboard.writeText rejects (plain HTTP origin)', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    setClipboard({ writeText })
    const exec = spyExec(() => true)
    setLocale('ru')
    const wrapper = mount(CopyButton, { props: { value: '42' } })
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('42')
    expect(exec).toHaveBeenCalledWith('copy')
    expect(wrapper.find('button').text()).toBe('Скопировано')
    wrapper.unmount()
  })

  it('exposes copy controls on model path and task id', () => {
    const model = mount(ModelInfoCard, {
      props: { model: { name: 'm', path: '/models/m.gguf' } }
    })
    expect(model.find('.copy-btn').exists()).toBe(true)
    expect(model.find('.copy-btn').element.previousSibling.textContent).toContain('/models/m.gguf')

    const card = mount(LlamaStateCard, {
      props: {
        log: {
          available: true,
          state: {
            phase: 'decoding', task_id: 77, n_decoded: 10,
            tg_3s_tps: 50, tg_tps: 50, tg_tps_avg: 50
          },
          context: {},
          mtp: {}
        },
        online: true,
        slots: [],
        backendType: 'basalt'
      }
    })
    expect(card.find('.copy-btn').exists()).toBe(true)
  })
})
