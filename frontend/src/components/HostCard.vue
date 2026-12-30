<template>
  <router-link
    :to="`/host/${host.id}`"
    class="host-card glass glass-hover"
    :class="[cardClass, { 'card-degraded': degraded }]"
    :data-density="density"
    :data-source="dataSource"
    :data-degraded="degraded ? 'true' : 'false'"
  >
    <div class="top">
      <StatusIndicator :state="indicatorState" :size="12" />
      <span class="hostname">{{ host.name }}</span>
      <span v-if="backendLabel" class="badge dim small backend-badge">{{ backendLabel }}</span>
      <span class="badge dim small source-badge" :title="t('source.label')">{{ sourceLabel }}</span>
      <span v-if="degraded" class="badge warn small degraded-badge">{{ t('source.degraded') }}</span>
      <span class="hid mono faint">{{ host.id }}</span>
      <span class="badge small freshness-badge" :class="freshnessBadgeClass" :data-freshness="freshness">{{ freshnessText }}</span>
      <span class="top-right">
        <span v-if="host.alerts_count > 0" class="alert-badge mono">{{ host.alerts_count }}</span>
        <button
          type="button"
          class="density-toggle"
          :aria-expanded="density === 'expanded'"
          :aria-label="densityToggleLabel"
          :title="densityToggleLabel"
          @click.stop.prevent="toggleDensity"
        >
          <span class="density-icon" aria-hidden="true">{{ density === 'compact' ? '▾' : '▴' }}</span>
        </button>
      </span>
    </div>

    <div class="model">
      <span class="model-name" :class="{ muted: !host.online }">{{ host.model_name || t('hostCard.no_model') }}</span>
      <span v-if="host.n_params" class="model-params mono dim">{{ fmtParams(host.n_params) }} {{ t('hostCard.params_suffix') }}</span>
    </div>

    <div class="speed" :class="{ muted: !host.online }">
      <div class="speed-body">
        <div class="speed-num">
          <span class="mono big" :class="speedLevel">{{ speedText }}</span>
          <span class="unit">{{ t('units.tok_s') }}</span>
        </div>
        <div v-if="isExpanded && host.prompt_speed_tps !== undefined" class="prefill">
          <span class="prefill-label">{{ t('hostCard.prefill') }}</span>
          <span class="mono">{{ prefillText }}</span>
          <span class="unit">{{ t('units.t_s') }}</span>
        </div>
      </div>
      <svg v-if="isExpanded && sparkD" class="spark" :viewBox="`0 0 ${sparkW} ${sparkH}`" preserveAspectRatio="none">
        <path :d="sparkD" fill="none" :stroke="sparkColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
      </svg>
    </div>

    <div class="gpus">
      <div v-for="g in host.gpus" :key="g.index" class="gpu-row">
        <span class="gpu-label mono">GPU{{ g.index }}</span>
        <div class="bar"><i :class="barCls('gpu_util', g.util_pct)" :style="{ width: (g.util_pct || 0) + '%' }"></i></div>
        <span class="gpu-val mono" :class="valCls('gpu_util', g.util_pct)">{{ g.util_pct === null ? '—' : Math.round(g.util_pct) + '%' }}</span>
        <span v-if="isExpanded" class="gpu-mem mono faint" :class="valCls('gpu_mem', g.mem_pct)">{{ g.mem_pct === null ? '' : t('hostCard.vram') + ' ' + Math.round(g.mem_pct) + '%' }}</span>
      </div>
      <div v-if="!host.gpus.length" class="faint small">{{ t('hostCard.no_gpu_data') }}</div>
    </div>

    <div v-if="isExpanded" class="bottom mono">
      <span>{{ t('hostCard.cpu') }} <b :class="valCls('cpu', host.cpu_pct)">{{ host.cpu_pct === null ? '—' : Math.round(host.cpu_pct) + '%' }}</b></span>
      <span>{{ t('hostCard.mem') }} <b :class="valCls('mem', host.mem_pct)">{{ host.mem_pct === null ? '—' : Math.round(host.mem_pct) + '%' }}</b></span>
      <span v-if="!host.ssh_ok" class="lv-warn">{{ t('hostCard.ssh_disconnected') }}</span>
      <span v-if="!host.online" class="lv-danger">{{ t(host.backend_type === 'gufo' ? 'hostCard.gufo_offline' : 'hostCard.llama_offline') }}</span>
    </div>
  </router-link>
