import { describe, it, expect } from 'vitest'
import { summarizeLoad, evaluateBudgets, DEFAULT_BUDGETS } from '../../e2e/loadMetrics.mjs'

function sample(over = {}) {
  return {
    frames: 300,
    taskDurationSec: 0,
    scriptDurationSec: 0,
    layoutDurationSec: 0,
    heapMB: 100,
    longTasks: 0,
    longTaskMs: 0,
    maxFrameGapMs: 40,
    hostCards: 50,
    ...over
  }
}

describe('load harness budget evaluation (task 7.3)', () => {
  it('summarizes FPS, CPU percent, heap growth and long tasks', () => {
    const samples = [
      sample({ frames: 0, taskDurationSec: 1.0, scriptDurationSec: 0.4, heapMB: 100 }),
      sample({ frames: 300, taskDurationSec: 1.5, scriptDurationSec: 0.6, heapMB: 110, longTasks: 2, longTaskMs: 120 })
    ]
    const m = summarizeLoad({ samples, wallSeconds: 10 })
    expect(m.fps).toBe(30)
    expect(m.cpuPercent).toBeCloseTo(5, 2)
    expect(m.scriptPercent).toBeCloseTo(2, 2)
    expect(m.heapGrowthMB).toBe(10)
    expect(m.longTasks).toBe(2)
    expect(evaluateBudgets(m, { cpuBudgetPercent: 5 })).toEqual([])
  })

  it('reports FPS, CPU and heap budget violations', () => {
    const samples = [
      sample({ frames: 0, taskDurationSec: 0, heapMB: 100 }),
      sample({ frames: 50, taskDurationSec: 3.0, heapMB: 180 })
    ]
    const m = summarizeLoad({ samples, wallSeconds: 10 })
    expect(m.fps).toBe(5)
    expect(m.cpuPercent).toBe(30)
    expect(m.heapGrowthMB).toBe(80)
    const v = evaluateBudgets(m)
    expect(v.some((x) => x.includes('FPS 5'))).toBe(true)
    expect(v.some((x) => x.includes('CPU 30%'))).toBe(true)
    expect(v.some((x) => x.includes('heap growth 80 MB'))).toBe(true)
  })

  it('flags monotonic heap growth over the ratio bound', () => {
    const samples = []
    for (let i = 0; i < 5; i++) {
      samples.push(sample({ frames: i * 300, heapMB: 100 + i * 20 }))
    }
    const m = summarizeLoad({ samples, wallSeconds: 15 })
    expect(m.heapMonotonicRatio).toBe(1)
    const v = evaluateBudgets(m)
    expect(v.some((x) => x.includes('monotonic heap growth'))).toBe(true)
  })

  it('allows bounded heap fluctuation below thresholds', () => {
    const samples = [
      sample({ frames: 0, heapMB: 100 }),
      sample({ frames: 300, heapMB: 104 }),
      sample({ frames: 600, heapMB: 101 }),
      sample({ frames: 900, heapMB: 106 })
    ]
    const m = summarizeLoad({ samples, wallSeconds: 10 })
    expect(evaluateBudgets(m)).toEqual([])
    expect(DEFAULT_BUDGETS.fpsMin).toBe(30)
  })

  it('throws when fewer than two samples are available', () => {
    expect(() => summarizeLoad({ samples: [sample()], wallSeconds: 1 })).toThrow()
  })
})
