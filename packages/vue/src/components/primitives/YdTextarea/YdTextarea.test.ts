import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import type { YdControlSize } from '@yd-uikit/tokens'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdTextarea from './YdTextarea.vue'

function mountInProvider(size: YdControlSize) {
  return mount(YdConfigProvider, {
    props: { size, withToasts: false },
    slots: { default: () => h(YdTextarea, { placeholder: 'Notes' }) },
  })
}

describe('YdTextarea attribute forwarding', () => {
  it('sends aria attributes to the textarea and keeps class on the wrapper', () => {
    const wrapper = mount(YdTextarea, {
      props: { modelValue: 'Notes', ariaDescribedby: 'hint-id' },
      attrs: {
        'aria-labelledby': 'label-id',
        'aria-errormessage': 'error-id',
        class: 'custom-textarea-wrap',
      },
    })

    const textarea = wrapper.get('textarea')
    expect(textarea.attributes('aria-labelledby')).toBe('label-id')
    expect(textarea.attributes('aria-errormessage')).toBe('error-id')
    expect(textarea.attributes('aria-describedby')).toBe('hint-id')
    expect(textarea.classes()).not.toContain('custom-textarea-wrap')

    expect(wrapper.classes()).toContain('custom-textarea-wrap')
    expect(wrapper.attributes('aria-labelledby')).toBeUndefined()

    wrapper.unmount()
  })
})

describe('YdTextarea size', () => {
  it('renders an explicit size on the root wrapper and the textarea', () => {
    const wrapper = mount(YdTextarea, { props: { placeholder: 'Notes', size: 'lg' } })

    expect(wrapper.element.getAttribute('data-size')).toBe('lg')
    expect(wrapper.find('textarea.yd-textarea').attributes('data-size')).toBe('lg')

    wrapper.unmount()
  })

  it('inherits the provider size and lets an explicit size win', () => {
    const inherited = mountInProvider('sm')
    expect(inherited.find('textarea.yd-textarea').attributes('data-size')).toBe('sm')
    inherited.unmount()

    const overridden = mount(YdConfigProvider, {
      props: { size: 'sm', withToasts: false },
      slots: { default: () => h(YdTextarea, { placeholder: 'Notes', size: 'lg' }) },
    })
    expect(overridden.find('textarea.yd-textarea').attributes('data-size')).toBe('lg')
    expect(overridden.findComponent(YdTextarea).element.getAttribute('data-size')).toBe('lg')
    overridden.unmount()
  })

  it('resolves to md without a provider size', () => {
    const wrapper = mount(YdTextarea, { props: { placeholder: 'Notes' } })

    expect(wrapper.find('textarea.yd-textarea').attributes('data-size')).toBe('md')

    wrapper.unmount()
  })
})
