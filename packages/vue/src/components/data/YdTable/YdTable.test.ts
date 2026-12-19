/*
 * Regression tests for the configurable actions column width.
 * 可配置操作列宽度的回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { YdTableColumn } from '../../../types'
import YdTable from './YdTable.vue'

const columns: YdTableColumn[] = [
  { key: 'name', label: 'Name' },
]
const rows = [{ id: 1, name: 'Alpha' }]

describe('YdTable stable row identity', () => {
  it('keeps object-row selection stable after reordering when no key field exists', async () => {
    const alpha = { name: 'Alpha' }
    const beta = { name: 'Beta' }
    const wrapper = mount(YdTable, {
      props: { columns, rows: [alpha, beta], selectable: true, selected: [] },
    })

    await wrapper.findAll('tbody input[type="checkbox"]')[0].setValue(true)
    const firstSelection = wrapper.emitted('update:selected')?.at(-1)?.[0] as string[]
    expect(firstSelection).toHaveLength(1)
    const alphaId = firstSelection[0]
    await wrapper.setProps({ selected: firstSelection })

    await wrapper.setProps({ rows: [beta, alpha] })
    const reordered = wrapper.findAll('tbody tr')
    expect(reordered[0].attributes('data-selected')).toBeUndefined()
    expect(reordered[1].attributes('data-selected')).toBe('true')
    expect(
      (reordered[1].find('input[type="checkbox"]').element as HTMLInputElement).checked,
    ).toBe(true)

    // Selecting the other row must reuse the generated Alpha identity.
    // 选择另一行时仍应复用 Alpha 的生成标识。
    await wrapper.findAll('tbody input[type="checkbox"]')[0].setValue(true)
    const secondSelection = wrapper.emitted('update:selected')?.at(-1)?.[0] as string[]
    expect(secondSelection).toContain(alphaId)
    expect(secondSelection).toHaveLength(2)
    expect(secondSelection.filter((id) => id === alphaId)).toHaveLength(1)
  })

  it('prefers an explicit row key over the generated identity', async () => {
    const wrapper = mount(YdTable, {
      props: {
        columns,
        rows: [
          { id: 'a', name: 'Alpha' },
          { id: 'b', name: 'Beta' },
        ],
        selectable: true,
        selected: [],
      },
    })

    await wrapper.findAll('tbody input[type="checkbox"]')[1].setValue(true)
    expect(wrapper.emitted('update:selected')?.at(-1)?.[0]).toEqual(['b'])
  })

  it('falls back to the index for primitive rows without an object identity', async () => {
    const wrapper = mount(YdTable, {
      props: {
        columns,
        rows: ['Alpha', 'Beta'] as unknown as Record<string, unknown>[],
        selectable: true,
        selected: [],
      },
    })

    await wrapper.findAll('tbody input[type="checkbox"]')[1].setValue(true)
    expect(wrapper.emitted('update:selected')?.at(-1)?.[0]).toEqual(['1'])
  })
})

describe('YdTable actions column', () => {
  it('keeps the default action column width when actionsWidth is omitted', () => {
    const wrapper = mount(YdTable, {
      props: { columns, rows },
      slots: { actions: '<button type="button">Edit</button>' },
    })

    const col = wrapper.find('col.yd-table-actions-col')
    expect(col.exists()).toBe(true)
    expect((col.element as HTMLElement).style.width).toBe('')
  })

  it('applies an explicit actionsWidth value', () => {
    const wrapper = mount(YdTable, {
      props: { columns, rows, actionsWidth: 'auto' },
      slots: { actions: '<button type="button">Edit</button>' },
    })

    const col = wrapper.find('col.yd-table-actions-col')
    expect((col.element as HTMLElement).style.width).toBe('auto')
  })

  it('accepts a numeric actionsWidth value', () => {
    const wrapper = mount(YdTable, {
      props: { columns, rows, actionsWidth: 120 },
      slots: { actions: '<button type="button">Edit</button>' },
    })

    const col = wrapper.find('col.yd-table-actions-col')
    expect((col.element as HTMLElement).style.width).toBe('120px')
  })
})