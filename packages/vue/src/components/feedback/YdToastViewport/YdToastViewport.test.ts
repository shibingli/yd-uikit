/*
 * Toast timer pause/resume and action button regression tests.
 * 轻提示计时暂停/恢复与操作按钮回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import YdToastViewport from './YdToastViewport.vue'
import {
  clearToasts,
  pauseToast,
  resumeToast,
  showToast,
  useToast,
} from '../useToast'

function mountViewport() {
  return mount(YdToastViewport, {
    global: { stubs: { teleport: true } },
  })
}

describe('toast hover pause', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearToasts()
  })

  afterEach(() => {
    clearToasts()
    vi.useRealTimers()
  })

  it('pauses dismissal while hovered and resumes afterwards', async () => {
    showToast({ message: 'Saved', duration: 1000 })
    const wrapper = mountViewport()
    const toast = wrapper.find('.yd-toast')

    await toast.trigger('mouseenter')
    vi.advanceTimersByTime(1500)
    await nextTick()
    expect(wrapper.find('.yd-toast').exists()).toBe(true)

    await toast.trigger('mouseleave')
    vi.advanceTimersByTime(999)
    await nextTick()
    expect(wrapper.find('.yd-toast').exists()).toBe(true)

    vi.advanceTimersByTime(1)
    await nextTick()
    expect(wrapper.find('.yd-toast').exists()).toBe(false)
  })

  it('stays paused until both hover and focus have left the toast', async () => {
    showToast({
      message: 'Saved',
      duration: 1000,
      action: { label: 'Undo', onClick: () => {} },
    })
    const wrapper = mountViewport()
    const toast = wrapper.find('.yd-toast')

    await toast.trigger('mouseenter')
    await toast.trigger('focusin')
    await toast.trigger('mouseleave')
    vi.advanceTimersByTime(1500)
    await nextTick()
    expect(wrapper.find('.yd-toast').exists()).toBe(true)

    await toast.trigger('focusout')
    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(wrapper.find('.yd-toast').exists()).toBe(false)
  })

  it('pauses dismissal while a toast action has keyboard focus', async () => {
    showToast({
      message: 'Saved',
      duration: 1000,
      action: { label: 'Undo', onClick: () => {} },
    })
    const wrapper = mountViewport()

    await wrapper.find('.yd-toast').trigger('focusin')
    vi.advanceTimersByTime(1500)
    await nextTick()
    expect(wrapper.find('.yd-toast').exists()).toBe(true)
  })

  it('restarts only the remaining time after pause and resume helpers', () => {
    const id = showToast({ message: 'Saved', duration: 1000 })
    vi.advanceTimersByTime(400)
    pauseToast(id)
    vi.advanceTimersByTime(2000)
    expect(useToast().toasts.value).toHaveLength(1)

    resumeToast(id)
    vi.advanceTimersByTime(599)
    expect(useToast().toasts.value).toHaveLength(1)

    vi.advanceTimersByTime(1)
    expect(useToast().toasts.value).toHaveLength(0)
  })
})

describe('toast action', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearToasts()
  })

  afterEach(() => {
    clearToasts()
    vi.useRealTimers()
  })

  it('renders an action button, runs it and dismisses the toast', async () => {
    const onClick = vi.fn()
    showToast({
      message: 'Message deleted',
      duration: 0,
      action: { label: 'Undo', onClick },
    })
    const wrapper = mountViewport()

    const action = wrapper.find('.yd-toast button.yd-btn')
    expect(action.exists()).toBe(true)
    expect(action.text()).toBe('Undo')

    await action.trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.yd-toast').exists()).toBe(false)
  })

  it('can keep the toast open after running the action', async () => {
    const onClick = vi.fn()
    showToast({
      message: 'Uploading',
      duration: 0,
      action: { label: 'Cancel', onClick, dismissOnClick: false },
    })
    const wrapper = mountViewport()

    await wrapper.find('.yd-toast button.yd-btn').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.yd-toast').exists()).toBe(true)
  })
})