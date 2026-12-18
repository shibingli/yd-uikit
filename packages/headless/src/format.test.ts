import { describe, expect, it } from 'vitest'
import { formatCurrency, formatNumber, formatPercent } from './format'

describe('number formatting', () => {
  it('formats numbers with the requested locale', () => {
    expect(formatNumber(1234.5, 'zh-CN')).toBe('1,234.5')
    expect(formatNumber(1234.5, 'en-US', { maximumFractionDigits: 0 })).toBe('1,235')
  })

  it('formats currency and percentages', () => {
    expect(formatCurrency(1234.5, 'zh-CN', 'CNY')).toContain('1,234.50')
    expect(formatPercent(0.25, 'zh-CN', 0)).toBe('25%')
  })

  it('returns an empty string for non-finite values', () => {
    expect(formatNumber(Number.NaN)).toBe('')
    expect(formatCurrency(Number.POSITIVE_INFINITY)).toBe('')
    expect(formatPercent(Number.NEGATIVE_INFINITY)).toBe('')
  })
})