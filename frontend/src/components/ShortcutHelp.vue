<template>
  <div v-if="open" class="sc-backdrop" @click.self="$emit('close')">
    <div
      ref="dialogRef"
      class="sc-dialog glass"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      :aria-label="t('shortcuts.title')"
    >
      <div class="sc-head">
        <span class="sc-title">{{ t('shortcuts.title') }}</span>
        <button type="button" class="sc-close" :aria-label="t('shortcuts.close')" @click="$emit('close')">×</button>
      </div>
      <dl class="sc-list">
        <div class="sc-row">
          <dt><kbd>j</kbd><kbd>k</kbd></dt>
          <dd>{{ t('shortcuts.move') }}</dd>
        </div>
        <div v-if="tabCount > 0" class="sc-row">
          <dt><kbd>1</kbd>–<kbd>{{ tabCount }}</kbd></dt>
          <dd>{{ t('shortcuts.sections') }}</dd>
        </div>
        <div class="sc-row">
          <dt><kbd>c</kbd></dt>
          <dd>{{ t('shortcuts.copy') }}</dd>
        </div>
        <div class="sc-row">
          <dt><kbd>?</kbd></dt>
          <dd>{{ t('shortcuts.help') }}</dd>
        </div>
        <div class="sc-row">
          <dt><kbd>Esc</kbd></dt>
          <dd>{{ t('shortcuts.escape') }}</dd>
        </div>
      </dl>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../useFocusTrap'

const props = defineProps({
  open: { type: Boolean, default: false },
  tabCount: { type: Number, default: 0 }
})
const emit = defineEmits(['close'])

const dialogRef = ref(null)

// Focus trap: on open, focus moves inside the dialog; Tab/Shift+Tab cycle
// within; Escape closes; on close focus returns to the previously focused
// element (the trigger).
useFocusTrap(dialogRef, computed(() => props.open), {
  onEscape: () => emit('close')
})
</script>

<style scoped>
.sc-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: color-mix(in srgb, var(--mask-opaque) 48%, transparent);
}
.sc-dialog {
  width: min(440px, 100%);
  padding: 14px 16px;
  border-radius: 10px;
  max-height: calc(100vh - 32px);
  overflow: auto;
}
.sc-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.sc-title { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-faint); }
.sc-close {
  border: 1px solid var(--hairline, var(--card-border));
  border-radius: 6px;
  background: transparent;
  color: var(--text-dim);
  font-size: 14px;
  line-height: 1;
  padding: 2px 7px;
  cursor: pointer;
}
.sc-close:hover { color: var(--text); border-color: var(--accent-border, var(--card-border-hover)); }
.sc-list { display: flex; flex-direction: column; gap: 7px; }
.sc-row { display: grid; grid-template-columns: 104px 1fr; align-items: baseline; gap: 10px; }
.sc-row dt { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; color: var(--text-dim); font-size: 11px; }
.sc-row dd { color: var(--text); font-size: 12px; }
kbd {
  display: inline-block;
  min-width: 18px;
  text-align: center;
  font-family: 'JetBrains Mono', 'Roboto Mono', monospace;
  font-size: 10px;
  line-height: 1.6;
  padding: 0 5px;
  border: 1px solid var(--hairline-strong, var(--card-border));
  border-radius: 4px;
  color: var(--text-dim);
  background: transparent;
}
@media (max-width: 640px) {
  .sc-dialog { padding: 12px; }
  .sc-row { grid-template-columns: 88px 1fr; gap: 8px; }
  .sc-row dd { font-size: 11px; }
}
</style>
