<template>
  <div v-if="!failed" class="eb-content" :key="resetKey">
    <slot />
  </div>
  <div v-else class="error-boundary glass" role="alert">
    <span class="eb-icon" aria-hidden="true">⚠</span>
    <div class="eb-title">{{ t('boundary.title') }}</div>
    <div class="eb-desc">{{ t('boundary.desc') }}</div>
    <button type="button" class="eb-retry" @click="retry">{{ t('boundary.retry') }}</button>
  </div>
</template>

<script setup>
import { ref, onErrorCaptured } from 'vue'
import { t } from '../i18n'

const props = defineProps({
  onRetry: { type: Function, default: null }
})

const failed = ref(false)
const captured = ref(null)
const resetKey = ref(0)

onErrorCaptured((err) => {
  captured.value = err
  failed.value = true
  // Return false to stop propagation: isolate the failed subtree.
  return false
})

function retry() {
  failed.value = false
  captured.value = null
  resetKey.value += 1
  if (typeof props.onRetry === 'function') props.onRetry()
}

defineExpose({ retry, failed })
</script>

<style scoped>
.eb-content { display: contents; }
.error-boundary {
  margin: 20px 24px;
  padding: 24px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}
.eb-icon { font-size: 26px; color: var(--amber); }
.eb-title { font-size: 15px; font-weight: 600; color: var(--text); }
.eb-desc { font-size: 12px; color: var(--text-dim); max-width: 46ch; }
.eb-retry {
  margin-top: 6px;
  background: var(--accent-soft, transparent);
  color: var(--accent, var(--cyan));
  border: 1px solid var(--accent-border, var(--card-border));
  border-radius: 6px;
  padding: 5px 14px;
  font-size: 12px;
  cursor: pointer;
}
.eb-retry:hover { border-color: var(--card-border-hover); }
</style>
