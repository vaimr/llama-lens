<template>
  <header class="brandbar">
    <div class="brand">
      <span class="logo">◉</span>
      <span class="name">{{ t('brand.name') }}</span>
      <span class="sub">{{ t('brand.sub') }}</span>
    </div>
    <div class="stats">
      <span class="stat">
        <span class="k">{{ t('brandBar.hosts') }}</span><span class="v mono">{{ hostsTotal }}</span>
      </span>
      <span class="stat">
        <span class="k">{{ t('brandBar.online') }}</span><span class="v mono lv-green">{{ onlineCount }}</span>
      </span>
      <span v-if="totalSpeed > 0" class="stat">
        <span class="k">{{ t('brandBar.speed') }}</span><span class="v mono lv-cyan">{{ speedText }}</span><span class="unit">{{ t('units.t_s') }}</span>
      </span>
      <span v-if="showPrefill" class="stat">
        <span class="k">{{ t('brandBar.prefill') }}</span><span class="v mono lv-amber">{{ prefillText }}</span><span class="unit">{{ t('units.t_s') }}</span>
      </span>
      <span class="freshness-wrap">
        <span class="conn" :class="'fresh-' + freshnessState" :data-freshness="freshnessState">{{ freshnessText }}</span>
        <span class="freshness-age mono" :data-freshness-age="ageSec === null ? '' : ageSec">{{ ageText }}</span>
      </span>
      <LanguageSwitcher />
      <ThemeSwitcher />
      <span class="clock-sep"></span>
      <LiveClock />
    </div>
  </header>
</template>

<script setup>
import { computed, watch, ref, onMounted, onBeforeUnmount } from 'vue'
import LiveClock from './LiveClock.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import ThemeSwitcher from './ThemeSwitcher.vue'
import { totalSpeed as globalSpeed } from '../speed'
import { t } from '../i18n'
import { formatNumber } from '../format'

const props = defineProps({
  hosts: { type: Array, default: () => [] },
  connected: { type: Boolean, default: false },
  transport: { type: String, default: 'ws' },
  pollIntervalMs: { type: Number, default: 0 },
  lastUpdated: { type: Number, default: null },
  stale: { type: Boolean, default: false }
})

const hostsTotal = computed(() => props.hosts.length)
const onlineCount = computed(() => props.hosts.filter((h) => h.online).length)
const totalSpeed = computed(() => props.hosts.reduce((s, h) => s + (h.gen_speed_tps || 0), 0))
const speedText = computed(() => formatNumber(totalSpeed.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))

// --- Prefill last-non-zero hold ---
const prefillMap = ref(new Map())

watch(() => props.hosts, (hosts) => {
  const map = new Map(prefillMap.value)
  const ids = new Set()
  for (const h of hosts) {
    ids.add(h.id)
    const ps = h.prompt_speed_tps
    if (ps !== null && ps !== undefined && ps > 0) {
      map.set(h.id, ps)
    } else if (!h.online) {
      map.delete(h.id)
    }
  }
  // hosts vanished from the payload entirely
  for (const k of map.keys()) if (!ids.has(k)) map.delete(k)
  prefillMap.value = map
}, { immediate: true })

const totalPrefill = computed(() => {
  let sum = 0
  for (const v of prefillMap.value.values()) {
    sum += v
  }
  return sum
})
const showPrefill = computed(() => prefillMap.value.size > 0 && totalPrefill.value > 0)
const prefillText = computed(() => formatNumber(totalPrefill.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))

// --- Freshness ---
const nowTick = ref(Date.now())
let tickTimer = null
onMounted(() => {
  tickTimer = setInterval(() => { nowTick.value = Date.now() }, 1000)
})
onBeforeUnmount(() => {
  if (tickTimer) clearInterval(tickTimer)
})

const freshnessState = computed(() => {
  if (props.stale) return 'stale'
  if (props.connected && props.transport === 'ws') return 'live'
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

// 门户级聚合速度同步到全局：浏览器标签页标题（App.vue）与
// Terminal 窗口标题栏（TerminalFrame.vue）据此展示，任意视图均可见
watch(totalSpeed, (v) => { globalSpeed.value = v }, { immediate: true })
</script>

<style scoped>
.brandbar {
  min-height: 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 24px;
  border-bottom: 1px solid var(--header-border);
  background: var(--header-bg);
  backdrop-filter: blur(var(--blur, 12px));
  position: sticky;
  top: var(--chrome-top, 0px);
  z-index: 20;
}
.brand { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.logo {
  color: var(--cyan);
  font-size: 20px;
  text-shadow: 0 0 12px var(--accent-border);
  align-self: center;
  flex: none;
}
.name {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 1px;
  background: linear-gradient(90deg, var(--cyan), var(--green));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  white-space: nowrap;
}
.sub { color: var(--text-faint); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stats { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; min-width: 0; }
.stat {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 3px 9px;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: var(--surface-raised);
  white-space: nowrap;
}
.stat .k { font-size: 10px; color: var(--text-dim); font-weight: 500; }
.stat .v { font-size: 12px; color: var(--text); font-weight: 600; }
.stat .unit { font-size: 10px; color: var(--text-faint); }
.lv-green { color: var(--green) !important; }
.lv-cyan { color: var(--cyan) !important; }
.lv-amber { color: var(--amber) !important; }
.freshness-wrap { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.conn { padding: 2px 8px; border-radius: 10px; font-size: 11px; border: 1px solid transparent; white-space: nowrap; }
.conn.fresh-live { color: var(--green); border-color: var(--badge-ok-border); background: var(--badge-ok-bg); }
.conn.fresh-polling { color: var(--amber); border-color: var(--badge-warn-border); background: var(--badge-warn-bg); }
.conn.fresh-stale { color: var(--text-dim); border-color: var(--badge-dim-border); background: var(--badge-dim-bg); }
.freshness-age { font-size: 10px; color: var(--text-faint); white-space: nowrap; }
.clock-sep { width: 1px; height: 16px; background: var(--border-subtle); }
@media (max-width: 900px) {
  .sub { display: none; }
}
@media (max-width: 768px) {
  .brandbar { flex-wrap: wrap; padding: 6px 10px; row-gap: 4px; }
  .brand { flex: none; }
  .name { font-size: 15px; }
  .stats { flex: 1 1 100%; justify-content: flex-start; gap: 4px; }
  .stat { padding: 2px 6px; }
  .freshness-age { display: none; }
  .clock-sep { display: none; }
}
@media (max-width: 420px) {
  .stat .k { display: none; }
}
</style>
