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
  type WorkflowScriptEvaluateOptions,
  type WorkflowScriptRuntime,
  type WorkflowScriptScope,
  type YdWorkflowDiagnostic,
  type YdWorkflowExecutionContext,
  type YdWorkflowGraph,
  type YdWorkflowNode,
  type YdWorkflowNodeDefinition,
  type YdWorkflowNodeResult,
  type YdWorkflowRunResult,
} from '@yd-uikit/headless'
import YdConfirmDialog from '../components/feedback/YdConfirmDialog/YdConfirmDialog.vue'
import YdSelect from '../components/forms/YdSelect/YdSelect.vue'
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

function liveGraphOf(wrapper: VueWrapper): IBaklavaViewModel['displayedGraph'] {
  const editor = wrapper.findComponent(BaklavaEditor)
  const viewModel = editor.props('viewModel') as IBaklavaViewModel
  return viewModel.displayedGraph
}

/** Gives the minimap SVG a measurable 168x112 box in jsdom. | 在 jsdom 中为迷你地图 SVG 提供 168x112 的可测尺寸。 */
function mockMinimapRect(svg: Element): void {
  Object.defineProperty(svg, 'getBoundingClientRect', {
    configurable: true,
    value: (): DOMRect => ({
      left: 0,
      top: 0,
      right: 168,
      bottom: 112,
      width: 168,
      height: 112,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  })
}

function dispatchPointer(
  target: EventTarget,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientX: number,
  clientY: number,
  pointerId = 11,
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX,
      clientY,
    }),
  )
}

function expectFiniteAttributes(element: Element, attributes: string[]): void {
  for (const attribute of attributes) {
    const value = element.getAttribute(attribute) ?? ''
    expect(value).not.toBe('')
    expect(value).not.toMatch(/NaN|Infinity/)
    expect(Number(value)).toBeTypeOf('number')
    expect(Number.isFinite(Number(value))).toBe(true)
  }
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

  it('filters diagnostics for display without weakening blocking validation', async () => {
    const executor = vi.fn((_context: YdWorkflowExecutionContext) => ({
      status: 'success' as const,
    }))
    const filter = vi.fn(
      (diagnostic: YdWorkflowDiagnostic) => diagnostic.severity !== 'error',
    )
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: sampleGraph(['start-a', 'start-b']),
        executor,
        diagnosticFilter: filter,
      },
      attachTo: document.body,
    })
    await settle()
    await buttonByLabel(wrapper, ydI18n.t('flow.validate')).trigger('click')
    await settle()

    // The blocking error is hidden from the panel but still disables Run and reaches the host.
    // 阻断错误从面板隐藏，但仍禁用“运行”并上报宿主。
    expect(wrapper.find('.yd-flow-issues button.text-danger').exists()).toBe(false)
    expect(wrapper.find('[data-yd-diagnostics-suppressed="true"]').text()).toContain(
      '已按宿主规则过滤',
    )
    expect(buttonByLabel(wrapper, ydI18n.t('flow.run')).attributes('disabled')).toBeDefined()
    const emitted = wrapper.emitted('validate')?.[0]?.[0] as Array<{ code: string }>
    expect(emitted.some((issue) => issue.code === 'multiple_start')).toBe(true)
    expect(filter.mock.calls.some(([diagnostic]) => diagnostic.source === 'validation')).toBe(true)
    expect(executor).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('can hide every warning without claiming the workflow is valid', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: sampleGraph(['start']),
        diagnosticFilter: (diagnostic: YdWorkflowDiagnostic) => diagnostic.severity !== 'warning',
      },
      attachTo: document.body,
    })
    await settle()
    await buttonByLabel(wrapper, ydI18n.t('flow.validate')).trigger('click')
    await settle()

    expect(wrapper.find('.yd-flow-issues button.text-warning').exists()).toBe(false)
    expect(wrapper.find('.yd-flow-issues .text-success').exists()).toBe(false)
    expect(wrapper.find('[data-yd-diagnostics-suppressed="true"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('filters load warnings for display but still forwards them to the host', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: sampleGraph(['start']),
        diagnosticFilter: (diagnostic: YdWorkflowDiagnostic) =>
          !(diagnostic.source === 'load' && diagnostic.code === 'unsupported_node'),
      },
      attachTo: document.body,
    })
    await settle()
    // Close the initial validation panel so the import result is observable.
    // 关闭初始校验面板，便于观察导入结果。
    await buttonByLabel(wrapper, ydI18n.t('common.close')).trigger('click')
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

    expect(wrapper.emitted('import-warning')?.[0]?.[0]).toEqual(['unsupported_node:mystery'])
    expect(wrapper.find('.yd-flow-issues').exists()).toBe(false)
    wrapper.unmount()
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

