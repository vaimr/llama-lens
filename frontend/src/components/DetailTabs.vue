<template>
  <nav class="detail-tabs" role="tablist" :aria-label="ariaLabel">
    <button
      v-for="tab in tabs"
      :key="tab.id"
      type="button"
      role="tab"
      class="tab"
      :class="{ on: tab.id === active }"
      :aria-selected="tab.id === active ? 'true' : 'false'"
      @click="$emit('select', tab.id)"
    >
      <span>{{ tab.label }}</span>
      <span v-if="tab.count !== null && tab.count !== undefined && tab.count !== ''" class="tab-count mono">{{ tab.count }}</span>
    </button>
  </nav>
</template>

<script setup>
defineProps({
  tabs: { type: Array, default: () => [] },
  active: { type: String, default: '' },
  ariaLabel: { type: String, default: '' }
})
defineEmits(['select'])
</script>

<style scoped>
.detail-tabs {
  position: sticky;
  top: calc(var(--chrome-top, 0px) + 56px);
  z-index: 15;
  display: flex;
  align-items: stretch;
  gap: 2px;
  margin: -6px 0 0;
  padding: 0 16px;
  min-height: 34px;
  background: color-mix(in srgb, var(--bg) 92%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--hairline, var(--card-border));
  overflow-x: auto;
  scrollbar-width: none;
}
.detail-tabs::-webkit-scrollbar { display: none; }
.tab {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: none;
  background: transparent;
  color: var(--text-faint);
  font-family: inherit;
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
}
.tab:hover { color: var(--text-dim); }
.tab.on { color: var(--text); }
.tab.on::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--accent, var(--cyan));
}
.tab:focus-visible { outline: 1px solid var(--accent, var(--cyan)); outline-offset: -2px; }
.tab-count {
  font-size: 9px;
  line-height: 1.45;
  padding: 0 5px;
  border: 1px solid var(--hairline, var(--card-border));
  border-radius: 8px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}
.tab.on .tab-count { color: var(--text-dim); border-color: var(--accent-border, var(--card-border)); }
@media (max-width: 640px) {
  .detail-tabs { padding: 0 12px; }
  .tab { padding: 8px 8px; font-size: 9px; }
}
</style>
