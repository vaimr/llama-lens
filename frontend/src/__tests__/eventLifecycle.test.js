import { describe, it, expect, beforeEach } from 'vitest'
import {
  ACK_KEY_PREFIX,
  ACK_LIMIT,
  eventKey,
  loadAckMap,
  saveAckMap,
  pruneAckMap,
  acknowledgeEvent,
  isAcknowledged,
  buildEventRows
} from '../eventLifecycle'

function memoryStorage(initial = {}) {
  const store = { ...initial }
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v) },
    removeItem: (k) => { delete store[k] },
    _store: store
  }
}

const alert = (over = {}) => ({
  ts: 1000,
  level: 'warn',
  type: 'alert',
  id: over.id ?? 7,
  data: { metric: 'gpu_util', level: 'warn', op: '≥', threshold: 80, ...(over.data || {}) }
})

const recovery = (over = {}) => ({
  ts: over.ts ?? 1060,
  level: 'info',
  type: 'alert',
  id: over.id ?? 99,
  data: { metric: 'gpu_util', recovered: true, alert_id: over.alert_id ?? 7, ...(over.data || {}) }
})

describe('eventLifecycle keys and storage', () => {
  it('eventKey prefers id, falls back to ts#index', () => {
    expect(eventKey({ id: 42, ts: 5 })).toBe('42')
    expect(eventKey({ ts: 5 }, 3)).toBe('5#3')
    expect(eventKey({}, 0)).toBe('0#0')
  })

  it('loadAckMap returns {} for missing/corrupt/non-object payloads', () => {
    const storage = memoryStorage({
      [ACK_KEY_PREFIX + 'h1']: JSON.stringify({ 7: 123 }),
      [ACK_KEY_PREFIX + 'bad']: '{not json',
      [ACK_KEY_PREFIX + 'arr']: JSON.stringify([1, 2])
    })
    expect(loadAckMap('h1', storage)).toEqual({ 7: 123 })
    expect(loadAckMap('missing', storage)).toEqual({})
    expect(loadAckMap('bad', storage)).toEqual({})
    expect(loadAckMap('arr', storage)).toEqual({})
    expect(loadAckMap('h1', null)).toEqual({})
  })

  it('saveAckMap round-trips and tolerates missing storage', () => {
    const storage = memoryStorage()
    saveAckMap('h1', { 7: 111 }, storage)
    expect(loadAckMap('h1', storage)).toEqual({ 7: 111 })
    expect(() => saveAckMap('h1', { 7: 1 }, null)).not.toThrow()
  })

  it('pruneAckMap keeps the most recent ACK_LIMIT entries', () => {
    const map = {}
    for (let i = 0; i < ACK_LIMIT + 50; i++) map[String(i)] = i * 10
    const pruned = pruneAckMap(map)
    expect(Object.keys(pruned).length).toBe(ACK_LIMIT)
    // Newest timestamps kept
    expect(pruned[String(ACK_LIMIT + 49)]).toBe((ACK_LIMIT + 49) * 10)
    expect(pruned['0']).toBeUndefined()
    expect(isAcknowledged(pruned, String(ACK_LIMIT + 49))).toBe(true)
    expect(isAcknowledged(pruned, '0')).toBe(false)
  })

  it('acknowledgeEvent adds, persists pruned map, and is idempotent per key', () => {
    const storage = memoryStorage()
    let map = {}
    map = acknowledgeEvent('h1', '7', map, storage, 100)
    map = acknowledgeEvent('h1', '8', map, storage, 200)
    expect(isAcknowledged(map, '7')).toBe(true)
    expect(loadAckMap('h1', storage)).toEqual({ 7: 100, 8: 200 })
  })
})

