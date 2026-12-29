#!/usr/bin/env node
// Chart update CPU profiler (task 7.4).
// Compares per-tick full-option rebuild (pre-7.1 TrendChart behavior:
// baseOption() + lineSeries() + setOption(..., {replaceMerge:['series']}))
// against the optimized data-only lazy setOption path in headless Chromium
// with ECharts. Reproduces the >=30% chart update CPU reduction evidence.
// Usage: node scripts/profile-chart-update.mjs
import { chromium } from '@playwright/test'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const frontendDir = resolve(scriptDir, '..')
const echartsPath = resolve(frontendDir, 'node_modules', 'echarts', 'dist', 'echarts.min.js')

const CHROME_CANDIDATES = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  process.env.CHROME_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable'
].filter(Boolean)

function findChromium() {
  for (const p of CHROME_CANDIDATES) {
    if (existsSync(p)) return p
  }
  return undefined
}

async function runBenchmark(page, mode, ticks) {
  return page.evaluate(async ({ mode, ticks }) => {
    const existing = document.getElementById('bench-chart')
    if (existing) existing.remove()
    const el = document.createElement('div')
    el.id = 'bench-chart'
    el.style.width = '640px'
    el.style.height = '280px'
    document.body.appendChild(el)
    const chart = echarts.init(el, null, { renderer: 'canvas' })
    const N = 300
    let ts = Array.from({ length: N }, (_, i) => 1700000000000 + i * 1000)
    let gen = Array.from({ length: N }, (_, i) => 40 + Math.sin(i / 7) * 10)
    let prompt = Array.from({ length: N }, (_, i) => 120 + Math.cos(i / 9) * 20)
    let gpu = Array.from({ length: N }, (_, i) => 55 + Math.sin(i / 5) * 15)

    // Mirrors the pre-optimization TrendChart.buildOption() path: a fresh
    // full option object (axes/grid/tooltip/legend + series) every tick.
    function fullOption() {
      return {
        animation: false,
        backgroundColor: 'transparent',
        grid: { left: 44, right: 16, top: 28, bottom: 24 },
        tooltip: {
          trigger: 'axis',
          formatter: (params) => String(params && params[0] && params[0].value ? params[0].value[1] : '')
        },
        legend: { show: true, top: 0, right: 8, data: ['gen', 'prompt', 'GPU'], textStyle: { fontSize: 10 } },
        xAxis: { type: 'time', axisLabel: { formatter: (v) => String(v) } },
        yAxis: { type: 'value', axisLabel: { formatter: (v) => String(v) } },
        series: [
          {
            name: 'gen', type: 'line', showSymbol: false, animation: false,
            data: ts.map((t, i) => [t, gen[i]]), lineStyle: { width: 2 }
          },
          {
            name: 'prompt', type: 'line', showSymbol: false, animation: false,
            data: ts.map((t, i) => [t, prompt[i]]), lineStyle: { width: 2 }
          },
          {
            name: 'GPU', type: 'line', showSymbol: false, animation: false,
            data: ts.map((t, i) => [t, gpu[i]]), lineStyle: { width: 2 }
          }
        ]
      }
    }
    const toPoints = (values) => ts.map((t, i) => [t, values[i]])
    chart.setOption(fullOption())
    const flush = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

    const start = performance.now()
    let updateMs = 0
    for (let t = 0; t < ticks; t++) {
      ts = [...ts.slice(1), ts[ts.length - 1] + 1000]
      gen = [...gen.slice(1), gen[gen.length - 1] + Math.sin(t * 0.7) * 2]
      prompt = [...prompt.slice(1), 120 + Math.cos((t + 1) * 0.5) * 20]
      gpu = [...gpu.slice(1), 55 + Math.sin((t + 1) * 0.4) * 15]
      const t0 = performance.now()
      if (mode === 'baseline') {
        chart.setOption(fullOption(), { replaceMerge: ['series'] })
      } else {
        chart.setOption(
          {
            series: [
              { name: 'gen', data: toPoints(gen) },
              { name: 'prompt', data: toPoints(prompt) },
              { name: 'GPU', data: toPoints(gpu) }
            ]
          },
          { lazyUpdate: true }
        )
      }
      updateMs += performance.now() - t0
      await flush()
    }
    const wallMs = performance.now() - start
    chart.dispose()
    return { wallMs, updateMs }
  }, { mode, ticks })
}

