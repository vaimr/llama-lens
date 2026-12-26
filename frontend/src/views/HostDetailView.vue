<template>
  <div class="detail">
    <TopBar
      :host-name="hostName"
      :model-name="modelName"
      :model-title="modelTitle"
      :backend-type="backendType"
      :llama-online="llamaOnline"
      :ssh-ok="sshOk"
      :stats="topStats"
      :gpu-temp="currentGpuTemp"
      :mode="mode"
      :degraded="degraded"
      :connected="connected"
      @update:mode="setMode"
    />

    <div v-if="!llamaOnline && !sshOk" class="banner-danger">{{ t('hostDetail.unreachable') }}</div>

    <DetailTabs
      v-if="snap"
      ref="tabsRef"
      :tabs="tabDefs"
      :active="activeTab"
      :aria-label="t('hostDetail.sections')"
      @select="selectTab"
    />

    <main class="content">
      <!-- 首次加载骨架 -->
      <template v-if="!snap">
        <div class="skeleton" style="height: 120px; margin-bottom: 16px"></div>
        <div class="skeleton" style="height: 200px; margin-bottom: 16px"></div>
        <div class="skeleton" style="height: 300px"></div>
      </template>

      <template v-else>
        <!-- ============ 实时总览区 ============ -->
        <section id="overview" class="hero-section">
          <div class="section-title">{{ t('hostDetail.overview') }}</div>
          <div class="gauge-row">
            <BarCard
              :title="t('hostDetail.gen_speed')"
              :value="llamaOnline ? snap.llama.gen_speed_tps : null"
              unit="tok/s"
              :spark="sparkGen"
              :sub="speedSub"
              :foot="genFoot"
              :qualifiers="genQualifiers"
              :heat-color="genHeatColor"
              :now="snap.ts"
            />
            <BarCard
              :title="t('hostDetail.prompt_speed')"
              :value="promptVal"
              unit="tok/s"
              :progress="prefillProgress"
              :spark="sparkPrompt"
              :sub="promptSub"
              :foot="promptFoot"
              :qualifiers="promptQualifiers"
              :heat-color="promptHeatColor"
              :now="snap.ts"
            />
            <BarCard
              :title="t('hostDetail.context_usage')"
              :value="ctxUsedVal"
              :level="ctxLevel"
              :bar-max="ctxTotal"
              :spark="sparkCtx"
              :sub="ctxBarSub"
              :badge="ctxBadge"
              :fmt="fmtCtxNum"
              :fmt-compact="fmtTokens"
            />
            <GaugeCard
              :title="t('hostDetail.mtp_acceptance')"
              :value="mtpPct"
              unit="%"
              :level="mtpLevel"
              :spark="sparkMtp"
              :sub="mtpGaugeSub"
              :zones="mtpZones"
              :zone-colors="mtpZoneColors"
            />
          </div>
          <LastRequestBar
            :telemetry="engineTelemetry"
            :log="llama.log"
            :now="snap.ts"
          />
        </section>

        <!-- ============ GPU 区 ============ -->
        <section id="gpu">
          <div class="section-title">{{ t('hostDetail.gpu') }}</div>
          <div v-if="sshOk" class="gpu-grid" :class="{ single: gpus.length <= 1 }">
            <GpuPanel v-for="g in gpus" :key="g.index" :gpu="g" :alerts="alerts" />
          </div>
          <div v-else class="glass placeholder"><span class="icon">▣</span>{{ t('hostDetail.no_data_ssh') }}</div>
        </section>

        <!-- ============ 实时生成任务区 ============ -->
        <section id="tasks">
          <div class="section-title">{{ t('hostDetail.live_tasks') }}</div>
          <div class="task-row">
            <LlamaStateCard
              :log="snap.llama.log"
              :online="llamaOnline"
              :slots="slots"
              :flags="flags"
              :now="snap.ts"
              :backend-type="backendType"
              :speed-source="llama.speed_source || ''"
            />
            <EventFeed ref="eventFeedRef" :events="events" :enabled="!helpOpen" fill />
          </div>
        </section>

        <!-- ============ 系统区 ============ -->
        <section id="system">
          <div class="section-title">{{ t('hostDetail.system_resources') }}</div>
          <template v-if="sshOk">
            <div class="sys-grid">
              <CpuPanel :cpu="cpu" :alerts="alerts" />
              <MemPanel :mem="mem" :alerts="alerts" />
            </div>
            <div class="sys-grid">
              <DiskPanel :disk="disk" :alerts="alerts" />
              <NetPanel :net="net" />
            </div>
          </template>
          <div v-else class="glass placeholder"><span class="icon">▣</span>{{ t('hostDetail.no_data_ssh') }}</div>
        </section>

        <!-- ============ 模型与 Slot 区 ============ -->
        <section id="model">
          <div class="section-title">{{ t('hostDetail.model_and_slots') }}</div>
          <div class="model-grid">
            <ModelInfoCard :model="model" />
            <SlotTable :slots="slots" />
          </div>
        </section>

        <!-- ============ 引擎与遥测区（仅后端提供时显示） ============ -->
        <section id="engine" v-if="hasEngineData">
          <div class="section-title">{{ t('hostDetail.engine_status') }}</div>
          <EngineTelemetryPanel
            :status="engineStatus"
            :telemetry="engineTelemetry"
            :model-status="model.status || ''"
            :now="snap.ts"
            :selected-request-id="selectedRequestId"
            @update:selectedRequestId="selectedRequestId = $event"
          />
        </section>

        <!-- ============ 进程区 ============ -->
        <section id="processes">
          <div class="section-title">{{ t('hostDetail.processes') }}</div>
          <template v-if="sshOk">
            <div class="proc-grid">
              <LlamaProcessCard :process="process" :service="service" :model-path="modelPath" :llama-port="llamaPort" :host-id="props.id" />
              <div class="proc-side">
                <TopProcessTable :rows="topCpu" mode="cpu" />
                <TopProcessTable :rows="topMem" mode="mem" />
              </div>
            </div>
          </template>
          <div v-else class="glass placeholder"><span class="icon">▣</span>{{ t('hostDetail.no_data_ssh') }}</div>
        </section>

        <!-- ============ 趋势区 ============ -->
        <section id="trends">
          <div class="section-title trend-title-row">
            {{ t('hostDetail.trends') }}
            <span class="win-switch mono">
              <button v-for="w in windows" :key="w.s" :class="{ on: winS === w.s }" @click="winS = w.s">{{ w.label }}</button>
            </span>
          </div>
          <div class="trend-grid">
            <div class="trend-group">{{ backendType === 'basalt' ? t('hostDetail.trend_basalt') : t('hostDetail.trend_llama') }}</div>
            <TrendChart :title="t('hostDetail.gen_speed')" unit="tok/s" :series="chartGen" :height="170" />
            <TrendChart :title="t('hostDetail.prompt_speed')" unit="tok/s" :series="chartPrompt" :height="170" />
            <TrendChart :title="t('hostDetail.context_usage')" unit="tokens" :series="chartCtx" :height="170" />
            <TrendChart :title="t('hostDetail.mtp_acceptance')" unit="%" :series="chartMtp" :height="170" :y-max="100" :y-min="0" />
            <div class="trend-group">GPU</div>
            <TrendChart :title="t('hostDetail.gpu_util')" unit="%" :series="chartGpuUtil" :height="170" :y-max="100" />
            <TrendChart :title="t('hostDetail.gpu_mem')" unit="MB" :series="chartGpuMem" :height="170" />
            <TrendChart :title="t('hostDetail.gpu_temp')" unit="°C" :series="chartGpuTemp" :height="170" />
            <TrendChart :title="t('hostDetail.gpu_power')" unit="W" :series="chartGpuPower" :height="170" />
            <div class="trend-group">{{ t('hostDetail.system_label') }}</div>
            <TrendChart :title="t('hostDetail.cpu')" unit="%" :series="chartCpu" :height="170" :y-max="100" />
            <TrendChart :title="t('hostDetail.memory')" unit="MB" :series="chartMem" :height="170" />
            <TrendChart :title="t('hostDetail.network')" unit="MB/s" :series="chartNet" :height="170" />
            <TrendChart :title="t('hostDetail.load_avg')" unit="load" :series="chartLoad" :height="170" />
          </div>
        </section>
      </template>
    </main>

    <DetailFooter
      v-if="snap"
      :events="events"
      :stats="snap.stats || null"
      :tab-count="tabDefs.length"
      @focus-events="focusEvents"
      @show-help="helpOpen = true"
    />

    <ShortcutHelp
      :open="helpOpen"
      :tab-count="tabDefs.length"
      @close="helpOpen = false"
    />

    <div v-if="mode === 'paused'" class="paused-watermark"><span>{{ t('hostDetail.paused') }}</span></div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { api } from '../api'
