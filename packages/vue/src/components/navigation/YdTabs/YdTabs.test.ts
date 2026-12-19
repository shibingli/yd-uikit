/*
 * Regression tests for controlled empty selection and optional tab panels.
 * 受控空选择与可选面板回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import YdTabs from './YdTabs.vue'

const items = [
  { key: 'overview', label: 'Overview' },
  { key: 'activity', label: 'Activity' },
]

describe('YdTabs controlled selection', () => {
  it('keeps an empty value empty when autoSelect is disabled', () => {
    const wrapper = mount(YdTabs, {
      props: { items, modelValue: '', autoSelect: false },
    })

    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs).toHaveLength(2)
    expect(tabs.every((tab) => tab.attributes('aria-selected') === 'false')).toBe(true)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('keeps the first enabled tab keyboard reachable without selecting it', () => {
    const wrapper = mount(YdTabs, {
      props: { items, modelValue: '', autoSelect: false },
    })

    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs[0].attributes('tabindex')).toBe('0')
    expect(tabs[1].attributes('tabindex')).toBe('-1')
  })

  it('does not render a tabpanel when panel rendering is disabled', () => {
    const wrapper = mount(YdTabs, {
      props: { items, modelValue: 'activity', panel: false },
    })

    expect(wrapper.find('[role="tabpanel"]').exists()).toBe(false)
    expect(wrapper.findAll('[role="tab"]')[1].attributes('aria-controls')).toBeUndefined()
  })

  it('keeps close controls keyboard reachable and supports Delete', async () => {
    const wrapper = mount(YdTabs, {
      props: {
        items: [
          { key: 'overview', label: 'Overview', closable: true },
          { key: 'activity', label: 'Activity' },
        ],
        modelValue: 'overview',
      },
    })

    const close = wrapper.get('[role="tab"] button')
    expect(close.attributes('tabindex')).toBeUndefined()
    expect(close.attributes('aria-label')).toBeTruthy()

    await wrapper.get('[role="tab"]').trigger('keydown', { key: 'Delete' })
    expect(wrapper.emitted('close')?.at(-1)).toEqual(['overview'])

    await wrapper.get('[role="tab"]').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('change')?.at(-1)).toEqual(['overview'])
  })

  it('still auto-selects the first enabled tab by default', () => {
    const wrapper = mount(YdTabs, {
      props: { items, modelValue: '' },
    })

    expect(wrapper.findAll('[role="tab"]')[0].attributes('aria-selected')).toBe('true')
    expect(wrapper.find('[role="tabpanel"]').exists()).toBe(true)
  })
})