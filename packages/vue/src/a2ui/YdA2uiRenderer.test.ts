/*
 * A2UI renderer error presentation: localized surface copy with raw details kept in events.
 * A2UI 渲染器错误展示：界面使用本地化文案，原始详情保留在事件中。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h, nextTick } from 'vue'
import YdConfigProvider from '../components/config/YdConfigProvider/YdConfigProvider.vue'
import YdA2uiRenderer from './YdA2uiRenderer.vue'

describe('YdA2uiRenderer error localization', () => {
  it('shows a localized message and emits the raw protocol error', async () => {
    const wrapper = mount(YdA2uiRenderer, {
      props: { messages: [42] },
      attachTo: document.body,
    })
    await nextTick()

    expect(wrapper.text()).toContain('A2UI 消息无效')
    expect(wrapper.text()).not.toContain('A2UI message must be an object')
    const errors = wrapper.emitted('error')?.[0]?.[0] as string[] | undefined
    expect(errors?.join(' ')).toContain('A2UI message must be an object')

    wrapper.unmount()
  })

  it('uses the active locale for the visible error', async () => {
    const wrapper = mount(YdConfigProvider, {
      props: { locale: 'en-US', persist: false, withToasts: false },
      slots: { default: () => h(YdA2uiRenderer, { messages: [42] }) },
      attachTo: document.body,
    })
    await nextTick()

    expect(wrapper.text()).toContain('Invalid A2UI message')
    expect(wrapper.text()).not.toContain('A2UI message must be an object')

    wrapper.unmount()
  })
})