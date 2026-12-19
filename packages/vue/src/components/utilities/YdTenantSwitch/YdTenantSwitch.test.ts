/*
 * Accessible-name regressions for the tenant switcher trigger.
 * 租户切换器触发按钮的可访问名称回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import type { YdTenant } from '../../../types'
import YdTenantSwitch from './YdTenantSwitch.vue'

const tenants: YdTenant[] = [
  { value: 'acme', label: 'Acme Corp' },
  { value: 'globex', label: 'Globex' },
]

function inLocale(locale: string, child: ReturnType<typeof h>) {
  return mount(YdConfigProvider, {
    props: { persist: false, withToasts: false, locale },
    slots: { default: () => child },
  })
}

describe('YdTenantSwitch accessible name', () => {
  it('includes the visible tenant name in the trigger label', () => {
    const wrapper = inLocale(
      'zh-CN',
      h(YdTenantSwitch, { tenants, modelValue: 'acme' }),
    )

    const trigger = wrapper.get('.yd-select-trigger')
    expect(trigger.text()).toContain('Acme Corp')
    expect(trigger.attributes('aria-label')).toBe('切换租户，Acme Corp')
    wrapper.unmount()
  })

  it('keeps a custom label while still naming the visible tenant', () => {
    const wrapper = inLocale(
      'en-US',
      h(YdTenantSwitch, { tenants, modelValue: 'globex', ariaLabel: 'Workspace' }),
    )

    expect(wrapper.get('.yd-select-trigger').attributes('aria-label')).toBe('Workspace, Globex')
    wrapper.unmount()
  })

  it('never duplicates the visible name or appends one when no tenant is selected', () => {
    const unselected = inLocale('en-US', h(YdTenantSwitch, { tenants }))
    expect(unselected.get('.yd-select-trigger').attributes('aria-label')).toBe('Switch tenant')
    unselected.unmount()

    const selected = inLocale(
      'en-US',
      h(YdTenantSwitch, { tenants, modelValue: 'acme', ariaLabel: 'Acme Corp switcher' }),
    )
    expect(selected.get('.yd-select-trigger').attributes('aria-label')).toBe('Acme Corp switcher')
    selected.unmount()
  })
})