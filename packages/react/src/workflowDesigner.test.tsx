/*
 * React workflow designer interaction, execution and JSON I/O regression tests.
 * React 工作流设计器交互、执行与 JSON 导入导出回归测试。
 */
import {
  BUILTIN_WORKFLOW_NODES,
  createWorkflowEdge,
  createWorkflowNode,
  type YdWorkflowEdge,
  type YdWorkflowExecutor,
  type YdWorkflowGraph,
  type YdWorkflowNode,
} from '@yd-uikit/headless'
import { act } from 'react'
import type { ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { expectNoSeriousA11yViolations } from '../../../test/a11y'
import { YdProvider } from './provider'
import { YdWorkflowDesigner } from './workflowDesigner'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(ui: ReactElement): Promise<Mounted> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => {
    root.render(
      <YdProvider locale="zh-CN" persist={false} withToasts={false}>
        {ui}
      </YdProvider>,
    )
  })
  return { container, root }
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

async function settle(delay = 0): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, delay))
  })
}

function makeGraph(nodes: YdWorkflowNode[], edges: YdWorkflowEdge[] = []): YdWorkflowGraph {
  return { version: 1, id: 'wf', name: '示例工作流', nodes, edges }
}

function startNode(x = 40, y = 40): YdWorkflowNode {
  return createWorkflowNode('start', { x, y }, { id: 'n-start', title: '开始' })
}

function endNode(x = 420, y = 40): YdWorkflowNode {
  return createWorkflowNode('end', { x, y }, { id: 'n-end', title: '结束' })
}

function validGraph(): YdWorkflowGraph {
  const edge = { ...createWorkflowEdge('n-start', 'out', 'n-end', 'in'), id: 'e-1' }
  return makeGraph([startNode(), endNode()], [edge])
}

function click(target: Element): void {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

function keydown(target: EventTarget, key: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  )
}

function wheel(
  target: EventTarget,
  init: { deltaY?: number; clientX?: number; clientY?: number; ctrlKey?: boolean } = {},
): void {
  target.dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: init.deltaY ?? 0,
      clientX: init.clientX ?? 0,
      clientY: init.clientY ?? 0,
      ctrlKey: init.ctrlKey ?? false,
    }),
  )
}

function pointer(
  target: EventTarget,
  type: string,
  init: { clientX?: number; clientY?: number } = {},
): void {
  const PointerConstructor =
    (window as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent
  const event = new PointerConstructor(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  })
  if (!('pointerId' in event)) {
    Object.defineProperty(event, 'pointerId', { value: 1 })
  }
  target.dispatchEvent(event)
}

function buttonByLabel(container: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
    (candidate) => candidate.getAttribute('aria-label') === label,
  )
  if (!button) throw new Error(`button not found: ${label}`)
  return button
}

function setFieldValue(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  setter?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
}

function nodeElement(container: ParentNode, id: string): HTMLElement {
  const node = container.querySelector<HTMLElement>(`[data-yd-node-id="${id}"]`)
  if (!node) throw new Error(`node not found: ${id}`)
  return node
}

function edgeElement(container: ParentNode, id: string): Element {
  const edge = container.querySelector(`[data-yd-edge-id="${id}"]`)
  if (!edge) throw new Error(`edge not found: ${id}`)
  return edge
}

function stageElement(container: ParentNode): HTMLElement {
  const stage = container.querySelector<HTMLElement>('.yd-flow-stage')
  if (!stage) throw new Error('stage not found')
  return stage
}

function zoomValue(container: ParentNode): string {
  return container.querySelector('.yd-flow-zoom-value')?.textContent ?? ''
}

function canvasElement(container: ParentNode): HTMLElement {
  const canvas = container.querySelector<HTMLElement>('.yd-flow-canvas')
  if (!canvas) throw new Error('canvas not found')
  return canvas
}

function transformScale(transform: string): number {
  const match = /scale\(([^)]+)\)/.exec(transform)
  return match ? Number.parseFloat(match[1] ?? '0') : 1
}

