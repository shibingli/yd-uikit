/*
 * Vue provider i18n defaults, document language sync and dynamic dictionary updates.
 * Vue Provider 的 i18n 默认值、文档语言同步与动态词表更新。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick, onMounted, type PropType } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { useYdConfig, useYdControlSize, useYdI18n, useYdTheme } from '../../../config'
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

const NestedConfigProbe = defineComponent({
  props: {
    onMount: { type: Function as PropType<() => void>, required: true },
  },
  setup(props) {
    const config = useYdConfig()
    const { locale } = useYdI18n()
    const { mode, density } = useYdTheme()
    const size = useYdControlSize()
    onMounted(() => {
      props.onMount()
    })
    return () =>
      h('div', null, [
        h('span', { id: 'nested-size' }, size.value),
        h('span', { id: 'nested-teleport' }, String(config.teleportTo.value ?? '')),
        h('span', { id: 'nested-locale' }, locale.value),
        h('span', { id: 'nested-mode' }, mode.value),
        h('span', { id: 'nested-density' }, density.value),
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

describe('YdConfigProvider hydration', () => {
  it('server-renders zh-CN defaults and adopts persisted en-US after hydration without warnings', async () => {
    localStorage.setItem('yd-uikit:locale', 'en-US')
    const App = defineComponent({
      setup() {
        return () => h(YdConfigProvider, { withToasts: false }, { default: () => h(LocaleProbe) })
      },
    })
    const html = await renderToString(createSSRApp(App))
    expect(html).toContain('保存')
    expect(html).toContain('zh-CN')
    expect(html).not.toContain('Save')

    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)
    const messages: string[] = []
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      messages.push(args.map((arg) => String(arg)).join(' '))
    })
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      messages.push(args.map((arg) => String(arg)).join(' '))
    })

    const app = createSSRApp(App)
    app.mount(container)
    await nextTick()
    await nextTick()

    expect(messages.filter((message) => /hydrat/i.test(message))).toEqual([])
    expect(container.querySelector('#save')?.textContent).toBe('Save')
    expect(container.querySelector('#locale')?.textContent).toBe('en-US')
    expect(document.documentElement.lang).toBe('en-US')

    app.unmount()
    container.remove()
  })

  it('keeps explicit locale and themeMode props ahead of persisted values', async () => {
    localStorage.setItem('yd-uikit:locale', 'en-US')
    localStorage.setItem('yd-uikit:theme', 'dark')
    const wrapper = provider({ locale: 'zh-CN', themeMode: 'light', persist: true })
    await nextTick()

    expect(wrapper.get('#save').text()).toBe('保存')
    expect(document.documentElement.dataset.theme).toBe('light')
    wrapper.unmount()
  })
})

describe('YdConfigProvider config propagation', () => {
  it('updates nested consumers without remounting', async () => {
    let mounts = 0
    const wrapper = mount(YdConfigProvider, {
      props: {
        persist: false,
        withToasts: false,
        size: 'md',
        teleportTo: '#first',
        locale: 'zh-CN',
        themeMode: 'light',
        density: 'comfortable',
      },
      slots: {
        default: () =>
          h('div', null, [
            h('section', null, [
              h(NestedConfigProbe, {
                onMount: () => {
                  mounts += 1
                },
              }),
            ]),
          ]),
      },
    })
    await nextTick()
    expect(wrapper.get('#nested-size').text()).toBe('md')
    expect(wrapper.get('#nested-teleport').text()).toBe('#first')
    expect(wrapper.get('#nested-locale').text()).toBe('zh-CN')
    expect(wrapper.get('#nested-mode').text()).toBe('light')
    expect(wrapper.get('#nested-density').text()).toBe('comfortable')

    await wrapper.setProps({
      size: 'sm',
      teleportTo: '#second',
      locale: 'en-US',
      themeMode: 'dark',
      density: 'compact',
    })
    await nextTick()
    expect(wrapper.get('#nested-size').text()).toBe('sm')
    expect(wrapper.get('#nested-teleport').text()).toBe('#second')
    expect(wrapper.get('#nested-locale').text()).toBe('en-US')
    expect(wrapper.get('#nested-mode').text()).toBe('dark')
    expect(wrapper.get('#nested-density').text()).toBe('compact')
    expect(mounts).toBe(1)

    wrapper.unmount()
  })
})