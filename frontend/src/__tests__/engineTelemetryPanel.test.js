import { mount } from '@vue/test-utils'
import { describe, it, expect, afterEach } from 'vitest'
import EngineTelemetryPanel from '../components/EngineTelemetryPanel.vue'
import ModelInfoCard from '../components/ModelInfoCard.vue'
import { setLocale } from '../i18n'

const STATUS = {
  engine: '0.10.0',
  loaded: true,
  loading: false,
  asleep: false,
  uptime_s: 3661,
  context: { native: 262144, elastic_kv_ceiling: 524288 },
  concurrency: { serving: 2, requested: 2, running: 0, queued: 0 },
  vision: { available: true },
  structured_output: { formats: ['json_object', 'json_schema'] },
  dialects: ['/v1/chat/completions', '/v1/responses']
}

const TELEMETRY = {
  totals: {
    since: 1700000000, requests: 100, prompt: 10000, reused: 4000,
    written: 2500, prompt_ms: 5000, decode_ms: 10000
  },
  best: {
    decode: { tok_s: 472.4, id: 'r_2' },
    prefill: { tok_s: 22146.4, id: 'r_1' }
  },
  live: {
    queued: 1,
    kv: { used_tokens: 262144, capacity_tokens: 524288 },
    queue: [{ api: 'chat', prompt_tokens: 512, waited_s: 0.5 }]
  },
  requests: [{
    id: 'r_3', path: '/v1/chat/completions', slot: 0, time: 1700000000,
    duration_s: 1.5, prompt_tokens: 1000, reused: 400, output_tokens: 120,
    decode_tok_s: 80, ttft_s: 0.2, drafts_offered: 10, drafts_accepted: 8
  }],
  gaps: { gap_max_ms: 120, counts: { queue: 2 } },
  conversation: { parked: 3, bytes: 4096, evictions: 1 }
}

describe('basalt engine/telemetry panel', () => {
  afterEach(() => setLocale('en'))

  it('hides entirely when both status and telemetry are empty', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: {} }
    })
    expect(wrapper.find('.engine').exists()).toBe(false)
  })

  it('renders engine status, capabilities, totals, best, gaps, queue and requests', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: STATUS, telemetry: TELEMETRY, now: 1700004000 }
    })
    const text = wrapper.text()
    expect(wrapper.find('.engine').exists()).toBe(true)
    expect(text).toContain('0.10.0')
    expect(text).toContain('1h01m')
    expect(text).toContain('2')
    expect(text).toContain('262,144 / 524,288')
    expect(text).toContain('json_object, json_schema')
    expect(text).toContain('472.4 t/s')
    expect(text).toContain('22,146 t/s')
    expect(text).toContain('120 ms')
    expect(text).toContain('queue 2')
    expect(text).toContain('r_3')
    expect(text).toContain('chat/completions')
    expect(text).toContain('80%')
    expect(text).toContain('Parked')
  })

  it('shows loading progress when the model is still loading', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: {
        status: { loaded: false, loading: true, load: { percent: 42.5 } },
        telemetry: {}
      }
    })
    expect(wrapper.text()).toContain('43%')
    expect(wrapper.find('.progress-wrap .bar i').attributes('style')).toContain('width: 42.5%')
  })

  it('hides telemetry blocks when only status is available (llama.cpp-like payload)', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: {} }
    })
    expect(wrapper.find('.engine').exists()).toBe(false)
    const w2 = mount(EngineTelemetryPanel, {
      props: { status: { engine: '1.0' }, telemetry: {} }
    })
    expect(w2.text()).toContain('1.0')
    expect(w2.text()).not.toContain('Recent Requests')
    expect(w2.text()).not.toContain('Totals Since Start')
  })

  it('has locale keys in en, ru, zh for all panel labels', () => {
    setLocale('ru')
    const ru = mount(EngineTelemetryPanel, {
      props: { status: STATUS, telemetry: TELEMETRY }
    })
    expect(ru.text()).toContain('Движок')
    expect(ru.text()).toContain('Итого с запуска')
    setLocale('zh')
    const zh = mount(EngineTelemetryPanel, {
      props: { status: STATUS, telemetry: TELEMETRY }
    })
    expect(zh.text()).toContain('引擎')
    expect(zh.text()).toContain('启动以来总计')
  })

  it('renders recent requests as a master-detail explorer', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: STATUS, telemetry: TELEMETRY, now: 1700004000 }
    })
    expect(wrapper.find('.re-search').exists()).toBe(true)
    expect(wrapper.find('.re-detail').exists()).toBe(true)
    expect(wrapper.emitted('update:selectedRequestId')).toBeTruthy()
    expect(wrapper.emitted('update:selectedRequestId').at(-1)).toEqual(['r_3'])
    const detail = wrapper.find('.re-detail').text()
    expect(detail).toContain('r_3')
    expect(detail).toContain('TTFT')
    expect(detail).toContain('Draft acceptance')
  })

  it('shows explicit queue emptiness only when the API reports queue state', () => {
    const hidden = mount(EngineTelemetryPanel, {
      props: { status: { engine: '0.10.0' }, telemetry: { live: {} } }
    })
    expect(hidden.text()).not.toContain('Queue')
    const empty = mount(EngineTelemetryPanel, {
      props: {
        status: { engine: '0.10.0', concurrency: { queued: 0 } },
        telemetry: { live: { queued: 0 } }
      }
    })
    expect(empty.text()).toContain('Queue is empty')
  })

  it('does not render request explorer controls when requests are absent', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: STATUS, telemetry: { totals: TELEMETRY.totals, live: { queued: 0 } } }
    })
    expect(wrapper.find('.re-search').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Recent Requests')
  })
})

