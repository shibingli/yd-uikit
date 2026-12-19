/*
 * React dialog and drawer focus management regression tests.
 * React 对话框与抽屉焦点管理回归测试。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdDialog, YdDrawer } from './overlays'
import { YdProvider } from './provider'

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

async function flushFrame(): Promise<void> {
  await act(async () => {
    // Two frames cover the focus trap rAF on slow CI machines.
    // 两帧时间覆盖较慢 CI 机器上的焦点陷阱 rAF。
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
}

async function pressEscape(): Promise<void> {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

interface DialogHarnessProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  persistent?: boolean
  closeOnEscape?: boolean
}

function DialogHarness({ open, onOpenChange, persistent, closeOnEscape }: DialogHarnessProps) {
  return createElement(
    'div',
    null,
    createElement('button', { type: 'button', id: 'outside-trigger' }, 'Open'),
    createElement(YdDialog, {
      open,
      onOpenChange,
      title: 'Settings',
      persistent,
      closeOnEscape,
      children: [
        createElement('button', { type: 'button', id: 'inside-first', key: 'first' }, 'First'),
        createElement('button', { type: 'button', id: 'inside-second', key: 'second' }, 'Second'),
      ],
    }),
  )
}

function DrawerHarness({ open, onOpenChange }: DialogHarnessProps) {
  return createElement(YdDrawer, {
    open,
    onOpenChange,
    title: 'Filters',
    children: createElement('button', { type: 'button', id: 'drawer-action' }, 'Apply'),
  })
}

describe('YdDialog focus management', () => {
  it('moves focus into the dialog and restores it on close', async () => {
    const onOpenChange = vi.fn()
    const { root } = await mount(createElement(DialogHarness, { open: false, onOpenChange }))
    const trigger = document.getElementById('outside-trigger') as HTMLButtonElement
    trigger.focus()

    await act(async () => root.render(createElement(DialogHarness, { open: true, onOpenChange })))
    await flushFrame()
    expect(document.querySelector('.yd-dialog')?.contains(document.activeElement)).toBe(true)

    await act(async () => root.render(createElement(DialogHarness, { open: false, onOpenChange })))
    expect(document.activeElement).toBe(trigger)
  })

  it('reads the latest Escape handler without rebuilding the trap', async () => {
    const initial = vi.fn()
    const latest = vi.fn()
    const { root } = await mount(createElement(DialogHarness, { open: true, onOpenChange: initial }))
    await flushFrame()

    await act(async () =>
      root.render(createElement(DialogHarness, { open: true, onOpenChange: latest })),
    )
    await pressEscape()
    expect(latest).toHaveBeenCalledWith(false)
    expect(initial).not.toHaveBeenCalled()
  })

  it('keeps focus in place when close props change while open', async () => {
    const onOpenChange = vi.fn()
    const { root } = await mount(createElement(DialogHarness, { open: true, onOpenChange }))
    await flushFrame()

    const second = document.getElementById('inside-second') as HTMLButtonElement
    second.focus()
    expect(document.activeElement).toBe(second)

    await act(async () =>
      root.render(
        createElement(DialogHarness, { open: true, onOpenChange, persistent: true }),
      ),
    )
    await flushFrame()
    expect(document.activeElement).toBe(second)
  })

  it('honours the latest persistent and closeOnEscape values', async () => {
    const onOpenChange = vi.fn()
    const { root } = await mount(
      createElement(DialogHarness, { open: true, onOpenChange, persistent: true }),
    )
    await flushFrame()
    await pressEscape()
    expect(onOpenChange).not.toHaveBeenCalled()

    await act(async () =>
      root.render(
        createElement(DialogHarness, {
          open: true,
          onOpenChange,
          persistent: false,
          closeOnEscape: false,
        }),
      ),
    )
    await pressEscape()
    expect(onOpenChange).not.toHaveBeenCalled()

    await act(async () =>
      root.render(
        createElement(DialogHarness, { open: true, onOpenChange, closeOnEscape: true }),
      ),
    )
    await pressEscape()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('stacked overlays', () => {
  it('closes only the topmost dialog or drawer on Escape', async () => {
    const onDialogChange = vi.fn()
    const onDrawerChange = vi.fn()
    const element = (dialogOpen: boolean, drawerOpen: boolean) =>
      createElement(
        'div',
        null,
        createElement(YdDialog, {
          open: dialogOpen,
          onOpenChange: onDialogChange,
          title: 'Settings',
          children: createElement('button', { type: 'button' }, 'Inside'),
        }),
        createElement(YdDrawer, {
          open: drawerOpen,
          onOpenChange: onDrawerChange,
          title: 'Filters',
          children: createElement('button', { type: 'button' }, 'Apply'),
        }),
      )

    const { root } = await mount(element(true, true))
    await flushFrame()

    await pressEscape()
    expect(onDrawerChange).toHaveBeenCalledWith(false)
    expect(onDialogChange).not.toHaveBeenCalled()

    // Closing the drawer hands Escape back to the dialog below it.
    // 关闭抽屉后，Escape 归还给下层对话框。
    await act(async () => root.render(element(true, false)))
    await flushFrame()
    await pressEscape()
    expect(onDialogChange).toHaveBeenCalledWith(false)
  })
})

describe('YdDrawer focus management', () => {
  it('traps focus and uses the latest Escape callback', async () => {
    const initial = vi.fn()
    const latest = vi.fn()
    const { root } = await mount(createElement(DrawerHarness, { open: true, onOpenChange: initial }))
    await flushFrame()
    expect(document.querySelector('.yd-drawer')?.contains(document.activeElement)).toBe(true)

    await act(async () =>
      root.render(createElement(DrawerHarness, { open: true, onOpenChange: latest })),
    )
    await pressEscape()
    expect(latest).toHaveBeenCalledWith(false)
    expect(initial).not.toHaveBeenCalled()
  })
})

describe('overlay size defaults', () => {
  it('uses the provider size unless an explicit size is supplied', async () => {
    const onOpenChange = vi.fn()
    const element = (size?: 'sm' | 'md' | 'lg' | 'xl') =>
      createElement(YdProvider, {
        size: 'lg',
        persist: false,
        children: createElement(YdDialog, {
          open: true,
          onOpenChange,
          title: 'Sized',
          size,
          children: createElement('button', { type: 'button' }, 'Inside'),
        }),
      })
    const { root } = await mount(element())
    await flushFrame()
    expect(document.querySelector('.yd-dialog')?.getAttribute('data-size')).toBe('lg')

    await act(async () => root.render(element('sm')))
    expect(document.querySelector('.yd-dialog')?.getAttribute('data-size')).toBe('sm')
  })
})