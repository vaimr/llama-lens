<template>
  <header class="topbar">
    <router-link to="/" class="back">← {{ t('topBar.back') }}</router-link>
    <div class="host-info">
      <StatusIndicator :state="statusState" :size="14" :label="statusLabel" />
      <span class="hostname">{{ hostName }}</span>
      <span v-if="modelName" class="model mono dim" :title="modelTitle">· {{ modelName }}</span>
    </div>

    <div v-if="stats" class="stats">
      <span class="stat" :class="genLevel" :title="genTip">
        <span class="k">{{ t('topBar.speed') }}</span><span class="v mono">{{ genText }}</span>
      </span>
      <span class="stat" :class="prefillLevel" :title="prefillTip">
        <span class="k">{{ t('topBar.prefill') }}</span><span class="v mono">{{ prefillText }}</span>
      </span>
      <span class="stat" :class="ctxLevel" :title="ctxTip">
        <span class="k">{{ t('topBar.context') }}</span><span class="v mono">{{ ctxText }}</span>
      </span>
      <span v-for="g in gpuChips" :key="g.idx" class="stat" :class="g.level" :title="`${t('charts.gpu_n', { n: g.idx })} ${t('topBar.util_temp_power_mem')}`">
        <span class="k">GPU{{ g.idx }}</span><span class="v mono">{{ g.text }}</span>
      </span>
      <span class="stat" :class="memLevel" :title="memTip">
        <span class="k">{{ t('topBar.memory') }}</span><span class="v mono">{{ memText }}</span>
      </span>
      <span class="stat" :class="cpuLevel" :title="t('topBar.cpu_util')">
        <span class="k">{{ t('hostDetail.cpu') }}</span><span class="v mono">{{ cpuText }}</span>
      </span>
    </div>

    <div class="right">
      <span v-if="mode !== 'paused'" class="freshness" :data-freshness="freshnessState" :title="ageText">
        <span class="fresh-badge" :class="'fresh-' + freshnessState">{{ freshnessText }}</span>
        <span v-if="ageSec !== null" class="fresh-age mono">{{ ageText }}</span>
      </span>
      <span v-if="gpuTemp !== null" class="temp-badge" :class="tempLevel" :title="`${formatNumber(gpuTemp, { maximumFractionDigits: 0 })}°C`">
        <svg class="thermo" viewBox="0 0 16 24" width="14" height="22" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="5" y="1" width="6" height="16" rx="3"/>
          <circle cx="8" cy="20" r="3.5"/>
          <line x1="8" y1="7" x2="11" y2="7"/>
          <line x1="8" y1="10" x2="11" y2="10"/>
          <line x1="8" y1="13" x2="11" y2="13"/>
        </svg>
        <span class="tv">{{ formatNumber(gpuTemp, { maximumFractionDigits: 0 }) }}°</span>
      </span>
      <LanguageSwitcher />
      <ThemeSwitcher />
      <span v-if="backendLabel" class="badge dim small">{{ backendLabel }}</span>
      <span v-if="!llamaOnline" class="badge danger">{{ t(offlineLabelKey) }}</span>
      <span v-else-if="!sshOk" class="badge warn">{{ t('topBar.ssh_disconnected') }}</span>
      <span v-else class="badge ok">{{ t('topBar.online') }}</span>
      <LiveClock />

      <span class="mode-indicator" :class="modeDotClass" :title="t('topBar.data_channel')"></span>
      <select :value="mode" class="mode-select mono" :aria-label="t('topBar.data_channel')" @change="onModeChange">
        <option value="ws">{{ t('topBar.realtime') }}</option>
        <option value="1s">1s</option>
        <option value="2s">2s</option>
        <option value="5s">5s</option>
        <option value="paused">{{ t('topBar.paused') }}</option>
      </select>
      <span v-if="degraded" class="badge warn small">{{ t('topBar.ws_disconnected') }}</span>
      <button v-if="error" type="button" class="topbar-retry" @click="$emit('retry')">{{ t('ui.retry') }}</button>
    </div>
  </header>
</template>

