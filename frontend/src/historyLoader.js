// Guarded history loader: prevents overlapping in-flight history requests and
// discards stale responses via sequence numbers + AbortController.
export function createHistoryLoader({ load, onLoaded, getPaused = () => false, isHidden = () => false } = {}) {
  let seq = 0
  let ctrl = null

  function abort() {
    seq += 1
    if (ctrl) {
      try { ctrl.abort() } catch (e) { /* ignore */ }
      ctrl = null
    }
  }

  async function loadHistory() {
    if (typeof getPaused === 'function' && getPaused()) return { skipped: 'paused' }
    if (typeof isHidden === 'function' && isHidden()) return { skipped: 'hidden' }
    const my = ++seq
    if (ctrl) {
      try { ctrl.abort() } catch (e) { /* ignore */ }
    }
    const myCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null
    ctrl = myCtrl
    try {
      const data = await load(myCtrl ? { signal: myCtrl.signal } : undefined)
      if (my !== seq) return { stale: true }
      if (typeof onLoaded === 'function') onLoaded(data)
      return { stale: false, data }
    } catch (e) {
      if (e && e.name === 'AbortError') return { aborted: true }
      if (my !== seq) return { stale: true }
      return { error: e }
    } finally {
      if (ctrl === myCtrl) ctrl = null
    }
  }

  return {
    loadHistory,
    abort,
    get pending() { return ctrl !== null },
    get seq() { return seq }
  }
}
