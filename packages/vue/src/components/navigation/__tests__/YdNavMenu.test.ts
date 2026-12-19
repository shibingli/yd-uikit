/*
 * Vue navigation menu roving tabindex, keyboard and submenu regression tests.
 * Vue 导航菜单漫游 tabindex、键盘与子菜单回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import type { YdNavItem } from '../../../types'
import YdNavMenu from '../YdNavMenu/YdNavMenu.vue'

const items: YdNavItem[] = [
  { key: 'home', label: 'Home' },
  {
    key: 'projects',
    label: 'Projects',
    children: [
      { key: 'alpha', label: 'Alpha' },
      { key: 'beta', label: 'Beta', disabled: true },
    ],
  },
  { key: 'help', label: 'Help', disabled: true },
  { key: 'settings', label: 'Settings' },
]

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
  await nextTick()
}

function navEntries(wrapper: ReturnType<typeof mount>): HTMLElement[] {
  return wrapper.findAll<HTMLElement>('.yd-nav-item').map((entry) => entry.element)
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('YdNavMenu roving tabindex', () => {
  it('keeps exactly one Tab stop inside the container and skips disabled entries', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items, ariaLabel: 'Main', defaultExpandedKeys: ['projects'] },
      attachTo: document.body,
    })
    await settle()

    const entries = navEntries(wrapper)
    const stops = entries.filter((entry) => entry.getAttribute('tabindex') === '0')
    expect(stops).toHaveLength(1)
    expect(stops[0]?.getAttribute('data-nav-key')).toBe('home')
    for (const entry of entries) {
      if (entry === stops[0]) continue
      expect(entry.getAttribute('tabindex')).toBe('-1')
    }
    expect(wrapper.get('[data-nav-key="help"]').attributes('tabindex')).toBe('-1')
    expect(wrapper.get('[data-nav-key="beta"]').attributes('tabindex')).toBe('-1')

    wrapper.unmount()
  })

  it('moves the single Tab stop with arrows, Home and End while skipping disabled rows', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items, ariaLabel: 'Main', collapsible: false },
      attachTo: document.body,
    })
    await settle()

    const nav = wrapper.get('nav')
    const home = wrapper.get<HTMLElement>('[data-nav-key="home"]')
    home.element.focus()

    await nav.trigger('keydown', { key: 'ArrowDown' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')
    expect(wrapper.get('[data-nav-key="projects"]').attributes('tabindex')).toBe('0')
    expect(wrapper.get('[data-nav-key="home"]').attributes('tabindex')).toBe('-1')

    // Collapsed children stay out of the roving window.
    await nav.trigger('keydown', { key: 'ArrowDown' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('settings')

    await nav.trigger('keydown', { key: 'End' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('settings')

    await nav.trigger('keydown', { key: 'Home' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('home')

    await nav.trigger('keydown', { key: 'ArrowUp' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('settings')

    wrapper.unmount()
  })

  it('activates entries with Enter and Space', async () => {
    const wrapper = mount(YdNavMenu, {
      props: {
        items: [
          { key: 'home', label: 'Home' },
          { key: 'docs', label: 'Docs', href: '#docs' },
        ],
        collapsible: false,
      },
      attachTo: document.body,
    })
    await settle()

    const nav = wrapper.get('nav')
    wrapper.get<HTMLElement>('[data-nav-key="home"]').element.focus()
    await nav.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('select')?.at(-1)?.[0]).toMatchObject({ key: 'home' })

    wrapper.get<HTMLElement>('[data-nav-key="docs"]').element.focus()
    await nav.trigger('keydown', { key: ' ' })
    expect(wrapper.emitted('select')?.at(-1)?.[0]).toMatchObject({ key: 'docs' })

    wrapper.unmount()
  })

  it('expands and collapses with ArrowRight/ArrowLeft and focuses the child', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items, collapsible: false, defaultExpandedKeys: [] },
      attachTo: document.body,
    })
    await settle()

    const nav = wrapper.get('nav')
    wrapper.get<HTMLElement>('[data-nav-key="projects"]').element.focus()

    await nav.trigger('keydown', { key: 'ArrowRight' })
    await settle()
    expect(wrapper.get('[data-nav-key="projects"]').attributes('aria-expanded')).toBe('true')
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')

    await nav.trigger('keydown', { key: 'ArrowRight' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('alpha')

    await nav.trigger('keydown', { key: 'ArrowLeft' })
    await settle()
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')

    await nav.trigger('keydown', { key: 'ArrowLeft' })
    await settle()
    expect(wrapper.get('[data-nav-key="projects"]').attributes('aria-expanded')).toBe('false')
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')

    wrapper.unmount()
  })

  it('returns focus to the parent and collapses the branch with Escape', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items, collapsible: false, defaultExpandedKeys: ['projects'] },
      attachTo: document.body,
    })
    await settle()

    const nav = wrapper.get('nav')
    wrapper.get<HTMLElement>('[data-nav-key="alpha"]').element.focus()
    await nav.trigger('keydown', { key: 'Escape' })
    await settle()

    expect(wrapper.get('[data-nav-key="projects"]').attributes('aria-expanded')).toBe('false')
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')
    expect(wrapper.find('[data-nav-key="alpha"]').exists()).toBe(false)

    wrapper.unmount()
  })

  it('falls back to the parent stop when a branch collapses under the focused child', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items, collapsible: false, defaultExpandedKeys: ['projects'] },
      attachTo: document.body,
    })
    await settle()

    wrapper.get<HTMLElement>('[data-nav-key="alpha"]').element.focus()
    await settle()
    expect(wrapper.get('[data-nav-key="alpha"]').attributes('tabindex')).toBe('0')

    await wrapper.get('[data-nav-key="projects"]').trigger('click')
    await settle()

    expect(wrapper.find('[data-nav-key="alpha"]').exists()).toBe(false)
    expect(wrapper.get('[data-nav-key="projects"]').attributes('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('exposes aria-current for links, buttons and submenu parents', async () => {
    const wrapper = mount(YdNavMenu, {
      props: {
        items: [
          { key: 'home', label: 'Home' },
          { key: 'projects', label: 'Projects', children: [{ key: 'alpha', label: 'Alpha' }] },
        ],
        activeKey: 'projects',
        collapsible: false,
        defaultExpandedKeys: ['projects'],
      },
      attachTo: document.body,
    })
    await settle()

    expect(wrapper.get('[data-nav-key="projects"]').attributes('aria-current')).toBe('page')
    expect(wrapper.get('[data-nav-key="home"]').attributes('aria-current')).toBeUndefined()

    wrapper.unmount()
  })
})

describe('YdNavMenu horizontal submenus', () => {
  const horizontalItems: YdNavItem[] = [
    { key: 'home', label: 'Home' },
    {
      key: 'projects',
      label: 'Projects',
      children: [
        { key: 'alpha', label: 'Alpha' },
        { key: 'beta', label: 'Beta' },
      ],
    },
    { key: 'settings', label: 'Settings' },
  ]

  it('moves across top-level entries with left and right arrows', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items: horizontalItems, orientation: 'horizontal' },
      attachTo: document.body,
    })
    await settle()

    const nav = wrapper.get('nav')
    wrapper.get<HTMLElement>('[data-nav-key="home"]').element.focus()
    await nav.trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')
    await nav.trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('settings')
    await nav.trigger('keydown', { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-nav-key')).toBe('projects')

    wrapper.unmount()
  })

  it('opens with ArrowDown, exposes aria-expanded and returns focus on Escape', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items: horizontalItems, orientation: 'horizontal' },
      attachTo: document.body,
    })
    await settle()

    const trigger = wrapper.get<HTMLElement>('[data-nav-key="projects"]')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    trigger.element.focus()
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await settle()

    expect(trigger.attributes('aria-expanded')).toBe('true')
    const panel = document.querySelector<HTMLElement>('.yd-popover')
    expect(panel).not.toBeNull()
    expect(panel?.textContent).toContain('Alpha')
    expect(panel?.contains(document.activeElement)).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()

    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)

    wrapper.unmount()
  })

  it('returns the roving stop to the trigger when the panel closes without focusing it', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items: horizontalItems, orientation: 'horizontal' },
      attachTo: document.body,
    })
    await settle()

    const trigger = wrapper.get<HTMLElement>('[data-nav-key="projects"]')
    trigger.element.focus()
    await trigger.trigger('click')
    await settle()

    expect(document.querySelector('.yd-popover')).not.toBeNull()
    expect(trigger.attributes('tabindex')).toBe('-1')

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await settle()

    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(trigger.attributes('tabindex')).toBe('0')

    wrapper.unmount()
  })

  it('does not double-toggle a submenu with Enter', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items: horizontalItems, orientation: 'horizontal' },
      attachTo: document.body,
    })
    await settle()

    const trigger = wrapper.get<HTMLElement>('[data-nav-key="projects"]')
    trigger.element.focus()
    await trigger.trigger('keydown', { key: 'Enter' })
    await settle()

    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(document.querySelector('.yd-popover')).not.toBeNull()

    wrapper.unmount()
  })

  it('closes an open submenu with a second Enter or Space and keeps focus on the trigger', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items: horizontalItems, orientation: 'horizontal' },
      attachTo: document.body,
    })
    await settle()

    const trigger = wrapper.get<HTMLElement>('[data-nav-key="projects"]')
    trigger.element.focus()
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await settle()
    expect(trigger.attributes('aria-expanded')).toBe('true')

    trigger.element.focus()
    await trigger.trigger('keydown', { key: 'Enter' })
    await settle()
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)

    // A closed trigger still opens normally after the close cycle.
    // 关闭循环之后，处于关闭状态的触发器仍能正常打开。
    await trigger.trigger('keydown', { key: ' ' })
    await settle()
    expect(trigger.attributes('aria-expanded')).toBe('true')

    trigger.element.focus()
    await trigger.trigger('keydown', { key: ' ' })
    await settle()
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)

    wrapper.unmount()
  })

  it('closes the panel and returns focus after choosing a submenu entry', async () => {
    const wrapper = mount(YdNavMenu, {
      props: { items: horizontalItems, orientation: 'horizontal' },
      attachTo: document.body,
    })
    await settle()

    const trigger = wrapper.get<HTMLElement>('[data-nav-key="projects"]')
    trigger.element.focus()
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await settle()

    const alpha = document.querySelector<HTMLElement>('[data-nav-key="alpha"]')
    expect(alpha).not.toBeNull()
    alpha?.click()
    await settle()

    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(wrapper.emitted('select')?.at(-1)?.[0]).toMatchObject({ key: 'alpha' })
    expect(document.activeElement).toBe(trigger.element)

    wrapper.unmount()
  })
})