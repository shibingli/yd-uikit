import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdCheckbox from './YdCheckbox.vue'

describe('YdCheckbox size', () => {
  it('renders an explicit size on the root label', () => {
    const wrapper = mount(YdCheckbox, { props: { label: 'Option', size: 'sm' } })

    expect(wrapper.find('label.yd-check').attributes('data-size')).toBe('sm')

    wrapper.unmount()
  })

  it('inherits the provider size and lets an explicit size win', () => {
    const inherited = mount(YdConfigProvider, {
      props: { size: 'lg', withToasts: false },
      slots: { default: () => h(YdCheckbox, { label: 'Option' }) },
    })
    expect(inherited.find('label.yd-check').attributes('data-size')).toBe('lg')
    inherited.unmount()

    const overridden = mount(YdConfigProvider, {
      props: { size: 'lg', withToasts: false },
      slots: { default: () => h(YdCheckbox, { label: 'Option', size: 'sm' }) },
    })
    expect(overridden.find('label.yd-check').attributes('data-size')).toBe('sm')
    overridden.unmount()
  })

  it('resolves to md without a provider size', () => {
    const wrapper = mount(YdCheckbox, { props: { label: 'Option' } })

    expect(wrapper.find('label.yd-check').attributes('data-size')).toBe('md')

    wrapper.unmount()
  })
})
