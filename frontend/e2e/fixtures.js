// Deterministic fixture harness (task 1.2). Every /api/** and /ws/** endpoint
// is intercepted — no live host is ever contacted. Payload shapes mirror the
// real backend responses (verified against a live llama-lens backend), so the
// specs exercise the same rendering paths as production.
export const HOST_IDS = ['gpu-box', 'edge-node']
export const THEMES = ['aurora', 'dracula', 'light', 'matrix', 'monokai', 'nord', 'synthwave', 'terminal', 'tokyonight']

// Snapshots are anchored to "now" (floored to seconds) like a live feed; the
// visual specs absorb the ticking clock/age text via maxDiffPixelRatio.
export const now = () => Math.floor(Date.now() / 1000)
export const BASE_TS = now()

export const DEFAULT_THRESHOLDS = {
  gpu_util: { warn: 80, danger: 90 },
  gpu_mem: { warn: 85, danger: 95 },
  gpu_temp: { warn: 75, danger: 85 },
  gpu_power: { warn: 85, danger: 95 },
  cpu: { warn: 80, danger: 90 },
  mem: { warn: 85, danger: 95 },
  disk: { warn: 80, danger: 90 },
  ctx: { warn: 80, danger: 90 },
  mtp: { warn: 80, danger: 65 }
}
export const INVERTED_METRICS = ['mtp']

const spark = (n, base) => {
  const t = now()
  const out = []
  for (let i = 0; i < n; i++) out.push([t - (n - i) * 2, Math.max(0, base + Math.sin(i / 3) * 6 + (i % 4))])
  return out
}

const stats = (o) => ({
  requests: o.requests, processed_tokens: o.processed, generated_tokens: o.generated,
  cached_tokens: o.cached, window_started: now() - 3600, last_reset: null,
  last_activity: now(), source: 'slots_delta'
})

// Gufo host fixture (add-gufo-support task 6.1): payload shapes captured
// live from gufo 0.45.0 (faex:8080) on 2026-12-29 and normalized exactly as
// the backend gufo dialect emits them. Fixture-only — never a live host.
export function gufoPortalHost() {
  const t = now()
  return {
    id: 'gufo-box', name: 'faex/qwen3.8-flash-next', online: true, ssh_ok: true,
    model_name: 'qwen3.8-flash-next', n_params: null,
    backend_type: 'gufo', speed_source: 'api',
    gen_speed_tps: 22.6, prompt_speed_tps: 247.9,
    gpus: [{ index: 0, util_pct: 83, mem_pct: 91.2 }],
    cpu_pct: 27, mem_pct: 71.3,
    speed_spark: spark(30, 22),
    alerts: [], alerts_count: 0,
    stats: stats({ requests: 47, processed: 4943475, generated: 24863, cached: 4796841 }),
    ts: t
  }
}
export function gufoHosts() {
  return [...portalHosts(), gufoPortalHost()]
}

// One gufo slot mid-decoding with per-task draft counters (draft_proposed
// 50 / draft_accepted 47 → 94 % acceptance; 3 draft rounds) and the poller-
// normalized fields (n_decoded from next_token fallback, ctx_used = 67 + 269).
const gufoSlot = (processing) => ({
  id: 0, n_ctx: 262144,
  speculative: false, // server-reported top-level flag (live quirk: false even with MTP)
  is_processing: processing,
  id_task: processing ? 421 : -1, task_id: processing ? 421 : -1,
  state: processing ? 1 : 0,
  n_prompt_tokens: processing ? 67 : 0,
  n_prompt_tokens_cache: 0,
  n_prompt_tokens_processed: processing ? 67 : 0,
  prompt_ms: processing ? 271 : 0, predicted_ms: processing ? 11903 : 0,
  draft_rounds: processing ? 3 : 0,
  draft_proposed: processing ? 50 : 0,
  draft_accepted: processing ? 47 : 0,
  prompt: '', model: 'qwen3.8-flash-next',
  next_token: [{ has_next_token: processing, has_new_line: false, n_remain: processing ? 3232 : -1, n_decoded: processing ? 269 : 0 }],
  // normalized by the poller:
  n_decoded: processing ? 269 : 0,
  gen_speed_tps: processing ? 22.6 : 0, prompt_speed_tps: 0,
  ctx_used: processing ? 336 : 0, ctx_pct: processing ? 0.13 : 0
})

