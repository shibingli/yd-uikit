import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdSelect } from './primitives'
import type { YdSelectOption } from './types'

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

function must<T>(value: T | null): T {
  if (value === null) throw new Error('expected element')
  return value
}

function makeOptions(count: number, withDescription = false): YdSelectOption[] {
  return Array.from({ length: count }, (_, index) => ({
    value: index,
    label: `Option ${index}`,
    ...(withDescription ? { description: `Description ${index}` } : {}),
  }))
}

async function openSelect(container: HTMLElement): Promise<HTMLElement> {
  const trigger = must(container.querySelector<HTMLElement>('.yd-select-trigger'))
  await act(async () => trigger.click())
  return trigger
}

function optionRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (setter) setter.call(input, value)
  else input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function ControlledMultiple({ onSelect }: { onSelect: (value: Array<string | number>) => void }) {
  const [value, setValue] = useState<Array<string | number>>([])
  return createElement(YdSelect, {
    options: makeOptions(5000),
    multiple: true,
    value,
    onChange: (next) => {
      const list = Array.isArray(next) ? next : []
      setValue(list)
      onSelect(list)
    },
  })
}

describe('YdSelect virtualization', () => {
  it('renders only a bounded window for 5,000 options', async () => {
    const { container } = await mount(createElement(YdSelect, { options: makeOptions(5000) }))
    const trigger = await openSelect(container)
    const rows = optionRows()

    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(20)
    expect(document.querySelector('[data-yd-select-virtual="true"]')).not.toBeNull()
    expect(trigger.getAttribute('aria-activedescendant')).toBe(`${trigger.id}-listbox-option-0`)
    expect(
      must(document.getElementById(`${trigger.id}-listbox-option-0`)).getAttribute('aria-setsize'),
    ).toBe('5000')
  })

  it('positions virtual rows with a fixed height and a gap', async () => {
    const { container } = await mount(createElement(YdSelect, { options: makeOptions(5000) }))
    await openSelect(container)
    const rows = optionRows()

    expect(rows[0].style.height).toBe('32px')
    expect(Number.parseFloat(rows[1].style.top) - Number.parseFloat(rows[0].style.top)).toBe(34)
    expect(Number.parseFloat(rows[1].style.top)).toBeGreaterThanOrEqual(
      Number.parseFloat(rows[0].style.top) + Number.parseFloat(rows[0].style.height),
    )
  })

  it('uses a taller uniform row when options carry descriptions', async () => {
    const { container } = await mount(createElement(YdSelect, { options: makeOptions(5000, true) }))
    await openSelect(container)
    const rows = optionRows()

    expect(rows[0].style.height).toBe('48px')
    expect(Number.parseFloat(rows[1].style.top) - Number.parseFloat(rows[0].style.top)).toBe(50)
  })

  it('keeps touch targets at 44px on coarse pointers', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(pointer: coarse)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    )
    const { container } = await mount(createElement(YdSelect, { options: makeOptions(5000) }))
    await openSelect(container)

    expect(optionRows()[0].style.height).toBe('44px')
  })

  it('keeps Arrow/Home/End/Enter working and resolves aria-activedescendant', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      createElement(YdSelect, { options: makeOptions(5000), onChange }),
    )
    const trigger = must(container.querySelector<HTMLElement>('.yd-select-trigger'))

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.getAttribute('aria-activedescendant')).toBe(`${trigger.id}-listbox-option-0`)

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(trigger.getAttribute('aria-activedescendant')).toBe(`${trigger.id}-listbox-option-1`)

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    const lastId = must(trigger.getAttribute('aria-activedescendant'))
    expect(lastId).toBe(`${trigger.id}-listbox-option-4999`)
    expect(document.getElementById(lastId)).not.toBeNull()
    const listbox = must(document.querySelector<HTMLElement>('[role="listbox"]'))
    expect(listbox.scrollTop).toBeGreaterThan(0)

    // Scrolling away keeps the active option mounted for aria-activedescendant.
    // 滚离后仍保留活动选项，保证 aria-activedescendant 指向有效元素。
    listbox.scrollTop = 0
    await act(async () => {
      listbox.dispatchEvent(new Event('scroll', { bubbles: true }))
    })
    expect(document.getElementById(lastId)).not.toBeNull()
    expect(optionRows().length).toBeLessThan(20)

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(trigger.getAttribute('aria-activedescendant')).toBe(`${trigger.id}-listbox-option-0`)

    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith(4999)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('commits a click on a windowed option', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      createElement(YdSelect, { options: makeOptions(5000), onChange }),
    )
    const trigger = await openSelect(container)
    const option = must(document.getElementById(`${trigger.id}-listbox-option-2`))
    await act(async () => option.click())

    expect(onChange).toHaveBeenCalledWith(2)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('keeps multi-select toggling inside the virtual window', async () => {
    const onSelect = vi.fn()
    const { container } = await mount(createElement(ControlledMultiple, { onSelect }))
    const trigger = await openSelect(container)

    await act(async () => must(document.getElementById(`${trigger.id}-listbox-option-1`)).click())
    await act(async () => must(document.getElementById(`${trigger.id}-listbox-option-3`)).click())

    expect(onSelect).toHaveBeenLastCalledWith([1, 3])
    expect(
      must(document.getElementById(`${trigger.id}-listbox-option-1`)).getAttribute('aria-selected'),
    ).toBe('true')
    expect(
      must(document.getElementById(`${trigger.id}-listbox-option-3`)).getAttribute('aria-selected'),
    ).toBe('true')
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
  })

  it('treats spaces as search input and commits the filtered option', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      createElement(YdSelect, { options: makeOptions(5000), searchable: true, onChange }),
    )
    await openSelect(container)
    const input = must(document.querySelector<HTMLInputElement>('.yd-select-search input'))

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(onChange).not.toHaveBeenCalled()

    await act(async () => setInputValue(input, 'Option 4999'))
    expect(input.value).toBe('Option 4999')
    expect(optionRows().length).toBe(1)
    expect(optionRows()[0].textContent).toContain('Option 4999')
    expect(document.querySelector('[data-yd-select-virtual="true"]')).toBeNull()

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith(4999)
  })

  it('leaves small lists on the plain DOM path', async () => {
    const { container } = await mount(createElement(YdSelect, { options: makeOptions(12) }))
    await openSelect(container)

    expect(optionRows().length).toBe(12)
    expect(document.querySelector('[data-yd-select-virtual="true"]')).toBeNull()
    expect(optionRows()[0].getAttribute('aria-setsize')).toBeNull()
  })
})
