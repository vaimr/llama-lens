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
      <span class="mono small dim">{{ formatPercent(loadingPct, 0) }}</span>
    </div>

    <div class="grp-row">
      <div v-if="statusRows.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.status') }}</div>
        <div class="stat-row">
          <div v-for="r in statusRows" :key="r[0]" class="stat">
            <div class="stat-k">{{ r[0] }}</div>
            <div class="stat-v mono">{{ r[1] }}</div>
          </div>
        </div>
      </div>

      <div v-if="concurrencyItems.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.concurrency') }}</div>
        <div class="stat-row">
          <div v-for="c in concurrencyItems" :key="c.key" class="stat">
            <div class="stat-k">{{ c.label }}</div>
            <div class="stat-v mono">{{ c.value }}</div>
          </div>
        </div>
      </div>

      <div v-if="kvText" class="grp">
        <div class="grp-title">{{ t('enginePanel.kv_cache') }}</div>
        <div class="stat-row">
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.kv_used') }}</div>
            <div class="stat-v mono">{{ kvText }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- gufo telemetry (add-gufo-support D7): one block per data group, each
         gated on its own key; namespaces are disjoint so no block ever
         coexists with its basalt counterpart. -->
    <div v-if="showGufoRow" class="grp-row">
      <div v-if="gufoKvText !== ''" class="grp">
        <div class="grp-title">{{ t('enginePanel.kv_cache') }}</div>
        <div class="stat-row">
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.kv_used') }}</div>
            <div class="stat-v mono">{{ gufoKvText }}</div>
          </div>
        </div>
      </div>

      <div v-if="gufoQueue" class="grp">
        <div class="grp-title">{{ t('enginePanel.queue') }}</div>
        <div v-if="gufoQueue.empty" class="stat-v mono empty-ok">{{ t('enginePanel.queue_empty') }}</div>
        <div v-else class="stat-row">
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.processing') }}</div>
            <div class="stat-v mono">{{ fmtNum(gufoQueue.processing) }}</div>
          </div>
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.deferred') }}</div>
            <div class="stat-v mono">{{ fmtNum(gufoQueue.deferred) }}</div>
          </div>
        </div>
      </div>

      <div v-if="gufoPrefixHit !== null" class="grp">
        <div class="grp-title">{{ t('enginePanel.prefix_cache') }}</div>
        <div class="stat-row">
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.hit_rate') }}</div>
            <div class="stat-v mono">{{ formatPercent(gufoPrefixHit * 100, 1) }}</div>
          </div>
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.queries') }}</div>
            <div class="stat-v mono">{{ fmtNum(gufoPrefixCache.queries) }}</div>
          </div>
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.hits') }}</div>
            <div class="stat-v mono">{{ fmtNum(gufoPrefixCache.hits) }}</div>
          </div>
        </div>
      </div>

      <div v-if="gufoLatencyRows.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.latency') }}</div>
        <div class="stat-row">
          <div v-for="r in gufoLatencyRows" :key="r[0]" class="stat">
            <div class="stat-k">{{ r[0] }}</div>
            <div class="stat-v mono">{{ r[1] }}</div>
          </div>
        </div>
      </div>

      <div v-if="gufoHealthRows.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.health') }}</div>
        <div class="stat-row">
          <div v-for="r in gufoHealthRows" :key="r[0]" class="stat">
            <div class="stat-k">{{ r[0] }}</div>
            <div class="stat-v mono">{{ r[1] }}</div>
          </div>
        </div>
      </div>

      <div v-if="gufoSpecRows.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.spec_decode') }}</div>
        <div class="stat-row">
          <div v-for="r in gufoSpecRows" :key="r[0]" class="stat">
            <div class="stat-k">{{ r[0] }}</div>
            <div class="stat-v mono">{{ r[1] }}</div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="capabilityItems.length" class="grp">
      <div class="grp-title">{{ t('enginePanel.capabilities') }}</div>
      <div class="stat-row">
        <div v-for="c in capabilityItems" :key="c.key" class="stat" :class="{ wide: c.wide }">
          <div class="stat-k">{{ c.label }}</div>
          <div class="stat-v mono small" :title="c.value">{{ c.value }}</div>
        </div>
      </div>
    </div>

    <div v-if="totalsRows.length" class="grp">
      <div class="grp-title">{{ t('enginePanel.totals_since_start') }}</div>
      <div class="stat-row dense">
        <div v-for="r in totalsRows" :key="r[0]" class="stat" :class="{ wide: r[2] }">
          <div class="stat-k">{{ r[0] }}</div>
          <div class="stat-v mono">{{ r[1] }}</div>
        </div>
      </div>
    </div>

    <div class="grp-row">
      <div v-if="bestRows.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.best_since_start') }}</div>
        <div class="stat-row">
          <div v-for="r in bestRows" :key="r[0]" class="stat" :title="r[2]">
            <div class="stat-k">{{ r[0] }}</div>
            <div class="stat-v mono">{{ r[1] }}</div>
          </div>
        </div>
      </div>

      <div v-if="gapsInfo" class="grp">
        <div class="grp-title">{{ t('enginePanel.decode_pauses') }}</div>
        <div class="stat-row">
          <div class="stat">
            <div class="stat-k">{{ t('enginePanel.gap_max') }}</div>
            <div class="stat-v mono">{{ gapsInfo.max !== null ? `${fmtNum(gapsInfo.max, 0)} ${t('units.ms')}` : '—' }}</div>
          </div>
        </div>
        <div v-if="gapsInfo.parts.length" class="stat causes">
          <div class="stat-k">{{ t('enginePanel.gap_causes') }}</div>
          <div class="stat-v mono small">{{ gapsInfo.parts.join(' · ') }}</div>
        </div>
      </div>

      <div v-if="conversationRows.length" class="grp">
        <div class="grp-title">{{ t('enginePanel.conversation_cache') }}</div>
        <div class="stat-row dense">
          <div v-for="r in conversationRows" :key="r[0]" class="stat">
            <div class="stat-k">{{ r[0] }}</div>
            <div class="stat-v mono">{{ r[1] }}</div>
          </div>
        </div>
      </div>

      <div v-if="showQueue" class="grp">
        <div class="grp-title">{{ t('enginePanel.queue') }}</div>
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
        <div v-else-if="queuedCount !== null && queuedCount > 0" class="dim small">{{ t('enginePanel.queue_waiting', { n: queuedCount }) }}</div>
        <div v-else class="stat-v mono empty-ok">{{ t('enginePanel.queue_empty') }}</div>
      </div>
    </div>

    <div v-if="requests.length" class="grp">
      <div class="grp-title">{{ t('enginePanel.recent_requests') }}</div>
      <RequestExplorer
        :requests="requests"
        :selected-id="selectedRequestId"
        @update:selected-id="$emit('update:selectedRequestId', $event)"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fmtNum, fmtTokens, fmtBytes, fmtDuration } from '../utils'
