<template>
  <div class="feed glass" :class="{ fill }">
    <div class="feed-head">
      <span class="section-title" style="margin: 0">{{ t('eventFeed.title') }}</span>
      <span class="hint mono">{{ t('eventFeed.key_hints') }}</span>
      <span class="mono faint small">{{ events.length }} / 200</span>
    </div>
    <div ref="box" class="feed-box mono" tabindex="0">
      <div
        v-for="(row, i) in rows"
        :key="row.key"
        class="feed-line"
        :class="rowClasses(row, i)"
        :data-status="row.status"
        :data-key="row.key"
      >
        <template v-if="row.alert">
          <span class="ts">{{ fmtTimeShort(row.startTs) }}</span>
          <span class="msg">{{ formatEvent(row.event) }}</span>
          <span class="badge" :class="'badge-' + row.status">
            <span v-if="row.status === 'acknowledged'" class="ack-icon" aria-hidden="true">✓</span>
            {{ statusLabel(row.status) }}
          </span>
          <span class="meta">
            <span class="meta-item" :title="t('lifecycle.start')">{{ t('lifecycle.start') }} {{ fmtTimeShort(row.startTs) }}</span>
            <span class="meta-item">
              {{ t('lifecycle.duration_label') }}
              <span class="duration" :class="{ frozen: row.status === 'resolved' }">{{ fmtDuration(row.durationSec) }}</span>
            </span>
          </span>
          <button
            v-if="row.status === 'new'"
            type="button"
            class="ack-btn"
            :aria-label="t('lifecycle.acknowledge')"
            @click.stop="ack(row)"
          >{{ t('lifecycle.acknowledge') }}</button>
        </template>
        <template v-else>
          <span class="ts">{{ fmtTimeShort(row.event.ts) }}</span>
          <span class="lv" :class="'lv-' + row.event.level">[{{ String(row.event.level || '').toUpperCase() }}]</span>
          <span class="msg">{{ formatEvent(row.event) }}</span>
        </template>
      </div>
      <div v-if="!rows.length" class="placeholder"><span class="icon">⌁</span>{{ t('eventFeed.no_events') }}</div>
    </div>
    <button v-if="hasNew && !atBottom" class="new-btn" @click="scrollToBottom">↓ {{ t('eventFeed.new_events') }}</button>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, computed, onMounted, onBeforeUnmount } from 'vue'
import { fmtTimeShort, fmtDuration } from '../utils'
import { t, formatEvent } from '../i18n'
import { shouldIgnoreShortcut, nextEventSelection } from '../keyboard'
import {
  loadAckMap,
  acknowledgeEvent,
  buildEventRows
} from '../eventLifecycle'

const props = defineProps({
  events: { type: Array, default: () => [] },
  fill: { type: Boolean, default: false }, // 铺满父容器高度（任务区右卡）
  enabled: { type: Boolean, default: true }, // help overlay open disables shortcuts behind it
  hostId: { type: String, default: '' },
  now: { type: Number, default: null } // deterministic "now" (epoch seconds) for tests; null = internal clock
})

const box = ref(null)
const atBottom = ref(true)
const hasNew = ref(false)
const selectedIndex = ref(null)

// --- lifecycle state (design D8) ---
const clockNow = ref(typeof Date !== 'undefined' ? Date.now() / 1000 : 0)
const ackMap = ref({})
let tickTimer = null

function storageOk() {
  return typeof localStorage !== 'undefined' ? localStorage : null
}

function loadForHost() {
  // Empty hostId → in-memory ack map only (nothing persisted).
  ackMap.value = props.hostId ? loadAckMap(props.hostId, storageOk()) : {}
}

const nowSec = computed(() => (
  props.now !== null && props.now !== undefined ? props.now : clockNow.value
))

const rows = computed(() => buildEventRows(props.events, {
  now: nowSec.value,
  ackMap: ackMap.value
}))

const hasActiveAlert = computed(() => rows.value.some((r) => r.alert && r.status !== 'resolved'))

function startTick() {
  if (tickTimer !== null || typeof setInterval !== 'function') return
  tickTimer = setInterval(() => { clockNow.value = Date.now() / 1000 }, 1000)
}

function stopTick() {
  if (tickTimer !== null) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

watch(hasActiveAlert, (active) => {
  // Only tick while there are live (unresolved) alert rows whose duration
  // should advance; resolved durations are frozen by endTs.
  if (active && props.now === null) startTick()
  else stopTick()
}, { immediate: true })

function statusLabel(status) {
  if (status === 'acknowledged') return t('lifecycle.status_acknowledged')
  if (status === 'resolved') return t('lifecycle.status_resolved')
  return t('lifecycle.status_new')
}

function rowClasses(row, i) {
  return {
    'feed-alert': row.alert,
    acknowledged: row.alert && row.status === 'acknowledged',
    resolved: row.alert && row.status === 'resolved',
    'event-new': i < 3 && rows.value.length > 1,
    fade: i > 160,
    selected: selectedIndex.value === i
  }
}

function ack(row) {
  // acknowledgeEvent persists via saveAckMap when storage is available
  // (no-op for empty hostId → in-memory map only).
  const storage = props.hostId ? storageOk() : null
  ackMap.value = acknowledgeEvent(props.hostId, row.key, ackMap.value, storage)
}

watch(() => props.hostId, loadForHost, { immediate: true })

function focusStream() {
  const b = box.value
  if (!b) return
  if (typeof b.focus === 'function') b.focus()
  if (typeof b.scrollIntoView === 'function') b.scrollIntoView({ block: 'nearest' })
}

function onKeydown(e) {
  if (!props.enabled) return
  if (e.key !== 'j' && e.key !== 'k') return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (typeof document !== 'undefined' && shouldIgnoreShortcut(document.activeElement)) return
  const len = rows.value ? rows.value.length : 0
  if (!len) return
  e.preventDefault()
  selectedIndex.value = nextEventSelection(selectedIndex.value, len, e.key)
  nextTick(() => {
    const b = box.value
    if (!b || typeof b.querySelectorAll !== 'function') return
    const line = b.querySelectorAll('.feed-line')[selectedIndex.value]
    if (line && typeof line.scrollIntoView === 'function') {
      line.scrollIntoView({ block: 'nearest' })
    }
  })
}

onMounted(() => {
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeydown)
  stopTick()
})

