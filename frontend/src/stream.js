import { ref, shallowRef, computed, onMounted, onBeforeUnmount, markRaw } from 'vue'
import { api } from './api'

function wsUrl(path) {
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss' : 'ws'
  const host = typeof window !== 'undefined' && window.location ? window.location.host : 'localhost'
  return `${proto}://${host}${path}`
}

const MODES = ['ws', '1s', '2s', '5s', 'paused']
const MODE_MS = { '1s': 1000, '2s': 2000, '5s': 5000 }

function modeKey(hostId) {
  return `llamalens.mode.${hostId}`
}

function readMode(hostId) {
  try {
    if (typeof localStorage === 'undefined') return 'ws'
    const stored = localStorage.getItem(modeKey(hostId))
    if (MODES.includes(stored)) return stored
  } catch (e) { /* privacy mode */ }
  return 'ws'
}

function writeMode(hostId, mode) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(modeKey(hostId), mode)
  } catch (e) { /* privacy mode */ }
}

function errorMessage(e) {
  if (!e) return 'request failed'
  return String(e.message || e)
}

function createTicker(nowRef) {
  let timer = null
  function start() {
    if (timer) return
    nowRef.value = Date.now()
    timer = setInterval(() => { nowRef.value = Date.now() }, 1000)
  }
  function stop() {
    if (timer) { clearInterval(timer); timer = null }
  }
  return { start, stop }
}

/**
 * 单主机数据流：WS 为主，断线立即降级轮询并后台重连。
 * mode: 'ws' | '1s' | '2s' | '5s' | 'paused' (persisted per host)
 */
