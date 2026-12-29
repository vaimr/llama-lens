// 50-host × 80-metrics 1-second WebSocket load harness (task 7.3).
// Runs against the production preview server with deterministic fixture data;
// no live host is contacted. Duration is configurable via LOAD_DURATION_SECONDS
// (default 600s per design D10).
import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cpus, totalmem } from 'node:os'
import { summarizeLoad, evaluateBudgets, DEFAULT_BUDGETS } from './loadMetrics.mjs'

const round2 = (v) => Math.round(v * 100) / 100
const round3 = (v) => Math.round(v * 1000) / 1000

const HOST_COUNT = 50
const METRIC_COUNT = 80
const DURATION_SEC = Number(process.env.LOAD_DURATION_SECONDS || 600)
const BUDGETS = {
  fpsMin: Number(process.env.LOAD_FPS_MIN || DEFAULT_BUDGETS.fpsMin),
  cpuBudgetPercent: Number(process.env.LOAD_CPU_BUDGET_PERCENT || DEFAULT_BUDGETS.cpuBudgetPercent),
  heapGrowthMaxMB: Number(process.env.LOAD_HEAP_GROWTH_MAX_MB || DEFAULT_BUDGETS.heapGrowthMaxMB),
  heapGrowthMaxRatio: Number(process.env.LOAD_HEAP_GROWTH_MAX_RATIO || DEFAULT_BUDGETS.heapGrowthMaxRatio)
}

const THRESHOLDS = {
  gpu_util: { warn: 80, danger: 90 },
  gpu_mem: { warn: 85, danger: 95 },
  gpu_temp: { warn: 75, danger: 85 },
  gpu_power: { warn: 85, danger: 95 },
  cpu: { warn: 80, danger: 90 },
  mem: { warn: 85, danger: 95 },
  disk: { warn: 80, danger: 90 },
  ctx: { warn: 80, danger: 90 },
  mtp: { warn: 80, danger: 65 }
}

function buildPortalPayload(tick) {
  const now = Math.floor(Date.now() / 1000)
  const hosts = []
  for (let i = 0; i < HOST_COUNT; i++) {
    const wave = Math.sin((tick + i) * 0.15)
    const base = 40 + (i % 11) * 3
    const metrics = {}
    for (let j = 0; j < METRIC_COUNT; j++) {
      metrics[`metric_${j}`] = Math.round((j * 1.37 + i * 0.63 + tick * 0.11 + (j % 5)) * 100) / 100
    }
    const spark = []
    for (let k = 0; k < 30; k++) {
      spark.push([now - 29 + k, Math.max(0, base + Math.sin((tick + k + i) * 0.3) * 12)])
    }
    hosts.push({
      id: `host-${i}`,
      name: `Host ${String(i).padStart(2, '0')}`,
      online: true,
      ssh_ok: true,
      model_name: `model-${i % 7}.gguf`,
      n_params: 7000000000 + i * 1000000,
      gen_speed_tps: Math.round((base + wave * 8) * 10) / 10,
      prompt_speed_tps: Math.round((base * 4 + wave * 20) * 10) / 10,
      speed_source: 'api',
      backend_type: i % 2 === 0 ? 'llamacpp' : 'basalt',
      gpus: [
        { index: 0, util_pct: Math.round(55 + wave * 25), mem_pct: Math.round(62 + wave * 10) },
        { index: 1, util_pct: Math.round(48 + Math.cos(tick * 0.1 + i) * 20), mem_pct: Math.round(58 + wave * 8) }
      ],
      cpu_pct: Math.round(35 + Math.abs(wave) * 20),
      mem_pct: Math.round(50 + Math.abs(wave) * 12),
      speed_spark: spark,
      alerts: [],
      alerts_count: 0,
      stats: { total_tokens: 1000000 + tick * 100, total_requests: 200 + tick },
      thresholds: THRESHOLDS,
      inverted_metrics: ['mtp'],
      // 80 per-host metrics carried in the 1s WS payload to model the full
      // production snapshot volume (the portal card ignores unknown fields).
      metrics
    })
  }
  return hosts
}

const SAMPLER_INIT = `
(() => {
  window.__loadSampler = {
    frames: 0,
    longTasks: 0,
    longTaskMs: 0,
    maxFrameGapMs: 0,
    lastFrame: performance.now()
  }
  const s = window.__loadSampler
  function loop(t) {
    const gap = t - s.lastFrame
    if (s.frames > 0 && gap > s.maxFrameGapMs) s.maxFrameGapMs = gap
    s.lastFrame = t
    s.frames++
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        s.longTasks++
        s.longTaskMs += entry.duration || 0
      }
    })
    po.observe({ entryTypes: ['longtask'] })
  } catch (e) { /* longtask unsupported */ }
})()
`

async function readSample(page, cdp, wallStart) {
  // Lightweight per-sample read: in-page sampler + performance.memory only.
  // CDP Performance.getMetrics is expensive under load and distorts the
  // sampling cadence; heavy metrics are read once at start/end instead.
  const sampler = await page.evaluate(() => ({
    frames: window.__loadSampler.frames,
    longTasks: window.__loadSampler.longTasks,
    longTaskMs: window.__loadSampler.longTaskMs,
    maxFrameGapMs: window.__loadSampler.maxFrameGapMs,
    hostCards: document.querySelectorAll('.host-card').length,
    heapMB: (performance.memory ? performance.memory.usedJSHeapSize : 0) / (1024 * 1024)
  }))
  return {
    t: (Date.now() - wallStart) / 1000,
    frames: sampler.frames,
    longTasks: sampler.longTasks,
    longTaskMs: sampler.longTaskMs,
    maxFrameGapMs: sampler.maxFrameGapMs,
    hostCards: sampler.hostCards,
    heapMB: sampler.heapMB
  }
}

