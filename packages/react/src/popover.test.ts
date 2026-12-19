/*
 * React popover keyboard accessibility and controlled state regression tests.
 * React 浮层键盘可达性与受控状态回归测试。
 */
import {
  act,
  createElement,
  useState,
  type ButtonHTMLAttributes,
  type ReactElement,
} from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdDialog, YdPopover } from './overlays'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(element: ReactElement): Promise<Mounted> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return { container, root }
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

function trigger(attrs: ButtonHTMLAttributes<HTMLButtonElement>): ReactElement {
  return createElement('button', { type: 'button', ...attrs }, 'Actions')
}

function menuItems(): ReactElement[] {
  return [
    createElement('button', { type: 'button', role: 'menuitem' }, 'Rename'),
    createElement('button', { type: 'button', role: 'menuitem' }, 'Duplicate'),
    createElement('button', { type: 'button', role: 'menuitem' }, 'Delete'),
  ]
}

async function pressKey(target: EventTarget, key: string): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

describe('YdPopover keyboard accessibility', () => {
  it('focuses the first panel control and roves through menu items', async () => {
    const { container } = await mount(
      createElement(YdPopover, { trigger, children: menuItems() }),
    )
    const triggerEl = container.querySelector('button') as HTMLButtonElement
    await act(async () => triggerEl.click())

    const panel = document.querySelector<HTMLElement>('.yd-popover')
    expect(panel).not.toBeNull()
    expect(panel?.getAttribute('aria-label')).toBeTruthy()
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
    expect(items).toHaveLength(3)
    expect(document.activeElement).toBe(items[0])

    await pressKey(panel as HTMLElement, 'ArrowDown')
    expect(document.activeElement).toBe(items[1])
    await pressKey(panel as HTMLElement, 'ArrowDown')
    expect(document.activeElement).toBe(items[2])
    await pressKey(panel as HTMLElement, 'ArrowDown')
    expect(document.activeElement).toBe(items[0])
    await pressKey(panel as HTMLElement, 'ArrowUp')
    expect(document.activeElement).toBe(items[2])
    await pressKey(panel as HTMLElement, 'Home')
    expect(document.activeElement).toBe(items[0])
    await pressKey(panel as HTMLElement, 'End')
    expect(document.activeElement).toBe(items[2])
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    const onOpenChange = vi.fn()
    const { container } = await mount(
      createElement(YdPopover, { trigger, children: menuItems(), onOpenChange }),
    )
    const triggerEl = container.querySelector('button') as HTMLButtonElement
    await act(async () => triggerEl.click())
    expect(document.querySelector('.yd-popover')).not.toBeNull()

    await pressKey(document, 'Escape')
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(document.activeElement).toBe(triggerEl)
  })

  it('keeps controlled open state under the parent callback', async () => {
    const onOpenChange = vi.fn()
    const element = (open: boolean) =>
      createElement(YdPopover, { open, onOpenChange, trigger, children: menuItems() })
    const { container, root } = await mount(element(false))
    const triggerEl = container.querySelector('button') as HTMLButtonElement

    await act(async () => triggerEl.click())
    expect(onOpenChange).toHaveBeenCalledWith(true)
    expect(document.querySelector('.yd-popover')).toBeNull()

    await act(async () => root.render(element(true)))
    expect(document.querySelector('.yd-popover')).not.toBeNull()
    await pressKey(document, 'Escape')
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('does not open while disabled', async () => {
    const onOpenChange = vi.fn()
    const { container } = await mount(
      createElement(YdPopover, { disabled: true, trigger, children: menuItems(), onOpenChange }),
    )
    const triggerEl = container.querySelector('button') as HTMLButtonElement
    expect(triggerEl.getAttribute('aria-disabled')).toBe('true')
    await act(async () => triggerEl.click())
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(document.querySelector('.yd-popover')).toBeNull()
  })

  it('closes before a dialog that contains it', async () => {
    const onDialogOpenChange = vi.fn()
    const onPopoverOpenChange = vi.fn()
    function NestedHarness() {
      const [open, setOpen] = useState(false)
      return createElement(
        YdDialog,
        {
          open: true,
          title: 'Settings',
          onOpenChange: onDialogOpenChange,
          children: createElement(YdPopover, {
            open,
            onOpenChange: (next: boolean) => {
              setOpen(next)
              onPopoverOpenChange(next)
            },
            trigger,
            children: menuItems(),
          }),
        },
      )
    }
    await mount(createElement(NestedHarness))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    const triggerEl = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === 'Actions',
    )
    await act(async () => triggerEl?.click())
    expect(onPopoverOpenChange).toHaveBeenCalledWith(true)

    await pressKey(document, 'Escape')
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(false)
    expect(onDialogOpenChange).not.toHaveBeenCalled()
    expect(document.querySelector('.yd-popover')).toBeNull()
  })

  it('stays open when a dialog above it owns Escape', async () => {
    const onOpenChange = vi.fn()
    const onDialogOpenChange = vi.fn()
    await mount(
      createElement(
        'div',
        null,
        createElement(YdPopover, {
          defaultOpen: true,
          trigger,
          children: menuItems(),
          onOpenChange,
        }),
        createElement(YdDialog, {
          open: true,
          title: 'Settings',
          onOpenChange: onDialogOpenChange,
          children: createElement('button', { type: 'button' }, 'Save'),
        }),
      ),
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    await pressKey(document, 'Escape')
    expect(onDialogOpenChange).toHaveBeenCalledWith(false)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(document.querySelector('.yd-popover')).not.toBeNull()
  })

  it('renders a labelled close control when closable', async () => {
    const onOpenChange = vi.fn()
    const { container } = await mount(
      createElement(YdPopover, {
        defaultOpen: true,
        closable: true,
        ariaLabel: 'Row actions',
        trigger,
        children: menuItems(),
        onOpenChange,
      }),
    )
    const triggerEl = container.querySelector('button') as HTMLButtonElement
    const panel = document.querySelector<HTMLElement>('.yd-popover')
    expect(panel?.getAttribute('aria-label')).toBe('Row actions')
    const close = panel?.querySelector<HTMLButtonElement>('header button')
    expect(close?.getAttribute('aria-label')).toBeTruthy()

    await act(async () => close?.click())
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(document.activeElement).toBe(triggerEl)
  })
})