// Curated gufo /metrics telemetry (design D5 shape, live-scale values).
const gufoTelemetry = () => ({
  gufo: {
    spec: { rounds: 349, proposed: 1105, accepted: 999 },
    prefix_cache: { queries: 15234, hits: 9821 },
    kv_usage: 0.17,
    requests: { processing: 0, deferred: 0 },
    n_tokens_max: 144436,
    device_lost: 0,
    preemptions: 0,
    finished: { stop: 46, length: 1 },
    latency: { ttft_s: 1.83, itl_s: 0.043, e2e_s: 24.7, queue_s: 0.11 },
    totals: { prompt: 146634, cached: 4796841, predicted: 24863 }
  }
})

// Gufo host overview snapshot: API-synthesized live state (D10, additive
// `synthesized: true` marker), object-form modalities from /props, context
// 262144 from /v1/models context_length.
export function gufoSnapshot() {
  const t = now()
  return {
    ts: t,
    push_interval: 1,
    host: { id: 'gufo-box', name: 'faex/qwen3.8-flash-next' },
    llama: {
      online: true,
      port: 8080,
      backend_type: 'gufo',
      speed_source: 'api',
      gen_speed_tps: 22.6,
      prompt_speed_tps: 247.9,
      session_best_gen_tps: 23.1,
      session_best_prompt_tps: 251.4,
      model: {
        name: 'qwen3.8-flash-next',
        path: '/opt/llamacpp/models/UD-Q4_K_XL/Qwen3.8-Flash-Next-UD-Q4_K_XL-00001-of-00004.gguf',
        modalities: { vision: true, video: false, audio: false },
        capabilities: [],
        n_ctx: 262144, owned_by: 'gufo'
      },
      log: {
        available: true,
        synthesized: true,
        state: {
          phase: 'decoding', task_id: 421, n_decoded: 269, tg_tps: 22.6, tg_3s_tps: 22.6,
          prompt_progress: null, prompt_speed_tps: null, prompt_total_tokens: null,
          prompt_elapsed_s: null, is_child: null, started_at: null
        },
        context: { used: 336, total: 262144, pct: 0.1, remaining: 261808 },
        mtp: { acceptance: 0.94, accepted: null, generated: null, mean_len: null },
        kv: {}, graphs_reused: null, boot: null, last_task: null, last_prefill: null
      },
      slots: [gufoSlot(true)],
      status: {},
      telemetry: gufoTelemetry()
    },
    host_metrics: {
      reachable: true,
      sys: { hostname: 'gufo-box', kernel: '6.8.0-test', os: 'linux', uptime_s: 172800, procs: 187 },
      cpu: { model: 'AMD Ryzen 9 5950X', cores: 16, mhz: 3400, usage_pct: 27, per_core_pct: Array.from({ length: 16 }, (_, i) => 15 + (i % 6) * 5), load: [2.7, 2.4, 2.1] },
      mem: { total_mb: 131072, used_mb: 93440, free_mb: 12800, buff_cache_mb: 24832, available_mb: 37632, swap_total_mb: 0, swap_used_mb: 0 },
      disk: { mounts: [{ mount: '/', used_pct: 62 }], read_mb_s: 1.2, write_mb_s: 0.4 },
      net: { ifaces: [] },
      gpus: [
        { index: 0, name: 'NVIDIA RTX A6000', driver: '550.90', mem_total_mb: 49152, mem_used_mb: 44826, mem_free_mb: 4326, util_pct: 83, mem_util_pct: 91.2, temp_c: 74, power_w: 280, power_limit_w: 300, fan_pct: 68, clock_mhz: null, mem_clock_mhz: null, pcie_gen: null, pcie_width: null, pstate: null, temp_mem_c: null, ecc_corrected: 0, ecc_uncorrected: 0, throttle: 0, apps: [], cuda: '12.4' }
      ],
      process: { found: true, list: [{ pid: 3131, name: 'gufo', mem_mb: 43900, cpu_pct: 24 }], flags: [] },
      service: { description: '', active: false, since: null, cpu_total: 0, memory: 0, memory_peak: 0, tasks: 0, unit: '' },
      top: { cpu: [], mem: [] }
    },
    events: [
      { ts: t - 420, id: 2, level: 'info', type: 'task_start', msg: 'Task #421 started', data: { id: 421 } },
      { ts: t - 30, id: 1, level: 'info', type: 'task_done', msg: 'Task #420 finished', data: { id: 420, total_tokens: 312, decoded_tokens: 269 } }
    ],
    stats: stats({ requests: 47, processed: 4943475, generated: 24863, cached: 4796841 }),
    alerts: [],
    thresholds: DEFAULT_THRESHOLDS,
    inverted_metrics: INVERTED_METRICS
  }
}

