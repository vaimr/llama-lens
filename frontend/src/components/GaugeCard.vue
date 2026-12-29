<template>
  <div class="gcard glass" :class="levelClass">
    <div class="gcard-head">
      <span class="gcard-title">{{ title }}</span>
      <span v-if="sub" class="gcard-sub mono">{{ sub }}</span>
    </div>
    <div class="gcard-body">
      <div class="gcard-plot" role="img" :aria-label="gaugeAria">
        <div ref="el" class="gcard-chart" aria-hidden="true"></div>
      </div>
      <div class="gcard-center">
        <span class="mono val" :class="levelClass" :style="zoneColors ? { color: color } : null">{{ text }}</span>
        <span v-if="unit" class="unit">{{ unit }}</span>
      </div>
    </div>
    <svg
      v-if="sparkD"
      class="gcard-spark"
      :viewBox="`0 0 ${sparkW} ${sparkH}`"
      preserveAspectRatio="none"
      role="img"
      :aria-label="sparkAria"
    >
      <path :d="sparkD" fill="none" :stroke="sparkColor" stroke-width="1.2" vector-effect="non-scaling-stroke" aria-hidden="true" />
    </svg>
    <div v-if="footText" class="gcard-foot mono">{{ footText }}</div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { gaugeOption, gaugeDataValue, initChart } from '../theme/echarts-dark'
import { chartTheme, themeState } from '../theme'
import { sparkPath, useCountUp } from '../utils'
import { sparkSummary } from '../chartSummary'
import { formatNumber } from '../format'
import { t } from '../i18n'

const props = defineProps({
  title: { type: String, required: true },
  value: { type: Number, default: null },
  unit: { type: String, default: '%' },
  digits: { type: Number, default: 1 },
  level: { type: String, default: 'normal' }, // normal | warn | danger
  sub: { type: String, default: '' },
  spark: { type: Array, default: () => [] }, // [[ts, value], ...] 60s
  foot: { type: String, default: '' }, // 自定义底行；缺省用 60s 峰/谷/均
  zones: { type: Array, default: null }, // 阈值色带 [[frac, color], ...]
  zoneColors: { type: Array, default: null } // 值驱动颜色 [[frac, 饱和色], ...]：value 落在哪个区间用哪个色
})

const el = ref(null)
let chart = null
let ro = null
let lastSig = null

const color = computed(() => {
  const t = chartTheme()
  if (props.value === null || props.value === undefined) return t.faint
  if (props.zoneColors && props.zoneColors.length) {
    const v = props.value / 100
    for (const [frac, c] of props.zoneColors) {
      if (v < frac) return c
    }
    return props.zoneColors[props.zoneColors.length - 1][1]
  }
  if (props.level === 'danger') return t.red
  if (props.level === 'warn') return t.amber
  return t.cyan
})

const animated = useCountUp(computed(() => (typeof props.value === 'number' ? props.value : 0)))
const text = computed(() => {
  if (props.value === null || props.value === undefined) return '—'
  const n = Number(animated.value)
  return Number.isFinite(n) ? n.toFixed(props.digits) : '—'
})

const levelClass = computed(() => (props.level === 'danger' ? 'lv-danger' : props.level === 'warn' ? 'lv-warn' : ''))

const sparkW = 150
const sparkH = 20
const sparkD = computed(() => sparkPath(props.spark || [], sparkW, sparkH))
const sparkColor = computed(() => (props.value === null || props.value === undefined ? chartTheme().faint : color.value))

const statsText = computed(() => {
  const vals = (props.spark || []).map((p) => p[1]).filter((v) => v !== null && v !== undefined)
  if (!vals.length) return ''
  const max = Math.max(...vals)
  const min = Math.min(...vals)
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length
  return `${t('barCard.60s_stats')} ${max.toFixed(0)}${props.unit} · ${t('barCard.peak')} ${min.toFixed(0)}${props.unit} · ${t('barCard.avg')} ${avg.toFixed(0)}${props.unit}`
})
const footText = computed(() => props.foot || statsText.value)

// --- Incremental updates (design D10) ---------------------------------------
// Structural signature: theme version, resolved gauge color and the zone
// bands. Value-only changes with an unchanged signature go through a
// data-only lazyUpdate setOption; anything structural rebuilds the option.
function structureSignature() {
  const zones = props.zones || chartTheme().gaugeZones
  return `${themeState.version}|${color.value}|${JSON.stringify(zones)}`
}

function fullRender() {
  if (!chart) return
  chart.setOption(gaugeOption(props.value, color.value, props.zones))
  lastSig = structureSignature()
}

function onStateChange() {
  if (!chart) return
  const sig = structureSignature()
  if (sig === lastSig) {
    chart.setOption(
      { series: [{ data: [{ value: gaugeDataValue(props.value) }] }] },
      { lazyUpdate: true }
    )
  } else {
    fullRender()
  }
}

onMounted(async () => {
  await nextTick()
  chart = initChart(el.value)
  fullRender()
  ro = new ResizeObserver(() => chart && chart.resize())
  ro.observe(el.value)
})

watch(() => [props.value, props.level, props.zones, props.zoneColors], onStateChange)
watch(() => themeState.version, fullRender)

onBeforeUnmount(() => {
  if (ro) ro.disconnect()
  if (chart) { chart.dispose(); chart = null }
})

// --- Accessible summary (design D6) -----------------------------------------
const gaugeAria = computed(() => {
  const v = props.value
  const txt = v === null || v === undefined
    ? '—'
    : formatNumber(v, { minimumFractionDigits: props.digits, maximumFractionDigits: props.digits })
  return t('charts.gauge_summary', { title: props.title, value: txt, unit: props.unit || '' })
})

const sparkAria = computed(() => {
  const pts = props.spark || []
  if (!pts.length) return ''
  return sparkSummary(
    { ts: pts.map((p) => p[0]), values: pts.map((p) => p[1]) },
    { title: props.title, unit: props.unit, decimals: props.digits }
  )
})
</script>

<style scoped>
.gcard {
  padding: 14px 18px 12px;
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--card-bg) 88%, transparent), var(--card-bg) 72%);
}
.gcard-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 0 4px; min-width: 0; }
.gcard-title {
  font-size: 10px;
  font-weight: 400;
  color: var(--text-faint);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  flex: none;
}
.gcard-sub {
  font-size: 10px;
  color: var(--text-faint);
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0.88;
}
.gcard-body { position: relative; height: clamp(132px, 11vw, 164px); }
.gcard-plot { width: 100%; height: 100%; }
.gcard-chart { width: 100%; height: 100%; }
.gcard-center {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 4px;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 5px;
  pointer-events: none;
}
.gcard-center .val {
  font-size: clamp(28px, 2.1vw, 42px);
  font-weight: 600;
  color: var(--text);
  line-height: 1;
  letter-spacing: -0.045em;
  font-variant-numeric: tabular-nums;
}
.lv-danger .val { text-shadow: 0 0 12px color-mix(in srgb, var(--red) 30%, transparent); }
.lv-warn .val { text-shadow: 0 0 12px color-mix(in srgb, var(--amber) 26%, transparent); }
.gcard-center .unit { font-size: 10px; color: var(--text-faint); }
.gcard-spark { width: 100%; height: 20px; margin-top: 2px; opacity: 0.9; }
.gcard-foot {
  font-size: 10px;
  color: var(--text-faint);
  text-align: center;
  padding: 2px 4px 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>