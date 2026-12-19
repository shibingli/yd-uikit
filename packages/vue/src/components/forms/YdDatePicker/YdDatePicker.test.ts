import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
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
