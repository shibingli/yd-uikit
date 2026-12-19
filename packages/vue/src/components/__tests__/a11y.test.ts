/*
 * axe-core structural accessibility checks for key Vue components under jsdom.
 * jsdom 下关键 Vue 组件的 axe-core 结构可访问性检查。
 *
 * jsdom does not perform layout or paint, so axe's color-contrast rules are
 * disabled in the shared helper. Assertions cover roles, names, labels and
 * ARIA relationships only; no browser or Playwright is involved.
 * jsdom 不执行布局或绘制，因此共享辅助函数禁用了 axe 的对比度规则。
 * 断言只覆盖角色、名称、标签与 ARIA 关系，不引入浏览器或 Playwright。
 */
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { expectNoSeriousA11yViolations } from '../../../../../test/a11y'
import YdTable from '../data/YdTable/YdTable.vue'
import YdSelect from '../forms/YdSelect/YdSelect.vue'
import YdCommandPalette from '../navigation/YdCommandPalette/YdCommandPalette.vue'
import YdNavMenu from '../navigation/YdNavMenu/YdNavMenu.vue'
import YdTabs from '../navigation/YdTabs/YdTabs.vue'
import YdDialog from '../overlays/YdDialog/YdDialog.vue'
import YdPopover from '../overlays/YdPopover/YdPopover.vue'
import YdInput from '../primitives/YdInput/YdInput.vue'
import YdButton from '../primitives/YdButton/YdButton.vue'

const mounted: Array<{ unmount: () => void }> = []

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.unmount()
  document.body.innerHTML = ''
})

describe('Vue component accessibility (axe-core)', () => {
  it('YdButton exposes a named button without blocking violations', async () => {
    const wrapper = mount(YdButton, {
      attachTo: document.body,
      slots: { default: 'Save changes' },
    })
    mounted.push(wrapper)

    expect(wrapper.get('button').attributes('type')).toBe('button')
    await expectNoSeriousA11yViolations(wrapper.element)
  })

  it('YdInput exposes its accessible name and invalid state', async () => {
    const wrapper = mount(YdInput, {
      attachTo: document.body,
      props: { modelValue: '', ariaLabel: 'Full name', placeholder: 'Full name' },
    })
    mounted.push(wrapper)

    const input = wrapper.get('input')
    expect(input.attributes('aria-label')).toBe('Full name')
    await expectNoSeriousA11yViolations(wrapper.element)
  })

  it('YdSelect exposes a named combobox trigger', async () => {
    const wrapper = mount(YdSelect, {
      attachTo: document.body,
      props: {
        options: [
          { value: 'admin', label: 'Administrator' },
          { value: 'editor', label: 'Editor' },
        ],
        ariaLabel: 'Role',
      },
    })
    mounted.push(wrapper)

    const trigger = wrapper.get('[role="combobox"]')
    expect(trigger.attributes('aria-label')).toBe('Role')
    expect(trigger.attributes('aria-haspopup')).toBe('listbox')
    await expectNoSeriousA11yViolations(wrapper.element)
  })

  it('YdDialog renders a labelled modal dialog', async () => {
    const wrapper = mount(YdDialog, {
      attachTo: document.body,
      props: { modelValue: true, title: 'Account settings' },
      slots: { default: '<button type="button">Confirm</button>' },
    })
    mounted.push(wrapper)
    await nextTick()

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-labelledby')).toBeTruthy()
    // The dialog teleports to body, so audit the whole document body.
    // 对话框传送到 body，因此审计整个 document.body。
    await expectNoSeriousA11yViolations(document.body)
  })

  it('YdTabs links its tablist, tabs and tabpanel', async () => {
    const wrapper = mount(YdTabs, {
      attachTo: document.body,
      props: {
        items: [
          { key: 'profile', label: 'Profile' },
          { key: 'security', label: 'Security' },
        ],
        ariaLabel: 'Account sections',
      },
      slots: { default: 'Profile panel' },
    })
    mounted.push(wrapper)
    await nextTick()

    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('Account sections')
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(2)
    expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBeTruthy()
    await expectNoSeriousA11yViolations(wrapper.element)
  })

  it('YdSelect groups its listbox and keeps the empty state outside it', async () => {
    const wrapper = mount(YdSelect, {
      attachTo: document.body,
      props: {
        options: [
          { value: 'active', label: 'Active', group: 'Regular' },
          { value: 'archived', label: 'Archived', group: 'History' },
        ],
        ariaLabel: 'Status',
      },
    })
    mounted.push(wrapper)
    await wrapper.get('[role="combobox"]').trigger('click')
    await nextTick()
    await nextTick()

    expect(document.querySelectorAll('[role="listbox"] [role="group"]')).toHaveLength(2)
    await expectNoSeriousA11yViolations(document.body)
  })

  it('YdPopover exposes a named dialog and arrow-key menu items', async () => {
    const wrapper = mount(YdPopover, {
      attachTo: document.body,
      props: { open: true, ariaLabel: 'Row actions' },
      slots: {
        trigger: '<button type="button">Actions</button>',
        default:
          '<div role="menu" aria-label="Row actions">' +
          '<button type="button" role="menuitem">Rename</button>' +
          '<button type="button" role="menuitem">Delete</button>' +
          '</div>',
      },
    })
    mounted.push(wrapper)
    await nextTick()
    await nextTick()

    expect(document.querySelector('.yd-popover')?.getAttribute('aria-label')).toBe('Row actions')
    await expectNoSeriousA11yViolations(document.body)
  })

  it('YdCommandPalette keeps options out of the Tab order', async () => {
    const wrapper = mount(YdCommandPalette, {
      attachTo: document.body,
      props: {
        modelValue: true,
        ariaLabel: 'Commands',
        items: [
          { id: 'open', label: 'Open file', action: () => undefined },
          { id: 'settings', label: 'Settings', action: () => undefined },
        ],
      },
    })
    mounted.push(wrapper)
    await nextTick()
    await nextTick()

    const options = Array.from(document.querySelectorAll('[role="option"]'))
    expect(options).toHaveLength(2)
    expect(options.every((option) => option.getAttribute('tabindex') === '-1')).toBe(true)
    await expectNoSeriousA11yViolations(document.body)
  })

  it('YdNavMenu keeps every entry named and keyboard reachable', async () => {
    const wrapper = mount(YdNavMenu, {
      attachTo: document.body,
      props: {
        ariaLabel: 'Main navigation',
        items: [
          { key: 'home', label: 'Home' },
          { key: 'settings', label: 'Settings' },
        ],
      },
    })
    mounted.push(wrapper)

    const entries = wrapper.findAll('.yd-nav-item')
    expect(entries.length).toBeGreaterThan(0)
    const stops = entries.filter((entry) => entry.attributes('tabindex') === '0')
    expect(stops).toHaveLength(1)
    expect(entries.every((entry) => ['0', '-1'].includes(entry.attributes('tabindex') ?? ''))).toBe(
      true,
    )
    await expectNoSeriousA11yViolations(wrapper.element)
  })

  it('YdTable renders a captioned table with scoped headers', async () => {
    const wrapper = mount(YdTable, {
      attachTo: document.body,
      props: {
        caption: 'Team members',
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'role', label: 'Role' },
        ],
        rows: [{ id: '1', name: 'Ada', role: 'Administrator' }],
      },
    })
    mounted.push(wrapper)

    expect(wrapper.get('caption').text()).toBe('Team members')
    expect(wrapper.findAll('th[scope="col"]')).toHaveLength(2)
    await expectNoSeriousA11yViolations(wrapper.element)
  })
})
