/*
 * Keyboard-accessibility regressions for the log scroll surface.
 * 日志滚动区域键盘可访问性回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { YdLogEntry } from '../../../types'
import YdLogViewer from './YdLogViewer.vue'

const entries: YdLogEntry[] = [
  { id: '1', timestamp: 1_700_000_000_000, level: 'info', message: 'boot' },
  { id: '2', timestamp: 1_700_000_000_001, level: 'warn', message: 'slow request' },
]

describe('YdLogViewer keyboard accessibility', () => {
  it('makes the scrollable log body focusable and named as a log region', () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries, height: '200px' },
      attachTo: document.body,
    })

    const body = wrapper.get('.yd-log-body')
    expect(body.attributes('tabindex')).toBe('0')
    expect(body.attributes('role')).toBe('log')
    expect(body.attributes('aria-label')).toBe('日志输出')

    // The focusable element is the scroll container itself, so native key scrolling stays intact.
    // 可聚焦元素就是滚动容器本身，原生键盘滚动得以保留。
    const element = body.element as HTMLElement
    element.focus()
    expect(document.activeElement).toBe(element)
    wrapper.unmount()
  })

  it('keeps a custom accessible name on the focusable scroll region', () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries, ariaLabel: 'Build output' },
    })

    expect(wrapper.get('.yd-log-body').attributes('aria-label')).toBe('Build output')
    wrapper.unmount()
  })
})