import { useHostStream } from '../stream'
import { totalSpeed as globalSpeed } from '../speed'
import { fmtNum, fmtClock, fmtTokens, fmtDuration, alertLevel } from '../utils'
import { chartTheme } from '../theme'
import { copyText } from '../clipboard'
import {
  composeSpeedQualifiers, speedHeatColor, anySlotProcessing
} from '../presentation'
import { createSparkMemo } from '../microchart'
import TopBar from '../components/TopBar.vue'
import DetailTabs from '../components/DetailTabs.vue'
import BarCard from '../components/BarCard.vue'
import GaugeCard from '../components/GaugeCard.vue'
import LastRequestBar from '../components/LastRequestBar.vue'
import LlamaStateCard from '../components/LlamaStateCard.vue'
import GpuPanel from '../components/GpuPanel.vue'
import CpuPanel from '../components/CpuPanel.vue'
import MemPanel from '../components/MemPanel.vue'
import DiskPanel from '../components/DiskPanel.vue'
import NetPanel from '../components/NetPanel.vue'
import LlamaProcessCard from '../components/LlamaProcessCard.vue'
import TopProcessTable from '../components/TopProcessTable.vue'
import ModelInfoCard from '../components/ModelInfoCard.vue'
import EngineTelemetryPanel from '../components/EngineTelemetryPanel.vue'
import SlotTable from '../components/SlotTable.vue'
import TrendChart from '../components/TrendChart.vue'
import EventFeed from '../components/EventFeed.vue'
import DetailFooter from '../components/DetailFooter.vue'
import ShortcutHelp from '../components/ShortcutHelp.vue'
import { shortcutAction, shouldIgnoreShortcut } from '../keyboard'
import { t } from '../i18n'

