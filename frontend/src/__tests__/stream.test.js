import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useHostStream, usePortalStream } from '../stream'
import { api } from '../api'

vi.mock('../api', () => ({
  api: {
    hosts: vi.fn(),
    overview: vi.fn(),
    history: vi.fn(),
    events: vi.fn(),
    stats: vi.fn(),
    thresholds: vi.fn(),
    resetAllStats: vi.fn(),
    resetHostStats: vi.fn()
  }
}))

class FakeWS {
  constructor(url) {
    this.url = url
    this.readyState = 0
    this.sent = []
    this.onopen = null
    this.onmessage = null
    this.onclose = null
    this.onerror = null
    FakeWS.instances.push(this)
  }
  open() {
    this.readyState = 1
    if (this.onopen) this.onopen({})
  }
  emit(data) {
    if (this.onmessage) this.onmessage({ data: JSON.stringify(data) })
  }
  send(raw) {
    this.sent.push(raw)
  }
  drop() {
    this.readyState = 3
    if (this.onclose) this.onclose({})
  }
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    if (this.onclose) this.onclose({})
  }
}
FakeWS.instances = []

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
}

function mountHostStream(id = 'h1') {
  let stream
  const wrapper = mount(defineComponent({
    setup() {
      stream = useHostStream(id)
      return () => null
    }
  }))
  return { wrapper, stream }
}

function mountPortalStream() {
  let stream
  const wrapper = mount(defineComponent({
    setup() {
      stream = usePortalStream()
      return () => null
    }
  }))
  return { wrapper, stream }
}

const SNAP = { ts: 1, llama: { online: true }, host_metrics: { reachable: true }, alerts: [], events: [] }

