/*
 * Vue command palette ARIA ownership and empty-state regression tests.
 * Vue 命令面板 ARIA 归属与空态回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import YdCommandPalette from '../YdCommandPalette/YdCommandPalette.vue'

const items = [
  { id: 'open', label: 'Open file', group: 'File', action: () => undefined },
  { id: 'save', label: 'Save file', group: 'File', action: () => undefined },
  { id: 'settings', label: 'Settings', group: 'App', action: () => undefined },
]

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('YdCommandPalette keyboard semantics', () => {
  it('keeps options out of the Tab order and tracks aria-activedescendant', async () => {
    const wrapper = mount(YdCommandPalette, {
      props: { modelValue: true, items, ariaLabel: 'Commands' },
      attachTo: document.body,
    })
    await settle()

    const input = document.querySelector<HTMLInputElement>('.yd-command-input')
    const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
    expect(input).not.toBeNull()
    expect(options).toHaveLength(3)
    for (const option of options) expect(option.getAttribute('tabindex')).toBe('-1')
    expect(input?.getAttribute('aria-activedescendant')).toBe(options[0].id)

    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await settle()
    expect(input?.getAttribute('aria-activedescendant')).toBe(options[1].id)

    wrapper.unmount()
  })

  it('renders the empty state outside the listbox', async () => {
    const wrapper = mount(YdCommandPalette, {
      props: { modelValue: true, items: [], emptyText: 'Nothing here', ariaLabel: 'Commands' },
      attachTo: document.body,
    })
    await settle()

    const listbox = document.querySelector('[role="listbox"]')
    expect(listbox?.querySelector('[role="option"]')).toBeNull()
    expect(listbox?.textContent?.trim()).toBe('')
    expect(document.querySelector('[role="status"]')?.textContent?.trim()).toBe('Nothing here')

    wrapper.unmount()
  })
})