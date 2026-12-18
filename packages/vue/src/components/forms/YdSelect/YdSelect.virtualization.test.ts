import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { YdSelectOption } from '../../../types'
import YdSearchSelect from '../YdSearchSelect/YdSearchSelect.vue'
import YdSelect from './YdSelect.vue'

enableAutoUnmount(afterEach)

let originalClientHeight: PropertyDescriptor | undefined
let originalScrollIntoView: PropertyDescriptor | undefined

function makeOptions(count: number, description = false): YdSelectOption[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `option-${index}`,
    label: `选项 ${index}`,
    description: description ? `描述 ${index}` : undefined,
  }))
}

function translateYOf(style: string): number {
  return Number(style.match(/translateY\((-?[\d.]+)px\)/)?.[1] ?? Number.NaN)
}

function heightOf(style: string): number {
  return Number(style.match(/height:\s*(-?[\d.]+)px/)?.[1] ?? Number.NaN)
}

async function openPanel(wrapper: VueWrapper): Promise<HTMLElement> {
  await wrapper.get('.yd-select-trigger').trigger('click')
  await flushPromises()
  await nextTick()
  const listbox = document.querySelector<HTMLElement>('[role="listbox"]')
  if (!listbox) throw new Error('listbox not rendered')
  return listbox
}

beforeEach(() => {
  originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
  originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 352,
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  })
})

afterEach(() => {
  if (originalClientHeight) {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  }
  if (originalScrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  }
})