const props = defineProps({ id: { type: String, required: true } })

const { snapshot, connected, degraded, mode, setMode } = useHostStream(props.id)
const snap = computed(() => snapshot.value)
const eventFeedRef = ref(null)
const tabsRef = ref(null)
const activeTab = ref('overview')
const helpOpen = ref(false)
const selectedRequestId = ref('')

function focusEvents() {
  const feed = eventFeedRef.value
  if (feed && typeof feed.focusStream === 'function') feed.focusStream()
}

// ---------------- 基础字段 ----------------
const hostName = computed(() => (snap.value ? snap.value.host.name : props.id))
const llama = computed(() => (snap.value ? snap.value.llama : {}))
const hm = computed(() => (snap.value ? snap.value.host_metrics : {}))
const alerts = computed(() => (snap.value ? snap.value.alerts : []))
const events = computed(() => (snap.value ? snap.value.events : []))

const llamaOnline = computed(() => !!(snap.value && snap.value.llama.online))
const sshOk = computed(() => !!(snap.value && snap.value.host_metrics.reachable))
// 推理后端类型（快照 llama 字典新增的可选键："llamacpp" | "basalt"；旧 payload 无此键）
const backendType = computed(() => (snap.value && snap.value.llama.backend_type) || '')

// 当前主机生成速度同步到全局：浏览器标签页标题（App.vue）与 Terminal 窗口标题栏
// （TerminalFrame.vue）据此展示，使详情页也能看到速度（BrandBar 只覆盖门户页）。
// snap 未就绪时为 null，不写入，避免切换视图瞬间标题闪回 0。
const hostSpeed = computed(() => (snap.value ? (llama.value.gen_speed_tps || 0) : null))
watch(hostSpeed, (v) => { if (v !== null) globalSpeed.value = v }, { immediate: true })
const model = computed(() => llama.value.model || {})
const engineStatus = computed(() => llama.value.status || {})
const engineTelemetry = computed(() => llama.value.telemetry || {})
const hasEngineData = computed(() =>
  Object.keys(engineStatus.value).length > 0 || Object.keys(engineTelemetry.value).length > 0
)
const modelName = computed(() => (model.value.name || model.value.path || '').split('/').pop())
const modelTitle = computed(() => model.value.name || model.value.path || '')
const modelPath = computed(() => model.value.path || '')
const llamaPort = computed(() => snap.value?.llama?.port ?? null)
const offlineNote = computed(() =>
  snap.value && !llamaOnline.value ? `${t('hostDetail.no_data_ssh')} ${fmtClock(snap.value.ts)}` : ''
)