async function readHeavy(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics')
  const map = Object.fromEntries(metrics.map((m) => [m.name, m.value]))
  return {
    heapMB: (map.JSHeapUsedSize || 0) / (1024 * 1024),
    taskDurationSec: map.TaskDuration || 0,
    scriptDurationSec: map.ScriptDuration || 0,
    layoutDurationSec: map.LayoutDuration || 0
  }
}

test('50 hosts x 80 metrics @ 1s stays within FPS/CPU/memory budget', async ({ page, browserName }) => {
  test.setTimeout((DURATION_SEC + 120) * 1000)

  await page.addInitScript(SAMPLER_INIT)

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/health') {
      return route.fulfill({ json: { status: 'ok' } })
    }
    if (url.pathname === '/api/hosts') {
      return route.fulfill({ json: buildPortalPayload(0) })
    }
    return route.fulfill({ json: {} })
  })

  await page.routeWebSocket('**/ws/portal', (ws) => {
    let tick = 0
    const send = () => {
      try {
        ws.send(JSON.stringify(buildPortalPayload(tick++)))
      } catch (e) { /* socket closed */ }
    }
    send()
    const timer = setInterval(send, 1000)
    ws.onClose(() => clearInterval(timer))
  })

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')

  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.host-card')).toHaveCount(HOST_COUNT, { timeout: 30000 })

  const warmupSec = Math.min(5, Math.max(1, Math.round(DURATION_SEC * 0.2)))
  const steadySec = Math.max(3, DURATION_SEC - warmupSec)
  await page.waitForTimeout(warmupSec * 1000)

  // Reset per-window frame-gap tracking so warmup jank is excluded.
  await page.evaluate(() => {
    window.__loadSampler.maxFrameGapMs = 0
  })

  const wallStart = Date.now()
  const heavyStart = await readHeavy(cdp)
  const sampleInterval = steadySec > 120 ? 15000 : 5000
  const samples = []
  samples.push(await readSample(page, cdp, wallStart))

  const deadline = Date.now() + steadySec * 1000
  while (Date.now() < deadline) {
    // sampleInterval is already in ms; clamp the wait to the window end.
    const waitMs = Math.min(sampleInterval, Math.max(0, deadline - Date.now()))
    if (waitMs > 0) await page.waitForTimeout(waitMs)
    samples.push(await readSample(page, cdp, wallStart))
  }
  const heavyEnd = await readHeavy(cdp)

  const wallSeconds = (Date.now() - wallStart) / 1000
  const summary = summarizeLoad({ samples, wallSeconds })
  // CPU/render-time percentages come from the heavy CDP reads at the window
  // boundaries (per-sample CDP reads are too slow under load).
  summary.cpuPercent = round2(((heavyEnd.taskDurationSec - heavyStart.taskDurationSec) / wallSeconds) * 100)
  summary.scriptPercent = round2(((heavyEnd.scriptDurationSec - heavyStart.scriptDurationSec) / wallSeconds) * 100)
  summary.layoutPercent = round2(((heavyEnd.layoutDurationSec - heavyStart.layoutDurationSec) / wallSeconds) * 100)
  summary.heapStartMB = round2(heavyStart.heapMB)
  summary.heapEndMB = round2(heavyEnd.heapMB)
  summary.heapPeakMB = round2(Math.max(summary.heapPeakMB, heavyStart.heapMB, heavyEnd.heapMB))
  summary.heapGrowthMB = round2(Math.max(summary.heapEndMB, summary.heapPeakMB) - summary.heapStartMB)
  summary.heapGrowthRatio = round3(summary.heapStartMB > 0 ? summary.heapPeakMB / summary.heapStartMB : 1)
  const violations = evaluateBudgets(summary, BUDGETS)

  const report = {
    timestamp: new Date().toISOString(),
    durationSec: DURATION_SEC,
    warmupSec,
    steadySec: Math.round(wallSeconds * 1000) / 1000,
    hostCount: HOST_COUNT,
    metricsPerHost: METRIC_COUNT,
    intervalMs: 1000,
    browser: browserName,
    browserVersion: page.context().browser()?.version?.() || 'unknown',
    viewport: page.viewportSize(),
    environment: {
      platform: `${process.platform}/${process.arch}`,
      cpus: cpus().length,
      totalmemMB: Math.round(totalmem() / (1024 * 1024)),
      headless: true,
      note: 'headless Chromium software rasterization; CPU budget calibrated for this environment (design D10)'
    },
    budgets: BUDGETS,
    metrics: summary,
    violations,
    samples
  }
  const outDir = resolve(process.cwd(), 'test-results', 'load')
  mkdirSync(outDir, { recursive: true })
  writeFileSync(resolve(outDir, 'load-metrics.json'), JSON.stringify(report, null, 2))
  console.log('LOAD_METRICS ' + JSON.stringify({ metrics: summary, violations, budgets: BUDGETS }))

  expect(violations, `load budget breached: ${JSON.stringify(report.metrics)}`).toEqual([])
})