<script setup>
import { computed, watch, ref, onMounted, onBeforeUnmount } from 'vue'
import { fmtTokens, fmtGB, alertLevel, asNum } from '../utils'
import { formatNumber } from '../format'
import LiveClock from './LiveClock.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import ThemeSwitcher from './ThemeSwitcher.vue'
import StatusIndicator from './StatusIndicator.vue'
import { t } from '../i18n'

const props = defineProps({
  hostName: { type: String, default: '' },
  modelName: { type: String, default: '' },
  modelTitle: { type: String, default: '' },
  backendType: { type: String, default: '' },
  llamaOnline: { type: Boolean, default: false },
  sshOk: { type: Boolean, default: false },
  stats: { type: Object, default: null },
  gpuTemp: { type: Number, default: null },
  mode: { type: String, default: 'ws' },
  degraded: { type: Boolean, default: false },
  connected: { type: Boolean, default: false },
  transport: { type: String, default: 'ws' },
  pollIntervalMs: { type: Number, default: 0 },
  lastUpdated: { type: Number, default: null },
  stale: { type: Boolean, default: false },
  status: { type: String, default: '' },
  error: { type: String, default: null }
})
const emit = defineEmits(['update:mode', 'retry'])

const st = computed(() => props.stats || {})
const alerts = computed(() => st.value.alerts || [])
const num = asNum

// backend_type 是快照新增的可选字段（"llamacpp" | "basalt" | "gufo"）；缺失时不渲染徽章
const backendLabel = computed(() => {
  if (props.backendType === 'basalt') return t('backend.basalt')
  if (props.backendType === 'gufo') return t('backend.gufo')
  if (props.backendType === 'llamacpp') return t('backend.llamacpp')
  return ''
})

// --- Generation speed (gen only, no fallback) ---
const fmtRate = (v) => formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

const genText = computed(() => {
  const s = st.value
  if (!s.online) return '—'
  const g = num(s.gen)
  return g === null || g <= 0 ? '—' : `${fmtRate(g)} ${t('units.t_s')}`
})
// offline 文案按引擎命名（gufo 主机显示 "gufo offline"；llama.cpp/basalt 不变）
const offlineLabelKey = computed(() =>
  props.backendType === 'gufo' ? 'topBar.gufo_offline' : 'topBar.llama_offline')
const genTip = computed(() => {
  const s = st.value
  if (!s.online) return t(offlineLabelKey.value)
  return `${t('topBar.speed')} ${fmtRate(num(s.gen) || 0)} ${t('units.t_s')} · ${t('topBar.prefill')} ${fmtRate(num(s.prompt) || 0)} ${t('units.t_s')} · ${t('topBar.source')} ${s.speedSource || '—'}`
})
const genLevel = computed(() => (st.value.online ? 'normal' : 'off'))

// --- Prefill speed with last-non-zero hold ---
const prefillLast = ref(null)
const prefillNeverMeasured = ref(true)

watch(() => st.value.prompt, (val) => {
  const p = num(val)
  if (p !== null && p > 0) {
    prefillLast.value = p
    prefillNeverMeasured.value = false
  }
})

const prefillText = computed(() => {
  const s = st.value
  if (!s.online) return '—'
  if (prefillNeverMeasured.value) return '—'
  const v = prefillLast.value
  return v === null || v <= 0 ? '—' : `${fmtRate(v)} ${t('units.t_s')}`
})
const prefillTip = computed(() => t('topBar.prefill_tip'))
const prefillLevel = computed(() => {
  if (!st.value.online) return 'off'
  const v = prefillLast.value
  return v === null || v <= 0 ? 'off' : 'normal'
})

// --- Context ---
const ctxText = computed(() => {
  const s = st.value
  const r = num(s.ctxRemain)
  return r === null ? '—' : `${fmtTokens(r)}/${fmtTokens(s.ctxTotal)}`
})
const ctxTip = computed(() => {
  const s = st.value
  const r = num(s.ctxRemain)
  if (r === null) return t('topBar.wait_task_end')
  return `${t('topBar.remaining')} ${fmtTokens(r)} · ${t('topBar.used')} ${fmtTokens(s.ctxUsed)} (${num(s.ctxPct) === null ? '—' : formatNumber(s.ctxPct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%)`
})
const ctxLevel = computed(() => (num(st.value.ctxRemain) === null ? 'off' : alertLevel(alerts.value, 'ctx')))

