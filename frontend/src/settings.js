import { reactive } from 'vue'

export const SIMPLIFIED_KEY = 'llamalens.simplified'

function readSimplified() {
  try {
    return localStorage.getItem(SIMPLIFIED_KEY) === 'true'
  } catch (e) {
    return false
  }
}

export const settings = reactive({
  simplified: readSimplified()
})

export function applySimplified() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (settings.simplified) root.setAttribute('data-simplified', 'true')
  else root.removeAttribute('data-simplified')
}

export function setSimplified(value) {
  settings.simplified = !!value
  try {
    localStorage.setItem(SIMPLIFIED_KEY, settings.simplified ? 'true' : 'false')
  } catch (e) { /* privacy mode */ }
  applySimplified()
}

export function initSettings() {
  applySimplified()
}
