/*
 * React virtual list accessibility regression tests.
 * React 虚拟列表可访问性回归测试。
 */
import { act, createElement, createRef, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YdVirtualList, type YdVirtualListHandle } from './data'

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
})

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 200,
  })
})

interface Row {
  id: number
  name: string
}

function rows(count: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({ id: index, name: `row-${index}` }))
}

const RowVirtualList = YdVirtualList<Row>

function listProps(count: number, activeIndex: number) {
  return {
    items: rows(count),
    itemHeight: 40,
    role: 'listbox',
    activeIndex,
    itemId: (item: Row) => `row-${item.id}`,
    renderItem: (item: Row) => createElement('div', null, item.name),
  }
}

describe('YdVirtualList', () => {
  it('exposes the active option id for aria-activedescendant', async () => {
    const { container } = await mount(
      createElement(RowVirtualList, {
        ...listProps(3, 1),
        isItemSelected: (item: Row) => item.id === 1,
      }),
    )
    const options = Array.from(container.querySelectorAll<HTMLElement>('[role="option"]'))
    expect(options).toHaveLength(3)
    expect(options[1].id).toBe('row-1')
    expect(options[1].getAttribute('aria-selected')).toBe('true')
    expect(container.firstElementChild?.getAttribute('aria-activedescendant')).toBe('row-1')
  })

  it('reports the active item id through onActiveChange', async () => {
    const onActiveChange = vi.fn()
    const { root } = await mount(
      createElement(RowVirtualList, {
        ...listProps(3, 1),
        onActiveChange,
      }),
    )
    expect(onActiveChange).toHaveBeenLastCalledWith({
      index: 1,
      id: 'row-1',
      item: rows(3)[1],
    })

    await act(async () =>
      root.render(
        createElement(RowVirtualList, {
          ...listProps(3, 2),
          onActiveChange,
        }),
      ),
    )
    expect(onActiveChange).toHaveBeenLastCalledWith({
      index: 2,
      id: 'row-2',
      item: rows(3)[2],
    })
  })

  it('clears onActiveChange when the active index becomes invalid', async () => {
    const onActiveChange = vi.fn()
    const { root } = await mount(
      createElement(RowVirtualList, { ...listProps(3, 1), onActiveChange }),
    )
    onActiveChange.mockClear()

    await act(async () =>
      root.render(
        createElement(RowVirtualList, { ...listProps(3, 9), onActiveChange }),
      ),
    )
    expect(onActiveChange).toHaveBeenLastCalledWith(null)
  })

  it('does not repeat onActiveChange for unrelated rerenders', async () => {
    const onActiveChange = vi.fn()
    const { root } = await mount(
      createElement(RowVirtualList, { ...listProps(3, 1), onActiveChange }),
    )
    onActiveChange.mockClear()

    await act(async () =>
      root.render(
        createElement(RowVirtualList, {
          ...listProps(3, 1),
          height: 240,
          onActiveChange,
        }),
      ),
    )
    expect(onActiveChange).not.toHaveBeenCalled()
  })

  it('exposes imperative ids and accepts a stable itemKey', async () => {
    const ref = createRef<YdVirtualListHandle>()
    await mount(
      createElement(RowVirtualList, {
        ...listProps(5, 2),
        itemKey: (item: Row) => item.id,
        ref,
      }),
    )
    expect(ref.current?.getItemId(3)).toBe('row-3')
    expect(ref.current?.getItemId(9)).toBeUndefined()
    expect(ref.current?.getActiveDescendantId()).toBe('row-2')
    expect(typeof ref.current?.scrollToIndex).toBe('function')
    expect(typeof ref.current?.scrollToBottom).toBe('function')
    expect(typeof ref.current?.scrollTop).toBe('function')
  })

  it('keeps the active option mounted when it scrolls outside the virtual window', async () => {
    const { container } = await mount(createElement(RowVirtualList, listProps(200, 150)))
    expect(container.querySelector('#row-150')).not.toBeNull()
    expect(container.firstElementChild?.getAttribute('aria-activedescendant')).toBe('row-150')
    expect(container.querySelectorAll('[role="option"]').length).toBeLessThan(200)
  })

  it('omits listbox-only size metadata on plain list rows', async () => {
    const { container } = await mount(
      createElement(RowVirtualList, {
        items: rows(3),
        itemHeight: 40,
        renderItem: (item: Row) => createElement('div', null, item.name),
      }),
    )
    const item = container.querySelector('[role="listitem"]')
    expect(item?.getAttribute('aria-setsize')).toBeNull()
    expect(item?.getAttribute('aria-posinset')).toBeNull()
  })

  it('does not bind aria-activedescendant on a plain list', async () => {
    const { container } = await mount(
      createElement(RowVirtualList, {
        items: rows(3),
        itemHeight: 40,
        activeIndex: 1,
        renderItem: (item: Row) => createElement('div', null, item.name),
      }),
    )
    expect(container.firstElementChild?.getAttribute('aria-activedescendant')).toBeNull()
  })
})