// ---------------- AI 核心 ----------------
const ctx = computed(() => (llama.value.log && llama.value.log.context) || {})
const mtp = computed(() => (llama.value.log && llama.value.log.mtp) || {})
const flags = computed(() => {
  // Merge flags from all processes (first non-empty takes precedence for spec type)
  const merged = {}
  const plist = process.value
  if (!plist || !plist.length) return merged
  for (const p of plist) {
    if (p.flags) {
      Object.assign(merged, p.flags)
    }
  }
  return merged
})

// Текущая температура GPU (берём первую GPU, если есть)
const currentGpuTemp = computed(() => {
  const g = gpus.value
  if (!g || !g.length) return null
  const temp = g[0].temp_c
  return temp === null || temp === undefined ? null : temp
})
const ctxUsedVal = computed(() => {
  const u = ctx.value.used
  return u === null || u === undefined ? null : u
})
const ctxLevel = computed(() => alertLevel(alerts.value, 'ctx'))
const ctxBarSub = computed(() => {
  const c = ctx.value
  if (c.used === null || c.used === undefined) return t('hostDetail.wait_task_end')
  if (c.pct === null || c.pct === undefined) return ''
  const parts = [`${c.pct.toFixed(1)}%`]
  if (c.remaining !== null && c.remaining !== undefined) parts.push(`${t('hostDetail.remaining_short')} ${fmtTokens(c.remaining)}`)
  return parts.join(' · ')
})
const fmtCtxNum = (v) => fmtNum(v, 0)
const ctxBadge = computed(() => (ctx.value.truncated ? t('hostDetail.truncated') : ''))
// 原始值依赖：避免 chartCtx 随每秒 WS 快照（ctx 新对象）重算
const ctxTotal = computed(() => {
  const t = ctx.value.total
  return t === null || t === undefined ? null : t
})

const mtpPct = computed(() => {
  const a = mtp.value.acceptance
  return a === null || a === undefined ? null : a * 100
})
const mtpLevel = computed(() => alertLevel(alerts.value, 'mtp'))
const speedSub = computed(() => {
  const src = snap.value && snap.value.llama.speed_source ? `${t('hostDetail.source')} ${snap.value.llama.speed_source}` : ''
  return [src, offlineNote.value].filter(Boolean).join(' · ')
})
const genFoot = computed(() => {
  const st = llama.value.log && llama.value.log.state
  if (st && st.tg_tps !== null && st.tg_tps !== undefined) return `${t('hostDetail.task_avg_speed')} ${st.tg_tps.toFixed(1)}`
  return ''
})
const genQualifiers = computed(() => composeSpeedQualifiers(
  llama.value, snap.value && snap.value.push_interval, t, 'gen'
))
const promptQualifiers = computed(() => composeSpeedQualifiers(
  llama.value, snap.value && snap.value.push_interval, t, 'prompt'
))
const activeSlots = computed(() => anySlotProcessing(llama.value))
const genHeatColor = computed(() => speedHeatColor(
  llama.value.gen_speed_tps,
  llama.value.session_best_gen_tps,
  activeSlots.value && llamaOnline.value
))
// 预填充速度：预填充中显示实时速度，停止后归 0（最近一次预填充信息保留在 sub/foot）
const lastPrefill = computed(() => {
  const log = llama.value.log
  return (log && log.last_prefill) || null
})
const promptVal = computed(() => {
  if (!llamaOnline.value) return null
  const st = llama.value.log && llama.value.log.state
  if (st && st.phase === 'prompt_processing') {
    const v = snap.value && snap.value.llama ? snap.value.llama.prompt_speed_tps : null
    return v === null || v === undefined ? null : v
  }
  return 0
})
const promptSub = computed(() => {
  const st = llama.value.log && llama.value.log.state
  if (llamaOnline.value && st && st.phase === 'prompt_processing') return speedSub.value
  const lp = lastPrefill.value
  if (lp && lp.ts) return `${t('hostDetail.last')} ${fmtClock(lp.ts)}`
  return speedSub.value
})
const prefillEta = computed(() => {
  const st = llama.value.log && llama.value.log.state
  if (!st || st.phase !== 'prompt_processing') return null
  const p = st.prompt_progress
  const total = st.prompt_total_tokens
  const speed = st.prompt_speed_tps
  if (p === null || p === undefined || !total || !speed || speed <= 0) return null
  return Math.max(0, (1 - p) * total / speed)
})
const prefillProgress = computed(() => {
  const st = llama.value.log && llama.value.log.state
  if (!st || st.phase !== 'prompt_processing') return null
  const p = st.prompt_progress
  return p === null || p === undefined ? null : p
})
const promptFoot = computed(() => {
  const st = llama.value.log && llama.value.log.state
  if (st && st.phase === 'prompt_processing') {
    const parts = []
    if (st.prompt_progress !== null && st.prompt_progress !== undefined) {
      parts.push(`${t('hostDetail.progress')} ${(st.prompt_progress * 100).toFixed(0)}%`)
    }
    if (prefillEta.value !== null) parts.push(`${t('hostDetail.eta_remaining')} ${fmtDuration(prefillEta.value)}`)
    return parts.join(' · ')
  }
  const lp = lastPrefill.value
  if (lp) {
    const parts = []
    if (lp.n_tokens) parts.push(`${fmtTokens(lp.n_tokens)} tokens`)
    if (lp.progress !== null && lp.progress !== undefined) parts.push(`${t('hostDetail.progress')} ${(lp.progress * 100).toFixed(0)}%`)
    return parts.join(' · ')
  }
  return ''
})
const promptHeatColor = computed(() => speedHeatColor(
  promptVal.value,
  llama.value.session_best_prompt_tps,
  activeSlots.value && llamaOnline.value
))

