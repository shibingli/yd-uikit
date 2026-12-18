/*
 * Locale-aware formatting shared by both framework bindings.
 * 两个框架绑定共享的本地化格式化函数。
 */

export type DateInput = Date | number | string | null | undefined

const numberFormatCache = new Map<string, Intl.NumberFormat>()
const relativeTimeFormatCache = new Map<string, Intl.RelativeTimeFormat>()
const FORMAT_CACHE_LIMIT = 50

function getNumberFormat(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options ?? {})}`
  const cached = numberFormatCache.get(key)
  if (cached) return cached
  const formatter = new Intl.NumberFormat(locale, options)
  if (numberFormatCache.size >= FORMAT_CACHE_LIMIT) {
    const first = numberFormatCache.keys().next().value
    if (first !== undefined) numberFormatCache.delete(first)
  }
  numberFormatCache.set(key, formatter)
  return formatter
}

function getRelativeTimeFormat(locale: string): Intl.RelativeTimeFormat {
  const cached = relativeTimeFormatCache.get(locale)
  if (cached) return cached
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (relativeTimeFormatCache.size >= FORMAT_CACHE_LIMIT) {
    const first = relativeTimeFormatCache.keys().next().value
    if (first !== undefined) relativeTimeFormatCache.delete(first)
  }
  relativeTimeFormatCache.set(locale, formatter)
  return formatter
}

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** Stable `YYYY-MM-DD` formatting used by enterprise tables and forms. */
export function formatDate(value: DateInput): string {
  const date = toDate(value)
  if (!date) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 24-hour `HH:mm` or `HH:mm:ss` formatting. */
export function formatTime(value: DateInput, withSeconds = false): string {
  const date = toDate(value)
  if (!date) return ''
  const base = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return withSeconds ? `${base}:${pad(date.getSeconds())}` : base
}

/** Stable `YYYY-MM-DD HH:mm:ss` date-time formatting. */
export function formatDateTime(value: DateInput, withSeconds = true): string {
  const date = toDate(value)
  if (!date) return ''
  return `${formatDate(date)} ${formatTime(date, withSeconds)}`
}

export function formatNumber(
  value: number,
  locale = 'zh-CN',
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return ''
  return getNumberFormat(locale, options).format(value)
}

export function formatCurrency(
  value: number,
  locale = 'zh-CN',
  currency = 'CNY',
): string {
  if (!Number.isFinite(value)) return ''
  return getNumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'symbol',
  }).format(value)
}

export function formatPercent(value: number, locale = 'zh-CN', digits = 0): string {
  if (!Number.isFinite(value)) return ''
  return getNumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/** Human-readable byte size with binary units. | 二进制单位的人类可读字节大小。 */
export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(digits).replace(/\.0+$/, '')} ${units[unit]}`
}

export function formatDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return ''
  const totalSeconds = Math.floor(milliseconds / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const parts: string[] = []
  if (days) parts.push(`${days}d`)
  if (hours || days) parts.push(`${hours}h`)
  if (minutes || hours || days) parts.push(`${minutes}m`)
  parts.push(`${seconds}s`)
  return parts.join(' ')
}

/** Relative time such as "3 minutes ago" using Intl. */
export function formatRelativeTime(value: DateInput, locale = 'zh-CN', now = Date.now()): string {
  const date = toDate(value)
  if (!date) return ''
  const deltaSeconds = Math.round((date.getTime() - now) / 1000)
  const absolute = Math.abs(deltaSeconds)
  const formatter = getRelativeTimeFormat(locale)
  if (absolute < 60) return formatter.format(deltaSeconds, 'second')
  if (absolute < 3600) return formatter.format(Math.round(deltaSeconds / 60), 'minute')
  if (absolute < 86400) return formatter.format(Math.round(deltaSeconds / 3600), 'hour')
  if (absolute < 2592000) return formatter.format(Math.round(deltaSeconds / 86400), 'day')
  if (absolute < 31536000) return formatter.format(Math.round(deltaSeconds / 2592000), 'month')
  return formatter.format(Math.round(deltaSeconds / 31536000), 'year')
}

export function truncateText(text: string, maxLength: number): string {
  if (maxLength <= 0 || text.length <= maxLength) return text
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`
}