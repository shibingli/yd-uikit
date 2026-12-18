import { describe, expect, it } from 'vitest'
import {
  getYdIcon,
  hasYdIcon,
  normalizeYdIconName,
  renderYdIcon,
  searchYdIcons,
  ydIconNames,
} from './index'

describe('offline icon core', () => {
  it('resolves canonical and prefixed names', () => {
    expect(hasYdIcon('search')).toBe(true)
    expect(hasYdIcon('lucide:search')).toBe(true)
    expect(normalizeYdIconName('lucide:chevron-down')).toBe('chevron-down')
    expect(getYdIcon('missing-icon')).toBeNull()
  })

  it('resolves legacy aliases without a network call', () => {
    expect(hasYdIcon('alert-triangle')).toBe(true)
    expect(getYdIcon('alert-triangle')).not.toBeNull()
  })

  it('renders an accessible SVG without external references', () => {
    const icon = renderYdIcon('lucide:check', { size: 20, title: 'Done' })
    expect(icon?.attributes.width).toBe('20px')
    expect(icon?.attributes['aria-label']).toBe('Done')
    expect(icon?.body).not.toMatch(/https?:\/\//)
  })

  it('contains a deterministic, non-trivial subset', () => {
    expect(ydIconNames.length).toBeGreaterThan(100)
    expect(searchYdIcons('chart').length).toBeGreaterThan(2)
  })
})