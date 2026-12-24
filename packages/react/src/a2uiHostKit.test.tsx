/*
 * React A2UI Host Kit tests: host catalogs, context, read-only semantics and error containment.
 * React A2UI Host Kit 测试：宿主目录、上下文、只读语义与错误隔离。
 */
import { createA2uiStore, type A2uiComponentContext } from '@yd-uikit/headless'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdA2uiRenderer, type A2uiCatalogs } from './a2ui'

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

function HostBadge(props: A2uiComponentContext): ReactNode {
  return createElement(
    'button',
    {
      'data-host-badge': props.catalogId,
      'data-host-surface': props.surfaceId,
      'data-host-readonly': String(props.readonly),
      onClick: () => props.dispatch(),
    },
    props.resolveText({ '@path': '/label' }),
  )
}

function HostText(props: A2uiComponentContext): ReactNode {
  return createElement('em', { 'data-host-text': '' }, props.resolveText(props.node.props.text))
}

function BasicText(props: A2uiComponentContext): ReactNode {
  return createElement('i', { 'data-basic-text': '' }, props.resolveText(props.node.props.text))
}

function HostAction(props: A2uiComponentContext): ReactNode {
  return createElement(
    'button',
    {
      'data-host-action': '',
      onClick: () => {
        props.dispatch()
        props.setData('/host/value', 'changed')
      },
    },
    'Act',
  )
}

function HostLeaf(): ReactNode {
  return createElement('div', { 'data-host-leaf': '' }, 'leaf only')
}

function BrokenHost(): never {
  throw new Error('host component failure')
}

interface MountOptions {
  catalogId?: string
  components: unknown[]
  dataModel?: unknown
  catalogs?: A2uiCatalogs
  readonly?: boolean
}

function createSurfaceStore(options: MountOptions) {
  const store = createA2uiStore()
  store.process({
    createSurface: {
      surfaceId: 'host-kit',
      catalogId: options.catalogId ?? 'host',
      dataModel: options.dataModel,
      components: options.components,
    },
  })
  return store
}

function renderStore(
  store: ReturnType<typeof createA2uiStore>,
  options: MountOptions,
) {
  return mount(
    createElement(YdA2uiRenderer, {
      store,
      messages: [],
      catalogs: options.catalogs,
      readonly: options.readonly,
    }),
  )
}

describe('A2UI host catalogs', () => {
  it('renders a registered component with the documented context', async () => {
    const options: MountOptions = {
      dataModel: { label: 'Hello host' },
      components: [{ id: 'root', component: 'HostBadge' }],
      catalogs: { host: { HostBadge } },
    }
    const container = await renderStore(createSurfaceStore(options), options)

    const badge = container.querySelector<HTMLElement>('[data-host-badge="host"]')
    expect(badge?.textContent).toBe('Hello host')
    expect(badge?.getAttribute('data-host-surface')).toBe('host-kit')
    expect(badge?.getAttribute('data-host-readonly')).toBe('false')
  })

  it('overrides a built-in basic component when registered', async () => {
    const options: MountOptions = {
      components: [{ id: 'root', component: 'Text', text: 'Raw text' }],
      catalogs: { host: { Text: HostText } },
    }
    const container = await renderStore(createSurfaceStore(options), options)

    expect(container.querySelector('[data-host-text]')?.textContent).toBe('Raw text')
    expect(container.querySelector('.yd-a2ui-text')).toBeNull()
  })

  it('prefers the surface catalog over catalogs.basic and falls back when missing', async () => {
    const priority: MountOptions = {
      catalogId: 'host',
      components: [{ id: 'root', component: 'Text', text: 'Priority' }],
      catalogs: { host: { Text: HostText }, basic: { Text: BasicText } },
    }
    const priorityContainer = await renderStore(createSurfaceStore(priority), priority)
    expect(priorityContainer.querySelector('[data-host-text]')).not.toBeNull()
    expect(priorityContainer.querySelector('[data-basic-text]')).toBeNull()

    const fallback: MountOptions = {
      catalogId: 'host',
      components: [{ id: 'root', component: 'Text', text: 'Fallback' }],
      catalogs: { basic: { Text: BasicText } },
    }
    const fallbackContainer = await renderStore(createSurfaceStore(fallback), fallback)
    expect(fallbackContainer.querySelector('[data-basic-text]')?.textContent).toBe('Fallback')
  })

  it('keeps the explicit unknown-component degradation when no catalog matches', async () => {
    const options: MountOptions = {
      components: [{ id: 'root', component: 'MysteryWidget' }],
      catalogs: { host: {} },
    }
    const container = await renderStore(createSurfaceStore(options), options)
    expect(container.textContent).toContain('暂不支持的组件：MysteryWidget')
  })

  it('renders host components as leaves without traversing their child props', async () => {
    const options: MountOptions = {
      components: [
        { id: 'root', component: 'Column', children: ['child'] },
        { id: 'child', component: 'Text', text: 'Hidden child' },
      ],
      catalogs: { host: { Column: HostLeaf } },
    }
    const container = await renderStore(createSurfaceStore(options), options)

    expect(container.querySelector('[data-host-leaf]')).not.toBeNull()
    expect(container.textContent).not.toContain('Hidden child')
  })
})

