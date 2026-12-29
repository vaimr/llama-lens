<template>
  <div class="barcard glass" :class="levelClass">
    <div class="barcard-head">
      <span class="barcard-title">{{ title }}</span>
      <span v-if="badge" class="badge danger small">{{ badge }}</span>
      <span v-if="sub" class="barcard-sub mono">{{ sub }}</span>
    </div>
    <div class="barcard-value">
      <span class="mono num" :class="levelClass" :style="numStyle">{{ text }}</span>
      <span v-if="unit" class="unit">{{ unit }}</span>
    </div>
    <div v-if="qualifiers.length" class="barcard-qualifiers">
      <span v-for="(q, i) in qualifiers" :key="i" class="qual mono">{{ q }}</span>
    </div>
    <div class="bar"><i :class="barClass" :style="{ width: barPct + '%', '--pct': barPct }"></i></div>
    <div class="barcard-scale mono">
      <span>0</span>
      <span>{{ midText }}</span>
      <span>{{ maxText }}</span>
    </div>
    <svg
      v-if="sparkD"
      ref="sparkEl"
      class="barcard-spark"
      :viewBox="`0 0 ${sparkW} ${sparkH}`"
      preserveAspectRatio="none"
      role="img"
      :aria-label="sparkAria"
      @pointermove="onSparkMove"
      @pointerleave="onSparkLeave"
    >
      <path :d="sparkD" fill="none" :stroke="sparkColor" stroke-width="1.2" vector-effect="non-scaling-stroke" aria-hidden="true" />
    </svg>
    <div v-if="sparkD || footText" class="barcard-readout mono" :class="{ hover: !!hoverReadout }">
      {{ hoverReadout || footText }}
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { sparkPath, useCountUp, fmtNum, niceMax } from '../utils'
import { chartTheme } from '../theme'
import { nearestPointIndex, createSparkMemo } from '../microchart'
import { sparkSummary } from '../chartSummary'
import { formatAge } from '../presentation'
import { t } from '../i18n'

const props = defineProps({
  title: { type: String, required: true },
  value: { type: Number, default: null },
  unit: { type: String, default: '' },
  digits: { type: Number, default: 1 },
  level: { type: String, default: 'normal' }, // normal | warn | danger
  barMax: { type: Number, default: null }, // null = 动态（60s 峰值取整）
  progress: { type: Number, default: null }, // 0-1；设置后条位显示进度（预填充），刻度 0/50/100%
  spark: { type: Array, default: () => [] }, // [[ts, value], ...] 60s
  sub: { type: String, default: '' },
  badge: { type: String, default: '' },
  foot: { type: String, default: '' }, // 底行前缀；后接 60s 峰/谷/均
  fmt: { type: Function, default: null }, // 大数字格式化（缺省 toFixed(digits)）
  fmtCompact: { type: Function, default: null }, // 刻度/峰谷均格式化（缺省整数）
  qualifiers: { type: Array, default: () => [] }, // hero 速度限定词 chips
  heatColor: { type: String, default: '' }, // heat ramp 颜色（空=普通文本色）
  barTone: { type: String, default: 'ramp' }, // ramp=绿→红阈值渐变；solid=单色（速度类指标）
  now: { type: Number, default: 0 } // 当前时间戳（秒），用于 hover 读数的 age
})

const animated = useCountUp(computed(() => (typeof props.value === 'number' ? props.value : 0)))
const text = computed(() => {
  if (props.value === null || props.value === undefined) return '—'
  const n = Number(animated.value)
  if (!Number.isFinite(n)) return '—'
  return props.fmt ? props.fmt(n) : n.toFixed(props.digits)
})

const levelClass = computed(() => (props.level === 'danger' ? 'lv-danger' : props.level === 'warn' ? 'lv-warn' : ''))
const numStyle = computed(() => (props.heatColor ? { color: props.heatColor } : null))
const hasProgress = computed(() => props.progress !== null && props.progress !== undefined)
const barClass = computed(() => {
  if (hasProgress.value) return 'green'
  // speed-style metrics: high is not bad → single solid accent, no green→red ramp
  if (props.barTone === 'solid') return 'solid'
  return props.level === 'danger' ? 'danger' : props.level === 'warn' ? 'warn' : ''
})

const barMaxVal = computed(() => {
  if (props.barMax) return props.barMax
  const vals = (props.spark || []).map((p) => p[1]).filter((v) => v !== null && v !== undefined)
  if (typeof props.value === 'number') vals.push(props.value)
  if (!vals.length) return 10
  return niceMax(Math.max(...vals) * 1.1)
})
const barPct = computed(() => {
  if (hasProgress.value) return Math.min(100, Math.max(0, props.progress * 100))
  if (props.value === null || props.value === undefined) return 0
  return Math.min(100, (props.value / barMaxVal.value) * 100)
})
const scaleDigits = computed(() => (barMaxVal.value < 10 ? 1 : 0))
const midText = computed(() => {
  if (hasProgress.value) return '50'
  return props.fmtCompact ? props.fmtCompact(barMaxVal.value / 2) : fmtNum(barMaxVal.value / 2, scaleDigits.value)
})
const maxText = computed(() => {
  if (hasProgress.value) return '100%'
  return props.fmtCompact ? props.fmtCompact(barMaxVal.value) : fmtNum(barMaxVal.value, scaleDigits.value)
})