watch(
  () => rows.value.length,
  (len) => {
    if (selectedIndex.value !== null && selectedIndex.value >= len) {
      selectedIndex.value = len ? len - 1 : null
    }
  }
)

defineExpose({ focusStream })

function isNearBottom() {
  const b = box.value
  if (!b) return true
  return b.scrollHeight - b.scrollTop - b.clientHeight < 40
}

function onScroll() {
  atBottom.value = isNearBottom()
  if (atBottom.value) hasNew.value = false
}

function scrollToBottom() {
  if (box.value) box.value.scrollTop = box.value.scrollHeight
  hasNew.value = false
  atBottom.value = true
}

watch(
  () => props.events.length,
  async (len, old) => {
    if (len > (old || 0)) {
      if (atBottom.value) {
        await nextTick()
        scrollToBottom()
      } else {
        hasNew.value = true
      }
    }
  }
)
</script>

<style scoped>
.feed { position: relative; display: flex; flex-direction: column; }
.feed.fill .feed-box { flex: 1; height: auto; min-height: 0; }
.feed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px 8px;
  border-bottom: 1px solid color-mix(in srgb, var(--text-dim) 10%, transparent);
}
.feed-box {
  height: 260px;
  overflow-y: auto;
  padding: 8px 14px;
  font-size: 12px;
  line-height: 1.7;
  background: var(--surface-sunken);
  border-radius: 0 0 10px 10px;
}
.feed-line { display: flex; gap: 8px; white-space: nowrap; align-items: baseline; }
.feed-line.fade { opacity: 0.45; }
.feed-line.selected {
  background: color-mix(in srgb, var(--cyan) 12%, transparent);
  outline: 1px solid color-mix(in srgb, var(--cyan) 35%, transparent);
  border-radius: 3px;
}
.feed-box:focus { outline: 1px solid var(--card-border-hover); }
.hint {
  margin-left: auto;
  margin-right: 10px;
  font-size: 9px;
  color: var(--text-faint);
  border: 1px solid var(--card-border);
  border-radius: 8px;
  padding: 0 6px;
  white-space: nowrap;
}
.ts { color: var(--text-faint); flex: none; }
.lv { flex: none; width: 62px; }
.lv.lv-info { color: var(--green); }
.lv.lv-warn { color: var(--amber); }
.lv.lv-error { color: var(--red); }
.msg { color: var(--text); overflow: hidden; text-overflow: ellipsis; }

/* --- alert lifecycle rows (design D8) --- */
.feed-line.feed-alert { white-space: normal; flex-wrap: wrap; row-gap: 2px; }
.feed-alert .msg { flex: 1 1 auto; min-width: 120px; }
.badge {
  flex: none;
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-radius: 8px;
  border: 1px solid var(--card-border);
  padding: 0 7px;
  color: var(--text-dim);
}
.badge-new { color: var(--amber); border-color: color-mix(in srgb, var(--amber) 45%, transparent); }
.badge-acknowledged { color: var(--cyan, var(--text)); border-color: color-mix(in srgb, var(--cyan) 40%, transparent); }
.badge-resolved { color: var(--green); border-color: color-mix(in srgb, var(--green) 35%, transparent); }
.ack-icon { margin-right: 3px; }
.feed-line.acknowledged { opacity: 0.85; }
.feed-line.resolved .msg { color: var(--text-dim); }
.feed-line.resolved .duration { color: var(--text-dim); }
.meta { display: inline-flex; gap: 10px; flex: none; color: var(--text-faint); font-size: 10px; }
.meta-item { white-space: nowrap; }
.duration.frozen { color: var(--text-faint); }
.ack-btn {
  flex: none;
  background: color-mix(in srgb, var(--cyan) 12%, transparent);
  color: var(--cyan, var(--text));
  border: 1px solid color-mix(in srgb, var(--cyan) 40%, transparent);
  border-radius: 10px;
  font-size: 10px;
  font-family: inherit;
  padding: 1px 10px;
  cursor: pointer;
}
.ack-btn:hover { background: color-mix(in srgb, var(--cyan) 22%, transparent); }

.new-btn {
  position: absolute;
  bottom: 10px;
  right: 14px;
  background: color-mix(in srgb, var(--cyan) 15%, transparent);
  color: var(--cyan);
  border: 1px solid color-mix(in srgb, var(--cyan) 40%, transparent);
  border-radius: 14px;
  font-size: 11px;
  padding: 3px 12px;
  cursor: pointer;
}
.new-btn:hover { background: color-mix(in srgb, var(--cyan) 25%, transparent); }
</style>