// --- GPU chips ---
const gpuChips = computed(() =>
  (st.value.gpus || []).map((g) => ({
    idx: g.idx,
    level: alertLevel(alerts.value, `gpu${g.idx}.`),
    text: [
      num(g.util) === null ? '—' : `${formatNumber(g.util, { maximumFractionDigits: 0 })}%`,
      num(g.temp) === null ? '—' : `${formatNumber(g.temp, { maximumFractionDigits: 0 })}°`,
      num(g.power) === null ? '—' : `${formatNumber(g.power, { maximumFractionDigits: 0 })}W`,
      num(g.memUsed) === null || !g.memTotal ? '—' : `${formatNumber(g.memUsed / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/${formatNumber(g.memTotal / 1024, { maximumFractionDigits: 0 })}G`
    ].join(' ')
  }))
)

// --- Memory ---
const memText = computed(() => {
  const s = st.value
  const u = num(s.memUsed)
  return u === null || !s.memTotal ? '—' : `${formatNumber(u / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/${formatNumber(s.memTotal / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}G`
})
const memTip = computed(() => {
  const s = st.value
  const u = num(s.memUsed)
  return u === null || !s.memTotal ? t('topBar.no_data_ssh') : `${t('topBar.mem_used')} ${fmtGB(u)} / ${t('topBar.total')} ${fmtGB(s.memTotal)}`
})
const memLevel = computed(() => (num(st.value.memUsed) === null ? 'off' : alertLevel(alerts.value, 'mem')))

// --- CPU ---
const cpuText = computed(() => {
  const v = num(st.value.cpu)
  return v === null ? '—' : `${formatNumber(v, { maximumFractionDigits: 0 })}%`
})
const cpuLevel = computed(() => (num(st.value.cpu) === null ? 'off' : alertLevel(alerts.value, 'cpu')))

// --- Temperature badge ---
const tempLevel = computed(() => {
  const t = props.gpuTemp
  if (t === null) return ''
  if (t >= 90) return 'danger'
  if (t >= 75) return 'warn'
  return ''
})

// --- Status indicator ---
const statusState = computed(() => {
  if (props.llamaOnline && props.sshOk) return 'online'
  if (props.sshOk) return 'warning'
  return 'offline'
})
const statusLabel = computed(() => t('status.' + statusState.value))

// --- Freshness ---
const nowTick = ref(Date.now())
let tickTimer = null
onMounted(() => {
  tickTimer = setInterval(() => { nowTick.value = Date.now() }, 1000)
})
onBeforeUnmount(() => {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null }
})
const freshnessState = computed(() => {
  if (props.stale) return 'stale'
  if (props.connected && (props.transport === 'ws' || !props.transport)) return 'live'
  return 'polling'
})
const intervalText = computed(() => {
  const ms = props.pollIntervalMs || 0
  if (!ms) return '—'
  return ms >= 1000 ? `${Math.round(ms / 1000)}s` : `${ms}ms`
})
const freshnessText = computed(() => {
  if (freshnessState.value === 'live') return t('freshness.live')
  if (freshnessState.value === 'stale') return t('freshness.stale')
  if (props.pollIntervalMs > 0) return t('freshness.polling_interval', { interval: intervalText.value })
  return t('freshness.polling')
})
const ageSec = computed(() => {
  if (!props.lastUpdated) return null
  return Math.max(0, Math.floor((nowTick.value - props.lastUpdated) / 1000))
})
const ageText = computed(() => {
  if (ageSec.value === null) return t('freshness.never')
  return t('freshness.updated_ago', { age: ageSec.value })
})
const modeDotClass = computed(() => {
  if (props.mode === 'paused') return 'gray'
  if (props.mode === 'ws') return props.connected ? 'green' : 'amber'
  return 'amber'
})

function onModeChange(e) {
  emit('update:mode', e.target.value)
}
</script>

