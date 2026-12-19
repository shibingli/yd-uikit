/*
 * React overlay behavior regression tests.
 * React 浮层行为回归测试。
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdConfirmDialog } from './overlays'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReturnType<typeof createElement>) {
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

describe('YdConfirmDialog', () => {
  it('closes after confirm and notifies the parent', async () => {
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn()
    await mount(
      createElement(YdConfirmDialog, {
        open: true,
        title: 'Confirm',
        confirmLabel: 'Yes',
        cancelLabel: 'No',
        onOpenChange,
        onConfirm,
      }),
    )
    const confirm = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Yes',
    )
    expect(confirm).toBeDefined()
    await act(async () => confirm?.click())
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('keeps the dialog open when closeOnConfirm is false', async () => {
    const onOpenChange = vi.fn()
    await mount(
      createElement(YdConfirmDialog, {
        open: true,
        confirmLabel: 'Yes',
        closeOnConfirm: false,
        onOpenChange,
      }),
    )
    const confirm = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Yes',
    )
    await act(async () => confirm?.click())
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})