</template>

<script setup>
import { computed, ref } from 'vue'
import {
  fmtParams,
  sparkPath,
  useCountUp,
  alertLevel,
  metricLevel,
  levelClassFor,
  textClassFor,
  FALLBACK_THRESHOLDS,
  FALLBACK_INVERTED
} from '../utils'
import { formatNumber } from '../format'
import { t } from '../i18n'
import StatusIndicator from './StatusIndicator.vue'

const DENSITY_KEY = 'llamalens.portal.density'

const props = defineProps({
  host: { type: Object, required: true },
  // Freshness/transport inputs (portal stream); all optional with safe defaults.
  connected: { type: Boolean, default: true },
  transport: { type: String, default: '' },
  pollIntervalMs: { type: Number, default: 0 },
  stale: { type: Boolean, default: false }
})

// ---------------- density (design D5) ----------------
// Safe matchMedia probe: absent in non-browser envs (jsdom default) or blocked.
function isMobileWidth() {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return !!window.matchMedia('(max-width: 768px)').matches
  } catch (e) {
    return false
  }
}

function readStoredDensity() {
  try {
    const stored = localStorage.getItem(DENSITY_KEY)
    if (stored === 'compact' || stored === 'expanded') return stored
  } catch (e) { /* privacy mode */ }
  return null
}

function loadDensity() {
  const stored = readStoredDensity()
  if (stored) return stored
  if (isMobileWidth()) return 'compact' // mobile-width default (design D5)
  return 'compact' // compact is the default everywhere
}

const density = ref(loadDensity())
const isExpanded = computed(() => density.value === 'expanded')
const densityToggleLabel = computed(() => (isExpanded.value ? t('density.collapse') : t('density.expand')))

function toggleDensity() {
  density.value = isExpanded.value ? 'compact' : 'expanded'
  try {
    localStorage.setItem(DENSITY_KEY, density.value)
  } catch (e) { /* privacy mode */ }
}

// ---------------- status indicator (task 4.1) ----------------
const indicatorState = computed(() => {
  if (props.host.online) return 'online'
  if (props.host.ssh_ok) return 'warning'
  return 'offline'
})

// ---------------- data source + freshness (task 10.1) ----------------
const sshOk = computed(() => !!props.host.ssh_ok)
const httpOk = computed(() => !!props.host.online)
const dataSource = computed(() => {
  if (sshOk.value && httpOk.value) return 'ssh+http'
  if (sshOk.value) return 'ssh'
  if (httpOk.value) return 'http'
  return 'none'
})
const sourceLabel = computed(() => {
  if (dataSource.value === 'ssh+http') return t('source.both')
  if (dataSource.value === 'ssh') return t('source.ssh')
  if (dataSource.value === 'http') return t('source.http')
  return t('ui.unavailable')
})
// Degraded whenever either acquisition path is unavailable (both-down too).
const degraded = computed(() => !(sshOk.value && httpOk.value))

const freshness = computed(() => {
  if (props.stale) return 'stale'
  const tp = String(props.transport || '').toLowerCase()
  if (!props.connected || tp === 'polling') return 'polling'
  return 'live'
})
const intervalText = computed(() => `${Math.round((Number(props.pollIntervalMs) || 0) / 1000)}s`)
const freshnessText = computed(() => {
  if (freshness.value === 'stale') return t('source.stale')
  if (freshness.value === 'polling') return t('source.polling', { interval: intervalText.value })
  return t('source.live')
})
const freshnessBadgeClass = computed(() => {
  if (freshness.value === 'polling') return 'warn'
  if (freshness.value === 'stale') return 'dim'
  return 'ok'
})

// ---------------- speed / prefill ----------------
const speed = useCountUp(computed(() => (props.host.online ? props.host.gen_speed_tps || 0 : 0)))
const speedText = computed(() => {
  const v = speed.value
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—'
  return formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
})

const prefillText = computed(() => {
  if (!props.host.online) return '—'
  const v = props.host.prompt_speed_tps
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—'
  return formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
})

const sparkW = 130
const sparkH = 30
const sparkD = computed(() => sparkPath(props.host.speed_spark || [], sparkW, sparkH))
const sparkColor = computed(() => (props.host.online ? 'var(--cyan)' : 'var(--text-faint)'))

