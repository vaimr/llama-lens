<template>
  <div class="model glass">
    <div class="panel-head">
      <span class="panel-title">{{ t('modelInfo.title') }}</span>
      <span v-if="model.owned_by" class="mono faint small">{{ model.owned_by }}</span>
    </div>

    <template v-if="hasData">
      <div class="model-name-row">
        <span class="mname">{{ model.name || '—' }}</span>
        <span v-if="statusText" class="badge small" :class="statusClass">{{ statusText }}</span>
        <span v-if="model.ftype" class="badge dim mono">{{ model.ftype }}</span>
      </div>
      <div class="kv"><span class="k">{{ t('modelInfo.path') }}</span><span class="v mono">{{ model.path || '—' }}<CopyButton v-if="model.path" :value="model.path" /></span></div>
      <div class="grid2">
        <div class="kv"><span class="k">{{ t('modelInfo.parameters') }}</span><span class="v mono">{{ paramsText }}</span></div>
        <div class="kv"><span class="k">{{ t('modelInfo.embedding') }}</span><span class="v mono">{{ fmtNum(model.n_embd) }}</span></div>
        <div class="kv"><span class="k">{{ t('modelInfo.vocab_size') }}</span><span class="v mono">{{ fmtNum(model.n_vocab) }}</span></div>
        <div class="kv"><span class="k">vocab_type</span><span class="v mono">{{ model.vocab_type ?? '—' }}</span></div>
        <div class="kv"><span class="k">n_ctx</span><span class="v mono">{{ fmtNum(model.n_ctx) }}</span></div>
        <div class="kv"><span class="k">n_ctx_train</span><span class="v mono">{{ fmtNum(model.n_ctx_train) }}</span></div>
        <div class="kv"><span class="k">{{ t('modelInfo.file_size') }}</span><span class="v mono">{{ sizeText }}</span></div>
        <div class="kv"><span class="k">mmproj</span><span class="v mono">{{ mmprojText }}</span></div>
      </div>
      <div class="kv">
        <span class="k">{{ t('modelInfo.modalities') }}</span>
        <span class="v">
          <span class="tag" :class="{ on: modalities.vision }">{{ t('modelInfo.capabilities_vision') }}</span>
          <span class="tag" :class="{ on: modalities.video }">{{ t('modelInfo.capabilities_video') }}</span>
          <span class="tag" :class="{ on: modalities.audio }">{{ t('modelInfo.capabilities_audio') }}</span>
        </span>
      </div>
      <div v-if="capabilities.length" class="kv">
        <span class="k">{{ t('modelInfo.capabilities') }}</span>
        <span class="v mono small">{{ capabilities.join(', ') }}</span>
      </div>
      <div v-if="reasoningText" class="kv">
        <span class="k">{{ t('modelInfo.reasoning') }}</span>
        <span class="v mono small">{{ reasoningText }}</span>
      </div>
      <div v-if="kvText" class="kv">
        <span class="k">{{ t('modelInfo.kv_types') }}</span>
        <span class="v mono small">{{ kvText }}</span>
      </div>
      <div v-if="slotsText" class="kv">
        <span class="k">{{ t('modelInfo.slots') }}</span>
        <span class="v mono">{{ slotsText }}</span>
      </div>
      <div v-if="model.source" class="kv">
        <span class="k">{{ t('modelInfo.source') }}</span>
        <span class="v mono small">{{ model.source }}</span>
      </div>
    </template>
    <div v-else class="placeholder"><span class="icon">⌁</span>{{ t('modelInfo.no_data') }}</div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fmtNum, fmtBytes, fmtParams } from '../utils'
import { t } from '../i18n'
import CopyButton from './CopyButton.vue'

const props = defineProps({
  model: { type: Object, default: () => ({}) }
})

const hasData = computed(() => !!(props.model.name || props.model.path))
const paramsText = computed(() => {
  const n = props.model.n_params
  if (!n) return '—'
  return `${fmtNum(n)} (${fmtParams(n)})`
})
const sizeText = computed(() => (props.model.file_size ? fmtBytes(props.model.file_size) : '—'))
const mmprojText = computed(() => {
  const p = props.model.mmproj_path
  if (!p) return '—'
  const s = props.model.mmproj_size ? ` · ${fmtBytes(props.model.mmproj_size)}` : ''
  return p.split('/').pop() + s
})
const modalities = computed(() => props.model.modalities || {})
const capabilities = computed(() => props.model.capabilities || [])

const statusKey = computed(() => {
  if (props.model.asleep) return 'asleep'
  return props.model.status || ''
})
const statusText = computed(() => {
  const k = statusKey.value
  if (!k) return ''
  const key = `enginePanel.state_${k}`
  const txt = t(key)
  return txt === key ? k : txt
})
const statusClass = computed(() => {
  if (statusKey.value === 'loaded') return 'ok'
  if (statusKey.value === 'loading') return 'warn'
  return 'dim'
})
const reasoningText = computed(() => {
  const efforts = props.model.reasoning ? props.model.reasoning.supported_efforts : null
  if (!Array.isArray(efforts) || !efforts.length) return ''
  const def = props.model.reasoning.default_effort
  return def ? `${efforts.join(', ')} (${def})` : efforts.join(', ')
})
const kvText = computed(() => {
  const kv = props.model.kv
  const basalt = props.model.basalt || {}
  const active = basalt.kv || (kv && kv.default) || ''
  const supported = kv && Array.isArray(kv.supported) ? kv.supported : []
  if (active && supported.length) return `${active} · ${supported.join(', ')}`
  return active || supported.join(', ')
})
const slotsText = computed(() => {
  const b = props.model.basalt || {}
  const n = b.slots !== undefined && b.slots !== null ? b.slots : props.model.total_slots
  return n !== undefined && n !== null ? String(n) : ''
})
</script>

<style scoped>
.model { padding: 12px 16px; }
.panel-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.panel-title { font-size: 11px; color: var(--text-dim); letter-spacing: 1px; }
.model-name-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.mname { font-size: 14px; font-weight: 600; color: var(--cyan); }
.grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 18px; }
.tag {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 8px;
  font-size: 10px;
  margin-right: 6px;
  border: 1px solid var(--border-subtle);
  color: var(--text-faint);
}
.tag.on { color: var(--green); border-color: color-mix(in srgb, var(--green) 40%, transparent); background: color-mix(in srgb, var(--green) 7%, transparent); }
</style>
