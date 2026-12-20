/*
 * Structural accessibility and keyboard regressions for the third-round React components.
 * 第三轮 React 组件的结构可访问性与键盘回归测试。
 *
 * jsdom has no layout or paint, so the shared helper disables contrast rules and only
 * blocking (serious/critical) violations fail a test.
 * jsdom 没有布局与绘制，共享辅助函数禁用对比度规则，仅阻断级违规导致失败。
 */
import { act, createElement, createRef, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { expectNoSeriousA11yViolations } from '../../../test/a11y'
import {
  YdMessage,
  YdTooltip,
  YdTransfer,
  YdUnauthorizedState,
  type YdMessageHandle,
  type YdTransferItem,
} from './dataExtra'
import { YdCheckboxGroup, YdDatePicker, YdTimePicker } from './formsExtra'
import {
  YdCommandPalette,
  YdMenuTree,
  YdNavMenu,
  YdWizard,
  type YdCommandItem,
  type YdNavItem,
  type YdTreeNode,
  type YdWizardStep,
} from './navigationExtra'
import { YdProvider } from './provider'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(element: ReactElement, locale = 'en-US'): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => {
    root.render(createElement(YdProvider, { persist: false, locale, children: element }))
  })
  return container
}

async function settle(delay = 30): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, delay))
  })
}

async function click(element: Element | null): Promise<void> {
  if (!element) throw new Error('click target not found')
  await act(async () => {
    ;(element as HTMLElement).click()
  })
  await settle()
}

async function press(element: Element | null, key: string): Promise<void> {
  if (!element) throw new Error('keyboard target not found')
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    // Let roving focus frames run inside the same act boundary. | 让漫游焦点帧在同一 act 边界内执行。
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
  })
  await settle()
}