const cardLevel = computed(() => alertLevel(props.host.alerts, ''))
const cardClass = computed(() => (cardLevel.value === 'danger' ? 'card-danger' : cardLevel.value === 'warn' ? 'card-warn' : ''))
const speedLevel = computed(() => (props.host.online ? '' : 'muted'))

// backend_type 是后端新增的可选字段（"llamacpp" | "basalt" | "gufo"）；旧 payload 无此键时不渲染徽章
const backendLabel = computed(() => {
  const b = props.host.backend_type
  if (b === 'basalt') return t('backend.basalt')
  if (b === 'gufo') return t('backend.gufo')
  if (b === 'llamacpp') return t('backend.llamacpp')
  return ''
})

// ---------------- thresholds (task 10.3) ----------------
// Resolved per-host thresholds come from the portal summary; fall back to the
// shared defaults when an old payload lacks them. No hardcoded 80/90 here.
const thresholds = computed(() => (props.host && props.host.thresholds) || FALLBACK_THRESHOLDS)
const invertedMetrics = computed(() => (props.host && props.host.inverted_metrics) || FALLBACK_INVERTED)

function levelFor(key, v) {
  return metricLevel(v, key, thresholds.value, invertedMetrics.value)
}
function barCls(key, v) {
  return levelClassFor(levelFor(key, v))
}
function valCls(key, v) {
  return textClassFor(levelFor(key, v))
}
</script>

<style scoped>
.host-card {
  display: block;
  padding: 16px 18px;
  color: var(--text);
  text-decoration: none;
  position: relative;
}
.host-card:hover { text-decoration: none; }
.host-card.card-degraded { border-color: color-mix(in srgb, var(--amber) 35%, transparent); }
.top { display: flex; align-items: center; gap: 8px; row-gap: 6px; margin-bottom: 10px; flex-wrap: wrap; }
.hostname { font-size: 15px; font-weight: 600; }
.hid { font-size: 11px; }
.backend-badge { flex: none; }
.source-badge, .degraded-badge, .freshness-badge { flex: none; }
.top-right { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.alert-badge {
  background: var(--red);
  color: var(--on-solid);
  font-size: 11px;
  font-weight: 700;
  min-width: 18px;
  height: 18px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  box-shadow: 0 0 10px color-mix(in srgb, var(--red) 60%, transparent);
}
.density-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: color-mix(in srgb, var(--card-bg) 55%, transparent);
  color: var(--text-dim);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background 0.15s;
}
.density-toggle:hover {
  color: var(--cyan);
  border-color: var(--card-border-hover);
  background: color-mix(in srgb, var(--cyan) 8%, transparent);
}
.density-toggle:focus-visible {
  outline: 2px solid var(--cyan);
  outline-offset: 1px;
}
.model { display: flex; align-items: baseline; gap: 8px; margin-bottom: 12px; min-height: 18px; }
.model-name { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.model-params { font-size: 11px; flex: none; }
.speed {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.speed-body { display: flex; flex-direction: column; gap: 2px; }
.speed-num { display: flex; align-items: baseline; gap: 6px; }
.big { font-size: 32px; font-weight: 700; color: var(--cyan); text-shadow: 0 0 14px color-mix(in srgb, var(--cyan) 45%, transparent); line-height: 1; }
.unit { color: var(--text-dim); font-size: 11px; }
.prefill { display: flex; align-items: baseline; gap: 4px; font-size: 11px; }
.prefill-label { color: var(--text-faint); font-weight: 500; }
.prefill .mono { color: var(--text-dim); font-variant-numeric: tabular-nums; }
/* .muted uses the global color-based rule (no opacity compounding). */
.spark { width: 130px; height: 30px; flex: none; }
.gpus { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.gpus:last-child { margin-bottom: 0; }
.gpu-row { display: flex; align-items: center; gap: 8px; }
.gpu-label { width: 38px; font-size: 11px; color: var(--text-dim); flex: none; }
.gpu-row .bar { flex: 1; }
.gpu-val { width: 38px; text-align: right; font-size: 12px; flex: none; }
.gpu-mem { width: 64px; text-align: right; font-size: 10px; flex: none; }
.bottom { display: flex; gap: 16px; font-size: 12px; color: var(--text-dim); }
.bottom b { color: var(--text); font-weight: 600; }
</style>