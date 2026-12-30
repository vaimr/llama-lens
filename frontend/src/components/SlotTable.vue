<template>
  <div class="slots">
    <div v-for="slot in slots" :key="slot.id" class="slot glass">
      <div class="panel-head">
        <span class="panel-title">{{ t('slotA11y.slot', { n: slot.id + 1 }) }}</span>
        <span class="badge" :class="slot.is_processing ? 'ok' : 'dim'">
          {{ slot.is_processing ? t('slotTable.processing') : t('slotTable.idle') }}
        </span>
      </div>

      <div class="grid2">
        <div class="kv"><span class="k">{{ t('slotTable.task_id') }}</span><span class="v mono">#{{ slot.id_task ?? '—' }}<CopyButton v-if="slot.id_task !== null && slot.id_task !== undefined && slot.id_task >= 0" :value="String(slot.id_task)" /></span></div>
        <div class="kv"><span class="k">n_ctx</span><span class="v mono">{{ fmtNum(slot.n_ctx) }}</span></div>
        <div class="kv"><span class="k">{{ t('slotA11y.prompt_tokens') }}</span><span class="v mono">{{ fmtNum(slot.n_prompt_tokens) }}</span></div>
        <div class="kv"><span class="k">{{ t('slotTable.processed_cached') }}</span><span class="v mono">{{ fmtNum(slot.n_prompt_tokens_processed) }} / {{ fmtNum(slot.n_prompt_tokens_cache) }}</span></div>
        <div class="kv"><span class="k">{{ t('slotTable.decoded') }}</span><span class="v mono">{{ fmtNum(slot.n_decoded) }}</span></div>
        <div class="kv"><span class="k">{{ t('slotTable.remaining') }}</span><span class="v mono">{{ fmtNum(slot.n_remain) }}</span></div>
        <div class="kv">
          <span class="k">{{ t('slotTable.context_usage') }}</span>
          <span class="v mono" :class="ctxClass(slot)">{{ ctxText(slot) }}</span>
        </div>
        <div class="kv"><span class="k">{{ t('slotTable.speculative_decoding') }}</span><span class="v mono">{{ slot.speculative ? t('slotTable.enabled') : '—' }}</span></div>
        <div v-if="draftRate(slot) !== null" class="kv"><span class="k">{{ t('slotTable.draft_acceptance') }}</span><span class="v mono">{{ draftRate(slot).toFixed(1) }}%{{ draftRoundsSuffix(slot) }}</span></div>
        <div v-if="slot.ttft_s !== null && slot.ttft_s !== undefined" class="kv"><span class="k">{{ t('slotTable.ttft') }}</span><span class="v mono">{{ Number(slot.ttft_s).toFixed(2) }} s</span></div>
      </div>

      <div v-if="contextSegments(slot).length" class="ctx-composition">
        <div class="ctx-bar" role="img" :aria-label="compositionLabel(slot)">
          <i
            v-for="seg in contextSegments(slot)"
            :key="seg.key"
            class="ctx-seg"
            :class="'seg-' + seg.key"
            :style="{ width: seg.pct + '%' }"
            :title="`${t('slotTable.seg_' + seg.key)}: ${fmtNum(seg.value)}`"
            aria-hidden="true"
          ></i>
        </div>
        <div class="ctx-legend mono">
          <span v-for="seg in contextSegments(slot)" :key="seg.key" class="ctx-legend-item">
            <i class="ctx-dot" :class="'seg-' + seg.key"></i>{{ t('slotTable.seg_' + seg.key) }} {{ fmtNum(seg.value) }}
          </span>
        </div>
      </div>

      <div v-if="hasDraftDetail(slot)" class="draft-detail">
        <div v-if="acceptPositions(slot).length" class="draft-block">
          <span class="k">{{ t('slotTable.accept_positions') }}</span>
          <div class="pos-hist" role="img" :aria-label="positionsLabel(slot)">
            <i
              v-for="(p, i) in acceptPositions(slot)"
              :key="i"
              class="pos-bar"
              :style="{ height: Math.max(2, Math.min(100, p * 100)) + '%' }"
              :title="`${t('slotTable.position_n', { n: i + 1 })} · ${(p * 100).toFixed(1)}%`"
              aria-hidden="true"
            ></i>
          </div>
        </div>
        <div v-if="acceptHistory(slot).length" class="draft-block">
          <span class="k">{{ t('slotTable.accept_history') }}</span>
          <div class="hist-strip" role="img" :aria-label="t('slotTable.accept_history')">
            <i
              v-for="(h, i) in acceptHistory(slot)"
              :key="i"
              class="hist-tick"
              :style="{ height: histHeight(slot, h) + '%' }"
              aria-hidden="true"
            ></i>
          </div>
        </div>
        <div v-if="tokensPerStep(slot) !== null" class="kv">
          <span class="k">{{ t('slotTable.tokens_per_step') }}</span>
          <span class="v mono tokens-step">{{ tokensPerStep(slot).toFixed(2) }}</span>
        </div>
      </div>

      <div v-if="hitParts(slot).length" class="kv">
        <span class="k">{{ t('slotTable.cache_hit') }}</span>
        <span class="v mono">
          <template v-for="(p, i) in hitParts(slot)" :key="p[0]"><span v-if="i > 0" class="faint"> · </span>{{ p[0] }} {{ (p[1] * 100).toFixed(1) }}%</template>
        </span>
      </div>

      <div class="kv">
        <span class="k">{{ t('slotTable.speed') }}</span>
        <span class="v mono">
          <span style="color: var(--cyan)">gen {{ (slot.gen_speed_tps || 0).toFixed(1) }} t/s</span>
          <span class="faint"> · </span>
          <span style="color: var(--green)">prompt {{ (slot.prompt_speed_tps || 0).toFixed(1) }} t/s</span>
        </span>
      </div>

      <div class="collapse-head" :class="{ open: openSlots.has(slot.id) }" @click="toggle(slot.id)">
        <span class="arrow">▸</span> {{ t('slotTable.sampling_params') }}（{{ paramRows(slot).length }}）
      </div>
      <div class="collapse-body" :class="{ open: openSlots.has(slot.id) }">
        <div class="params">
          <div v-for="[k, v] in paramRows(slot)" :key="k" class="flag">
            <span class="fk mono">{{ k }}</span>
            <span class="fv mono">{{ v }}</span>
          </div>
        </div>
      </div>
    </div>
    <div v-if="!slots.length" class="glass placeholder"><span class="icon">⌁</span>{{ t('slotTable.no_data') }}</div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { fmtNum } from '../utils'
