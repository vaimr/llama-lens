<template>
  <span
    class="status-indicator"
    :class="['si-' + state, { 'si-sm': size <= 10 }]"
    :data-state="state"
    :data-shape="shape"
    role="img"
    :aria-label="accessibleLabel"
    :title="titleText"
  >
    <svg :width="size" :height="size" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <template v-if="shape === 'circle'">
        <circle cx="8" cy="8" r="7" class="si-shape" />
        <path d="M4.6 8.2l2.1 2.1 4.5-4.6" class="si-glyph" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </template>
      <template v-else-if="shape === 'diamond'">
        <path d="M8 1l7 7-7 7-7-7z" class="si-shape" />
        <path d="M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6" class="si-glyph" fill="none" stroke-width="1.8" stroke-linecap="round" />
      </template>
      <template v-else-if="shape === 'triangle'">
        <path d="M8 1.5L15 14H1z" class="si-shape" />
        <path d="M8 5.8v4.2" class="si-glyph" fill="none" stroke-width="1.8" stroke-linecap="round" />
        <circle cx="8" cy="12" r="0.95" class="si-glyph-fill" />
      </template>
      <template v-else>
        <circle cx="8" cy="8" r="6" class="si-shape si-dashed" />
        <path d="M5.5 8h5" class="si-glyph" fill="none" stroke-width="1.8" stroke-linecap="round" />
      </template>
    </svg>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { t } from '../i18n'

const props = defineProps({
  state: { type: String, default: 'unknown' }, // online | offline | warning | unknown
  size: { type: Number, default: 14 },
  label: { type: String, default: '' }
})

const normalized = computed(() => {
  const s = String(props.state || '').toLowerCase()
  if (s === 'online' || s === 'ok' || s === 'green') return 'online'
  if (s === 'offline' || s === 'error' || s === 'red') return 'offline'
  if (s === 'warning' || s === 'warn' || s === 'amber') return 'warning'
  return 'unknown'
})
const state = computed(() => normalized.value)
const shape = computed(() => {
  if (state.value === 'online') return 'circle'
  if (state.value === 'offline') return 'diamond'
  if (state.value === 'warning') return 'triangle'
  return 'circle'
})
const accessibleLabel = computed(() => {
  if (props.label) return props.label
  return t('status.' + state.value)
})
const titleText = computed(() => accessibleLabel.value)
</script>

<style scoped>
.status-indicator {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  line-height: 0;
}
.si-online { color: var(--green); }
.si-offline { color: var(--red); }
.si-warning { color: var(--amber); }
.si-unknown { color: var(--text-faint); }
.si-shape {
  fill: currentColor;
  stroke: currentColor;
  stroke-width: 1;
}
.si-glyph,
.si-glyph-fill {
  stroke: var(--bg);
}
.si-glyph-fill {
  fill: var(--bg);
  stroke: none;
}
.si-dashed {
  fill: none;
  stroke-dasharray: 2 2;
}
</style>
