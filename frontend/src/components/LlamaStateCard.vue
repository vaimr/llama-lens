<template>
  <div class="state-card glass" :class="cardClass">
    <div class="head">
      <span class="phase" :class="phaseClass">{{ phaseText }}</span>
      <span class="badge small" :class="sourceBadgeClass">{{ sourceLabel }}</span>
      <span v-if="elapsedText" class="elapsed mono small">{{ t('llamaState.running') }} {{ elapsedText }}</span>
    </div>

    <template v-if="logAvailable">
      <div class="kv" v-if="state.task_id !== null && state.task_id !== undefined">
        <span class="k">{{ t('llamaState.task_id') }}</span>
        <span class="v mono">#{{ state.task_id }}<CopyButton :value="String(state.task_id)" /><span v-if="state.is_child" class="dim"> · {{ t('llamaState.child_task') }}</span>
          <template v-if="slotInfo">
            <span class="slot-nav">
              <button class="slot-btn slot-prev" :title="t('llamaState.slot_prev')" @click="slotIdx = Math.max(0, slotIdx - 1)" :disabled="slots.length <= 1">‹</button>
              <span class="slot-indicator">{{ slotInfo }}</span>
              <button class="slot-btn slot-next" :title="t('llamaState.slot_next')" @click="slotIdx = Math.min(slots.length - 1, slotIdx + 1)" :disabled="slots.length <= 1">›</button>
            </span>
          </template>
        </span>
      </div>

      <template v-if="phase === 'prompt_processing'">
        <div class="progress-wrap">
          <div class="bar"><i class="green" :style="{ width: (slotPromptProgress || 0) * 100 + '%' }"></i></div>
          <span class="mono small dim">{{ ((slotPromptProgress || 0) * 100).toFixed(0) }}%</span>
        </div>
        <div class="stat3">
          <div class="stat">
            <span class="s-label">{{ t('llamaState.prompt_speed') }}</span>
            <span class="s-val mono green">{{ slotPromptSpeed === null ? '—' : slotPromptSpeed.toFixed(1) }}</span>
            <span class="s-unit">t/s</span>
          </div>
          <div class="stat">
            <span class="s-label">{{ t('llamaState.prompt_processed') }}</span>
            <span class="s-val mono">{{ promptProcessed === null ? '—' : fmtNum(promptProcessed) }}</span>
            <span class="s-unit">/ {{ promptTotal ? fmtNum(promptTotal) : '—' }}</span>
          </div>
          <div class="stat">
            <span class="s-label">{{ t('llamaState.elapsed') }}</span>
            <span class="s-val mono">{{ slotPromptElapsed === null ? '—' : slotPromptElapsed.toFixed(1) }}</span>
            <span class="s-unit">s</span>
          </div>
        </div>
        <div class="kv-grid">
          <div class="kv" v-if="promptTotal">
            <span class="k">{{ t('llamaState.prompt_total') }}</span><span class="v mono">{{ fmtNum(promptTotal) }} tokens</span>
          </div>
          <div class="kv" v-if="prefillEta !== null">
            <span class="k">{{ t('llamaState.eta_remaining') }}</span><span class="v mono" style="color: var(--green)">{{ fmtDuration(prefillEta) }}</span>
          </div>
          <div class="kv" v-if="ctx.total">
            <span class="k">{{ t('llamaState.context_usage') }}</span>
            <span class="v mono">{{ fmtNum(ctx.used) }} / {{ fmtNum(ctx.total) }} <span class="dim">({{ ctx.pct }}%)</span></span>
          </div>
          <div class="kv" v-if="cacheHit !== null">
            <span class="k">{{ t('llamaState.kv_cache_hit') }}</span><span class="v mono" style="color: var(--green)">{{ (cacheHit * 100).toFixed(1) }}%</span>
          </div>
        </div>
      </template>

      <template v-else-if="phase === 'decoding'">
        <div class="stat3">
          <div class="stat">
            <span class="s-label">{{ t('llamaState.decoded') }}</span>
            <span class="s-val mono cyan">{{ fmtNum(state.n_decoded) }}</span>
            <span class="s-unit">tokens</span>
          </div>
          <div class="stat">
            <span class="s-label">{{ t('llamaState.realtime_speed') }}</span>
            <span class="s-val mono cyan">{{ state.tg_3s_tps === null ? '—' : state.tg_3s_tps.toFixed(2) }}</span>
            <span class="s-unit">t/s</span>
          </div>
          <div class="stat">
            <span class="s-label">{{ t('llamaState.avg_speed') }}</span>
            <span class="s-val mono dim">{{ state.tg_tps === null ? '—' : state.tg_tps.toFixed(2) }}</span>
            <span class="s-unit">t/s</span>
          </div>
        </div>
        <div class="progress-wrap" v-if="genProgress !== null">
          <div class="bar"><i :style="{ width: genProgress * 100 + '%' }"></i></div>
          <span class="mono small dim">{{ (genProgress * 100).toFixed(0) }}%</span>
        </div>
        <div class="kv" v-if="genEta !== null">
          <span class="k">{{ t('llamaState.eta_completion') }}</span><span class="v mono" style="color: var(--cyan)">{{ fmtDuration(genEta) }}</span>
        </div>
        <div class="kv-grid">
          <div class="kv" v-if="ctx.total">
            <span class="k">{{ t('llamaState.context_usage') }}</span>
            <span class="v mono">{{ fmtNum(ctx.used) }} / {{ fmtNum(ctx.total) }} <span class="dim">({{ ctx.pct }}%)</span></span>
          </div>
          <div class="kv" v-if="mtp.acceptance !== null && mtp.acceptance !== undefined">
            <span class="k">{{ t('llamaState.mtp_acceptance_rate') }}</span>
            <span class="v mono mtp-val" :class="mtpClass">{{ mtpPctText }}%<span v-if="mtp.accepted !== null && mtp.accepted !== undefined" class="dim"> · {{ mtp.accepted }}/{{ mtp.generated }}</span></span>
          </div>
          <div class="kv">
            <span class="k">{{ t('llamaState.remaining_tokens') }}</span><span class="v mono">{{ nRemainText }}</span>
          </div>
          <div class="kv" v-if="promptTotal">
            <span class="k">{{ t('llamaState.prompt_total') }}</span><span class="v mono">{{ fmtNum(promptTotal) }} tokens</span>
          </div>
          <div class="kv" v-if="cacheHit !== null">
            <span class="k">{{ t('llamaState.cache_hit') }}</span><span class="v mono" style="color: var(--green)">{{ (cacheHit * 100).toFixed(1) }}%</span>
          </div>
          <div class="kv" v-if="graphsReused !== null">
            <span class="k">{{ t('llamaState.graphs_reused') }}</span><span class="v mono">{{ graphsReused }}</span>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="idle-note">{{ t('llamaState.idle') }}</div>
        <div class="kv" v-if="ctx.total">
          <span class="k">{{ t('llamaState.context_usage') }}</span>
          <span class="v mono">{{ fmtNum(ctx.used) }} / {{ fmtNum(ctx.total) }} <span class="dim">({{ ctx.pct }}%)</span></span>
        </div>
        <div v-if="lastTask" class="last-task small dim">
          {{ t('llamaState.last_task') }} #{{ lastTask.task_id }}：{{ lastTask.total_tokens || lastTask.decoded_tokens || '—' }} tokens
          <template v-if="lastTask.gen_speed_tps"> · {{ t('llamaState.avg_speed') }} {{ lastTask.gen_speed_tps.toFixed(1) }} t/s</template>
          <template v-if="lastTask.mtp && lastTask.mtp.acceptance !== null"> · MTP {{ (lastTask.mtp.acceptance * 100).toFixed(1) }}%</template>
        </div>
        <div class="kv-grid" v-if="lastTask">
          <div class="kv" v-if="lastTask.total_ms">
            <span class="k">{{ t('llamaState.total_time') }}</span><span class="v mono">{{ fmtDuration(lastTask.total_ms / 1000) }}</span>
          </div>
          <div class="kv" v-if="lastTask.prompt_ms">
            <span class="k">{{ t('llamaState.prefill_time') }}</span>
            <span class="v mono">{{ fmtDuration(lastTask.prompt_ms / 1000) }}<template v-if="lastTask.prompt_speed_tps"> @ {{ lastTask.prompt_speed_tps.toFixed(0) }} t/s</template></span>
          </div>
          <div class="kv" v-if="lastTask.eval_ms">
            <span class="k">{{ t('llamaState.gen_time') }}</span><span class="v mono">{{ fmtDuration(lastTask.eval_ms / 1000) }}</span>
          </div>
          <div class="kv" v-if="lastTask.graphs_reused !== null && lastTask.graphs_reused !== undefined">
            <span class="k">{{ t('llamaState.graphs_reused') }}</span><span class="v mono">{{ lastTask.graphs_reused }}</span>
          </div>
        </div>
      </template>

      <div class="cfg-strip" v-if="cfgRows.length">
        <span v-for="r in cfgRows" :key="r[0]" class="cfg">
          <span class="cfg-k">{{ r[0] }}</span><span class="cfg-v mono">{{ r[1] }}</span>
        </span>
      </div>
    </template>

    <div v-else class="placeholder"><span class="icon">⌁</span>{{ t('llamaState.log_unavailable_api') }}</div>
  </div>