// ---------------- 系统数据 ----------------
const gpus = computed(() => hm.value.gpus || [])
const cpu = computed(() => hm.value.cpu || {})
const mem = computed(() => hm.value.mem || {})
const disk = computed(() => hm.value.disk || {})
const net = computed(() => hm.value.net || {})
const process = computed(() => {
  const p = hm.value.process
  if (Array.isArray(p)) return p
  if (p && p.list) return p.list  // SSH 旧版格式
  if (p && typeof p === 'object') return [p]  // 单对象
  return []
})
const service = computed(() => hm.value.service || {})
const topCpu = computed(() => (hm.value.top && hm.value.top.cpu) || [])
const topMem = computed(() => (hm.value.top && hm.value.top.mem) || [])
const slots = computed(() => llama.value.slots || [])

// ---------------- sticky section navigation ----------------
const activeTaskCount = computed(() => {
  if (!Array.isArray(slots.value)) return null
  return slots.value.filter((s) => s && s.is_processing).length
})
const tabDefs = computed(() => {
  const defs = [{ id: 'overview', label: t('hostDetail.overview') }]
  const tasksCount = activeTaskCount.value
  const modelCount = Array.isArray(slots.value) && slots.value.length ? slots.value.length : null
  const engineRequests = Array.isArray(engineTelemetry.value.requests) ? engineTelemetry.value.requests.length : null
  if (tasksCount !== null) defs.push({ id: 'tasks', label: t('hostDetail.live_tasks'), count: tasksCount })
  if (modelCount !== null) defs.push({ id: 'model', label: t('hostDetail.model_and_slots'), count: modelCount })
  if (hasEngineData.value) defs.push({ id: 'engine', label: t('hostDetail.engine_status'), count: engineRequests })
  if (gpus.value.length) defs.push({ id: 'gpu', label: t('hostDetail.gpu'), count: gpus.value.length })
  defs.push({ id: 'system', label: t('hostDetail.system_resources') })
  if (process.value.length) defs.push({ id: 'processes', label: t('hostDetail.processes'), count: process.value.length })
  defs.push({ id: 'trends', label: t('hostDetail.trends') })
  return defs
})

function stickyOffset() {
  const el = tabsRef.value && tabsRef.value.$el
  if (el && typeof el.getBoundingClientRect === 'function') {
    const r = el.getBoundingClientRect()
    if (r.height > 0) return r.bottom + 8
  }
  return 96
}

function scrollToSection(id) {
  activeTab.value = id
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  const el = document.getElementById(id)
  if (!el || typeof window.scrollTo !== 'function') return
  const y = el.getBoundingClientRect().top + window.scrollY - stickyOffset()
  window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' })
}

function selectTab(id) {
  scrollToSection(id)
}

function updateActiveTabFromScroll() {
  if (typeof document === 'undefined' || !snap.value) return
  const offset = stickyOffset()
  const visible = tabDefs.value.filter((tab) => document.getElementById(tab.id))
  if (!visible.length) return
  // DOM order and tab order can differ; pick the passed section closest to the offset
  let found = visible[0]
  let bestTop = -Infinity
  for (const tab of visible) {
    const el = document.getElementById(tab.id)
    if (!el) continue
    const top = el.getBoundingClientRect().top
    if (top <= offset + 4 && top >= bestTop) {
      bestTop = top
      found = tab
    }
  }
  activeTab.value = found.id
}

