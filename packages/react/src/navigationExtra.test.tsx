/*
 * React wizard, tree menu, navigation menu and command palette behaviour tests.
 * React 步骤向导、树形菜单、导航菜单与命令面板行为测试。
 */
import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdProvider } from './provider'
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

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(element: ReactElement, locale = 'zh-CN'): Promise<HTMLDivElement> {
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
  })
  await settle()
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function buttonByText(text: string): HTMLButtonElement | null {
  return (
    Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === text,
    ) ?? null
  )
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
})

// ---------------------------------------------------------------------------
// Wizard | 步骤向导
// ---------------------------------------------------------------------------

const wizardSteps: YdWizardStep[] = [
  { key: 'account', title: 'Account', description: 'Create the account' },
  { key: 'profile', title: 'Profile' },
  { key: 'done', title: 'Done' },
]

function WizardHarness({
  steps = wizardSteps,
  linear = true,
  onChange,
  onFinish,
}: {
  steps?: YdWizardStep[]
  linear?: boolean
  onChange?: (index: number) => void
  onFinish?: () => void
}) {
  const [current, setCurrent] = useState(0)
  return createElement(YdWizard, {
    steps,
    current,
    linear,
    onChange: (index: number) => {
      setCurrent(index)
      onChange?.(index)
    },
    onFinish,
  })
}

