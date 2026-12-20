/*
 * React primitive size inheritance and disabled/read-only regression tests.
 * React 基础控件尺寸继承与禁用/只读回归测试。
 */
import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdDialog } from './overlays'
import { YdProvider } from './provider'
import {
  YdButton,
  YdCheckbox,
  YdInput,
  YdRadioGroup,
  YdSelect,
  YdSlider,
  YdSpinner,
  YdSwitch,
  YdTextarea,
} from './primitives'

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
})

type ControlSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

function withProvider(element: ReactElement, size?: ControlSize): ReactElement {
  return createElement(YdProvider, { persist: false, locale: 'zh-CN', size, children: element })
}

/** Writes through the native setter so React's value tracker sees the edit. */
function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
}

describe('provider size propagation', () => {
  it('inherits the provider size across basic controls', async () => {
    await mount(
      withProvider(
        createElement(
          'div',
          null,
          createElement(YdButton, null, 'Save'),
          createElement(YdInput, { value: '', onChange: () => undefined }),
          createElement(YdTextarea, { value: '', onChange: () => undefined }),
          createElement(YdCheckbox, { checked: false }),
          createElement(YdRadioGroup, { options: [{ value: 'a', label: 'A' }] }),
          createElement(YdSwitch, { checked: false }),
          createElement(YdSlider, { value: 20 }),
          createElement(YdSelect, { options: [{ value: 'a', label: 'A' }] }),
          createElement(YdSpinner),
        ),
        'lg',
      ),
    )

    expect(document.querySelector('.yd-btn')?.getAttribute('data-size')).toBe('lg')
    expect(
      document.querySelector('.yd-input-shell:not(.yd-select-trigger)')?.getAttribute('data-size'),
    ).toBe('lg')
    expect(document.querySelector('.yd-textarea')?.getAttribute('data-size')).toBe('lg')
    expect(document.querySelector('label.yd-check[data-size]')?.getAttribute('data-size')).toBe('lg')
    expect(document.querySelector('fieldset[data-size]')?.getAttribute('data-size')).toBe('lg')
    // Switches only expose sm/md visuals, so lg falls back to md. | 开关仅有 sm/md 视觉，lg 回落为 md。
    expect(document.querySelector('.yd-switch-label')?.getAttribute('data-size')).toBe('md')
    expect(document.querySelector('.yd-slider')?.getAttribute('data-size')).toBe('lg')
    expect(document.querySelector('.yd-select-trigger')?.getAttribute('data-size')).toBe('lg')
    expect(document.querySelector<HTMLElement>('.yd-spinner')?.style.width).toBe('18px')
  })

  it('lets explicit sizes win over the provider', async () => {
    await mount(
      withProvider(
        createElement(
          'div',
          null,
          createElement(YdButton, { size: 'sm' }, 'Small'),
          createElement(YdInput, { size: 'sm', value: '', onChange: () => undefined }),
          createElement(YdSelect, { size: 'sm', options: [{ value: 'a', label: 'A' }] }),
          createElement(YdSwitch, { size: 'sm', checked: false }),
        ),
        'lg',
      ),
    )
    expect(document.querySelector('.yd-btn')?.getAttribute('data-size')).toBe('sm')
    expect(
      document.querySelector('.yd-input-shell:not(.yd-select-trigger)')?.getAttribute('data-size'),
    ).toBe('sm')
    expect(document.querySelector('.yd-select-trigger')?.getAttribute('data-size')).toBe('sm')
    expect(document.querySelector('.yd-switch-label')?.getAttribute('data-size')).toBe('sm')
  })

  it('defaults to md without a provider size', async () => {
    await mount(
      createElement(
        'div',
        null,
        createElement(YdButton, null, 'Default'),
        createElement(YdInput, { value: '', onChange: () => undefined }),
        createElement(YdTextarea, { value: '', onChange: () => undefined }),
        createElement(YdSwitch, { checked: false }),
        createElement(YdSpinner),
      ),
    )
    expect(document.querySelector('.yd-btn')?.getAttribute('data-size')).toBe('md')
    expect(
      document.querySelector('.yd-input-shell:not(.yd-select-trigger)')?.getAttribute('data-size'),
    ).toBeNull()
    expect(document.querySelector('.yd-textarea')?.getAttribute('data-size')).toBe('md')
    expect(document.querySelector('.yd-switch-label')?.getAttribute('data-size')).toBe('md')
    expect(document.querySelector<HTMLElement>('.yd-spinner')?.style.width).toBe('16px')
  })
})