import { formatNumber, formatPercent, formatDateTime } from '../format'
import { t } from '../i18n'
import RequestExplorer from './RequestExplorer.vue'

const props = defineProps({
  status: { type: Object, default: () => ({}) },
  telemetry: { type: Object, default: () => ({}) },
  modelStatus: { type: String, default: '' },
  now: { type: Number, default: 0 },
  selectedRequestId: { type: String, default: '' }
})
const emit = defineEmits(['update:selectedRequestId'])

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const nonEmpty = (o) => !!(o && typeof o === 'object' && Object.keys(o).length > 0)

const st = computed(() => props.status || {})
const tm = computed(() => props.telemetry || {})
const live = computed(() => tm.value.live || {})
const concurrency = computed(() => st.value.concurrency || {})
// gufo telemetry namespace (add-gufo-support D5/D7): keys present only when
// the backend had data; absent entirely for llama.cpp/basalt hosts.
const gufo = computed(() => {
  const g = tm.value.gufo
  return g && typeof g === 'object' ? g : null
})

// The whole section hides when no backend supplied data. An empty namespaced
// object (e.g. telemetry = {gufo: {}}) carries no data and must not unhide it.
const hasAny = computed(() => {
  if (nonEmpty(st.value)) return true
  const keys = Object.keys(tm.value)
  if (keys.length === 1 && keys[0] === 'gufo') return nonEmpty(gufo.value)
  return keys.length > 0
})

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
  return `${fmtNum(kv.used_tokens)} / ${fmtNum(kv.capacity_tokens)} (${formatPercent(pct, 1)})`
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
    items.push({
      key: 'dialects',
      label: t('enginePanel.dialects'),
      value: st.value.dialects.join(', '),
      wide: true
    })
  }
  return items
})

const fmtMs = (ms) => {
  if (!isNum(ms)) return '—'
  if (ms < 1000) return `${fmtNum(ms, 0)} ${t('units.ms')}`
  return fmtDuration(ms / 1000)
}