describe('A2UI host context actions', () => {
  it('dispatches the node action and writes data through setData', async () => {
    const options: MountOptions = {
      dataModel: { label: 'Ada', host: { value: 'initial' } },
      components: [
        {
          id: 'root',
          component: 'HostAction',
          action: { event: { name: 'host_action', context: { name: { '@path': '/label' } } } },
        },
      ],
      catalogs: { host: { HostAction } },
    }
    const store = createSurfaceStore(options)
    const onAction = vi.fn()
    const container = await mount(
      createElement(YdA2uiRenderer, {
        store,
        messages: [],
        catalogs: options.catalogs,
        onAction,
      }),
    )

    await act(async () => container.querySelector<HTMLElement>('[data-host-action]')?.click())
    expect(onAction).toHaveBeenCalledTimes(1)
    const payload = onAction.mock.calls[0]?.[0] as {
      action: { name: string; sourceComponentId: string; context: Record<string, unknown> }
    }
    expect(payload.action.name).toBe('host_action')
    expect(payload.action.sourceComponentId).toBe('root')
    expect(payload.action.context).toEqual({ name: 'Ada' })
    expect(store.getData('host-kit', '/host/value')).toBe('changed')
  })

  it('ignores dispatch and setData while read-only', async () => {
    const options: MountOptions = {
      dataModel: { host: { value: 'initial' } },
      components: [
        {
          id: 'root',
          component: 'HostAction',
          action: { event: { name: 'host_action', context: {} } },
        },
      ],
      catalogs: { host: { HostAction } },
      readonly: true,
    }
    const store = createSurfaceStore(options)
    const onAction = vi.fn()
    const container = await mount(
      createElement(YdA2uiRenderer, {
        store,
        messages: [],
        catalogs: options.catalogs,
        readonly: true,
        onAction,
      }),
    )

    await act(async () => container.querySelector<HTMLElement>('[data-host-action]')?.click())
    expect(onAction).not.toHaveBeenCalled()
    expect(store.getData('host-kit', '/host/value')).toBe('initial')
  })
})

describe('A2UI host failures', () => {
  it('contains a host component failure and keeps sibling nodes visible', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const options: MountOptions = {
      components: [
        { id: 'root', component: 'Column', children: ['broken', 'sibling'] },
        { id: 'broken', component: 'BrokenHost' },
        { id: 'sibling', component: 'Text', text: 'Still here' },
      ],
      catalogs: { host: { BrokenHost } },
    }
    const container = await renderStore(createSurfaceStore(options), options)

    expect(container.textContent).toContain('组件渲染失败：BrokenHost')
    expect(container.textContent).toContain('Still here')
    consoleError.mockRestore()
  })
})