// Portal host summaries (shape mirrors backend /api/hosts entries).
export function portalHosts() {
  const t = now()
  return [
    {
      id: 'gpu-box', name: 'GPU Box', online: true, ssh_ok: true,
      model_name: 'Qwen3-30B-A3B-Q4_K_M.gguf', n_params: 30500000000,
      backend_type: 'llamacpp', speed_source: 'api',
      gen_speed_tps: 42.1, prompt_speed_tps: 312.4,
      gpus: [
        { index: 0, util_pct: 79, mem_pct: 80.6 },
        { index: 1, util_pct: 41, mem_pct: 38.7 }
      ],
      cpu_pct: 34, mem_pct: 65.6,
      speed_spark: spark(30, 42),
      alerts: [], alerts_count: 0,
      stats: stats({ requests: 128, processed: 1048576, generated: 65536, cached: 262144 }),
      ts: t
    },
    {
      id: 'edge-node', name: 'Edge Node', online: false, ssh_ok: false,
      model_name: '', n_params: null,
      backend_type: 'llamacpp', speed_source: '',
      gen_speed_tps: 0, prompt_speed_tps: 0,
      gpus: [], cpu_pct: null, mem_pct: null,
      speed_spark: [],
      alerts: [], alerts_count: 0,
      stats: stats({ requests: 0, processed: 0, generated: 0, cached: 0 }),
      ts: t
    }
  ]
}

const slot = (i, processing) => ({
  id: i, n_ctx: 8192, speculative: false,
  is_processing: processing, id_task: processing ? 7 : null,
  n_decoded: processing ? 1024 : 0,
  gen_speed_tps: processing ? 42.1 : 0, prompt_speed_tps: 0,
  ctx_used: processing ? 1280 : 0, ctx_pct: processing ? 15.6 : 0,
  n_prompt_tokens: processing ? 1024 : 0,
  n_prompt_tokens_processed: processing ? 1024 : 0,
  n_prompt_tokens_cache: processing ? 256 : 0,
  n_remain: processing ? 512 : 0
})