async function measure(page, cdp, mode, ticks) {
  const { metrics: before } = await cdp.send('Performance.getMetrics')
  const bmap = Object.fromEntries(before.map((m) => [m.name, m.value]))
  const run = await runBenchmark(page, mode, ticks)
  const { metrics: after } = await cdp.send('Performance.getMetrics')
  const amap = Object.fromEntries(after.map((m) => [m.name, m.value]))
  return {
    wallMsPerTick: run.wallMs / ticks,
    updateMsPerTick: run.updateMs / ticks,
    taskMsPerTick: ((amap.TaskDuration || 0) - (bmap.TaskDuration || 0)) * 1000 / ticks,
    scriptMsPerTick: ((amap.ScriptDuration || 0) - (bmap.ScriptDuration || 0)) * 1000 / ticks
  }
}

async function main() {
  if (!existsSync(echartsPath)) {
    console.error(`profile-chart-update: ECharts bundle not found at ${echartsPath}`)
    process.exit(2)
  }
  const executablePath = findChromium()
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  })
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 600 } })
    const page = await context.newPage()
    await page.setContent('<!doctype html><html><body style="margin:0;background:#111"></body></html>')
    await page.addScriptTag({ path: echartsPath })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')

    const ticks = Number(process.env.CHART_PROFILE_TICKS || 100)
    // Warm-up per mode, then 3 alternating passes to reduce noise.
    await measure(page, cdp, 'baseline', 15)
    await measure(page, cdp, 'incremental', 15)
    const baselineRuns = []
    const incrementalRuns = []
    for (let i = 0; i < 3; i++) {
      baselineRuns.push(await measure(page, cdp, 'baseline', ticks))
      incrementalRuns.push(await measure(page, cdp, 'incremental', ticks))
    }
    const median = (arr) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)]
    const baselineUpdateMs = median(baselineRuns.map((r) => r.updateMsPerTick))
    const incrementalUpdateMs = median(incrementalRuns.map((r) => r.updateMsPerTick))
    const baselineTaskMs = median(baselineRuns.map((r) => r.taskMsPerTick))
    const incrementalTaskMs = median(incrementalRuns.map((r) => r.taskMsPerTick))
    const reductionPct = baselineUpdateMs > 0
      ? ((baselineUpdateMs - incrementalUpdateMs) / baselineUpdateMs) * 100
      : 0
    const taskReductionPct = baselineTaskMs > 0
      ? ((baselineTaskMs - incrementalTaskMs) / baselineTaskMs) * 100
      : 0
    const report = {
      timestamp: new Date().toISOString(),
      ticks,
      pointsPerSeries: 300,
      seriesCount: 3,
      browserVersion: browser.version(),
      executablePath: executablePath || 'playwright-managed',
      baselineUpdateMsPerTick: round(baselineUpdateMs),
      incrementalUpdateMsPerTick: round(incrementalUpdateMs),
      baselineTaskMsPerTick: round(baselineTaskMs),
      incrementalTaskMsPerTick: round(incrementalTaskMs),
      updateReductionPct: round(reductionPct),
      taskReductionPct: round(taskReductionPct),
      runs: { baseline: baselineRuns, incremental: incrementalRuns }
    }
    const outDir = resolve(frontendDir, 'test-results', 'load')
    mkdirSync(outDir, { recursive: true })
    writeFileSync(resolve(outDir, 'chart-profile.json'), JSON.stringify(report, null, 2))
    console.log('CHART_PROFILE ' + JSON.stringify(report, null, 2))
    if (reductionPct < 30) {
      console.error(`profile-chart-update: FAIL — update CPU reduction ${report.updateReductionPct}% < 30%`)
      process.exit(1)
    }
    console.log(`profile-chart-update OK: ${report.updateReductionPct}% chart update CPU reduction (>= 30%)`)
  } finally {
    await browser.close()
  }
}

function round(v) {
  return Math.round(v * 100) / 100
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