function buttonByLabel(label: string): HTMLButtonElement | null {
  return (
    Array.from(document.querySelectorAll('button')).find(
      (button) => button.getAttribute('aria-label') === label,
    ) ?? null
  )
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// Forms | 表单
// ---------------------------------------------------------------------------

describe('YdDatePicker accessibility', () => {
  it('exposes a named combobox and a labelled calendar grid without blocking violations', async () => {
    const container = await mount(
      createElement(YdDatePicker, {
        defaultValue: '2024-03-15',
        ariaLabel: 'Start date',
        required: true,
      }),
    )
    const trigger = container.querySelector<HTMLElement>('[role="combobox"]')
    expect(trigger).not.toBeNull()
    expect(trigger?.getAttribute('aria-label')).toContain('Start date')
    expect(trigger?.getAttribute('aria-label')).toContain('2024-03-15')
    expect(trigger?.querySelector('button')).toBeNull()
    expect(trigger?.getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger?.getAttribute('aria-required')).toBe('true')
    await expectNoSeriousA11yViolations(document.body)

    trigger?.focus()
    await press(trigger, 'Enter')

    const grid = document.querySelector('[role="grid"]')
    expect(grid).not.toBeNull()
    expect(grid?.getAttribute('aria-label')).toContain('2024')
    expect(trigger?.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelectorAll('[role="gridcell"]')).toHaveLength(42)
    await expectNoSeriousA11yViolations(document.body)

    await press(document.activeElement, 'Escape')
    expect(document.querySelector('[role="grid"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('links an external label and keeps the clear control outside the combobox', async () => {
    await mount(
      createElement(
        'div',
        null,
        createElement('span', { id: 'date-label' }, 'Start date'),
        createElement(YdDatePicker, { defaultValue: '2024-03-15', ariaLabelledby: 'date-label' }),
      ),
    )

    const trigger = document.querySelector<HTMLElement>('[role="combobox"]')
    expect(trigger).not.toBeNull()
    const ids = (trigger?.getAttribute('aria-labelledby') ?? '').split(' ')
    expect(ids[0]).toBe('date-label')
    expect(document.getElementById(ids[1] ?? '')?.textContent).toBe('2024-03-15')
    expect(trigger?.getAttribute('aria-label')).toBeNull()

    const clear = buttonByLabel('Clear date')
    expect(clear).not.toBeNull()
    expect(trigger?.contains(clear)).toBe(false)
    await expectNoSeriousA11yViolations(document.body)

    await click(clear)
    expect(trigger?.textContent).toContain('Select a date')
  })
})

describe('YdTimePicker accessibility', () => {
  it('names its combobox and time columns, and closes with Escape', async () => {
    const container = await mount(
      createElement(YdTimePicker, { defaultValue: '09:30', withSeconds: false, ariaLabel: 'Start time' }),
    )
    const trigger = container.querySelector<HTMLElement>('[role="combobox"]')
    expect(trigger?.getAttribute('aria-label')).toContain('Start time')
    expect(trigger?.getAttribute('aria-label')).toContain('09:30')
    expect(trigger?.querySelector('button')).toBeNull()
    await expectNoSeriousA11yViolations(document.body)

    trigger?.focus()
    await press(trigger, 'Enter')

    const listboxes = Array.from(document.querySelectorAll<HTMLElement>('[role="listbox"]'))
    expect(listboxes.map((listbox) => listbox.getAttribute('aria-label'))).toEqual([
      'Hour',
      'Minute',
    ])
    expect(document.activeElement?.getAttribute('data-col')).toBe('hour')
    await expectNoSeriousA11yViolations(document.body)

    await press(document.activeElement, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-value')).toBe('10')
    await press(document.activeElement, 'Escape')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps the clear control outside the combobox and includes the visible time', async () => {
    await mount(
      createElement(
        'div',
        null,
        createElement('span', { id: 'time-label' }, 'Start time'),
        createElement(YdTimePicker, {
          defaultValue: '09:30',
          withSeconds: false,
          ariaLabelledby: 'time-label',
        }),
      ),
    )

    const trigger = document.querySelector<HTMLElement>('[role="combobox"]')
    expect(trigger?.querySelector('button')).toBeNull()
    const ids = (trigger?.getAttribute('aria-labelledby') ?? '').split(' ')
    expect(ids[0]).toBe('time-label')
    expect(document.getElementById(ids[1] ?? '')?.textContent).toBe('09:30')

    const clear = buttonByLabel('Clear')
    expect(clear).not.toBeNull()
    expect(trigger?.contains(clear)).toBe(false)
    await expectNoSeriousA11yViolations(document.body)

    await click(clear)
    expect(trigger?.textContent).toContain('Select a time')
  })
})

describe('YdCheckboxGroup accessibility', () => {
  it('names the group with a legend and conveys required state without unsupported ARIA', async () => {
    await mount(
      createElement(YdCheckboxGroup, {
        options: [
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta', description: 'Second option' },
        ],
        defaultValue: ['a'],
        label: 'Interests',
        required: true,
        invalid: true,
        error: 'Choose at least one',
        showSelectAll: true,
      }),
    )

    const fieldset = document.querySelector('fieldset')
    const legend = fieldset?.querySelector('legend')
    expect(legend?.textContent).toBe('Interests')
    expect(fieldset?.getAttribute('aria-labelledby')).toBeNull()
    expect(fieldset?.getAttribute('aria-invalid')).toBe('true')
    expect(fieldset?.getAttribute('aria-required')).toBeNull()
    expect(fieldset?.getAttribute('aria-describedby')).toContain('-required')
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Choose at least one')

    const group = document.querySelector('[role="group"]')
    expect(group?.getAttribute('aria-labelledby')).toBe(legend?.id)
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    expect(inputs.every((input) => input.type === 'checkbox')).toBe(true)
    expect(inputs.every((input) => input.getAttribute('aria-label') || input.closest('label'))).toBe(
      true,
    )
    // Native checkboxes keep Space activation and the regular focus order.
    // 原生复选框保留 Space 激活与常规焦点顺序。
    inputs[0]?.focus()
    expect(document.activeElement).toBe(inputs[0])
    await expectNoSeriousA11yViolations(document.body)
  })
})

// ---------------------------------------------------------------------------
// Navigation | 导航
// ---------------------------------------------------------------------------

const wizardSteps: YdWizardStep[] = [
  { key: 'account', title: 'Account' },
  { key: 'profile', title: 'Profile' },
  { key: 'done', title: 'Done' },
]

describe('YdWizard accessibility', () => {
  it('labels the step region and progress, and moves step focus with arrows', async () => {
    await mount(createElement(YdWizard, { steps: wizardSteps, linear: false }))

    expect(document.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(
      'Step 1 of 3',
    )
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe(
      '0% complete',
    )
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuemin')).toBe('0')
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuemax')).toBe('100')
    expect(document.querySelector('[data-yd-step="account"]')?.getAttribute('aria-current')).toBe(
      'step',
    )
    await expectNoSeriousA11yViolations(document.body)

    const first = document.querySelector<HTMLButtonElement>('[data-yd-step="account"]')
    first?.focus()
    await press(first, 'ArrowRight')
    expect(document.activeElement?.getAttribute('data-yd-step')).toBe('profile')
  })
})

const treeNodes: YdTreeNode[] = [
  {
    key: 'a',
    label: 'Alpha',
    children: [
      { key: 'a1', label: 'Alpha One' },
      { key: 'a2', label: 'Alpha Two' },
    ],
  },
  { key: 'b', label: 'Beta' },
]

describe('YdMenuTree accessibility', () => {
  it('exposes a named tree and keeps arrow expansion working', async () => {
    await mount(
      createElement(YdMenuTree, {
        nodes: treeNodes,
        checkable: true,
        searchable: true,
        defaultExpandedKeys: ['a'],
      }),
    )

    expect(document.querySelector('[role="tree"]')?.getAttribute('aria-label')).toBe('Tree menu')
    expect(document.querySelectorAll('[role="treeitem"]')).toHaveLength(4)
    expect(
      document.querySelector('[role="treeitem"]')?.getAttribute('aria-checked'),
    ).toBe('false')
    expect(document.querySelector<HTMLInputElement>('.yd-input')?.getAttribute('aria-label')).toBe(
      'Search nodes…',
    )
    await expectNoSeriousA11yViolations(document.body)

    const first = document.querySelector<HTMLElement>('[role="treeitem"]')
    first?.focus()
    await press(first, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('a1')
    await press(document.activeElement, 'ArrowLeft')
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('a')
  })
})

const navItems: YdNavItem[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'projects', label: 'Projects', children: [{ key: 'alpha', label: 'Alpha' }] },
]

describe('YdNavMenu accessibility', () => {
  it('names the navigation and supports roving arrow focus', async () => {
    await mount(createElement(YdNavMenu, { items: navItems, defaultExpandedKeys: ['projects'] }))

    const nav = document.querySelector('nav')
    expect(nav?.getAttribute('aria-label')).toBe('Main navigation')
    expect(document.querySelector('[data-yd-nav-key="projects"]')?.getAttribute('aria-expanded')).toBe(
      'true',
    )
    expect(document.querySelectorAll('[data-yd-nav-key][tabindex="0"]')).toHaveLength(1)
    await expectNoSeriousA11yViolations(document.body)

    const home = document.querySelector<HTMLElement>('[data-yd-nav-key="home"]')
    home?.focus()
    await press(home, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-yd-nav-key')).toBe('projects')

    await click(buttonByLabel('Collapse navigation'))
    expect(buttonByLabel('Expand navigation')).not.toBeNull()
    await expectNoSeriousA11yViolations(document.body)
  })

  it('exposes the horizontal submenu as a named menu inside the popover portal', async () => {
    const container = await mount(
      createElement(YdNavMenu, { items: navItems, orientation: 'horizontal' }),
    )
    const trigger = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Projects',
    )
    await click(trigger ?? null)

    const menu = document.querySelector('[role="menu"]')
    expect(menu).not.toBeNull()
    expect(menu?.getAttribute('aria-label')).toBe('Projects')
    expect(menu?.querySelector('[role="menuitem"]')?.textContent).toContain('Alpha')
    await expectNoSeriousA11yViolations(document.body)
  })
})

// ---------------------------------------------------------------------------
// Command palette | 命令面板
// ---------------------------------------------------------------------------

const commandItems: YdCommandItem[] = [
  { id: 'open', label: 'Open file', group: 'File', action: () => undefined },
  { id: 'save', label: 'Save file', group: 'File', action: () => undefined },
]

function PaletteHarness() {
  const [open, setOpen] = useState(false)
  return createElement(
    'div',
    null,
    createElement(
      'button',
      { id: 'palette-opener', type: 'button', onClick: () => setOpen(true) },
      'Open palette',
    ),
    createElement(YdCommandPalette, { open, onOpenChange: setOpen, items: commandItems }),
  )
}

function TooltipPaletteHarness() {
  const [open, setOpen] = useState(false)
  return createElement(
    'div',
    null,
    createElement(
      YdTooltip,
      {
        content: 'Opens commands',
        showDelay: 0,
        hideDelay: 0,
        children: createElement(
          'button',
          { id: 'palette-opener', type: 'button', onClick: () => setOpen(true) },
          'Open palette',
        ),
      },
    ),
    createElement(YdCommandPalette, { open, onOpenChange: setOpen, items: commandItems }),
  )
}

async function openPalette(): Promise<HTMLInputElement> {
  const opener = document.getElementById('palette-opener') as HTMLButtonElement
  opener.focus()
  await click(opener)
  const input = document.querySelector<HTMLInputElement>('.yd-command-input')
  if (!input) throw new Error('command input not found')
  return input
}

describe('YdCommandPalette accessibility', () => {
  it('keeps focus inside the portalled dialog and restores it on Escape', async () => {
    await mount(createElement(PaletteHarness))
    const input = await openPalette()

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-label')).toBe('Type a command or search…')
    expect(document.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Navigate')
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(2)
    await expectNoSeriousA11yViolations(document.body)

    // Tab and Shift+Tab stay inside the portal even though the panel lives outside the app root.
    // 面板位于应用根节点之外，但 Tab 与 Shift+Tab 仍应停留在传送门内。
    await press(input, 'Tab')
    expect(dialog?.contains(document.activeElement)).toBe(true)
    await press(document.activeElement, 'Tab')
    expect(dialog?.contains(document.activeElement)).toBe(true)
    await press(document.activeElement, 'Escape')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('palette-opener'))
  })

  it('keeps the focus trap intact while a tooltip portal is open', async () => {
    await mount(createElement(TooltipPaletteHarness))
    const opener = document.getElementById('palette-opener') as HTMLButtonElement
    act(() => opener.focus())
    await settle()
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull()

    await click(opener)
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.contains(document.activeElement)).toBe(true)

    await press(document.activeElement, 'Tab')
    expect(dialog?.contains(document.activeElement)).toBe(true)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('keeps the empty result state audit-clean', async () => {
    await mount(createElement(YdCommandPalette, { open: true, items: [], ariaLabel: 'Commands' }))
    await settle()

    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Commands')
    expect(document.querySelector('[role="status"]')?.textContent).toContain('No matching commands')
    await expectNoSeriousA11yViolations(document.body)
  })
})

// ---------------------------------------------------------------------------
// Data | 数据
// ---------------------------------------------------------------------------

const transferItems: YdTransferItem[] = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'delta', label: 'Delta', disabled: true },
]

describe('YdTransfer accessibility', () => {
  it('names both panes, lists and select-all controls, and labels move actions', async () => {
    const container = await mount(
      createElement(YdTransfer, { items: transferItems, value: ['beta'] }),
    )

    const sections = Array.from(container.querySelectorAll('section'))
    expect(sections).toHaveLength(2)
    for (const section of sections) {
      const heading = section.querySelector('h3')
      expect(heading?.id).toBeTruthy()
      expect(section.getAttribute('aria-labelledby')).toBe(heading?.id)
      const list = section.querySelector('[role="list"]')
      expect(list?.getAttribute('aria-labelledby')).toBe(heading?.id)
      expect(section.querySelectorAll('[role="listitem"]').length).toBeGreaterThan(0)
      expect(section.querySelector('input[type="checkbox"]')?.getAttribute('aria-label')).toMatch(
        /^Select all · (Available|Selected)$/,
      )
    }

    for (const label of ['Add', 'Add all', 'Remove', 'Remove all']) {
      expect(buttonByLabel(label)).not.toBeNull()
    }
    // Native controls keep keyboard activation and the select-all checkbox is reachable.
    // 原生控件保留键盘激活，全选复选框可被聚焦。
    const selectAll = sections[0]?.querySelector<HTMLInputElement>('input[type="checkbox"]')
    selectAll?.focus()
    expect(document.activeElement).toBe(selectAll)
    expect(buttonByLabel('Add')?.tagName).toBe('BUTTON')
    await expectNoSeriousA11yViolations(document.body)
  })

  it('keeps set metadata on virtual rows', async () => {
    const items = Array.from({ length: 500 }, (_, index) => ({
      value: `item-${index}`,
      label: `Item ${index}`,
    }))
    const container = await mount(createElement(YdTransfer, { items, value: [] }))

    const rows = Array.from(container.querySelectorAll<HTMLElement>('.yd-transfer-row'))
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(60)
    for (const row of rows) {
      expect(row.getAttribute('role')).toBe('listitem')
      expect(row.getAttribute('aria-setsize')).toBe('500')
      const posinset = Number(row.getAttribute('aria-posinset'))
      expect(posinset).toBeGreaterThanOrEqual(1)
      expect(posinset).toBeLessThanOrEqual(500)
    }
    await expectNoSeriousA11yViolations(document.body)
  })
})

// ---------------------------------------------------------------------------
// Feedback | 反馈
// ---------------------------------------------------------------------------

describe('YdTooltip accessibility', () => {
  it('assigns a unique description id per trigger and stays audit-clean', async () => {
    await mount(
      createElement(
        'div',
        null,
        createElement(
          YdTooltip,
          {
            content: 'Hint A',
            showDelay: 0,
            hideDelay: 0,
            children: createElement('button', { type: 'button' }, 'Alpha'),
          },
        ),
        createElement(
          YdTooltip,
          {
            content: 'Hint B',
            showDelay: 0,
            hideDelay: 0,
            children: createElement('button', { type: 'button' }, 'Beta'),
          },
        ),
      ),
    )
    const buttons = Array.from(document.querySelectorAll('button'))
    for (const button of buttons) {
      act(() => {
        button.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: null }))
      })
    }
    await settle()

    const tooltips = Array.from(document.querySelectorAll<HTMLElement>('[role="tooltip"]'))
    expect(tooltips).toHaveLength(2)
    expect(tooltips[0]?.id).toBeTruthy()
    expect(tooltips[1]?.id).toBeTruthy()
    expect(tooltips[0]?.id).not.toBe(tooltips[1]?.id)
    const hintA = tooltips.find((tooltip) => tooltip.textContent === 'Hint A')
    const hintB = tooltips.find((tooltip) => tooltip.textContent === 'Hint B')
    const alpha = buttons.find((button) => button.textContent === 'Alpha')
    const beta = buttons.find((button) => button.textContent === 'Beta')
    expect(alpha?.getAttribute('aria-describedby')).toBe(hintA?.id)
    expect(beta?.getAttribute('aria-describedby')).toBe(hintB?.id)
    await expectNoSeriousA11yViolations(document.body)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('hides on blur and never opens for a disabled trigger', async () => {
    await mount(
      createElement(
        'div',
        null,
        createElement(
          YdTooltip,
          {
            content: 'Focus hint',
            showDelay: 0,
            hideDelay: 0,
            children: createElement('button', { type: 'button' }, 'Focus me'),
          },
        ),
        createElement(
          YdTooltip,
          {
            content: 'Disabled hint',
            showDelay: 0,
            hideDelay: 0,
            children: createElement('button', { type: 'button', disabled: true }, 'Disabled me'),
          },
        ),
      ),
    )
    const focusButton = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === 'Focus me',
    )
    const disabledButton = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === 'Disabled me',
    )
    expect(disabledButton?.disabled).toBe(true)

    act(() => focusButton?.focus())
    await settle()
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull()
    act(() => focusButton?.blur())
    await settle()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    act(() => {
      disabledButton?.dispatchEvent(
        new MouseEvent('pointerover', { bubbles: true, relatedTarget: null }),
      )
    })
    await settle()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })
})

describe('YdUnauthorizedState accessibility', () => {
  it('announces the permission boundary and names its action', async () => {
    const container = await mount(
      createElement(YdUnauthorizedState, {
        actionLabel: 'Request access',
        onAction: () => undefined,
      }),
    )

    expect(container.querySelector('[role="status"]')).not.toBeNull()
    expect(container.textContent).toContain('Access denied')
    expect(container.textContent).toContain('Your account cannot view this content.')
    expect(container.querySelector('button')?.textContent).toBe('Request access')
    container.querySelector<HTMLButtonElement>('button')?.focus()
    expect(document.activeElement?.textContent).toBe('Request access')
    await expectNoSeriousA11yViolations(document.body)
  })

  it('keeps a custom action inside a named status surface', async () => {
    const container = await mount(
      createElement(YdUnauthorizedState, {
        title: 'Restricted',
        description: 'Ask an administrator.',
        action: createElement('a', { href: '/help' }, 'Open help'),
      }),
    )

    expect(container.querySelector('[role="status"]')?.textContent).toContain('Restricted')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/help')
    await expectNoSeriousA11yViolations(document.body)
  })
})

describe('YdMessage accessibility', () => {
  it('announces tone-aware messages in a polite live region with named dismiss buttons', async () => {
    const ref = createRef<YdMessageHandle>()
    await mount(createElement(YdMessage, { ref }))

    act(() => {
      ref.current?.success('Saved')
      ref.current?.error('Upload failed')
    })

    const region = document.querySelector('[data-yd-message="true"]')
    expect(region?.getAttribute('aria-live')).toBe('polite')
    expect(region?.getAttribute('aria-relevant')).toBe('additions')
    const messages = Array.from(document.querySelectorAll<HTMLElement>('.yd-toast'))
    expect(messages.map((message) => message.getAttribute('role'))).toEqual(['status', 'alert'])
    const dismiss = buttonByLabel('Dismiss notification')
    expect(dismiss).not.toBeNull()
    dismiss?.focus()
    expect(document.activeElement).toBe(dismiss)
    await expectNoSeriousA11yViolations(document.body)
  })
})