const totalsRows = computed(() => {
  // gufo totals (D5): plain cumulative integers with locale grouping; the
  // basalt branch below stays untouched for basalt/llama.cpp hosts.
  const gt = gufo.value && gufo.value.totals
  if (gt && typeof gt === 'object') {
    const rows = []
    if (isNum(gt.prompt)) rows.push([t('enginePanel.prompt_tokens'), fmtNum(gt.prompt)])
    if (isNum(gt.cached)) rows.push([t('enginePanel.reused_cache'), fmtNum(gt.cached)])
    if (isNum(gt.predicted)) rows.push([t('enginePanel.written_tokens'), fmtNum(gt.predicted)])
    return rows
  }
  const tt = tm.value.totals
  if (!tt || typeof tt !== 'object') return []
  if (!isNum(tt.requests) && !isNum(tt.prompt)) return []
  const rows = []
  if (isNum(tt.requests)) rows.push([t('enginePanel.requests'), fmtNum(tt.requests)])
  if (isNum(tt.prompt)) rows.push([t('enginePanel.prompt_tokens'), fmtNum(tt.prompt)])
  if (isNum(tt.reused)) {
    let v = fmtNum(tt.reused)
    if (isNum(tt.prompt) && tt.prompt > 0) v += ` (${formatPercent(tt.reused / tt.prompt * 100, 1)})`
    rows.push([t('enginePanel.reused_cache'), v])
  }
  if (isNum(tt.written)) rows.push([t('enginePanel.written_tokens'), fmtNum(tt.written)])
  if (isNum(tt.prompt_ms)) rows.push([t('enginePanel.time_reading'), fmtMs(tt.prompt_ms)])
  if (isNum(tt.decode_ms)) rows.push([t('enginePanel.time_generating'), fmtMs(tt.decode_ms)])
  if (isNum(tt.written) && isNum(tt.decode_ms) && tt.decode_ms > 0) {
    rows.push([t('enginePanel.avg_decode'), `${formatNumber(tt.written / (tt.decode_ms / 1000), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('units.t_s')}`])
  }
  if (isNum(tt.prompt) && isNum(tt.reused) && isNum(tt.prompt_ms) && tt.prompt_ms > 0) {
    const read = Math.max(0, tt.prompt - tt.reused)
    rows.push([t('enginePanel.avg_read'), `${formatNumber(read / (tt.prompt_ms / 1000), { maximumFractionDigits: 0 })} ${t('units.t_s')}`])
  }
  if (isNum(tt.since) && tt.since > 0) {
    rows.push([t('enginePanel.counting_since'), formatDateTime(tt.since), true])
  }
  return rows
})

