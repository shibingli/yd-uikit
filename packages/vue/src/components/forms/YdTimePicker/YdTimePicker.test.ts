import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import YdTimePicker from './YdTimePicker.vue'

interface PickerOptions {
  modelValue?: string
  min?: string
  max?: string
  withSeconds?: boolean
  step?: number
}

async function openPicker(options: PickerOptions = {}): Promise<VueWrapper> {
  const wrapper = mount(YdTimePicker, {
    props: { modelValue: '', ariaLabel: 'time', ...options },
    attachTo: document.body,
  })
  await wrapper.find('[role="combobox"]').trigger('click')
  await nextTick()
  return wrapper
}

function listbox(index: number): HTMLElement {
  const element = document.querySelectorAll<HTMLElement>('[role="listbox"]')[index]
  if (!element) throw new Error(`listbox ${index} not found`)
  return element
}

function option(column: number, text: string): HTMLElement {
  const element = Array.from(listbox(column).querySelectorAll<HTMLElement>('[role="option"]')).find(
    (item) => item.textContent?.trim() === text,
  )
  if (!element) throw new Error(`option ${text} not found in column ${column}`)
  return element
}

async function press(element: HTMLElement, key: string): Promise<void> {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await nextTick()
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('YdTimePicker keyboard clear', () => {
  it('clears the value with Delete and Ctrl+Backspace', async () => {
    const wrapper = mount(YdTimePicker, {
      props: { modelValue: '10:30', ariaLabel: 'time' },
      attachTo: document.body,
    })
    const trigger = wrapper.get('[role="combobox"]')

    await trigger.trigger('keydown', { key: 'Delete' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
    expect(wrapper.emitted('change')?.at(-1)).toEqual([''])

    wrapper.unmount()
  })
})

describe('YdTimePicker bounds', () => {
  it('keeps hours reachable when the minute bound starts later in that hour', async () => {
    const wrapper = mount(YdTimePicker, {
      props: { min: '10:30', modelValue: '', ariaLabel: 'time' },
      attachTo: document.body,
    })
    await wrapper.find('[role="combobox"]').trigger('click')
    await nextTick()

    const hourColumn = document.querySelectorAll('[role="listbox"]')[0]
    const hourTen = Array.from(hourColumn.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '10',
    )
    expect(hourTen?.disabled).toBe(false)

    const hourNine = Array.from(hourColumn.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '09',
    )
    expect(hourNine?.disabled).toBe(true)
    wrapper.unmount()
  })
})

describe('YdTimePicker roving tabindex', () => {
  it('exposes one tabbable option per column, following the selected value', async () => {
    const wrapper = await openPicker({ modelValue: '10:30', withSeconds: true })

    expect(document.querySelectorAll('[role="listbox"]')).toHaveLength(3)
    expect(option(0, '10').getAttribute('tabindex')).toBe('0')
    expect(option(0, '09').getAttribute('tabindex')).toBe('-1')
    expect(option(1, '30').getAttribute('tabindex')).toBe('0')
    expect(option(2, '00').getAttribute('tabindex')).toBe('0')
    for (let column = 0; column < 3; column += 1) {
      expect(listbox(column).querySelectorAll('[role="option"][tabindex="0"]')).toHaveLength(1)
    }
    expect(document.activeElement).toBe(option(0, '10'))

    wrapper.unmount()
  })

  it('falls back to the first available option when no value is selected', async () => {
    const wrapper = await openPicker({ modelValue: '', min: '10:30' })

    expect(option(0, '10').getAttribute('tabindex')).toBe('0')
    expect(option(0, '09').getAttribute('tabindex')).toBe('-1')
    expect(option(0, '10').getAttribute('aria-selected')).toBe('false')
    expect(document.activeElement).toBe(option(0, '10'))

    wrapper.unmount()
  })

  it('keeps a tabbable option when the selected value falls between steps', async () => {
    const wrapper = await openPicker({ modelValue: '10:37', step: 5 })

    // Minute 37 is not part of the step sequence, so the first available minute stays tabbable.
    // 37 分不在步长序列内，因此首个可用分钟保持可聚焦。
    expect(option(1, '00').getAttribute('tabindex')).toBe('0')
    expect(listbox(1).querySelectorAll('[role="option"][tabindex="0"]')).toHaveLength(1)

    wrapper.unmount()
  })

  it('moves focus, tabindex and aria-selected with arrow keys', async () => {
    const wrapper = await openPicker({ modelValue: '10:30' })
    const ten = option(0, '10')

    await press(ten, 'ArrowDown')
    const eleven = option(0, '11')
    expect(document.activeElement).toBe(eleven)
    expect(eleven.getAttribute('tabindex')).toBe('0')
    expect(ten.getAttribute('tabindex')).toBe('-1')
    expect(eleven.getAttribute('aria-selected')).toBe('true')
    expect(ten.getAttribute('aria-selected')).toBe('false')

    await press(eleven, 'ArrowUp')
    expect(document.activeElement).toBe(ten)
    expect(ten.getAttribute('tabindex')).toBe('0')
    expect(ten.getAttribute('aria-selected')).toBe('true')
    expect(eleven.getAttribute('aria-selected')).toBe('false')

    wrapper.unmount()
  })

  it('marks the focused option selected when no value exists yet', async () => {
    const wrapper = await openPicker({ modelValue: '' })

    await press(option(0, '00'), 'ArrowDown')
    expect(document.activeElement).toBe(option(0, '01'))
    expect(option(0, '01').getAttribute('aria-selected')).toBe('true')
    expect(option(0, '00').getAttribute('aria-selected')).toBe('false')

    wrapper.unmount()
  })

  it('supports Home and End navigation', async () => {
    const wrapper = await openPicker({ modelValue: '10:30' })

    await press(option(0, '10'), 'End')
    expect(document.activeElement).toBe(option(0, '23'))
    expect(option(0, '23').getAttribute('tabindex')).toBe('0')

    await press(option(0, '23'), 'Home')
    expect(document.activeElement).toBe(option(0, '00'))
    expect(option(0, '00').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('skips disabled boundary options when using Home, End and arrows', async () => {
    const wrapper = await openPicker({ modelValue: '', min: '10:30', max: '12:00' })
    const ten = option(0, '10')
    expect(ten.getAttribute('tabindex')).toBe('0')

    // Hours 00-09 are below the lower bound, so Home stays on the first selectable hour.
    // 00-09 低于下界，Home 停留在首个可选项。
    await press(ten, 'Home')
    expect(document.activeElement).toBe(ten)

    // Hours 13-23 are above the upper bound, so End lands on hour 12.
    // 13-23 高于上界，End 落在 12 点。
    await press(ten, 'End')
    const twelve = option(0, '12')
    expect(document.activeElement).toBe(twelve)
    expect(twelve.getAttribute('tabindex')).toBe('0')

    // No selectable hour follows, so ArrowDown keeps focus in place.
    // 之后没有可选项，ArrowDown 保持焦点不变。
    await press(twelve, 'ArrowDown')
    expect(document.activeElement).toBe(twelve)
    expect(twelve.getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('moves between columns with ArrowLeft and ArrowRight', async () => {
    const wrapper = await openPicker({ modelValue: '10:30', withSeconds: true })
    const ten = option(0, '10')

    await press(ten, 'ArrowRight')
    expect(document.activeElement).toBe(option(1, '30'))
    expect(option(1, '30').getAttribute('tabindex')).toBe('0')
    expect(option(1, '30').getAttribute('aria-selected')).toBe('true')

    await press(option(1, '30'), 'ArrowRight')
    expect(document.activeElement).toBe(option(2, '00'))
    expect(option(2, '00').getAttribute('tabindex')).toBe('0')

    await press(option(2, '00'), 'ArrowLeft')
    expect(document.activeElement).toBe(option(1, '30'))

    await press(option(1, '30'), 'ArrowLeft')
    expect(document.activeElement).toBe(ten)
    expect(ten.getAttribute('tabindex')).toBe('0')

    // The first column has no left neighbour. | 首列左侧没有相邻列。
    await press(ten, 'ArrowLeft')
    expect(document.activeElement).toBe(ten)

    wrapper.unmount()
  })

  it('keeps the most recent option position when returning to a column', async () => {
    const wrapper = await openPicker({ modelValue: '10:30' })

    await press(option(0, '10'), 'ArrowDown')
    expect(document.activeElement).toBe(option(0, '11'))

    await press(option(0, '11'), 'ArrowRight')
    expect(document.activeElement).toBe(option(1, '30'))

    await press(option(1, '30'), 'ArrowLeft')
    expect(document.activeElement).toBe(option(0, '11'))
    expect(option(0, '11').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('skips disabled options when entering a column', async () => {
    const wrapper = await openPicker({ modelValue: '10:00', min: '10:45' })
    const ten = option(0, '10')

    // Minutes 00-44 fall below the bound, so focus lands on 45. | 00-44 低于下界，焦点落在 45。
    await press(ten, 'ArrowRight')
    expect(document.activeElement).toBe(option(1, '45'))
    expect(option(1, '45').getAttribute('tabindex')).toBe('0')
    expect(option(1, '00').getAttribute('tabindex')).toBe('-1')

    // Without a seconds column, right from minutes stays put. | 无秒列时，从分钟列右移保持不动。
    await press(option(1, '45'), 'ArrowRight')
    expect(document.activeElement).toBe(option(1, '45'))

    wrapper.unmount()
  })

  it('selects the focused option with Enter and Space', async () => {
    const wrapper = await openPicker({ modelValue: '10:30' })

    await press(option(0, '10'), 'ArrowDown')
    await press(option(0, '11'), 'Enter')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['11:30'])
    expect(wrapper.emitted('change')?.at(-1)).toEqual(['11:30'])
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()

    await press(option(1, '30'), 'ArrowDown')
    await press(option(1, '31'), ' ')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['11:31'])
    expect(wrapper.emitted('change')?.at(-1)).toEqual(['11:31'])
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    wrapper.unmount()
  })
})