</template>

<script setup>
import { computed, watch, ref } from 'vue'
import { fmtNum, fmtDuration, metricLevel, FALLBACK_THRESHOLDS, FALLBACK_INVERTED } from '../utils'
import { formatNumber } from '../format'
import { t } from '../i18n'
import { dataSourceKind } from '../presentation'
import CopyButton from './CopyButton.vue'

const props = defineProps({
  log: { type: Object, default: () => ({}) },
  online: { type: Boolean, default: false },
  slots: { type: Array, default: () => [] },
  flags: { type: Object, default: () => ({}) },
  now: { type: Number, default: 0 },
  backendType: { type: String, default: '' },
  speedSource: { type: String, default: '' },
  // Resolved per-host thresholds (task 10.3); null → shared defaults.
  thresholds: { type: Object, default: null },
  invertedMetrics: { type: Array, default: null }
})

const logAvailable = computed(() => !!(props.log && props.log.available))
const sourceKind = computed(() => dataSourceKind({
  logAvailable: logAvailable.value,
  backendType: props.backendType,
  speedSource: props.speedSource,
  // gufo hosts: the backend marks API-synthesized log state additively
  // (llama.log.synthesized); absent for basalt/llama.cpp and real log lines.
  logSynthesized: !!(props.log && props.log.synthesized === true)
}))
const sourceLabel = computed(() => {
  if (sourceKind.value === 'api') return t('llamaState.source_api')
  if (sourceKind.value === 'fallback') return t('llamaState.source_fallback')
  return t('llamaState.source_log')
})
const sourceBadgeClass = computed(() => (sourceKind.value === 'fallback' ? 'warn' : 'ok'))
const state = computed(() => (props.log && props.log.state) || {})
const lastTask = computed(() => (props.log && props.log.last_task) || null)
const ctx = computed(() => (props.log && props.log.context) || {})

