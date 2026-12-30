import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import SlotTable from '../components/SlotTable.vue'

function baseSlot(extra = {}) {
  return {
    id: 0,
    is_processing: true,
    n_ctx: 4096,
    n_prompt_tokens: 1000,
    n_prompt_tokens_processed: 600,
    n_prompt_tokens_cache: 400,
    n_decoded: 200,
    ...extra
  }
}

function widths(wrapper) {
  return wrapper.findAll('.ctx-bar .ctx-seg').map((n) => parseFloat(n.attributes('style').match(/width:\s*([\d.]+)%/)[1]))
}

describe('3.1 context composition stacked bar', () => {
  it('renders cached, read and generated segments proportional to counts', () => {
    const wrapper = mount(SlotTable, { props: { slots: [baseSlot()] } })
    const segs = wrapper.findAll('.ctx-bar .ctx-seg')
    expect(segs.map((n) => n.classes().find((c) => c.startsWith('seg-'))))
      .toEqual(['seg-cached', 'seg-read', 'seg-generated'])
    const w = widths(wrapper)
    expect(w[0]).toBeCloseTo(400 / 1200 * 100, 1)
    expect(w[1]).toBeCloseTo(600 / 1200 * 100, 1)
    expect(w[2]).toBeCloseTo(200 / 1200 * 100, 1)
  })

  it('hides the cached segment when cached count is unknown (never zero-fills)', () => {
    for (const cached of [null, undefined]) {
      const wrapper = mount(SlotTable, {
        props: { slots: [baseSlot({ n_prompt_tokens_cache: cached })] }
      })
      const segs = wrapper.findAll('.ctx-bar .ctx-seg')
      expect(segs.map((n) => n.classes().find((c) => c.startsWith('seg-'))))
        .toEqual(['seg-read', 'seg-generated'])
      expect(wrapper.find('.seg-cached').exists()).toBe(false)
      const w = widths(wrapper)
      expect(w[0]).toBeCloseTo(600 / 800 * 100, 1)
      expect(w[1]).toBeCloseTo(200 / 800 * 100, 1)
    }
  })

  it('renders the identical bar for equal normalized data from both backends', () => {
    const basalt = baseSlot()
    const llamacpp = baseSlot()
    const a = mount(SlotTable, { props: { slots: [basalt] } })
    const b = mount(SlotTable, { props: { slots: [llamacpp] } })
    expect(a.find('.ctx-bar').html()).toBe(b.find('.ctx-bar').html())
  })
})

describe('3.2 speculative-decoding detail', () => {
  const draftSlot = () => baseSlot({
    draft_len: 2.64,
    drafts_offered: 916,
    drafts_accepted: 504,
    accept_pos: [0.731, 0.555, 0.418, 0.323, 0.407, 0.455, 0.667],
    accept_hist: [null, 2.7, null, 3.4, 2.1]
  })

  it('renders position histogram and tokens-per-step when draft fields are present', () => {
    const wrapper = mount(SlotTable, { props: { slots: [draftSlot()] } })
    const bars = wrapper.findAll('.pos-hist .pos-bar')
    expect(bars.length).toBe(7)
    expect(bars[0].attributes('style')).toContain('height: 73.1%')
    expect(wrapper.find('.tokens-step').text()).toBe((1 + 2.64 * (504 / 916)).toFixed(2))
    expect(wrapper.findAll('.hist-strip .hist-tick').length).toBe(3)
  })

  it('keeps aggregate acceptance alone without histogram', () => {
    const wrapper = mount(SlotTable, {
      props: {
        slots: [baseSlot({ drafts_offered: 100, drafts_accepted: 70 })]
      }
    })
    expect(wrapper.text()).toContain('70.0%')
    expect(wrapper.find('.draft-detail').exists()).toBe(false)
    expect(wrapper.find('.pos-bar').exists()).toBe(false)
  })

  it('renders unchanged when no draft fields are present', () => {
    const wrapper = mount(SlotTable, {
      props: { slots: [baseSlot({ n_prompt_tokens_cache: null })] }
    })
    expect(wrapper.find('.draft-detail').exists()).toBe(false)
    expect(wrapper.find('.pos-bar').exists()).toBe(false)
    expect(wrapper.find('.tokens-step').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Acceptance by position')
    expect(wrapper.text()).not.toContain('Tokens / step')
    // existing rows still render as before
    expect(wrapper.text()).toContain('Processed / Cached')
    expect(wrapper.text()).toContain('Speculative Decoding')
  })
})

describe('gufo draft vocabulary (task 5.2)', () => {
  it('shows 94.0% acceptance sourced from draft_proposed/draft_accepted, with rounds', () => {
    const wrapper = mount(SlotTable, {
      props: { slots: [baseSlot({ draft_rounds: 3, draft_proposed: 50, draft_accepted: 47 })] }
    })
    expect(wrapper.text()).toContain('Draft Acceptance')
    expect(wrapper.text()).toContain('94.0%')
    expect(wrapper.text()).toContain('3 draft rounds')
  })

  it('renders no acceptance markup when gufo proposes zero drafts', () => {
    const wrapper = mount(SlotTable, {
      props: { slots: [baseSlot({ draft_rounds: 0, draft_proposed: 0, draft_accepted: 0 })] }
    })
    expect(wrapper.text()).not.toContain('Draft Acceptance')
    expect(wrapper.text()).not.toContain('draft rounds')
  })

  it('keeps basalt acceptance rendering byte-identical (no rounds suffix)', () => {
    const wrapper = mount(SlotTable, {
      props: { slots: [baseSlot({ drafts_offered: 100, drafts_accepted: 70 })] }
    })
    const row = wrapper.findAll('.kv').find((n) => n.text().includes('Draft Acceptance'))
    // scoped-style data-v attributes are constant across this change; strip
    // them (and any comment placeholders) to compare the rendered structure.
    const html = row.html().replace(/ data-v-[a-z0-9]+=""/g, '').replace(/<!--v-if-->/g, '')
    expect(html).toBe(
      '<div class="kv"><span class="k">Draft Acceptance</span><span class="v mono">70.0%</span></div>'
    )
  })

  it('never renders both vocabularies: basalt fields win when somehow present', () => {
    const wrapper = mount(SlotTable, {
      props: {
        slots: [baseSlot({
          drafts_offered: 100,
          drafts_accepted: 70,
          draft_proposed: 50,
          draft_accepted: 47,
          draft_rounds: 3
        })]
      }
    })
    expect(wrapper.text()).toContain('70.0%')
    expect(wrapper.text()).not.toContain('94.0%')
    expect(wrapper.text()).not.toContain('draft rounds')
  })

  it('omits the rounds suffix when draft_rounds is absent but proposals exist', () => {
    const wrapper = mount(SlotTable, {
      props: { slots: [baseSlot({ draft_proposed: 50, draft_accepted: 47 })] }
    })
    expect(wrapper.text()).toContain('94.0%')
    expect(wrapper.text()).not.toContain('draft rounds')
  })
})
