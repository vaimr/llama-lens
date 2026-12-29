import { locale } from './i18n'

export const LOCALE_TAGS = {
  en: 'en-US',
  ru: 'ru-RU',
  zh: 'zh-CN'
}

export function localeTag(loc) {
  const key = loc || locale.value || 'en'
  return LOCALE_TAGS[key] || 'en-US'
}

function isMissing(value) {
  return value === null || value === undefined || (typeof value === 'number' && Number.isNaN(value))
}

export function formatNumber(value, { minimumFractionDigits = 0, maximumFractionDigits, locale: loc } = {}) {
  if (isMissing(value)) return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const max = maximumFractionDigits === undefined ? minimumFractionDigits : maximumFractionDigits
  try {
    return new Intl.NumberFormat(localeTag(loc), {
      minimumFractionDigits,
      maximumFractionDigits: max
    }).format(n)
  } catch (e) {
    return n.toFixed(minimumFractionDigits)
  }
}

export function formatUnit(value, digits = 1, unit = '', opts = {}) {
  if (isMissing(value)) return '—'
  const num = formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits, ...opts })
  return unit ? `${num} ${unit}` : num
}

export function formatPercent(value, digits = 1, opts = {}) {
  if (isMissing(value)) return '—'
  const num = formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits, ...opts })
  return `${num}%`
}

function toDate(tsSeconds) {
  if (tsSeconds === null || tsSeconds === undefined || tsSeconds === '') return null
  const n = Number(tsSeconds)
  if (!Number.isFinite(n)) return null
  // Backend timestamps are epoch seconds; accept ms if clearly larger.
  const ms = n > 1e12 ? n : n * 1000
  const d = new Date(ms)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatTime(tsSeconds, { locale: loc, timeZone, hour12 = false, fractionalSecondDigits } = {}) {
  const d = toDate(tsSeconds)
  if (!d) return '—'
  const opts = {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12
  }
  if (timeZone) opts.timeZone = timeZone
  if (fractionalSecondDigits) opts.fractionalSecondDigits = fractionalSecondDigits
  try {
    return new Intl.DateTimeFormat(localeTag(loc), opts).format(d)
  } catch (e) {
    return d.toTimeString().slice(0, 8)
  }
}

export function formatDateTime(tsSeconds, { locale: loc, timeZone } = {}) {
  const d = toDate(tsSeconds)
  if (!d) return '—'
  const opts = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }
  if (timeZone) opts.timeZone = timeZone
  try {
    return new Intl.DateTimeFormat(localeTag(loc), opts).format(d)
  } catch (e) {
    return d.toLocaleString()
  }
}

export function formatRelativeAge(seconds) {
  if (isMissing(seconds)) return 0
  return Math.max(0, Math.floor(Number(seconds)))
}

export function formatShortDateTime(tsSeconds, { locale: loc, timeZone } = {}) {
  const d = toDate(tsSeconds)
  if (!d) return '—'
  const opts = {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }
  if (timeZone) opts.timeZone = timeZone
  try {
    return new Intl.DateTimeFormat(localeTag(loc), opts).format(d)
  } catch (e) {
    return d.toLocaleString()
  }
}
