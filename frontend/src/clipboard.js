// Clipboard helper with plain-HTTP fallback (design D-9): async Clipboard API
// when available, otherwise hidden textarea + execCommand('copy').
export function legacyCopy(text) {
  if (typeof document === 'undefined') return false
  let ta = null
  try {
    ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '0'
    ta.style.left = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    if (typeof ta.setSelectionRange === 'function') {
      ta.setSelectionRange(0, ta.value.length)
    }
    const ok = typeof document.execCommand === 'function'
      ? document.execCommand('copy')
      : false
    return !!ok
  } catch (e) {
    return false
  } finally {
    if (ta && ta.parentNode) ta.parentNode.removeChild(ta)
  }
}

export async function copyText(text) {
  const value = text === null || text === undefined ? '' : String(text)
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch (e) {
    // plain HTTP origin / denied permission → fall back below
  }
  return legacyCopy(value)
}
