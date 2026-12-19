/*
 * Workflow designer model synchronization regression tests.
 * 工作流设计器模型同步回归测试。
 */
import { mount, type VueWrapper } from '@vue/test-utils'
import type { IBaklavaViewModel } from 'baklavajs'
import { BaklavaEditor } from 'baklavajs/dist/esm/index.js'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, reactive, ref } from 'vue'
import {
  BUILTIN_WORKFLOW_NODES,
  createEmptyWorkflowGraph,
  createWorkflowEdge,
  createWorkflowNode,
  ydI18n,
  type YdWorkflowGraph,
  type YdWorkflowNode,
  type YdWorkflowNodeDefinition,
  type YdWorkflowNodeResult,
} from '@yd-uikit/headless'
import YdConfirmDialog from '../components/feedback/YdConfirmDialog/YdConfirmDialog.vue'
import YdWorkflowDesigner from './YdWorkflowDesigner.vue'

function sampleGraph(ids: string[]): YdWorkflowGraph {
  return {
    version: 1,
    id: 'wf',
    name: '示例',
    nodes: ids.map((id, index) =>
      createWorkflowNode('start', { x: index * 200, y: 0 }, { id, title: id }),
    ),
    edges: [],
  }
}

function footerCounts(wrapper: VueWrapper): [number, number] {
  const values = wrapper.findAll('.yd-flow-footer .yd-numeric').map((element) => Number(element.text()))
  return [values[0] ?? -1, values[1] ?? -1]
}

async function settle(): Promise<void> {
  await nextTick()
}

function buttonByLabel(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('button').find((item) => item.attributes('aria-label') === label)
  if (!button) throw new Error(`button not found: ${label}`)
  return button
}

function mountWithViewModel(initial: YdWorkflowGraph) {
  const model = ref(initial)
  const Parent = defineComponent({
    setup() {
      return () =>
        h(YdWorkflowDesigner, {
          modelValue: model.value,
          'onUpdate:modelValue': (next: YdWorkflowGraph) => {
            model.value = next
          },
        })
    },
  })
  const wrapper = mount(Parent, { attachTo: document.body })
  return { wrapper, model }
}