describe('YdWorkflowDesigner script runtime', () => {
  function scriptConditionGraph(): YdWorkflowGraph {
    return {
      version: 1,
      id: 'script-condition',
      name: 'Script condition',
      nodes: [
        createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' }),
        createWorkflowNode('condition', { x: 240, y: 0 }, {
          id: 'condition',
          config: { expression: 'value > 1', mode: 'javascript' },
        }),
        createWorkflowNode('end', { x: 480, y: 0 }, { id: 'end' }),
      ],
      edges: [
        createWorkflowEdge('start', 'out', 'condition', 'in'),
        createWorkflowEdge('condition', 'true', 'end', 'in'),
      ],
    }
  }

  it('passes the script options to a JavaScript condition and skips the executor', async () => {
    const scriptFunctions = { score: (value: unknown): unknown => value }
    const evaluate = vi.fn(
      async (
        _source: string,
        _scope: WorkflowScriptScope,
        _options?: WorkflowScriptEvaluateOptions,
      ): Promise<unknown> => true,
    )
    const scriptRuntime: WorkflowScriptRuntime = {
      audit: () => ({ ok: true, issues: [], nodes: 1 }),
      evaluate,
    }
    const executor = vi.fn((_context: YdWorkflowExecutionContext) => ({
      status: 'success' as const,
    }))
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: scriptConditionGraph(),
        executor,
        scriptRuntime,
        scriptFunctions,
        scriptTimeoutMs: 700,
        scriptMemoryLimitMb: 8,
      },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)

    await buttonByLabel(wrapper, ydI18n.t('flow.run')).trigger('click')
    await vi.waitFor(() => expect(designer.emitted('run')?.length).toBe(1))

    const result = designer.emitted('run')?.[0]?.[0] as YdWorkflowRunResult
    expect(result.status).toBe('success')
    expect(result.nodes.condition?.status).toBe('success')
    // The fake runtime receives the configured functions and limits. | 假运行时收到配置的函数与限制。
    expect(evaluate).toHaveBeenCalledTimes(1)
    const [source, scope, options] = evaluate.mock.calls[0]
    expect(source).toBe('value > 1')
    expect(scope.functions).toBe(scriptFunctions)
    expect(options?.mode).toBe('expression')
    expect(options?.timeoutMs).toBe(700)
    expect(options?.memoryLimitMb).toBe(8)
    expect(options?.signal).toBeInstanceOf(AbortSignal)
    // Built-in condition evaluation never reaches the executor. | 内置条件求值不经过执行器。
    const executedNodes = executor.mock.calls.map(([context]) => context.node.id)
    expect(executedNodes).toContain('start')
    expect(executedNodes).toContain('end')
    expect(executedNodes).not.toContain('condition')

    wrapper.unmount()
  })

  it('warns without a runtime, keeps Run enabled and fails the condition node', async () => {
    const executor = vi.fn((_context: YdWorkflowExecutionContext) => ({
      status: 'success' as const,
    }))
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: scriptConditionGraph(), executor },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)

    const issues = wrapper.find('.yd-flow-issues')
    expect(issues.exists()).toBe(true)
    expect(issues.text()).toContain(ydI18n.t('flow.script_runtime_missing'))
    // Missing runtime is a warning, never a blocking validation error. | 缺少运行时只是警告，绝不阻断校验。
    expect(buttonByLabel(wrapper, ydI18n.t('flow.run')).attributes('disabled')).toBeUndefined()

    await buttonByLabel(wrapper, ydI18n.t('flow.run')).trigger('click')
    await vi.waitFor(() => expect(designer.emitted('run')?.length).toBe(1))

    const result = designer.emitted('run')?.[0]?.[0] as YdWorkflowRunResult
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.script_runtime_missing')
    expect(result.nodes.condition?.status).toBe('failed')
    expect(result.nodes.condition?.message).toBe('flow.script_runtime_missing')
    expect(wrapper.find('[role="log"]').text()).toContain(
      ydI18n.t('flow.script_runtime_missing'),
    )
    const executedNodes = executor.mock.calls.map(([context]) => context.node.id)
    expect(executedNodes).not.toContain('condition')

    wrapper.unmount()
  })

  it('renders the condition-mode select and its localized labels in the inspector', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'loop-inspector',
      name: 'Loop inspector',
      nodes: [
        createWorkflowNode('loop', { x: 0, y: 0 }, {
          id: 'loop',
          config: { conditionMode: 'javascript' },
        }),
      ],
      edges: [],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()
    // The loop node's JavaScript mode is reported without a runtime. | 循环节点的 JavaScript 模式在缺少运行时时被报告。
    expect(wrapper.find('.yd-flow-issues').text()).toContain(
      ydI18n.t('flow.script_runtime_missing'),
    )
    await wrapper.find('.baklava-node[data-yd-node-id="loop"]').trigger('pointerdown')
    await settle()

    const inspector = wrapper.find('.yd-flow-inspector')
    expect(inspector.text()).toContain(ydI18n.t('flow.config_condition_mode'))
    expect(inspector.text()).toContain(ydI18n.t('flow.condition_mode_javascript'))
    await inspector.find('[role="combobox"]').trigger('click')
    await settle()
    expect(document.body.textContent).toContain(ydI18n.t('flow.condition_mode_safe'))

    wrapper.unmount()
  })
})

