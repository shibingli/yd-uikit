/*
 * React YdSearchSelect local filtering and async search regression tests.
 * React YdSearchSelect 本地过滤与异步检索回归测试。
 */
import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YdDialog } from './overlays'
import { YdSearchSelect } from './primitives'
import { YdProvider } from './provider'
import type { YdSelectOption } from './types'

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

const baseOptions: YdSelectOption[] = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'gamma', label: 'Gamma' },
]

async function openSelect(container: HTMLDivElement): Promise<HTMLInputElement> {
  const trigger = container.querySelector<HTMLElement>('[role="combobox"]')
  await act(async () => trigger?.click())
  return document.querySelector<HTMLInputElement>('.yd-select-search input') as HTMLInputElement
}

describe('YdSearchSelect local filtering', () => {
  it('keeps fuzzy filtering and keyboard selection without a search function', async () => {
    const onChange = vi.fn()
    const container = await mount(
      withProvider(
        createElement(YdSearchSelect, {
          options: baseOptions,
          value: null,
          onChange,
        }),
      ),
    )
    const input = await openSelect(container)
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(3)

    await act(async () => setNativeValue(input, 'bet'))
    const options = Array.from(document.querySelectorAll('[role="option"]'))
    expect(options).toHaveLength(1)
    expect(options[0]?.textContent).toContain('Beta')

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith('beta')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('shows the localized empty state when nothing matches', async () => {
    const container = await mount(
      withProvider(createElement(YdSearchSelect, { options: baseOptions })),
    )
    const input = await openSelect(container)
    await act(async () => setNativeValue(input, 'zzz'))
    expect(document.querySelector('[role="listbox"]')?.textContent).toContain('No options')
  })
})

describe('YdSearchSelect async search', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('debounces, notifies onSearch, shows loading and renders remote options', async () => {
    const onSearch = vi.fn()
    const search = vi.fn(
      (query: string, signal: AbortSignal): Promise<YdSelectOption[]> => {
        expect(signal).toBeInstanceOf(AbortSignal)
        return Promise.resolve([{ value: 'remote', label: `Remote ${query}` }])
      },
    )
    const container = await mount(
      withProvider(
        createElement(YdSearchSelect, {
          options: baseOptions,
          value: null,
          search,
          onSearch,
          searchDelay: 220,
        }),
      ),
    )
    const input = await openSelect(container)
    await act(async () => setNativeValue(input, 'ab'))

    expect(onSearch).toHaveBeenLastCalledWith('ab')
    expect(search).not.toHaveBeenCalled()
    expect(document.querySelector('[role="listbox"]')?.textContent).toContain('Loading options…')

    await act(async () => {
      vi.advanceTimersByTime(219)
    })
    expect(search).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(1)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(search).toHaveBeenCalledTimes(1)
    const options = document.querySelectorAll('[role="option"]')
    expect(options).toHaveLength(1)
    expect(options[0]?.textContent).toContain('Remote ab')
  })

  it('discards stale responses and aborts the previous request', async () => {
    const resolvers: Array<(value: YdSelectOption[]) => void> = []
    const signals: AbortSignal[] = []
    const search = vi.fn(
      (_query: string, signal: AbortSignal): Promise<YdSelectOption[]> =>
        new Promise((resolve) => {
          signals.push(signal)
          resolvers.push(resolve)
        }),
    )
    const container = await mount(
      withProvider(
        createElement(YdSearchSelect, {
          options: baseOptions,
          value: null,
          search,
          searchDelay: 100,
        }),
      ),
    )
    const input = await openSelect(container)

    await act(async () => setNativeValue(input, 'first'))
    await act(async () => {
      vi.advanceTimersByTime(100)
    })
    expect(search).toHaveBeenCalledTimes(1)

    await act(async () => setNativeValue(input, 'second'))
    await act(async () => {
      vi.advanceTimersByTime(100)
    })
    expect(search).toHaveBeenCalledTimes(2)
    expect(signals[0]?.aborted).toBe(true)

    await act(async () => {
      resolvers[1]?.([{ value: 'second', label: 'Second result' }])
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector('[role="option"]')?.textContent).toContain('Second result')

    await act(async () => {
      resolvers[0]?.([{ value: 'first', label: 'First result' }])
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector('[role="option"]')?.textContent).toContain('Second result')
    expect(document.body.textContent).not.toContain('First result')
  })

  it('shows a safe error state and reports the rejection', async () => {
    const onSearchError = vi.fn()
    const search = vi.fn(() => Promise.reject(new Error('backend details')))
    const container = await mount(
      withProvider(
        createElement(YdSearchSelect, {
          options: baseOptions,
          value: null,
          search,
          onSearchError,
          searchDelay: 0,
        }),
      ),
    )
    const input = await openSelect(container)
    await act(async () => setNativeValue(input, 'boom'))
    await act(async () => {
      vi.advanceTimersByTime(0)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSearchError).toHaveBeenCalledTimes(1)
    const alert = document.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain('Unable to load')
    expect(document.body.textContent).not.toContain('backend details')
  })

  it('renders a caller-provided error and marks the trigger invalid', async () => {
    const container = await mount(
      withProvider(
        createElement(YdSearchSelect, {
          options: baseOptions,
          value: null,
          search: () => Promise.resolve(baseOptions),
          error: 'Service unavailable',
        }),
      ),
    )
    const trigger = container.querySelector('[role="combobox"]')
    expect(trigger?.getAttribute('aria-invalid')).toBe('true')
    await openSelect(container)
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Service unavailable')
  })

  it('names the search combobox from the field label and keeps one field-named combobox', async () => {
    const container = await mount(
      withProvider(
        createElement(YdSearchSelect, {
          options: baseOptions,
          value: null,
          multiple: true,
          ariaLabel: 'Assignees',
        }),
      ),
    )
    const trigger = container.querySelector<HTMLElement>('[role="combobox"]')
    if (!trigger) throw new Error('expected trigger')
    await act(async () => trigger.click())

    const search = document.querySelector<HTMLInputElement>('.yd-select-search input')
    expect(search?.getAttribute('aria-label')).toContain('Assignees')
    const fieldNamed = Array.from(document.querySelectorAll('[role="combobox"]')).filter(
      (element) => element.getAttribute('aria-label') === 'Assignees',
    )
    expect(fieldNamed).toHaveLength(1)
    expect(fieldNamed[0]).toBe(trigger)
  })

  it('is SSR safe and emits no portal markup on the server', () => {
    const markup = renderToString(
      createElement(YdSearchSelect, {
        options: baseOptions,
        value: null,
        ariaLabel: 'Assignees',
      }),
    )
    expect(markup).toContain('role="combobox"')
    expect(markup).not.toContain('role="listbox"')
    expect(markup).not.toMatch(/style=/)
  })
})

function StackedSearchSelectOverlay() {
  const [dialogOpen, setDialogOpen] = useState(false)
  return createElement(
    'div',
    null,
    createElement(YdSearchSelect, {
      options: baseOptions,
      value: null,
      multiple: true,
      ariaLabel: 'Assignees',
    }),
    createElement(
      'button',
      { id: 'open-overlay', type: 'button', onClick: () => setDialogOpen(true) },
      'Open dialog',
    ),
    createElement(YdDialog, {
      open: dialogOpen,
      onOpenChange: setDialogOpen,
      title: 'Above',
      children: 'Dialog body',
    }),
  )
}

describe('YdSearchSelect stacked Escape handling', () => {
  it('lets the dialog consume the first Escape and keeps the select open', async () => {
    const container = await mount(withProvider(createElement(StackedSearchSelectOverlay)))
    const trigger = container.querySelector<HTMLElement>('[role="combobox"]')
    if (!trigger) throw new Error('expected trigger')
    await act(async () => trigger.click())
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()

    await act(async () => {
      container.querySelector<HTMLButtonElement>('#open-overlay')?.click()
    })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })
})