describe('YdWorkflowDesigner model synchronization', () => {
  it('loads a new external modelValue reference', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(1)

    await wrapper.setProps({ modelValue: sampleGraph(['start', 'agent', 'end']) })
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(3)

    wrapper.unmount()
  })

  it('applies in-place deep mutations of an external reactive model', async () => {
    const model = reactive(sampleGraph(['start']))
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: model },
      attachTo: document.body,
    })
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(1)

    model.nodes.push(createWorkflowNode('start', { x: 200, y: 0 }, { id: 'agent', title: 'agent' }))
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(2)

    wrapper.unmount()
  })

  it('does not reload its own v-model echo, so local undo history survives', async () => {
    const { wrapper } = mountWithViewModel(sampleGraph(['start']))
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)

    await wrapper.findAll('.yd-flow-palette-item')[0].trigger('click')
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(2)
    expect(designer.emitted('update:modelValue')).toHaveLength(1)
    expect(designer.emitted('change')).toHaveLength(1)

    // A reload on the echo would clear BaklavaJS history and make undo a no-op.
    // 回声若触发重新加载会清空 BaklavaJS 历史，使撤销失效。
    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(1)

    wrapper.unmount()
  })

  it('applies in-place edits made by the parent to its own model after the echo', async () => {
    const { wrapper, model } = mountWithViewModel(sampleGraph(['start']))
    await settle()

    await wrapper.findAll('.yd-flow-palette-item')[0].trigger('click')
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(2)

    // The ref currently holds the model emitted by the designer; mutate it in place.
    // ref 当前持有设计器发出的模型；对其做原地修改。
    model.value.nodes.push(createWorkflowNode('start', { x: 400, y: 0 }, { id: 'external', title: 'external' }))
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(3)

    wrapper.unmount()
  })

  it('emits node-select when selection changes and clears after removal', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    expect(wrapper.emitted('node-select')).toBeUndefined()

    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    const clicked = wrapper.emitted('node-select')?.at(-1)?.[0] as YdWorkflowNode | null
    expect(clicked?.id).toBe('start')

    await wrapper.findAll('.yd-flow-palette-item')[0].trigger('click')
    await settle()
    const selected = wrapper.emitted('node-select')?.at(-1)?.[0] as YdWorkflowNode | null
    expect(selected?.type).toBe('start')
    expect(selected?.id).toBeTruthy()
    // The event exposes a plain model node, not the live Baklava instance. | 事件仅暴露纯模型节点。
    expect(selected && 'events' in selected).toBe(false)

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'Delete' })
    await settle()
    // Node deletion asks for confirmation before mutating the graph.
    // 删除节点先确认，再修改图。
    const confirm = wrapper.findComponent(YdConfirmDialog)
    expect(confirm.exists()).toBe(true)
    confirm.vm.$emit('confirm')
    await settle()
    expect(wrapper.emitted('node-select')?.at(-1)?.[0]).toBeNull()

    wrapper.unmount()
  })

  it('emits node-select for distinct nodes that share an id', async () => {
    const graph = sampleGraph(['start', 'agent'])
    // Malformed external models can reuse ids; selection must still report each node.
    // 外部模型可能复用 ID；选中切换仍须逐个上报。
    graph.nodes[1].id = graph.nodes[0].id
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()

    const nodes = wrapper.findAll('.baklava-node')
    await nodes[0].trigger('pointerdown')
    await settle()
    await nodes[1].trigger('pointerdown')
    await settle()

    const titles = (wrapper.emitted('node-select') ?? []).map(
      (event) => (event[0] as YdWorkflowNode | null)?.title ?? null,
    )
    expect(titles).toEqual(['start', 'agent'])

    wrapper.unmount()
  })

  it('keeps readonly graphs immutable while selection still works', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start', 'agent']), readonly: true },
      attachTo: document.body,
    })
    await settle()

    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    expect((wrapper.emitted('node-select')?.at(-1)?.[0] as YdWorkflowNode | null)?.id).toBe(
      'start',
    )

    // BaklavaJS binds editing hotkeys on the editor element; readonly must block them.
    // BaklavaJS 在编辑器元素上绑定编辑快捷键；只读模式必须拦截。
    wrapper.find('.baklava-editor').element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
    )
    await settle()

    expect(wrapper.findAll('.baklava-node')).toHaveLength(2)
    expect(wrapper.emitted('change')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    wrapper.unmount()
  })

  it('executes an editor-owned undo hotkey only once', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()

    await wrapper.findAll('.yd-flow-palette-item')[0].trigger('click')
    await settle()
    await wrapper.findAll('.yd-flow-palette-item')[0].trigger('click')
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(3)

    const editor = wrapper.find('.baklava-editor').element
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true }))
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    editor.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true }))
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(2)

    wrapper.unmount()
  })

  it('skips no-op canvas commits without emitting change', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()

    await wrapper.find('.yd-flow-canvas').trigger('pointerup')
    await settle()
    expect(wrapper.emitted('change')).toBeUndefined()

    wrapper.unmount()
  })

  it('still applies external models in readonly mode', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']), readonly: true },
      attachTo: document.body,
    })
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(1)

    await wrapper.setProps({ modelValue: sampleGraph(['start', 'agent']) })
    await settle()
    expect(footerCounts(wrapper)[0]).toBe(2)

    wrapper.unmount()
  })

  it('merges caller definitions with built-in definitions', async () => {
    const customDefinition: YdWorkflowNodeDefinition = {
      type: 'custom-step',
      category: 'custom',
      labelKey: 'flow.custom',
      icon: 'blocks',
      color: '#475467',
      inputs: [{ id: 'in', labelKey: 'flow.inputs' }],
      outputs: [{ id: 'out', labelKey: 'flow.outputs' }],
      config: [],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: sampleGraph(['start']),
        definitions: [customDefinition],
      },
      attachTo: document.body,
    })
    await settle()

    // Custom entries append; built-ins stay available. | 自定义条目追加，内置条目仍然可用。
    expect(wrapper.findAll('.yd-flow-palette-item')).toHaveLength(BUILTIN_WORKFLOW_NODES.length + 1)
    const types = wrapper.findAll('.yd-flow-palette-item').map((item) => item.text())
    expect(types).toContain(ydI18n.t('flow.start'))
    expect(types).toContain(ydI18n.t('flow.custom'))

    wrapper.unmount()
  })

  it('stops the current run, emits cancelled and allows a new run', async () => {
    const executor = vi.fn(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise<YdWorkflowNodeResult>((resolve) => {
          if (signal.aborted) {
            resolve({ status: 'skipped' })
            return
          }
          signal.addEventListener('abort', () => resolve({ status: 'skipped' }), { once: true })
        }),
    )
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']), executor },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)

    await buttonByLabel(wrapper, ydI18n.t('flow.run')).trigger('click')
    await vi.waitFor(() => expect(executor).toHaveBeenCalledTimes(1))
    await buttonByLabel(wrapper, ydI18n.t('flow.stop')).trigger('click')
    await vi.waitFor(() => expect(designer.emitted('run')?.length).toBe(1))

    const cancelled = designer.emitted('run')?.[0]?.[0] as { status: string }
    expect(cancelled.status).toBe('cancelled')
    // Cancelled runs must not leave a permanent running state. | 取消后不得残留运行中状态。
    expect(wrapper.findAll('.baklava-node[data-status="running"]')).toHaveLength(0)
    const lastModel = designer.emitted('update:modelValue')?.at(-1)?.[0] as YdWorkflowGraph
    expect(lastModel.nodes.every((node) => node.status !== 'running')).toBe(true)

    // A fresh run can start after cancellation. | 取消后可以启动新的运行。
    await buttonByLabel(wrapper, ydI18n.t('flow.run')).trigger('click')
    await vi.waitFor(() => expect(executor).toHaveBeenCalledTimes(2))
    await buttonByLabel(wrapper, ydI18n.t('flow.stop')).trigger('click')
    await vi.waitFor(() => expect(designer.emitted('run')?.length).toBe(2))

    wrapper.unmount()
  })

  it('does not emit save or model updates for readonly save shortcuts', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']), readonly: true },
      attachTo: document.body,
    })
    await settle()

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 's', ctrlKey: true })
    await buttonByLabel(wrapper, ydI18n.t('flow.save')).trigger('click')
    await settle()

    expect(wrapper.emitted('save')).toBeUndefined()
    expect(wrapper.emitted('change')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    wrapper.unmount()
  })

  it('shows warnings-only validation results and the success state', async () => {
    const warningWrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    expect(warningWrapper.find('.yd-flow-issues').exists()).toBe(true)
    expect(warningWrapper.find('.yd-flow-issues').text()).not.toBe('')
    warningWrapper.unmount()

    const graph = createEmptyWorkflowGraph()
    const valid: YdWorkflowGraph = {
      ...graph,
      nodes: [
        createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' }),
        createWorkflowNode('end', { x: 200, y: 0 }, { id: 'end' }),
      ],
      edges: [createWorkflowEdge('start', 'out', 'end', 'in')],
    }
    const successWrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: valid },
      attachTo: document.body,
    })
    await settle()
    await buttonByLabel(successWrapper, ydI18n.t('flow.validate')).trigger('click')
    await settle()
    expect(successWrapper.find('.yd-flow-issues').exists()).toBe(true)
    expect(successWrapper.find('.yd-flow-issues .text-success').exists()).toBe(true)
    successWrapper.unmount()
  })

  it('clears stale issues after a graph change so Run is no longer disabled', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'invalid',
      name: 'Invalid',
      nodes: [
        createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' }),
        createWorkflowNode('action', { x: 100, y: 0 }, { id: 'action' }),
        createWorkflowNode('end', { x: 200, y: 0 }, { id: 'end' }),
      ],
      edges: [
        createWorkflowEdge('start', 'out', 'action', 'in'),
        createWorkflowEdge('action', 'out', 'end', 'in'),
      ],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()
    expect(wrapper.find('.yd-flow-issues').exists()).toBe(true)
    expect(buttonByLabel(wrapper, ydI18n.t('flow.run')).attributes('disabled')).toBeDefined()

    // Adding a node mutates the graph and invalidates the old validation snapshot.
    // 添加节点会改变图并让旧校验快照失效。
    await wrapper.findAll('.yd-flow-palette-item')[0].trigger('click')
    await settle()

    expect(wrapper.find('.yd-flow-issues').exists()).toBe(false)
    expect(buttonByLabel(wrapper, ydI18n.t('flow.run')).attributes('disabled')).toBeUndefined()

    wrapper.unmount()
  })

  it('rejects oversized import files before reading them', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const input = wrapper.find('input[type="file"]')
    const text = vi.fn(async () => '{}')
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [{ size: 6 * 1024 * 1024, text }],
    })
    await input.trigger('change')
    await settle()

    expect(text).not.toHaveBeenCalled()
    expect(String(wrapper.emitted('import-error')?.[0]?.[0] ?? '')).not.toBe('')
    wrapper.unmount()
  })

  it('surfaces import warnings and forwards them to the host', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const input = wrapper.find('input[type="file"]')
    const payload = JSON.stringify({
      version: 1,
      id: 'imported',
      name: 'Imported',
      nodes: [
        { id: 'a', type: 'start', position: { x: 0, y: 0 }, config: {} },
        { id: 'mystery', type: 'mystery', position: { x: 200, y: 0 }, config: {} },
        { id: 'b', type: 'end', position: { x: 400, y: 0 }, config: {} },
      ],
      edges: [{ id: 'e', source: 'a', sourcePort: 'out', target: 'b', targetPort: 'in' }],
    })
    const file = new File([payload], 'workflow.json', { type: 'application/json' })
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
    await input.trigger('change')
    await vi.waitFor(() => expect(wrapper.emitted('import-warning')).toBeTruthy())
    await settle()

    expect(wrapper.find('.yd-flow-issues').exists()).toBe(true)
    expect(wrapper.emitted('import-warning')?.[0]?.[0]).toEqual(['unsupported_node:mystery'])
    wrapper.unmount()
  })

  it('roves node focus with a single tab stop and selects with Enter', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'keyboard',
      name: 'Keyboard',
      nodes: [
        createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start', title: 'start' }),
        createWorkflowNode('action', { x: 200, y: 0 }, {
          id: 'action',
          title: 'action',
          config: { name: 'Action' },
        }),
        createWorkflowNode('end', { x: 400, y: 0 }, { id: 'end', title: 'end' }),
      ],
      edges: [
        createWorkflowEdge('start', 'out', 'action', 'in'),
        createWorkflowEdge('action', 'out', 'end', 'in'),
      ],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()

    const initialNodes = wrapper.findAll('.baklava-node')
    expect(initialNodes[0].attributes('tabindex')).toBe('0')
    expect(initialNodes[1].attributes('tabindex')).toBe('-1')
    expect(initialNodes[0].attributes('role')).toBe('button')
    expect(initialNodes[0].attributes('aria-label')).toBe('start')

    await initialNodes[0].trigger('focus')
    await initialNodes[0].trigger('keydown', { key: 'ArrowDown' })
    await settle()
    await settle()

    const rovedNodes = wrapper.findAll('.baklava-node')
    expect(rovedNodes[0].attributes('tabindex')).toBe('-1')
    expect(rovedNodes[1].attributes('tabindex')).toBe('0')
    expect(document.activeElement).toBe(rovedNodes[1].element)

    await rovedNodes[1].trigger('keydown', { key: 'Enter' })
    await settle()
    const selected = wrapper.emitted('node-select')?.at(-1)?.[0] as YdWorkflowNode | null
    expect(selected?.id).toBe('action')

    await wrapper.find('.baklava-node[data-yd-focused="true"]').trigger('keydown', { key: 'Escape' })
    await settle()
    expect(wrapper.emitted('node-select')?.at(-1)?.[0]).toBeNull()

    wrapper.unmount()
  })

  it('deletes a focused node only after confirmation', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start', 'agent']) },
      attachTo: document.body,
    })
    await settle()
    const node = wrapper.findAll('.baklava-node')[1]
    await node.trigger('focus')
    await node.trigger('keydown', { key: 'Delete' })
    await settle()

    expect(wrapper.findAll('.baklava-node')).toHaveLength(2)
    const confirm = wrapper.findComponent(YdConfirmDialog)
    expect(confirm.exists()).toBe(true)
    expect(confirm.props('title')).toContain('1')

    confirm.vm.$emit('confirm')
    await settle()
    expect(wrapper.findAll('.baklava-node')).toHaveLength(1)

    wrapper.unmount()
  })

  it('focuses and selects connections from the keyboard', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    graph.edges = [createWorkflowEdge(start.id, 'out', end.id, 'in')]
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()

    const connection = wrapper.find('.yd-flow-connection')
    expect(connection.exists()).toBe(true)
    expect(connection.attributes('role')).toBe('button')
    expect(connection.attributes('tabindex')).toBe('-1')
    expect(connection.attributes('aria-label')).toContain(ydI18n.t('flow.edge_label'))

    // Arrow navigation crosses from the last node to the first connection. | 方向键从末节点移动到首条连线。
    const lastNode = wrapper.findAll('.baklava-node')[1]
    await lastNode.trigger('focus')
    await lastNode.trigger('keydown', { key: 'ArrowDown' })
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('tabindex')).toBe('0')
    expect(wrapper.find('.yd-flow-connection').attributes('data-focused')).toBe('true')

    await wrapper.find('.yd-flow-connection').trigger('focus')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('tabindex')).toBe('0')

    await wrapper.find('.yd-flow-connection').trigger('keydown', { key: 'Enter' })
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBe('true')
    expect(wrapper.text()).toContain(ydI18n.t('flow.edge_properties'))

    await wrapper.find('.yd-flow-connection').trigger('keydown', { key: 'Escape' })
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBeUndefined()

    // Delete removes the focused connection; only node deletion needs confirmation.
    // Delete 删除聚焦连线；仅节点删除需要确认。
    await wrapper.find('.yd-flow-connection').trigger('keydown', { key: 'Delete' })
    await settle()
    expect(wrapper.find('.yd-flow-connection').exists()).toBe(false)

    wrapper.unmount()
  })

  it('focuses the first menu item, roves with arrows, and restores focus on Escape', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()

    const trigger = wrapper.find('.yd-flow-node-menu-button')
    expect(trigger.exists()).toBe(true)
    await trigger.trigger('click')
    const menu = document.querySelector<HTMLElement>('.yd-flow-node-menu')
    expect(menu).not.toBeNull()
    if (!menu) throw new Error('node menu missing')
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
    expect(buttons.length).toBe(3)
    expect(document.activeElement).toBe(buttons[0])

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(buttons[1])
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(document.activeElement).toBe(buttons[2])
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(document.activeElement).toBe(buttons[0])
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(document.querySelector('.yd-flow-node-menu')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)
    wrapper.unmount()
  })

  it('rolls back an invalid connection and shows a visible warning', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'connection-check',
      name: 'Connection check',
      nodes: [
        createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start', title: 'start' }),
        createWorkflowNode('action', { x: 200, y: -100 }, {
          id: 'source-a',
          title: 'source-a',
          config: { name: 'A' },
        }),
        createWorkflowNode('action', { x: 200, y: 100 }, {
          id: 'source-b',
          title: 'source-b',
          config: { name: 'B' },
        }),
        createWorkflowNode('condition', { x: 400, y: 0 }, {
          id: 'condition',
          title: 'condition',
          config: { expression: 'true' },
        }),
        createWorkflowNode('end', { x: 600, y: 0 }, { id: 'end', title: 'end' }),
      ],
      edges: [
        createWorkflowEdge('start', 'out', 'source-a', 'in'),
        createWorkflowEdge('start', 'out', 'source-b', 'in'),
        createWorkflowEdge('source-a', 'out', 'condition', 'in'),
        createWorkflowEdge('condition', 'true', 'end', 'in'),
      ],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()
    const editor = wrapper.findComponent(BaklavaEditor)
    expect(editor.exists()).toBe(true)
    const viewModel = editor.props('viewModel') as IBaklavaViewModel
    const liveGraph = viewModel.displayedGraph
    const sourceB = liveGraph.findNodeById('source-b')
    const condition = liveGraph.findNodeById('condition')
    if (!sourceB || !condition) throw new Error('fixture nodes missing')
    const baseline = liveGraph.connections.length

    // A second edge into a single-input port must be rejected by the shared validator.
    // 单输入端口上的第二条边必须被共享校验器拒绝。
    liveGraph.addConnection(sourceB.outputs.out, condition.inputs.in)
    await settle()

    expect(liveGraph.connections).toHaveLength(baseline)
    expect(wrapper.find('.yd-flow-issues').exists()).toBe(true)
    expect(wrapper.find('.yd-flow-issues').text()).toContain(ydI18n.t('flow.connection_invalid'))

    wrapper.unmount()
  })

  it('exposes live regions for canvas and execution log status', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    graph.edges = [createWorkflowEdge(start.id, 'out', end.id, 'in')]
    const executor = vi.fn(() => ({ status: 'success' as const }))
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph, executor },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)

    expect(
      wrapper.find('.yd-flow-canvas [role="status"][aria-live="polite"]').exists(),
    ).toBe(true)
    await buttonByLabel(wrapper, ydI18n.t('flow.run')).trigger('click')
    await vi.waitFor(() => expect(designer.emitted('run')?.length).toBe(1))
    await settle()

    expect(wrapper.find('[role="log"][aria-live="polite"]').exists()).toBe(true)
    wrapper.unmount()
  })
})