/*
 * React virtual table, table accessibility and pagination regression tests.
 * React 虚拟表格、表格可访问性与分页回归测试。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YdPagination, YdTable, YdVirtualTable } from './data'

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

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 200,
  })
})

function makeRows(count: number): Array<{ id: number; name: string }> {
  return Array.from({ length: count }, (_, index) => ({ id: index, name: `row-${index}` }))
}

describe('YdVirtualTable', () => {
  it('always renders in virtual mode and windows the rows', async () => {
    const { container } = await mount(
      createElement(YdVirtualTable, {
        columns: [{ key: 'name', label: 'Name' }],
        rows: makeRows(50),
        rowHeight: 40,
        height: 200,
      }),
    )
    const table = container.querySelector('table')
    expect(table?.getAttribute('data-virtual')).toBe('true')
    const rows = Array.from(container.querySelectorAll('tbody tr:not([aria-hidden="true"])'))
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(50)
  })

  it('exposes ARIA row indexes for virtual rows', async () => {
    const { container } = await mount(
      createElement(YdVirtualTable, {
        columns: [{ key: 'name', label: 'Name' }],
        rows: makeRows(50),
        rowHeight: 40,
        height: 200,
      }),
    )
    const rows = Array.from(container.querySelectorAll('tbody tr:not([aria-hidden="true"])'))
    expect(rows[0]?.getAttribute('aria-rowindex')).toBe('2')
    expect(rows[1]?.getAttribute('aria-rowindex')).toBe('3')
    expect(container.querySelector('thead tr')?.getAttribute('aria-rowindex')).toBe('1')
  })

  it('forwards selection and the actions column', async () => {
    const onSelectedChange = vi.fn()
    const { container } = await mount(
      createElement(YdVirtualTable, {
        columns: [{ key: 'name', label: 'Name' }],
        rows: makeRows(3),
        selectable: true,
        selected: ['0'],
        onSelectedChange,
        actions: (row) => createElement('button', { type: 'button' }, `Edit ${String(row.id)}`),
      }),
    )
    expect(container.querySelectorAll('thead input[type="checkbox"]')).toHaveLength(1)
    expect(container.querySelector('tbody tr[data-selected="true"]')).not.toBeNull()
    const firstAction = container.querySelector('tbody td button')
    expect(firstAction?.textContent).toBe('Edit 0')
    await act(async () => (firstAction as HTMLButtonElement).click())
    expect(onSelectedChange).not.toHaveBeenCalled()
  })
})

describe('YdTable', () => {
  it('applies actionsWidth to both the header and body cells', async () => {
    const { container } = await mount(
      createElement(YdTable, {
        columns: [{ key: 'name', label: 'Name' }],
        rows: makeRows(1),
        actions: () => createElement('button', { type: 'button' }, 'Edit'),
        actionsWidth: 120,
      }),
    )
    const headers = Array.from(container.querySelectorAll<HTMLElement>('thead th'))
    const cells = Array.from(container.querySelectorAll<HTMLElement>('tbody td'))
    expect(headers.at(-1)?.style.width).toBe('120px')
    expect(cells.at(-1)?.style.width).toBe('120px')
  })

  it('names clickable rows and activates them from the keyboard', async () => {
    const onRowClick = vi.fn()
    const { container } = await mount(
      createElement(YdTable, {
        columns: [{ key: 'name', label: 'Name' }],
        rows: makeRows(1),
        onRowClick,
        rowLabel: (row) => `Open ${String(row.name)}`,
      }),
    )
    const row = container.querySelector<HTMLElement>('tbody tr')
    expect(row?.getAttribute('aria-label')).toBe('Open row-0')
    expect(row?.tabIndex).toBe(0)

    await act(async () => {
      row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onRowClick).toHaveBeenLastCalledWith({ id: 0, name: 'row-0' }, 0)

    await act(async () => {
      row?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(onRowClick).toHaveBeenCalledTimes(2)
  })

  it('falls back to the localized row number for clickable rows', async () => {
    const { container } = await mount(
      createElement(YdTable, {
        columns: [{ key: 'name', label: 'Name' }],
        rows: makeRows(1),
        onRowClick: () => undefined,
      }),
    )
    const row = container.querySelector<HTMLElement>('tbody tr')
    expect(row?.getAttribute('aria-label')).toBeTruthy()
  })
})

describe('YdPagination jump input', () => {
  it('associates a label and an accessible name with the jump field', async () => {
    const { container } = await mount(
      createElement(YdPagination, {
        total: 100,
        page: 1,
        pageSize: 10,
        showJump: true,
      }),
    )
    const input = container.querySelector<HTMLInputElement>('input[name="page"]')
    expect(input).not.toBeNull()
    expect(input?.id).toBeTruthy()
    expect(input?.getAttribute('aria-label')).toBeTruthy()
    expect(container.querySelector(`label[for="${input?.id}"]`)).not.toBeNull()
  })
})