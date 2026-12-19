/*
 * Regression tests for hiding the wizard step navigation.
 * 隐藏向导步骤导航的回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { YdWizardStep } from '../../../types'
import YdWizard from './YdWizard.vue'

const steps: YdWizardStep[] = [
  { key: 'basic', title: 'Basic' },
  { key: 'confirm', title: 'Confirm' },
]

describe('YdWizard navigation visibility', () => {
  it('renders step navigation by default', () => {
    const wrapper = mount(YdWizard, { props: { steps, modelValue: 0 } })
    expect(wrapper.find('nav').exists()).toBe(true)
  })

  it('hides step navigation when hideNav is enabled', () => {
    const wrapper = mount(YdWizard, {
      props: { steps, modelValue: 0, hideNav: true },
    })

    expect(wrapper.find('nav').exists()).toBe(false)
    expect(wrapper.text()).toContain('Basic')
  })

  it('names the progress bar and exposes its current range', async () => {
    const wrapper = mount(YdWizard, {
      props: { steps, modelValue: 0 },
    })

    const bar = wrapper.get('[role="progressbar"]')
    expect(bar.attributes('aria-label')).toBe('完成 0%')
    expect(bar.attributes('aria-valuenow')).toBe('0')
    expect(bar.attributes('aria-valuemin')).toBe('0')
    expect(bar.attributes('aria-valuemax')).toBe('100')

    await wrapper.setProps({ modelValue: 1 })
    expect(wrapper.get('[role="progressbar"]').attributes('aria-label')).toBe('完成 100%')
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('100')
  })
})