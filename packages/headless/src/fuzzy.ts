/*
 * Small fuzzy matcher for selects, trees and command palettes.
 * 用于选择器、树与命令面板的轻量模糊匹配器。
 */

const WORD_BOUNDARY = /[\s\-_./:()[\]{}]/

export function normalizeSearchText(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export interface FuzzyMatch {
  score: number
  matched: number[]
}

/**
 * Scores a subsequence match. Higher is better; -1 means no match.
 * 对子序列匹配评分，越高越好；-1 表示不匹配。
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch {
  const needle = normalizeSearchText(query)
  if (!needle) return { score: 0, matched: [] }
  const haystack = normalizeSearchText(text)
  if (haystack.length === 0) return { score: -1, matched: [] }
  const matched: number[] = []
  let score = 0
  let cursor = 0
  let previousIndex = -2
  for (const char of needle) {
    const index = haystack.indexOf(char, cursor)
    if (index === -1) return { score: -1, matched: [] }
    matched.push(index)
    score += 1
    if (index === previousIndex + 1) score += 3
    if (index === 0 || WORD_BOUNDARY.test(haystack[index - 1] ?? '')) score += 2
    if (index === 0) score += 2
    const gap = index - previousIndex - 1
    if (gap > 0) score -= Math.min(gap, 6) * 0.25
    previousIndex = index
    cursor = index + 1
  }
  // Prefer shorter targets and prefix hits when scores tie. | 分数相同时偏好更短目标与前缀命中。
  score += Math.max(0, 10 - haystack.length * 0.05)
  if (haystack.startsWith(needle)) score += 4
  return { score, matched }
}

export function fuzzyScore(query: string, text: string): number {
  return fuzzyMatch(query, text).score
}

/**
 * Filters and scores items by one or more searchable strings.
 * 按一个或多个可搜索字符串过滤并评分。
 */
export function filterFuzzy<T>(
  items: readonly T[],
  query: string,
  getText: (item: T) => string | readonly string[],
): T[] {
  const needle = query.trim()
  if (!needle) return [...items]
  const scored: Array<{ item: T; score: number; order: number }> = []
  items.forEach((item, order) => {
    const text = getText(item)
    const candidates = typeof text === 'string' ? [text] : text
    let best = -1
    for (const candidate of candidates) {
      best = Math.max(best, fuzzyScore(needle, candidate))
    }
    if (best >= 0) scored.push({ item, score: best, order })
  })
  scored.sort((left, right) => right.score - left.score || left.order - right.order)
  return scored.map((entry) => entry.item)
}

export interface HighlightSegment {
  text: string
  matched: boolean
}

/** Splits text into safe render segments for highlighting without HTML injection. */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const match = fuzzyMatch(query, text)
  if (match.score < 0 || match.matched.length === 0) return [{ text, matched: false }]
  const matchedSet = new Set(match.matched)
  const segments: HighlightSegment[] = []
  let buffer = ''
  let currentMatched = matchedSet.has(0)
  for (let index = 0; index < text.length; index += 1) {
    const isMatched = matchedSet.has(index)
    if (isMatched !== currentMatched && buffer) {
      segments.push({ text: buffer, matched: currentMatched })
      buffer = ''
    }
    currentMatched = isMatched
    buffer += text[index]
  }
  if (buffer) segments.push({ text: buffer, matched: currentMatched })
  return segments
}