const sparkW = 150
const sparkH = 20
const sparkEl = ref(null)
const hoverIndex = ref(null)
// Tail-only memo (design D10/D-3): the spark path is only recomputed when the
// newest sample timestamp changes; repeated pushes without a new sample reuse
// the cached array identity, so the computed path stays stable.
const sparkMemo = createSparkMemo(60)
const sparkPoints = computed(() => {
  const pts = props.spark
  if (!Array.isArray(pts) || !pts.length) return []
  const ts = pts.map((p) => p[0])
  const values = pts.map((p) => p[1])
  return sparkMemo({ ts, values })
})
const sparkD = computed(() => sparkPath(sparkPoints.value, sparkW, sparkH))
const sparkAria = computed(() => {
  const pts = props.spark
  if (!Array.isArray(pts) || !pts.length) return ''
  return sparkSummary(
    { ts: pts.map((p) => p[0]), values: pts.map((p) => p[1]) },
    { title: props.title, unit: props.unit, decimals: props.digits }
  )
})
function onSparkMove(evt) {
  const pts = props.spark || []
  if (!pts.length) return
  const el = evt.currentTarget
  const rect = el && el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, width: 0 }
  let ratio = 0
  if (rect.width > 0) {
    ratio = (evt.clientX - rect.left) / rect.width
  } else if (typeof evt.offsetX === 'number' && typeof el.clientWidth === 'number' && el.clientWidth > 0) {
    ratio = evt.offsetX / el.clientWidth
  }
  const idx = nearestPointIndex(pts, ratio)
  hoverIndex.value = idx >= 0 ? idx : null
}
function onSparkLeave() {
  hoverIndex.value = null
}
const hoverReadout = computed(() => {
  if (hoverIndex.value === null) return ''
  const pts = props.spark || []
  const p = pts[hoverIndex.value]
  if (!p) return ''
  const val = p[1]
  const valText = props.fmtCompact ? props.fmtCompact(val) : fmtNum(val, 1)
  const age = props.now && p[0] ? Math.max(0, props.now - p[0]) : null
  const ageText = age === null ? '' : formatAge(age, t)
  return ageText ? `${valText} · ${ageText}` : valText
})
const sparkColor = computed(() => {
  const t = chartTheme()
  if (props.value === null || props.value === undefined) return t.faint
  if (props.level === 'danger') return t.red
  if (props.level === 'warn') return t.amber
  return t.cyan
})

const statsText = computed(() => {
  const vals = (props.spark || []).map((p) => p[1]).filter((v) => v !== null && v !== undefined)
  if (!vals.length) return ''
  const max = Math.max(...vals)
  const min = Math.min(...vals)
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length
  if (max === 0) return '' // 全零窗口（如解码期 prompt）无统计意义
  const f = props.fmtCompact || ((v) => v.toFixed(0))
  return `${t('barCard.60s_stats')} ${f(max)} · ${t('barCard.peak')} ${f(min)} · ${t('barCard.avg')} ${f(avg)}`
})
const footText = computed(() => {
  const prefix = props.foot ? props.foot + ' · ' : ''
  return prefix + statsText.value
})
</script>

<style scoped>
.barcard {
  padding: 14px 18px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--card-bg) 88%, transparent), var(--card-bg) 72%);
}
.barcard-head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.barcard-title {
  font-size: 10px;
  font-weight: 400;
  color: var(--text-faint);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  flex: none;
}
.barcard-sub {
  font-size: 10px;
  color: var(--text-faint);
  margin-left: auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0.88;
}
.barcard-value { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
.barcard-qualifiers { display: flex; flex-wrap: wrap; gap: 4px; margin-top: -4px; }
.qual {
  font-size: 9px;
  color: var(--text-faint);
  border: 1px solid var(--hairline, var(--card-border));
  border-radius: 8px;
  padding: 0 6px;
  line-height: 1.5;
  white-space: nowrap;
}
.num {
  font-size: clamp(32px, 2.7vw, 54px);
  font-weight: 600;
  color: var(--text);
  line-height: 1;
  letter-spacing: -0.045em;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lv-danger .num { text-shadow: 0 0 12px color-mix(in srgb, var(--red) 30%, transparent); }
.lv-warn .num { text-shadow: 0 0 12px color-mix(in srgb, var(--amber) 26%, transparent); }
.unit { color: var(--text-faint); font-size: 11px; flex: none; }
.barcard-scale {
  display: flex;
  justify-content: space-between;
  font-size: 9px;
  color: var(--text-faint);
  margin-top: -6px;
}
.barcard-spark { width: 100%; height: 22px; margin-top: auto; cursor: crosshair; opacity: 0.9; }
/* one stable readout line: hover replaces the stats text in place, so the
   card height never changes and the spark can't jump out from under the
   pointer */
.barcard-readout {
  font-size: 10px;
  color: var(--text-faint);
  text-align: center;
  min-height: 13px;
  line-height: 13px;
  margin-top: -2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.barcard-readout.hover { color: var(--accent, var(--cyan)); }
.bar > i.solid { background: var(--accent, var(--cyan)); }
</style>