async function confirmNodeDeletion(): Promise<void> {
  const dialog = document.querySelector('[role="dialog"]')
  if (!dialog) throw new Error('confirm dialog not found')
  const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
  const confirm = buttons[buttons.length - 1]
  if (!confirm) throw new Error('confirm button not found')
  await act(async () => click(confirm))
  await settle()
}

describe('YdWorkflowDesigner rendering and palette', () => {
  it('renders a labelled canvas with nodes, edges and the built-in palette', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onChange={onChange} ariaLabel="Designer" />,
    )

    const designer = container.querySelector('.yd-flow-designer')
    expect(designer).not.toBeNull()
    expect(designer?.getAttribute('role')).toBe('region')
    expect(designer?.getAttribute('aria-label')).toBe('Designer')
    expect(container.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('工作流画布')
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)
    expect(container.querySelectorAll('.yd-flow-palette-item')).toHaveLength(
      BUILTIN_WORKFLOW_NODES.length,
    )
    expect(container.querySelector('.yd-flow-footer')?.textContent).toContain('2')
    expect(onChange).not.toHaveBeenCalled()
    await expectNoSeriousA11yViolations(container)
  })

  it('adds a node from the palette and emits the updated graph', async () => {
    const onChange = vi.fn()
    const { container } = await mount(<YdWorkflowDesigner onChange={onChange} />)

    const item = container.querySelector<HTMLButtonElement>('[data-yd-definition="agent"]')
    expect(item).not.toBeNull()
    await act(async () => click(item as Element))
    await settle()

    const agent = container.querySelector('[data-node-type="agent"]')
    expect(agent).not.toBeNull()
    expect(agent?.getAttribute('aria-pressed')).toBe('true')
    expect(onChange).toHaveBeenCalledTimes(1)
    const emitted = onChange.mock.calls[0]?.[0] as YdWorkflowGraph
    expect(emitted.nodes).toHaveLength(3)
    expect(emitted.nodes.some((node) => node.type === 'agent' && node.title === '智能体')).toBe(
      true,
    )
  })

  it('filters the palette by search text', async () => {
    const { container } = await mount(<YdWorkflowDesigner />)
    const search = container.querySelector<HTMLInputElement>('.yd-flow-palette-search input')
    expect(search).not.toBeNull()
    await act(async () => setFieldValue(search as HTMLInputElement, 'webhook'))
    await settle()
    expect(container.querySelectorAll('.yd-flow-palette-item')).toHaveLength(1)
    expect(container.querySelector('[data-yd-definition="webhook"]')).not.toBeNull()
  })
})

