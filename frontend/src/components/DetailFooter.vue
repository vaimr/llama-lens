<template>
  <footer class="detail-footer glass">
    <div class="footer-main">
      <button
        type="button"
        class="ticker"
        :class="tickerState"
        :aria-label="t('footer.ticker_label')"
        @click="activateTicker"
      >
        <span v-if="tickerState === 'event'" class="ticker-line mono">
          <span class="ticker-ts">{{ fmtTimeShort(newest.ts) }}</span>
          <span class="ticker-lv" :class="'lv-' + newest.level">[{{ String(newest.level || 'info').toUpperCase() }}]</span>
          <span class="ticker-msg">{{ formatEvent(newest) }}</span>
        </span>
        <span v-else-if="tickerState === 'empty'" class="ticker-placeholder">{{ t('footer.no_events') }}</span>
        <span v-else class="ticker-placeholder">{{ t('footer.events_unavailable') }}</span>
      </button>

      <div v-if="stats" class="totals mono">
        <span class="total"><span class="k">{{ t('footer.requests') }}</span> {{ fmtNum(stats.requests) }}</span>
        <span class="total"><span class="k">{{ t('footer.prompt_tokens') }}</span> {{ fmtNum(stats.processed_tokens) }}</span>
        <span class="total"><span class="k">{{ t('footer.generated_tokens') }}</span> {{ fmtNum(stats.generated_tokens) }}</span>
      </div>
    </div>

    <div class="footer-keys" :aria-label="t('shortcuts.title')">
      <button type="button" class="key-hint" :aria-label="t('shortcuts.move')" @click="$emit('show-help')">
        {{ t('footer.keys_nav') }}
      </button>
      <span v-if="tabCount > 0" class="key-hint mono">{{ t('footer.keys_sections', { n: tabCount }) }}</span>
      <span class="key-hint mono">{{ t('footer.keys_copy') }}</span>
      <button type="button" class="key-hint" :aria-label="t('shortcuts.help')" @click="$emit('show-help')">
        {{ t('footer.keys_help') }}
      </button>
    </div>
  </footer>
</template>

<script setup>
import { computed } from 'vue'
import { fmtNum, fmtTimeShort } from '../utils'
import { t, formatEvent } from '../i18n'

const props = defineProps({
  events: { type: Array, default: () => [] },
  stats: { type: Object, default: null },
  tabCount: { type: Number, default: 0 }
})

const emit = defineEmits(['focus-events', 'show-help'])

const tickerState = computed(() => {
  if (!Array.isArray(props.events)) return 'unavailable'
  if (!props.events.length) return 'empty'
  return 'event'
})
const newest = computed(() => {
  if (tickerState.value !== 'event') return null
  return props.events[props.events.length - 1]
})

function activateTicker() {
  emit('focus-events')
}
</script>

<style scoped>
.detail-footer {
  position: sticky;
  bottom: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px 16px;
  margin: 0 24px 12px;
  min-height: 48px;
  font-size: 11px;
}
.footer-main {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.ticker {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  background: transparent;
  border: none;
  color: var(--text-dim);
  cursor: pointer;
  text-align: left;
  padding: 2px 0;
  font-size: 11px;
}
.ticker:hover { color: var(--text); }
.ticker-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
}
.ticker-ts { color: var(--text-faint); flex: none; }
.ticker-lv { flex: none; }
.ticker-lv.lv-info { color: var(--green); }
.ticker-lv.lv-warn { color: var(--amber); }
.ticker-lv.lv-error { color: var(--red); }
.ticker-msg { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.ticker-placeholder { color: var(--text-faint); }
.totals { display: flex; gap: 14px; flex: none; color: var(--text); }
.total .k { color: var(--text-faint); }
.footer-keys {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 4px;
  border-top: 1px solid var(--hairline, var(--card-border));
  color: var(--text-faint);
}
.key-hint {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 10px;
  white-space: nowrap;
}
button.key-hint { cursor: pointer; }
button.key-hint:hover {
  color: var(--text-dim);
  border-color: var(--card-border);
  background: var(--accent-soft, transparent);
}
@media (max-width: 900px) {
  .footer-main { align-items: flex-start; flex-direction: column; gap: 4px; }
  .totals { flex-wrap: wrap; gap: 4px 12px; }
}
@media (max-width: 640px) {
  .detail-footer { margin: 0 12px 10px; padding: 5px 10px; }
  .footer-keys { font-size: 9px; gap: 4px; }
}
</style>
