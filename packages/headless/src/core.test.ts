import { describe, expect, it } from 'vitest'
import {
  buildPaginationItems,
  clampPage,
  filterFuzzy,
  fuzzyMatch,
  getPageCount,
  highlightSegments,
} from './index'

describe('pagination', () => {
  it('computes page counts and clamps invalid pages', () => {
    expect(getPageCount(101, 20)).toBe(6)
    expect(getPageCount(0, 20)).toBe(1)
    expect(clampPage(0, 6)).toBe(1)
    expect(clampPage(99, 6)).toBe(6)
  })

  it('builds compact items with ellipses and stable keys', () => {
    const items = buildPaginationItems({ page: 10, pageCount: 20 })
    expect(items[0]).toEqual({ type: 'page', page: 1, key: 'page-1' })
    expect(items.at(-1)).toEqual({ type: 'page', page: 20, key: 'page-20' })
    expect(items.filter((item) => item.type === 'ellipsis')).toHaveLength(2)
    expect(items.some((item) => item.page === 10)).toBe(true)
  })

  it('fills a one-page gap instead of rendering an ellipsis', () => {
    const items = buildPaginationItems({ page: 4, pageCount: 6, siblingCount: 0 })
    expect(items.map((item) => item.page ?? '…')).toEqual([1, '…', 4, 5, 6])
  })

  it('returns all pages for small page counts', () => {
    const items = buildPaginationItems({ page: 2, pageCount: 4 })
    expect(items.map((item) => item.page)).toEqual([1, 2, 3, 4])
  })
})

describe('fuzzy search', () => {
  it('matches subsequences and prefers prefixes', () => {
    expect(fuzzyMatch('usr', 'User settings').score).toBeGreaterThan(0)
    expect(fuzzyMatch('settings', 'User settings').score).toBeGreaterThan(0)
    expect(fuzzyMatch('xyz', 'User settings').score).toBe(-1)
    const results = filterFuzzy(
      ['Order history', 'User settings', 'System settings'],
      'set',
      (item) => item,
    )
    expect(results[0].toLowerCase()).toContain('set')
  })

  it('produces safe highlight segments', () => {
    const segments = highlightSegments('abcdef', 'ace')
    expect(segments.filter((segment) => segment.matched).map((segment) => segment.text).join('')).toBe(
      'ace',
    )
    expect(segments.map((segment) => segment.text).join('')).toBe('abcdef')
  })
})