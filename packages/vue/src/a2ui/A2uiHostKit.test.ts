/*
 * A2UI Host Kit tests: host catalogs, context, read-only semantics and error containment.
 * A2UI Host Kit 测试：宿主目录、上下文、只读语义与错误隔离。
 */
/* eslint-disable vue/one-component-per-file -- test fixtures in one file | 测试夹具集中在一个文件 */
import { createA2uiStore, type A2uiComponent, type A2uiComponentContext } from '@yd-uikit/headless'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, type PropType } from 'vue'
import type { A2uiCatalogs, A2uiRenderText } from './runtime'
import YdA2uiSurface from './YdA2uiSurface.vue'

const HostBadge = defineComponent({
  name: 'HostBadge',
  props: {
    node: { type: Object as PropType<A2uiComponent>, required: true },
    data: { type: Object as PropType<unknown>, default: undefined },
    scope: { type: String, required: true },
    surfaceId: { type: String, required: true },
    catalogId: { type: String, required: true },
    readonly: { type: Boolean, required: true },
    resolveText: {
      type: Function as PropType<A2uiComponentContext['resolveText']>,
      required: true,
    },
    resolveValue: {
      type: Function as PropType<A2uiComponentContext['resolveValue']>,
      required: true,
    },
    dispatch: {
      type: Function as PropType<A2uiComponentContext['dispatch']>,
      required: true,
    },
    setData: {
      type: Function as PropType<A2uiComponentContext['setData']>,
      required: true,
    },
  },
  setup(props) {
    return () =>
      h(
        'button',
        {
          'data-host-badge': props.catalogId,
          'data-host-surface': props.surfaceId,
          'data-host-scope': props.scope,
          'data-host-readonly': String(props.readonly),
          onClick: () => props.dispatch(),
        },
        props.resolveText({ '@path': '/label' }),
      )
  },
})

const HostText = defineComponent({
  name: 'HostText',
  props: {
    resolveText: {
      type: Function as PropType<A2uiComponentContext['resolveText']>,
      required: true,
    },
    node: { type: Object as PropType<A2uiComponent>, required: true },
  },
  setup(props) {
    return () =>
      h(
        'em',
        { 'data-host-text': '' },
        props.resolveText(props.node.props.text),
      )
  },
})

const BasicText = defineComponent({
  name: 'BasicText',
  props: {
    resolveText: {
      type: Function as PropType<A2uiComponentContext['resolveText']>,
      required: true,
    },
    node: { type: Object as PropType<A2uiComponent>, required: true },
  },
  setup(props) {
    return () => h('i', { 'data-basic-text': '' }, props.resolveText(props.node.props.text))
  },
})