describe('YdSelect virtualization', () => {
  it('keeps the rendered DOM bounded and lays out non-overlapping rows for 5,000 options', async () => {
    const options = makeOptions(5000, true).map((option, index) => ({
      ...option,
      group: index < 2500 ? '前半' : '后半',
    }))
    const wrapper = mount(YdSelect, { props: { options }, attachTo: document.body })

    const listbox = await openPanel(wrapper)
    expect(listbox.querySelector('.yd-menu-label')?.textContent?.trim()).toBe('前半')
    expect(listbox.querySelector('[data-yd-select-virtual="true"]')).not.toBeNull()

    const rendered = Array.from(listbox.querySelectorAll<HTMLElement>('.yd-menu-item'))
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThan(100)
    expect(rendered[0]?.textContent).toContain('选项 0')
    expect(rendered[0]?.style.height).toBe('48px')
    expect(rendered[0]?.getAttribute('aria-setsize')).toBe('5000')
    expect(rendered[0]?.getAttribute('aria-posinset')).toBe('1')

    let previousEnd = 0
    for (const row of Array.from(
      listbox.querySelectorAll<HTMLElement>('.yd-menu-label, .yd-menu-item'),
    )) {
      const style = row.getAttribute('style') ?? ''
      const start = translateYOf(style)
      const height = heightOf(style)
      expect(Number.isFinite(start)).toBe(true)
      expect(Number.isFinite(height)).toBe(true)
      expect(start).toBeGreaterThanOrEqual(previousEnd)
      previousEnd = start + height
    }

    wrapper.unmount()
  })

  it('keeps keyboard navigation, active descendant and selection for a large list', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: makeOptions(5000) },
      attachTo: document.body,
    })
    const trigger = wrapper.get('.yd-select-trigger')

    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    await nextTick()
    expect(trigger.attributes('aria-activedescendant')).toContain('option-0')
    expect(document.querySelector<HTMLElement>('.yd-menu-item')?.style.height).toBe('32px')

    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await nextTick()
    expect(trigger.attributes('aria-activedescendant')).toContain('option-1')

    await trigger.trigger('keydown', { key: 'Home' })
    await nextTick()
    expect(trigger.attributes('aria-activedescendant')).toContain('option-0')

    await trigger.trigger('keydown', { key: 'End' })
    await flushPromises()
    await nextTick()

    const activeId = trigger.attributes('aria-activedescendant')
    expect(activeId).toBeTruthy()
    const activeOption = document.getElementById(activeId ?? '')
    expect(activeOption).not.toBeNull()
    expect(activeOption?.textContent).toContain('选项 4999')
    expect(document.querySelectorAll('[role="option"]').length).toBeLessThan(100)

    // The last row must be fully inside the viewport after End.
    // End 之后最后一行必须完整位于视口内。
    const listbox = document.querySelector<HTMLElement>('[role="listbox"]')
    const activeStyle = activeOption?.getAttribute('style') ?? ''
    expect(listbox!.scrollTop + listbox!.clientHeight).toBeGreaterThanOrEqual(
      translateYOf(activeStyle) + heightOf(activeStyle),
    )

    // Scrolling away keeps the active option mounted for aria-activedescendant.
    // 滚离后仍保留活动选项，保证 aria-activedescendant 指向有效元素。
    listbox!.scrollTop = 0
    listbox!.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(document.getElementById(activeId ?? '')).not.toBeNull()
    expect(document.querySelectorAll('[role="option"]').length).toBeLessThan(100)

    await trigger.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['option-4999'])
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    wrapper.unmount()
  })

  it('toggles multiple values and closes with Escape in a large list', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: makeOptions(5000), multiple: true },
      attachTo: document.body,
    })
    const trigger = wrapper.get('.yd-select-trigger')

    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    await nextTick()
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await trigger.trigger('keydown', { key: 'Enter' })
    await nextTick()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([['option-1']])
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()

    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await trigger.trigger('keydown', { key: 'Enter' })
    await nextTick()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([['option-1', 'option-2']])

    await trigger.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    wrapper.unmount()
  })

  it('keeps small option lists fully rendered without window styles', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: makeOptions(50) },
      attachTo: document.body,
    })

    const listbox = await openPanel(wrapper)
    expect(listbox.querySelectorAll('[role="option"]')).toHaveLength(50)
    expect(listbox.querySelector('[data-yd-select-virtual]')).toBeNull()
    const first = listbox.querySelector<HTMLElement>('[role="option"]')
    expect(first?.style.position).toBe('')
    expect(first?.getAttribute('aria-setsize')).toBeNull()

    wrapper.unmount()
  })

  it('raises virtual rows to 44px touch targets on coarse pointers', async () => {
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
    const wrapper = mount(YdSelect, {
      props: { options: makeOptions(5000) },
      attachTo: document.body,
    })

    const listbox = await openPanel(wrapper)
    const rendered = Array.from(listbox.querySelectorAll<HTMLElement>('.yd-menu-item'))
    expect(rendered[0]?.style.height).toBe('44px')
    const firstStart = translateYOf(rendered[0]?.getAttribute('style') ?? '')
    const secondStart = translateYOf(rendered[1]?.getAttribute('style') ?? '')
    expect(secondStart - firstStart).toBe(46)

    wrapper.unmount()
  })

  it('filters and selects inside a large YdSearchSelect list', async () => {
    const wrapper = mount(YdSearchSelect, {
      props: { options: makeOptions(5000) },
      attachTo: document.body,
    })
    await openPanel(wrapper)
    expect(document.querySelectorAll('[role="option"]').length).toBeLessThan(100)

    const search = document.querySelector<HTMLInputElement>('input[role="combobox"]')
    expect(search).not.toBeNull()
    search!.value = '选项 4999'
    await new DOMWrapper(search!).trigger('input')
    await flushPromises()
    await nextTick()

    const filtered = document.querySelectorAll('[role="option"]')
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.textContent).toContain('选项 4999')
    expect(document.querySelector('[data-yd-select-virtual="true"]')).toBeNull()

    await new DOMWrapper(search!).trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const select = wrapper.findComponent(YdSelect)
    expect(select.emitted('update:modelValue')?.at(-1)).toEqual(['option-4999'])

    wrapper.unmount()
  })
})
