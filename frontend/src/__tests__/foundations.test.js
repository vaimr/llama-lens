import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { prefersReducedMotion, motionDuration, scrollBehavior } from '../motion'
import { settings, setSimplified, initSettings, SIMPLIFIED_KEY } from '../settings'
import { evaluateFpsSuggestion, createFpsMonitor } from '../fpsMonitor'
import { formatNumber, formatUnit, formatPercent, formatTime, formatDateTime, formatShortDateTime } from '../format'
import { fmtNum, fmtClock, fmtTimeShort, useCountUp } from '../utils'
import { createHistoryLoader } from '../historyLoader'
import { setLocale } from '../i18n'

function setReducedMotion(matches) {
  window.matchMedia = vi.fn((query) => ({
    matches: matches && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {}
  }))
}

describe('motion preferences (task 3.1)', () => {
  afterEach(() => {
    delete window.matchMedia
  })

  it('detects reduced motion and reports zero durations/auto scroll', () => {
    setReducedMotion(true)
    expect(prefersReducedMotion()).toBe(true)
    expect(motionDuration(300)).toBe(0)
    expect(scrollBehavior()).toBe('auto')
  })

  it('keeps smooth motion when reduced motion is off or unsupported', () => {
    setReducedMotion(false)
    expect(prefersReducedMotion()).toBe(false)
    expect(motionDuration(300)).toBe(300)
    expect(scrollBehavior()).toBe('smooth')
    delete window.matchMedia
    expect(prefersReducedMotion()).toBe(false)
  })

  it('useCountUp bypasses interpolation when reduced motion is active', async () => {
    setReducedMotion(true)
    const target = ref(0)
    let animated
    const Comp = defineComponent({
      setup() {
        animated = useCountUp(target)
        return () => null
      }
    })
    mount(Comp)
    expect(animated.value).toBe(0)
    target.value = 42.5
    await nextTick()
    expect(animated.value).toBe(42.5)
  })
})

describe('simplified mode persistence (task 3.2)', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-simplified')
    settings.simplified = false
  })

  it('persists to llamalens.simplified and toggles html[data-simplified]', () => {
    setSimplified(true)
    expect(settings.simplified).toBe(true)
    expect(localStorage.getItem(SIMPLIFIED_KEY)).toBe('true')
    expect(document.documentElement.getAttribute('data-simplified')).toBe('true')
    setSimplified(false)
    expect(localStorage.getItem(SIMPLIFIED_KEY)).toBe('false')
    expect(document.documentElement.hasAttribute('data-simplified')).toBe(false)
  })

  it('initSettings applies persisted mode', () => {
    localStorage.setItem(SIMPLIFIED_KEY, 'true')
    settings.simplified = true
    initSettings()
    expect(document.documentElement.getAttribute('data-simplified')).toBe('true')
    localStorage.setItem(SIMPLIFIED_KEY, 'false')
    settings.simplified = false
    initSettings()
    expect(document.documentElement.hasAttribute('data-simplified')).toBe(false)
  })
})

describe('FPS suggestion monitor (task 3.2)', () => {
  it('suggests simplified mode only for sustained low FPS with >=20 cards', () => {
    expect(evaluateFpsSuggestion({ avgFps: 20, cardCount: 20, sustainedMs: 4000 })).toBe(true)
    expect(evaluateFpsSuggestion({ avgFps: 29.9, cardCount: 21, sustainedMs: 4000 })).toBe(true)
    expect(evaluateFpsSuggestion({ avgFps: 30, cardCount: 20, sustainedMs: 4000 })).toBe(false)
    expect(evaluateFpsSuggestion({ avgFps: 20, cardCount: 19, sustainedMs: 4000 })).toBe(false)
    expect(evaluateFpsSuggestion({ avgFps: 20, cardCount: 20, sustainedMs: 2999 })).toBe(false)
    expect(evaluateFpsSuggestion({ avgFps: 20, cardCount: 20, sustainedMs: 4000, simplified: true })).toBe(false)
  })

  it('feed() reports samples and triggers suggestion', () => {
    const samples = []
    const suggests = []
    const monitor = createFpsMonitor({
      windowMs: 4000,
      threshold: 30,
      minCards: 20,
      getCardCount: () => 24,
      isSimplified: () => false,
      onSample: (s) => samples.push(s),
      onSuggest: (fps) => suggests.push(fps)
    })
    const timestamps = []
    for (let ts = 0; ts <= 4160; ts += 160) timestamps.push(ts)
    monitor.feed(timestamps)
    expect(samples.length).toBeGreaterThanOrEqual(1)
    expect(samples[samples.length - 1].suggestion).toBe(true)
    expect(suggests.length).toBe(1)
  })

  it('does not suggest when card count is below 20', () => {
    const suggests = []
    const monitor = createFpsMonitor({
      windowMs: 1000,
      getCardCount: () => 5,
      onSuggest: (fps) => suggests.push(fps)
    })
    monitor.feed([0, 100, 200, 300, 500, 1000, 1500])
    expect(suggests).toEqual([])
  })

  it('start/stop toggles running and cancels requestAnimationFrame', () => {
    const cancel = vi.fn()
    const raf = vi.fn(() => 7)
    const monitor = createFpsMonitor({ raf, cancelRaf: cancel, getCardCount: () => 30 })
    monitor.start()
    expect(monitor.running).toBe(true)
    expect(raf).toHaveBeenCalled()
    monitor.stop()
    expect(monitor.running).toBe(false)
    expect(cancel).toHaveBeenCalledWith(7)
  })
})