describe('buildEventRows', () => {
  it('maps non-alert events to plain rows', () => {
    const rows = buildEventRows([
      { ts: 10, type: 'llama_up', data: {} },
      { ts: 11, type: 'ssh_up', data: {} }
    ], { now: 100, ackMap: {} })
    expect(rows.length).toBe(2)
    rows.forEach((r) => {
      expect(r.alert).toBe(false)
      expect(r.status).toBe('plain')
      expect(r.durationSec).toBeNull()
      expect(r.startTs).toBe(r.event.ts)
    })
    expect(rows[0].key).toBe('10#0')
  })

  it('maps an active alert to a new row with live duration', () => {
    const rows = buildEventRows([alert({ ts: 1000 })], { now: 1060, ackMap: {} })
    expect(rows.length).toBe(1)
    const r = rows[0]
    expect(r.alert).toBe(true)
    expect(r.status).toBe('new')
    expect(r.startTs).toBe(1000)
    expect(r.endTs).toBeNull()
    expect(r.durationSec).toBe(60)
    expect(r.acknowledged).toBe(false)
  })

  it('marks acknowledged alerts when ack map contains id or key', () => {
    const ev = alert({ ts: 1000 })
    expect(buildEventRows([ev], { now: 1060, ackMap: { 7: 10 } })[0].status).toBe('acknowledged')
    // key fallback form (no id)
    const noId = { ts: 500, type: 'alert', data: { metric: 'cpu', level: 'warn' } }
    const rows = buildEventRows([noId], { now: 600, ackMap: { '500#0': 10 } })
    expect(rows[0].status).toBe('acknowledged')
    expect(rows[0].acknowledged).toBe(true)
  })

  it('pairs recovery via alert_id → resolved row with frozen duration', () => {
    const rows = buildEventRows(
      [alert({ ts: 1000, id: 7 }), recovery({ ts: 1060, alert_id: 7 })],
      { now: 5000, ackMap: {} }
    )
    // The consumed recovery is not rendered as a separate row
    expect(rows.length).toBe(1)
    const r = rows[0]
    expect(r.status).toBe('resolved')
    expect(r.endTs).toBe(1060)
    expect(r.durationSec).toBe(60) // frozen: recovery ts − start, not now
    expect(r.recovered).toBe(true)
    expect(r.recoveryEvent).toBeTruthy()
  })

  it('pairs legacy recovery without alert_id by metric (latest before recovery)', () => {
    const a1 = { ts: 100, type: 'alert', id: 1, data: { metric: 'cpu', level: 'warn' } }
    const a2 = { ts: 200, type: 'alert', id: 2, data: { metric: 'cpu', level: 'warn' } }
    const rec = { ts: 300, type: 'alert', id: 3, data: { metric: 'cpu', recovered: true } }
    const rows = buildEventRows([a1, a2, rec], { now: 9999, ackMap: {} })
    const byId = Object.fromEntries(rows.map((r) => [r.alertId, r]))
    expect(byId['2'].status).toBe('resolved')
    expect(byId['2'].endTs).toBe(300)
    expect(byId['1'].status).toBe('new') // unmatched older alert stays active
    expect(rows.length).toBe(2) // recovery consumed
  })

  it('unmatched recovery without alert_id renders as its own resolved row', () => {
    const rec = { ts: 300, type: 'alert', id: 3, data: { metric: 'mem', recovered: true } }
    const rows = buildEventRows([rec], { now: 9999, ackMap: {} })
    expect(rows.length).toBe(1)
    expect(rows[0].status).toBe('resolved')
    expect(rows[0].durationSec).toBe(0)
  })

  it('resolved wins over acknowledged', () => {
    const rows = buildEventRows(
      [alert({ ts: 1000, id: 7 }), recovery({ ts: 1060, alert_id: 7 })],
      { now: 5000, ackMap: { 7: 10 } }
    )
    expect(rows[0].status).toBe('resolved')
  })

  it('duration grows with now for active alerts and is stable across rebuilds', () => {
    const events = [alert({ ts: 1000, id: 7 })]
    const r1 = buildEventRows(events, { now: 1010, ackMap: {} })[0]
    const r2 = buildEventRows(events, { now: 1090, ackMap: {} })[0]
    expect(r1.durationSec).toBe(10)
    expect(r2.durationSec).toBe(90)
  })

  it('tolerates null/empty event lists', () => {
    expect(buildEventRows([], {})).toEqual([])
    expect(buildEventRows(null, {})).toEqual([])
  })
})