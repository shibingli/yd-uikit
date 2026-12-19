/*
 * Vue provider i18n defaults, document language sync and dynamic dictionary updates.
 * Vue Provider 的 i18n 默认值、文档语言同步与动态词表更新。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { useYdI18n } from '../../../config'
import YdSwitch from '../../primitives/YdSwitch/YdSwitch.vue'
import YdConfigProvider from './YdConfigProvider.vue'

const LocaleProbe = defineComponent({
  setup() {
    const { locale, setLocale, t } = useYdI18n()
    return () =>
      h('div', null, [
        h('span', { id: 'save' }, t('common.save')),
        h('span', { id: 'locale' }, locale.value),
        h('span', { id: 'custom' }, t('app.title')),
        h('span', { id: 'fallback' }, t('app.only')),
        h(
          'button',
          { id: 'switch', type: 'button', onClick: () => setLocale('en-US') },
          'switch',
        ),
      ])
  },
})

function provider(props: Record<string, unknown>) {
  return mount(YdConfigProvider, {
    props: { persist: false, withToasts: false, ...props },
    slots: {
      default: () => h('div', null, [h(LocaleProbe), h(YdSwitch, { modelValue: false })]),
    },
  })
}

afterEach(() => {
  document.documentElement.lang = ''
  localStorage.clear()
})

describe('YdConfigProvider i18n defaults', () => {
  it('defaults to zh-CN without browser detection and syncs <html lang> on mount', async () => {
    const wrapper = provider({})
    await nextTick()

    expect(wrapper.get('#save').text()).toBe('保存')
    expect(wrapper.get('#locale').text()).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    // jsdom reports en-US; the default must not follow it. | jsdom 报告 en-US，默认不得跟随。
    expect(wrapper.get('input[role="switch"]').attributes('aria-label')).toBe('关')

    await wrapper.get('#switch').trigger('click')
    await nextTick()
    expect(wrapper.get('#save').text()).toBe('Save')
    expect(wrapper.get('#locale').text()).toBe('en-US')
    expect(document.documentElement.lang).toBe('en-US')

    wrapper.unmount()
  })

  it('applies messages and fallbackLocale prop updates without remounting', async () => {
    const wrapper = provider({
      locale: 'zh-CN',
      fallbackLocale: 'en-US',
      messages: {
        'zh-CN': { 'app.title': '标题 A' },
        'ja-JP': { 'app.only': 'フォールバック' },
      },
    })
    await nextTick()

    expect(wrapper.get('#custom').text()).toBe('标题 A')
    expect(wrapper.get('#fallback').text()).toBe('app.only')

    await wrapper.setProps({ messages: { 'zh-CN': { 'app.title': '标题 B' } } })
    await nextTick()
    expect(wrapper.get('#custom').text()).toBe('标题 B')

    await wrapper.setProps({ fallbackLocale: 'ja-JP' })
    await nextTick()
    expect(wrapper.get('#fallback').text()).toBe('フォールバック')

    wrapper.unmount()
  })

  it('persists explicit language switches to yd-uikit:locale', async () => {
    const wrapper = provider({ persist: true })
    await nextTick()

    await wrapper.get('#switch').trigger('click')
    await nextTick()
    expect(localStorage.getItem('yd-uikit:locale')).toBe('en-US')

    wrapper.unmount()
  })
})