describe('YdWorkflowDesigner canvas interaction', () => {
  it('drags a node and commits its position once on pointerup', async () => {
    const onChange = vi.fn()
    const graph = makeGraph([
      createWorkflowNode('start', { x: 20, y: 30 }, { id: 'n-start', title: '开始' }),
    ])
    const { container } = await mount(<YdWorkflowDesigner value={graph} onChange={onChange} />)
    const node = nodeElement(container, 'n-start')

    await act(async () => {
      pointer(node, 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 110, clientY: 60 })
      pointer(window, 'pointerup', { clientX: 110, clientY: 60 })
    })
    await settle()

    expect(onChange).toHaveBeenCalledTimes(1)
    const emitted = onChange.mock.calls[0]?.[0] as YdWorkflowGraph
    expect(emitted.nodes[0]?.position).toEqual({ x: 120, y: 80 })
    expect(node.style.left).toBe('120px')
    expect(node.style.top).toBe('80px')
  })

  it('selects nodes and edges and shows their inspector properties', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const start = nodeElement(container, 'n-start')
    const edge = edgeElement(container, 'e-1')

    await act(async () => pointer(start, 'pointerdown', { clientX: 5, clientY: 5 }))
    await settle()
    expect(start.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector<HTMLInputElement>('input[value="开始"]')).not.toBeNull()
    expect(container.querySelector('.yd-flow-inspector')).not.toBeNull()

    await act(async () => click(edge))
    await settle()
    expect(edge.getAttribute('aria-pressed')).toBe('true')
    expect(start.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('.yd-flow-inspector')?.textContent).toContain('连线属性')
  })

  it('creates an edge by clicking an output port and an input port', async () => {
    const onChange = vi.fn()
    const graph = makeGraph([startNode(), endNode()])
    const { container } = await mount(<YdWorkflowDesigner value={graph} onChange={onChange} />)
    const output = container.querySelector(
      '[data-yd-port-node="n-start"][data-yd-port-direction="out"]',
    )
    const input = container.querySelector(
      '[data-yd-port-node="n-end"][data-yd-port-direction="in"]',
    )
    expect(output).not.toBeNull()
    expect(input).not.toBeNull()

    await act(async () => {
      click(output as Element)
      click(input as Element)
    })
    await settle()

    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)
    const emitted = onChange.mock.calls[0]?.[0] as YdWorkflowGraph
    expect(emitted.edges).toHaveLength(1)
    expect(emitted.edges[0]).toMatchObject({
      source: 'n-start',
      sourcePort: 'out',
      target: 'n-end',
      targetPort: 'in',
    })
  })

  it('creates an edge by dragging from an output port to an input port', async () => {
    const graph = makeGraph([startNode(), endNode()])
    const { container } = await mount(<YdWorkflowDesigner value={graph} />)
    const output = container.querySelector(
      '[data-yd-port-node="n-start"][data-yd-port-direction="out"]',
    )
    const input = container.querySelector(
      '[data-yd-port-node="n-end"][data-yd-port-direction="in"]',
    )

    await act(async () => {
      pointer(output as Element, 'pointerdown', { clientX: 250, clientY: 76 })
      pointer(input as Element, 'pointerup', { clientX: 420, clientY: 76 })
    })
    await settle()

    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)
  })

  it('deletes a node after confirmation and removes its incident edges', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onChange={onChange} />,
    )
    const start = nodeElement(container, 'n-start')

    await act(async () => keydown(start, 'Delete'))
    await settle()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()

    await confirmNodeDeletion()
    expect(container.querySelector('[data-yd-node-id="n-start"]')).toBeNull()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(1)
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(0)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('deletes a selected edge without confirmation', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onChange={onChange} />,
    )
    const edge = edgeElement(container, 'e-1')

    await act(async () => {
      click(edge)
      keydown(edge, 'Delete')
    })
    await settle()

    expect(container.querySelector('[data-yd-edge-id="e-1"]')).toBeNull()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('moves roving focus with arrow keys and selects with Enter/Escape', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const start = nodeElement(container, 'n-start')
    const end = nodeElement(container, 'n-end')

    await act(async () => start.focus())
    expect(start.tabIndex).toBe(0)
    expect(end.tabIndex).toBe(-1)

    await act(async () => keydown(start, 'ArrowDown'))
    await settle()
    expect(document.activeElement).toBe(end)
    expect(end.tabIndex).toBe(0)

    await act(async () => keydown(end, 'Enter'))
    await settle()
    expect(end.getAttribute('aria-pressed')).toBe('true')

    await act(async () => keydown(end, 'Escape'))
    await settle()
    expect(end.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('YdWorkflowDesigner readonly mode', () => {
  it('keeps selection but disables editing, dragging, deletion and onChange', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} readonly onChange={onChange} />,
    )
    const designer = container.querySelector('.yd-flow-designer')
    expect(designer?.getAttribute('data-readonly')).toBe('true')
    expect(container.querySelector('.yd-flow-readonly-badge')?.textContent).toContain('只读')
    expect(
      container.querySelector<HTMLButtonElement>('[data-yd-definition="agent"]')?.disabled,
    ).toBe(true)
    expect(buttonByLabel(container, '运行').disabled).toBe(true)
    expect(
      container.querySelector<HTMLButtonElement>(
        '[data-yd-port-node="n-start"][data-yd-port-direction="out"]',
      )?.disabled,
    ).toBe(true)

    const start = nodeElement(container, 'n-start')
    await act(async () => pointer(start, 'pointerdown', { clientX: 5, clientY: 5 }))
    await settle()
    expect(start.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      pointer(start, 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 200, clientY: 200 })
      pointer(window, 'pointerup', { clientX: 200, clientY: 200 })
      keydown(start, 'Delete')
    })
    await settle()

    expect(start.style.left).toBe('40px')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('YdWorkflowDesigner validation', () => {
  it('shows warnings without treating them as success', async () => {
    const { container } = await mount(
      <YdWorkflowDesigner value={makeGraph([startNode(), endNode()])} />,
    )
    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()

    const panel = container.querySelector('.yd-flow-issues')
    expect(panel).not.toBeNull()
    expect(container.querySelector('.yd-flow-issue[data-severity="warning"]')).not.toBeNull()
    expect(container.querySelector('.yd-flow-issue[data-severity="error"]')).toBeNull()
    expect(panel?.textContent).toContain('个警告')
    expect(panel?.textContent).not.toContain('工作流结构有效')
  })

  it('shows errors, blocks running and localises missing config', async () => {
    const action = createWorkflowNode(
      'action',
      { x: 300, y: 40 },
      { id: 'n-action', title: '动作' },
    )
    const { container } = await mount(
      <YdWorkflowDesigner value={makeGraph([startNode(), action])} />,
    )

    expect(buttonByLabel(container, '运行').disabled).toBe(true)
    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()

    const issue = container.querySelector('.yd-flow-issue[data-severity="error"]')
    expect(issue).not.toBeNull()
    expect(issue?.textContent).toContain('缺少必填配置')
    expect(container.querySelector('.yd-flow-issues')?.textContent).toContain('个错误')

    await act(async () => click(issue as Element))
    await settle()
    expect(nodeElement(container, 'n-action').getAttribute('aria-pressed')).toBe('true')
  })

  it('shows the success state for a valid graph', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()

    expect(container.querySelector('.yd-flow-issues')?.textContent).toContain('工作流结构有效')
    expect(container.querySelector('.yd-flow-issue')).toBeNull()
    expect(buttonByLabel(container, '运行').disabled).toBe(false)
  })
})

