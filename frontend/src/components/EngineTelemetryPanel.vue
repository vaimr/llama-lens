<template>
  <div v-if="hasAny" class="engine glass">
    <div class="panel-head">
      <span v-if="stateText" class="badge small" :class="stateClass">{{ stateText }}</span>
      <span v-if="st.engine" class="head-meta mono small">
        <span class="dim">{{ t('enginePanel.engine_version') }}</span> {{ st.engine }}
      </span>
      <span v-if="uptimeText" class="head-meta mono small">
        <span class="dim">{{ t('enginePanel.uptime') }}</span> {{ uptimeText }}
      </span>
    </div>

    <div v-if="loadingPct !== null" class="progress-wrap">
      <div class="bar"><i class="green" :style="{ width: loadingPct + '%' }"></i></div>
      <span class="mono small dim">{{ loadingPct.toFixed(0) }}%</span>
    </div>

    <div class="engine-grid">
      <div v-if="statusRows.length" class="block">
        <div class="block-title">{{ t('enginePanel.status') }}</div>
        <div class="kv-grid">
          <div v-for="r in statusRows" :key="r[0]" class="kv">
            <span class="k">{{ r[0] }}</span><span class="v mono">{{ r[1] }}</span>
          </div>
        </div>
      </div>

      <div v-if="concurrencyItems.length" class="block">
        <div class="block-title">{{ t('enginePanel.concurrency') }}</div>
        <div class="chips">
          <span v-for="c in concurrencyItems" :key="c.key" class="chip mono">
            <span class="chip-k">{{ c.label }}</span> {{ c.value }}
          </span>
        </div>
      </div>

      <div v-if="kvText" class="block">
        <div class="block-title">{{ t('enginePanel.kv_cache') }}</div>
        <div class="kv">
          <span class="k">{{ t('enginePanel.kv_used') }}</span>
          <span class="v mono">{{ kvText }}</span>
        </div>
      </div>
    </div>

    <div v-if="capabilityItems.length" class="block">
      <div class="block-title">{{ t('enginePanel.capabilities') }}</div>
      <div class="kv-grid">
        <div v-for="c in capabilityItems" :key="c.key" class="kv">
          <span class="k">{{ c.label }}</span><span class="v mono small">{{ c.value }}</span>
        </div>
      </div>
    </div>

    <div v-if="totalsRows.length" class="block">
      <div class="block-title">{{ t('enginePanel.totals_since_start') }}</div>
      <div class="kv-grid">
        <div v-for="r in totalsRows" :key="r[0]" class="kv">
          <span class="k">{{ r[0] }}</span><span class="v mono">{{ r[1] }}</span>
        </div>
      </div>
    </div>

    <div v-if="bestRows.length" class="block">
      <div class="block-title">{{ t('enginePanel.best_since_start') }}</div>
      <div class="kv-grid">
        <div v-for="r in bestRows" :key="r[0]" class="kv" :title="r[2]">
          <span class="k">{{ r[0] }}</span><span class="v mono">{{ r[1] }}</span>
        </div>
      </div>
    </div>

    <div v-if="gapsInfo" class="block">
      <div class="block-title">{{ t('enginePanel.decode_pauses') }}</div>
      <div class="kv">
        <span class="k">{{ t('enginePanel.gap_max') }}</span>
        <span class="v mono">{{ gapsInfo.max !== null ? Math.round(gapsInfo.max) + ' ms' : '—' }}</span>
      </div>
      <div v-if="gapsInfo.parts.length" class="kv">
        <span class="k">{{ t('enginePanel.gap_causes') }}</span>
        <span class="v mono small">{{ gapsInfo.parts.join(' · ') }}</span>
      </div>
    </div>

    <div v-if="conversationRows.length" class="block">
      <div class="block-title">{{ t('enginePanel.conversation_cache') }}</div>
      <div class="kv-grid">
        <div v-for="r in conversationRows" :key="r[0]" class="kv">
          <span class="k">{{ r[0] }}</span><span class="v mono">{{ r[1] }}</span>
        </div>
      </div>
    </div>

    <div v-if="showQueue" class="block">
      <div class="block-title">{{ t('enginePanel.queue') }}</div>
      <table v-if="queueRows.length" class="req-tbl">
        <thead>
          <tr>
            <th>{{ t('enginePanel.th_api') }}</th>
            <th class="num">{{ t('enginePanel.th_prompt') }}</th>
            <th class="num">{{ t('enginePanel.th_waiting') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(q, i) in queueRows" :key="i">
            <td class="mono">{{ q.api || '—' }}</td>
            <td class="num mono">{{ isNum(q.prompt_tokens) ? fmtTokens(q.prompt_tokens) : '—' }}</td>
            <td class="num mono">{{ isNum(q.waited_s) ? fmtDuration(q.waited_s) : '—' }}</td>
          </tr>
        </tbody>
      </table>
      <div v-else class="dim small">{{ t('enginePanel.queue_waiting', { n: queuedCount ?? 0 }) }}</div>
    </div>

    <div v-if="requests.length" class="block">
      <div class="block-title">{{ t('enginePanel.recent_requests') }}</div>
      <div class="tbl-wrap">
        <table class="req-tbl">
          <thead>
            <tr>
              <th>{{ t('enginePanel.th_time') }}</th>
              <th>{{ t('enginePanel.th_id') }}</th>
              <th>{{ t('enginePanel.th_slot') }}</th>
              <th>{{ t('enginePanel.th_endpoint') }}</th>
              <th class="num">{{ t('enginePanel.th_duration') }}</th>
              <th v-if="showPrompt" class="num">{{ t('enginePanel.th_prompt') }}</th>
              <th v-if="showHit" class="num">{{ t('enginePanel.th_cache') }}</th>
              <th v-if="showPrefill" class="num">{{ t('enginePanel.th_prefill') }}</th>
              <th v-if="showTtft" class="num">{{ t('enginePanel.th_ttft') }}</th>
              <th class="num">{{ t('enginePanel.th_output') }}</th>
              <th class="num">{{ t('enginePanel.th_rate') }}</th>
              <th v-if="showDraft" class="num">{{ t('enginePanel.th_draft') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in requests" :key="r.id || i">
              <td class="mono">{{ isNum(r.time) ? fmtTimeShort(r.time) : '—' }}</td>
              <td class="mono">{{ r.id || '—' }}</td>
              <td class="mono dim">{{ slotLabel(r.slot) }}</td>
              <td class="mono">{{ endpointText(r.path) }}</td>
              <td class="num mono">{{ isNum(r.duration_s) ? Number(r.duration_s).toFixed(1) + ' s' : '—' }}</td>
              <td v-if="showPrompt" class="num mono" :title="isNum(r.prompt_tokens) ? fmtNum(r.prompt_tokens) : ''">{{ isNum(r.prompt_tokens) ? fmtTokens(r.prompt_tokens) : '—' }}</td>
              <td v-if="showHit" class="num mono">{{ hitText(r) }}</td>
              <td v-if="showPrefill" class="num mono">{{ prefillText(r) }}</td>
              <td v-if="showTtft" class="num mono">{{ isNum(r.ttft_s) ? Number(r.ttft_s).toFixed(2) + ' s' : '—' }}</td>
              <td class="num mono">{{ isNum(r.output_tokens) ? fmtTokens(r.output_tokens) : '—' }}</td>
              <td class="num mono">{{ isNum(r.decode_tok_s) ? Number(r.decode_tok_s).toFixed(1) : '—' }}</td>
              <td v-if="showDraft" class="num mono">{{ draftText(r) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fmtNum, fmtTokens, fmtBytes, fmtDuration, fmtTimeShort } from '../utils'
import { t } from '../i18n'

const props = defineProps({
  status: { type: Object, default: () => ({}) },
  telemetry: { type: Object, default: () => ({}) },
  modelStatus: { type: String, default: '' },
  now: { type: Number, default: 0 }
})

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const nonEmpty = (o) => !!(o && typeof o === 'object' && Object.keys(o).length > 0)

const st = computed(() => props.status || {})
const tm = computed(() => props.telemetry || {})
const live = computed(() => tm.value.live || {})
const concurrency = computed(() => st.value.concurrency || {})

const hasAny = computed(() => nonEmpty(st.value) || nonEmpty(tm.value))

const stateKey = computed(() => {
  if (st.value.asleep) return 'asleep'
  if (st.value.loading) return 'loading'
  if (st.value.loaded === false) return 'unloaded'
  if (st.value.loaded === true) return 'loaded'
  if (props.modelStatus) return props.modelStatus
  return ''
})
const stateText = computed(() => {
  const k = stateKey.value
  if (!k) return ''
  const key = `enginePanel.state_${k}`
  const txt = t(key)
  return txt === key ? k : txt
})
const stateClass = computed(() => {
  if (stateKey.value === 'loaded') return 'ok'
  if (stateKey.value === 'loading') return 'warn'
  return 'dim'
})

const uptimeText = computed(() => {
  if (isNum(st.value.uptime_s)) return fmtDuration(st.value.uptime_s)
  if (isNum(st.value.started) && isNum(props.now) && props.now > st.value.started) {
    return fmtDuration(props.now - st.value.started)
  }
  return ''
})

const loadingPct = computed(() => {
  const load = st.value.load
  if (!load || typeof load !== 'object') return null
  for (const k of ['percent', 'pct', 'progress']) {
    if (isNum(load[k])) return Math.max(0, Math.min(100, load[k]))
  }
  return null
})

const statusRows = computed(() => {
  const rows = []
  const c = st.value.context || {}
  if (isNum(c.native)) rows.push([t('enginePanel.context_native'), fmtNum(c.native)])
  if (isNum(c.elastic_kv_ceiling)) {
    rows.push([t('enginePanel.elastic_ceiling'), fmtNum(c.elastic_kv_ceiling)])
  }
  return rows
})

const concurrencyItems = computed(() => {
  const c = concurrency.value
  const lv = live.value
  const pick = (...vals) => {
    for (const v of vals) if (isNum(v)) return v
    return null
  }
  const defs = [
    ['serving', t('enginePanel.serving'), pick(c.serving)],
    ['requested', t('enginePanel.requested'), pick(c.requested)],
    ['running', t('enginePanel.running'), pick(c.running, lv.slots && lv.slots.active)],
    ['queued', t('enginePanel.queued'), pick(c.queued, lv.queued, lv.slots && lv.slots.queue_depth)],
    ['preempted', t('enginePanel.preempted'), pick(c.preempted, lv.preempted)],
    ['preemptions', t('enginePanel.preemptions'), pick(c.preemptions)]
  ]
  return defs.filter(([, , v]) => v !== null).map(([key, label, value]) => ({ key, label, value }))
})

const kvText = computed(() => {
  const kv = live.value.kv
  if (!kv || !isNum(kv.used_tokens) || !isNum(kv.capacity_tokens) || kv.capacity_tokens <= 0) return ''
  const pct = (kv.used_tokens / kv.capacity_tokens) * 100
  return `${fmtNum(kv.used_tokens)} / ${fmtNum(kv.capacity_tokens)} (${pct.toFixed(1)}%)`
})

const capabilityItems = computed(() => {
  const items = []
  const vision = st.value.vision
  if (vision && typeof vision === 'object') {
    const ok = vision.available === true && vision.enabled !== false
    items.push({
      key: 'vision',
      label: t('enginePanel.vision'),
      value: ok ? t('enginePanel.available') : t('enginePanel.unavailable')
    })
  }
  const so = st.value.structured_output
  if (so && typeof so === 'object') {
    const parts = []
    if (Array.isArray(so.formats) && so.formats.length) parts.push(so.formats.join(', '))
    if (so.method) parts.push(`(${so.method})`)
    if (parts.length) {
      items.push({ key: 'structured_output', label: t('enginePanel.structured_output'), value: parts.join(' ') })
    }
  }
  if (Array.isArray(st.value.dialects) && st.value.dialects.length) {
    items.push({ key: 'dialects', label: t('enginePanel.dialects'), value: st.value.dialects.join(', ') })
  }
  return items
})

const fmtMs = (ms) => {
  if (!isNum(ms)) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return fmtDuration(ms / 1000)
}

const totalsRows = computed(() => {
  const tt = tm.value.totals
  if (!tt || typeof tt !== 'object') return []
  if (!isNum(tt.requests) && !isNum(tt.prompt)) return []
  const rows = []
  if (isNum(tt.requests)) rows.push([t('enginePanel.requests'), fmtNum(tt.requests)])
  if (isNum(tt.prompt)) rows.push([t('enginePanel.prompt_tokens'), fmtNum(tt.prompt)])
  if (isNum(tt.reused)) {
    let v = fmtNum(tt.reused)
    if (isNum(tt.prompt) && tt.prompt > 0) v += ` (${(tt.reused / tt.prompt * 100).toFixed(1)}%)`
    rows.push([t('enginePanel.reused_cache'), v])
  }
  if (isNum(tt.written)) rows.push([t('enginePanel.written_tokens'), fmtNum(tt.written)])
  if (isNum(tt.prompt_ms)) rows.push([t('enginePanel.time_reading'), fmtMs(tt.prompt_ms)])
  if (isNum(tt.decode_ms)) rows.push([t('enginePanel.time_generating'), fmtMs(tt.decode_ms)])
  if (isNum(tt.written) && isNum(tt.decode_ms) && tt.decode_ms > 0) {
    rows.push([t('enginePanel.avg_decode'), `${(tt.written / (tt.decode_ms / 1000)).toFixed(1)} t/s`])
  }
  if (isNum(tt.prompt) && isNum(tt.reused) && isNum(tt.prompt_ms) && tt.prompt_ms > 0) {
    const read = Math.max(0, tt.prompt - tt.reused)
    rows.push([t('enginePanel.avg_read'), `${(read / (tt.prompt_ms / 1000)).toFixed(0)} t/s`])
  }
  if (isNum(tt.since) && tt.since > 0) {
    rows.push([t('enginePanel.counting_since'), new Date(tt.since * 1000).toLocaleString()])
  }
  return rows
})

const bestRows = computed(() => {
  const b = tm.value.best
  if (!b || typeof b !== 'object') return []
  const rows = []
  if (b.decode && isNum(b.decode.tok_s)) {
    const extra = b.decode.id ? ` · ${b.decode.id}` : ''
    rows.push([t('enginePanel.best_decode'), `${Number(b.decode.tok_s).toFixed(1)} t/s${extra}`, b.decode.id || ''])
  }
  if (b.prefill && isNum(b.prefill.tok_s)) {
    const extra = b.prefill.id ? ` · ${b.prefill.id}` : ''
    rows.push([t('enginePanel.best_prefill'), `${fmtNum(b.prefill.tok_s)} t/s${extra}`, b.prefill.id || ''])
  }
  return rows
})

const gapsInfo = computed(() => {
  const g = tm.value.gaps
  if (!g || typeof g !== 'object') return null
  const counts = g.counts && typeof g.counts === 'object' ? g.counts : {}
  const parts = Object.entries(counts)
    .filter(([, v]) => isNum(v) && v > 0)
    .map(([k, v]) => `${k} ${fmtNum(v)}`)
  const max = isNum(g.gap_max_ms) && g.gap_max_ms > 0 ? g.gap_max_ms : null
  if (!parts.length && max === null) return null
  return { max, parts }
})

const conversationRows = computed(() => {
  const c = tm.value.conversation
  if (!c || typeof c !== 'object') return []
  const rows = []
  const pos = (v) => isNum(v) && v > 0
  if (pos(c.parked)) rows.push([t('enginePanel.parked'), fmtNum(c.parked)])
  if (pos(c.bytes)) rows.push([t('enginePanel.cache_bytes'), fmtBytes(c.bytes)])
  if (pos(c.evictions)) rows.push([t('enginePanel.evictions'), fmtNum(c.evictions)])
  if (pos(c.refused)) rows.push([t('enginePanel.refused'), fmtNum(c.refused)])
  if (pos(c.restored)) {
    let v = fmtNum(c.restored)
    if (isNum(c.restored_ms)) v += ` · ${Math.round(c.restored_ms)} ms`
    rows.push([t('enginePanel.restored'), v])
  }
  return rows
})

const queuedCount = computed(() => {
  const c = concurrency.value.queued
  if (isNum(c)) return c
  if (isNum(live.value.queued)) return live.value.queued
  const s = live.value.slots
  if (s && isNum(s.queue_depth)) return s.queue_depth
  return null
})
const queueRows = computed(() => (Array.isArray(live.value.queue) ? live.value.queue : []))
const showQueue = computed(() => queueRows.value.length > 0 || (isNum(queuedCount.value) && queuedCount.value > 0))

const requests = computed(() => (Array.isArray(tm.value.requests) ? tm.value.requests : []))
const showPrompt = computed(() => requests.value.some((r) => isNum(r.prompt_tokens)))
const showHit = computed(() => requests.value.some((r) => isNum(r.reused) && isNum(r.prompt_tokens) && r.prompt_tokens > 0))
const showTtft = computed(() => requests.value.some((r) => isNum(r.ttft_s)))
const showDraft = computed(() => requests.value.some((r) => isNum(r.drafts_offered) && r.drafts_offered > 0 && isNum(r.drafts_accepted)))
const readRate = (r) => {
  if (!r || !isNum(r.prompt_tokens) || !isNum(r.reused) || !isNum(r.prompt_ms) || r.prompt_ms <= 0) return null
  const read = Math.max(0, r.prompt_tokens - Math.min(r.reused, r.prompt_tokens))
  if (read <= 0) return null
  return read / (r.prompt_ms / 1000)
}
const showPrefill = computed(() => requests.value.some((r) => readRate(r) !== null))

const slotLabel = (slot) => (isNum(slot) ? t('enginePanel.slot_n', { n: slot + 1 }) : '—')
const endpointText = (path) => (path ? String(path).replace(/^\/v1\//, '') : '—')
const hitText = (r) => {
  if (!isNum(r.reused) || !isNum(r.prompt_tokens) || r.prompt_tokens <= 0) return '—'
  return `${Math.round(r.reused / r.prompt_tokens * 100)}%`
}
const prefillText = (r) => {
  const rate = readRate(r)
  if (rate === null) return '—'
  return fmtTokens(rate)
}
const draftText = (r) => {
  if (!isNum(r.drafts_offered) || r.drafts_offered <= 0 || !isNum(r.drafts_accepted)) return '—'
  return `${Math.round(r.drafts_accepted / r.drafts_offered * 100)}%`
}
</script>

<style scoped>
.engine { padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; }
.panel-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.head-meta { color: var(--text); }
.progress-wrap { display: flex; align-items: center; gap: 8px; }
.progress-wrap .bar { flex: 1; }
.engine-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 20px; }
.block { min-width: 0; }
.block-title {
  font-size: 10px;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--text-faint);
  margin-bottom: 4px;
}
.kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0 18px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: rgba(16, 24, 40, 0.55);
  font-size: 12px;
}
.chip-k { color: var(--text-dim); font-size: 10px; }
.tbl-wrap { overflow-x: auto; }
.req-tbl { width: 100%; border-collapse: collapse; font-size: 11px; }
.req-tbl th {
  text-align: left;
  color: var(--text-faint);
  font-weight: 500;
  padding: 3px 8px;
  border-bottom: 1px solid rgba(143, 163, 200, 0.15);
  white-space: nowrap;
}
.req-tbl td {
  padding: 3px 8px;
  border-bottom: 1px solid rgba(143, 163, 200, 0.07);
  white-space: nowrap;
  color: var(--text);
}
.req-tbl tr:last-child td { border-bottom: none; }
.req-tbl td.num, .req-tbl th.num { text-align: right; }
</style>
