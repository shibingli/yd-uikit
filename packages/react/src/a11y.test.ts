/*
 * axe-core structural accessibility checks for key React components under jsdom.
 * jsdom 下关键 React 组件的 axe-core 结构可访问性检查。
 *
 * jsdom does not perform layout or paint, so axe's color-contrast rules are
 * disabled in the shared helper. Assertions cover roles, names, labels and
 * ARIA relationships only; no browser or Playwright is involved.
 * jsdom 不执行布局或绘制，因此共享辅助函数禁用了 axe 的对比度规则。
 * 断言只覆盖角色、名称、标签与 ARIA 关系，不引入浏览器或 Playwright。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { expectNoSeriousA11yViolations } from '../../../test/a11y'
import { YdTenantSwitch } from './controls'
import { YdPagination, YdTable, YdTabs, YdVirtualPagination } from './data'
import { YdLogViewer } from './log'
import { YdDialog } from './overlays'
import { YdButton, YdFormField, YdInput, YdSelect } from './primitives'
import { YdProvider } from './provider'
import type { YdLogEntry, YdTenant } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return container
}

async function mountLocalized(
  element: ReactElement,
  locale = 'en-US',
): Promise<HTMLDivElement> {
  return mount(
    createElement(YdProvider, { persist: false, withToasts: false, locale, children: element }),
  )
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

describe('React component accessibility (axe-core)', () => {
  it('YdButton exposes a named button without blocking violations', async () => {
    const container = await mount(createElement(YdButton, null, 'Save changes'))

    expect(container.querySelector('button')?.getAttribute('type')).toBe('button')
    await expectNoSeriousA11yViolations(container)
  })

  it('YdInput exposes its accessible name', async () => {
    const container = await mount(
      createElement(YdInput, {
        value: '',
        onChange: () => undefined,
        ariaLabel: 'Full name',
        placeholder: 'Full name',
      }),
    )

    const input = container.querySelector('input')
    expect(input?.getAttribute('aria-label')).toBe('Full name')
    await expectNoSeriousA11yViolations(container)
  })

  it('YdSelect exposes a named combobox trigger', async () => {
    const container = await mount(
      createElement(YdSelect, {
        options: [
          { value: 'admin', label: 'Administrator' },
          { value: 'editor', label: 'Editor' },
        ],
        ariaLabel: 'Role',
      }),
    )

    const trigger = container.querySelector('[role="combobox"]')
    expect(trigger?.getAttribute('aria-label')).toBe('Role')
    expect(trigger?.getAttribute('aria-haspopup')).toBe('listbox')
    await expectNoSeriousA11yViolations(container)
  })

  it('YdFormField names a select combobox through its label id', async () => {
    const container = await mount(
      createElement(YdFormField, {
        label: 'Role',
        hint: 'Choose a role',
        children: createElement(YdSelect, {
          options: [
            { value: 'admin', label: 'Administrator' },
            { value: 'editor', label: 'Editor' },
          ],
          value: 'admin',
          onChange: () => undefined,
        }),
      }),
    )

    const label = container.querySelector('label')
    const trigger = container.querySelector('[role="combobox"]')
    expect(label?.id).toBeTruthy()
    expect(trigger?.getAttribute('aria-labelledby')).toBe(label?.id)
    expect(trigger?.getAttribute('aria-describedby')).toContain('-hint')
    await expectNoSeriousA11yViolations(container)
  })

  it('YdDialog renders a labelled modal dialog', async () => {
    await mount(
      createElement(YdDialog, {
        open: true,
        title: 'Account settings',
        children: createElement('button', { type: 'button' }, 'Confirm'),
      }),
    )

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-labelledby')).toBeTruthy()
    // The dialog uses a portal, so audit the whole document body.
    // 对话框使用传送门，因此审计整个 document.body。
    await expectNoSeriousA11yViolations(document.body)
  })

  it('YdTabs links its tablist, tabs and tabpanel', async () => {
    const container = await mount(
      createElement(
        YdTabs,
        {
          items: [
            { key: 'profile', label: 'Profile' },
            { key: 'security', label: 'Security' },
          ],
          ariaLabel: 'Account sections',
        },
        'Profile panel',
      ),
    )

    expect(container.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe(
      'Account sections',
    )
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(2)
    expect(
      container.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby'),
    ).toBeTruthy()
    await expectNoSeriousA11yViolations(container)
  })

  it('YdTable renders a captioned table with scoped headers', async () => {
    const container = await mount(
      createElement(YdTable, {
        caption: 'Team members',
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'role', label: 'Role' },
        ],
        rows: [{ id: '1', name: 'Ada', role: 'Administrator' }],
      }),
    )

    expect(container.querySelector('caption')?.textContent).toBe('Team members')
    expect(container.querySelectorAll('th[scope="col"]')).toHaveLength(2)
    await expectNoSeriousA11yViolations(container)
  })
})

const tenants: YdTenant[] = [
  { value: 'acme', label: 'Acme Corp' },
  { value: 'globex', label: 'Globex' },
]

describe('React tenant, pagination and log accessibility regressions', () => {
  it('YdTenantSwitch keeps the visible tenant name in the trigger name', async () => {
    const container = await mountLocalized(
      createElement(YdTenantSwitch, { tenants, value: 'acme' }),
    )

    const trigger = container.querySelector<HTMLButtonElement>('.yd-select-trigger')
    expect(trigger?.textContent).toContain('Acme Corp')
    expect(trigger?.getAttribute('aria-label')).toBe('Switch tenant, Acme Corp')
  })

  it('YdPagination repeats the target page in first/last names', async () => {
    const container = await mountLocalized(
      createElement(YdPagination, {
        page: 1,
        total: 200_000,
        pageSize: 20,
        showFirstLast: true,
      }),
    )

    expect(container.querySelector('button[aria-label="First page, 1"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Last page, 10000"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Previous page"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Next page"]')).not.toBeNull()
  })

  it('YdVirtualPagination names its visible first/last page buttons', async () => {
    const lastContainer = await mountLocalized(
      createElement(YdVirtualPagination, { page: 1, total: 500_000, pageSize: 50 }),
    )
    const last = lastContainer.querySelector('button[aria-label="Last page, 10000"]')
    expect(last?.textContent).toBe('10000')

    const firstContainer = await mountLocalized(
      createElement(YdVirtualPagination, { page: 5_000, total: 500_000, pageSize: 50 }),
    )
    const first = firstContainer.querySelector('button[aria-label="First page, 1"]')
    expect(first?.textContent).toBe('1')
    expect(firstContainer.querySelector('button[aria-label="Last page, 10000"]')).not.toBeNull()
  })

  it('YdLogViewer exposes a focusable, named scrollable log region', async () => {
    const entries: YdLogEntry[] = [
      { id: '1', timestamp: 1_700_000_000_000, level: 'info', message: 'boot' },
    ]
    const container = await mountLocalized(createElement(YdLogViewer, { entries }))

    const body = container.querySelector<HTMLElement>('.yd-log-body')
    expect(body?.getAttribute('tabindex')).toBe('0')
    expect(body?.getAttribute('role')).toBe('log')
    expect(body?.getAttribute('aria-label')).toBe('Log output')
    body?.focus()
    expect(document.activeElement).toBe(body)
  })
})