// --- Slot navigation ---
function findActiveSlotIndex(slots, tid) {
  const list = slots || []
  if (!list.length) return 0
  const idx = list.findIndex((s) => s.is_processing && (tid === null || tid === undefined || s.id_task === tid))
  if (idx !== -1) return idx
  const idx2 = list.findIndex((s) => s.is_processing)
  if (idx2 !== -1) return idx2
  return 0
}

const slotIdx = ref(findActiveSlotIndex(props.slots, state.value.task_id))

watch(() => props.slots, (newSlots) => {
  // Clamp when slots list shrinks
  if (slotIdx.value >= newSlots.length) {
    slotIdx.value = Math.max(0, newSlots.length - 1)
  }
})

const slots = computed(() => props.slots || [])
const activeSlot = computed(() => {
  const list = slots.value
  if (!list.length) return null
  return list[slotIdx.value] || null
})

// prompt_progress / prompt_elapsed_s exist only in global log state;
// per-slot progress is computed from processed/total when available
const slotPromptProgress = computed(() => {
  const s = activeSlot.value
  if (s && s.n_prompt_tokens && s.n_prompt_tokens_processed !== null && s.n_prompt_tokens_processed !== undefined) {
    return Math.min(1, s.n_prompt_tokens_processed / s.n_prompt_tokens)
  }
  return state.value.prompt_progress || 0
})
const slotPromptSpeed = computed(() => {
  const s = activeSlot.value
  const v = s ? s.prompt_speed_tps : null
  return v === null || v === undefined ? null : v
})
const slotPromptElapsed = computed(() => {
  const v = state.value.prompt_elapsed_s
  return v === null || v === undefined ? null : v
})