describe('YdWorkflowDesigner execution', () => {
  it('runs a valid graph, records executor logs and applies success statuses', async () => {
    const onChange = vi.fn()
    const executor: YdWorkflowExecutor = (context) => {
      context.log('node-log')
      return { status: 'success', output: { node: context.node.id } }
    }
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} onChange={onChange} />,
    )

    await act(async () => {
      click(buttonByLabel(container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(nodeElement(container, 'n-start').getAttribute('data-status')).toBe('success')
    expect(nodeElement(container, 'n-end').getAttribute('data-status')).toBe('success')
    expect(container.querySelector('.yd-flow-log')?.textContent).toContain('node-log')
    expect(container.querySelector('.yd-flow-log')?.textContent).toContain('工作流执行完成')
    expect(onChange).toHaveBeenCalled()
    const emitted = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0] as YdWorkflowGraph
    expect(emitted.nodes.every((node) => node.status === 'success')).toBe(true)
    expect(buttonByLabel(container, '运行').disabled).toBe(false)
  })

  it('surfaces failure reasons and releases the run button', async () => {
    const executor: YdWorkflowExecutor = () => ({
      status: 'failed',
      message: 'boom',
    })
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} />,
    )

    await act(async () => {
      click(buttonByLabel(container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(nodeElement(container, 'n-start').getAttribute('data-status')).toBe('failed')
    expect(nodeElement(container, 'n-start').textContent).toContain('boom')
    expect(container.querySelector('.yd-flow-log')?.textContent).toContain('boom')
    expect(container.querySelector('.yd-flow-log')?.textContent).toContain('工作流执行失败')
    expect(buttonByLabel(container, '运行')).not.toBeNull()
  })

  it('stops a running workflow and clears running node statuses', async () => {
    const executor: YdWorkflowExecutor = (context) =>
      new Promise((resolve) => {
        context.signal.addEventListener('abort', () => resolve({ status: 'skipped' }), {
          once: true,
        })
      })
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} />,
    )

    await act(async () => {
      click(buttonByLabel(container, '运行'))
    })
    await settle(0)
    expect(container.querySelector('.yd-flow-running')).not.toBeNull()

    await act(async () => {
      click(buttonByLabel(container, '停止'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).toBeNull()
    expect(nodeElement(container, 'n-start').getAttribute('data-status')).toBe('skipped')
    expect(buttonByLabel(container, '运行')).not.toBeNull()
  })
})

describe('YdWorkflowDesigner JSON import and export', () => {
  it('exports serialized JSON through the headless download helper', async () => {
    const blobs: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return 'blob:workflow'
    })
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    await act(async () => click(buttonByLabel(container, '导出 JSON')))
    await settle()

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const text = await (blobs[0] as Blob).text()
    expect(text).toContain('"version": 1')
    expect(text).toContain('"id": "n-start"')
    expect(text).toContain('"edges"')
  })

  it('imports a normalized graph and emits it', async () => {
    const onChange = vi.fn()
    const imported = makeGraph(
      [createWorkflowNode('start', { x: 10, y: 10 }, { id: 'import-start', title: '导入开始' })],
      [],
    )
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onChange={onChange} />,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(input).not.toBeNull()
    const file = new File([JSON.stringify(imported)], 'workflow.json', {
      type: 'application/json',
    })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })

    await act(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector('[data-yd-node-id="import-start"]')).not.toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect((onChange.mock.calls[0]?.[0] as YdWorkflowGraph).name).toBe('示例工作流')
  })

  it('rejects invalid JSON without replacing the current graph', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onChange={onChange} />,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File(['{ not json'], 'bad.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })

    await act(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('JSON 格式无效')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('rejects oversized files before reading them', async () => {
    const onChange = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onChange={onChange} />,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File(['{}'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(file, 'size', { configurable: true, value: 5 * 1024 * 1024 + 1 })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })

    await act(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('校验未通过')
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('YdWorkflowDesigner viewport', () => {
  it('zooms with toolbar buttons, percentage reset, keyboard and wheel', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const stage = stageElement(container)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    expect(zoomValue(container)).toBe('100%')

    await act(async () => click(buttonByLabel(container, '放大')))
    await settle()
    expect(zoomValue(container)).toBe('120%')
    expect(stage.style.transform).toContain('scale(1.2)')

    await act(async () => click(buttonByLabel(container, '缩小')))
    await settle()
    expect(zoomValue(container)).toBe('100%')

    await act(async () => keydown(designer, '+'))
    await settle()
    expect(zoomValue(container)).toBe('120%')

    await act(async () => keydown(designer, '0'))
    await settle()
    expect(zoomValue(container)).toBe('100%')

    const canvas = canvasElement(container)
    await act(async () => wheel(canvas, { deltaY: -120, clientX: 120, clientY: 90 }))
    await settle()
    expect(zoomValue(container)).toBe('120%')

    // Ctrl/Cmd + wheel zooms as well instead of triggering browser zoom.
    // Ctrl/Cmd + 滚轮同样缩放，而不触发浏览器缩放。
    await act(async () => wheel(canvas, { deltaY: -120, clientX: 120, clientY: 90, ctrlKey: true }))
    await settle()
    expect(zoomValue(container)).toBe('144%')
  })

  it('pans by dragging the canvas background', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const canvas = canvasElement(container)
    const stage = stageElement(container)

    await act(async () => {
      pointer(canvas, 'pointerdown', { clientX: 100, clientY: 100 })
      pointer(window, 'pointermove', { clientX: 160, clientY: 130 })
      pointer(window, 'pointerup', { clientX: 160, clientY: 130 })
    })
    await settle()

    expect(stage.style.transform).toContain('translate(60px, 30px)')
    expect(zoomValue(container)).toBe('100%')
  })

  it('fits all nodes into the canvas with padding', async () => {
    const graph = makeGraph([startNode(0, 0), endNode(1000, 500)])
    const { container } = await mount(<YdWorkflowDesigner value={graph} />)
    const stage = stageElement(container)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement

    await act(async () => click(buttonByLabel(container, '适应画布')))
    await settle()
    const scale = transformScale(stage.style.transform)
    expect(scale).toBeGreaterThan(0.5)
    expect(scale).toBeLessThan(0.53)
    expect(zoomValue(container)).toBe('52%')

    // The F shortcut performs the same fit from any zoom level. | F 快捷键在任意缩放下执行相同适配。
    await act(async () => click(buttonByLabel(container, '放大')))
    await settle()
    expect(zoomValue(container)).not.toBe('52%')
    await act(async () => keydown(designer, 'f'))
    await settle()
    expect(zoomValue(container)).toBe('52%')
  })

  it('clamps zoom between 25% and 200%', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const zoomIn = buttonByLabel(container, '放大')
    const zoomOut = buttonByLabel(container, '缩小')

    await act(async () => {
      for (let index = 0; index < 10; index += 1) click(zoomIn)
    })
    await settle()
    expect(zoomValue(container)).toBe('200%')

    await act(async () => {
      for (let index = 0; index < 20; index += 1) click(zoomOut)
    })
    await settle()
    expect(zoomValue(container)).toBe('25%')
  })
})

describe('YdWorkflowDesigner auto layout and history', () => {
  it('auto lays out with the L shortcut, keeps selection and undoes', async () => {
    const graph = makeGraph(
      [
        createWorkflowNode('start', { x: 600, y: 600 }, { id: 'n-start', title: '开始' }),
        createWorkflowNode('end', { x: 900, y: 20 }, { id: 'n-end', title: '结束' }),
      ],
      [{ ...createWorkflowEdge('n-start', 'out', 'n-end', 'in'), id: 'e-layout' }],
    )
    const { container } = await mount(<YdWorkflowDesigner value={graph} />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement

    await act(async () => {
      pointer(nodeElement(container, 'n-end'), 'pointerdown', { clientX: 5, clientY: 5 })
      pointer(window, 'pointerup', { clientX: 5, clientY: 5 })
    })
    await settle()
    expect(nodeElement(container, 'n-end').getAttribute('aria-pressed')).toBe('true')

    await act(async () => keydown(designer, 'l'))
    await settle()

    const start = nodeElement(container, 'n-start')
    const end = nodeElement(container, 'n-end')
    expect(start.style.left).toBe('80px')
    expect(start.style.top).toBe('80px')
    expect(end.style.left).toBe('80px')
    expect(Number.parseFloat(end.style.top)).toBeGreaterThan(Number.parseFloat(start.style.top))
    expect(end.getAttribute('aria-pressed')).toBe('true')

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(start.style.left).toBe('600px')
    expect(start.style.top).toBe('600px')
    expect(end.style.left).toBe('900px')

    await act(async () => keydown(designer, 'z', { ctrlKey: true, shiftKey: true }))
    await settle()
    expect(start.style.left).toBe('80px')
  })

  it('undoes and redoes node creation from the palette', async () => {
    const { container } = await mount(<YdWorkflowDesigner />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    const agent = container.querySelector<HTMLButtonElement>('[data-yd-definition="agent"]')

    await act(async () => click(agent as Element))
    await settle()
    // The empty graph starts with the built-in start and end nodes. | 空图自带开始与结束节点。
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(3)
    expect(buttonByLabel(container, '撤销').disabled).toBe(false)

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)

    await act(async () => keydown(designer, 'z', { ctrlKey: true, shiftKey: true }))
    await settle()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(3)

    await act(async () => click(buttonByLabel(container, '撤销')))
    await settle()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)

    await act(async () => click(buttonByLabel(container, '重做')))
    await settle()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(3)
  })

  it('undoes a node drag position', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    const start = nodeElement(container, 'n-start')
    expect(start.style.left).toBe('40px')

    await act(async () => {
      pointer(start, 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 110, clientY: 60 })
      pointer(window, 'pointerup', { clientX: 110, clientY: 60 })
    })
    await settle()
    expect(start.style.left).toBe('140px')
    expect(start.style.top).toBe('90px')

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(start.style.left).toBe('40px')
    expect(start.style.top).toBe('40px')

    await act(async () => keydown(designer, 'z', { ctrlKey: true, shiftKey: true }))
    await settle()
    expect(start.style.left).toBe('140px')
  })

  it('undoes title and edge property edits', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement

    await act(async () => {
      pointer(nodeElement(container, 'n-start'), 'pointerdown', { clientX: 5, clientY: 5 })
      pointer(window, 'pointerup', { clientX: 5, clientY: 5 })
    })
    await settle()
    const titleInput = container.querySelector<HTMLInputElement>('input[value="开始"]')
    expect(titleInput).not.toBeNull()
    await act(async () => setFieldValue(titleInput as HTMLInputElement, '新的开始'))
    await settle()
    expect(nodeElement(container, 'n-start').textContent).toContain('新的开始')

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(nodeElement(container, 'n-start').textContent).toContain('开始')
    expect(nodeElement(container, 'n-start').textContent).not.toContain('新的开始')

    const edge = edgeElement(container, 'e-1')
    await act(async () => click(edge))
    await settle()
    const animated = container.querySelector<HTMLInputElement>(
      '.yd-flow-inspector input[role="switch"]',
    )
    expect(animated).not.toBeNull()
    await act(async () => click(animated as Element))
    await settle()
    expect(edgeElement(container, 'e-1').getAttribute('data-animated')).toBe('true')

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(edgeElement(container, 'e-1').getAttribute('data-animated')).toBeNull()
  })

  it('undoes edge creation and deletion', async () => {
    const graph = makeGraph([startNode(), endNode()])
    const { container } = await mount(<YdWorkflowDesigner value={graph} />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    const output = container.querySelector(
      '[data-yd-port-node="n-start"][data-yd-port-direction="out"]',
    )
    const input = container.querySelector(
      '[data-yd-port-node="n-end"][data-yd-port-direction="in"]',
    )

    await act(async () => {
      click(output as Element)
      click(input as Element)
    })
    await settle()
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(0)

    await act(async () => keydown(designer, 'z', { ctrlKey: true, shiftKey: true }))
    await settle()
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)

    const edge = container.querySelector('.yd-flow-connection')
    await act(async () => {
      click(edge as Element)
      keydown(edge as Element, 'Delete')
    })
    await settle()
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(0)

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)
  })

  it('undoes node deletion after confirmation', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    const start = nodeElement(container, 'n-start')

    await act(async () => keydown(start, 'Delete'))
    await settle()
    await confirmNodeDeletion()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(1)
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(0)

    await act(async () => keydown(designer, 'z', { ctrlKey: true }))
    await settle()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(1)
  })

  it('caps undo history at 50 steps', async () => {
    const { container } = await mount(<YdWorkflowDesigner />)
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    const agent = container.querySelector<HTMLButtonElement>('[data-yd-definition="agent"]')

    await act(async () => {
      for (let index = 0; index < 55; index += 1) click(agent as Element)
    })
    await settle()
    // Empty graphs start with two nodes. | 空图初始有 2 个节点。
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(57)

    await act(async () => {
      for (let index = 0; index < 55; index += 1) keydown(designer, 'z', { ctrlKey: true })
    })
    await settle()
    // Only the newest 50 snapshots remain, so five additions cannot be undone.
    // 仅保留最新 50 个快照，因此 5 次新增无法再撤销。
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(7)
  })

  it('disables undo, redo and auto layout in read-only mode', async () => {
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} readonly />,
    )
    const designer = container.querySelector('.yd-flow-designer') as HTMLElement
    const start = nodeElement(container, 'n-start')
    expect(buttonByLabel(container, '撤销').disabled).toBe(true)
    expect(buttonByLabel(container, '重做').disabled).toBe(true)
    expect(buttonByLabel(container, '自动布局').disabled).toBe(true)

    await act(async () => keydown(designer, 'l'))
    await settle()
    expect(start.style.left).toBe('40px')
    expect(start.style.top).toBe('40px')
  })
})