describe('YdWizard', () => {
  it('navigates steps, exposes progress and finishes', async () => {
    const onChange = vi.fn()
    const onFinish = vi.fn()
    await mount(createElement(WizardHarness, { onChange, onFinish }))

    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
    expect(document.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(
      '第 1 步，共 3 步',
    )
    expect(document.querySelector('[data-yd-step="account"]')?.getAttribute('aria-current')).toBe(
      'step',
    )
    expect((document.querySelector('[data-yd-step="done"]') as HTMLButtonElement).disabled).toBe(true)

    await click(buttonByText('下一步'))
    expect(onChange).toHaveBeenLastCalledWith(1)
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50')
    expect(document.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(
      '第 2 步，共 3 步',
    )

    await click(buttonByText('下一步'))
    expect(onChange).toHaveBeenLastCalledWith(2)
    expect(buttonByText('完成')).not.toBeNull()
    await click(buttonByText('完成'))
    expect(onFinish).toHaveBeenCalledTimes(1)

    await click(buttonByText('上一步'))
    expect(onChange).toHaveBeenLastCalledWith(1)
  })

  it('blocks Next when validation fails and announces the error', async () => {
    const onChange = vi.fn()
    const steps: YdWizardStep[] = [
      { key: 'account', title: 'Account', validate: async () => 'Password is missing' },
      { key: 'done', title: 'Done' },
    ]
    await mount(createElement(WizardHarness, { steps, onChange }))

    await click(buttonByText('下一步'))
    expect(onChange).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Password is missing')
  })

  it('skips optional steps but never enters disabled steps', async () => {
    const onChange = vi.fn()
    const steps: YdWizardStep[] = [
      { key: 'optional', title: 'Optional', optional: true },
      { key: 'locked', title: 'Locked', disabled: true },
      { key: 'done', title: 'Done' },
    ]
    await mount(createElement(WizardHarness, { steps, onChange }))

    expect((document.querySelector('[data-yd-step="locked"]') as HTMLButtonElement).disabled).toBe(true)
    await click(buttonByText('跳过'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('moves between enabled step buttons with arrow keys, Home and End', async () => {
    await mount(createElement(WizardHarness, { linear: false }))
    const first = document.querySelector<HTMLButtonElement>('[data-yd-step="account"]')
    first?.focus()

    await press(first, 'ArrowRight')
    expect(document.activeElement?.getAttribute('data-yd-step')).toBe('profile')
    await press(document.activeElement, 'End')
    expect(document.activeElement?.getAttribute('data-yd-step')).toBe('done')
    await press(document.activeElement, 'Home')
    expect(document.activeElement?.getAttribute('data-yd-step')).toBe('account')
  })

  it('localises default labels through useYdI18n', async () => {
    await mount(createElement(WizardHarness), 'en-US')
    expect(buttonByText('Next')).not.toBeNull()
    expect(buttonByText('Back')).not.toBeNull()
    expect(document.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(
      'Step 1 of 3',
    )
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe(
      '0% complete',
    )
  })
})

// ---------------------------------------------------------------------------
// Tree menu | 树形菜单
// ---------------------------------------------------------------------------

const treeNodes: YdTreeNode[] = [
  {
    key: 'a',
    label: 'Alpha',
    children: [
      { key: 'a1', label: 'Alpha One' },
      { key: 'a2', label: 'Alpha Two', children: [{ key: 'a2x', label: 'Alpha Two X' }] },
    ],
  },
  { key: 'b', label: 'Beta' },
]

function treeItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]'))
}

describe('YdMenuTree', () => {
  it('expands, collapses, selects and moves focus with the keyboard', async () => {
    const onSelect = vi.fn()
    await mount(createElement(YdMenuTree, { nodes: treeNodes, onSelect }))

    expect(treeItems()).toHaveLength(2)
    expect(treeItems()[0].getAttribute('aria-level')).toBe('1')
    expect(treeItems()[0].getAttribute('aria-expanded')).toBe('false')
    expect(treeItems()[0].getAttribute('tabindex')).toBe('0')
    expect(treeItems()[1].getAttribute('tabindex')).toBe('-1')

    treeItems()[0].focus()
    await press(document.activeElement, 'ArrowRight')
    expect(treeItems()[0].getAttribute('aria-expanded')).toBe('true')
    expect(treeItems()).toHaveLength(4)

    await press(document.activeElement, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('a1')
    await press(document.activeElement, 'ArrowLeft')
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('a')
    await press(document.activeElement, 'ArrowLeft')
    expect(treeItems()[0].getAttribute('aria-expanded')).toBe('false')
    expect(treeItems()).toHaveLength(2)

    await press(document.activeElement, 'End')
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('b')
    await press(document.activeElement, 'Enter')
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'b' }))
    expect(treeItems()[1].getAttribute('aria-selected')).toBe('true')
    expect(treeItems()[1].getAttribute('tabindex')).toBe('0')
  })

  it('cascades checks from parents to children and reports mixed parents', async () => {
    const onCheckedChange = vi.fn()
    await mount(
      createElement(YdMenuTree, {
        nodes: treeNodes,
        checkable: true,
        defaultExpandedKeys: ['a', 'a2'],
        onCheckedChange,
      }),
    )

    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('[data-tree-key] input[type="checkbox"]'),
    )
    expect(inputs).toHaveLength(5)
    await click(inputs[0])
    expect(onCheckedChange).toHaveBeenLastCalledWith(['a', 'a1', 'a2', 'a2x'])
    expect(treeItems()[0].getAttribute('aria-checked')).toBe('true')

    await click(
      document.querySelector<HTMLInputElement>('[data-tree-key="a1"] input[type="checkbox"]'),
    )
    expect(treeItems()[0].getAttribute('aria-checked')).toBe('mixed')
    expect(
      document.querySelector('[data-tree-key="a1"]')?.getAttribute('aria-checked'),
    ).toBe('false')
    expect(
      document.querySelector('[data-tree-key="a2"]')?.getAttribute('aria-checked'),
    ).toBe('true')
  })

  it('filters nodes while keeping matching ancestors visible and expanded', async () => {
    await mount(createElement(YdMenuTree, { nodes: treeNodes, searchable: true }))
    const input = document.querySelector<HTMLInputElement>('.yd-input')
    expect(input).not.toBeNull()
    await act(async () => {
      if (input) setInputValue(input, 'One')
    })
    await settle()

    expect(treeItems()).toHaveLength(2)
    const keys = treeItems().map((item) => item.getAttribute('data-tree-key'))
    expect(keys).toEqual(['a', 'a1'])
    expect(treeItems()[0].getAttribute('aria-expanded')).toBe('true')
    expect(document.body.textContent).not.toContain('Beta')

    await act(async () => {
      if (input) setInputValue(input, '')
    })
    await settle()
    expect(treeItems()).toHaveLength(2)
    expect(treeItems()[0].getAttribute('aria-expanded')).toBe('false')
  })

  it('renders the loading state', async () => {
    await mount(createElement(YdMenuTree, { nodes: [], loading: true }))
    expect(document.querySelector('[role="status"]')?.textContent).toContain('正在加载')
  })

  it('renders the empty state', async () => {
    await mount(createElement(YdMenuTree, { nodes: [] }))
    expect(document.querySelector('[role="status"]')?.textContent).toContain('暂无节点')
  })

  it('localises search and empty copy through useYdI18n', async () => {
    await mount(createElement(YdMenuTree, { nodes: [], searchable: true }), 'en-US')
    expect(
      document.querySelector<HTMLInputElement>('.yd-input')?.getAttribute('placeholder'),
    ).toBe('Search nodes…')
    expect(document.querySelector('[role="status"]')?.textContent).toContain('No nodes')
  })

  it('virtualizes large visible windows and keeps roving focus reachable', async () => {
    const nodes: YdTreeNode[] = Array.from({ length: 5000 }, (_, index) => ({
      key: `node-${index}`,
      label: `Node ${index}`,
    }))
    await mount(createElement(YdMenuTree, { nodes }))

    const rendered = treeItems()
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThan(100)

    await act(async () => rendered[0].focus())
    await press(document.activeElement, 'End')
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('node-4999')
    expect(treeItems().length).toBeLessThan(100)
  })

  it('cascades a parent toggle from the indexed state without rescanning rows', async () => {
    const children: YdTreeNode[] = Array.from({ length: 2000 }, (_, index) => ({
      key: `child-${index}`,
      label: `Child ${index}`,
    }))
    const nodes: YdTreeNode[] = [
      { key: 'root', label: 'Root', children },
      { key: 'other', label: 'Other' },
    ]
    const onCheckedChange = vi.fn()
    await mount(
      createElement(YdMenuTree, {
        nodes,
        checkable: true,
        defaultExpandedKeys: ['root'],
        onCheckedChange,
      }),
    )

    await click(
      document.querySelector<HTMLInputElement>('[data-tree-key="root"] input[type="checkbox"]'),
    )
    const checked = onCheckedChange.mock.calls.at(-1)?.[0] as string[]
    expect(checked).toHaveLength(2001)
    expect(checked).toContain('root')
    expect(checked).toContain('child-1999')
    expect(checked).not.toContain('other')
    expect(document.querySelector('[data-tree-key="root"]')?.getAttribute('aria-checked')).toBe(
      'true',
    )

    await click(
      document.querySelector<HTMLInputElement>('[data-tree-key="child-0"] input[type="checkbox"]'),
    )
    expect(document.querySelector('[data-tree-key="root"]')?.getAttribute('aria-checked')).toBe(
      'mixed',
    )
    expect(treeItems().length).toBeLessThan(150)
  })
})

// ---------------------------------------------------------------------------
// Navigation menu | 导航菜单
// ---------------------------------------------------------------------------

const navItems: YdNavItem[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'workspace', label: 'Workspace', kind: 'group' },
  {
    key: 'projects',
    label: 'Projects',
    children: [
      { key: 'alpha', label: 'Alpha' },
      { key: 'beta', label: 'Beta' },
    ],
  },
  { key: 'divider', label: '', kind: 'divider' },
  { key: 'settings', label: 'Settings', href: '#settings', badge: 3 },
]

describe('YdNavMenu', () => {
  it('renders groups and submenus with current and roving semantics', async () => {
    const onSelect = vi.fn()
    await mount(
      createElement(YdNavMenu, {
        items: navItems,
        activeKey: 'alpha',
        defaultExpandedKeys: ['projects'],
        onSelect,
      }),
    )

    expect(document.body.textContent).toContain('Workspace')
    const projects = document.querySelector<HTMLElement>('[data-yd-nav-key="projects"]')
    expect(projects?.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-yd-nav-key="alpha"]')?.getAttribute('aria-current')).toBe(
      'page',
    )
    expect(document.querySelectorAll('[data-yd-nav-key][tabindex="0"]')).toHaveLength(1)
    expect(document.querySelector('[data-yd-nav-key="home"]')?.getAttribute('tabindex')).toBe('0')

    const home = document.querySelector<HTMLElement>('[data-yd-nav-key="home"]')
    home?.focus()
    await press(home, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-yd-nav-key')).toBe('projects')
    await press(document.activeElement, 'End')
    expect(document.activeElement?.getAttribute('data-yd-nav-key')).toBe('settings')
    await press(document.activeElement, 'Home')
    expect(document.activeElement?.getAttribute('data-yd-nav-key')).toBe('home')

    await click(document.querySelector('[data-yd-nav-key="home"]'))
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'home' }))
  })

  it('toggles submenus and collapses the rail', async () => {
    await mount(
      createElement(YdNavMenu, {
        items: navItems,
        activeKey: 'alpha',
        defaultExpandedKeys: ['projects'],
      }),
    )

    await click(document.querySelector('[data-yd-nav-key="projects"]'))
    expect(document.querySelector('[data-yd-nav-key="projects"]')?.getAttribute('aria-expanded')).toBe(
      'false',
    )
    expect(document.querySelector('[data-yd-nav-key="alpha"]')).toBeNull()

    await click(buttonByLabel('收起导航'))
    expect(buttonByLabel('展开导航')).not.toBeNull()
    const projectsCollapsed = document.querySelector<HTMLElement>('[data-yd-nav-key="projects"]')
    expect(projectsCollapsed?.getAttribute('title')).toBe('Projects')
    expect(projectsCollapsed?.textContent?.trim()).toBe('')

    await click(projectsCollapsed)
    expect(buttonByLabel('收起导航')).not.toBeNull()
    expect(document.querySelector('[data-yd-nav-key="alpha"]')).not.toBeNull()
  })

  it('opens a horizontal submenu and closes it after selection', async () => {
    const onSelect = vi.fn()
    await mount(
      createElement(YdNavMenu, {
        items: navItems,
        orientation: 'horizontal',
        activeKey: 'settings',
        onSelect,
      }),
    )

    expect(document.querySelector('[data-yd-nav-key="settings"]')?.getAttribute('aria-current')).toBe(
      'page',
    )
    expect(document.querySelectorAll('[data-yd-nav-key][tabindex="0"]')).toHaveLength(1)

    await click(document.querySelector('[data-yd-nav-key="projects"]'))
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    const alpha = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (item) => item.textContent?.trim() === 'Alpha',
    )
    expect(alpha).not.toBeUndefined()

    await click(alpha ?? null)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'alpha' }))
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.querySelector('[data-yd-nav-key="projects"]')?.getAttribute('aria-expanded')).toBe(
      'false',
    )
  })

  it('localises the collapse control through useYdI18n', async () => {
    await mount(createElement(YdNavMenu, { items: navItems }), 'en-US')
    expect(buttonByLabel('Collapse navigation')).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Command palette | 命令面板
// ---------------------------------------------------------------------------

const openAction = vi.fn()
const saveAction = vi.fn()
const settingsAction = vi.fn()

const commandItems: YdCommandItem[] = [
  { id: 'open', label: 'Open file', group: 'File', description: 'Open a file', action: openAction },
  { id: 'save', label: 'Save file', group: 'File', action: saveAction },
  { id: 'settings', label: 'Settings', group: 'App', action: settingsAction },
]

function PaletteHarness({
  items = commandItems,
  closeOnSelect = true,
  onSelect,
}: {
  items?: YdCommandItem[]
  closeOnSelect?: boolean
  onSelect?: (item: YdCommandItem) => void
}) {
  const [open, setOpen] = useState(false)
  return createElement(
    'div',
    null,
    createElement(
      'button',
      { id: 'palette-opener', type: 'button', onClick: () => setOpen(true) },
      'Open palette',
    ),
    createElement(YdCommandPalette, {
      open,
      onOpenChange: setOpen,
      items,
      closeOnSelect,
      onSelect,
    }),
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

describe('YdCommandPalette', () => {
  it('exposes an active descendant listbox and executes the active command', async () => {
    const onSelect = vi.fn()
    vi.clearAllMocks()
    await mount(createElement(PaletteHarness, { onSelect }))
    const input = await openPalette()

    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(input)
    const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
    expect(options).toHaveLength(3)
    expect(options.every((option) => option.getAttribute('tabindex') === '-1')).toBe(true)
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id)

    await press(input, 'ArrowDown')
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1].id)
    await press(input, 'Enter')
    expect(saveAction).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'save' }))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('palette-opener'))
  })

  it('filters commands, groups results and renders the empty state outside the listbox', async () => {
    await mount(createElement(PaletteHarness))
    const input = await openPalette()

    expect(
      Array.from(document.querySelectorAll('.yd-menu-label')).map((label) => label.textContent),
    ).toEqual(['File', 'App'])

    await act(async () => {
      setInputValue(input, 'set')
    })
    await settle()
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(1)
    expect(document.querySelector('[role="option"]')?.textContent).toContain('Settings')

    await act(async () => {
      setInputValue(input, 'zzz')
    })
    await settle()
    const listbox = document.querySelector('[role="listbox"]')
    expect(listbox?.querySelector('[role="option"]')).toBeNull()
    expect(document.querySelector('[role="status"]')?.textContent).toContain('没有匹配的命令')
  })

  it('closes on Escape and returns focus to the opener', async () => {
    await mount(createElement(PaletteHarness))
    const input = await openPalette()
    await press(input, 'Escape')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('palette-opener'))
  })

  it('keeps the palette open when closeOnSelect is false', async () => {
    const onSelect = vi.fn()
    await mount(createElement(PaletteHarness, { closeOnSelect: false, onSelect }))
    const input = await openPalette()
    await press(input, 'Enter')
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'open' }))
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it('skips disabled commands', async () => {
    const onSelect = vi.fn()
    const disabledAction = vi.fn()
    const items: YdCommandItem[] = [
      { id: 'blocked', label: 'Blocked', disabled: true, action: disabledAction },
    ]
    await mount(createElement(PaletteHarness, { items, onSelect }))
    const input = await openPalette()
    await press(input, 'Enter')
    expect(disabledAction).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it('localises placeholder and empty copy through useYdI18n', async () => {
    await mount(createElement(PaletteHarness, { items: [] }), 'en-US')
    const input = await openPalette()
    expect(input.getAttribute('placeholder')).toBe('Type a command or search…')
    expect(document.querySelector('[role="status"]')?.textContent).toContain('No matching commands')
  })
})