<style scoped>
.topbar {
  height: 56px;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 0 24px;
  border-bottom: 1px solid var(--header-border);
  background: var(--header-bg);
  backdrop-filter: blur(var(--blur, 12px));
  position: sticky;
  top: var(--chrome-top, 0px);
  z-index: 20;
}
.back { color: var(--text-dim); font-size: 13px; flex: none; }
.back:hover { color: var(--cyan); text-decoration: none; }
.host-info { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 0 1 auto; }
.hostname { font-size: 15px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.model { color: var(--text-dim); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stats { display: flex; align-items: center; gap: 6px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
@media (max-width: 1360px) {
  .topbar { height: auto; min-height: 56px; flex-wrap: wrap; padding: 6px 16px; row-gap: 4px; gap: 10px; }
  .host-info { flex: 1 1 120px; }
  .stats { order: 3; flex: 1 1 100%; overflow-x: auto; padding-bottom: 2px; }
  .mode-indicator { display: none; }
  .fresh-age { display: none; }
}
@media (max-width: 720px) {
  /* 窄屏：隐藏次要项，状态指示/语言/主题/模式选择保留 */
  .topbar { gap: 6px; padding: 6px 10px; }
  .host-info { flex: 1 1 0; min-width: 0; gap: 6px; }
  .stats { display: none; }
  .model { display: none; }
  .hostname { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .back { font-size: 12px; }
  .right { gap: 4px; margin-left: 0; flex: none; }
  .right .temp-badge, .right .badge, .right :deep(.live-clock), .right .freshness { display: none; }
  .right :deep(select) { max-width: 92px; }
  .mode-select { padding: 3px 5px; font-size: 11px; }
}
.stats::-webkit-scrollbar { display: none; }
.stat {
  flex: none;
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 9px;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: var(--surface-raised);
  white-space: nowrap;
}
.stat .k { font-size: 10px; color: var(--text-dim); font-weight: 500; }
.stat .v { font-size: 12px; color: var(--text); font-weight: 600; }
.stat.warn .v { color: var(--amber); }
.stat.danger .v { color: var(--red); }
.stat.off .v { color: var(--text-faint); }
.right { margin-left: auto; display: flex; align-items: center; gap: 12px; }
.freshness { display: inline-flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
.fresh-badge {
  padding: 2px 8px; border-radius: 10px; font-size: 11px; border: 1px solid transparent; white-space: nowrap;
}
.fresh-badge.fresh-live { color: var(--green); border-color: var(--badge-ok-border); background: var(--badge-ok-bg); }
.fresh-badge.fresh-polling { color: var(--amber); border-color: var(--badge-warn-border); background: var(--badge-warn-bg); }
.fresh-badge.fresh-stale { color: var(--text-dim); border-color: var(--badge-dim-border); background: var(--badge-dim-bg); }
.fresh-age { font-size: 10px; color: var(--text-faint); white-space: nowrap; }
.topbar-retry {
  background: var(--accent-soft, transparent);
  color: var(--accent, var(--cyan));
  border: 1px solid var(--accent-border, var(--card-border));
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 11px;
  cursor: pointer;
}
.temp-badge {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px; border-radius: 12px;
  background: var(--surface-raised);
  border: 1px solid var(--card-border);
  font-size: 12px; color: var(--cyan);
}
.temp-badge.warn { color: var(--amber); }
.temp-badge.danger { color: var(--red); }
.thermo { opacity: 0.8; }
.tv { font-weight: 600; }
.mode-indicator { width: 8px; height: 8px; border-radius: 50%; }
.mode-indicator.green { background: var(--green); box-shadow: 0 0 6px var(--green); }
.mode-indicator.amber { background: var(--amber); box-shadow: 0 0 6px var(--amber); }
.mode-indicator.gray { background: var(--text-faint); }
.mode-select {
  background: var(--surface-raised);
  color: var(--text);
  border: 1px solid var(--card-border);
  border-radius: 6px;
  font-size: 12px;
  padding: 4px 8px;
  outline: none;
  cursor: pointer;
}
.mode-select:hover { border-color: var(--card-border-hover); }
</style>