describe('YdWorkflowDesigner minimap', () => {
  it('shows nodes and the viewport, closes, reopens and re-centres the canvas', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const minimap = container.querySelector('.yd-flow-minimap')
    expect(minimap).not.toBeNull()
    expect(minimap?.querySelectorAll('.yd-flow-minimap-node')).toHaveLength(2)
    expect(minimap?.querySelector('.yd-flow-minimap-viewport')).not.toBeNull()

    await act(async () =>
      click(container.querySelector('.yd-flow-minimap-close') as Element),
    )
    await settle()
    expect(container.querySelector('.yd-flow-minimap')).toBeNull()

    await act(async () => click(buttonByLabel(container, '迷你地图')))
    await settle()
    const svg = container.querySelector<SVGSVGElement>('.yd-flow-minimap-svg')
    expect(svg).not.toBeNull()
    Object.defineProperty(svg as SVGSVGElement, 'getBoundingClientRect', {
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

    const stage = stageElement(container)
    const before = stage.style.transform
    await act(async () => {
      pointer(svg as Element, 'pointerdown', { clientX: 150, clientY: 90 })
      pointer(window, 'pointerup', { clientX: 150, clientY: 90 })
    })
    await settle()
    expect(stage.style.transform).not.toBe(before)
    // Re-centring must not change zoom. | 重新居中不得改变缩放。
    expect(zoomValue(container)).toBe('100%')

    const afterClick = stage.style.transform
    await act(async () => {
      pointer(svg as Element, 'pointerdown', { clientX: 60, clientY: 40 })
      pointer(window, 'pointermove', { clientX: 100, clientY: 70 })
      pointer(window, 'pointerup', { clientX: 100, clientY: 70 })
    })
    await settle()
    expect(stage.style.transform).not.toBe(afterClick)
    expect(zoomValue(container)).toBe('100%')
  })

  it('stays available while panning and zooming in read-only mode', async () => {
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} readonly />,
    )
    const canvas = canvasElement(container)
    const stage = stageElement(container)
    expect(container.querySelector('.yd-flow-minimap')).not.toBeNull()

    await act(async () => click(buttonByLabel(container, '放大')))
    await settle()
    expect(zoomValue(container)).toBe('120%')

    await act(async () => click(buttonByLabel(container, '重置缩放')))
    await settle()
    expect(zoomValue(container)).toBe('100%')

    await act(async () => {
      pointer(canvas, 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 40, clientY: 25 })
      pointer(window, 'pointerup', { clientX: 40, clientY: 25 })
    })
    await settle()
    expect(stage.style.transform).toContain('translate(30px, 15px)')
  })
})

describe('YdWorkflowDesigner inspector JSON drafts', () => {
  it('keeps an invalid JSON draft while reporting the error, then commits valid JSON', async () => {
    const action = createWorkflowNode(
      'action',
      { x: 300, y: 40 },
      { id: 'n-action', title: '动作' },
    )
    const { container } = await mount(
      <YdWorkflowDesigner value={makeGraph([startNode(), action])} />,
    )
    await act(async () =>
      pointer(nodeElement(container, 'n-action'), 'pointerdown', { clientX: 5, clientY: 5 }),
    )
    await settle()

    const textarea = container.querySelector<HTMLTextAreaElement>('.yd-flow-inspector textarea')
    expect(textarea).not.toBeNull()
    await act(async () => setFieldValue(textarea as HTMLTextAreaElement, '{ invalid'))
    await settle()
    expect(container.querySelector('.yd-flow-inspector')?.textContent).toContain('JSON 格式无效')

    await act(async () => setFieldValue(textarea as HTMLTextAreaElement, '{"retry": true}'))
    await settle()
    expect(container.querySelector('.yd-flow-inspector')?.textContent).not.toContain(
      'JSON 格式无效',
    )
  })
})