import { t } from '../i18n'
import CopyButton from './CopyButton.vue'

const props = defineProps({
  slots: { type: Array, default: () => [] }
})

const openSlots = ref(new Set())

function toggle(id) {
  const s = new Set(openSlots.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  openSlots.value = s
}

// --- Per-slot derived values (design D9: each card reads its OWN slot, not slots[0]) ---
function ctxText(slot) {
  if (slot.ctx_pct === null || slot.ctx_pct === undefined) return '—'
  return `${fmtNum(slot.ctx_used)} (${slot.ctx_pct.toFixed(1)}%)`
}
function ctxClass(slot) {
  const p = slot.ctx_pct
  if (p === null || p === undefined) return ''
  if (p >= 90) return 'lv-danger'
  if (p >= 80) return 'lv-warn'
  return ''
}

function paramRows(slot) {
  const p = slot.params || {}
  const rows = []
  for (const [k, v] of Object.entries(p)) {
    if (v === null || v === undefined || v === '' || v === false) continue
    if (k === 'speculative' || k === 'timings_per_token' || k === 'post_sampling_probs') continue
    if (typeof v === 'object') {
      for (const [k2, v2] of Object.entries(v)) {
        if (v2 === null || v2 === undefined || v2 === '' || v2 === false) continue
        rows.push([`${k}.${k2}`, v2])
      }
    } else {
      rows.push([k, v])
    }
  }
  return rows
}

// --- Draft acceptance rate (design D7): basalt-native fields win when drafts
// were offered; else the gufo vocabulary (draft_proposed/draft_accepted) when
// drafts were proposed. The two vocabularies are disjoint in practice and the
// priority order keeps them disjoint by construction — one vocabulary per slot.
function draftRate(slot) {
  const offered = slot.drafts_offered
  const accepted = slot.drafts_accepted
  if (offered !== null && offered !== undefined && offered > 0) {
    if (accepted === null || accepted === undefined) return null
    return (accepted / offered) * 100
  }
  const proposed = slot.draft_proposed
  const gAccepted = slot.draft_accepted
  if (proposed !== null && proposed !== undefined && proposed > 0) {
    if (gAccepted === null || gAccepted === undefined) return null
    return (gAccepted / proposed) * 100
  }
  return null
}
// gufo draft-rounds count, rendered alongside acceptance only while the gufo
// vocabulary is active (basalt fields present → nothing, one vocabulary per slot).
// Rendered as a plain suffix string so basalt rows stay byte-identical.
function draftRounds(slot) {
  const offered = slot.drafts_offered
  if (offered !== null && offered !== undefined && offered > 0) return null
  const proposed = slot.draft_proposed
  if (proposed === null || proposed === undefined || proposed <= 0) return null
  const r = slot.draft_rounds
  return typeof r === 'number' && Number.isFinite(r) && r >= 0 ? r : null
}
function draftRoundsSuffix(slot) {
  const r = draftRounds(slot)
  if (r === null) return ''
  return ` · ${t('slotTable.draft_rounds', { n: r })}`
}
// Context composition stacked bar (design D-4): only segments the backend
// actually supplies are rendered; unknown cached count is hidden, never zero-filled.
function isCount(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
}
function contextSegments(slot) {
  const defs = [
    ['cached', slot.n_prompt_tokens_cache],
    ['read', slot.n_prompt_tokens_processed],
    ['generated', slot.n_decoded]
  ]
  const segs = []
  for (const [key, v] of defs) {
    if (isCount(v)) segs.push({ key, value: v })
  }
  const total = segs.reduce((a, s) => a + s.value, 0)
  if (total <= 0) return []
  return segs.map((s) => ({ ...s, pct: (s.value / total) * 100 }))
}

// Localized textual alternative for the composition strip (design D6):
// "Context composition for slot N: Cached 400 · Prompt read 600 · …".
function compositionLabel(slot) {
  const segs = contextSegments(slot)
  if (!segs.length) return t('slotTable.context_composition')
  const summary = segs.map((s) => `${t('slotTable.seg_' + s.key)} ${fmtNum(s.value)}`).join(' · ')
  return t('slotA11y.composition_label', { n: slot.id + 1, summary })
}
// Localized textual alternative for the acceptance-by-position histogram.
function positionsLabel(slot) {
  const pos = acceptPositions(slot)
  if (!pos.length) return t('slotTable.accept_positions')
  const summary = pos
    .map((p, i) => t('slotA11y.position_value', { position: i + 1, value: fmtNum(p * 100, 1) }))
    .join(' · ')
  return t('slotA11y.histogram_label', { n: slot.id + 1, summary })
}

// Speculative-decoding detail (design D-5): presence-gated; absent fields
// render nothing, so a no-draft slot looks exactly as before.
function acceptPositions(slot) {
  const arr = slot.accept_pos
  if (!Array.isArray(arr)) return []
  return arr.filter((v) => typeof v === 'number' && Number.isFinite(v))
}
function acceptHistory(slot) {
  const arr = slot.accept_hist
  if (!Array.isArray(arr)) return []
  return arr.filter((v) => typeof v === 'number' && Number.isFinite(v))
}
function histHeight(slot, v) {
  const max = Math.max(...acceptHistory(slot), 0)
  if (max <= 0) return 0
  return Math.max(4, Math.min(100, (v / max) * 100))
}
function acceptanceFraction(slot) {
  const offered = slot.drafts_offered
  const accepted = slot.drafts_accepted
  if (typeof offered === 'number' && offered > 0 &&
      typeof accepted === 'number' && Number.isFinite(accepted)) {
    return accepted / offered
  }
  // gufo vocabulary (only when basalt fields do not win — same priority as draftRate)
  const proposed = slot.draft_proposed
  const gAccepted = slot.draft_accepted
  if (typeof proposed === 'number' && proposed > 0 &&
      typeof gAccepted === 'number' && Number.isFinite(gAccepted)) {
    return gAccepted / proposed
  }
  const pos = acceptPositions(slot)
  if (!pos.length) return null
  return pos.reduce((a, b) => a + b, 0) / pos.length
}
function tokensPerStep(slot) {
  const dl = slot.draft_len
  if (typeof dl !== 'number' || !Number.isFinite(dl) || dl < 0) return null
  const acc = acceptanceFraction(slot)
  if (acc === null) return null
  return 1 + dl * acc
}
function hasDraftDetail(slot) {
  return acceptPositions(slot).length > 0 ||
    acceptHistory(slot).length > 0 ||
    tokensPerStep(slot) !== null
}
// Cache-hit breakdown: hit.vram / hit.peer / hit.cpu — 0–1 fractions, rendered as %
function hitParts(slot) {
  const h = slot.hit
  if (!h || typeof h !== 'object') return []
  const parts = []
  for (const k of ['vram', 'peer', 'cpu']) {
    if (h[k] !== null && h[k] !== undefined) parts.push([k, h[k]])
  }
  return parts
}
</script>

<style scoped>
.slots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 12px; }
.slot { padding: 12px 16px; }
.panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.panel-title { font-size: 11px; color: var(--text-dim); letter-spacing: 1px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; margin-bottom: 4px; }
.params { display: grid; grid-template-columns: repeat(2, 1fr); gap: 2px 18px; margin: 4px 0 8px; }
.flag { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; padding: 1px 0; }
.fk { color: var(--text-dim); }
.fv { color: var(--text); text-align: right; word-break: break-all; }
.ctx-composition { margin: 6px 0; }
.ctx-bar {
  display: flex;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: color-mix(in srgb, var(--text-dim) 12%, transparent);
}
.ctx-seg { display: block; height: 100%; }
.ctx-seg.seg-cached, .ctx-dot.seg-cached { background: var(--cyan); }
.ctx-seg.seg-read, .ctx-dot.seg-read { background: var(--amber); }
.ctx-seg.seg-generated, .ctx-dot.seg-generated { background: var(--green); }
.ctx-legend { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 3px; font-size: 10px; color: var(--text-faint); }
.ctx-legend-item { display: inline-flex; align-items: center; gap: 4px; }
.ctx-dot { display: inline-block; width: 7px; height: 7px; border-radius: 2px; }
.draft-detail { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
.draft-block { display: flex; align-items: flex-end; gap: 10px; }
.draft-block .k { font-size: 11px; color: var(--text-faint); flex: none; }
.pos-hist, .hist-strip {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 26px;
  flex: 1;
  min-width: 0;
}
.pos-bar {
  flex: 1;
  min-width: 3px;
  max-width: 12px;
  background: var(--green);
  border-radius: 1px 1px 0 0;
}
.hist-tick { flex: 1; min-width: 1px; background: var(--cyan); opacity: 0.55; border-radius: 1px 1px 0 0; }
</style>
