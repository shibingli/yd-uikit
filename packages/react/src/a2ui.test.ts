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

interface ActionPayload {
  action: { context: Record<string, unknown> }
  functionCall?: { call: string; args: Record<string, unknown> }
}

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

  it('degrades a Tabs component whose active tab is the Tabs node itself', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'tab-self',
        components: [
          { id: 'root', component: 'Tabs', tabs: [{ title: 'Loop', child: 'root' }] },
        ],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    expect(container.textContent).toMatch(/cyclic|循环/i)
  })

  it('propagates the recursion guard through Tabs ancestors', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'tab-ancestor',
        components: [
          { id: 'root', component: 'Column', children: ['tabs'] },
          { id: 'tabs', component: 'Tabs', tabs: [{ title: 'Back', child: 'root' }] },
        ],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    expect(container.textContent).toMatch(/cyclic|循环/i)
  })

  it('does not open a modal from its trigger in readonly mode', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'modal',
        components: [
          { id: 'root', component: 'Modal', trigger: 'trigger', content: 'content' },
          { id: 'trigger', component: 'Text', text: 'Open' },
          { id: 'content', component: 'Text', text: 'Secret' },
        ],
      },
    })
    const readonlyContainer = await mount(
      createElement(YdA2uiRenderer, { store, messages: [], readonly: true }),
    )
    await act(async () => {
      readonlyContainer.querySelector<HTMLElement>('[data-a2ui-id="trigger"]')?.click()
    })
    // YdDialog portals into document.body, so query the document instead of the container.
    // YdDialog 通过 portal 渲染到 document.body，因此查询文档而非容器。
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.textContent).not.toContain('Secret')

    const editableContainer = await mount(
      createElement(YdA2uiRenderer, { store, messages: [] }),
    )
    await act(async () => {
      editableContainer.querySelector<HTMLElement>('[data-a2ui-id="trigger"]')?.click()
    })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.body.textContent).toContain('Secret')
  })

  it('validates A2UI theme colour pairs and derives on-primary contrast', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'themed',
        theme: {
          backgroundColor: '#ffffff',
          foregroundColor: '#f0f0f0',
          primaryColor: '#000000',
        },
        components: [{ id: 'root', component: 'Column' }],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    const surface = container.querySelector<HTMLElement>('.yd-a2ui-surface')
    expect(surface).not.toBeNull()
    // Low-contrast pair falls back to tokens. | 低对比度组合回退默认 Token。
    expect(surface?.style.getPropertyValue('--color-background')).toBe('')
    expect(surface?.style.getPropertyValue('--color-foreground')).toBe('')
    expect(surface?.style.getPropertyValue('--color-primary')).toBe('#000000')
    expect(surface?.style.getPropertyValue('--color-on-primary')).toBe('white')
  })


  it('splits ISO values for native date/time inputs', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'date',
        components: [
          {
            id: 'root',
            component: 'DateTimeInput',
            label: 'When',
            value: '2026-12-18T12:30:00',
            enableDate: true,
          },
        ],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    const input = container.querySelector<HTMLInputElement>('input[type="date"]')
    expect(input).not.toBeNull()
    expect(input?.value).toBe('2026-12-18')
  })

  it('filters ChoicePicker options when filterable', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'choices',
        components: [
          {
            id: 'root',
            component: 'ChoicePicker',
            label: 'Pick',
            variant: 'multipleSelection',
            filterable: true,
            options: [
              { value: 'one', label: 'One' },
              { value: 'two', label: 'Two' },
            ],
          },
        ],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    const input = container.querySelector<HTMLInputElement>('input:not([type="checkbox"])')
    expect(input).not.toBeNull()
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(2)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, 'two')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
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

  it('degrades unknown component types with the shared warning copy', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'unknown',
        components: [{ id: 'root', component: 'MysteryWidget' }],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    expect(container.textContent).toContain('暂不支持的组件：MysteryWidget')
  })

  it('emits shared action payloads with resolved functionCall args', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'actions',
        dataModel: { user: { name: 'Ada' } },
        components: [
          { id: 'root', component: 'Column', children: ['send'] },
          {
            id: 'send',
            component: 'Button',
            child: 'label',
            action: {
              functionCall: {
                call: 'persist',
                args: {
                  name: { '@path': '/user/name' },
                  nested: { user: { '@path': '/user' } },
                  list: [{ '@path': '/user/name' }, { literalString: 'tail' }],
                },
              },
            },
          },
          { id: 'label', component: 'Text', text: 'Send' },
        ],
      },
    })
    const onAction = vi.fn()
    const onFunctionCall = vi.fn()
    const container = await mount(
      createElement(YdA2uiRenderer, { store, messages: [], onAction, onFunctionCall }),
    )
    const button = container.querySelector('button')
    await act(async () => button?.click())

    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onFunctionCall).toHaveBeenCalledTimes(1)
    const payload = onFunctionCall.mock.calls[0]?.[0] as ActionPayload
    expect(payload.functionCall).toEqual({
      call: 'persist',
      args: {
        name: 'Ada',
        nested: { user: { name: 'Ada' } },
        list: ['Ada', 'tail'],
      },
    })
    expect(store.warnings).toEqual([])
  })

  it('degrades invalid functionCall and unknown actions visibly without emitting', async () => {
    const invalidStore = createA2uiStore()
    invalidStore.process({
      createSurface: {
        surfaceId: 'invalid',
        dataModel: { user: { name: 'Ada' } },
        components: [
          {
            id: 'root',
            component: 'Button',
            child: 'label',
            action: { functionCall: { args: { name: { '@path': '/user/name' } } } },
          },
          { id: 'label', component: 'Text', text: 'Send' },
        ],
      },
    })
    const onInvalidAction = vi.fn()
    const onInvalidCall = vi.fn()
    const invalidContainer = await mount(
      createElement(YdA2uiRenderer, {
        store: invalidStore,
        messages: [],
        onAction: onInvalidAction,
        onFunctionCall: onInvalidCall,
      }),
    )
    await act(async () => invalidContainer.querySelector('button')?.click())
    expect(onInvalidAction).not.toHaveBeenCalled()
    expect(onInvalidCall).not.toHaveBeenCalled()
    expect(invalidContainer.querySelector('[data-tone="warning"]')).not.toBeNull()
    expect(invalidContainer.textContent).toContain('操作失败')
    expect(invalidStore.warnings).toContain('a2ui_invalid_function_call')

    const unknownStore = createA2uiStore()
    unknownStore.process({
      createSurface: {
        surfaceId: 'unknown',
        components: [
          {
            id: 'root',
            component: 'Button',
            child: 'label',
            action: { mystery: true },
          },
          { id: 'label', component: 'Text', text: 'Send' },
        ],
      },
    })
    const onUnknown = vi.fn()
    const unknownContainer = await mount(
      createElement(YdA2uiRenderer, {
        store: unknownStore,
        messages: [],
        onAction: onUnknown,
      }),
    )
    await act(async () => unknownContainer.querySelector('button')?.click())
    expect(onUnknown).not.toHaveBeenCalled()
    expect(unknownContainer.querySelector('[data-tone="warning"]')).not.toBeNull()
    expect(unknownStore.warnings).toContain('a2ui_unknown_action')
  })

  it('shows a visible warning for unsupported @call values', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'call',
        components: [{ id: 'root', component: 'Text', text: { '@call': 'now' } }],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    expect(container.querySelector('[data-a2ui-warning="unresolved_call"]')).not.toBeNull()
    expect(store.warnings).toContain('a2ui_unresolved_call')
  })

  it('shows a localized protocol error and keeps raw details in onError', async () => {
    const onError = vi.fn()
    const container = await mount(
      createElement(YdA2uiRenderer, { messages: [42], onError }),
    )

    expect(container.textContent).toContain('A2UI 消息无效')
    expect(container.textContent).not.toContain('A2UI message must be an object')
    const raw = onError.mock.calls[0]?.[0] as string[] | undefined
    expect(raw?.join(' ')).toContain('A2UI message must be an object')
  })
})