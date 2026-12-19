import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdRadioGroup from './YdRadioGroup.vue'

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
]

describe('YdRadioGroup size', () => {
  it('renders an explicit size on the root fieldset', () => {
    const wrapper = mount(YdRadioGroup, { props: { options, size: 'lg' } })

    expect(wrapper.find('fieldset').attributes('data-size')).toBe('lg')
    expect(wrapper.findAll('label.yd-check')).toHaveLength(2)

    wrapper.unmount()
  })

  it('inherits the provider size and lets an explicit size win', () => {
    const inherited = mount(YdConfigProvider, {
      props: { size: 'sm', withToasts: false },
      slots: { default: () => h(YdRadioGroup, { options }) },
    })
    expect(inherited.find('fieldset').attributes('data-size')).toBe('sm')
    inherited.unmount()

    const overridden = mount(YdConfigProvider, {
      props: { size: 'sm', withToasts: false },
      slots: { default: () => h(YdRadioGroup, { options, size: 'lg' }) },
    })
    expect(overridden.find('fieldset').attributes('data-size')).toBe('lg')
    overridden.unmount()
  })

  it('resolves to md without a provider size', () => {
    const wrapper = mount(YdRadioGroup, { props: { options } })

    expect(wrapper.find('fieldset').attributes('data-size')).toBe('md')

    wrapper.unmount()
  })
})
