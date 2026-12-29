<template>
  <div class="portal" :data-state="viewState">
    <BrandBar
      :hosts="hosts"
      :connected="connected"
      :transport="transport"
      :poll-interval-ms="pollIntervalMs"
      :last-updated="lastUpdated"
      :stale="stale"
    />

    <div v-if="fpsSuggestion && !settings.simplified" class="fps-banner glass" role="status">
      <span class="fps-text">{{ t('fps.suggest', { fps: fpsValue }) }}</span>
      <button type="button" class="fps-enable" @click="enableSimplified">{{ t('fps.enable') }}</button>
      <button type="button" class="fps-dismiss" :aria-label="t('ui.dismiss')" @click="fpsSuggestion = false">{{ t('ui.dismiss') }}</button>
    </div>

    <main class="main">
      <template v-if="viewState === 'loading'">
        <div class="skeleton skeleton-stats" aria-hidden="true"></div>
        <div class="grid" :aria-label="t('ui.loading_panel')">
          <div v-for="i in 3" :key="i" class="skeleton skeleton-card" aria-hidden="true"></div>
        </div>
      </template>

      <template v-else-if="viewState === 'error'">
        <div class="state-panel glass portal-error" role="alert">
          <span class="state-icon" aria-hidden="true">⚠</span>
          <div class="state-title">{{ t('ui.error_title') }}</div>
          <div class="state-desc">{{ error || t('ui.error_desc') }}</div>
          <button type="button" class="state-btn retry-btn" @click="retry">{{ t('ui.retry') }}</button>
        </div>
      </template>

      <template v-else-if="viewState === 'empty'">
        <div class="state-panel glass portal-empty">
          <svg class="empty-illustration" viewBox="0 0 160 96" role="img" :aria-label="t('portal.no_hosts')">
            <rect x="18" y="20" width="124" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.45" />
            <rect x="30" y="32" width="42" height="8" rx="3" fill="currentColor" opacity="0.45" />
            <rect x="30" y="48" width="66" height="6" rx="3" fill="currentColor" opacity="0.25" />
            <circle cx="118" cy="52" r="10" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6" />
            <path d="M118 46v12M112 52h12" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.6" />
          </svg>
          <div class="state-title">{{ t('portal.no_hosts') }}</div>
          <div class="state-desc">{{ t('ui.config_help') }}</div>
          <button type="button" class="state-btn config-cta" @click="configOpen = true">{{ t('ui.config_cta') }}</button>
        </div>
      </template>

      <template v-else>
        <StatsPanel :hosts="hosts" />
        <div class="grid">
          <HostCard
            v-for="h in hosts"
            :key="h.id"
            :host="h"
            :connected="connected"
            :transport="transport"
            :poll-interval-ms="pollIntervalMs"
            :stale="stale"
          />
        </div>
      </template>
    </main>

    <div v-if="configOpen" class="config-backdrop" @click.self="configOpen = false">
      <div
        ref="configDialog"
        class="config-dialog glass"
        role="dialog"
        aria-modal="true"
        :aria-label="t('ui.config_title')"
      >
        <div class="config-head">
          <span class="config-title">{{ t('ui.config_title') }}</span>
          <button
            type="button"
            class="config-close"
            :aria-label="t('ui.close_config')"
            @click="configOpen = false"
          >×</button>
        </div>
        <p class="config-desc">{{ t('ui.config_help') }}</p>
        <code class="config-cmd mono">{{ t('ui.example_cmd') }}</code>
        <button type="button" class="state-btn config-done" @click="configOpen = false">{{ t('ui.close') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import BrandBar from '../components/BrandBar.vue'
import HostCard from '../components/HostCard.vue'
import StatsPanel from '../components/StatsPanel.vue'
import { usePortalStream } from '../stream'
import { t } from '../i18n'
import { settings, setSimplified } from '../settings'
import { createFpsMonitor } from '../fpsMonitor'
import { useFocusTrap } from '../useFocusTrap'

const { hosts, connected, transport, pollIntervalMs, lastUpdated, stale, status, error, retry } = usePortalStream()

const viewState = computed(() => {
  if (status.value === 'loading' && !hosts.value.length) return 'loading'
  if (status.value === 'error' && !hosts.value.length) return 'error'
  if (!hosts.value.length) return 'empty'
  return 'ready'
})

const configOpen = ref(false)
const configDialog = ref(null)
useFocusTrap(configDialog, configOpen, { onEscape: () => { configOpen.value = false } })

// Low-FPS simplified-mode suggestion (design D4): sustained <30 FPS with >=20 cards.
const fpsSuggestion = ref(false)
const fpsValue = ref(0)
let fpsMonitor = null

function enableSimplified() {
  setSimplified(true)
  fpsSuggestion.value = false
}

onMounted(() => {
  fpsMonitor = createFpsMonitor({
    windowMs: 4000,
    threshold: 30,
    minCards: 20,
    getCardCount: () => hosts.value.length,
    isSimplified: () => settings.simplified,
    onSuggest: (fps) => {
      if (hosts.value.length >= 20 && !settings.simplified) {
        fpsValue.value = Math.round(fps)
        fpsSuggestion.value = true
      }
    }
  })
  fpsMonitor.start()
})

onBeforeUnmount(() => {
  if (fpsMonitor) fpsMonitor.stop()
})
</script>

<style scoped>
.main { display: flex; flex-direction: column; min-width: 0; }
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr));
  gap: 16px;
  padding: 20px 24px;
}
.skeleton-stats { height: 104px; margin: 20px 24px 0; }
.skeleton-card { min-height: 196px; }
.state-panel {
  margin: 20px 24px;
  padding: 28px 20px;
  min-height: 280px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
}
.state-icon { font-size: 28px; color: var(--amber); }
.state-title { font-size: 16px; font-weight: 600; color: var(--text); }
.state-desc { font-size: 12px; color: var(--text-dim); max-width: 52ch; }
.state-btn {
  margin-top: 6px;
  background: var(--accent-soft, transparent);
  color: var(--accent, var(--cyan));
  border: 1px solid var(--accent-border, var(--card-border));
  border-radius: 6px;
  padding: 6px 16px;
  font-size: 12px;
  cursor: pointer;
}
.state-btn:hover { border-color: var(--card-border-hover); }
.empty-illustration { width: 160px; height: 96px; color: var(--text-faint); }
.fps-banner {
  margin: 12px 24px 0;
  padding: 8px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
}
.fps-text { flex: 1; min-width: 160px; color: var(--text); }
.fps-enable, .fps-dismiss {
  background: var(--accent-soft, transparent);
  color: var(--accent, var(--cyan));
  border: 1px solid var(--accent-border, var(--card-border));
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 11px;
  cursor: pointer;
}
.config-backdrop {
  position: fixed;
  inset: 0;
  z-index: 70;
  background: var(--overlay-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.config-dialog {
  width: min(520px, 100%);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.config-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.config-title { font-size: 14px; font-weight: 600; color: var(--text); }
.config-close {
  background: transparent;
  border: 1px solid var(--border-subtle, var(--card-border));
  color: var(--text-dim);
  border-radius: 6px;
  padding: 2px 8px;
  cursor: pointer;
}
.config-desc { font-size: 12px; color: var(--text-dim); line-height: 1.5; }
.config-cmd {
  display: block;
  padding: 10px;
  font-size: 11px;
  background: var(--surface-sunken, var(--card-bg));
  border: 1px solid var(--border-subtle, var(--card-border));
  border-radius: 6px;
  overflow-x: auto;
  color: var(--text);
}
.config-done { align-self: flex-end; margin-top: 0; }
@media (max-width: 640px) {
  .grid { padding: 14px 12px; gap: 12px; }
  .skeleton-stats { margin: 14px 12px 0; }
  .state-panel { margin: 14px 12px; }
  .fps-banner { margin: 10px 12px 0; }
}
</style>