describe('locale-aware formatting (task 9.1)', () => {
  afterEach(() => setLocale('en'))

  it('formats numbers/units per active locale (EN vs RU)', () => {
    setLocale('en')
    expect(formatNumber(42.1, { minimumFractionDigits: 1, maximumFractionDigits: 1 })).toBe('42.1')
    expect(formatUnit(42.1, 1, 'tok/s')).toBe('42.1 tok/s')
    expect(fmtNum(42.1, 1)).toBe('42.1')
    setLocale('ru')
    expect(formatNumber(42.1, { minimumFractionDigits: 1, maximumFractionDigits: 1 })).toBe('42,1')
    expect(formatUnit(42.1, 1, 'tok/s')).toBe('42,1 tok/s')
    expect(fmtNum(42.1, 1)).toBe('42,1')
    expect(formatPercent(70, 0)).toBe('70%')
  })

  it('formats timestamps with Intl and locale-specific date output', () => {
    const ts = 1700000000
    setLocale('en')
    const enClock = fmtClock(ts)
    expect(enClock).toMatch(/\d{2}:\d{2}:\d{2}/)
    expect(fmtTimeShort(ts)).toBe(enClock)
    expect(formatTime(ts, { locale: 'en', timeZone: 'UTC' })).toBe('22:13:20')
    const enDate = formatDateTime(ts, { locale: 'en', timeZone: 'UTC' })
    setLocale('ru')
    const ruDate = formatDateTime(ts, { locale: 'ru', timeZone: 'UTC' })
    expect(enDate).not.toBe(ruDate)
    expect(ruDate).toMatch(/[А-Яа-я]/)
    expect(formatShortDateTime(ts, { locale: 'en', timeZone: 'UTC' })).toContain('Nov')
  })

  it('returns em dash for missing values', () => {
    expect(formatNumber(null)).toBe('—')
    expect(formatPercent(undefined)).toBe('—')
    expect(fmtClock(0)).toBe('—')
  })
})

describe('history loader race guards (task 5.1)', () => {
  function makeDeferredFactory() {
    const calls = []
    const load = (opts) => {
      let resolve
      let reject
      const promise = new Promise((res, rej) => { resolve = res; reject = rej })
      const call = { opts, resolve, reject, promise }
      calls.push(call)
      if (opts && opts.signal) {
        opts.signal.addEventListener('abort', () => {
          const e = new Error('aborted')
          e.name = 'AbortError'
          reject(e)
        })
      }
      return promise
    }
    return { calls, load }
  }

  it('aborts the previous request and discards stale responses', async () => {
    const { calls, load } = makeDeferredFactory()
    const loaded = []
    const loader = createHistoryLoader({ load, onLoaded: (d) => loaded.push(d) })
    const p1 = loader.loadHistory()
    const p2 = loader.loadHistory()
    expect(calls).toHaveLength(2)
    expect(calls[0].opts.signal.aborted).toBe(true)
    const r1 = await p1
    expect(r1.aborted || r1.stale).toBe(true)
    calls[1].resolve({ window: 300, series: {} })
    const r2 = await p2
    expect(r2.stale).toBe(false)
    expect(loaded).toEqual([{ window: 300, series: {} }])
  })

  it('discards a late response even if the transport ignores abort', async () => {
    const calls = []
    const loaded = []
    const loader = createHistoryLoader({
      load: () => {
        let resolve
        const promise = new Promise((res) => { resolve = res })
        calls.push({ resolve, promise })
        return promise
      },
      onLoaded: (d) => loaded.push(d)
    })
    const p1 = loader.loadHistory()
    const p2 = loader.loadHistory()
    calls[0].resolve({ old: true })
    expect(await p1).toEqual({ stale: true })
    calls[1].resolve({ fresh: true })
    expect(await p2).toEqual({ stale: false, data: { fresh: true } })
    expect(loaded).toEqual([{ fresh: true }])
  })

  it('skips requests when paused or hidden', async () => {
    let paused = true
    let hidden = false
    const load = vi.fn().mockResolvedValue({})
    const loader = createHistoryLoader({
      load,
      getPaused: () => paused,
      isHidden: () => hidden
    })
    expect(await loader.loadHistory()).toEqual({ skipped: 'paused' })
    paused = false
    hidden = true
    expect(await loader.loadHistory()).toEqual({ skipped: 'hidden' })
    expect(load).not.toHaveBeenCalled()
    hidden = false
    await loader.loadHistory()
    expect(load).toHaveBeenCalledTimes(1)
  })
})
