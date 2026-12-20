/*
 * React pagination and tabs regressions: stale clamp dependencies and tab parity.
 * React 分页与标签页回归测试：钳制依赖过期与标签页能力对齐。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdPagination, YdTabs, YdVirtualPagination } from './data'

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

const tabItems = [
  { key: 'a', label: 'A' },
  { key: 'b', label: 'B' },
]

describe('YdPagination page clamp', () => {
  it('clamps once when only the page changes beyond the page count', async () => {
    const onPageChange = vi.fn()
    const { root } = await mount(
      createElement(YdPagination, { page: 5, pageCount: 20, onPageChange }),
    )

    await act(async () => {
      root.render(createElement(YdPagination, { page: 99, pageCount: 20, onPageChange }))
    })
    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(onPageChange).toHaveBeenCalledWith(20)

    // A fresh callback identity must not re-emit the same clamp. | 新的回调引用不得重复发送同一次钳制。
    const next = vi.fn()
    await act(async () => {
      root.render(createElement(YdPagination, { page: 99, pageCount: 20, onPageChange: next }))
    })
    expect(next).not.toHaveBeenCalled()
  })

  it('clamps the virtual pagination for the same page-only change', async () => {
    const onPageChange = vi.fn()
    const { root } = await mount(
      createElement(YdVirtualPagination, { page: 5, pageCount: 20, onPageChange }),
    )

    await act(async () => {
      root.render(
        createElement(YdVirtualPagination, { page: 99, pageCount: 20, onPageChange }),
      )
    })
    expect(onPageChange).toHaveBeenCalledTimes(1)
    expect(onPageChange).toHaveBeenCalledWith(20)
  })
})

describe('YdTabs parity', () => {
  it('exposes vertical orientation and moves with Up/Down keys', async () => {
    const { container } = await mount(
      createElement(YdTabs, { items: tabItems, orientation: 'vertical' }),
    )

    const tablist = container.querySelector('[role="tablist"]')
    expect(tablist?.getAttribute('aria-orientation')).toBe('vertical')

    const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'))
    tabs[0].focus()
    await act(async () => {
      tabs[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
      )
    })
    expect(tabs[0].getAttribute('aria-selected')).toBe('false')
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')

    await act(async () => {
      tabs[1].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
      )
    })
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
  })

  it('renders named close and add controls and reports callbacks', async () => {
    const onClose = vi.fn()
    const onAdd = vi.fn()
    const { container } = await mount(
      createElement(YdTabs, {
        items: tabItems,
        closable: true,
        onClose,
        addable: true,
        onAdd,
      }),
    )

    const closeButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[aria-label="关闭标签"]'),
    )
    expect(closeButtons).toHaveLength(2)

    await act(async () => closeButtons[0].click())
    expect(onClose).toHaveBeenCalledWith('a')
    // Closing is not selecting. | 关闭不等于选择。
    expect(container.querySelectorAll('[role="tab"]')[0].getAttribute('aria-selected')).toBe('true')

    const addButton = container.querySelector<HTMLButtonElement>('button[aria-label="打开"]')
    expect(addButton).not.toBeNull()
    await act(async () => addButton?.click())
    expect(onAdd).toHaveBeenCalledTimes(1)
  })
})