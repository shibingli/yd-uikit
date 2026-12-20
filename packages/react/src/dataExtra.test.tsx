/*
 * React data/feedback extras: transfer, tooltip, unauthorized state and messages.
 * React 数据/反馈补充：穿梭框、提示、权限状态与轻量消息。
 */
import { act, createElement, createRef, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  YdMessage,
  YdTooltip,
  YdTransfer,
  YdUnauthorizedState,
  type YdMessageHandle,
  type YdTransferItem,
} from './dataExtra'
import { YdProvider } from './provider'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return container
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  vi.useRealTimers()
})

function withProvider(element: ReactElement): ReactElement {
  return createElement(YdProvider, {
    persist: false,
    locale: 'en-US',
    children: element,
  })
}

function setNativeValue(element: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

const transferItems: YdTransferItem[] = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'gamma', label: 'Gamma', description: 'Third letter' },
  { value: 'delta', label: 'Delta', disabled: true },
]

function TransferHarness({ initial = ['beta'] }: { initial?: string[] }) {
  const [value, setValue] = useState(initial)
  return createElement(YdTransfer, {
    items: transferItems,
    value,
    onChange: setValue,
  })
}

describe('YdTransfer', () => {
  it('renders two labelled panes and keeps the target order', async () => {
    const container = await mount(withProvider(createElement(TransferHarness)))

    expect(container.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Transfer selection',
    )
    const sections = Array.from(container.querySelectorAll('section'))
    expect(sections).toHaveLength(2)
    expect(sections[0]?.querySelector('h3')?.textContent).toBe('Available')
    expect(sections[1]?.querySelector('h3')?.textContent).toBe('Selected')

    const sourceRows = Array.from(sections[0]?.querySelectorAll('.yd-transfer-row') ?? [])
    const targetRows = Array.from(sections[1]?.querySelectorAll('.yd-transfer-row') ?? [])
    expect(sourceRows.map((row) => row.textContent?.trim())).toEqual([
      'Alpha',
      'GammaThird letter',
      'Delta',
    ])
    expect(targetRows.map((row) => row.textContent?.trim())).toEqual(['Beta'])
    expect(sections[0]?.querySelector('h3')?.id).toBeTruthy()
    expect(sections[0]?.querySelector('.yd-transfer-list')?.getAttribute('aria-labelledby')).toBe(
      sections[0]?.querySelector('h3')?.id,
    )
  })

  it('moves selected, filtered and disabled items with localized controls', async () => {
    const container = await mount(withProvider(createElement(TransferHarness)))
    const sections = Array.from(container.querySelectorAll('section'))
    const source = sections[0] as HTMLElement
    const target = sections[1] as HTMLElement

    // Disabled rows expose a disabled checkbox and never move. | 禁用行暴露禁用复选框且不可移动。
    const disabledInput = Array.from(
      source.querySelectorAll<HTMLInputElement>('.yd-transfer-row input[type="checkbox"]'),
    ).find((input) => input.closest('.yd-transfer-row')?.textContent?.includes('Delta'))
    expect(disabledInput?.disabled).toBe(true)

    const alphaInput = Array.from(
      source.querySelectorAll<HTMLInputElement>('.yd-transfer-row input[type="checkbox"]'),
    ).find((input) => input.closest('.yd-transfer-row')?.textContent?.includes('Alpha'))
    await act(async () => alphaInput?.click())
    const add = container.querySelector<HTMLButtonElement>('button[aria-label="Add"]')
    expect(add?.disabled).toBe(false)
    await act(async () => add?.click())
    expect(target.textContent).toContain('Alpha')
    expect(source.textContent).not.toContain('Alpha')

    // Filtering limits selection to the visible list. | 过滤后仅可见列表参与选择。
    const sourceSearch = source.querySelector<HTMLInputElement>(
      'input[placeholder="Search available…"]',
    )
    await act(async () => {
      if (sourceSearch) setNativeValue(sourceSearch, 'gam')
    })
    const filteredRows = source.querySelectorAll('.yd-transfer-row')
    expect(filteredRows).toHaveLength(1)
    expect(filteredRows[0]?.textContent).toContain('Gamma')

    const selectAll = source.querySelector<HTMLInputElement>('input[type="checkbox"]')
    await act(async () => selectAll?.click())
    const addAll = container.querySelector<HTMLButtonElement>('button[aria-label="Add all"]')
    await act(async () => addAll?.click())
    expect(target.textContent).toContain('Gamma')
    expect(target.textContent).not.toContain('Delta')
  })

  it('virtualizes large panes with bounded rows', async () => {
    const largeItems: YdTransferItem[] = Array.from({ length: 500 }, (_, index) => ({
      value: `item-${index}`,
      label: `Item ${index}`,
    }))
    const container = await mount(
      withProvider(createElement(YdTransfer, { items: largeItems, value: [] })),
    )
    const spacer = container.querySelector<HTMLElement>('.yd-transfer-spacer')
    expect(spacer).not.toBeNull()
    expect(spacer?.style.height).toBe(`${500 * 52}px`)
    const rows = container.querySelectorAll('.yd-transfer-row')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(60)
  })

  it('removes target rows and respects read-only mode', async () => {
    const container = await mount(withProvider(createElement(TransferHarness)))
    const target = container.querySelectorAll('section')[1] as HTMLElement
    const betaInput = target.querySelector<HTMLInputElement>(
      '.yd-transfer-row input[type="checkbox"]',
    )
    await act(async () => betaInput?.click())
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Remove"]')
    expect(remove?.disabled).toBe(false)
    await act(async () => remove?.click())
    expect(target.querySelectorAll('.yd-transfer-row')).toHaveLength(0)

    await act(async () =>
      mounted[0]?.root.render(
        withProvider(
          createElement(YdTransfer, {
            items: transferItems,
            value: ['beta'],
            readonly: true,
            onChange: () => undefined,
          }),
        ),
      ),
    )
    const refreshTarget = document.querySelectorAll('section')[1] as HTMLElement
    expect(refreshTarget.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(
      true,
    )
    expect(
      document.querySelector<HTMLButtonElement>('button[aria-label="Remove all"]')?.disabled,
    ).toBe(true)
  })
})

describe('YdTooltip', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('shows on hover after the delay and wires aria-describedby', async () => {
    const container = await mount(
      withProvider(
        createElement(YdTooltip, {
          content: 'Helpful hint',
          showDelay: 300,
          hideDelay: 80,
          children: createElement('button', { type: 'button' }, 'Hover me'),
        }),
      ),
    )
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button.getAttribute('aria-describedby')).toBeNull()

    act(() => {
      button.dispatchEvent(
        new MouseEvent('pointerover', { bubbles: true, relatedTarget: null }),
      )
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    act(() => vi.advanceTimersByTime(300))
    const tooltip = document.querySelector('[role="tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.textContent).toBe('Helpful hint')
    expect(tooltip?.id).toBeTruthy()
    expect(button.getAttribute('aria-describedby')).toBe(tooltip?.id)
    expect((tooltip as HTMLElement).style.left).not.toBe('')

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    expect(button.getAttribute('aria-describedby')).toBeNull()
  })

  it('shows on focus and hides after blur delay', async () => {
    const container = await mount(
      withProvider(
        createElement(YdTooltip, {
          content: 'Focus hint',
          showDelay: 120,
          hideDelay: 60,
          children: createElement('button', { type: 'button' }, 'Focus me'),
        }),
      ),
    )
    const button = container.querySelector('button') as HTMLButtonElement
    act(() => button.focus())
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    act(() => vi.advanceTimersByTime(120))
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull()
    act(() => button.blur())
    act(() => vi.advanceTimersByTime(60))
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('supports render-prop triggers and disabled mode', async () => {
    const container = await mount(
      withProvider(
        createElement(
          YdTooltip,
          {
            content: 'Custom trigger',
            disabled: true,
            showDelay: 0,
            children: (attrs: { 'aria-describedby'?: string }) =>
              createElement('button', { type: 'button', ...attrs }, 'Disabled hint'),
          },
        ),
      ),
    )
    const button = container.querySelector('button') as HTMLButtonElement
    act(() => button.focus())
    act(() => vi.advanceTimersByTime(0))
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })
})

describe('YdUnauthorizedState', () => {
  it('uses localized fallbacks and renders the default action', async () => {
    const onAction = vi.fn()
    const container = await mount(
      withProvider(
        createElement(YdUnauthorizedState, { actionLabel: 'Request access', onAction }),
      ),
    )
    expect(container.textContent).toContain('Access denied')
    expect(container.textContent).toContain('Your account cannot view this content.')
    const action = container.querySelector('button')
    expect(action?.textContent).toBe('Request access')
    await act(async () => action?.click())
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  it('supports custom title, description and action nodes', async () => {
    const container = await mount(
      withProvider(
        createElement(YdUnauthorizedState, {
          title: 'Restricted',
          description: 'Ask an administrator.',
          action: createElement('a', { href: '/help' }, 'Open help'),
        }),
      ),
    )
    expect(container.textContent).toContain('Restricted')
    expect(container.textContent).toContain('Ask an administrator.')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/help')
  })
})

describe('YdMessage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('shows tone-aware messages and auto-dismisses by duration', async () => {
    const ref = createRef<YdMessageHandle>()
    await mount(withProvider(createElement(YdMessage, { ref, defaultDuration: 1000 })))
    act(() => {
      ref.current?.show({ message: 'Saved', tone: 'success', duration: 1000 })
    })
    const message = document.querySelector('.yd-toast')
    expect(message?.textContent).toContain('Saved')
    expect(message?.getAttribute('data-tone')).toBe('success')
    expect(message?.getAttribute('role')).toBe('status')

    act(() => vi.advanceTimersByTime(1000))
    expect(document.querySelector('.yd-toast')).toBeNull()
  })

  it('dismisses an error message from its close button', async () => {
    const ref = createRef<YdMessageHandle>()
    await mount(withProvider(createElement(YdMessage, { ref })))
    act(() => {
      ref.current?.error('Upload failed')
    })
    const message = document.querySelector('.yd-toast')
    expect(message?.getAttribute('data-tone')).toBe('danger')
    expect(message?.getAttribute('role')).toBe('alert')
    const close = message?.querySelector('button')
    expect(close?.getAttribute('aria-label')).toBe('Dismiss notification')
    await act(async () => close?.click())
    expect(document.querySelector('.yd-toast')).toBeNull()
  })

  it('clears every message and stays SSR safe', async () => {
    const ref = createRef<YdMessageHandle>()
    await mount(withProvider(createElement(YdMessage, { ref })))
    act(() => {
      ref.current?.info('First')
      ref.current?.warning('Second')
    })
    expect(document.querySelectorAll('.yd-toast')).toHaveLength(2)
    act(() => ref.current?.clear())
    expect(document.querySelectorAll('.yd-toast')).toHaveLength(0)

    const markup = renderToString(createElement(YdMessage))
    expect(markup).toBe('')
  })

  it('exposes open/close aliases and honors the duration alias', async () => {
    const ref = createRef<YdMessageHandle>()
    await mount(withProvider(createElement(YdMessage, { ref, duration: 500 })))
    act(() => {
      ref.current?.open({ id: 'alias', message: 'Alias', tone: 'info' })
    })
    expect(document.querySelector('.yd-toast')?.textContent).toContain('Alias')
    act(() => vi.advanceTimersByTime(500))
    expect(document.querySelector('.yd-toast')).toBeNull()

    act(() => ref.current?.show({ id: 'alias-2', message: 'Close me' }))
    expect(document.querySelector('.yd-toast')).not.toBeNull()
    act(() => ref.current?.close('alias-2'))
    expect(document.querySelector('.yd-toast')).toBeNull()
  })

  it('accepts the Vue closable alias for inline messages', async () => {
    await mount(
      withProvider(
        createElement(YdMessage, {
          message: 'Closable alias',
          closable: true,
        }),
      ),
    )
    expect(document.querySelector('.yd-alert button')).not.toBeNull()
  })

  it('renders an inline message alongside the imperative stack', async () => {
    const ref = createRef<YdMessageHandle>()
    await mount(
      withProvider(
        createElement(YdMessage, {
          ref,
          message: 'Inline body',
          title: 'Inline title',
          tone: 'warning',
        }),
      ),
    )
    const alert = document.querySelector('.yd-alert')
    expect(alert?.getAttribute('data-tone')).toBe('warning')
    expect(alert?.textContent).toContain('Inline title')
    expect(alert?.textContent).toContain('Inline body')

    await act(async () => {
      ref.current?.success('Stacked')
    })
    expect(document.querySelector('[data-yd-message="true"]')?.textContent).toContain('Stacked')
  })
})

describe('SSR and CSP safety', () => {
  it('renders transfer and tooltip markup without inline styles', () => {
    const transferMarkup = renderToString(
      createElement(YdTransfer, { items: transferItems, value: ['beta'] }),
    )
    expect(transferMarkup).toContain('yd-transfer-list')
    expect(transferMarkup).not.toMatch(/style=/)

    const tooltipMarkup = renderToString(
      createElement(YdTooltip, {
        content: 'Server hint',
        children: createElement('button', { type: 'button' }, 'Server trigger'),
      }),
    )
    expect(tooltipMarkup).toContain('Server trigger')
    expect(tooltipMarkup).not.toContain('role="tooltip"')
    expect(tooltipMarkup).not.toMatch(/style=/)
  })
})