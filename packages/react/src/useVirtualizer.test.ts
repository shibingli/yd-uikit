import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { useVirtualizer } from './useVirtualizer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('useVirtualizer', () => {
  it('does not render-loop with an inline estimate function', async () => {
    let renders = 0
    function Probe() {
      renders += 1
      const { items, totalSize } = useVirtualizer({ count: 10, estimateSize: () => 20 })
      return createElement('div', null, `${items.length}:${totalSize}`)
    }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => root.render(createElement(Probe)))
    expect(renders).toBeLessThan(10)
    await act(async () => root.unmount())
    container.remove()
  })

  it('recomputes the total size when the count changes', async () => {
    function Probe({ count }: { count: number }) {
      const { totalSize } = useVirtualizer({ count, estimateSize: 20 })
      return createElement('div', { 'data-total': totalSize })
    }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => root.render(createElement(Probe, { count: 10 })))
    expect(container.firstElementChild?.getAttribute('data-total')).toBe('200')
    await act(async () => root.render(createElement(Probe, { count: 20 })))
    expect(container.firstElementChild?.getAttribute('data-total')).toBe('400')
    await act(async () => root.unmount())
    container.remove()
  })
})