// add-gufo-support task 5.3: gufo telemetry namespace rendered through the
// same stat-card idioms, per-block presence gating, explicit-empty queue rule.
const GUFO_TELEMETRY = {
  gufo: {
    spec: { rounds: 349, proposed: 1105, accepted: 999 },
    prefix_cache: { queries: 12345, hits: 6789 },
    kv_usage: 0.17,
    requests: { processing: 0, deferred: 0 },
    n_tokens_max: 144436,
    device_lost: 0,
    preemptions: 0,
    finished: { stop: 46, length: 1 },
    latency: { ttft_s: 1.83, itl_s: 0.043, e2e_s: 24.7, queue_s: 0.11 },
    totals: { prompt: 146634, cached: 4796841, predicted: 24863 }
  }
}

describe('gufo engine/telemetry panel (task 5.3)', () => {
  afterEach(() => setLocale('en'))

  it('renders queue, kv, prefix cache, latency, health, totals and spec blocks', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: GUFO_TELEMETRY }
    })
    expect(wrapper.find('.engine').exists()).toBe(true)
    const text = wrapper.text()
    // queue: zero depth → explicit empty value, not hidden
    expect(text).toContain('Queue is empty')
    // KV usage as %
    expect(text).toContain('17.0%')
    // prefix cache: hit rate + raw counts as detail
    expect(text).toContain('Prefix Cache')
    expect(text).toContain('55.0%')
    expect(text).toContain('12,345')
    expect(text).toContain('6,789')
    // latency means in seconds
    expect(text).toContain('Latency')
    expect(text).toContain('1.83 s')
    expect(text).toContain('0.04 s')
    expect(text).toContain('24.7 s')
    expect(text).toContain('0.11 s')
    // health counters (0 is real data)
    expect(text).toContain('Health')
    expect(text).toContain('Device Losses')
    expect(text).toContain('preemptions')
    // token totals with locale grouping
    expect(text).toContain('Totals Since Start')
    expect(text).toContain('146,634')
    expect(text).toContain('4,796,841')
    expect(text).toContain('24,863')
    // spec-decode counters
    expect(text).toContain('Speculative Decoding')
    expect(text).toContain('349')
    expect(text).toContain('1,105')
    expect(text).toContain('999')
    // no raw translation keys leak into the UI
    expect(text).not.toContain('enginePanel.')
  })

  it('shows queue depth counts when the queue is not empty', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: { gufo: { requests: { processing: 2, deferred: 1 } } } }
    })
    const text = wrapper.text()
    expect(text).toContain('processing')
    expect(text).toContain('deferred')
    expect(text).not.toContain('Queue is empty')
  })

  it('hides absent blocks on partial telemetry (queue + kv only)', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: {
        status: {},
        telemetry: { gufo: { requests: { processing: 0, deferred: 0 }, kv_usage: 0.17 } }
      }
    })
    const text = wrapper.text()
    expect(text).toContain('Queue is empty')
    expect(text).toContain('17.0%')
    expect(text).not.toContain('Latency')
    expect(text).not.toContain('Prefix Cache')
    expect(text).not.toContain('Health')
    expect(text).not.toContain('Speculative Decoding')
    expect(text).not.toContain('Totals Since Start')
  })

  it('hides the latency block only when other groups are present', () => {
    const wrapper = mount(EngineTelemetryPanel, {
      props: {
        status: {},
        telemetry: { gufo: { latency: { ttft_s: 1.83 }, totals: { prompt: 10 } } }
      }
    })
    const text = wrapper.text()
    expect(text).toContain('Latency')
    expect(text).toContain('1.83 s')
    expect(text).toContain('10')
  })

  it('hides the whole section when telemetry is empty', () => {
    const hidden = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: {} }
    })
    expect(hidden.find('.engine').exists()).toBe(false)
    const emptyGufo = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: { gufo: {} } }
    })
    expect(emptyGufo.find('.engine').exists()).toBe(false)
  })

  it('localizes gufo group titles in ru/zh', async () => {
    setLocale('ru')
    const ru = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: GUFO_TELEMETRY }
    })
    expect(ru.text()).toContain('Кэш префиксов')
    expect(ru.text()).toContain('Задержки')
    ru.unmount()
    setLocale('zh')
    const zh = mount(EngineTelemetryPanel, {
      props: { status: {}, telemetry: GUFO_TELEMETRY }
    })
    expect(zh.text()).toContain('前缀缓存')
    expect(zh.text()).toContain('投机解码')
    zh.unmount()
  })
})

describe('model card backend capability enrichment', () => {
  afterEach(() => setLocale('en'))

  it('renders basalt model status, reasoning, kv, slots and source', () => {
    const wrapper = mount(ModelInfoCard, {
      props: {
        model: {
          name: 'qwen', path: '/models/qwen', owned_by: 'basalt',
          status: 'loaded', asleep: false, source: 'preset',
          reasoning: { supported_efforts: ['high', 'low'], default_effort: 'high' },
          kv: { supported: ['fp16', 'int8'], default: 'fp16' },
          basalt: { kv: 'int8', slots: 2 }
        }
      }
    })
    const text = wrapper.text()
    expect(text).toContain('Loaded')
    expect(text).toContain('high, low (high)')
    expect(text).toContain('int8 · fp16, int8')
    expect(text).toContain('preset')
    expect(text).toContain('Slots')
  })

  it('hides enrichment rows for plain llama.cpp models', () => {
    const wrapper = mount(ModelInfoCard, {
      props: { model: { name: 'llama', path: '/models/llama' } }
    })
    const text = wrapper.text()
    expect(text).not.toContain('Reasoning')
    expect(text).not.toContain('KV Cache')
    expect(text).not.toContain('Source')
    expect(text).not.toContain('Loaded')
  })
})
