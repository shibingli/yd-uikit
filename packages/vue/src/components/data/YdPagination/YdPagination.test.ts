/*
 * Accessible-name regressions for first/last pagination controls.
 * 首/尾页分页控件的可访问名称回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdPagination from './YdPagination.vue'

function inLocale(locale: string, child: ReturnType<typeof h>) {
  return mount(YdConfigProvider, {
    props: { persist: false, withToasts: false, locale },
    slots: { default: () => child },
  })
}

function pagination() {
  return h(YdPagination, {
    total: 200_000,
    pageSize: 20,
    modelValue: 1,
    showFirstLast: true,
  })
}

describe('YdPagination accessible names', () => {
  it('repeats the target page in first/last names and keeps previous/next names stable', () => {
    const wrapper = inLocale('zh-CN', pagination())

    expect(wrapper.find('button[aria-label="第一页，1"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="最后一页，10000"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="上一页"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="下一页"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('uses the same naming pattern in English', () => {
    const wrapper = inLocale('en-US', pagination())

    expect(wrapper.find('button[aria-label="First page, 1"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Last page, 10000"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Previous page"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Next page"]').exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('YdPagination page clamp', () => {
  it('clamps once when only the page changes beyond the page count', async () => {
    const wrapper = mount(YdPagination, {
      props: { pageCount: 20, modelValue: 5 },
    })

    await wrapper.setProps({ modelValue: 99 })

    expect(wrapper.emitted('update:modelValue')).toEqual([[20]])
    expect(wrapper.emitted('change')).toEqual([[20]])
    wrapper.unmount()
  })
})