let navRaf = null
function handleNavScroll() {
  if (typeof requestAnimationFrame !== 'function') {
    updateActiveTabFromScroll()
    return
  }
  if (navRaf !== null) return
  navRaf = requestAnimationFrame(() => {
    navRaf = null
    updateActiveTabFromScroll()
  })
}

function onGlobalKeydown(e) {
  if (typeof document !== 'undefined' && shouldIgnoreShortcut(document.activeElement)) return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const action = shortcutAction(e.key, { tabCount: tabDefs.value.length })
  if (!action) return
  if (action.type === 'help') {
    helpOpen.value = !helpOpen.value
    e.preventDefault()
    return
  }
  if (action.type === 'escape') {
    if (helpOpen.value) {
      helpOpen.value = false
      e.preventDefault()
    }
    return
  }
  if (helpOpen.value) return
  if (action.type === 'tab') {
    const tab = tabDefs.value[action.index]
    if (tab) {
      selectTab(tab.id)
      e.preventDefault()
    }
    return
  }
  if (action.type === 'copy') {
    const value = selectedRequestId.value || modelPath.value
    if (value) copyText(value).catch(() => {})
    e.preventDefault()
  }
}

watch(tabDefs, (defs) => {
  if (!defs.some((d) => d.id === activeTab.value)) activeTab.value = 'overview'
})

const topStats = computed(() => {
  const s = snap.value
  if (!s) return null
  const ll = s.llama || {}
  const hm = s.host_metrics || {}
  const log = ll.log || {}
  const ctx = log.context || {}
  const mtp = log.mtp || {}
  const mem = hm.mem || {}
  const cpu = hm.cpu || {}
  return {
    online: !!ll.online,
    gen: ll.gen_speed_tps,
    prompt: ll.prompt_speed_tps,
    speedSource: ll.speed_source || '',
    mtp: mtp.acceptance === null || mtp.acceptance === undefined ? null : mtp.acceptance * 100,
    ctxUsed: ctx.used,
    ctxRemain: ctx.remaining,
    ctxTotal: ctx.total,
    ctxPct: ctx.pct,
    gpus: (hm.gpus || []).map((g) => ({
      idx: g.index,
      util: g.util_pct,
      temp: g.temp_c,
      power: g.power_w,
      memUsed: g.mem_used_mb,
      memTotal: g.mem_total_mb
    })),
    memUsed: mem.used_mb,
    memTotal: mem.total_mb,
    cpu: cpu.usage_pct,
    alerts: s.alerts || []
  }
})

// ---------------- 实时总览仪表 ----------------
// MTP 接受率阈值反向：低为差（<65 红 / 65-80 黄 / ≥80 绿）
const mtpZones = computed(() => chartTheme().mtpZones)
const mtpZoneColors = computed(() => chartTheme().mtpZoneColors)
const mtpGaugeSub = computed(() => {
  const a = mtp.value.accepted
  const g = mtp.value.generated
  const ml = mtp.value.mean_len
  if (a === null || a === undefined || g === null || g === undefined) return ''
  const spec = flags.value.spec_type ? `${flags.value.spec_type}×${flags.value.spec_draft_n_max ?? '?'} ` : ''
  return `${spec}${fmtNum(a)} / ${fmtNum(g)} · mean ${ml === null || ml === undefined ? '—' : ml.toFixed(2)}`
})

// ---------------- 总览 60s spark ----------------
function mapTail(name, fn) {
  const s = history.value && history.value.series ? history.value.series[name] : null
  if (!s || !s.ts.length) return []
  const now = s.ts[s.ts.length - 1]
  const pts = []
  for (let i = 0; i < s.ts.length; i++) {
    if (now - s.ts[i] > 60) continue
    const v = s.values[i]
    pts.push([s.ts[i], v === null || v === undefined ? null : fn(v)])
  }
  return pts
}

const sparkCtx = computed(() => mapTail('ctx_used', (v) => v))
const sparkMtp = computed(() => mapTail('mtp_acceptance', (v) => v * 100))

// ---------------- 趋势图 ----------------
const windows = [
  { s: 300, label: '5m' },
  { s: 900, label: '15m' },
  { s: 3600, label: '1h' }
]
const winS = ref(300)
const history = ref(null)
let histTimer = null

