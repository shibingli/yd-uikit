/*
 * React log viewer regressions: bounded virtual rows, opt-out and line wrapping.
 * React 日志面板回归测试：虚拟行边界、关闭虚拟化与换行。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { YdLogViewer } from './log'
import type { YdLogEntry } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(element: ReactElement): Promise<Mounted> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return { container, root }
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

function makeEntries(count: number): YdLogEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `entry-${index}`,
    timestamp: 1_700_000_000_000 + index,
    level: index % 5 === 0 ? 'warn' : 'info',
    message: `line ${index} ${'detail '.repeat(12)}`,
  }))
}

describe('YdLogViewer virtualization and wrapping', () => {
  it('bounds the DOM for 5000 entries', async () => {
    const { container } = await mount(
      createElement(YdLogViewer, { entries: makeEntries(5000) }),
    )

    const rows = container.querySelectorAll('.yd-log-row')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(100)
    expect(rows[0].getAttribute('data-virtual')).toBe('true')
  })

  it('renders every entry when virtualization is disabled', async () => {
    const { container } = await mount(
      createElement(YdLogViewer, { entries: makeEntries(120), virtual: false }),
    )

    const rows = container.querySelectorAll('.yd-log-row')
    expect(rows.length).toBe(120)
    expect(rows[0].getAttribute('data-virtual')).toBeNull()
  })

  it('wraps lines with the shared class and data flag', async () => {
    const { container } = await mount(
      createElement(YdLogViewer, { entries: makeEntries(5000), wrapLines: true }),
    )

    const rows = container.querySelectorAll<HTMLElement>('.yd-log-row')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(100)
    expect(rows[0].classList.contains('whitespace-pre-wrap')).toBe(true)
    expect(rows[0].getAttribute('data-wrap')).toBe('true')
  })

  it('honours the overscan prop', async () => {
    const tight = await mount(
      createElement(YdLogViewer, { entries: makeEntries(5000), overscan: 1 }),
    )
    const wide = await mount(
      createElement(YdLogViewer, { entries: makeEntries(5000), overscan: 12 }),
    )

    const tightRows = tight.container.querySelectorAll('.yd-log-row').length
    const wideRows = wide.container.querySelectorAll('.yd-log-row').length
    expect(tightRows).toBeGreaterThan(0)
    expect(wideRows).toBeGreaterThan(tightRows)
    expect(wideRows).toBeLessThan(100)
  })
})