export function useHostStream(hostId) {
  const snapshot = ref(null)
  const connected = ref(false)
  const degraded = ref(false)
  const mode = ref(readMode(hostId))
  const transport = ref(mode.value === 'paused' ? 'paused' : 'ws')
  const pollIntervalMs = ref(mode.value === 'paused' ? 0 : 1000)
  const lastUpdated = ref(null)
  const status = ref(mode.value === 'paused' ? 'ready' : 'loading')
  const error = ref(null)
  const nowTick = ref(Date.now())
  const ticker = createTicker(nowTick)

  const activeIntervalMs = computed(() => {
    if (mode.value === 'paused') return 0
    if (mode.value === 'ws') return 1000
    return MODE_MS[mode.value] || 1000
  })
  const stale = computed(() => {
    if (mode.value === 'paused' || !lastUpdated.value) return false
    const interval = activeIntervalMs.value || 1000
    return nowTick.value - lastUpdated.value > 2 * interval
  })

  let ws = null
  let pingTimer = null
  let pollTimer = null
  let reconnectTimer = null
  let failCount = 0
  let missedPongs = 0
  let closedByUser = false
  let disposed = false
  let pollInFlight = false
  let pollCtrl = null
  let pollSeq = 0
  let hasData = false

  function clearPing() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null }
  }

  function clearPoll() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
    if (pollCtrl) {
      try { pollCtrl.abort() } catch (e) { /* ignore */ }
      pollCtrl = null
    }
    pollInFlight = false
    pollSeq += 1
  }

  function clearReconnect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  }

  function stopAll() {
    clearPing()
    clearPoll()
    clearReconnect()
  }

  function closeWs() {
    clearPing()
    if (ws) {
      closedByUser = true
      try {
        ws.onopen = null
        ws.onmessage = null
        ws.onclose = null
        ws.onerror = null
        ws.close()
      } catch (e) { /* ignore */ }
      ws = null
    }
    connected.value = false
  }

  function applySnapshot(data) {
    snapshot.value = data
    lastUpdated.value = Date.now()
    nowTick.value = lastUpdated.value
    hasData = true
    status.value = 'ready'
    error.value = null
  }

  async function pollOnce() {
    if (disposed || mode.value === 'paused') return
    if (pollInFlight) return
    pollInFlight = true
    const seq = ++pollSeq
    let ctrl = null
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController()
        pollCtrl = ctrl
      }
      const data = await api.overview(hostId, ctrl ? { signal: ctrl.signal } : undefined)
      if (disposed || seq !== pollSeq || mode.value === 'paused') return
      applySnapshot(data)
    } catch (e) {
      if (disposed || seq !== pollSeq || mode.value === 'paused') return
      if (e && e.name === 'AbortError') return
      error.value = errorMessage(e)
      if (!hasData) status.value = 'error'
    } finally {
      if (pollCtrl === ctrl) pollCtrl = null
      if (seq === pollSeq) pollInFlight = false
    }
  }

  function startPolling(ms) {
    clearPoll()
    clearReconnect()
    if (disposed || mode.value === 'paused') return
    transport.value = 'polling'
    pollIntervalMs.value = ms
    if (pollTimer) clearInterval(pollTimer)
    pollOnce()
    pollTimer = setInterval(pollOnce, ms)
  }

  function startPing() {
    clearPing()
    missedPongs = 0
    pingTimer = setInterval(() => {
      if (ws && ws.readyState === 1) {
        try { ws.send(JSON.stringify({ type: 'ping' })) } catch (e) { /* ignore */ }
        missedPongs += 1
        if (missedPongs >= 3) { try { ws.close() } catch (e) { /* ignore */ } }
      }
    }, 10000)
  }

  function scheduleReconnect() {
    if (disposed || mode.value !== 'ws' || closedByUser) return
    if (reconnectTimer) return
    const delay = Math.min(1000 * 2 ** Math.max(0, failCount - 1), 4000)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (!disposed && mode.value === 'ws' && !closedByUser) connectWs()
    }, delay)
  }

  function connectWs() {
    if (disposed || mode.value !== 'ws') return
    closedByUser = false
    clearReconnect()
    let sock
    try {
      sock = new WebSocket(wsUrl(`/ws/hosts/${encodeURIComponent(hostId)}`))
    } catch (e) {
      degraded.value = true
      failCount += 1
      startPolling(1000)
      scheduleReconnect()
      return
    }
    ws = sock
    transport.value = 'ws'
    pollIntervalMs.value = 1000
    sock.onopen = () => {
      if (ws !== sock) return
      connected.value = true
      degraded.value = false
      failCount = 0
      clearPoll()
      clearReconnect()
      transport.value = 'ws'
      startPing()
    }
    sock.onmessage = (e) => {
      if (ws !== sock) return
      try {
        const data = JSON.parse(e.data)
        if (data && data.type === 'pong') {
          missedPongs = 0
          return
        }
        applySnapshot(data)
      } catch (err) { /* ignore malformed frames */ }
    }
    sock.onclose = () => {
      if (ws !== sock) return
      clearPing()
      ws = null
      connected.value = false
      if (disposed || closedByUser || mode.value !== 'ws') return
      failCount += 1
      degraded.value = true
      // Start fallback polling immediately, while reconnecting in background.
      startPolling(1000)
      scheduleReconnect()
    }
    sock.onerror = () => { try { sock.close() } catch (e) { /* ignore */ } }
  }

  function setMode(m) {
    if (!MODES.includes(m)) return
    mode.value = m
    writeMode(hostId, m)
    closedByUser = true
    closeWs()
    clearPoll()
    clearReconnect()
    failCount = 0
    if (m === 'ws') {
      degraded.value = false
      transport.value = 'ws'
      pollIntervalMs.value = 1000
      closedByUser = false
      connectWs()
    } else if (m === 'paused') {
      transport.value = 'paused'
      pollIntervalMs.value = 0
      degraded.value = false
      // Restored/entered pause: no requests until resumed.
      status.value = 'ready'
    } else {
      degraded.value = false
      startPolling(MODE_MS[m] || 1000)
    }
  }

  function retry() {
    if (mode.value === 'paused') return
    error.value = null
    closedByUser = true
    closeWs()
    clearPoll()
    clearReconnect()
    failCount = 0
    if (!hasData) status.value = 'loading'
    closedByUser = false
    if (mode.value === 'ws') connectWs()
    else startPolling(MODE_MS[mode.value] || 1000)
  }

  onMounted(() => {
    ticker.start()
    if (mode.value === 'paused') {
      // Persisted pause: do not open WS or poll.
      transport.value = 'paused'
      pollIntervalMs.value = 0
      status.value = 'ready'
      return
    }
    if (mode.value === 'ws') connectWs()
    else startPolling(MODE_MS[mode.value] || 1000)
  })

  onBeforeUnmount(() => {
    disposed = true
    closedByUser = true
    ticker.stop()
    stopAll()
    closeWs()
  })

  return {
    snapshot,
    connected,
    degraded,
    mode,
    transport,
    pollIntervalMs,
    lastUpdated,
    stale,
    status,
    error,
    setMode,
    retry
  }
}