async function loadHistory() {
  // 标签页隐藏时跳过轮询（省 CPU/带宽）；回到前台由 visibilitychange 立即补刷
  if (typeof document !== 'undefined' && document.hidden) return
  try {
    history.value = await api.history(props.id, winS.value)
  } catch (e) { /* ignore */ }
}

function onVisibilityChange() {
  if (typeof document !== 'undefined' && !document.hidden) loadHistory()
}

function seriesOf(name, opts = {}) {
  const s = history.value && history.value.series ? history.value.series[name] : null
  if (!s) return null
  return { name: opts.name || name, ts: s.ts, values: s.values, color: opts.color, step: opts.step, area: opts.area, stack: opts.stack, markLine: opts.markLine }
}

const chartGen = computed(() => {
  const s = seriesOf('gen_speed', { name: 'gen', color: chartTheme().cyan, area: true })
  return s ? [s] : []
})
const chartPrompt = computed(() => {
  const s = seriesOf('prompt_speed', { name: 'prompt', color: chartTheme().green, area: true })
  return s ? [s] : []
})
const chartGpuUtil = computed(() => {
  const colors = [chartTheme().cyan, chartTheme().green, chartTheme().amber, chartTheme().red]
  const out = []
  for (let i = 0; i < 8; i++) {
    const s = seriesOf(`gpu_util_${i}`, { name: `GPU${i}`, color: colors[i % colors.length] })
    if (s) out.push(s)
  }
  return out
})
const chartGpuMem = computed(() => {
  const colors = [chartTheme().cyan, chartTheme().green, chartTheme().amber, chartTheme().red]
  const out = []
  for (let i = 0; i < 8; i++) {
    const s = seriesOf(`gpu_mem_${i}`, { name: `GPU${i}`, color: colors[i % colors.length] })
    if (s) out.push(s)
  }
  return out
})
const chartGpuTemp = computed(() => {
  const colors = [chartTheme().cyan, chartTheme().green, chartTheme().amber, chartTheme().red]
  const out = []
  for (let i = 0; i < 8; i++) {
    const s = seriesOf(`gpu_temp_${i}`, { name: `GPU${i}`, color: colors[i % colors.length] })
    if (s) out.push(s)
  }
  return out
})
const chartGpuPower = computed(() => {
  const colors = [chartTheme().cyan, chartTheme().green, chartTheme().amber, chartTheme().red]
  const out = []
  for (let i = 0; i < 8; i++) {
    const s = seriesOf(`gpu_power_${i}`, { name: `GPU${i}`, color: colors[i % colors.length] })
    if (s) out.push(s)
  }
  return out
})
const chartCpu = computed(() => {
  const s = seriesOf('cpu', { name: 'CPU', color: chartTheme().cyan, area: true })
  return s ? [s] : []
})
const chartMem = computed(() => {
  const out = []
  const u = seriesOf('mem_used', { name: t('hostDetail.used'), color: chartTheme().cyan, area: true, stack: 'mem' })
  const c = seriesOf('mem_buff_cache', { name: t('hostDetail.buff_cache'), color: chartTheme().green, area: true, stack: 'mem' })
  if (u) out.push(u)
  if (c) out.push(c)
  return out
})
const chartNet = computed(() => {
  const out = []
  const r = seriesOf('net_rx', { name: t('hostDetail.downlink'), color: chartTheme().cyan })
  const t$ = seriesOf('net_tx', { name: t('hostDetail.uplink'), color: chartTheme().green })
  if (r) out.push(r)
  if (t$) out.push(t$)
  return out
})
const chartLoad = computed(() => {
  const out = []
  const l1 = seriesOf('load_1', { name: '1m', color: chartTheme().cyan })
  const l5 = seriesOf('load_5', { name: '5m', color: chartTheme().green })
  const l15 = seriesOf('load_15', { name: '15m', color: chartTheme().amber })
  if (l1) out.push(l1)
  if (l5) out.push(l5)
  if (l15) out.push(l15)
  return out
})
const chartCtx = computed(() => {
  const s = seriesOf('ctx_used', { name: 'n_tokens', color: chartTheme().cyan })
  if (!s) return []
  const total = ctxTotal.value
  if (total) {
    s.markLine = {
      silent: true,
      symbol: 'none',
      lineStyle: { color: chartTheme().red, type: 'dashed', width: 1 },
      label: { color: chartTheme().red, fontSize: 10, formatter: `n_ctx ${fmtNum(total)}` },
      data: [{ yAxis: total }]
    }
  }
  return [s]
})
const chartMtp = computed(() => {
  const s = seriesOf('mtp_acceptance', { name: t('hostDetail.mtp_acceptance'), color: chartTheme().green, step: true })
  if (!s) return []
  s.values = s.values.map((v) => (v === null ? null : v * 100))
  return [s]
})

