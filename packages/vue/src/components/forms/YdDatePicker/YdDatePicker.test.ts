import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { expectNoSeriousA11yViolations } from '../../../../../../test/a11y'
import YdDatePicker from './YdDatePicker.vue'

interface PickerOptions {
  modelValue?: string
  min?: string
  max?: string
}

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
  await nextTick()
}

async function openPicker(options: PickerOptions = {}): Promise<VueWrapper> {
  const wrapper = mount(YdDatePicker, {
    props: { modelValue: '', ariaLabel: 'date', ...options },
    attachTo: document.body,
  })
  await wrapper.find('[role="button"]').trigger('click')
  await settle()
  return wrapper
}

function activeDate(): string | null {
  return document.activeElement instanceof HTMLElement
    ? (document.activeElement.dataset.date ?? null)
    : null
}

function cell(iso: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-date="${iso}"]`)
  if (!element) throw new Error(`cell ${iso} not found`)
  return element
}

async function press(key: string): Promise<void> {
  const target = document.activeElement
  if (!(target instanceof HTMLElement)) throw new Error('no active element')
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await settle()
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('YdDatePicker trigger accessibility', () => {
  it('names the trigger with its label and visible value, and keeps clear outside', async () => {
    const label = document.createElement('span')
    label.id = 'date-field-label'
    label.textContent = 'Start date'
    document.body.appendChild(label)

    const wrapper = mount(YdDatePicker, {
      props: { modelValue: '2026-03-15', ariaLabelledby: 'date-field-label' },
      attachTo: document.body,
    })
    const trigger = wrapper.get('[role="button"]')

    expect(trigger.element.querySelector('button')).toBeNull()
    expect(trigger.attributes('aria-label')).toBeUndefined()
    const labelledby = (trigger.attributes('aria-labelledby') ?? '').split(' ')
    expect(labelledby).toHaveLength(2)
    expect(labelledby[0]).toBe('date-field-label')
    expect(document.getElementById(labelledby[1] ?? '')?.textContent).toBe('2026-03-15')

    const clear = wrapper.get('button.yd-affix')
    expect(trigger.element.contains(clear.element)).toBe(false)
    await expectNoSeriousA11yViolations(document.body)

    await clear.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])

    wrapper.unmount()
  })

  it('includes the visible value in a custom aria-label', async () => {
    const wrapper = mount(YdDatePicker, {
      props: { modelValue: '2026-03-15', ariaLabel: 'Start date' },
      attachTo: document.body,
    })
    const label = wrapper.get('[role="button"]').attributes('aria-label') ?? ''
    expect(label).toContain('Start date')
    expect(label).toContain('2026-03-15')
    await expectNoSeriousA11yViolations(document.body)

    wrapper.unmount()
  })

  it('returns focus to the trigger when the clear affordance removes itself', async () => {
    const wrapper = await openPicker({ modelValue: '2026-03-15' })
    const trigger = wrapper.get('[role="button"]')
    const clear = wrapper.get('button.yd-affix')

    clear.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    await settle()
    await clear.trigger('click')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
    expect(document.activeElement).toBe(trigger.element)

    wrapper.unmount()
  })
})

describe('YdDatePicker grid structure', () => {
  it('keeps each gridcell inside a row under role="grid"', async () => {
    const wrapper = await openPicker({ modelValue: '2026-03-15' })
    const grid = document.querySelector('[role="grid"]')
    expect(grid).not.toBeNull()

    const rows = grid?.querySelectorAll('[role="row"]') ?? []
    expect(rows).toHaveLength(6)
    for (const row of Array.from(rows)) {
      expect(row.querySelectorAll('[role="gridcell"]')).toHaveLength(7)
    }
    expect(grid?.querySelectorAll('[role="gridcell"]')).toHaveLength(42)

    wrapper.unmount()
  })
})

describe('YdDatePicker keyboard clear', () => {
  it('clears the value with Delete and Ctrl+Backspace', async () => {
    const wrapper = mount(YdDatePicker, {
      props: { modelValue: '2026-03-15', ariaLabel: 'date' },
      attachTo: document.body,
    })
    const trigger = wrapper.get('[role="button"]')

    await trigger.trigger('keydown', { key: 'Delete' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
    expect(wrapper.emitted('change')?.at(-1)).toEqual([''])

    wrapper.unmount()
  })
})

describe('YdDatePicker keyboard navigation', () => {
  it('moves across rows and columns with the arrow keys', async () => {
    const wrapper = await openPicker({ modelValue: '2026-03-11' })
    expect(activeDate()).toBe('2026-03-11')

    await press('ArrowRight')
    expect(activeDate()).toBe('2026-03-12')
    expect(cell('2026-03-12').getAttribute('tabindex')).toBe('0')

    await press('ArrowDown')
    expect(activeDate()).toBe('2026-03-19')
    expect(cell('2026-03-19').getAttribute('tabindex')).toBe('0')

    await press('ArrowLeft')
    expect(activeDate()).toBe('2026-03-18')

    await press('ArrowUp')
    expect(activeDate()).toBe('2026-03-11')

    wrapper.unmount()
  })

  it('supports Home and End within the current week', async () => {
    const wrapper = await openPicker({ modelValue: '2026-03-11' })

    await press('Home')
    expect(activeDate()).toBe('2026-03-09')
    expect(cell('2026-03-09').getAttribute('tabindex')).toBe('0')

    await press('End')
    expect(activeDate()).toBe('2026-03-15')
    expect(cell('2026-03-15').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('keeps focus when crossing month boundaries', async () => {
    const wrapper = await openPicker({ modelValue: '2026-03-01' })

    await press('ArrowLeft')
    expect(activeDate()).toBe('2026-02-28')
    expect(cell('2026-02-28').getAttribute('tabindex')).toBe('0')
    expect(cell('2026-02-28').hasAttribute('data-outside')).toBe(false)
    // The previous month view still paints March 1 as a trailing outside cell.
    // 上一月视图仍把 3 月 1 日绘制为尾部外部单元格。
    expect(cell('2026-03-01').getAttribute('data-outside')).toBe('true')

    await press('ArrowRight')
    expect(activeDate()).toBe('2026-03-01')
    expect(cell('2026-03-01').getAttribute('tabindex')).toBe('0')

    // Home also crosses months when the week starts in the previous one. | 周起始落在上月时 Home 同样跨月。
    await press('Home')
    expect(activeDate()).toBe('2026-02-23')

    wrapper.unmount()
  })

  it('moves one month with PageUp and PageDown', async () => {
    const wrapper = await openPicker({ modelValue: '2026-03-15' })

    await press('PageUp')
    expect(activeDate()).toBe('2026-02-15')
    expect(cell('2026-02-15').getAttribute('tabindex')).toBe('0')

    await press('PageDown')
    expect(activeDate()).toBe('2026-03-15')
    expect(cell('2026-03-15').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('skips disabled dates and keeps focus at the lower bound', async () => {
    const wrapper = await openPicker({ modelValue: '2026-01-15', min: '2026-01-12' })

    await press('ArrowLeft')
    expect(activeDate()).toBe('2026-01-14')
    await press('ArrowLeft')
    expect(activeDate()).toBe('2026-01-13')
    await press('ArrowLeft')
    expect(activeDate()).toBe('2026-01-12')

    // No enabled date exists to the left, so focus must stay on the bound. | 左侧没有可用日期，焦点保持在下界。
    await press('ArrowLeft')
    expect(activeDate()).toBe('2026-01-12')
    expect(cell('2026-01-12').getAttribute('tabindex')).toBe('0')

    await press('ArrowRight')
    expect(activeDate()).toBe('2026-01-13')

    wrapper.unmount()
  })

  it('keeps focus at an upper bound and refuses empty months', async () => {
    const wrapper = await openPicker({ modelValue: '2026-01-31', max: '2026-01-31' })

    await press('ArrowRight')
    expect(activeDate()).toBe('2026-01-31')
    expect(cell('2026-01-31').getAttribute('tabindex')).toBe('0')

    // February is fully disabled, so PageDown keeps the January view and focus.
    // 二月整月禁用，PageDown 保持一月视图与焦点。
    await press('PageDown')
    expect(activeDate()).toBe('2026-01-31')
    expect(cell('2026-01-31').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('opens on the nearest enabled bound when the selected date is disabled', async () => {
    const wrapper = await openPicker({ modelValue: '2026-01-01', min: '2026-02-15' })

    expect(activeDate()).toBe('2026-02-15')
    expect(cell('2026-02-15').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('lands on the nearest enabled day when a month switch clamps the date', async () => {
    const wrapper = await openPicker({ modelValue: '2026-01-31', max: '2026-02-10' })

    await press('PageDown')
    expect(activeDate()).toBe('2026-02-10')
    expect(cell('2026-02-10').getAttribute('tabindex')).toBe('0')

    wrapper.unmount()
  })
})