describe('useHostStream (tasks 5.1/5.2/5.3)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000_000_000)
    localStorage.clear()
    FakeWS.instances = []
    vi.stubGlobal('WebSocket', FakeWS)
    api.overview.mockReset()
    api.hosts.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('transitions loading -> ready over WS and records lastUpdated', () => {
    const { wrapper, stream } = mountHostStream()
    expect(stream.status.value).toBe('loading')
    expect(stream.transport.value).toBe('ws')
    expect(FakeWS.instances).toHaveLength(1)
    const sock = FakeWS.instances[0]
    expect(sock.url).toContain('/ws/hosts/h1')
    sock.open()
    expect(stream.connected.value).toBe(true)
    sock.emit(SNAP)
    expect(stream.status.value).toBe('ready')
    expect(stream.snapshot.value).toEqual(SNAP)
    expect(stream.lastUpdated.value).toBe(1_000_000_000_000)
    expect(stream.stale.value).toBe(false)
    expect(stream.error.value).toBeNull()
    wrapper.unmount()
  })

  it('falls back to immediate polling on WS close and reconnects in background', async () => {
    const firstPoll = deferred()
    api.overview.mockReturnValueOnce(firstPoll.promise)
    const { wrapper, stream } = mountHostStream()
    const sock = FakeWS.instances[0]
    sock.open()
    sock.emit(SNAP)
    expect(stream.connected.value).toBe(true)
    sock.drop()
    await flushPromises()
    expect(stream.connected.value).toBe(false)
    expect(stream.degraded.value).toBe(true)
    expect(stream.transport.value).toBe('polling')
    expect(stream.pollIntervalMs.value).toBe(1000)
    // Immediate fallback fetch (does not wait a full interval).
    expect(api.overview).toHaveBeenCalledTimes(1)
    firstPoll.resolve({ ...SNAP, ts: 2 })
    await flushPromises()
    expect(stream.snapshot.value.ts).toBe(2)
    expect(stream.status.value).toBe('ready')

    // Poll timer repeats; reconnect timer opens a new WS after backoff.
    api.overview.mockResolvedValue({ ...SNAP, ts: 3 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(FakeWS.instances.length).toBe(2)
    expect(api.overview.mock.calls.length).toBeGreaterThanOrEqual(2)
    const sock2 = FakeWS.instances[1]
    sock2.open()
    expect(stream.connected.value).toBe(true)
    expect(stream.degraded.value).toBe(false)
    expect(stream.transport.value).toBe('ws')
    wrapper.unmount()
  })

  it('marks data stale after 2x the interval without a fresh sample', async () => {
    const { wrapper, stream } = mountHostStream()
    const sock = FakeWS.instances[0]
    sock.open()
    sock.emit(SNAP)
    expect(stream.stale.value).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(stream.stale.value).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(stream.stale.value).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(stream.stale.value).toBe(true)
    sock.emit({ ...SNAP, ts: 2 })
    expect(stream.stale.value).toBe(false)
    wrapper.unmount()
  })

  it('prevents overlapping polls while a request is in flight', async () => {
    const pending = deferred()
    api.overview.mockReturnValueOnce(pending.promise)
    const { wrapper, stream } = mountHostStream()
    stream.setMode('1s')
    await flushPromises()
    expect(api.overview).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.overview).toHaveBeenCalledTimes(1)
    pending.resolve(SNAP)
    await flushPromises()
    expect(stream.snapshot.value).toEqual(SNAP)
    api.overview.mockResolvedValue({ ...SNAP, ts: 2 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.overview).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('discards stale responses after a mode change', async () => {
    const oldReq = deferred()
    api.overview.mockReturnValueOnce(oldReq.promise)
    const { wrapper, stream } = mountHostStream()
    stream.setMode('1s')
    await flushPromises()
    expect(api.overview).toHaveBeenCalledTimes(1)
    const newReq = deferred()
    api.overview.mockReturnValueOnce(newReq.promise)
    stream.setMode('2s')
    await flushPromises()
    expect(api.overview).toHaveBeenCalledTimes(2)
    oldReq.resolve({ ...SNAP, ts: 'stale' })
    await flushPromises()
    expect(stream.snapshot.value).toBeNull()
    newReq.resolve({ ...SNAP, ts: 'fresh' })
    await flushPromises()
    expect(stream.snapshot.value.ts).toBe('fresh')
    wrapper.unmount()
  })

  it('reports error status and retries to loading/ready', async () => {
    api.overview.mockRejectedValueOnce(new Error('boom'))
    const { wrapper, stream } = mountHostStream()
    stream.setMode('1s')
    await flushPromises()
    expect(stream.status.value).toBe('error')
    expect(stream.error.value).toContain('boom')
    expect(stream.snapshot.value).toBeNull()
    const ok = deferred()
    api.overview.mockReturnValueOnce(ok.promise)
    stream.retry()
    await flushPromises()
    expect(stream.status.value).toBe('loading')
    expect(stream.error.value).toBeNull()
    ok.resolve(SNAP)
    await flushPromises()
    expect(stream.status.value).toBe('ready')
    expect(stream.error.value).toBeNull()
    expect(stream.snapshot.value).toEqual(SNAP)
    wrapper.unmount()
  })

  it('restores persisted pause without any WS/REST requests and resumes on mode change', async () => {
    localStorage.setItem('llamalens.mode.h1', 'paused')
    const { wrapper, stream } = mountHostStream()
    expect(stream.mode.value).toBe('paused')
    expect(stream.transport.value).toBe('paused')
    expect(stream.pollIntervalMs.value).toBe(0)
    expect(stream.status.value).toBe('ready')
    expect(FakeWS.instances).toHaveLength(0)
    expect(api.overview).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10000)
    expect(FakeWS.instances).toHaveLength(0)
    expect(api.overview).not.toHaveBeenCalled()

    api.overview.mockResolvedValue(SNAP)
    stream.setMode('2s')
    expect(localStorage.getItem('llamalens.mode.h1')).toBe('2s')
    await flushPromises()
    expect(api.overview).toHaveBeenCalledTimes(1)
    expect(stream.pollIntervalMs.value).toBe(2000)
    await vi.advanceTimersByTimeAsync(2000)
    expect(api.overview).toHaveBeenCalledTimes(2)

    stream.setMode('paused')
    expect(localStorage.getItem('llamalens.mode.h1')).toBe('paused')
    const callsBefore = api.overview.mock.calls.length
    await vi.advanceTimersByTimeAsync(10000)
    expect(api.overview.mock.calls.length).toBe(callsBefore)
    wrapper.unmount()
  })

  it('persists non-paused modes across remount', async () => {
    localStorage.setItem('llamalens.mode.h1', '2s')
    api.overview.mockResolvedValue(SNAP)
    const { wrapper, stream } = mountHostStream()
    expect(stream.mode.value).toBe('2s')
    expect(stream.transport.value).toBe('polling')
    expect(stream.pollIntervalMs.value).toBe(2000)
    await flushPromises()
    expect(api.overview).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1999)
    expect(api.overview).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(api.overview).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})

describe('usePortalStream (tasks 5.1/5.2)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000_000_000)
    FakeWS.instances = []
    vi.stubGlobal('WebSocket', FakeWS)
    api.hosts.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('streams host list over WS, degrades to 2s polling and recovers', async () => {
    api.hosts.mockResolvedValue([{ id: 'h1', online: true }])
    const { wrapper, stream } = mountPortalStream()
    expect(stream.status.value).toBe('loading')
    const sock = FakeWS.instances[0]
    sock.open()
    sock.emit([{ id: 'h1', online: true }])
    expect(stream.status.value).toBe('ready')
    expect(stream.hosts.value).toHaveLength(1)
    expect(stream.connected.value).toBe(true)
    expect(stream.transport.value).toBe('ws')
    sock.drop()
    await flushPromises()
    expect(stream.connected.value).toBe(false)
    expect(stream.transport.value).toBe('polling')
    expect(stream.pollIntervalMs.value).toBe(2000)
    expect(api.hosts).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(api.hosts.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(FakeWS.instances.length).toBe(2)
    FakeWS.instances[1].open()
    expect(stream.connected.value).toBe(true)
    expect(stream.transport.value).toBe('ws')
    wrapper.unmount()
  })

  it('tracks stale and error/retry transitions', async () => {
    api.hosts.mockRejectedValueOnce(new Error('offline'))
    const { wrapper, stream } = mountPortalStream()
    const sock = FakeWS.instances[0]
    sock.drop()
    await flushPromises()
    expect(stream.status.value).toBe('error')
    expect(stream.error.value).toContain('offline')
    const ok = deferred()
    api.hosts.mockReturnValueOnce(ok.promise)
    stream.retry()
    await flushPromises()
    expect(stream.status.value).toBe('loading')
    const ws2 = FakeWS.instances[FakeWS.instances.length - 1]
    // Failed reconnect attempt immediately falls back to polling and fetches.
    ws2.drop()
    await flushPromises()
    expect(api.hosts).toHaveBeenCalledTimes(2)
    ok.resolve([{ id: 'h1' }])
    await flushPromises()
    expect(stream.status.value).toBe('ready')
    expect(stream.error.value).toBeNull()
    // Polling interval 2s => stale after >4s without fresh frames.
    api.hosts.mockImplementation(() => new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(2500)
    expect(stream.stale.value).toBe(false)
    await vi.advanceTimersByTimeAsync(2500)
    expect(stream.stale.value).toBe(true)
    wrapper.unmount()
  })
})
