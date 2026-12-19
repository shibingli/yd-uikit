import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import {
  SELECT_VIRTUAL_LIST_PADDING,
  SELECT_VIRTUAL_ROW_GAP,
  SELECT_VIRTUAL_SINGLE_ROW_HEIGHT,
  useSelectVirtualizer,
} from './useSelectVirtualizer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe({
  count,
  rowHeight = SELECT_VIRTUAL_SINGLE_ROW_HEIGHT,
  activeIndex = -1,
  open = true,
}: {
  count: number
  rowHeight?: number
  activeIndex?: number
  open?: boolean
}) {
  const virtual = useSelectVirtualizer({ count, rowHeight, activeIndex, open })
  return createElement(
    'div',
    {
      ref: virtual.containerRef,
      'data-item-count': virtual.items.length,
      'data-total': virtual.totalSize,
    },
    virtual.items.map((item) =>
      createElement('span', {
        key: item.key,
        'data-index': item.index,
        'data-start': item.start,
        'data-size': item.size,
      }),
    ),
  )
}

async function mount(element: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(element))
  return { container, root }
}

function rows(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('span'))
}

describe('useSelectVirtualizer', () => {
  it('keeps a bounded window for 5,000 rows', async () => {
    const { container, root } = await mount(createElement(Probe, { count: 5000 }))
    const host = container.firstElementChild as HTMLElement
    const stride = SELECT_VIRTUAL_SINGLE_ROW_HEIGHT + SELECT_VIRTUAL_ROW_GAP

    expect(Number(host.getAttribute('data-item-count'))).toBeGreaterThan(0)
    expect(Number(host.getAttribute('data-item-count'))).toBeLessThan(20)
    expect(Number(host.getAttribute('data-total'))).toBe(
      5000 * stride + SELECT_VIRTUAL_LIST_PADDING * 2,
    )
    expect(rows(container).length).toBeLessThan(20)
    await act(async () => root.unmount())
    container.remove()
  })

  it('lays rows out with a fixed stride and no overlap', async () => {
    const { container, root } = await mount(createElement(Probe, { count: 5000 }))
    const rendered = rows(container)
    const stride = SELECT_VIRTUAL_SINGLE_ROW_HEIGHT + SELECT_VIRTUAL_ROW_GAP
    for (let index = 0; index < rendered.length; index += 1) {
      const size = Number(rendered[index].getAttribute('data-size'))
      expect(size).toBe(stride)
      if (index > 0) {
        const previousStart = Number(rendered[index - 1].getAttribute('data-start'))
        const start = Number(rendered[index].getAttribute('data-start'))
        expect(start - previousStart).toBe(stride)
        expect(previousStart + SELECT_VIRTUAL_SINGLE_ROW_HEIGHT).toBeLessThanOrEqual(start)
      }
    }
    await act(async () => root.unmount())
    container.remove()
  })

  it('includes an off-screen active row so ARIA always resolves', async () => {
    const { container, root } = await mount(
      createElement(Probe, { count: 5000, activeIndex: 4999 }),
    )
    const rendered = rows(container)
    expect(rendered.length).toBeLessThan(20)
    const active = rendered.find((row) => row.getAttribute('data-index') === '4999')
    expect(active).toBeDefined()
    expect(Number(active?.getAttribute('data-start'))).toBe(
      SELECT_VIRTUAL_LIST_PADDING +
        4999 * (SELECT_VIRTUAL_SINGLE_ROW_HEIGHT + SELECT_VIRTUAL_ROW_GAP),
    )
    await act(async () => root.unmount())
    container.remove()
  })

  it('fills the measured viewport plus overscan', async () => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(320)
    const { container, root } = await mount(createElement(Probe, { count: 5000 }))
    const itemCount = Number(
      (container.firstElementChild as HTMLElement).getAttribute('data-item-count'),
    )
    expect(itemCount).toBeGreaterThan(5)
    expect(itemCount).toBeLessThan(25)
    expect(rows(container).length).toBe(itemCount)
    await act(async () => root.unmount())
    container.remove()
  })

  it('clears the window when the popover is closed', async () => {
    const { container, root } = await mount(createElement(Probe, { count: 5000, open: false }))
    const host = container.firstElementChild as HTMLElement
    expect(host.getAttribute('data-item-count')).toBe('0')
    expect(host.getAttribute('data-total')).toBe('0')
    await act(async () => root.unmount())
    container.remove()
  })

  it('uses a taller stride when rows carry descriptions', async () => {
    const { container, root } = await mount(createElement(Probe, { count: 5000, rowHeight: 48 }))
    const rendered = rows(container)
    expect(Number(rendered[1].getAttribute('data-start'))).toBe(
      SELECT_VIRTUAL_LIST_PADDING + 50,
    )
    expect(Number(rendered[0].getAttribute('data-size'))).toBe(50)
    await act(async () => root.unmount())
    container.remove()
  })
})
