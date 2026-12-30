import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import LlamaProcessCard from '../components/LlamaProcessCard.vue'
import { setLocale } from '../i18n'

// Process panel must be named by the engine: gufo hosts read
// "gufo Process" / "gufo process not found" (host_metrics.process.name
// flows through HostDetailView as the processName prop).

function mountCard(props = {}) {
  return mount(LlamaProcessCard, {
    props: { hostId: 'h1', ...props }
  })
}

describe('process panel named by engine (add-gufo-support)', () => {
  afterEach(() => setLocale('en'))

  it('names the title from the process object (direct mount)', () => {
    const w = mountCard({ process: { found: false, name: 'gufo' } })
    expect(w.text()).toContain('gufo Process')
    expect(w.text()).not.toContain('llama-server Process')
  })

  it('names the not-found badge via processName prop (array payload path)', () => {
    const w = mountCard({ process: [], processName: 'gufo' })
    expect(w.text()).toContain('gufo Process')
    expect(w.text()).toContain('gufo process not found')
    expect(w.text()).not.toContain('llama-server Process')
  })

  it('keeps llama-server wording when no name is provided', () => {
    const w = mountCard({ process: [], processName: '' })
    expect(w.text()).toContain('llama-server Process')
    expect(w.text()).toContain('llama-server process not found')
  })

  it('interpolates the engine name in ru', () => {
    setLocale('ru')
    const w = mountCard({ processName: 'gufo' })
    expect(w.text()).toContain('Процесс gufo')
    expect(w.text()).toContain('Процесс gufo не найден')
    expect(w.text()).not.toContain('Процесс llama-server')
  })
})