describe('YdWorkflowDesigner snapshot history and hardening', () => {
  function emittedModel(wrapper: VueWrapper): YdWorkflowGraph {
    const designer = wrapper.findComponent(YdWorkflowDesigner)
    return designer.emitted('update:modelValue')?.at(-1)?.[0] as YdWorkflowGraph
  }

  it('undoes and redoes node config and title edits and reflects toolbar availability', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'config-history',
      name: 'Config history',
      nodes: [
        createWorkflowNode('action', { x: 0, y: 0 }, {
          id: 'action',
          title: 'Action',
          config: { name: 'Before', params: {} },
        }),
      ],
      edges: [],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()
    expect(buttonByLabel(wrapper, ydI18n.t('flow.undo')).attributes('disabled')).toBeDefined()

    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    const fields = wrapper.findAll('.yd-flow-inspector input')
    expect(fields.length).toBeGreaterThanOrEqual(2)
    await fields[1].setValue('After')
    await settle()
    expect(emittedModel(wrapper).nodes[0].config.name).toBe('After')
    expect(buttonByLabel(wrapper, ydI18n.t('flow.undo')).attributes('disabled')).toBeUndefined()

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(emittedModel(wrapper).nodes[0].config.name).toBe('Before')
    expect(buttonByLabel(wrapper, ydI18n.t('flow.redo')).attributes('disabled')).toBeUndefined()

    await wrapper.find('.yd-flow-designer').trigger('keydown', {
      key: 'z',
      ctrlKey: true,
      shiftKey: true,
    })
    await settle()
    expect(emittedModel(wrapper).nodes[0].config.name).toBe('After')

    // History application clears selection; reselect before editing the title.
    // 历史应用会清除选中；编辑标题前重新选中。
    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    // Title edits share the same snapshot mechanism. | 标题编辑使用同一快照机制。
    const titleInput = wrapper.findAll('.yd-flow-inspector input')[0]
    await titleInput.setValue('Renamed')
    await settle()
    expect(emittedModel(wrapper).nodes[0].title).toBe('Renamed')
    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(emittedModel(wrapper).nodes[0].title).toBe('Action')

    // Graph name edits are snapshotted too. | 图名称编辑同样进入快照。
    const nameInput = wrapper.find('.yd-flow-toolbar input')
    await nameInput.setValue('Renamed graph')
    await nameInput.trigger('blur')
    await settle()
    expect(emittedModel(wrapper).name).toBe('Renamed graph')
    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(emittedModel(wrapper).name).toBe('Config history')

    wrapper.unmount()
  })

  it('coalesces rapid same-field config typing into one undo step', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'coalesce',
      name: 'Coalesce',
      nodes: [
        createWorkflowNode('action', { x: 0, y: 0 }, {
          id: 'action',
          title: 'Action',
          config: { name: 'Before', params: {} },
        }),
      ],
      edges: [],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()
    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    const field = wrapper.findAll('.yd-flow-inspector input')[1]
    await field.setValue('Interim')
    await field.setValue('After')
    await settle()
    expect(emittedModel(wrapper).nodes[0].config.name).toBe('After')

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    // One undo returns to the value before the burst, not the interim value.
    // 一次撤销回到连续输入前的值，而不是中间值。
    expect(emittedModel(wrapper).nodes[0].config.name).toBe('Before')

    wrapper.unmount()
  })

  it('undoes edge arrow changes', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    graph.edges = [createWorkflowEdge(start.id, 'out', end.id, 'in')]
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()

    await wrapper.find('.yd-flow-connection').trigger('click')
    await settle()
    expect(wrapper.text()).toContain(ydI18n.t('flow.edge_properties'))
    const select = wrapper.findComponent(YdSelect)
    expect(select.exists()).toBe(true)
    select.vm.$emit('update:modelValue', 'both')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-arrow')).toBe('both')

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-arrow')).toBe('end')

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'y', ctrlKey: true })
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-arrow')).toBe('both')

    // Animated edge settings share the snapshot history. | 连线动画设置共享快照历史。
    await wrapper.find('.yd-flow-connection').trigger('click')
    await settle()
    const animated = wrapper.find('.yd-flow-inspector input[role="switch"]')
    expect(animated.exists()).toBe(true)
    await animated.setValue(true)
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-animated')).toBe('true')
    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-animated')).toBeUndefined()

    wrapper.unmount()
  })

  it('commits a node drag on a window pointer-up and undoes the position', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)
    const editor = wrapper.findComponent(BaklavaEditor)
    const viewModel = editor.props('viewModel') as IBaklavaViewModel
    const liveNode = viewModel.displayedGraph.findNodeById('start')
    if (!liveNode) throw new Error('start node missing')

    wrapper.find('.baklava-node').element.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, button: 0 }),
    )
    liveNode.position = { x: 180, y: 120 }
    // A different pointer id must not complete the drag. | 不同指针 ID 不得完成拖拽。
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8 }))
    await settle()
    expect(designer.emitted('update:modelValue')).toBeUndefined()

    // Releasing on window (outside the canvas) still commits. | 在 window（画布外）释放仍会提交。
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7 }))
    await settle()
    expect(emittedModel(wrapper).nodes[0].position).toEqual({ x: 180, y: 120 })

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(emittedModel(wrapper).nodes[0].position).toEqual({ x: 0, y: 0 })

    wrapper.unmount()
  })

  it('clears edge selection when the canvas background is clicked', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    graph.edges = [createWorkflowEdge(start.id, 'out', end.id, 'in')]
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()

    await wrapper.find('.yd-flow-connection').trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBe('true')
    expect(wrapper.text()).toContain(ydI18n.t('flow.edge_properties'))

    await wrapper.find('.yd-flow-canvas').trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBeUndefined()
    expect(wrapper.text()).not.toContain(ydI18n.t('flow.edge_properties'))

    // Background pointer-up clears selection as well. | 背景指针抬起同样清除选中。
    await wrapper.find('.yd-flow-connection').trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBe('true')
    await wrapper.find('.yd-flow-canvas').trigger('pointerup')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBeUndefined()

    wrapper.unmount()
  })

  it('cancels an active run when readonly is toggled on and skips running nodes', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    graph.edges = [createWorkflowEdge(start.id, 'out', end.id, 'in')]
    const executor = vi.fn(() => new Promise<YdWorkflowNodeResult>(() => undefined))
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph, executor },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)

    await buttonByLabel(wrapper, ydI18n.t('flow.run')).trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.find('.baklava-node[data-status="running"]').exists()).toBe(true),
    )

    await wrapper.setProps({ readonly: true })
    await vi.waitFor(() => expect(designer.emitted('run')?.length).toBe(1))
    await settle()

    const cancelled = designer.emitted('run')?.[0]?.[0] as { status: string }
    expect(cancelled.status).toBe('cancelled')
    expect(wrapper.findAll('.baklava-node[data-status="running"]')).toHaveLength(0)
    expect(wrapper.findAll('.baklava-node[data-status="skipped"]').length).toBeGreaterThan(0)

    wrapper.unmount()
  })

  it('exposes a region root, an announced issues panel and a non-nested menu trigger', async () => {
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'a11y',
      name: 'A11y',
      // An action-only graph yields blocking errors (no start, missing config).
      // 仅含 action 的图会产生阻断错误（缺少开始节点、缺少配置）。
      nodes: [createWorkflowNode('action', { x: 0, y: 0 }, { id: 'action' })],
      edges: [],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()

    const root = wrapper.find('.yd-flow-designer')
    expect(root.attributes('role')).toBe('region')
    expect(root.attributes('aria-label')).toBeTruthy()
    expect(wrapper.find('.yd-flow-canvas [role="status"][aria-live="polite"]').exists()).toBe(true)

    const trigger = wrapper.find('.yd-flow-node-menu-button')
    expect(trigger.exists()).toBe(true)
    // The trigger sits outside the focusable node wrapper, so no interactive element nests.
    // 触发器位于可聚焦节点包装器之外，不存在交互元素嵌套。
    expect((trigger.element as HTMLElement).closest('.baklava-node')).toBeNull()
    expect((trigger.element as HTMLElement).closest('[role="button"]')).toBeNull()

    const designer = wrapper.findComponent(YdWorkflowDesigner)
    await buttonByLabel(wrapper, ydI18n.t('flow.validate')).trigger('click')
    await settle()
    const issues = wrapper.find('.yd-flow-issues')
    expect(issues.exists()).toBe(true)
    expect(issues.attributes('aria-label')).toBeTruthy()
    // The panel itself is not a live region; only the concise summary announces changes.
    // 面板本身不是实时区域；仅简洁摘要播报变化。
    expect(issues.attributes('aria-live')).toBeUndefined()
    expect(issues.attributes('aria-atomic')).toBeUndefined()
    const summary = issues.find('p.sr-only')
    expect(summary.exists()).toBe(true)
    expect(summary.attributes('aria-live')).toBe('polite')
    expect(summary.attributes('aria-atomic')).toBe('true')
    expect(summary.text()).not.toBe('')
    const validated = designer.emitted('validate')?.[0]?.[0] as Array<{ severity: string }>
    const errorCount = validated.filter((issue) => issue.severity === 'error').length
    expect(errorCount).toBeGreaterThan(0)
    expect(issues.text()).toContain(ydI18n.t('flow.errors', { count: errorCount }))
    // Issue buttons stay in the accessibility tree and keep their text and labels.
    // Issue 按钮仍留在可访问树中，并保留文本与标签。
    const issueButtons = issues.findAll('ul button')
    expect(issueButtons.length).toBeGreaterThan(0)
    for (const button of issueButtons) {
      expect(button.text().trim()).not.toBe('')
      expect(button.attributes('type')).toBe('button')
    }

    wrapper.unmount()
  })

  it('undoes node deletion and its connections as a single step', async () => {
    const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start', title: 'start' })
    const action = createWorkflowNode('action', { x: 200, y: 0 }, {
      id: 'action',
      title: 'action',
      config: { name: 'Action', params: {} },
    })
    const end = createWorkflowNode('end', { x: 400, y: 0 }, { id: 'end', title: 'end' })
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'delete-history',
      name: 'Delete history',
      nodes: [start, action, end],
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

    const actionElement = wrapper.find('.baklava-node[data-yd-node-id="action"]')
    await actionElement.trigger('focus')
    await actionElement.trigger('keydown', { key: 'Delete' })
    await settle()
    wrapper.findComponent(YdConfirmDialog).vm.$emit('confirm')
    await settle()
    expect(wrapper.findAll('.baklava-node')).toHaveLength(2)
    expect(wrapper.findAll('.yd-flow-connection')).toHaveLength(0)

    await wrapper.find('.yd-flow-designer').trigger('keydown', { key: 'z', ctrlKey: true })
    await settle()
    expect(wrapper.findAll('.baklava-node')).toHaveLength(3)
    expect(wrapper.findAll('.yd-flow-connection')).toHaveLength(2)
    // Node and derived connection removals form one snapshot. | 节点与其连带连线移除只占一个快照。
    expect(buttonByLabel(wrapper, ydI18n.t('flow.undo')).attributes('disabled')).toBeDefined()

    wrapper.unmount()
  })

  it('loads and edits a node whose config contains a circular reference without throwing', async () => {
    const cyclic: Record<string, unknown> = { name: 'Cyclic', params: {} }
    cyclic.self = cyclic
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'cyclic',
      name: 'Cyclic',
      nodes: [
        createWorkflowNode('action', { x: 0, y: 0 }, {
          id: 'action',
          title: 'Action',
          config: cyclic,
        }),
      ],
      edges: [],
    }
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: graph },
      attachTo: document.body,
    })
    await settle()
    expect(wrapper.findAll('.baklava-node')).toHaveLength(1)

    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    const fields = wrapper.findAll('.yd-flow-inspector input')
    await fields[1].setValue('Changed')
    await settle()
    const model = emittedModel(wrapper)
    expect(model.nodes[0].config.name).toBe('Changed')
    // Cyclic branches are cut with a stable marker; the projection stays JSON-safe.
    // 循环分支以稳定标记截断；投影保持 JSON 安全。
    expect(() => JSON.stringify(model)).not.toThrow()
    expect(model.nodes[0].config.self).toBeDefined()

    wrapper.unmount()
  })
})

