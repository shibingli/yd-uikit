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
import { YdTable, YdTabs } from './data'
import { YdDialog } from './overlays'
import { YdButton, YdInput, YdSelect } from './primitives'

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