const HostAction = defineComponent({
  name: 'HostAction',
  props: {
    dispatch: {
      type: Function as PropType<A2uiComponentContext['dispatch']>,
      required: true,
    },
    setData: {
      type: Function as PropType<A2uiComponentContext['setData']>,
      required: true,
    },
  },
  setup(props) {
    return () =>
      h(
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
  },
})

const HostLeaf = defineComponent({
  name: 'HostLeaf',
  setup() {
    return () => h('div', { 'data-host-leaf': '' }, 'leaf only')
  },
})

const BrokenHost = defineComponent({
  name: 'BrokenHost',
  setup() {
    throw new Error('host component failure')
  },
})

interface MountOptions {
  catalogId?: string
  components: unknown[]
  dataModel?: unknown
  catalogs?: A2uiCatalogs
  readonly?: boolean
  renderText?: A2uiRenderText
}

function mountSurface(options: MountOptions) {
  const store = createA2uiStore()
  store.process({
    createSurface: {
      surfaceId: 'host-kit',
      catalogId: options.catalogId ?? 'host',
      dataModel: options.dataModel,
      components: options.components,
    },
  })
  const wrapper = mount(YdA2uiSurface, {
    props: {
      store,
      surfaceId: 'host-kit',
      catalogs: options.catalogs,
      readonly: options.readonly,
      renderText: options.renderText,
    },
    attachTo: document.body,
  })
  return { store, wrapper }
}

describe('A2UI host catalogs', () => {
  it('renders a registered component with the documented context', () => {
    const { wrapper } = mountSurface({
      dataModel: { label: 'Hello host' },
      components: [{ id: 'root', component: 'HostBadge' }],
      catalogs: { host: { HostBadge } },
    })

    const badge = wrapper.get('[data-host-badge="host"]')
    expect(badge.text()).toBe('Hello host')
    expect(badge.attributes('data-host-surface')).toBe('host-kit')
    expect(badge.attributes('data-host-scope')).toBe('')
    expect(badge.attributes('data-host-readonly')).toBe('false')
    wrapper.unmount()
  })

  it('overrides a built-in basic component when registered', () => {
    const { wrapper } = mountSurface({
      components: [{ id: 'root', component: 'Text', text: 'Raw text' }],
      catalogs: { host: { Text: HostText } },
    })

    expect(wrapper.find('[data-host-text]').text()).toBe('Raw text')
    expect(wrapper.find('.yd-a2ui-text').exists()).toBe(false)
    wrapper.unmount()
  })

  it('prefers the surface catalog over catalogs.basic and falls back when missing', () => {
    const surfaceCatalog = mountSurface({
      catalogId: 'host',
      components: [{ id: 'root', component: 'Text', text: 'Priority' }],
      catalogs: { host: { Text: HostText }, basic: { Text: BasicText } },
    })
    expect(surfaceCatalog.wrapper.find('[data-host-text]').exists()).toBe(true)
    expect(surfaceCatalog.wrapper.find('[data-basic-text]').exists()).toBe(false)
    surfaceCatalog.wrapper.unmount()

    const basicFallback = mountSurface({
      catalogId: 'host',
      components: [{ id: 'root', component: 'Text', text: 'Fallback' }],
      catalogs: { basic: { Text: BasicText } },
    })
    expect(basicFallback.wrapper.find('[data-basic-text]').text()).toBe('Fallback')
    basicFallback.wrapper.unmount()
  })

  it('keeps the explicit unknown-component degradation when no catalog matches', () => {
    const { wrapper } = mountSurface({
      components: [{ id: 'root', component: 'MysteryWidget' }],
      catalogs: { host: {} },
    })
    expect(wrapper.text()).toContain('暂不支持的组件：MysteryWidget')
    wrapper.unmount()
  })

  it('renders host components as leaves without traversing their child props', () => {
    const { wrapper } = mountSurface({
      components: [
        { id: 'root', component: 'Column', children: ['child'] },
        { id: 'child', component: 'Text', text: 'Hidden child' },
      ],
      catalogs: { host: { Column: HostLeaf } },
    })

    expect(wrapper.find('[data-host-leaf]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Hidden child')
    wrapper.unmount()
  })
})

describe('A2UI host context actions', () => {
  it('dispatches the node action and writes data through setData', async () => {
    const { store, wrapper } = mountSurface({
      dataModel: { label: 'Ada', host: { value: 'initial' } },
      components: [
        {
          id: 'root',
          component: 'HostAction',
          action: { event: { name: 'host_action', context: { name: { '@path': '/label' } } } },
        },
      ],
      catalogs: { host: { HostAction } },
    })

    await wrapper.get('[data-host-action]').trigger('click')
    const actions = wrapper.emitted('action')
    expect(actions).toHaveLength(1)
    const payload = actions?.[0]?.[0] as {
      action: { name: string; sourceComponentId: string; context: Record<string, unknown> }
    }
    expect(payload.action.name).toBe('host_action')
    expect(payload.action.sourceComponentId).toBe('root')
    expect(payload.action.context).toEqual({ name: 'Ada' })
    expect(store.getData('host-kit', '/host/value')).toBe('changed')
    wrapper.unmount()
  })

  it('ignores dispatch and setData while read-only', async () => {
    const { store, wrapper } = mountSurface({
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
    })

    await wrapper.get('[data-host-action]').trigger('click')
    expect(wrapper.emitted('action')).toBeUndefined()
    expect(store.getData('host-kit', '/host/value')).toBe('initial')
    wrapper.unmount()
  })
})

describe('A2UI host failures and text rendering', () => {
  it('contains a host component failure and keeps sibling nodes visible', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { wrapper } = mountSurface({
      components: [
        { id: 'root', component: 'Column', children: ['broken', 'sibling'] },
        { id: 'broken', component: 'BrokenHost' },
        { id: 'sibling', component: 'Text', text: 'Still here' },
      ],
      catalogs: { host: { BrokenHost } },
    })
    await nextTick()

    expect(wrapper.text()).toContain('组件渲染失败：BrokenHost')
    expect(wrapper.text()).toContain('Still here')
    consoleError.mockRestore()
    wrapper.unmount()
  })

  it('applies the optional renderText to basic Text content', () => {
    const renderText: A2uiRenderText = (text, node) =>
      h('strong', { 'data-rendered-text': node.id }, text.toUpperCase())
    const { wrapper } = mountSurface({
      components: [{ id: 'root', component: 'Text', text: 'rendered' }],
      catalogs: {},
      renderText,
    })

    expect(wrapper.get('[data-rendered-text="root"]').text()).toBe('RENDERED')
    wrapper.unmount()
  })
})