describe('YdWorkflowDesigner minimap', () => {
  function twoNodeGraph(): YdWorkflowGraph {
    const graph = createEmptyWorkflowGraph()
    graph.edges = [
      createWorkflowEdge(graph.nodes[0].id, 'out', graph.nodes[1].id, 'in'),
    ]
    return graph
  }

  it('renders nodes, edges, selection and the viewport rectangle, and toggles or closes', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: twoNodeGraph() },
      attachTo: document.body,
    })
    await settle()

    const minimap = wrapper.find('.yd-flow-minimap')
    expect(minimap.exists()).toBe(true)
    expect(minimap.attributes('role')).toBe('group')
    expect(minimap.attributes('aria-label')).toBe(ydI18n.t('flow.minimap'))
    expect(minimap.findAll('.yd-flow-minimap-node')).toHaveLength(2)
    expect(minimap.findAll('.yd-flow-minimap-edge')).toHaveLength(1)

    const viewportRect = minimap.find('.yd-flow-minimap-viewport')
    expect(viewportRect.exists()).toBe(true)
    expectFiniteAttributes(viewportRect.element, ['x', 'y', 'width', 'height'])
    expect(Number(viewportRect.attributes('width'))).toBeGreaterThan(0)

    // Selection is mirrored into both node and edge highlights. | 选中状态同步到节点与连线高亮。
    await wrapper.find('.baklava-node').trigger('pointerdown')
    await settle()
    expect(minimap.findAll('.yd-flow-minimap-node[data-selected="true"]')).toHaveLength(1)

    await wrapper.find('.yd-flow-connection').trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-minimap-edge').attributes('data-selected')).toBe('true')

    const animated = wrapper.find('.yd-flow-inspector input[role="switch"]')
    await animated.setValue(true)
    await settle()
    expect(wrapper.find('.yd-flow-minimap-edge').attributes('data-animated')).toBe('true')

    const toggle = buttonByLabel(wrapper, ydI18n.t('flow.minimap'))
    expect(toggle.attributes('aria-pressed')).toBe('true')
    await toggle.trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(false)
    expect(buttonByLabel(wrapper, ydI18n.t('flow.minimap')).attributes('aria-pressed')).toBe('false')

    await buttonByLabel(wrapper, ydI18n.t('flow.minimap')).trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(true)

    const close = wrapper.find('.yd-flow-minimap-close')
    expect(close.attributes('aria-label')).toBe(ydI18n.t('common.close'))
    await close.trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(false)

    wrapper.unmount()
  })

  it('honours the showMinimap prop and lets the toolbar reopen it', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']), showMinimap: false },
      attachTo: document.body,
    })
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(false)
    expect(buttonByLabel(wrapper, ydI18n.t('flow.minimap')).attributes('aria-pressed')).toBe('false')

    await buttonByLabel(wrapper, ydI18n.t('flow.minimap')).trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(true)

    await wrapper.setProps({ showMinimap: true })
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(true)

    await wrapper.setProps({ showMinimap: false })
    await settle()
    expect(wrapper.find('.yd-flow-minimap').exists()).toBe(false)

    wrapper.unmount()
  })

  it('centres the canvas on a minimap click and pointer drag without changing zoom or clearing selection', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: twoNodeGraph() },
      attachTo: document.body,
    })
    await settle()
    const liveGraph = liveGraphOf(wrapper)
    expect(liveGraph.scaling).toBe(1)

    await wrapper.find('.yd-flow-connection').trigger('click')
    await settle()
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBe('true')

    const svg = wrapper.find('.yd-flow-minimap-svg')
    mockMinimapRect(svg.element)

    // Canvas metrics fall back to 800x600 in jsdom. A single 240x96 node maps its
    // centre to SVG (84, 56), so centring it needs panning (280, 252).
    // jsdom 中画布回退为 800x600。单个 240x96 节点中心映射到 SVG (84,56)，
    // 因此居中需要平移 (280, 252)。
    const single = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const singleSvg = single.find('.yd-flow-minimap-svg')
    mockMinimapRect(singleSvg.element)
    dispatchPointer(singleSvg.element, 'pointerdown', 84, 56)
    dispatchPointer(window, 'pointerup', 84, 56)
    await settle()
    const singleGraph = liveGraphOf(single)
    expect(singleGraph.scaling).toBe(1)
    expect(singleGraph.panning.x).toBeCloseTo(280, 3)
    expect(singleGraph.panning.y).toBeCloseTo(252, 3)
    single.unmount()

    dispatchPointer(svg.element, 'pointerdown', 150, 90)
    await settle()
    const afterDown = { ...liveGraph.panning }
    expect(liveGraph.scaling).toBe(1)
    expect(Number.isFinite(afterDown.x)).toBe(true)
    expect(Number.isFinite(afterDown.y)).toBe(true)

    dispatchPointer(window, 'pointermove', 40, 30)
    await settle()
    expect(liveGraph.panning.x).not.toBeCloseTo(afterDown.x, 3)
    expect(liveGraph.scaling).toBe(1)

    dispatchPointer(window, 'pointerup', 40, 30)
    await settle()
    // Plain clicks (keyboard/programmatic activation and synthetic tests) also re-centre.
    // 普通点击（键盘/程序激活与合成测试）同样重新居中。
    const beforeClick = { ...liveGraph.panning }
    await svg.trigger('click', { clientX: 20, clientY: 20 })
    await settle()
    expect(liveGraph.panning.x).not.toBeCloseTo(beforeClick.x, 3)
    expect(liveGraph.scaling).toBe(1)
    // Pointer navigation must not reach the canvas background clear-selection path.
    // 指针导航不得触发画布背景的清除选中路径。
    expect(wrapper.find('.yd-flow-connection').attributes('data-selected')).toBe('true')

    wrapper.unmount()
  })

  it('supports keyboard centring with Enter and Space', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const liveGraph = liveGraphOf(wrapper)
    const svg = wrapper.find('.yd-flow-minimap-svg')
    expect(svg.attributes('role')).toBe('button')
    expect(svg.attributes('tabindex')).toBe('0')
    expect(svg.attributes('aria-label')).toBe(ydI18n.t('flow.minimap'))
    expect(svg.element.querySelector('button')).toBeNull()

    await svg.trigger('keydown', { key: 'Enter' })
    await settle()
    expect(liveGraph.panning.x).toBeCloseTo(280, 3)
    expect(liveGraph.panning.y).toBeCloseTo(252, 3)

    liveGraph.panning = { x: 0, y: 0 }
    await settle()
    await svg.trigger('keydown', { key: ' ' })
    await settle()
    expect(liveGraph.panning.x).toBeCloseTo(280, 3)
    expect(liveGraph.panning.y).toBeCloseTo(252, 3)

    wrapper.unmount()
  })

  it('keeps empty, single-node and extreme-coordinate geometry free of NaN and Infinity', async () => {
    const empty: YdWorkflowGraph = { version: 1, id: 'empty', name: '', nodes: [], edges: [] }
    const emptyWrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: empty },
      attachTo: document.body,
    })
    await settle()
    expect(emptyWrapper.find('.yd-flow-minimap').exists()).toBe(true)
    expect(emptyWrapper.findAll('.yd-flow-minimap-node')).toHaveLength(0)
    expect(emptyWrapper.findAll('.yd-flow-minimap-edge')).toHaveLength(0)
    expect(emptyWrapper.find('.yd-flow-minimap-viewport').exists()).toBe(false)
    expect(emptyWrapper.find('.yd-flow-minimap-svg').element.outerHTML).not.toMatch(/NaN|Infinity/)
    emptyWrapper.unmount()

    const singleWrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const singleNode = singleWrapper.find('.yd-flow-minimap-node')
    expect(Number(singleNode.attributes('width'))).toBeGreaterThan(0)
    expect(Number(singleNode.attributes('height'))).toBeGreaterThan(0)
    expectFiniteAttributes(singleNode.element, ['x', 'y', 'width', 'height'])
    expectFiniteAttributes(
      singleWrapper.find('.yd-flow-minimap-viewport').element,
      ['x', 'y', 'width', 'height'],
    )
    singleWrapper.unmount()

    const extreme: YdWorkflowGraph = {
      version: 1,
      id: 'extreme',
      name: 'Extreme',
      nodes: [
        createWorkflowNode('start', { x: Number.POSITIVE_INFINITY, y: Number.NEGATIVE_INFINITY }, { id: 'inf' }),
        createWorkflowNode('end', { x: -1e9, y: 1e9 }, { id: 'huge' }),
      ],
      edges: [createWorkflowEdge('inf', 'out', 'huge', 'in')],
    }
    const extremeWrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: extreme, viewport: { scale: 1, x: -1e9, y: 1e9 } },
      attachTo: document.body,
    })
    await settle()
    expect(extremeWrapper.find('.yd-flow-minimap-svg').element.outerHTML).not.toMatch(/NaN|Infinity/)
    for (const node of extremeWrapper.findAll('.yd-flow-minimap-node')) {
      expectFiniteAttributes(node.element, ['x', 'y', 'width', 'height'])
    }
    const extremeEdge = extremeWrapper.find('.yd-flow-minimap-edge')
    expectFiniteAttributes(extremeEdge.element, ['x1', 'y1', 'x2', 'y2'])
    expectFiniteAttributes(
      extremeWrapper.find('.yd-flow-minimap-viewport').element,
      ['x', 'y', 'width', 'height'],
    )
    const liveGraph = liveGraphOf(extremeWrapper)
    expect(Number.isFinite(liveGraph.panning.x)).toBe(true)
    expect(Number.isFinite(liveGraph.panning.y)).toBe(true)
    expect(Math.abs(liveGraph.panning.x)).toBeLessThanOrEqual(1e6)
    expect(Math.abs(liveGraph.panning.y)).toBeLessThanOrEqual(1e6)
    extremeWrapper.unmount()
  })

  it('updates the viewport rectangle when the graph zooms or pans', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: { modelValue: sampleGraph(['start']) },
      attachTo: document.body,
    })
    await settle()
    const liveGraph = liveGraphOf(wrapper)

    const initial = wrapper.find('.yd-flow-minimap-viewport')
    const initialWidth = Number(initial.attributes('width'))

    await buttonByLabel(wrapper, ydI18n.t('flow.zoom_in')).trigger('click')
    await settle()
    const zoomed = wrapper.find('.yd-flow-minimap-viewport')
    expect(liveGraph.scaling).toBeCloseTo(1.2, 5)
    expect(Number(zoomed.attributes('width'))).toBeLessThan(initialWidth)

    const beforePanX = Number(zoomed.attributes('x'))
    liveGraph.panning = { x: -100, y: -50 }
    await settle()
    const panned = wrapper.find('.yd-flow-minimap-viewport')
    expect(Number(panned.attributes('x'))).not.toBeCloseTo(beforePanX, 3)
    expectFiniteAttributes(panned.element, ['x', 'y', 'width', 'height'])

    wrapper.unmount()
  })
})