// 速度卡 60s micro-chart（design D-3: slice + memoize по последнему sample）
const genSparkMemo = createSparkMemo(60)
const promptSparkMemo = createSparkMemo(60)
function rawSeries(name) {
  return history.value && history.value.series ? history.value.series[name] : null
}
const sparkGen = computed(() => genSparkMemo(rawSeries('gen_speed')))
const sparkPrompt = computed(() => promptSparkMemo(rawSeries('prompt_speed')))

onMounted(() => {
  loadHistory()
  histTimer = setInterval(loadHistory, 5000)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange)
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onGlobalKeydown)
    window.addEventListener('scroll', handleNavScroll, { passive: true })
    window.addEventListener('resize', handleNavScroll)
  }
  nextTick(updateActiveTabFromScroll)
})
watch(winS, loadHistory)
onBeforeUnmount(() => {
  if (histTimer) clearInterval(histTimer)
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange)
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onGlobalKeydown)
    window.removeEventListener('scroll', handleNavScroll)
    window.removeEventListener('resize', handleNavScroll)
  }
  if (navRaf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(navRaf)
  navRaf = null
})
</script>

<style scoped>
.content {
  padding: 18px 24px 40px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.hero-section {
  scroll-margin-top: 116px;
}
.banner-danger {
  margin: 14px 24px 0;
  padding: 10px 16px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--red) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--red) 40%, transparent);
  color: var(--red);
  font-weight: 600;
  text-align: center;
  animation: dangerPulse 1.6s ease-in-out infinite;
}
.gauge-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.task-row {
  display: grid;
  grid-template-columns: minmax(0, 640px) minmax(0, 1fr);
  gap: 12px;
}
.task-row > * { height: 320px; min-width: 0; }
.gpu-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}
.gpu-grid.single { grid-template-columns: 1fr; }
/* grid/flex items default to min-width:auto and block shrinking at narrow widths */
.gauge-row > *, .task-row > *, .gpu-grid > *, .sys-grid > *, .model-grid > *, .proc-grid > *, .trend-grid > * { min-width: 0; }
.sys-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  margin-bottom: 12px;
}
.sys-grid:last-child { margin-bottom: 0; }
.model-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}
.proc-grid {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 12px;
}
.proc-side { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.proc-side > .top { flex: 1; }
.trend-title-row { justify-content: flex-start; gap: 16px; }
.win-switch { display: inline-flex; gap: 4px; margin-left: auto; }
.win-switch button {
  background: transparent;
  border: 1px solid var(--hairline, var(--card-border));
  color: var(--text-dim);
  font-size: 11px;
  padding: 2px 10px;
  border-radius: 12px;
  cursor: pointer;
}
.win-switch button.on {
  color: var(--accent, var(--cyan));
  border-color: var(--accent-border, var(--cyan));
  background: var(--accent-soft, transparent);
}
.trend-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}
.trend-group {
  grid-column: 1 / -1;
  font-size: 10px;
  letter-spacing: 2px;
  color: var(--text-faint);
  padding: 0 4px;
  border-bottom: 1px solid var(--hairline, rgba(143, 163, 200, 0.12));
}
.trend-group:first-child { margin-top: -4px; }
@media (max-width: 1500px) {
  .gpu-grid { grid-template-columns: 1fr; }
  .model-grid { grid-template-columns: 1fr; }
  .proc-grid { grid-template-columns: 1fr; }
  .gauge-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .task-row { grid-template-columns: 1fr; }
}
@media (max-width: 1100px) {
  .sys-grid { grid-template-columns: 1fr; }
  .trend-grid { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .content { padding: 12px 12px 36px; gap: 18px; }
  .hero-section { scroll-margin-top: 104px; }
  .gauge-row { grid-template-columns: 1fr; gap: 10px; }
  .task-row { grid-template-columns: 1fr; }
  .banner-danger { margin: 12px 12px 0; }
}
</style>
