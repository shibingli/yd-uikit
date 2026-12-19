import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import YdLogViewer from '../YdLogViewer/YdLogViewer.vue'
import YdTable from '../YdTable/YdTable.vue'
import YdVirtualList from '../YdVirtualList/YdVirtualList.vue'

function rows(count: number): Array<{ id: number; name: string }> {
  return Array.from({ length: count }, (_, index) => ({ id: index, name: `row-${index}` }))
}

function heightOf(style: string | undefined): number {
  return Number.parseInt(style?.match(/height:\s*(\d+)px/)?.[1] ?? '0', 10)
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 200,
  })
})

describe('virtualized components', () => {
  it('grows the spacer when virtual list items are appended', async () => {
    const wrapper = mount(YdVirtualList, {
      props: { items: rows(5), itemHeight: 40 },
      slots: { default: '<div>item</div>' },
    })
    const inner = wrapper.find('.relative.w-full')
    expect(heightOf(inner.attributes('style'))).toBe(200)
    await wrapper.setProps({ items: rows(10) })
    await nextTick()
    expect(heightOf(inner.attributes('style'))).toBe(400)
    wrapper.unmount()
  })

  it('exposes listbox option roles and selection for virtual rows', () => {
    const wrapper = mount(YdVirtualList, {
      props: {
        items: rows(3),
        itemHeight: 40,
        role: 'listbox',
        isItemSelected: (item: unknown) => (item as { id: number }).id === 1,
      },
      slots: { default: '<div>item</div>' },
    })
    const items = wrapper.findAll('[role="option"]')
    expect(items).toHaveLength(3)
    expect(items[1].attributes('aria-selected')).toBe('true')
    expect(items[0].attributes('aria-selected')).toBe('false')
    wrapper.unmount()
  })

  it('exposes the active option id for aria-activedescendant', () => {
    const wrapper = mount(YdVirtualList, {
      props: {
        items: rows(3),
        itemHeight: 40,
        role: 'listbox',
        activeIndex: 1,
        itemId: (item: unknown) => `row-${(item as { id: number }).id}`,
      },
      slots: { default: '<div>item</div>' },
    })
    expect(wrapper.findAll('[role="option"]')[1].attributes('id')).toBe('row-1')
    expect(wrapper.attributes('aria-activedescendant')).toBe('row-1')
    expect(
      (wrapper.vm as unknown as { activeDescendantId?: string }).activeDescendantId,
    ).toBe('row-1')
    wrapper.unmount()
  })

  it('emits active-change with the active item id without a template ref', async () => {
    const wrapper = mount(YdVirtualList, {
      props: {
        items: rows(3),
        itemHeight: 40,
        role: 'listbox',
        activeIndex: 1,
        itemId: (item: unknown) => `row-${(item as { id: number }).id}`,
      },
      slots: { default: '<div>item</div>' },
    })
    await nextTick()
    expect(wrapper.emitted('active-change')?.at(-1)?.[0]).toMatchObject({
      index: 1,
      id: 'row-1',
      item: { id: 1 },
    })

    await wrapper.setProps({ activeIndex: 2 })
    await nextTick()
    expect(wrapper.emitted('active-change')?.at(-1)?.[0]).toMatchObject({
      index: 2,
      id: 'row-2',
    })

    await wrapper.setProps({ activeIndex: 9 })
    await nextTick()
    expect(wrapper.emitted('active-change')?.at(-1)?.[0]).toBeNull()
    wrapper.unmount()
  })

  it('does not repeat active-change when the active id is unchanged', async () => {
    const wrapper = mount(YdVirtualList, {
      props: { items: rows(3), itemHeight: 40, activeIndex: 1 },
      slots: { default: '<div>item</div>' },
    })
    await nextTick()
    const calls = wrapper.emitted('active-change')?.length

    await wrapper.setProps({ items: rows(4) })
    await nextTick()
    expect(wrapper.emitted('active-change')?.length).toBe(calls)
    wrapper.unmount()
  })

  it('keeps the active option mounted when it scrolls outside the virtual window', () => {
    const wrapper = mount(YdVirtualList, {
      props: {
        items: rows(200),
        itemHeight: 40,
        role: 'listbox',
        activeIndex: 150,
        itemId: (item: unknown) => `row-${(item as { id: number }).id}`,
      },
      slots: { default: '<div>item</div>' },
    })
    expect(wrapper.find('#row-150').exists()).toBe(true)
    expect(wrapper.attributes('aria-activedescendant')).toBe('row-150')
    expect(wrapper.findAll('[role="option"]').length).toBeLessThan(200)
    wrapper.unmount()
  })

  it('omits listbox-only size metadata on plain list rows', () => {
    const wrapper = mount(YdVirtualList, {
      props: { items: rows(3), itemHeight: 40 },
      slots: { default: '<div>item</div>' },
    })
    const item = wrapper.find('[role="listitem"]')
    expect(item.attributes('aria-setsize')).toBeUndefined()
    expect(item.attributes('aria-posinset')).toBeUndefined()
    wrapper.unmount()
  })

  it('does not bind aria-activedescendant on a plain list', () => {
    const wrapper = mount(YdVirtualList, {
      props: { items: rows(3), itemHeight: 40, activeIndex: 1 },
      slots: { default: '<div>item</div>' },
    })
    expect(wrapper.attributes('aria-activedescendant')).toBeUndefined()
    wrapper.unmount()
  })

  it('measures the log viewport after an empty initial state and grows with entries', async () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries: [], virtual: true, height: '200px' },
    })
    await wrapper.setProps({
      entries: Array.from({ length: 100 }, (_, index) => ({
        id: `log-${index}`,
        timestamp: Date.now(),
        level: 'info',
        message: `line ${index}`,
      })),
    })
    await nextTick()
    await nextTick()
    const inner = wrapper.find('.yd-log-inner')
    expect(inner.exists()).toBe(true)
    expect(heightOf(inner.attributes('style'))).toBe(2400)
    expect(wrapper.findAll('.yd-log-row').length).toBeGreaterThan(9)
    wrapper.unmount()
  })

  it('grows the virtual table bottom spacer when rows are appended', async () => {
    const wrapper = mount(YdTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        rows: rows(20),
        virtual: true,
        rowHeight: 40,
      },
      attachTo: document.body,
    })
    const initial = heightOf(
      wrapper.findAll('tr[aria-hidden="true"]')[0]?.find('td').attributes('style'),
    )
    await wrapper.setProps({ rows: rows(40) })
    await nextTick()
    const next = heightOf(
      wrapper.findAll('tr[aria-hidden="true"]')[0]?.find('td').attributes('style'),
    )
    expect(next).toBeGreaterThan(initial)
    wrapper.unmount()
  })
})