describe('disabled and read-only controls', () => {
  it('does not emit for read-only or disabled inputs and textareas', async () => {
    const readOnlyChange = vi.fn()
    const disabledChange = vi.fn()
    const editableChange = vi.fn()
    await mount(
      createElement(
        'div',
        null,
        createElement(YdInput, { value: 'fixed', readOnly: true, onChange: readOnlyChange }),
        createElement(YdInput, { value: 'fixed', disabled: true, onChange: disabledChange }),
        createElement(YdInput, { value: 'fixed', onChange: editableChange }),
        createElement(YdTextarea, { value: 'fixed', readOnly: true, onChange: readOnlyChange }),
        createElement(YdTextarea, { value: 'fixed', disabled: true, onChange: disabledChange }),
        createElement(YdTextarea, { value: 'fixed', onChange: editableChange }),
      ),
    )

    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input.yd-input'))
    const [readOnlyInput, disabledInput, editableInput] = inputs
    expect(readOnlyInput.getAttribute('aria-readonly')).toBe('true')
    expect(disabledInput.getAttribute('aria-readonly')).toBeNull()

    await act(async () => {
      for (const input of [readOnlyInput, disabledInput, editableInput]) {
        setNativeValue(input, 'changed')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    expect(readOnlyChange).not.toHaveBeenCalled()
    expect(disabledChange).not.toHaveBeenCalled()
    expect(editableChange).toHaveBeenCalledWith('changed')

    const textareas = Array.from(document.querySelectorAll<HTMLTextAreaElement>('textarea.yd-textarea'))
    const [readOnlyTextarea, disabledTextarea, editableTextarea] = textareas
    expect(readOnlyTextarea.getAttribute('aria-readonly')).toBe('true')

    await act(async () => {
      for (const textarea of [readOnlyTextarea, disabledTextarea, editableTextarea]) {
        setNativeValue(textarea, 'changed')
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    expect(readOnlyChange).not.toHaveBeenCalled()
    expect(disabledChange).not.toHaveBeenCalled()
    expect(editableChange).toHaveBeenCalledTimes(2)
  })

  it('keeps read-only checkboxes, switches and sliders inert', async () => {
    const checkboxChange = vi.fn()
    const editableCheckboxChange = vi.fn()
    const switchChange = vi.fn()
    const sliderChange = vi.fn()
    const editableSliderChange = vi.fn()
    await mount(
      createElement(
        'div',
        null,
        createElement(YdCheckbox, { checked: false, readonly: true, onChange: checkboxChange }),
        createElement(YdCheckbox, { checked: false, onChange: editableCheckboxChange }),
        createElement(YdSwitch, { checked: false, readonly: true, onChange: switchChange }),
        createElement(YdSlider, { value: 10, readonly: true, onChange: sliderChange }),
        createElement(YdSlider, { value: 10, onChange: editableSliderChange }),
      ),
    )

    const checkboxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    expect(checkboxes[0].getAttribute('aria-readonly')).toBe('true')
    await act(async () => {
      checkboxes[0].click()
    })
    expect(checkboxChange).not.toHaveBeenCalled()
    await act(async () => {
      checkboxes[1].click()
    })
    expect(editableCheckboxChange).toHaveBeenCalledWith(true)

    const switchInput = document.querySelector<HTMLInputElement>('input[role="switch"]')
    expect(switchInput?.getAttribute('aria-readonly')).toBe('true')
    await act(async () => {
      switchInput?.click()
    })
    expect(switchChange).not.toHaveBeenCalled()

    const sliders = Array.from(document.querySelectorAll<HTMLInputElement>('input.yd-slider'))
    expect(sliders[0].getAttribute('aria-readonly')).toBe('true')
    await act(async () => {
      setNativeValue(sliders[0], '40')
      sliders[0].dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(sliderChange).not.toHaveBeenCalled()
    expect(sliders[0].value).toBe('10')
    await act(async () => {
      setNativeValue(sliders[1], '40')
      sliders[1].dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(editableSliderChange).toHaveBeenCalledWith(40)
  })

  it('keeps a read-only radio group from changing values', async () => {
    const readOnlyChange = vi.fn()
    const editableChange = vi.fn()
    await mount(
      createElement(
        'div',
        null,
        createElement(YdRadioGroup, {
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
          value: 'a',
          readonly: true,
          onChange: readOnlyChange,
        }),
        createElement(YdRadioGroup, {
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
          value: 'a',
          onChange: editableChange,
        }),
      ),
    )

    const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
    expect(radios[0].getAttribute('aria-readonly')).toBe('true')
    await act(async () => {
      radios[1].click()
    })
    expect(readOnlyChange).not.toHaveBeenCalled()
    await act(async () => {
      radios[3].click()
    })
    expect(editableChange).toHaveBeenCalledWith('b')
  })

  it('does not open a read-only select or mutate its tags', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(YdSelect, {
        options: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
        value: ['a'],
        multiple: true,
        readonly: true,
        onChange,
      }),
    )
    const trigger = document.querySelector<HTMLElement>('.yd-select-trigger')
    expect(trigger?.getAttribute('aria-readonly')).toBe('true')
    await act(async () => {
      trigger?.click()
    })
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    const remove = document.querySelector<HTMLButtonElement>('.yd-select-tag-close')
    expect(remove).not.toBeNull()
    await act(async () => {
      remove?.click()
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not open a disabled select', async () => {
    const onChange = vi.fn()
    await mount(
      createElement(YdSelect, {
        options: [{ value: 'a', label: 'A' }],
        value: 'a',
        disabled: true,
        onChange,
      }),
    )
    const trigger = document.querySelector<HTMLElement>('.yd-select-trigger')
    await act(async () => {
      trigger?.click()
    })
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('YdInput keyboard access to affix actions', () => {
  it('keeps clear and password buttons in tab order and exposes toggle state', async () => {
    await mount(
      createElement(YdInput, {
        value: 'secret',
        type: 'password',
        clearable: true,
        showPasswordToggle: true,
        onChange: () => undefined,
      }),
    )
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.yd-input-shell button'),
    )
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button.hasAttribute('tabindex')).toBe(false)
      expect(button.tabIndex).toBe(0)
    }
    const toggle = buttons.find((button) => button.hasAttribute('aria-pressed'))
    expect(toggle?.getAttribute('aria-pressed')).toBe('false')
    await act(async () => {
      toggle?.click()
    })
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector<HTMLInputElement>('input.yd-input')?.type).toBe('text')
  })

  it('clears with Escape only when a value exists and keeps focus in the input', async () => {
    const onChange = vi.fn()
    await mount(createElement(YdInput, { value: 'Ada', clearable: true, onChange }))
    const input = document.querySelector<HTMLInputElement>('input.yd-input')
    if (!input) throw new Error('expected input')
    await act(async () => {
      input.focus()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith('')
    expect(document.activeElement).toBe(input)
  })

  it('ignores Escape without a value or when clearing is unavailable', async () => {
    const emptyChange = vi.fn()
    const readOnlyChange = vi.fn()
    await mount(
      createElement(
        'div',
        null,
        createElement(YdInput, { value: '', clearable: true, onChange: emptyChange }),
        createElement(YdInput, {
          value: 'fixed',
          clearable: true,
          readOnly: true,
          onChange: readOnlyChange,
        }),
      ),
    )
    const [emptyInput, readOnlyInput] = Array.from(
      document.querySelectorAll<HTMLInputElement>('input.yd-input'),
    )
    await act(async () => {
      emptyInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      readOnlyInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(emptyChange).not.toHaveBeenCalled()
    expect(readOnlyChange).not.toHaveBeenCalled()
  })
})

describe('YdSelect search combobox accessibility', () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
  ]

  it('renders and focuses only the named trigger combobox when multiple without search', async () => {
    const container = await mount(
      createElement(YdSelect, { options, multiple: true, ariaLabel: 'Assignees' }),
    )
    const trigger = container.querySelector<HTMLElement>('.yd-select-trigger')
    if (!trigger) throw new Error('expected trigger')
    await act(async () => trigger.click())

    expect(document.querySelector('.yd-select-search')).toBeNull()
    const comboboxes = Array.from(document.querySelectorAll('[role="combobox"]'))
    expect(comboboxes).toHaveLength(1)
    expect(comboboxes[0]).toBe(trigger)
    expect(trigger.getAttribute('aria-label')).toBe('Assignees')
    expect(document.activeElement).toBe(trigger)
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
  })

  it('names the search combobox from the field label and keeps one field-named combobox', async () => {
    const container = await mount(
      createElement(YdSelect, {
        options,
        multiple: true,
        searchable: true,
        ariaLabel: 'Assignees',
      }),
    )
    const trigger = container.querySelector<HTMLElement>('.yd-select-trigger')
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
})

function StackedSelectOverlay() {
  const [dialogOpen, setDialogOpen] = useState(false)
  return createElement(
    'div',
    null,
    createElement(YdSelect, {
      options: [{ value: 'a', label: 'Alpha' }],
      multiple: true,
      searchable: true,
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

describe('YdSelect stacked Escape handling', () => {
  it('lets the dialog consume the first Escape and keeps the select open', async () => {
    const container = await mount(createElement(StackedSelectOverlay))
    const trigger = container.querySelector<HTMLElement>('.yd-select-trigger')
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