// Host detail overview snapshot (shape mirrors backend overview).
export function snapshotFor(id) {
  if (id === 'gufo-box') return gufoSnapshot()
  const t = now()
  const online = id === 'gpu-box'
  const llama = {
    online,
    port: 8080,
    backend_type: 'llamacpp',
    speed_source: online ? 'api' : '',
    gen_speed_tps: online ? 42.1 : 0,
    prompt_speed_tps: online ? 312.4 : 0,
    session_best_gen_tps: online ? 49 : 0,
    session_best_prompt_tps: online ? 360 : 0,
    model: online
      ? {
          name: 'Qwen3-30B-A3B-Q4_K_M.gguf', path: '/opt/models/q.gguf',
          modalities: { vision: false, video: true, audio: true }, capabilities: [],
          n_params: 30500000000,
          n_ctx: 8192, n_ctx_train: 32768, size: 17800000000, ftype: 'Q4_K_M',
          vocab_type: 1, file_size: 17800000000, owned_by: 'llama-server', mmproj_path: null
        }
      : {},
    log: online
      ? {
          available: true,
          state: {
            phase: 'decoding', task_id: 7, n_decoded: 1024, tg_tps: 42.1, tg_3s_tps: 41.8,
            prompt_progress: null, prompt_speed_tps: null, prompt_total_tokens: null,
            prompt_elapsed_s: null, is_child: false, started_at: t - 30
          },
          context: { used: 1280, total: 8192, pct: 15.6, remaining: 6912, truncated: false },
          mtp: { acceptance: 0.62, accepted: 310, generated: 500, mean_len: 2.4 },
          kv: { f_keep: null, f_sim_best: null, selection: null },
          graphs_reused: null,
          boot: null,
          last_task: null,
          last_prefill: null
        }
      : { available: false, state: {}, context: {}, mtp: {}, kv: {}, graphs_reused: null, boot: null, last_task: null, last_prefill: null },
    slots: online ? [slot(0, true), slot(1, false)] : [],
    status: {},
    telemetry: {}
  }
  const events = online
    ? [
        { ts: t - 300, id: 3, level: 'info', type: 'task_start', msg: 'Task #7 started', data: { id: 7 } },
        { ts: t - 240, id: 2, level: 'warn', type: 'alert', msg: 'gpu_util above warn (82.1%)', data: { metric: 'gpu_util', value: 82.1, level: 'warn', alert_id: 2 } },
        { ts: t - 121, id: 1, level: 'info', type: 'task_done', msg: 'Task #6 finished', data: { id: 6, total_tokens: 1024, decoded_tokens: 1024 } }
      ]
    : []
  return {
    ts: t,
    push_interval: 1,
    host: { id, name: online ? 'GPU Box' : 'Edge Node' },
    llama,
    host_metrics: {
      reachable: true,
      sys: { hostname: id, kernel: '6.8.0-test', os: 'linux', uptime_s: 86400, procs: 214 },
      cpu: { model: 'AMD Ryzen 9 5950X', cores: 16, mhz: 3400, usage_pct: online ? 34 : null, per_core_pct: online ? Array.from({ length: 16 }, (_, i) => 20 + (i % 5) * 6) : [], load: [0.34, 0.3, 0.28] },
      mem: { total_mb: 65536, used_mb: 43008, free_mb: 16000, buff_cache_mb: 6528, available_mb: 22528, swap_total_mb: 0, swap_used_mb: 0 },
      disk: { mounts: [{ mount: '/', used_pct: 40 }], read_mb_s: 0, write_mb_s: 0 },
      net: { ifaces: [] },
      gpus: online
        ? [
            { index: 0, name: 'NVIDIA RTX 3090', driver: '550.54', mem_total_mb: 24576, mem_used_mb: 19800, mem_free_mb: 4776, util_pct: 79, mem_util_pct: 80.6, temp_c: 71, power_w: 310, power_limit_w: 350, fan_pct: 62, clock_mhz: null, mem_clock_mhz: null, pcie_gen: null, pcie_width: null, pstate: null, temp_mem_c: null, ecc_corrected: 0, ecc_uncorrected: 0, throttle: 0, apps: [], cuda: '12.4' },
            { index: 1, name: 'NVIDIA RTX 3090', driver: '550.54', mem_total_mb: 24576, mem_used_mb: 9500, mem_free_mb: 15076, util_pct: 41, mem_util_pct: 38.7, temp_c: 64, power_w: 180, power_limit_w: 350, fan_pct: 55, clock_mhz: null, mem_clock_mhz: null, pcie_gen: null, pcie_width: null, pstate: null, temp_mem_c: null, ecc_corrected: 0, ecc_uncorrected: 0, throttle: 0, apps: [], cuda: '12.4' }
          ]
        : [],
      process: { found: online, list: online ? [{ pid: 4242, name: 'llama-server', mem_mb: 20300, cpu_pct: 30 }] : [], flags: [] },
      service: { description: '', active: false, since: null, cpu_total: 0, memory: 0, memory_peak: 0, tasks: 0, unit: '' },
      top: { cpu: [], mem: [] }
    },
    events,
    stats: online
      ? stats({ requests: 128, processed: 1048576, generated: 65536, cached: 262144 })
      : stats({ requests: 0, processed: 0, generated: 0, cached: 0 }),
    alerts: online ? [{ metric: 'gpu_util', level: 'warn', value: 82.1, threshold: 80 }] : [],
    thresholds: DEFAULT_THRESHOLDS,
    inverted_metrics: INVERTED_METRICS
  }
}

