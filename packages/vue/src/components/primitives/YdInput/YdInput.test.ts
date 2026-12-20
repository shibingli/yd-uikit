/*
 * Vue input attribute forwarding and keyboard action regression tests.
 * Vue 输入框属性透传与键盘操作回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h, nextTick } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdButton from '../YdButton/YdButton.vue'
import YdInput from './YdInput.vue'

describe('YdInput attribute forwarding', () => {
  it('sends aria attributes to the native input and keeps class/style on the shell', () => {
    const wrapper = mount(YdInput, {
      props: { modelValue: 'Ada', ariaDescribedby: 'hint-id' },
      attrs: {
        'aria-labelledby': 'label-id',
        'aria-errormessage': 'error-id',
        class: 'custom-shell',
      },
    })

    const input = wrapper.get('input')
    expect(input.attributes('aria-labelledby')).toBe('label-id')
    expect(input.attributes('aria-errormessage')).toBe('error-id')
    expect(input.attributes('aria-describedby')).toBe('hint-id')
    expect(input.classes()).not.toContain('custom-shell')

    const shell = wrapper.get('.yd-input-shell')
    expect(shell.classes()).toContain('custom-shell')
    expect(shell.attributes('aria-labelledby')).toBeUndefined()

    wrapper.unmount()
  })
})

describe('YdInput keyboard actions', () => {
  it('makes clear and password controls tabbable instead of pointer-only', async () => {
    const wrapper = mount(YdInput, {
      props: {
        modelValue: 'secret',
        type: 'password',
        clearable: true,
        showPasswordToggle: true,
      },
    })

    const clear = wrapper.get('button[aria-keyshortcuts="Escape"]')
    expect(clear.attributes('tabindex')).toBeUndefined()
    await clear.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
    expect(wrapper.emitted('clear')).toHaveLength(1)

    const toggle = wrapper.get('button[aria-pressed]')
    expect(toggle.attributes('tabindex')).toBeUndefined()
    expect(toggle.attributes('aria-pressed')).toBe('false')
    expect(wrapper.get('input').attributes('type')).toBe('password')

    await toggle.trigger('click')
    expect(wrapper.get('input').attributes('type')).toBe('text')
    expect(toggle.attributes('aria-pressed')).toBe('true')

    wrapper.unmount()
  })

  it('clears on Escape while a clear action is available', async () => {
    const wrapper = mount(YdInput, {
      props: { modelValue: 'Ada', clearable: true },
    })

    await wrapper.get('input').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('clear')).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])

    wrapper.unmount()
  })
})

describe('control size propagation', () => {
  it('inherits the provider size while explicit sizes win for input and button', async () => {
    const wrapper = mount(YdConfigProvider, {
      props: { size: 'xl', persist: false, withToasts: false },
      slots: {
        default: () =>
          h('div', null, [
            h(YdInput, { modelValue: '', ariaLabel: 'name' }),
            h(YdInput, { modelValue: '', size: 'sm', ariaLabel: 'small name' }),
            h(YdButton, null, { default: () => 'Save' }),
            h(YdButton, { size: 'sm' }, { default: () => 'Small' }),
          ]),
      },
    })
    await nextTick()

    const shells = wrapper.findAll('.yd-input-shell')
    expect(shells[0].attributes('data-size')).toBe('xl')
    expect(shells[1].attributes('data-size')).toBe('sm')
    const buttons = wrapper.findAll('button.yd-btn')
    expect(buttons[0].attributes('data-size')).toBe('xl')
    expect(buttons[1].attributes('data-size')).toBe('sm')

    wrapper.unmount()
  })

  it('keeps the default data-size output stable without a provider', () => {
    const input = mount(YdInput, { props: { modelValue: '', ariaLabel: 'name' } })
    const button = mount(YdButton, { slots: { default: () => 'Default' } })
    expect(input.get('.yd-input-shell').attributes('data-size')).toBeUndefined()
    expect(button.get('button.yd-btn').attributes('data-size')).toBe('md')

    input.unmount()
    button.unmount()
  })
})