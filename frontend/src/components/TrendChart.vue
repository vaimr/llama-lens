<template>
  <div class="trend glass">
    <div class="trend-head">
      <span class="trend-title">{{ title }}</span>
      <span v-if="unit" class="trend-unit mono">{{ unit }}</span>
    </div>
    <div class="trend-plot" role="img" :aria-label="summaryText">
      <div ref="el" class="trend-body" aria-hidden="true" :style="{ height: height + 'px' }"></div>
    </div>
    <table v-if="recentRows.length" class="sr-only trend-recent">
      <caption>{{ t('charts.recent_values') }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ t('charts.time') }}</th>
          <th scope="col">{{ t('charts.value') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(r, i) in recentRows" :key="i">
          <th v-if="multiSeries" scope="row">{{ r.series }}</th>
          <td>{{ formatTime(r.ts) }}</td>
          <td>{{ formatValue(r.value) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script>
// Pure helpers kept at module level (and exported) so tests can inspect the
// incremental payload without mounting (design D10).
function toPoints(s) {
  const ts = (s && s.ts) || []
  const values = (s && s.values) || []
  const out = []
  for (let j = 0; j < ts.length; j++) {
    const v = values[j]
    out.push([ts[j] * 1000, v === null || v === undefined ? null : v])
  }
  return out
}

// Data-only series payload for `lazyUpdate` setOption calls: only `data` per
// series. Series are matched to the existing chart by index — names, colors,
// step/area/stack/markLine are structural and only sent on full rebuilds.
export function buildUpdateSeries(series) {
  return (series || []).map((s) => ({ data: toPoints(s) }))
}
</script>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { baseOption, lineSeries, initChart } from '../theme/echarts-dark'
import { themeState, palette, chartTheme } from '../theme'
import { localizedSummary } from '../chartSummary'
import { formatNumber, formatTime } from '../format'
import { t } from '../i18n'

const props = defineProps({
  title: { type: String, required: true },
  unit: { type: String, default: '' },
  // series: [{ name, ts: [], values: [], color?, step?, area?, stack?, markLine? }]
  series: { type: Array, default: () => [] },
  height: { type: Number, default: 180 },
  yMax: { type: Number, default: null },
  yMin: { type: Number, default: null }
})

const el = ref(null)
let chart = null
let ro = null
let lastSig = null

// --- Structural signature (design D10) -------------------------------------
// Everything that forces a full option rebuild: series count/names/colors,
// step/area/stack/markLine, yMin/yMax and the theme version. Data-only
// changes keep the signature stable and go through the incremental path.
function structureSignature() {
  const pal = palette()
  const parts = [themeState.version, props.yMax, props.yMin]
  for (let i = 0; i < props.series.length; i++) {
    const s = props.series[i] || {}
    parts.push(
      s.name || '',
      s.color || pal[i % pal.length],
      s.step ? 1 : 0,
      s.area ? 1 : 0,
      s.stack || '',
      // markLine is small; functions inside it are dropped by JSON.stringify
      // and compared by content only.
      s.markLine ? JSON.stringify(s.markLine) : ''
    )
  }
  return parts.join('\u001f')
}

function buildOption() {
  const opt = baseOption()
  opt.series = props.series.map((s, i) => {
    const pal = palette()
    const color = s.color || pal[i % pal.length]
    return lineSeries(s.name, toPoints(s), color, {
      step: s.step,
      area: s.area,
      stack: s.stack,
      markLine: s.markLine
    })
  })
  if (props.yMax !== null) opt.yAxis.max = props.yMax
  if (props.yMin !== null) opt.yAxis.min = props.yMin
  if (props.series.length > 1) {
    opt.legend = {
      show: true,
      top: 0,
      right: 8,
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { color: chartTheme().dim, fontSize: 10 }
    }
  }
  return opt
}

function fullRender() {
  if (!chart) return
  chart.setOption(buildOption(), { replaceMerge: ['series'] })
  lastSig = structureSignature()
}

// Per-tick data-only update: axes/grid/tooltip/markLine stay untouched.
function incrementalRender() {
  if (!chart) return
  chart.setOption({ series: buildUpdateSeries(props.series) }, { lazyUpdate: true })
}

onMounted(async () => {
  await nextTick()
  chart = initChart(el.value)
  fullRender()
  ro = new ResizeObserver(() => chart && chart.resize())
  ro.observe(el.value)
})

watch(() => props.series, () => {
  const sig = structureSignature()
  if (sig === lastSig) incrementalRender()
  else fullRender()
})
watch(() => [props.yMax, props.yMin], fullRender)
watch(() => themeState.version, fullRender)

onBeforeUnmount(() => {
  if (ro) ro.disconnect()
  if (chart) { chart.dispose(); chart = null }
})

// --- Accessible summary (design D6) -----------------------------------------
// The chart body is aria-hidden; the plot wrapper carries a localized
// role="img" label and an sr-only recent-values table provides the raw data.
const decimals = computed(() => {
  let any = false
  for (const s of props.series) {
    const vals = (s && s.values) || []
    for (let i = vals.length - 1; i >= 0; i--) {
      const v = vals[i]
      if (v === null || v === undefined || !Number.isFinite(Number(v))) continue
      if (!Number.isInteger(Number(v))) return 1
      any = true
      break
    }
  }
  return any ? 0 : 1
})

const windowLabel = computed(() => {
  let min = Infinity
  let max = -Infinity
  let has = false
  for (const s of props.series) {
    const ts = (s && s.ts) || []
    if (!ts.length) continue
    has = true
    if (ts[0] < min) min = ts[0]
    if (ts[ts.length - 1] > max) max = ts[ts.length - 1]
  }
  if (!has) return ''
  const span = max - min
  if (span <= 0) return ''
  if (span < 60) return `${Math.round(span)}s`
  const m = Math.floor(span / 60)
  const sec = Math.round(span % 60)
  return sec ? `${m}m ${sec}s` : `${m}m`
})

const summary = computed(() => localizedSummary(props.series, {
  title: props.title,
  window: windowLabel.value,
  unit: props.unit,
  decimals: decimals.value
}))
const summaryText = computed(() => summary.value.summary)
const recentRows = computed(() => summary.value.recent || [])
const multiSeries = computed(() => props.series.length > 1)

function formatValue(v) {
  if (v === null || v === undefined) return '—'
  const num = formatNumber(v, { minimumFractionDigits: decimals.value, maximumFractionDigits: decimals.value })
  return props.unit ? `${num} ${props.unit}` : num
}
</script>

<style scoped>
.trend { padding: 10px 12px 6px; min-width: 0; }
.trend-head { display: flex; align-items: baseline; justify-content: space-between; padding: 0 4px 4px; }
.trend-title { font-size: 12px; color: var(--text-dim); letter-spacing: 1px; }
.trend-unit { font-size: 10px; color: var(--text-faint); }
.trend-plot { width: 100%; min-width: 0; }
.trend-body { width: 100%; }
</style>