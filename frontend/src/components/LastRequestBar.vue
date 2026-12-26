<template>
  <div v-if="parts.length" class="last-request">
    <span class="lr-label">{{ label }}</span>
    <span v-for="(p, i) in parts" :key="i" class="lr-item mono">
      <span v-if="i > 0" class="lr-sep">·</span>{{ p }}
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { t } from '../i18n'
import { lastRequestParts, lastPrefillParts } from '../detailDesign'

const props = defineProps({
  telemetry: { type: Object, default: () => ({}) },
  log: { type: Object, default: () => ({}) },
  now: { type: Number, default: 0 }
})

const request = computed(() => {
  const list = props.telemetry && props.telemetry.requests
  return Array.isArray(list) && list.length ? list[0] : null
})
const prefill = computed(() => (props.log && props.log.last_prefill) || null)

const parts = computed(() => {
  if (request.value) return lastRequestParts(request.value, t)
  return lastPrefillParts(prefill.value, props.now, t)
})
const label = computed(() => (request.value ? t('lastRequest.label') : t('lastRequest.last_prefill')))
</script>

<style scoped>
.last-request {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
  padding: 2px 4px 0;
  font-size: 11px;
  color: var(--text-dim);
}
.lr-label {
  font-size: 9px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-faint);
}
.lr-item { color: var(--text-dim); white-space: nowrap; }
.lr-sep { color: var(--text-faint); margin-right: 10px; }
</style>