/** 门户数据流：WS /ws/portal，断线立即降级 2s 轮询并后台重连。 */
export function usePortalStream() {
  const hosts = shallowRef([])
  const connected = ref(false)
  const transport = ref('ws')
  const pollIntervalMs = ref(2000)
  const lastUpdated = ref(null)
  const status = ref('loading')
  const error = ref(null)
  const nowTick = ref(Date.now())
  const ticker = createTicker(nowTick)

  const stale = computed(() => {
    if (!lastUpdated.value) return false
    const interval = transport.value === 'ws' ? 1000 : pollIntervalMs.value
    return nowTick.value - lastUpdated.value > 2 * (interval || 1000)
  })

  let ws = null
  let pollTimer = null
  let pingTimer = null
  let reconnectTimer = null
  let failCount = 0
  let missedPongs = 0
  let closedByUser = false
  let disposed = false
  let pollInFlight = false
  let pollCtrl = null
  let pollSeq = 0
  let hasData = false

  function clearPing() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null }
  }

  function clearPoll() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
    if (pollCtrl) {
      try { pollCtrl.abort() } catch (e) { /* ignore */ }
      pollCtrl = null
    }
    pollInFlight = false
    pollSeq += 1
  }

  function clearReconnect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  }

  function stopAll() {
    clearPing()
    clearPoll()
    clearReconnect()
  }

  function applyHosts(data) {
    hosts.value = markRaw(Array.isArray(data) ? data : [])
    lastUpdated.value = Date.now()
    nowTick.value = lastUpdated.value
    hasData = true
    status.value = 'ready'
    error.value = null
  }

  async function pollOnce() {
    if (disposed) return
    if (pollInFlight) return
    pollInFlight = true
    const seq = ++pollSeq
    let ctrl = null
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController()
        pollCtrl = ctrl
      }
      const data = await api.hosts(ctrl ? { signal: ctrl.signal } : undefined)
      if (disposed || seq !== pollSeq) return
      applyHosts(data)
    } catch (e) {
      if (disposed || seq !== pollSeq) return
      if (e && e.name === 'AbortError') return
      error.value = errorMessage(e)
      if (!hasData) status.value = 'error'
    } finally {
      if (pollCtrl === ctrl) pollCtrl = null
      if (seq === pollSeq) pollInFlight = false
    }
  }

  function startPolling(ms = 2000) {
    if (disposed) return
    clearPoll()
    clearReconnect()
    transport.value = 'polling'
    pollIntervalMs.value = ms
    pollOnce()
    pollTimer = setInterval(pollOnce, ms)
  }

  function startPing() {
    clearPing()
    missedPongs = 0
    pingTimer = setInterval(() => {
      if (ws && ws.readyState === 1) {
        try { ws.send(JSON.stringify({ type: 'ping' })) } catch (e) { /* ignore */ }
        missedPongs += 1
        if (missedPongs >= 3) { try { ws.close() } catch (e) { /* ignore */ } }
      }
    }, 10000)
  }

  function scheduleReconnect() {
    if (disposed || closedByUser) return
    if (reconnectTimer) return
    const delay = Math.min(1000 * 2 ** Math.max(0, failCount - 1), 4000)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (!disposed && !closedByUser) connect()
    }, delay)
  }

  function connect() {
    if (disposed) return
    closedByUser = false
    clearReconnect()
    let sock
    try {
      sock = new WebSocket(wsUrl('/ws/portal'))
    } catch (e) {
      failCount += 1
      startPolling(2000)
      scheduleReconnect()
      return
    }
    ws = sock
    sock.onopen = () => {
      if (ws !== sock) return
      connected.value = true
      transport.value = 'ws'
      failCount = 0
      clearPoll()
      clearReconnect()
      startPing()
    }
    sock.onmessage = (e) => {
      if (ws !== sock) return
      try {
        const data = JSON.parse(e.data)
        if (data && data.type === 'pong') { missedPongs = 0; return }
        applyHosts(data)
      } catch (err) { /* ignore malformed frames */ }
    }
    sock.onclose = () => {
      if (ws !== sock) return
      clearPing()
      ws = null
      connected.value = false
      if (disposed || closedByUser) return
      failCount += 1
      startPolling(2000)
      scheduleReconnect()
    }
    sock.onerror = () => { try { sock.close() } catch (e) { /* ignore */ } }
  }

  function retry() {
    error.value = null
    closedByUser = true
    if (ws) {
      try {
        ws.onclose = null
        ws.close()
      } catch (e) { /* ignore */ }
      ws = null
    }
    clearPing()
    clearPoll()
    clearReconnect()
    connected.value = false
    failCount = 0
    if (!hasData) status.value = 'loading'
    closedByUser = false
    connect()
  }

  onMounted(() => {
    ticker.start()
    connect()
  })

  onBeforeUnmount(() => {
    disposed = true
    closedByUser = true
    ticker.stop()
    stopAll()
    if (ws) {
      try {
        ws.onclose = null
        ws.onmessage = null
        ws.close()
      } catch (e) { /* ignore */ }
      ws = null
    }
  })

  return {
    hosts,
    connected,
    transport,
    pollIntervalMs,
    lastUpdated,
    stale,
    status,
    error,
    retry
  }
}
