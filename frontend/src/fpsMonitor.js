// Low-FPS detection used to suggest simplified mode (design D4).
export function evaluateFpsSuggestion({
  avgFps,
  cardCount,
  simplified = false,
  sustainedMs = 4000,
  minSustainedMs = 3000,
  threshold = 30,
  minCards = 20
}) {
  if (simplified) return false
  if (!Number.isFinite(avgFps) || expanded(avgFps) >= threshold) return false
  if (!Number.isFinite(cardCount) || cardCount < minCards) return false
  if (!Number.isFinite(sustainedMs) || sustainedMs < minSustainedMs) return false
  return true
}

function expanded(n) {
  return Number(n)
}

export function createFpsMonitor({
  raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null,
  cancelRaf = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null,
  windowMs = 4000,
  threshold = 30,
  minCards = 20,
  getCardCount = () => 0,
  isSimplified = () => false,
  onSuggest = null,
  onSample = null
} = {}) {
  let running = false
  let handle = null
  let firstTs = null
  let frames = 0
  let lastSuggestedAt = 0

  function resetWindow(ts) {
    firstTs = ts
    frames = 0
  }

  function tick(ts) {
    if (!running) return
    if (firstTs === null) firstTs = ts
    frames += 1
    const elapsed = ts - firstTs
    if (elapsed >= windowMs) {
      const avgFps = elapsed > 0 ? (frames * 1000) / elapsed : 0
      const cardCount = getCardCount()
      const suggestion = evaluateFpsSuggestion({
        avgFps,
        cardCount,
        simplified: isSimplified(),
        sustainedMs: elapsed,
        threshold,
        minCards
      })
      if (typeof onSample === 'function') {
        onSample({ avgFps, cardCount, suggestion, elapsed })
      }
      if (suggestion && (lastSuggestedAt === 0 || ts - lastSuggestedAt >= windowMs)) {
        lastSuggestedAt = ts
        if (typeof onSuggest === 'function') onSuggest(avgFps)
      }
      resetWindow(ts)
    }
    if (running && typeof raf === 'function') handle = raf(tick)
  }

  function start() {
    if (running) return
    running = true
    firstTs = null
    frames = 0
    lastSuggestedAt = 0
    if (typeof raf === 'function') handle = raf(tick)
  }

  function stop() {
    running = false
    if (handle !== null && typeof cancelRaf === 'function') {
      try { cancelRaf(handle) } catch (e) { /* ignore */ }
    }
    handle = null
  }

  // Deterministic test seam: feed a batch of frame timestamps.
  function feed(timestamps) {
    for (const ts of timestamps) {
      if (firstTs === null) firstTs = ts
      frames += 1
      const elapsed = ts - firstTs
      if (elapsed >= windowMs) {
        const avgFps = elapsed > 0 ? (frames * 1000) / elapsed : 0
        const cardCount = getCardCount()
        const suggestion = evaluateFpsSuggestion({
          avgFps,
          cardCount,
          simplified: isSimplified(),
          sustainedMs: elapsed,
          threshold,
          minCards
        })
        if (typeof onSample === 'function') onSample({ avgFps, cardCount, suggestion, elapsed })
        if (suggestion && (lastSuggestedAt === 0 || ts - lastSuggestedAt >= windowMs)) {
          lastSuggestedAt = ts
          if (typeof onSuggest === 'function') onSuggest(avgFps)
        }
        resetWindow(ts)
      }
    }
  }

  return { start, stop, feed, get running() { return running } }
}
