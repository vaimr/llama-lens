// Reduced-motion helpers shared by CSS-driven and JS-driven animations.
// Safe in jsdom (where window.matchMedia may be absent).
export function prefersReducedMotion() {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch (e) {
    return false
  }
}

export function motionDuration(ms) {
  return prefersReducedMotion() ? 0 : ms
}

export function scrollBehavior() {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}