const bestRows = computed(() => {
  const b = tm.value.best
  if (!b || typeof b !== 'object') return []
  const rows = []
  if (b.decode && isNum(b.decode.tok_s)) {
    const extra = b.decode.id ? ` · ${b.decode.id}` : ''
    rows.push([t('enginePanel.best_decode'), `${formatNumber(b.decode.tok_s, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('units.t_s')}${extra}`, b.decode.id || ''])
  }
  if (b.prefill && isNum(b.prefill.tok_s)) {
    const extra = b.prefill.id ? ` · ${b.prefill.id}` : ''
    rows.push([t('enginePanel.best_prefill'), `${fmtNum(b.prefill.tok_s)} ${t('units.t_s')}${extra}`, b.prefill.id || ''])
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
    if (isNum(c.restored_ms)) v += ` · ${fmtNum(c.restored_ms, 0)} ${t('units.ms')}`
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
// Show the queue block only when the API actually reported queue state:
// a numeric depth or a queue array. Absent live data stays hidden.
const queueKnown = computed(() =>
  isNum(queuedCount.value) || Array.isArray(live.value.queue)
)
const showQueue = computed(() => queueRows.value.length > 0 || queueKnown.value)

const requests = computed(() => (Array.isArray(tm.value.requests) ? tm.value.requests : []))

// ---------------- gufo telemetry groups (D7) ----------------
// Per-block presence gating exactly like the basalt branch: a group renders
// only when its data key is present; values come only from the snapshot.

// Queue: requests.processing/deferred. Explicit-empty-state rule: a zero-depth
// queue renders as an explicit "empty" value instead of hiding the block.
const gufoQueue = computed(() => {
  const r = gufo.value && gufo.value.requests
  if (!r || typeof r !== 'object') return null
  if (!isNum(r.processing) && !isNum(r.deferred)) return null
  const processing = isNum(r.processing) ? r.processing : 0
  const deferred = isNum(r.deferred) ? r.deferred : 0
  return { processing, deferred, empty: processing <= 0 && deferred <= 0 }
})

// KV usage: kv_usage fraction → percentage.
const gufoKvText = computed(() => {
  const g = gufo.value
  if (!g || !isNum(g.kv_usage)) return ''
  return formatPercent(g.kv_usage * 100, 1)
})

// Prefix cache: hit rate shown only when queries > 0; raw counts as detail.
const gufoPrefixCache = computed(() => {
  const p = gufo.value && gufo.value.prefix_cache
  return p && typeof p === 'object' ? p : null
})
const gufoPrefixHit = computed(() => {
  const p = gufoPrefixCache.value
  if (!p || !isNum(p.queries) || p.queries <= 0) return null
  const hits = isNum(p.hits) ? p.hits : 0
  return hits / p.queries
})

// Latency means (seconds); hidden entirely when the latency key is absent.
const gufoLatencyRows = computed(() => {
  const l = gufo.value && gufo.value.latency
  if (!l || typeof l !== 'object') return []
  const unit = t('units.s')
  const defs = [
    [t('enginePanel.th_ttft'), l.ttft_s],
    [t('enginePanel.itl'), l.itl_s],
    [t('enginePanel.e2e'), l.e2e_s],
    [t('enginePanel.queue_delay'), l.queue_s]
  ]
  return defs
    .filter(([, v]) => isNum(v))
    .map(([label, v]) => [label, `${formatNumber(v, { maximumFractionDigits: 2 })} ${unit}`])
})

// Health counters: device losses + preemptions (cumulative, 0 is real data).
const gufoHealthRows = computed(() => {
  const g = gufo.value
  if (!g) return []
  const rows = []
  if (isNum(g.device_lost)) rows.push([t('enginePanel.device_lost'), fmtNum(g.device_lost)])
  if (isNum(g.preemptions)) rows.push([t('enginePanel.preemptions'), fmtNum(g.preemptions)])
  return rows
})

// Spec-decode counters: rounds / proposed / accepted.
const gufoSpecRows = computed(() => {
  const g = gufo.value
  if (!g) return []
  const s = g.spec
  if (!s || typeof s !== 'object') return []
  const rows = []
  if (isNum(s.rounds)) rows.push([t('enginePanel.spec_rounds'), fmtNum(s.rounds)])
  if (isNum(s.proposed)) rows.push([t('enginePanel.spec_proposed'), fmtNum(s.proposed)])
  if (isNum(s.accepted)) rows.push([t('enginePanel.spec_accepted'), fmtNum(s.accepted)])
  return rows
})

const showGufoRow = computed(() =>
  !!(gufo.value && (
    gufoKvText.value !== '' ||
    gufoQueue.value !== null ||
    gufoPrefixHit.value !== null ||
    gufoLatencyRows.value.length > 0 ||
    gufoHealthRows.value.length > 0 ||
    gufoSpecRows.value.length > 0
  ))
)
</script>

<style scoped>
.engine {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.panel-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.head-meta { color: var(--text); }
.progress-wrap { display: flex; align-items: center; gap: 8px; }
.progress-wrap .bar { flex: 1; }

/* top groups sit side by side; full-width groups below */
.grp-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 8px; min-width: 0; }
.grp {
  min-width: 0;
  border: 1px solid var(--hairline, var(--card-border));
  border-radius: 8px;
  padding: 8px 10px 9px;
  background: color-mix(in srgb, var(--card-bg) 45%, transparent);
}
.grp-title {
  font-size: 9px;
  font-weight: 400;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-faint);
  margin-bottom: 6px;
}
/* stat cells: label above value, values column-aligned (no stretched rows) */
.stat-row {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(110px, 100%), 1fr));
  gap: 6px 12px;
  min-width: 0;
}
.stat-row.dense { grid-template-columns: repeat(auto-fill, minmax(min(120px, 100%), 1fr)); }
.stat { min-width: 0; }
.stat.wide { grid-column: 1 / -1; }
.stat.causes { margin-top: 6px; }
.stat-k {
  font-size: 9px;
  color: var(--text-faint);
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stat-v {
  font-size: 12px;
  color: var(--text);
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.stat-v.small { font-size: 11px; color: var(--text-dim); }
.stat-v.empty-ok { color: var(--text-dim); }
.empty-ok { font-size: 12px; }

.req-tbl { width: 100%; border-collapse: collapse; font-size: 11px; }
.req-tbl th {
  text-align: left;
  color: var(--text-faint);
  font-weight: 500;
  padding: 3px 8px;
  border-bottom: 1px solid var(--hairline);
  white-space: nowrap;
}
.req-tbl td {
  padding: 3px 8px;
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
  color: var(--text);
}
.req-tbl tr:last-child td { border-bottom: none; }
.req-tbl td.num, .req-tbl th.num { text-align: right; }
</style>
