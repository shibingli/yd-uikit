/*
 * React tabs state regression tests.
 * React 标签页状态回归测试。
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdTabs } from './data'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return { container, root }
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
})

const items = [
  { key: 'a', label: 'A' },
  { key: 'b', label: 'B' },
]

describe('YdTabs', () => {
  it('supports uncontrolled selection', async () => {
    const { container } = await mount(createElement(YdTabs, { items }))
    const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'))
    await act(async () => tabs[1].click())
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
  })

  it('reports the fallback tab when the active tab becomes disabled', async () => {
    const onChange = vi.fn()
    const { root } = await mount(
      createElement(YdTabs, { items, activeKey: 'a', onChange }),
    )
    await act(async () =>
      root.render(
        createElement(YdTabs, {
          items: [
            { key: 'a', label: 'A', disabled: true },
            { key: 'b', label: 'B' },
          ],
          activeKey: 'a',
          onChange,
        }),
      ),
    )
    expect(onChange).toHaveBeenLastCalledWith('b')
  })
})