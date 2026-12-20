import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import YdMessage from './YdMessage.vue'
import type { YdMessageApi } from './types'

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})

function messageApi(wrapper: ReturnType<typeof mount>): YdMessageApi {
  return wrapper.vm as unknown as YdMessageApi
}

describe('YdMessage', () => {
  it('renders an inline message when content is provided', () => {
    const wrapper = mount(YdMessage, {
      props: { message: '已保存', tone: 'success' },
    })
    expect(wrapper.find('.yd-alert').attributes('data-tone')).toBe('success')
    expect(wrapper.text()).toContain('已保存')
    wrapper.unmount()
  })

  it('opens a stacked message through the exposed ref API', async () => {
    const wrapper = mount(YdMessage, { attachTo: document.body })
    const api = messageApi(wrapper)
    api.success('保存成功')
    await nextTick()
    const region = document.querySelector('.yd-message-region')
    expect(region).not.toBeNull()
    expect(region?.textContent).toContain('保存成功')
    expect(region?.querySelector('.yd-alert')?.getAttribute('data-tone')).toBe('success')
    wrapper.unmount()
    expect(document.querySelector('.yd-message-region')).toBeNull()
  })

  it('auto-dismisses, closes by id and clears the stack', async () => {
    vi.useFakeTimers()
    const wrapper = mount(YdMessage, { attachTo: document.body })
    const api = messageApi(wrapper)
    const first = api.info('第一条', undefined, { duration: 1000 })
    api.warning('第二条', undefined, { duration: 0 })
    await nextTick()
    expect(document.querySelectorAll('.yd-message')).toHaveLength(2)

    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(document.querySelectorAll('.yd-message')).toHaveLength(1)
    expect(document.querySelector('.yd-message-region')?.textContent).toContain('第二条')

    api.close(first)
    await nextTick()
    expect(document.querySelectorAll('.yd-message')).toHaveLength(1)

    api.clear()
    await nextTick()
    expect(document.querySelector('.yd-message-region')).toBeNull()
    wrapper.unmount()
  })

  it('bounds the stack to the configured maximum', async () => {
    const wrapper = mount(YdMessage, { props: { max: 2 }, attachTo: document.body })
    const api = messageApi(wrapper)
    api.open({ message: '一' })
    api.open({ message: '二' })
    api.open({ message: '三' })
    await nextTick()
    const entries = document.querySelectorAll('.yd-message')
    expect(entries).toHaveLength(2)
    expect(entries[0]?.textContent).toContain('二')
    expect(entries[1]?.textContent).toContain('三')
    wrapper.unmount()
  })

  it('updates an existing message with the same id', async () => {
    const wrapper = mount(YdMessage, { attachTo: document.body })
    const api = messageApi(wrapper)
    api.open({ id: 'stable', message: '旧内容' })
    api.open({ id: 'stable', message: '新内容', tone: 'danger' })
    await nextTick()
    expect(document.querySelectorAll('.yd-message')).toHaveLength(1)
    expect(document.querySelector('.yd-message-region')?.textContent).toContain('新内容')
    expect(document.querySelector('.yd-message .yd-alert')?.getAttribute('data-tone')).toBe('danger')
    wrapper.unmount()
  })
})