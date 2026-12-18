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
})