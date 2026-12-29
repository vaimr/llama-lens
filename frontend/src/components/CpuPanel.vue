<template>
  <div class="panel glass" :class="levelClass">
    <div class="panel-head">
      <span class="panel-title">CPU</span>
      <span class="mono dim small">{{ cpu.model || '—' }} · {{ cpu.cores || '—' }} {{ t('cpuPanel.cores') }}</span>
    </div>

    <div class="usage-row">
      <span class="mono big" :class="levelClass">{{ usageText }}</span>
      <div class="cores">
        <div v-for="(c, i) in perCore" :key="i" class="core" :title="`${t('cpuPanel.core_n', { n: i })}: ${c === null ? '—' : fmtPct(c, 1)}`">
          <div class="core-bar"><i :class="coreClass(c)" :style="{ height: (c === null ? 0 : c) + '%' }"></i></div>
          <span class="core-idx mono">{{ i }}</span>
        </div>
      </div>
    </div>

    <div class="kv-row">
      <div class="kv"><span class="k">{{ t('cpuPanel.load') }}</span><span class="v mono">{{ loadText }}</span></div>
      <div class="kv"><span class="k">{{ t('cpuPanel.clock_speed') }}</span><span class="v mono">{{ mhzText }}</span></div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { t } from '../i18n'
import { fmtNum, fmtPct } from '../utils'

const props = defineProps({
  cpu: { type: Object, default: () => ({}) },
  alerts: { type: Array, default: () => [] }
})

const usage = computed(() => props.cpu.usage_pct ?? null)
const usageText = computed(() => (usage.value === null ? '—' : fmtPct(usage.value, 1)))
const perCore = computed(() => props.cpu.per_core_pct || [])
const load = computed(() => props.cpu.load || [])
const loadText = computed(() => (load.value.length ? load.value.map((x) => fmtNum(x, 2)).join(' / ') : '—'))
const mhzText = computed(() => (props.cpu.mhz ? fmtNum(props.cpu.mhz, 0) + ' MHz' : '—'))

function coreClass(v) {
  if (v === null) return ''
  if (v >= 90) return 'danger'
  if (v >= 80) return 'warn'
  return ''
}

const level = computed(() => {
  const a = (props.alerts || []).find((x) => x.metric === 'cpu')
  return a ? a.level : 'normal'
})
const levelClass = computed(() => (level.value === 'danger' ? 'lv-danger' : level.value === 'warn' ? 'lv-warn' : ''))
</script>

<style scoped>
.panel { padding: 12px 16px; }
.panel-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.panel-title { font-size: 11px; color: var(--text-dim); letter-spacing: 1px; }
.usage-row { display: flex; align-items: flex-end; gap: 16px; margin-bottom: 8px; }
.big { font-size: 26px; font-weight: 700; color: var(--text); line-height: 1; }
.cores { flex: 1; display: flex; gap: 5px; align-items: flex-end; height: 44px; }
.core { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; height: 100%; }
.core-bar {
  flex: 1;
  width: 100%;
  background: var(--track-bg);
  border-radius: 3px;
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}
.core-bar i {
  width: 100%;
  background: var(--cyan);
  border-radius: 3px;
  transition: height 0.3s ease;
  box-shadow: 0 0 5px color-mix(in srgb, var(--cyan) 50%, transparent);
}
.core-bar i.warn { background: var(--amber); box-shadow: 0 0 5px color-mix(in srgb, var(--amber) 50%, transparent); }
.core-bar i.danger { background: var(--red); box-shadow: 0 0 5px color-mix(in srgb, var(--red) 50%, transparent); }
.core-idx { font-size: 9px; color: var(--text-faint); }
.kv-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 18px; }
.kv { min-width: 0; }
.kv .v { overflow-wrap: anywhere; }
</style>