const promptTotal = computed(() => {
  const s = activeSlot.value
  return s && s.n_prompt_tokens !== null && s.n_prompt_tokens !== undefined ? s.n_prompt_tokens : null
})
const promptProcessed = computed(() => {
  const s = activeSlot.value
  const n = s && s.n_prompt_tokens_processed
  return n === null || n === undefined ? null : n
})
const cacheHit = computed(() => {
  const s = activeSlot.value
  if (!s || !s.n_prompt_tokens || s.n_prompt_tokens_cache === null || s.n_prompt_tokens_cache === undefined) return null
  return s.n_prompt_tokens_cache / s.n_prompt_tokens
})

// MTP 接受率（task_end 行更新，与总览仪表同源）。
// Level comes from the resolved thresholds (task 10.3): mtp is inverted by
// default (below warn/danger = alert); no hardcoded 65/80 comparisons.
const mtp = computed(() => (props.log && props.log.mtp) || {})
const mtpPctText = computed(() => {
  const a = mtp.value.acceptance
  if (a === null || a === undefined) return ''
  return formatNumber(a * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
})
const mtpClass = computed(() => {
  const a = mtp.value.acceptance
  if (a === null || a === undefined) return ''
  const level = metricLevel(
    a * 100,
    'mtp',
    props.thresholds || FALLBACK_THRESHOLDS,
    props.invertedMetrics || FALLBACK_INVERTED,
    'mtp'
  )
  if (level === 'danger') return 'lv-danger'
  if (level === 'warn') return 'lv-warn'
  return ''
})
const graphsReused = computed(() => {
  const g = props.log && props.log.graphs_reused
  return g === null || g === undefined ? null : g
})
const slotInfo = computed(() => {
  const list = slots.value
  if (!list.length) return null
  // 1-based display numbering (llama.cpp slot ids are 0-based)
  const pos = Math.min(slotIdx.value + 1, list.length)
  return `${pos}/${list.length}`
})
const prefillEta = computed(() => {
  const st = state.value
  const p = st.prompt_progress
  const total = st.prompt_total_tokens
  const speed = st.prompt_speed_tps
  if (p === null || p === undefined || !total || !speed || speed <= 0) return null
  return Math.max(0, (1 - p) * total / speed)
})

const phase = computed(() => state.value.phase || 'idle')
const phaseText = computed(() => {
  if (!props.online) return t('llamaState.offline')
  if (!logAvailable.value) return t('llamaState.unknown')
  if (phase.value === 'prompt_processing') return t('llamaState.prompt_processing')
  if (phase.value === 'decoding') return t('llamaState.generating')
  return t('llamaState.idle')
})
const phaseClass = computed(() => {
  if (!props.online) return 'lv-danger'
  if (phase.value === 'decoding') return 'lv-cyan'
  if (phase.value === 'prompt_processing') return 'lv-green'
  return ''
})
const cardClass = computed(() => (phase.value === 'decoding' && props.online ? 'active' : ''))

// 解码进度 / ETA（n_remain > 0 表示设了上限；-1/0 为不限）
const nRemain = computed(() => {
  const s = activeSlot.value
  const n = s && s.n_remain
  return typeof n === 'number' && n > 0 ? n : null
})
const nRemainText = computed(() => (nRemain.value === null ? t('llamaState.unlimited') : fmtNum(nRemain.value)))
const genProgress = computed(() => {
  if (nRemain.value === null) return null
  const d = state.value.n_decoded || 0
  const total = d + nRemain.value
  return total > 0 ? Math.min(1, d / total) : null
})
const genEta = computed(() => {
  if (nRemain.value === null) return null
  const v = state.value.tg_3s_tps
  if (!v || v <= 0) return null
  return nRemain.value / v
})

// 任务已运行时长（随快照 ts 每秒跳动）
const elapsed = computed(() => {
  const st = state.value
  if (phase.value === 'idle') return null
  const t0 = st.started_at
  if (!t0 || !props.now) return null
  const e = props.now - t0
  return e >= 0 ? e : null
})
const elapsedText = computed(() => (elapsed.value === null ? '' : fmtDuration(elapsed.value)))

// 静态配置（llama-server 命令行解析）
const cfgRows = computed(() => {
  const f = props.flags || {}
  const out = []
  if (f.spec_type) out.push([t('llamaState.spec_decoding'), `${f.spec_type}×${f.spec_draft_n_max ?? '?'}`])
  if (f.cache_type_k || f.cache_type_v) out.push([t('llamaState.kv_cache'), `${f.cache_type_k || '—'} / ${f.cache_type_v || '—'}`])
  if (f.batch) out.push([t('llamaState.batch_size'), `${f.batch}${f.ubatch ? ' / ' + f.ubatch : ''}`])
  if (f.n_gpu_layers) out.push([t('llamaState.gpu_layers'), f.n_gpu_layers])
  return out
})
</script>

<style scoped>
.state-card { padding: 12px 16px; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; }
.state-card.active { border-color: color-mix(in srgb, var(--cyan) 35%, transparent); box-shadow: 0 0 12px color-mix(in srgb, var(--cyan) 15%, transparent); }
.head { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
.phase { font-size: 16px; font-weight: 700; }
.lv-cyan { color: var(--cyan); text-shadow: 0 0 10px color-mix(in srgb, var(--cyan) 50%, transparent); }
.lv-green { color: var(--green); text-shadow: 0 0 10px color-mix(in srgb, var(--green) 50%, transparent); }
.elapsed { margin-left: auto; color: var(--cyan); }
.progress-wrap { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.progress-wrap .bar { flex: 1; }
.stat3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 4px 0; }
.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 10px;
  background: color-mix(in srgb, var(--text-dim) 6%, transparent);
  border: 1px solid color-mix(in srgb, var(--text-dim) 12%, transparent);
  border-radius: 8px;
}
.s-label { font-size: 10px; color: var(--text-faint); letter-spacing: 1px; }
.s-val { font-size: 18px; font-weight: 700; line-height: 1.15; }
.s-val.cyan { color: var(--cyan); text-shadow: 0 0 10px color-mix(in srgb, var(--cyan) 40%, transparent); }
.s-val.green { color: var(--green); text-shadow: 0 0 10px color-mix(in srgb, var(--green) 40%, transparent); }
.s-val.dim { color: var(--text-dim); }
.s-unit { font-size: 10px; color: var(--text-faint); }
.kv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }
.idle-note { color: var(--text-faint); font-size: 12px; padding: 6px 0; }
.last-task { line-height: 1.6; }
.cfg-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid color-mix(in srgb, var(--text-dim) 12%, transparent);
}
.cfg { display: inline-flex; gap: 6px; font-size: 10px; }
.cfg-k { color: var(--text-faint); }
.cfg-v { color: var(--text-dim); }

/* Slot navigation */
.slot-nav {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 4px;
}
.slot-indicator {
  font-size: 12px;
  color: var(--text-dim);
  font-weight: 500;
}
.slot-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--card-border);
  border-radius: 4px;
  background: color-mix(in srgb, var(--card-bg) 55%, transparent);
  color: var(--text-dim);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background 0.15s;
}
.slot-btn:hover:not(:disabled) {
  color: var(--cyan);
  border-color: var(--card-border-hover);
  background: color-mix(in srgb, var(--cyan) 8%, transparent);
}
.slot-btn:active:not(:disabled) {
  background: color-mix(in srgb, var(--cyan) 15%, transparent);
}
.slot-btn:focus-visible {
  outline: 2px solid var(--cyan);
  outline-offset: 1px;
}
.slot-btn:disabled {
  opacity: 0.3;
  cursor: default;
}
</style>
