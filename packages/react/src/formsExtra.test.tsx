/*
 * React date picker, time picker and checkbox group behaviour tests.
 * React 日期选择器、时间选择器与复选框组行为测试。
 */
import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { expectNoSeriousA11yViolations } from '../../../test/a11y'
import { YdProvider } from './provider'
import {
  YdCheckboxGroup,
  YdDatePicker,
  YdTimePicker,
  type YdCheckboxGroupOption,
  type YdDatePickerDisabledDates,
} from './formsExtra'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(element: ReactElement, locale = 'zh-CN'): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => {
    root.render(createElement(YdProvider, { persist: false, locale, children: element }))
  })
  return container
}

async function settle(delay = 30): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, delay))
  })
}

async function click(element: Element | null): Promise<void> {
  if (!element) throw new Error('click target not found')
  await act(async () => {
    ;(element as HTMLElement).click()
  })
  await settle()
}

async function press(
  element: Element | null,
  key: string,
  init: KeyboardEventInit = {},
): Promise<void> {
  if (!element) throw new Error('keyboard target not found')
  await act(async () => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  })
  await settle()
}

async function typeInput(input: HTMLInputElement | null, value: string): Promise<void> {
  if (!input) throw new Error('input target not found')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
}

function buttonByLabel(label: string): HTMLButtonElement | null {
  return (
    Array.from(document.querySelectorAll('button')).find(
      (button) => button.getAttribute('aria-label') === label,
    ) ?? null
  )
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

// ---------------------------------------------------------------------------
// Date picker | 日期选择器
// ---------------------------------------------------------------------------

interface DateHarnessProps {
  initial?: string
  min?: string
  max?: string
  disabledDates?: YdDatePickerDisabledDates
  onChange?: (value: string) => void
}

function DateHarness({ initial = '2024-03-15', min, max, disabledDates, onChange }: DateHarnessProps) {
  const [value, setValue] = useState(initial)
  return createElement(YdDatePicker, {
    value,
    min,
    max,
    disabledDates,
    onChange: (next) => {
      setValue(next)
      onChange?.(next)
    },
  })
}

async function openDatePickerAsync(): Promise<void> {
  await click(document.querySelector('.yd-input-shell.yd-select-trigger'))
}

describe('YdDatePicker', () => {
  it('opens an accessible calendar grid and selects a date', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { onChange }))

    expect(document.body.textContent).toContain('2024-03-15')
    await openDatePickerAsync()

    const grid = document.querySelector('[role="grid"]')
    expect(grid).not.toBeNull()
    expect(grid?.getAttribute('aria-label')).toContain('2024')
    expect(document.querySelectorAll('[role="gridcell"]')).toHaveLength(42)
    expect(
      document.querySelector<HTMLElement>('.yd-select-trigger')?.getAttribute('aria-expanded'),
    ).toBe('true')

    await click(document.querySelector('[data-date="2024-03-20"]'))
    expect(onChange).toHaveBeenCalledWith('2024-03-20')
    expect(document.querySelector('[role="grid"]')).toBeNull()
    expect(document.body.textContent).toContain('2024-03-20')
  })

  it('disables min/max bounds and excluded dates', async () => {
    await mount(
      createElement(DateHarness, {
        min: '2024-03-10',
        max: '2024-03-20',
        disabledDates: (iso: string) => iso === '2024-03-12',
      }),
    )
    await openDatePickerAsync()

    expect(document.querySelector<HTMLButtonElement>('[data-date="2024-03-09"]')?.disabled).toBe(true)
    expect(document.querySelector<HTMLButtonElement>('[data-date="2024-03-10"]')?.disabled).toBe(false)
    expect(document.querySelector<HTMLButtonElement>('[data-date="2024-03-12"]')?.disabled).toBe(true)
    expect(document.querySelector<HTMLButtonElement>('[data-date="2024-03-20"]')?.disabled).toBe(false)
    expect(document.querySelector<HTMLButtonElement>('[data-date="2024-03-21"]')?.disabled).toBe(true)
  })

  it('supports arrow keys, Home/End, Enter and Escape', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { onChange }))
    await openDatePickerAsync()

    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-15')
    await press(document.activeElement, 'ArrowRight')
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-16')
    await press(document.activeElement, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-23')
    await press(document.activeElement, 'Home')
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-18')
    await press(document.activeElement, 'End')
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-24')
    await press(document.activeElement, 'Enter')
    expect(onChange).toHaveBeenCalledWith('2024-03-24')

    await openDatePickerAsync()
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-24')
    await press(document.activeElement, 'Escape')
    expect(document.querySelector('[role="grid"]')).toBeNull()
    expect(document.activeElement).toBe(document.querySelector('.yd-select-trigger'))
  })

  it('switches between day, month and year grids', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { onChange }))
    await openDatePickerAsync()

    await click(buttonByLabel('选择月份'))
    expect(document.querySelector('[role="grid"]')?.getAttribute('aria-label')).toBe('选择月份')
    expect(document.querySelectorAll('[data-month]')).toHaveLength(12)

    await click(document.querySelector('[data-month="5"]'))
    expect(document.querySelector('[data-date="2024-06-15"]')).not.toBeNull()

    await click(buttonByLabel('选择月份'))
    await click(buttonByLabel('选择年份'))
    expect(document.querySelector('[role="grid"]')?.getAttribute('aria-label')).toBe('选择年份')
    await click(document.querySelector('[data-year="2026"]'))
    expect(document.querySelectorAll('[data-month]')).toHaveLength(12)
    await click(document.querySelector('[data-month="0"]'))
    await click(document.querySelector('[data-date="2026-01-15"]'))
    expect(onChange).toHaveBeenCalledWith('2026-01-15')
  })

  it('clears the value from the popover footer', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()

    const footerClear = Array.from(document.querySelectorAll('.yd-popover button')).find(
      (button) => button.textContent?.trim() === '清除日期',
    )
    await click(footerClear ?? null)
    expect(onChange).toHaveBeenCalledWith('')
    expect(document.body.textContent).toContain('选择日期')
  })

  it('clears the value from the trigger affordance', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await click(buttonByLabel('清除日期'))
    expect(onChange).toHaveBeenCalledWith('')
    expect(document.body.textContent).toContain('选择日期')
  })

  it('localises labels through useYdI18n', async () => {
    await mount(createElement(DateHarness, { initial: '' }), 'en-US')
    expect(document.body.textContent).toContain('Select a date')
    await openDatePickerAsync()
    expect(buttonByLabel('Previous month')).not.toBeNull()
    expect(buttonByLabel('Choose month')).not.toBeNull()
    expect(document.querySelector('.yd-calendar-weekdays')?.textContent).toContain('Mon')
  })
})

