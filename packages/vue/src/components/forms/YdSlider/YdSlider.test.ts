import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import type { YdControlSize } from '@yd-uikit/tokens'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdSlider from './YdSlider.vue'

function mountInProvider(size: YdControlSize) {
  return mount(YdConfigProvider, {
    props: { size, withToasts: false },
    slots: { default: () => h(YdSlider, { label: 'Volume' }) },
  })
}

describe('YdSlider size', () => {
  it('renders an explicit size on the root field and the range input', () => {
    const wrapper = mount(YdSlider, { props: { label: 'Volume', size: 'sm' } })

    expect(wrapper.find('.yd-field').attributes('data-size')).toBe('sm')
    expect(wrapper.find('input.yd-slider').attributes('data-size')).toBe('sm')

    wrapper.unmount()
  })

  it('inherits the provider size and lets an explicit size win', () => {
    const inherited = mountInProvider('lg')
    expect(inherited.find('input.yd-slider').attributes('data-size')).toBe('lg')
    inherited.unmount()

    const overridden = mount(YdConfigProvider, {
      props: { size: 'lg', withToasts: false },
      slots: { default: () => h(YdSlider, { label: 'Volume', size: 'sm' }) },
    })
    expect(overridden.find('input.yd-slider').attributes('data-size')).toBe('sm')
    expect(overridden.find('.yd-field').attributes('data-size')).toBe('sm')
    overridden.unmount()
  })

  it('resolves to md without a provider size', () => {
    const wrapper = mount(YdSlider, { props: { label: 'Volume' } })

    expect(wrapper.find('input.yd-slider').attributes('data-size')).toBe('md')

    wrapper.unmount()
  })
})
