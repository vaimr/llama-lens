<template>
  <div class="gpu glass" :class="levelClass">
    <div class="gpu-head">
      <span class="gpu-name">
        <svg class="gpu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
          <rect x="6" y="6" width="12" height="12" rx="1.5" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="0.5" />
          <path d="M9 6V3M12 6V3M15 6V3M9 21v-3M12 21v-3M15 21v-3M6 9H3M6 12H3M6 15H3M21 9h-3M21 12h-3M21 15h-3" />
        </svg>
        GPU{{ gpu.index }} · {{ gpu.name || 'NVIDIA GPU' }}
      </span>
    </div>

    <div class="gpu-body">
      <div class="gauge-wrap">
        <svg class="gauge" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="42" fill="none" class="gauge-track" stroke-width="8" />
          <circle
            cx="50" cy="50" r="42" fill="none"
            :stroke="gaugeColor" stroke-width="8" stroke-linecap="round"
            :stroke-dasharray="dash"
            transform="rotate(-90 50 50)"
            style="transition: stroke-dasharray 0.3s ease; filter: drop-shadow(0 0 4px currentColor)"
          />
        </svg>
        <div class="gauge-center">
          <span class="mono val" :class="levelClass">{{ utilText }}</span>
          <span class="unit">{{ t('gpuPanel.utilization') }}</span>
        </div>
      </div>

      <div class="gpu-metrics">
        <div class="mem-block">
          <div class="mem-label mono small dim">
            {{ t('gpuPanel.vram') }} {{ fmtNum(gpu.mem_used_mb, 0) }} / {{ fmtNum(gpu.mem_total_mb, 0) }} MB
            <span :class="memLevelClass">{{ memPctText }}</span>
          </div>
          <div class="bar"><i :class="memBarClass" :style="{ width: memPctNum + '%' }"></i></div>
        </div>

        <div class="grid3">
          <div class="kv"><span class="k">{{ t('gpuPanel.temperature') }}</span><span class="v mono" :class="tempLevelClass">{{ tempText }}°C</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.vram_temp') }}</span><span class="v mono">{{ tempMemText }}<template v-if="tempMemText !== '—'">°C</template></span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.power') }}</span><span class="v mono">{{ powerText }} W</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.vram_util') }}</span><span class="v mono">{{ memUtilText }}</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.fan') }}</span><span class="v mono">{{ fanText }}</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.clock') }}</span><span class="v mono">{{ clockText }}</span></div>
          <div class="kv"><span class="k">PCIe</span><span class="v mono">gen{{ gpu.pcie_gen ?? '—' }} x{{ gpu.pcie_width ?? '—' }}</span></div>
          <div class="kv"><span class="k">P-State</span><span class="v mono">{{ gpu.pstate || '—' }}</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.throttle') }}</span><span class="v mono" :class="throttleClass">{{ throttleText }}</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.ecc') }}</span><span class="v mono" :class="eccClass">{{ eccText }}</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.cuda_version') }}</span><span class="v mono">{{ cudaText }}</span></div>
          <div class="kv"><span class="k">{{ t('gpuPanel.driver_version') }}</span><span class="v mono">{{ driverText }}</span></div>
        </div>

        <div v-if="apps.length" class="apps">
          <div class="apps-title small dim">{{ t('gpuPanel.occupied_processes') }}</div>
          <div v-for="a in apps" :key="a.pid" class="kv small mono">
            <span class="k">{{ a.name }}</span>
            <span class="v">{{ t('llamaProcess.pid') }} {{ a.pid }} · {{ fmtNum(a.mem_mb, 0) }} MB</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fmtNum, fmtPct, alertOf, asNum } from '../utils'
import { t } from '../i18n'

const props = defineProps({
  gpu: { type: Object, required: true },
  alerts: { type: Array, default: () => [] }
})

const idx = computed(() => props.gpu.index ?? 0)
const util = computed(() => props.gpu.util_pct ?? null)
const utilText = computed(() => (util.value === null ? '—' : fmtPct(util.value, 0)))

const CIRC = 2 * Math.PI * 42
const dash = computed(() => {
  const p = util.value === null ? 0 : Math.min(100, util.value)
  return `${(p / 100) * CIRC} ${CIRC}`
})
const gaugeColor = computed(() => {
  const p = util.value
  if (p === null) return 'var(--text-faint)'
  if (p >= 90) return 'var(--red)'
  if (p >= 80) return 'var(--amber)'
  return 'var(--cyan)'
})

const memTotal = computed(() => props.gpu.mem_total_mb || 0)
const memUsed = computed(() => props.gpu.mem_used_mb ?? 0)
const memPctNum = computed(() => (memTotal.value ? Math.min(100, (memUsed.value / memTotal.value) * 100) : 0))
const memPctText = computed(() => (memTotal.value ? fmtPct(memPctNum.value, 1) : '—'))
const memLevel = computed(() => {
  const p = memPctNum.value
  if (p >= 95) return 'danger'
  if (p >= 85) return 'warn'
  return 'normal'
})
const memLevelClass = computed(() => (memLevel.value === 'danger' ? 'lv-danger' : memLevel.value === 'warn' ? 'lv-warn' : 'lv-green'))
const memBarClass = computed(() => (memLevel.value === 'danger' ? 'danger' : memLevel.value === 'warn' ? 'warn' : 'green'))

