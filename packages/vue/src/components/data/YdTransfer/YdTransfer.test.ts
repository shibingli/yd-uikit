import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, nextTick, ref, type Ref } from 'vue'
import type { YdTransferItem } from '../../../types'
import YdTransfer from './YdTransfer.vue'
import { TRANSFER_ROW_HEIGHT } from './useTransferPane'

function makeItems(count: number): YdTransferItem[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `item-${index}`,
    label: `item-${index}`,
  }))
}

function mountTransfer(items: YdTransferItem[], model: Ref<string[]>) {
  return mount(
    defineComponent({
      components: { YdTransfer },
      setup: () => ({ items, model }),
      template: '<YdTransfer v-model="model" :items="items" height="300px" />',
    }),
  )
}

function heightOf(style: string | undefined): number {
  return Number.parseInt(style?.match(/height:\s*(\d+)px/)?.[1] ?? '0', 10)
}

async function flush(): Promise<void> {
  await nextTick()
  await nextTick()
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 300,
  })
})

describe('YdTransfer virtualization', () => {
  it('bounds rendered rows for thousands of options and refreshes on scroll', async () => {
    const model = ref<string[]>([])
    const wrapper = mountTransfer(makeItems(5000), model)
    await flush()

    const spacer = wrapper.find('.yd-transfer-spacer')
    expect(spacer.exists()).toBe(true)
    expect(heightOf(spacer.attributes('style'))).toBe(5000 * TRANSFER_ROW_HEIGHT)
    expect(wrapper.findAll('.yd-transfer-row').length).toBeGreaterThan(0)
    expect(wrapper.findAll('.yd-transfer-row').length).toBeLessThan(60)

    const sourceList = wrapper.findAll('.yd-transfer-list')[0]
    sourceList.element.scrollTop = 4990 * TRANSFER_ROW_HEIGHT
    await sourceList.trigger('scroll')
    await flush()

    expect(sourceList.text()).toContain('item-4999')
    expect(wrapper.findAll('.yd-transfer-row').length).toBeLessThan(60)

    const lastRow = sourceList.findAll('.yd-transfer-row').find((row) => row.text().includes('item-4999'))
    if (!lastRow) throw new Error('expected the last virtual row to be rendered')
    await lastRow.find('input[type="checkbox"]').setValue(true)
    await wrapper.findAll('button')[1].trigger('click')
    await flush()
    expect(model.value).toEqual(['item-4999'])
    wrapper.unmount()
  })

  it('bounds both panes when each side holds thousands of options', async () => {
    const items = makeItems(5000)
    const model = ref(items.filter((_, index) => index % 2 === 0).map((item) => item.value))
    const wrapper = mountTransfer(items, model)
    await flush()

    const spacers = wrapper.findAll('.yd-transfer-spacer')
    expect(spacers.length).toBe(2)
    expect(heightOf(spacers[0].attributes('style'))).toBe(2500 * TRANSFER_ROW_HEIGHT)
    expect(heightOf(spacers[1].attributes('style'))).toBe(2500 * TRANSFER_ROW_HEIGHT)
    expect(wrapper.findAll('.yd-transfer-row').length).toBeGreaterThan(0)
    expect(wrapper.findAll('.yd-transfer-row').length).toBeLessThan(120)
    wrapper.unmount()
  })

  it('filters a large pane, resets its scroll and moves the selected result', async () => {
    const items = makeItems(500)
    items.push({ value: 'needle', label: 'needle' })
    const model = ref<string[]>([])
    const wrapper = mountTransfer(items, model)
    await flush()

    const sourceList = wrapper.findAll('.yd-transfer-list')[0]
    sourceList.element.scrollTop = 120 * TRANSFER_ROW_HEIGHT
    await sourceList.trigger('scroll')

    const search = wrapper.findAll('input[type="text"]')[0]
    await search.setValue('needle')
    await flush()

    expect(sourceList.element.scrollTop).toBe(0)
    const sourceSection = wrapper.findAll('section')[0]
    expect(sourceSection.findAll('.yd-transfer-row').length).toBe(1)
    expect(sourceSection.text()).toContain('needle')
    expect(sourceSection.text()).not.toContain('item-0')

    await sourceSection.find('.yd-transfer-row input[type="checkbox"]').setValue(true)
    await wrapper.findAll('button')[1].trigger('click')
    await flush()

    expect(model.value).toEqual(['needle'])
    const targetSection = wrapper.findAll('section')[1]
    expect(targetSection.text()).toContain('needle')
    expect(targetSection.findAll('.yd-transfer-row').length).toBe(1)
    wrapper.unmount()
  })

  it('keeps small-list rendering, select-all and disabled handling unchanged', async () => {
    const model = ref<string[]>([])
    const wrapper = mountTransfer(
      [
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
        { value: 'c', label: 'Gamma', disabled: true },
      ],
      model,
    )
    await flush()

    expect(wrapper.findAll('.yd-transfer-row').length).toBe(3)
    expect(wrapper.find('.yd-transfer-spacer').exists()).toBe(false)

    const sourceSection = wrapper.findAll('section')[0]
    await sourceSection.find('input[type="checkbox"]').setValue(true)
    await wrapper.findAll('button')[1].trigger('click')
    await flush()

    expect(model.value).toEqual(['a', 'b'])
    expect(wrapper.findAll('section')[1].findAll('.yd-transfer-row').length).toBe(2)
    wrapper.unmount()
  })
})

describe('YdTransfer select-all accessibility', () => {
  it('gives the two select-all checkboxes distinct names with pane titles', async () => {
    const wrapper = mount(YdTransfer, {
      props: {
        items: makeItems(3),
        modelValue: [],
        titles: ['Available projects', 'Chosen projects'],
      },
    })
    await flush()

    const labels = wrapper
      .findAll('input[type="checkbox"][aria-label]')
      .map((input) => input.attributes('aria-label'))
    expect(labels).toEqual([
      '全选 · Available projects',
      '全选 · Chosen projects',
    ])
    expect(new Set(labels).size).toBe(2)
    wrapper.unmount()
  })

  it('keeps the source select-all unchecked when no row is selectable', async () => {
    const wrapper = mount(YdTransfer, {
      props: {
        items: [{ value: 'locked', label: 'Locked', disabled: true }],
        modelValue: [],
      },
    })
    await flush()

    const sourceInput = wrapper.findAll('section')[0].find('input[type="checkbox"]')
    const sourceCheckbox = sourceInput.element as HTMLInputElement
    expect(sourceCheckbox.checked).toBe(false)
    expect(sourceCheckbox.indeterminate).toBe(false)
    // Zero selectable rows also disable the control so it cannot report a checked empty set. | 零可选行时同时禁用控件，避免报告已勾选的空集合。
    expect(sourceCheckbox.disabled).toBe(true)
    wrapper.unmount()
  })
})