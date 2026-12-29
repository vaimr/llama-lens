// Event lifecycle mapping: new -> acknowledged -> resolved (design D8).
// Alert rows pair an active alert event with its recovery event via
// data.alert_id. Non-alert rows (and unmatched recovery events) stay plain.
export const ACK_KEY_PREFIX = 'llamalens.eventAck.'
export const ACK_LIMIT = 200

export function eventKey(event, index = 0) {
  if (event && event.id !== null && event.id !== undefined) return String(event.id)
  const ts = event && event.ts !== undefined ? event.ts : 0
  return `${ts}#${index}`
}

export function loadAckMap(hostId, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {}
  try {
    const raw = storage.getItem(ACK_KEY_PREFIX + hostId)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed
  } catch (e) {
    return {}
  }
}

export function saveAckMap(hostId, map, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return
  try {
    storage.setItem(ACK_KEY_PREFIX + hostId, JSON.stringify(map))
  } catch (e) { /* privacy mode */ }
}

export function pruneAckMap(map, limit = ACK_LIMIT) {
  const entries = Object.entries(map || {})
  if (entries.length <= limit) return { ...(map || {}) }
  entries.sort((a, b) => Number(a[1]) - Number(b[1]))
  return Object.fromEntries(entries.slice(entries.length - limit))
}

export function acknowledgeEvent(hostId, key, map, storage, now = Date.now()) {
  const next = pruneAckMap({ ...(map || {}), [key]: now })
  saveAckMap(hostId, next, storage)
  return next
}

export function isAcknowledged(ackMap, key) {
  return !!(ackMap && Object.prototype.hasOwnProperty.call(ackMap, key))
}

export function buildEventRows(events, { now = Date.now() / 1000, ackMap = {} } = {}) {
  const list = Array.isArray(events) ? events : []
  const recoveriesByAlertId = new Map()
  const recoveriesByMetric = new Map()
  const activeAlerts = new Map()
  const rows = []
  const skip = new Set()

  // First pass: index active alerts and recoveries.
  list.forEach((ev, index) => {
    if (!ev || ev.type !== 'alert') return
    const d = ev.data || {}
    if (d.recovered) {
      if (d.alert_id !== null && d.alert_id !== undefined) {
        const key = String(d.alert_id)
        if (!recoveriesByAlertId.has(key)) recoveriesByAlertId.set(key, { ev, index })
      } else if (d.metric) {
        const key = String(d.metric)
        if (!recoveriesByMetric.has(key)) recoveriesByMetric.set(key, { ev, index })
      }
      return
    }
    const id = ev.id !== null && ev.id !== undefined ? String(ev.id) : null
    if (id) activeAlerts.set(id, { ev, index })
  })

  // Determine which recovery events are consumed by an alert.
  const consumedRecoveries = new Set()
  for (const [alertId, info] of activeAlerts.entries()) {
    const rec = recoveriesByAlertId.get(alertId)
    if (rec) consumedRecoveries.add(rec.index)
  }
  // Legacy payloads without alert_id: pair recovery with the most recent
  // active alert of the same metric before the recovery timestamp.
  list.forEach((ev, index) => {
    if (!ev || ev.type !== 'alert' || !(ev.data && ev.data.recovered)) return
    if (consumedRecoveries.has(index)) return
    const metric = ev.data.metric
    if (!metric) return
    const candidates = []
    list.forEach((a, ai) => {
      if (!a || a.type !== 'alert' || (a.data && a.data.recovered)) return
      if (!a.data || a.data.metric !== metric) return
      if (ai >= index) return
      if (consumedRecoveries.has(ai)) return
      candidates.push({ ai, a })
    })
    if (!candidates.length) return
    // choose latest alert before recovery
    const chosen = candidates[candidates.length - 1]
    const chosenId = chosen.a.id !== null && chosen.a.id !== undefined ? String(chosen.a.id) : null
    if (chosenId) recoveriesByAlertId.set(chosenId, { ev, index })
    else recoveriesByMetric.set(metric, { ev, index })
    consumedRecoveries.add(index)
  })

  list.forEach((ev, index) => {
    if (!ev) return
    if (ev.type !== 'alert') {
      rows.push({
        key: eventKey(ev, index),
        index,
        event: ev,
        kind: ev.type || 'event',
        alert: false,
        status: 'plain',
        metric: null,
        startTs: ev.ts,
        endTs: null,
        durationSec: null,
        acknowledged: false
      })
      return
    }
    const d = ev.data || {}
    if (d.recovered) {
      const consumed = consumedRecoveries.has(index) ||
        recoveriesByAlertId.get(String(d.alert_id))?.index === index
      if (consumed) return
      rows.push({
        key: eventKey(ev, index),
        index,
        event: ev,
        kind: 'alert',
        alert: true,
        alertId: d.alert_id ?? null,
        metric: d.metric || '',
        recovered: true,
        status: 'resolved',
        startTs: ev.ts,
        endTs: ev.ts,
        durationSec: 0,
        acknowledged: false
      })
      return
    }
    const id = ev.id !== null && ev.id !== undefined ? String(ev.id) : eventKey(ev, index)
    let rec = recoveriesByAlertId.get(id)
    if (!rec && d.metric && recoveriesByMetric.has(d.metric)) {
      const candidate = recoveriesByMetric.get(d.metric)
      // Only pair when the recovery is later than the alert and has not
      // already been consumed by another alert's pairing.
      if (candidate.index > index && !consumedRecoveries.has(candidate.index)) rec = candidate
    }
    const ackKey = eventKey(ev, index)
    const acknowledged = isAcknowledged(ackMap, ackKey) || isAcknowledged(ackMap, id)
    const endTs = rec ? rec.ev.ts : null
    const startTs = ev.ts
    const durationEnd = endTs !== null && endTs !== undefined ? endTs : now
    const durationSec = startTs !== null && startTs !== undefined && durationEnd !== null && durationEnd !== undefined
      ? Math.max(0, durationEnd - startTs)
      : null
    const status = endTs !== null && endTs !== undefined ? 'resolved' : (acknowledged ? 'acknowledged' : 'new')
    rows.push({
      key: ackKey,
      index,
      event: ev,
      kind: 'alert',
      alert: true,
      alertId: id,
      metric: d.metric || '',
      level: d.level || '',
      recovered: !!rec,
      status,
      acknowledged,
      startTs,
      endTs,
      durationSec,
      recoveryEvent: rec ? rec.ev : null
    })
  })
  return rows
}
