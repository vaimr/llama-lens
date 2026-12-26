import { describe, it, expect, afterEach } from 'vitest'
import { setLocale } from '../i18n'
import {
  requestCategory,
  requestKey,
  filterRequests,
  requestCounts,
  lastRequestParts,
  lastPrefillParts
} from '../detailDesign'

const REQUESTS = [
  {
    id: 'r_1', path: '/v1/chat/completions', slot: 0, time: 1000,
    finish: 'stop', prompt_tokens: 1000, reused: 400, output_tokens: 120,
    prompt_ms: 250, decode_tok_s: 80, ttft_s: 0.25,
    drafts_offered: 10, drafts_accepted: 8
  },
  { id: 'r_2', path: '/v1/completions', slot: 1, time: 999 },
  { id: 'r_3', path: '/v1/responses', slot: 0, time: 998, finish: 'client_error' }
]

describe('detail design request helpers', () => {
  afterEach(() => setLocale('en'))

  it('classifies finish states without inventing an error for unknown states', () => {
    expect(requestCategory({ finish: 'stop' })).toBe('ok')
    expect(requestCategory({ finish: 'client_error' })).toBe('error')
    expect(requestCategory({ finish: 'aborted' })).toBe('error')
    expect(requestCategory({ finish: 'running' })).toBe('active')
    expect(requestCategory({})).toBe('active')
  })

  it('derives stable keys from id or time/slot', () => {
    expect(requestKey({ id: 'abc' })).toBe('abc')
    expect(requestKey({ time: 12, slot: 3 })).toBe('t12-3')
    expect(requestKey(null)).toBe('')
  })

  it('filters by lifecycle and free text', () => {
    expect(filterRequests(REQUESTS, 'active').map((r) => r.id)).toEqual(['r_2'])
    expect(filterRequests(REQUESTS, 'errors').map((r) => r.id)).toEqual(['r_3'])
    expect(filterRequests(REQUESTS, 'all', 'chat').map((r) => r.id)).toEqual(['r_1'])
    expect(filterRequests(REQUESTS, 'all', 'client_error').map((r) => r.id)).toEqual(['r_3'])
    expect(filterRequests(REQUESTS, 'active', 'missing')).toEqual([])
  })

  it('counts only lifecycle states derived from actual request fields', () => {
    expect(requestCounts(REQUESTS)).toEqual({ all: 3, active: 1, errors: 1 })
    expect(requestCounts([])).toEqual({ all: 0, active: 0, errors: 0 })
  })

  it('renders only populated parts of the compact last-request strip', () => {
    const parts = lastRequestParts(REQUESTS[0], (key, params) => {
      const map = {
        'lastRequest.prompt': `prompt:${params.n}`,
        'lastRequest.read': `read:${params.s}`,
        'lastRequest.cached': `cached:${params.pct}`,
        'lastRequest.output': `out:${params.n}`,
        'lastRequest.rate': `rate:${params.rate}`,
        'lastRequest.ttft': `ttft:${params.s}`
      }
      return map[key] || key
    })
    expect(parts).toEqual([
      'prompt:1,000', 'read:0.25', 'cached:40', 'out:120', 'rate:80.0', 'ttft:0.25'
    ])
    expect(lastRequestParts({ prompt_tokens: 12 }, (key, params) => `${key}:${params.n}`))
      .toEqual(['lastRequest.prompt:12'])
    expect(lastRequestParts(null, (key) => key)).toEqual([])
  })

  it('renders last-prefill fallback only from log fields that exist', () => {
    const parts = lastPrefillParts({ n_tokens: 1000, speed: 42.5, ts: 100 }, 110, (key, params) => {
      const map = {
        'lastRequest.prompt': `prompt:${params.n}`,
        'lastRequest.rate': `rate:${params.rate}`,
        'lastRequest.ago': `ago:${params.s}`
      }
      return map[key] || key
    })
    expect(parts).toEqual(['prompt:1.0k', 'rate:42.5', 'ago:10'])
    expect(lastPrefillParts({ speed: null }, 110, (key) => key)).toEqual([])
  })
})
