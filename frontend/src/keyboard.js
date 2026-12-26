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
