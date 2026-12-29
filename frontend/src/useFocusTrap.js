import { watch, nextTick, onBeforeUnmount } from 'vue'

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]'
].join(',')

export function getFocusable(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (!el) return false
    if (el.hasAttribute && el.hasAttribute('disabled')) return false
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false
    return true
  })
}

// Focus-trapped dialog/menu helper. Traps Tab/Shift+Tab inside containerRef,
// closes on Escape, and restores focus to the previously focused element on
// close/unmount.
// @param {Ref<HTMLElement>} containerRef
// @param {Ref<boolean>|Function} active
// @param {{ onEscape?: Function, restoreFocus?: boolean, initialFocus?: Function }} options
export function useFocusTrap(containerRef, active, options = {}) {
  const isActive = () => !!(typeof active === 'function' ? active() : (active && active.value))
  let previouslyFocused = null
  let listening = false

  function onKeydown(e) {
    if (!isActive()) return
    const container = containerRef && containerRef.value
    if (!container) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (typeof options.onEscape === 'function') options.onEscape(e)
      return
    }
    if (e.key !== 'Tab') return
    const focusables = getFocusable(container)
    if (!focusables.length) {
      e.preventDefault()
      if (typeof container.focus === 'function') container.focus()
      return
    }
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null
    const inside = activeEl && container.contains && container.contains(activeEl)
    if (e.shiftKey) {
      if (!inside || activeEl === first || activeEl === container) {
        e.preventDefault()
        last.focus()
      }
    } else if (!inside || activeEl === last) {
      e.preventDefault()
      first.focus()
    }
  }

  function attach() {
    if (listening || typeof document === 'undefined') return
    document.addEventListener('keydown', onKeydown, true)
    listening = true
  }

  function detach() {
    if (!listening || typeof document === 'undefined') return
    document.removeEventListener('keydown', onKeydown, true)
    listening = false
  }

  function focusInitial() {
    const container = containerRef && containerRef.value
    if (!container) return
    if (typeof options.initialFocus === 'function') {
      const target = options.initialFocus()
      if (target && typeof target.focus === 'function') { target.focus(); return }
    }
    const focusables = getFocusable(container)
    if (focusables.length) { focusables[0].focus(); return }
    if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1')
    if (typeof container.focus === 'function') container.focus()
  }

  function restore() {
    if (options.restoreFocus === false) return
    const target = previouslyFocused
    previouslyFocused = null
    if (target && typeof target.focus === 'function') {
      try { target.focus() } catch (e) { /* element may be detached */ }
    }
  }

  watch(
    isActive,
    (now, was) => {
      if (now) {
        if (typeof document !== 'undefined') previouslyFocused = document.activeElement
        attach()
        nextTick(() => {
          if (isActive()) focusInitial()
        })
      } else {
        detach()
        if (was) restore()
      }
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    detach()
    if (isActive()) restore()
  })

  return { onKeydown, focusInitial, restore, getFocusable: () => getFocusable(containerRef && containerRef.value) }
}
