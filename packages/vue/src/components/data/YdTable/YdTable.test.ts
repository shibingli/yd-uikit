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