describe('YdDatePicker cell editing', () => {
  function editorInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>('[data-editing="true"] input')
  }

  it('opens an editor with F2 and commits the typed day', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-15')

    await press(document.activeElement, 'F2')
    const input = editorInput()
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
    expect(input?.getAttribute('aria-label')).toContain('2024')
    expect(input?.getAttribute('aria-label')).toContain('编辑')
    expect(document.querySelectorAll('[data-editing="true"]')).toHaveLength(1)
    await expectNoSeriousA11yViolations(document.body)

    await typeInput(input, '20')
    await press(input, 'Enter')
    expect(onChange).toHaveBeenLastCalledWith('2024-03-20')
    expect(document.querySelector('[role="grid"]')).toBeNull()
    expect(document.body.textContent).toContain('2024-03-20')
  })

  it('accepts a full ISO date when it is in range', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')

    await typeInput(editorInput(), '2024-04-02')
    await press(editorInput(), 'Enter')
    expect(onChange).toHaveBeenLastCalledWith('2024-04-02')
    expect(document.querySelector('[role="grid"]')).toBeNull()
  })

  it('shows an inline error and keeps the selection for invalid input', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')

    await typeInput(editorInput(), '32')
    await press(editorInput(), 'Enter')
    const input = editorInput()
    expect(onChange).not.toHaveBeenCalled()
    expect(input?.getAttribute('aria-invalid')).toBe('true')
    const describedBy = input?.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy ?? '')?.textContent).toContain('输入内容无效')
    expect(document.activeElement).toBe(input)
    expect(document.querySelector('[role="grid"]')).not.toBeNull()
    await expectNoSeriousA11yViolations(document.body)
  })

  it('rejects dates outside the bounds', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(DateHarness, { initial: '2024-03-15', min: '2024-03-10', onChange }),
    )
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')

    await typeInput(editorInput(), '2024-03-01')
    await press(editorInput(), 'Enter')
    expect(onChange).not.toHaveBeenCalled()
    expect(editorInput()?.getAttribute('aria-invalid')).toBe('true')
  })

  it('cancels with Escape and returns focus to the cell', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')
    await typeInput(editorInput(), '20')

    await press(editorInput(), 'Escape')
    expect(editorInput()).toBeNull()
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-15')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('cancels when the editor loses focus', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')
    editorInput()?.blur()
    await settle()

    expect(editorInput()).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('leaves the editor with Tab and advances one day without committing', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')
    await typeInput(editorInput(), '20')

    await press(editorInput(), 'Tab')
    expect(editorInput()).toBeNull()
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-16')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps arrow keys inside the editor instead of moving the grid', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', onChange }))
    await openDatePickerAsync()
    await press(document.activeElement, 'F2')

    const input = editorInput()
    await press(input, 'ArrowRight')
    expect(editorInput()).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('returns focus to the edited lower bound cell when Shift+Tab cannot move earlier', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-15', min: '2024-03-15', onChange }))
    await openDatePickerAsync()
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-15')
    await press(document.activeElement, 'F2')
    await press(editorInput(), 'Tab', { shiftKey: true })

    expect(editorInput()).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-15')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('returns focus to the edited upper bound cell when Tab cannot move later', async () => {
    const onChange = vi.fn()
    await mount(createElement(DateHarness, { initial: '2024-03-31', max: '2024-03-31', onChange }))
    await openDatePickerAsync()
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-31')
    await press(document.activeElement, 'F2')
    await press(editorInput(), 'Tab')

    expect(editorInput()).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement?.getAttribute('data-date')).toBe('2024-03-31')
    expect(onChange).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Time picker | 时间选择器
// ---------------------------------------------------------------------------

interface TimeHarnessProps {
  initial?: string
  withSeconds?: boolean
  step?: number
  min?: string
  max?: string
  onChange?: (value: string) => void
}

function TimeHarness({
  initial = '09:30:15',
  withSeconds = true,
  step,
  min,
  max,
  onChange,
}: TimeHarnessProps) {
  const [value, setValue] = useState(initial)
  return createElement(YdTimePicker, {
    value,
    withSeconds,
    step,
    min,
    max,
    onChange: (next) => {
      setValue(next)
      onChange?.(next)
    },
  })
}

async function openTimePickerAsync(): Promise<void> {
  await click(document.querySelector('.yd-input-shell.yd-select-trigger'))
}

describe('YdTimePicker', () => {
  it('renders 24-hour hour/minute/second columns and commits selections', async () => {
    const onChange = vi.fn()
    await mount(createElement(TimeHarness, { onChange }))
    expect(document.body.textContent).toContain('09:30:15')

    await openTimePickerAsync()
    expect(document.querySelectorAll('[data-col="hour"]')).toHaveLength(24)
    expect(document.querySelector('[data-col="hour"][data-value="23"]')).not.toBeNull()

    await click(document.querySelector('[data-col="hour"][data-value="10"]'))
    expect(onChange).toHaveBeenLastCalledWith('10:30:15')
    await click(document.querySelector('[data-col="minute"][data-value="45"]'))
    expect(onChange).toHaveBeenLastCalledWith('10:45:15')
    await click(document.querySelector('[data-col="second"][data-value="20"]'))
    expect(onChange).toHaveBeenLastCalledWith('10:45:20')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('applies step, min and max to the options', async () => {
    await mount(
      createElement(TimeHarness, {
        initial: '09:00',
        withSeconds: false,
        step: 15,
        min: '09:00',
        max: '17:00',
      }),
    )
    await openTimePickerAsync()

    const minuteOptions = Array.from(document.querySelectorAll('[data-col="minute"]'))
    expect(minuteOptions.map((option) => option.getAttribute('data-value'))).toEqual([
      '0',
      '15',
      '30',
      '45',
    ])
    expect(document.querySelector<HTMLButtonElement>('[data-col="hour"][data-value="8"]')?.disabled).toBe(true)
    expect(document.querySelector<HTMLButtonElement>('[data-col="hour"][data-value="9"]')?.disabled).toBe(false)
    expect(document.querySelector<HTMLButtonElement>('[data-col="hour"][data-value="18"]')?.disabled).toBe(true)
  })

  it('supports column navigation with roving tabindex and Enter', async () => {
    const onChange = vi.fn()
    await mount(createElement(TimeHarness, { onChange, initial: '09:30', withSeconds: false }))
    await openTimePickerAsync()

    const hourOptions = Array.from(document.querySelectorAll('[data-col="hour"]'))
    expect(hourOptions.filter((option) => option.getAttribute('tabindex') === '0')).toHaveLength(1)
    expect(document.activeElement?.getAttribute('data-col')).toBe('hour')
    expect(document.activeElement?.getAttribute('data-value')).toBe('9')

    await press(document.activeElement, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-value')).toBe('10')
    await press(document.activeElement, 'ArrowRight')
    expect(document.activeElement?.getAttribute('data-col')).toBe('minute')
    expect(document.activeElement?.getAttribute('data-value')).toBe('30')
    await press(document.activeElement, 'Home')
    expect(document.activeElement?.getAttribute('data-value')).toBe('0')
    await press(document.activeElement, 'End')
    expect(document.activeElement?.getAttribute('data-value')).toBe('59')
    await press(document.activeElement, 'Enter')
    expect(onChange).toHaveBeenLastCalledWith('09:59')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('clears the value', async () => {
    const onChange = vi.fn()
    await mount(createElement(TimeHarness, { onChange, initial: '09:30', withSeconds: false }))
    await click(buttonByLabel('清除'))
    expect(onChange).toHaveBeenCalledWith('')
    expect(document.body.textContent).toContain('选择时间')
  })

  it('localises labels through useYdI18n', async () => {
    await mount(createElement(TimeHarness, { initial: '' }), 'en-US')
    expect(document.body.textContent).toContain('Select a time')
    await openTimePickerAsync()
    expect(document.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Hour')
    expect(buttonByLabel('Clear')).toBeNull()
  })
})

describe('YdTimePicker option editing', () => {
  function editorInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>('[data-editing="true"] input')
  }

  function option(column: string, value: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-col="${column}"][data-value="${value}"]`)
  }

  function dialog(): Element {
    const element = document.querySelector('[role="dialog"]')
    if (!element) throw new Error('time dialog not found')
    return element
  }

  it('opens a numeric editor with F2 and commits an hour', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, { initial: '09:30:15', withSeconds: true, onChange }),
    )
    await openTimePickerAsync()
    expect(document.activeElement?.getAttribute('data-col')).toBe('hour')
    expect(document.activeElement?.getAttribute('data-value')).toBe('9')

    await press(document.activeElement, 'F2')
    const input = editorInput()
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
    expect(input?.getAttribute('aria-label')).toContain('时')
    expect(input?.getAttribute('aria-label')).toContain('编辑')
    expect(document.querySelectorAll('[data-editing="true"]')).toHaveLength(1)
    await expectNoSeriousA11yViolations(dialog())

    await typeInput(input, '14')
    await press(input, 'Enter')
    expect(onChange).toHaveBeenLastCalledWith('14:30:15')
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    expect(document.activeElement).toBe(option('hour', '14'))
    expect(option('hour', '14')?.getAttribute('tabindex')).toBe('0')

    // Column navigation continues from the committed value.
    // 列导航从已确认的值继续。
    await press(option('hour', '14'), 'ArrowRight')
    expect(document.activeElement).toBe(option('minute', '30'))
  })

  it('commits a minute value', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, { initial: '09:30:15', withSeconds: true, onChange }),
    )
    await openTimePickerAsync()
    await press(option('minute', '30'), 'F2')

    await typeInput(editorInput(), '45')
    await press(editorInput(), 'Enter')
    expect(onChange).toHaveBeenLastCalledWith('09:45:15')
    expect(document.activeElement).toBe(option('minute', '45'))
  })

  it('rejects an out-of-range value with aria-invalid', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, { initial: '09:30:15', withSeconds: true, onChange }),
    )
    await openTimePickerAsync()
    await press(document.activeElement, 'F2')

    await typeInput(editorInput(), '24')
    await press(editorInput(), 'Enter')
    const input = editorInput()
    expect(onChange).not.toHaveBeenCalled()
    expect(input?.getAttribute('aria-invalid')).toBe('true')
    const describedBy = input?.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy ?? '')?.textContent).toContain('输入内容无效')
    expect(document.activeElement).toBe(input)
    await expectNoSeriousA11yViolations(dialog())
  })

  it('rejects values outside the min/max bounds', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, {
        initial: '09:30',
        withSeconds: false,
        min: '09:30',
        onChange,
      }),
    )
    await openTimePickerAsync()
    await press(document.activeElement, 'F2')

    await typeInput(editorInput(), '08')
    await press(editorInput(), 'Enter')
    expect(onChange).not.toHaveBeenCalled()
    expect(editorInput()?.getAttribute('aria-invalid')).toBe('true')
  })

  it('cancels with Escape and returns focus to the option', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, { initial: '09:30:15', withSeconds: true, onChange }),
    )
    await openTimePickerAsync()
    await press(document.activeElement, 'F2')
    await typeInput(editorInput(), '14')

    await press(editorInput(), 'Escape')
    expect(editorInput()).toBeNull()
    expect(document.activeElement).toBe(option('hour', '9'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('cancels when the editor loses focus', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, { initial: '09:30:15', withSeconds: true, onChange }),
    )
    await openTimePickerAsync()
    await press(document.activeElement, 'F2')
    editorInput()?.blur()
    await settle()

    expect(editorInput()).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps focus on the edited boundary option after Tab and Shift+Tab', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(TimeHarness, {
        initial: '09:30',
        withSeconds: false,
        min: '09:30',
        max: '12:00',
        onChange,
      }),
    )
    await openTimePickerAsync()

    // The lower bound is the first selectable hour; Shift+Tab must not drop focus to body.
    // 下界是首个可选小时；Shift+Tab 不得把焦点丢到 body。
    await press(document.activeElement, 'F2')
    await press(editorInput(), 'Tab', { shiftKey: true })
    expect(editorInput()).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(option('hour', '9'))

    // The upper bound is the last selectable hour; Tab must keep focus on the same option.
    // 上界是最后一个可选小时；Tab 必须保持焦点在同一选项。
    await press(option('hour', '9'), 'End')
    expect(document.activeElement).toBe(option('hour', '12'))
    await press(document.activeElement, 'F2')
    await press(editorInput(), 'Tab')
    expect(document.querySelector('[data-editing="true"]')).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(option('hour', '12'))
    expect(onChange).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Checkbox group | 复选框组
// ---------------------------------------------------------------------------

const checkboxOptions: YdCheckboxGroupOption[] = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta', description: 'Second option' },
  { value: 'c', label: 'Gamma' },
  { value: 'd', label: 'Delta', disabled: true },
]

interface CheckboxHarnessProps {
  initial?: string[]
  showSelectAll?: boolean
  disabled?: boolean
  readonly?: boolean
  invalid?: boolean
  required?: boolean
  error?: string
  onChange?: (values: string[]) => void
}

function CheckboxHarness({
  initial = ['a'],
  showSelectAll = false,
  disabled,
  readonly,
  invalid,
  required,
  error,
  onChange,
}: CheckboxHarnessProps) {
  const [value, setValue] = useState(initial)
  return createElement(YdCheckboxGroup, {
    options: checkboxOptions,
    value,
    label: 'Interests',
    showSelectAll,
    disabled,
    readonly,
    invalid,
    required,
    error,
    onChange: (next) => {
      setValue(next)
      onChange?.(next)
    },
  })
}

function groupInputs(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]'))
}

describe('YdCheckboxGroup', () => {
  it('renders a labelled native checkbox group with controlled values', async () => {
    const onChange = vi.fn()
    await mount(createElement(CheckboxHarness, { onChange }))

    expect(document.querySelector('legend')?.textContent).toBe('Interests')
    expect(document.querySelector('[role="group"]')?.getAttribute('aria-labelledby')).toBe(
      document.querySelector('legend')?.id,
    )
    const inputs = groupInputs()
    expect(inputs).toHaveLength(4)
    expect(inputs.every((input) => input.type === 'checkbox')).toBe(true)
    expect(inputs[0].checked).toBe(true)
    expect(inputs[1].checked).toBe(false)

    await click(inputs[1])
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b'])
    expect(groupInputs()[1].checked).toBe(true)
  })

  it('supports select-all with an indeterminate state', async () => {
    const onChange = vi.fn()
    await mount(createElement(CheckboxHarness, { showSelectAll: true, onChange }))
    const inputs = groupInputs()
    expect(inputs[0].indeterminate).toBe(true)

    await click(inputs[0])
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b', 'c'])
    expect(groupInputs()[0].indeterminate).toBe(false)
    expect(groupInputs()[0].checked).toBe(true)

    await click(groupInputs()[0])
    expect(onChange).toHaveBeenLastCalledWith([])
    expect(groupInputs().slice(1).every((input) => !input.checked)).toBe(true)
  })

  it('marks the group invalid and required with an alert', async () => {
    await mount(
      createElement(CheckboxHarness, {
        invalid: true,
        required: true,
        error: 'Choose at least one',
      }),
    )
    const fieldset = document.querySelector('fieldset')
    expect(fieldset?.getAttribute('aria-invalid')).toBe('true')
    // fieldset/group does not support aria-required; a described hint conveys it.
    // fieldset/group 不支持 aria-required；改由描述提示传达。
    expect(fieldset?.getAttribute('aria-required')).toBeNull()
    expect(fieldset?.getAttribute('aria-describedby')).toContain('error')
    expect(fieldset?.getAttribute('aria-describedby')).toContain('required')
    expect(fieldset?.querySelector('.sr-only')?.textContent).toBe('此项为必填项')
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Choose at least one')
  })

  it('blocks changes while disabled', async () => {
    const onChange = vi.fn()
    await mount(createElement(CheckboxHarness, { disabled: true, onChange }))
    const inputs = groupInputs()
    expect(inputs.every((input) => input.disabled)).toBe(true)
    await click(inputs[0])
    expect(onChange).not.toHaveBeenCalled()
  })

  it('uses native checkboxes so Space activates the option', async () => {
    const onChange = vi.fn()
    await mount(createElement(CheckboxHarness, { onChange, initial: [] }))
    const target = groupInputs()[0]
    expect(target.type).toBe('checkbox')
    target.focus()
    await press(target, ' ')
    await click(target)
    expect(onChange).toHaveBeenCalledWith(['a'])
  })
})