// History series (shape mirrors backend history rows).
export function historyFor(id, windowSec) {
  const n = Math.min(windowSec, 60)
  const t = now()
  const out = []
  for (let i = 0; i < n; i++) {
    out.push({
      ts: t - (n - i),
      gen_speed_tps: 42 + Math.sin(i / 4) * 7,
      prompt_speed_tps: i < n - 1 ? 316 + Math.cos(i / 5) * 40 : 0,
      gpu_util: 60 + (i % 12),
      ctx_used: 1300 + (i % 9) * 60,
      mtp_acceptance: 0.64 + Math.sin(i / 6) * 0.05
    })
  }
  return out
}

export function thresholdsPayload() {
  return { thresholds: DEFAULT_THRESHOLDS, inverted_metrics: INVERTED_METRICS, hosts: {} }
}

const json = (obj) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(obj) })

// REST interception only (no WS). opts: { hosts, overview, history }
export async function mockApi(page, opts = {}) {
  const hosts = opts.hosts || portalHosts()
  const overview = opts.overview || {}
  const history = opts.history || {}
  await page.route('**/api/health', (r) => r.fulfill(json({ status: 'ok', hosts: {} })))
  await page.route('**/api/hosts', (r) => r.fulfill(json(hosts)))
  await page.route('**/api/hosts/*/overview', (r) => {
    const id = new URL(r.request().url()).pathname.split('/')[3]
    r.fulfill(json(overview[id] || snapshotFor(id)))
  })
  await page.route('**/api/hosts/*/events**', (r) => {
    const id = new URL(r.request().url()).pathname.split('/')[3]
    r.fulfill(json((overview[id] || snapshotFor(id)).events || []))
  })
  await page.route('**/api/hosts/*/history**', (r) => {
    const id = new URL(r.request().url()).pathname.split('/')[3]
    r.fulfill(json(history[id] || historyFor(id, 60)))
  })
  await page.route('**/api/stats**', (r) => r.fulfill(json({ hosts: {} })))
  await page.route('**/api/thresholds', (r) => r.fulfill(json(thresholdsPayload())))
}

export async function mockPortalWs(page, opts = {}) {
  const hosts = opts.hosts || portalHosts()
  await page.routeWebSocket('**/ws/portal', (ws) => {
    ws.onMessage((msg) => {
      try { if (JSON.parse(String(msg)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })) } catch (e) { /* ignore */ }
    })
    ws.send(JSON.stringify(hosts))
  })
}

export async function mockHostWs(page, hostId, opts = {}) {
  const snap = (opts.hostWs && opts.hostWs[hostId] && opts.hostWs[hostId].snapshot) || snapshotFor(hostId)
  await page.routeWebSocket(`**/ws/hosts/${hostId}`, (ws) => {
    ws.onMessage((msg) => {
      try { if (JSON.parse(String(msg)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })) } catch (e) { /* ignore */ }
    })
    ws.send(JSON.stringify(snap))
  })
}

export async function mockBackend(page, opts = {}) {
  await mockApi(page, opts)
  await mockPortalWs(page, opts)
  const ids = (opts.hosts || portalHosts()).map((h) => h.id)
  for (const id of ids) await mockHostWs(page, id, opts)
}

export async function openPortal(page) {
  await page.goto('/')
  await page.waitForSelector('.portal, [data-state]', { state: 'attached' })
}

export async function openDetail(page, hostId = 'gpu-box') {
  await page.goto(`/host/${hostId}`)
  await page.waitForSelector('[data-state], .detail, .host-detail', { state: 'attached' })
}

export async function setTheme(page, theme) {
  await page.evaluate((t) => localStorage.setItem('llamalens.theme', t), theme)
  await page.reload()
  await page.waitForFunction((t) => document.documentElement.getAttribute('data-theme') === t, theme)
}

export async function setLocale(page, loc) {
  await page.evaluate((l) => localStorage.setItem('llamalens-lang', l), loc)
  await page.reload()
}