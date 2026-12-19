/*
 * Localized defaults for Vue primitives: switch names, spinner labels and placeholders.
 * Vue 基础控件的本地化默认值：开关名称、加载器标签与占位符。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { h } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdInput from '../YdInput/YdInput.vue'
import YdSpinner from '../YdSpinner/YdSpinner.vue'
import YdSwitch from '../YdSwitch/YdSwitch.vue'
import YdTextarea from '../YdTextarea/YdTextarea.vue'

function inLocale(locale: string, child: ReturnType<typeof h>) {
  return mount(YdConfigProvider, {
    props: { persist: false, withToasts: false, locale },
    slots: { default: () => child },
  })
}

afterEach(() => {
  document.documentElement.lang = ''
  localStorage.clear()
})

describe('localized switch accessible names', () => {
  it('uses switch.on/off for unnamed switches in both locales', () => {
    const zh = inLocale(
      'zh-CN',
      h('div', null, [h(YdSwitch, { modelValue: false }), h(YdSwitch, { modelValue: true })]),
    )
    const zhSwitches = zh.findAll('input[role="switch"]')
    expect(zhSwitches[0]?.attributes('aria-label')).toBe('关')
    expect(zhSwitches[1]?.attributes('aria-label')).toBe('开')
    zh.unmount()

    const en = inLocale(
      'en-US',
      h('div', null, [h(YdSwitch, { modelValue: false }), h(YdSwitch, { modelValue: true })]),
    )
    const enSwitches = en.findAll('input[role="switch"]')
    expect(enSwitches[0]?.attributes('aria-label')).toBe('Off')
    expect(enSwitches[1]?.attributes('aria-label')).toBe('On')
    en.unmount()
  })
})

describe('localized spinner labels', () => {
  it('defaults to common.loading with screen-reader text inside a provider', () => {
    // Spinner injects the provider directly so a button-only import stays small.
    // 加载器直接注入 Provider，避免仅按钮的包引入整份词表。
    const spinner = inLocale('zh-CN', h(YdSpinner))
    expect(spinner.get('[role="status"]').attributes('aria-label')).toBe('加载中…')
    expect(spinner.get('.sr-only').text()).toBe('加载中…')
    spinner.unmount()

    const english = inLocale('en-US', h(YdSpinner))
    expect(english.get('[role="status"]').attributes('aria-label')).toBe('Loading…')
    english.unmount()
  })

  it('stays silent when decorative', () => {
    const spinner = mount(YdSpinner, { props: { decorative: true } })
    expect(spinner.attributes('role')).toBeUndefined()
    expect(spinner.attributes('aria-hidden')).toBe('true')
    expect(spinner.text()).toBe('')
    spinner.unmount()
  })
})

describe('localized default placeholders', () => {
  it('uses input.placeholder for Vue inputs and textareas', () => {
    const zh = inLocale(
      'zh-CN',
      h('div', null, [
        h(YdInput, { modelValue: '' }),
        h(YdTextarea, { modelValue: '' }),
      ]),
    )
    expect(zh.get('input.yd-input').attributes('placeholder')).toBe('请输入')
    expect(zh.get('textarea.yd-textarea').attributes('placeholder')).toBe('请输入')
    zh.unmount()

    const en = inLocale(
      'en-US',
      h('div', null, [
        h(YdInput, { modelValue: '' }),
        h(YdTextarea, { modelValue: '' }),
      ]),
    )
    expect(en.get('input.yd-input').attributes('placeholder')).toBe('Enter a value')
    expect(en.get('textarea.yd-textarea').attributes('placeholder')).toBe('Enter a value')
    en.unmount()
  })
})