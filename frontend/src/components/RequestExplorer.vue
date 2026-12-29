<template>
  <div v-if="hasRequests" class="req-explorer">
    <div class="re-toolbar">
      <input
        v-model="query"
        type="search"
        class="re-search mono"
        :placeholder="t('requestExplorer.search_placeholder')"
        :aria-label="t('requestExplorer.search_placeholder')"
      />
      <div class="re-filters" role="group">
        <button
          v-for="f in filters"
          :key="f.key"
          type="button"
          class="re-filter"
          :class="{ on: filter === f.key }"
          :aria-pressed="filter === f.key ? 'true' : 'false'"
          @click="filter = f.key"
        >
          <span>{{ f.label }}</span><span class="re-count mono">{{ f.count }}</span>
        </button>
      </div>
    </div>

    <div v-if="filtered.length" class="re-layout">
      <div class="re-list" role="listbox">
        <button
          v-for="r in filtered"
          :key="requestKey(r)"
          type="button"
          role="option"
          class="re-row"
          :class="{ selected: requestKey(r) === selectedKey, 'is-error': requestCategory(r) === 'error', 'is-active': requestCategory(r) === 'active' }"
          :aria-selected="requestKey(r) === selectedKey ? 'true' : 'false'"
          @click="select(r)"
        >
          <span class="re-row-main">
            <span class="re-row-id mono">{{ r.id || '—' }}</span>
            <span class="re-row-path mono">{{ endpointText(r.path) }}</span>
          </span>
          <span class="re-row-meta mono">
            <span v-if="isNum(r.time)">{{ fmtTimeShort(r.time) }}</span>
            <span v-if="isNum(r.duration_s)">{{ formatNumber(r.duration_s, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }} {{ t('units.s') }}</span>
            <span v-if="isNum(r.decode_tok_s)">{{ formatNumber(r.decode_tok_s, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }} {{ t('units.t_s') }}</span>
          </span>
        </button>
      </div>

      <div v-if="selected" class="re-detail">
        <div class="re-detail-head">
          <span class="re-detail-id mono">{{ selected.id || '—' }}</span>
          <span class="badge small" :class="statusClass">{{ statusText }}</span>
          <CopyButton v-if="selected.id" :value="String(selected.id)" />
        </div>
        <div class="re-detail-grid">
          <div v-for="row in detailRows" :key="row[0]" class="kv">
            <span class="k">{{ row[0] }}</span><span class="v mono">{{ row[1] }}</span>
          </div>
        </div>
      </div>
    </div>
    <div v-else class="re-empty dim small">{{ t('requestExplorer.empty_filter') }}</div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { fmtNum, fmtTimeShort, fmtDuration } from '../utils'
import { formatNumber } from '../format'
import { t } from '../i18n'
import {
  requestCategory, requestKey, filterRequests, requestCounts
} from '../detailDesign'
import CopyButton from './CopyButton.vue'

const props = defineProps({
  requests: { type: Array, default: () => [] },
  selectedId: { type: String, default: '' }
})
const emit = defineEmits(['update:selectedId'])

const query = ref('')
const filter = ref('all')
const selectedKey = ref(props.selectedId || '')

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

const hasRequests = computed(() => Array.isArray(props.requests) && props.requests.length > 0)
const counts = computed(() => requestCounts(props.requests))
const filters = computed(() => [
  { key: 'all', label: t('requestExplorer.filter_all'), count: counts.value.all },
  { key: 'active', label: t('requestExplorer.filter_active'), count: counts.value.active },
  { key: 'errors', label: t('requestExplorer.filter_errors'), count: counts.value.errors }
])
const filtered = computed(() => filterRequests(props.requests, filter.value, query.value))
const selected = computed(() => {
  const list = Array.isArray(props.requests) ? props.requests : []
  return list.find((r) => requestKey(r) === selectedKey.value) || null
})

function syncSelection() {
  const list = Array.isArray(props.requests) ? props.requests : []
  if (!list.length) {
    if (selectedKey.value) {
      selectedKey.value = ''
      emit('update:selectedId', '')
    }
    return
  }
  if (!selectedKey.value || !list.some((r) => requestKey(r) === selectedKey.value)) {
    selectedKey.value = requestKey(list[0])
    emit('update:selectedId', selectedKey.value)
  }
}
watch(() => props.requests, syncSelection, { immediate: true, deep: false })
watch(() => props.selectedId, (id) => {
  if (!id || id === selectedKey.value) return
  const list = Array.isArray(props.requests) ? props.requests : []
  if (list.some((r) => requestKey(r) === id)) selectedKey.value = id
})

function select(r) {
  const key = requestKey(r)
  selectedKey.value = key
  emit('update:selectedId', key)
}

const endpointText = (path) => (path ? String(path).replace(/^\/v1\//, '') : '—')
const finishText = (r) => (r && r.finish ? String(r.finish) : '—')

const statusText = computed(() => {
  const c = requestCategory(selected.value)
  if (c === 'error') return t('requestExplorer.status_error')
  if (c === 'active') return t('requestExplorer.status_active')
  return t('requestExplorer.status_ok')
})
const statusClass = computed(() => {
  const c = requestCategory(selected.value)
  if (c === 'error') return 'danger'
  if (c === 'active') return 'warn'
  return 'ok'
})

function msText(ms) {
  if (!isNum(ms)) return ''
  return ms >= 1000 ? fmtDuration(ms / 1000) : `${formatNumber(ms, { maximumFractionDigits: 0 })} ${t('units.ms')}`
}

const detailRows = computed(() => {
  const r = selected.value
  if (!r) return []
  const rows = []
  if (isNum(r.time)) rows.push([t('requestExplorer.time'), fmtTimeShort(r.time)])
  if (r.path) rows.push([t('requestExplorer.endpoint'), String(r.path)])
  if (isNum(r.slot)) rows.push([t('requestExplorer.slot'), t('enginePanel.slot_n', { n: r.slot + 1 })])
  if (r.model) rows.push([t('requestExplorer.model'), String(r.model)])
  if (r.finish) rows.push([t('requestExplorer.finish'), finishText(r)])
  if (isNum(r.duration_s)) rows.push([t('requestExplorer.duration'), `${formatNumber(r.duration_s, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('units.s')}`])
  if (isNum(r.ttft_s)) rows.push([t('requestExplorer.ttft'), `${formatNumber(r.ttft_s, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('units.s')}`])
  if (isNum(r.prompt_tokens)) rows.push([t('requestExplorer.prompt_tokens'), fmtNum(r.prompt_tokens)])
  if (isNum(r.reused) && isNum(r.prompt_tokens) && r.prompt_tokens > 0) {
    const pct = Math.max(0, Math.min(100, (r.reused / r.prompt_tokens) * 100))
    rows.push([t('requestExplorer.cached_tokens'), `${fmtNum(r.reused)} (${formatNumber(pct, { maximumFractionDigits: 0 })}%)`])
  }
  if (isNum(r.prompt_tokens) && isNum(r.reused)) {
    rows.push([t('requestExplorer.read_tokens'), fmtNum(Math.max(0, r.prompt_tokens - r.reused))])
  }
  if (isNum(r.prompt_ms)) rows.push([t('requestExplorer.prompt_time'), msText(r.prompt_ms)])
  if (isNum(r.prompt_tokens) && isNum(r.reused) && isNum(r.prompt_ms) && r.prompt_ms > 0) {
    const read = Math.max(0, r.prompt_tokens - r.reused)
    if (read > 0) {
      rows.push([t('requestExplorer.prefill_speed'), `${formatNumber(read / (r.prompt_ms / 1000), { maximumFractionDigits: 0 })} ${t('units.t_s')}`])
    }
  }
  if (isNum(r.output_tokens)) rows.push([t('requestExplorer.output_tokens'), fmtNum(r.output_tokens)])
  if (isNum(r.decode_tok_s)) rows.push([t('requestExplorer.decode_speed'), `${formatNumber(r.decode_tok_s, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('units.t_s')}`])
  if (isNum(r.draft_len)) rows.push([t('requestExplorer.draft_len'), formatNumber(r.draft_len, { minimumFractionDigits: 2, maximumFractionDigits: 2 })])
  if (isNum(r.drafts_offered) && r.drafts_offered > 0 && isNum(r.drafts_accepted)) {
    const pct = (r.drafts_accepted / r.drafts_offered) * 100
    rows.push([t('requestExplorer.draft_acceptance'), `${formatNumber(r.drafts_accepted)} / ${formatNumber(r.drafts_offered)} (${formatNumber(pct, { maximumFractionDigits: 0 })}%)`])
  }
  return rows
})
</script>

<style scoped>
.req-explorer { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.re-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.re-search {
  flex: 1;
  min-width: 160px;
  max-width: 320px;
  padding: 4px 8px;
  font-size: 11px;
  color: var(--text);
  background: transparent;
  border: 1px solid var(--hairline, var(--card-border));
  border-radius: 6px;
  outline: none;
}
.re-search::placeholder { color: var(--text-faint); }
.re-search:focus { border-color: var(--accent-border, var(--card-border-hover)); }
.re-filters { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.re-filter {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  font-family: inherit;
  font-size: 10px;
  color: var(--text-faint);
  background: transparent;
  border: 1px solid var(--hairline, var(--card-border));
  border-radius: 10px;
  cursor: pointer;
}
.re-filter:hover { color: var(--text-dim); border-color: var(--hairline-strong, var(--card-border-hover)); }
.re-filter.on {
  color: var(--text);
  border-color: var(--accent-border, var(--cyan));
  background: var(--accent-soft, transparent);
}
.re-count { font-size: 9px; color: var(--text-faint); font-variant-numeric: tabular-nums; }
.re-layout {
  display: grid;
  grid-template-columns: minmax(260px, 1fr) minmax(280px, 1.1fr);
  gap: 12px;
  min-width: 0;
}
.re-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 232px;
  overflow-y: auto;
  border-right: 1px solid var(--hairline, var(--card-border));
  padding-right: 8px;
  min-width: 0;
}
.re-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 4px 7px;
  border: none;
  border-left: 2px solid transparent;
  background: transparent;
  color: var(--text-dim);
  font-family: inherit;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}
.re-row:hover { color: var(--text); background: color-mix(in srgb, var(--card-bg) 60%, transparent); }
.re-row.selected {
  color: var(--text);
  border-left-color: var(--accent, var(--cyan));
  background: var(--accent-soft, transparent);
}
.re-row.is-error .re-row-id { color: var(--red); }
.re-row.is-active .re-row-id { color: var(--amber); }
.re-row-main { display: inline-flex; align-items: baseline; gap: 8px; min-width: 0; }
.re-row-id { color: inherit; flex: none; font-variant-numeric: tabular-nums; }
.re-row-path { color: var(--text-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-row-meta { display: inline-flex; gap: 8px; flex: none; color: var(--text-faint); font-size: 10px; font-variant-numeric: tabular-nums; }
.re-detail { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.re-detail-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.re-detail-id { font-size: 12px; color: var(--text); font-variant-numeric: tabular-nums; }
.re-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 0 16px; }
.re-empty { padding: 8px 4px; }
@media (max-width: 900px) {
  .re-layout { grid-template-columns: 1fr; }
  .re-list { max-height: 170px; border-right: none; border-bottom: 1px solid var(--hairline, var(--card-border)); padding: 0 0 8px; }
  .re-search { max-width: none; }
}
</style>