describe('YdWorkflowDesigner controlled viewport', () => {
  it('applies a controlled viewport to Baklava scaling and panning', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: sampleGraph(['start']),
        viewport: { scale: 1.5, x: 12, y: 24 },
      },
      attachTo: document.body,
    })
    await settle()

    const liveGraph = liveGraphOf(wrapper)
    expect(liveGraph.scaling).toBeCloseTo(1.5, 5)
    // Baklava panning is screen translation divided by scale. | Baklava 平移量是屏幕位移除以缩放。
    expect(liveGraph.panning).toEqual({ x: 8, y: 16 })
    expect(wrapper.find('.yd-flow-toolbar .yd-numeric').text()).toBe('150%')

    wrapper.unmount()
  })

  it('emits viewport changes for user zoom and pan without echoing controlled props', async () => {
    const wrapper = mount(YdWorkflowDesigner, {
      props: {
        modelValue: sampleGraph(['start']),
        viewport: { scale: 1, x: 0, y: 0 },
      },
      attachTo: document.body,
    })
    await settle()
    const designer = wrapper.findComponent(YdWorkflowDesigner)
    expect(designer.emitted('update:viewport')).toBeUndefined()

    await buttonByLabel(wrapper, ydI18n.t('flow.zoom_in')).trigger('click')
    await settle()
    const updates = designer.emitted('update:viewport') as
      | Array<[{ scale: number; x: number; y: number }]>
      | undefined
    const changes = designer.emitted('viewport-change') as
      | Array<[{ scale: number; x: number; y: number }]>
      | undefined
    expect(updates?.at(-1)?.[0].scale).toBeCloseTo(1.2, 5)
    expect(changes?.at(-1)?.[0]).toEqual(updates?.at(-1)?.[0])

    // Applying a host-controlled update does not echo the same values back.
    // 应用宿主受控更新时不得回声相同数值。
    const before = updates?.length ?? 0
    await wrapper.setProps({ viewport: { scale: 1, x: 50, y: 60 } })
    await settle()
    expect(liveGraphOf(wrapper).scaling).toBe(1)
    expect(liveGraphOf(wrapper).panning).toEqual({ x: 50, y: 60 })
    expect(designer.emitted('update:viewport')?.length ?? 0).toBe(before)

    // Host values are sanitised and clamped. | 宿主数值会清洗并钳制。
    await wrapper.setProps({ viewport: { scale: 5, x: 100, y: -100 } })
    await settle()
    expect(liveGraphOf(wrapper).scaling).toBe(2)
    expect(liveGraphOf(wrapper).panning).toEqual({ x: 50, y: -50 })

    wrapper.unmount()
  })
})