/*
 * Regression tests for structured inline errors.
 * 结构化行内错误回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import YdAlert from './YdAlert.vue'

describe('YdAlert structured error details', () => {
  it('renders an error code and request id separately from the description', () => {
    const wrapper = mount(YdAlert, {
      props: {
        tone: 'danger',
        title: 'Load failed',
        code: 'E5001',
        requestId: 'req-42',
      },
      slots: { default: 'Try again later.' },
    })

    expect(wrapper.text()).toContain('E5001')
    expect(wrapper.text()).toMatch(/请求 ID：req-42|Request ID: req-42/)
    expect(wrapper.find('.yd-alert').attributes('role')).toBe('alert')
  })

  it('omits the detail line when no code or request id is provided', () => {
    const wrapper = mount(YdAlert, {
      props: { tone: 'danger', title: 'Load failed' },
      slots: { default: 'Try again later.' },
    })

    expect(wrapper.find('.yd-numeric').exists()).toBe(false)
  })
})