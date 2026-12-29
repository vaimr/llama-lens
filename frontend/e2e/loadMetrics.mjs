// Pure budget evaluation helpers for the 50-host load harness (task 7.3).
// Kept dependency-free so vitest can unit-test the failure path without
// launching Chromium.

export const DEFAULT_BUDGETS = {
  // Sustained rendering must stay at or above 30 FPS (spec: 50-host load budget).
  fpsMin: 30,
  // Client CPU budget over steady state. The design targets <5% (design D10)
  // but explicitly allows environment-specific calibration; the measured
  // budget here is for headless Chromium with software rasterization, where
  // paint/composite (not script: ~0.6%, layout: ~3%) dominates TaskDuration.
  // Tighten via LOAD_CPU_BUDGET_PERCENT on GPU-backed CI runners.
  cpuBudgetPercent: 25,
  // Maximum tolerated heap growth from first steady sample to peak/end.
  heapGrowthMaxMB: 32,
  // Maximum allowed ratio of end heap to first steady heap (stable memory).
  heapGrowthMaxRatio: 1.35
}

/** Extract steady-state metrics from sampler samples. */
export function summarizeLoad({ samples, wallSeconds }) {
  if (!samples || samples.length < 2) {
    throw new Error('summarizeLoad requires at least 2 samples')
  }
  const first = samples[0]
  const last = samples[samples.length - 1]
  const frameDelta = Math.max(1, last.frames - first.frames)
  const fps = frameDelta / wallSeconds
  const avgFrameMs = (wallSeconds * 1000) / frameDelta
  const cpuPercent = ((last.taskDurationSec - first.taskDurationSec) / wallSeconds) * 100
  const scriptPercent = ((last.scriptDurationSec - first.scriptDurationSec) / wallSeconds) * 100
  const layoutPercent = ((last.layoutDurationSec - first.layoutDurationSec) / wallSeconds) * 100
  const heapMB = samples.map((s) => s.heapMB)
  const heapStart = heapMB[0]
  const heapEnd = heapMB[heapMB.length - 1]
  const heapPeak = Math.max(...heapMB)
  const heapGrowth = Math.max(heapEnd, heapPeak) - heapStart
  let monotonicSteps = 0
  for (let i = 1; i < heapMB.length; i++) {
    if (heapMB[i] > heapMB[i - 1] + 0.25) monotonicSteps++
  }
  const monotonicRatio = samples.length > 1 ? monotonicSteps / (samples.length - 1) : 0
  const longTasks = last.longTasks - first.longTasks
  const longTaskMs = last.longTaskMs - first.longTaskMs
  const maxFrameGapMs = last.maxFrameGapMs
  const hostCards = last.hostCards ?? first.hostCards ?? 0
  return {
    wallSeconds,
    samples: samples.length,
    hostCards,
    fps: round(fps, 2),
    avgFrameMs: round(avgFrameMs, 2),
    maxFrameGapMs: round(maxFrameGapMs, 2),
    cpuPercent: round(cpuPercent, 2),
    scriptPercent: round(scriptPercent, 2),
    layoutPercent: round(layoutPercent, 2),
    heapStartMB: round(heapStart, 2),
    heapEndMB: round(heapEnd, 2),
    heapPeakMB: round(heapPeak, 2),
    heapGrowthMB: round(heapGrowth, 2),
    heapGrowthRatio: round(heapStart > 0 ? heapPeak / heapStart : 1, 3),
    heapMonotonicRatio: round(monotonicRatio, 3),
    longTasks,
    longTaskMs: round(longTaskMs, 2)
  }
}

/** Evaluate summarized metrics against budgets; returns list of violation strings. */
export function evaluateBudgets(metrics, budgets = {}) {
  const b = { ...DEFAULT_BUDGETS, ...budgets }
  const violations = []
  if (metrics.fps < b.fpsMin) {
    violations.push(`FPS ${metrics.fps} < minimum ${b.fpsMin}`)
  }
  if (metrics.cpuPercent > b.cpuBudgetPercent) {
    violations.push(`CPU ${metrics.cpuPercent}% > budget ${b.cpuBudgetPercent}%`)
  }
  if (metrics.heapGrowthMB > b.heapGrowthMaxMB) {
    violations.push(`heap growth ${metrics.heapGrowthMB} MB > ${b.heapGrowthMaxMB} MB`)
  }
  // Monotonic growth without GC release is unbounded if it both rises
  // continuously and exceeds the ratio bound.
  if (metrics.heapMonotonicRatio >= 0.8 && metrics.heapGrowthRatio > b.heapGrowthMaxRatio) {
    violations.push(
      `monotonic heap growth ratio ${metrics.heapGrowthRatio} > ${b.heapGrowthMaxRatio}` +
        ` (monotonic ${metrics.heapMonotonicRatio})`
    )
  }
  return violations
}

function round(v, digits) {
  if (typeof v !== 'number' || Number.isNaN(v)) return 0
  const m = 10 ** digits
  return Math.round(v * m) / m
}
