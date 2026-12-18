/*
 * React virtual list accessibility regression tests.
 * React 虚拟列表可访问性回归测试。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { YdVirtualList } from './data'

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

  it('keeps the active option mounted when it scrolls outside the virtual window', async () => {
    const { container } = await mount(createElement(RowVirtualList, listProps(200, 150)))
    expect(container.querySelector('#row-150')).not.toBeNull()
    expect(container.firstElementChild?.getAttribute('aria-activedescendant')).toBe('row-150')
    expect(container.querySelectorAll('[role="option"]').length).toBeLessThan(200)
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