const temp = computed(() => props.gpu.temp_c ?? null)
const tempText = computed(() => fmtNum(temp.value, 0))
const tempLevelClass = computed(() => {
  const t = temp.value
  if (t === null) return ''
  if (t >= 85) return 'lv-danger'
  if (t >= 75) return 'lv-warn'
  return ''
})

const powerText = computed(() => {
  const p = asNum(props.gpu.power_w)
  const lim = asNum(props.gpu.power_limit_w)
  if (p === null) return '—'
  return `${fmtNum(p, 1)}${lim !== null ? ' / ' + fmtNum(lim, 0) : ''}`
})
const fanText = computed(() => fmtPct(props.gpu.fan_pct, 0))
const clockText = computed(() => {
  const c = props.gpu.clock_mhz
  const mc = props.gpu.mem_clock_mhz
  if (!c && !mc) return '—'
  return `${fmtNum(c, 0)} / ${fmtNum(mc, 0)} MHz`
})

const memUtilText = computed(() => fmtPct(props.gpu.mem_util_pct, 0))
const tempMem = computed(() => props.gpu.temp_mem_c ?? null)
const tempMemText = computed(() => fmtNum(tempMem.value, 0))
const eccText = computed(() => {
  const c = props.gpu.ecc_corrected
  const u = props.gpu.ecc_uncorrected
  if (c === null || c === undefined || u === null || u === undefined) return '—'
  return `${fmtNum(c)} / ${fmtNum(u)}`
})
const eccClass = computed(() => ((props.gpu.ecc_uncorrected || 0) > 0 ? 'lv-danger' : ''))

// clocks_throttle_reasons.active 位掩码 → 中文短名（常见位）
const THROTTLE_BITS = [
  [0x1, t('gpuPanel.hw_throttle')], [0x2, t('gpuPanel.thermal_throttle')], [0x4, t('gpuPanel.power_cap')], [0x8, t('gpuPanel.thermal_throttle')],
  [0x10, t('gpuPanel.thermal_throttle')], [0x20, t('gpuPanel.power_brake')], [0x40, t('gpuPanel.thermal_throttle')], [0x80, 'SW Fast Switch'],
  [0x100, t('gpuPanel.thermal_power_brake')], [0x200, 'SW FLIP'], [0x400, 'HW FLIP'], [0x800, t('gpuPanel.thermal_power_brake')],
  [0x1000, t('gpuPanel.power_brake')]
]
const throttleNames = computed(() => {
  const t = props.gpu.throttle
  if (t === null || t === undefined) return null
  if (t === 0) return []
  const names = []
  for (const [bit, name] of THROTTLE_BITS) if (t & bit) names.push(name)
  return names
})
const throttleText = computed(() => {
  const names = throttleNames.value
  if (names === null) return '—'
  if (!names.length) return t('gpuPanel.normal')
  return [...new Set(names)].join('、')
})
const throttleClass = computed(() => {
  const names = throttleNames.value
  if (names === null) return ''
  return names.length ? 'lv-warn' : ''
})

const apps = computed(() => props.gpu.apps || [])

const cudaText = computed(() => props.gpu.cuda || '—')
const driverText = computed(() => props.gpu.driver || '—')

// 卡片级别：取该卡所有告警的最高级别
const cardLevel = computed(() => {
  let level = 'normal'
  for (const a of props.alerts || []) {
    if (!a.metric.startsWith(`gpu${idx.value}.`)) continue
    if (a.level === 'danger') return 'danger'
    if (a.level === 'warn') level = 'warn'
  }
  return level
})
const levelClass = computed(() => (cardLevel.value === 'danger' ? 'card-danger' : cardLevel.value === 'warn' ? 'card-warn' : ''))
</script>

<style scoped>
.gpu { padding: 12px 14px; }
.gpu-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.gpu-name { font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px; }
.gpu-icon { width: 18px; height: 18px; color: var(--cyan); filter: drop-shadow(0 0 4px color-mix(in srgb, var(--cyan) 50%, transparent)); flex: none; }
.gpu-body { display: flex; gap: 14px; align-items: center; }
.gauge-wrap { position: relative; width: 88px; height: 88px; flex: none; }
.gauge { width: 100%; height: 100%; }
.gauge-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.gauge-center .val { font-size: 18px; font-weight: 700; color: var(--text); }
.gauge-center .unit { font-size: 10px; color: var(--text-faint); }
.gpu-metrics { flex: 1; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.mem-label { display: flex; gap: 8px; margin-bottom: 4px; }
.mem-label span:last-child { margin-left: auto; font-weight: 700; }
.grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 14px; }
.grid3 .kv { min-width: 0; }
.grid3 .kv .v { overflow-wrap: anywhere; }
.grid3 .kv { padding: 1px 0; font-size: 11px; }
.grid3 .kv .k { min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 480px) {
  .grid3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.lv-green { color: var(--green); }
.gauge-track { stroke: var(--track-bg); }
.apps { border-top: 1px solid var(--hairline); padding-top: 6px; }
.apps-title { margin-bottom: 2px; }
</style>
