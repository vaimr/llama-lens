// Detail-view keyboard layer helpers (design D-7).
export function isEditableTarget(el) {
  if (!el) return false
  const tag = String(el.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (el.isContentEditable === true) return true
  if (el.getAttribute) {
    const ce = el.getAttribute('contenteditable')
    if (ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false') return true
  }
  return false
}

export function shouldIgnoreShortcut(el) {
  return isEditableTarget(el)
}

export function nextEventSelection(current, length, key) {
  if (!length) return null
  if (current === null || current === undefined) return length - 1
  if (key === 'j') return Math.min(length - 1, current + 1)
  if (key === 'k') return Math.max(0, current - 1)
  return current
}

// Full detail-view shortcut map (design item 5): section tabs 1..N, copy
// selected request/model, help overlay. j/k stays owned by EventFeed.
export function shortcutAction(key, { tabCount = 0 } = {}) {
  if (key === '?') return { type: 'help' }
  if (key === 'Escape' || key === 'Esc') return { type: 'escape' }
  if (key === 'c') return { type: 'copy' }
  if (/^[1-9]$/.test(String(key))) {
    const index = Number(key) - 1
    if (index < tabCount) return { type: 'tab', index }
  }
  return null
}
