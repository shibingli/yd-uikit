/*
 * React A2UI safety regression tests.
 * React A2UI 安全回归测试。
 */
import { createA2uiStore } from '@yd-uikit/headless'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdA2uiRenderer } from './a2ui'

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
})

describe('YdA2uiRenderer safety', () => {
  it('degrades a self-referencing component instead of recursing forever', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'cycle',
        components: [{ id: 'root', component: 'Column', children: ['root'] }],
      },
    })
    const container = await mount(
      createElement(YdA2uiRenderer, { store, messages: [] }),
    )
    expect(container.textContent).toMatch(/cyclic|循环/i)
  })

  it('does not dispatch actions in readonly mode', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'readonly',
        components: [
          {
            id: 'root',
            component: 'Button',
            child: 'label',
            action: { event: { name: 'submit', context: {} } },
          },
          { id: 'label', component: 'Text', text: 'Run' },
        ],
      },
    })
    const onAction = vi.fn()
    const container = await mount(
      createElement(YdA2uiRenderer, { store, messages: [], readonly: true, onAction }),
    )
    const button = container.querySelector('button')
    expect(button).not.toBeNull()
    await act(async () => button?.click())
    expect(onAction).not.toHaveBeenCalled()
  })
})