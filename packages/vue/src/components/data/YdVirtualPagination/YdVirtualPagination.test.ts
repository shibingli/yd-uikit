/*
 * Accessible-name regressions for visible first/last virtual page buttons.
 * 可见首/尾页虚拟分页按钮的可访问名称回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdVirtualPagination from './YdVirtualPagination.vue'

function inLocale(locale: string, child: ReturnType<typeof h>) {
  return mount(YdConfigProvider, {
    props: { persist: false, withToasts: false, locale },
    slots: { default: () => child },
  })
}

describe('YdVirtualPagination accessible names', () => {
  it('includes the visible page number in the last-page name', () => {
    const wrapper = inLocale(
      'zh-CN',
      h(YdVirtualPagination, { total: 500_000, pageSize: 50, modelValue: 1 }),
    )

    const last = wrapper.get('button[aria-label="最后一页，10000"]')
    expect(last.text()).toBe('10000')
    wrapper.unmount()
  })

  it('includes the visible page number in the first-page name after paging forward', async () => {
    const wrapper = inLocale(
      'en-US',
      h(YdVirtualPagination, { total: 500_000, pageSize: 50, modelValue: 5_000 }),
    )

    const first = wrapper.get('button[aria-label="First page, 1"]')
    expect(first.text()).toBe('1')
    expect(wrapper.get('button[aria-label="Last page, 10000"]').text()).toBe('10000')
    wrapper.unmount()
  })
})

describe('YdVirtualPagination page clamp', () => {
  it('clamps once when only the page changes beyond the page count', async () => {
    const wrapper = mount(YdVirtualPagination, {
      props: { pageCount: 20, modelValue: 5 },
    })

    await wrapper.setProps({ modelValue: 99 })

    expect(wrapper.emitted('update:modelValue')).toEqual([[20]])
    expect(wrapper.emitted('change')).toEqual([[20]])
    wrapper.unmount()
  })
})