/*
 * Workflow designer model synchronization regression tests.
 * 工作流设计器模型同步回归测试。
 */
import { mount, type VueWrapper } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, reactive, ref } from 'vue'
import {
  createWorkflowNode,
  type YdWorkflowGraph,
  type YdWorkflowNode,
} from '@yd-uikit/headless'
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
})