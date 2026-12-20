import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdIcon } from './icon'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  vi.restoreAllMocks()
})

describe('YdIcon renderer', () => {
  it('renders standards-based SVG attributes without React DOM warnings', async () => {
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(' '))
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push({ container, root })
    await act(async () => {
      root.render(<YdIcon name="search" title="Search" />)
    })
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('stroke-width')).toBe('2')
    expect(svg?.getAttribute('stroke-linecap')).toBe('round')
    expect(svg?.getAttribute('aria-hidden')).toBeNull()
    expect(svg?.getAttribute('role')).toBe('img')
    expect(errors.filter((message) => /Invalid DOM property/i.test(message))).toEqual([])
  })

  it('falls back for unknown icons and renders on the server', () => {
    const markup = renderToString(<YdIcon name="search" decorative />)
    expect(markup).toContain('stroke-width="2"')
    expect(markup).toContain('aria-hidden="true"')
    const missing = renderToString(<YdIcon name="not-a-real-icon" />)
    expect(missing).toContain('yd-icon-missing')
    expect(missing).toContain('data-icon="not-a-real-icon"')
  })
})