/*
 * React workflow designer interaction, execution and JSON I/O regression tests.
 * React 工作流设计器交互、执行与 JSON 导入导出回归测试。
 */
import {
  BUILTIN_WORKFLOW_NODES,
  createWorkflowEdge,
  createWorkflowNode,
  type WorkflowScriptEvaluateOptions,
  type WorkflowScriptRuntime,
  type WorkflowScriptScope,
  type YdWorkflowDiagnostic,
  type YdWorkflowEdge,
  type YdWorkflowExecutor,
  type YdWorkflowGraph,
  type YdWorkflowIssue,
  type YdWorkflowNode,
  type YdWorkflowRunResult,
} from '@yd-uikit/headless'
import { act, createRef } from 'react'
import type { ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { expectNoSeriousA11yViolations } from '../../../test/a11y'
import { YdProvider } from './provider'
import {
  YdWorkflowDesigner,
  type YdWorkflowDesignerHandle,
  type YdWorkflowViewport,
} from './workflowDesigner'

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
  init: { clientX?: number; clientY?: number; pointerId?: number; buttons?: number } = {},
): void {
  const PointerConstructor =
    (window as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent
  const event = new PointerConstructor(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    // Released pointers report no pressed buttons; active pointers keep the primary button.
    // 已释放指针的 buttons 为 0；活动指针保留主按钮。
    buttons: init.buttons ?? (type === 'pointerup' || type === 'pointercancel' ? 0 : 1),
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  })
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 })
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

  it('ignores pointer moves from another pointer and commits on an outside pointerup', async () => {
    const onChange = vi.fn()
    const graph = makeGraph([
      createWorkflowNode('start', { x: 20, y: 30 }, { id: 'n-start', title: '开始' }),
    ])
    const { container } = await mount(<YdWorkflowDesigner value={graph} onChange={onChange} />)
    const node = nodeElement(container, 'n-start')

    await act(async () => {
      pointer(node, 'pointerdown', { clientX: 10, clientY: 10, pointerId: 1 })
      pointer(window, 'pointermove', { clientX: 900, clientY: 900, pointerId: 2 })
    })
    expect(node.style.left).toBe('20px')
    expect(node.style.top).toBe('30px')

    await act(async () => {
      pointer(window, 'pointermove', { clientX: 60, clientY: 50, pointerId: 1 })
    })
    expect(node.style.left).toBe('70px')
    expect(node.style.top).toBe('70px')

    await act(async () => {
      pointer(document.body, 'pointerup', { clientX: 60, clientY: 50, pointerId: 1 })
    })
    await settle()

    expect(onChange).toHaveBeenCalledTimes(1)
    expect((onChange.mock.calls[0]?.[0] as YdWorkflowGraph).nodes[0]?.position).toEqual({
      x: 70,
      y: 70,
    })
  })

  it('finishes a drag when a move reports no pressed buttons', async () => {
    const onChange = vi.fn()
    const graph = makeGraph([
      createWorkflowNode('start', { x: 20, y: 30 }, { id: 'n-start', title: '开始' }),
    ])
    const { container } = await mount(<YdWorkflowDesigner value={graph} onChange={onChange} />)
    const node = nodeElement(container, 'n-start')

    await act(async () => {
      pointer(node, 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 60, clientY: 50 })
      pointer(window, 'pointermove', { clientX: 200, clientY: 200, buttons: 0 })
    })
    await settle()

    expect(onChange).toHaveBeenCalledTimes(1)
    expect((onChange.mock.calls[0]?.[0] as YdWorkflowGraph).nodes[0]?.position).toEqual({
      x: 70,
      y: 70,
    })
  })

  it('focuses menu items with arrows, Home and End and restores focus on Escape', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const trigger = container.querySelector<HTMLButtonElement>('.yd-flow-node-menu-button')
    expect(trigger).not.toBeNull()

    await act(async () => click(trigger as Element))
    await settle()
    const menu = container.querySelector('.yd-flow-node-menu')
    expect(menu).not.toBeNull()
    expect(trigger?.getAttribute('aria-expanded')).toBe('true')
    const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
    expect(items).toHaveLength(3)
    expect(document.activeElement).toBe(items[0])

    await act(async () => keydown(items[0] as Element, 'ArrowDown'))
    expect(document.activeElement).toBe(items[1])

    await act(async () => keydown(items[1] as Element, 'ArrowUp'))
    expect(document.activeElement).toBe(items[0])

    await act(async () => keydown(items[0] as Element, 'End'))
    expect(document.activeElement).toBe(items[2])

    await act(async () => keydown(items[2] as Element, 'Home'))
    expect(document.activeElement).toBe(items[0])

    await act(async () => keydown(items[0] as Element, 'Escape'))
    await settle()
    expect(container.querySelector('.yd-flow-node-menu')).toBeNull()
    expect(trigger?.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('closes the node menu after choosing duplicate', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const trigger = container.querySelector<HTMLButtonElement>('.yd-flow-node-menu-button')

    await act(async () => click(trigger as Element))
    await settle()
    const duplicate = container.querySelectorAll<HTMLButtonElement>(
      '.yd-flow-node-menu [role="menuitem"]',
    )[1]
    await act(async () => click(duplicate as Element))
    await settle()

    expect(container.querySelector('.yd-flow-node-menu')).toBeNull()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(3)
  })

  it('renames a node from the menu and focuses the title field', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const trigger = container.querySelector<HTMLButtonElement>('.yd-flow-node-menu-button')
    await act(async () => click(trigger as Element))
    await settle()
    const rename = container.querySelector<HTMLButtonElement>(
      '.yd-flow-node-menu [role="menuitem"]',
    )
    await act(async () => click(rename as Element))
    await settle(20)

    const input = document.activeElement as HTMLInputElement
    expect(input.tagName).toBe('INPUT')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(input, 'Renamed node')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
    expect(container.textContent).toContain('Renamed node')
  })

  it('closes the node menu after choosing delete and asks for confirmation', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    const trigger = container.querySelector<HTMLButtonElement>('.yd-flow-node-menu-button')

    await act(async () => click(trigger as Element))
    await settle()
    const items = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.yd-flow-node-menu [role="menuitem"]'),
    )
    await act(async () => click(items[2] as Element))
    await settle()

    expect(container.querySelector('.yd-flow-node-menu')).toBeNull()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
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

  it('clears running node statuses when switched to read-only mid-run', async () => {
    const executor: YdWorkflowExecutor = (context) =>
      new Promise((resolve) => {
        context.signal.addEventListener('abort', () => resolve({ status: 'skipped' }), {
          once: true,
        })
      })
    const { container, root } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} />,
    )

    await act(async () => click(buttonByLabel(container, '运行')))
    await settle(0)
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).not.toBeNull()

    await act(async () => {
      root.render(
        <YdProvider locale="zh-CN" persist={false} withToasts={false}>
          <YdWorkflowDesigner value={validGraph()} executor={executor} readonly />
        </YdProvider>,
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector('.yd-flow-node[data-status="running"]')).toBeNull()
    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(buttonByLabel(container, '运行').disabled).toBe(true)
  })

  it('stops an in-flight node drag when switched to read-only', async () => {
    const graph = validGraph()
    const { container, root } = await mount(<YdWorkflowDesigner value={graph} />)
    const node = nodeElement(container, 'n-start')
    const initialLeft = node.style.left

    await act(async () => {
      pointer(node, 'pointerdown', { clientX: 50, clientY: 50 })
      pointer(window, 'pointermove', { clientX: 180, clientY: 90 })
    })
    await settle()
    expect(node.style.left).not.toBe(initialLeft)
    const frozenLeft = node.style.left

    await act(async () => {
      root.render(
        <YdProvider locale="zh-CN" persist={false} withToasts={false}>
          <YdWorkflowDesigner value={graph} readonly />
        </YdProvider>,
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    await act(async () => {
      pointer(window, 'pointermove', { clientX: 420, clientY: 260 })
      pointer(window, 'pointerup', { clientX: 420, clientY: 260 })
    })
    await settle()
    expect(nodeElement(container, 'n-start').style.left).toBe(frozenLeft)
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

  it('filters warnings for display without claiming success', async () => {
    const { container } = await mount(
      <YdWorkflowDesigner
        value={makeGraph([startNode(), endNode()])}
        diagnosticFilter={(diagnostic: YdWorkflowDiagnostic) => diagnostic.severity !== 'warning'}
      />,
    )
    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()

    expect(container.querySelector('.yd-flow-issue[data-severity="warning"]')).toBeNull()
    expect(container.querySelector('.yd-flow-issues')?.textContent).not.toContain('工作流结构有效')
    expect(container.querySelector('[data-yd-diagnostics-suppressed="true"]')).not.toBeNull()
  })

  it('keeps filtered blocking errors out of the panel without enabling Run', async () => {
    const onValidate = vi.fn()
    const secondStart = createWorkflowNode(
      'start',
      { x: 300, y: 40 },
      { id: 'n-start-2', title: '开始 2' },
    )
    const { container } = await mount(
      <YdWorkflowDesigner
        value={makeGraph([startNode(), secondStart])}
        onValidate={onValidate}
        diagnosticFilter={(diagnostic: YdWorkflowDiagnostic) =>
          diagnostic.severity !== 'error'
        }
      />,
    )
    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()

    expect(container.querySelector('.yd-flow-issue[data-severity="error"]')).toBeNull()
    expect(container.querySelector('[data-yd-diagnostics-suppressed="true"]')).not.toBeNull()
    expect(buttonByLabel(container, '运行').disabled).toBe(true)
    const issues = onValidate.mock.calls[0]?.[0] as YdWorkflowIssue[]
    expect(issues.some((issue) => issue.code === 'multiple_start')).toBe(true)
  })

  it('filters load warnings for display but still forwards localized warnings', async () => {
    const onImportWarning = vi.fn()
    const imported = makeGraph(
      [
        createWorkflowNode('start', { x: 10, y: 10 }, { id: 'import-start' }),
        createWorkflowNode('mystery', { x: 300, y: 10 }, { id: 'import-mystery' }),
        createWorkflowNode('end', { x: 600, y: 10 }, { id: 'import-end' }),
      ],
      [{ ...createWorkflowEdge('import-start', 'out', 'import-end', 'in'), id: 'e-1' }],
    )
    const { container } = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        onImportWarning={onImportWarning}
        diagnosticFilter={(diagnostic: YdWorkflowDiagnostic) =>
          !(diagnostic.source === 'load' && diagnostic.code === 'unsupported_node')
        }
      />,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File([JSON.stringify(imported)], 'workflow.json', {
      type: 'application/json',
    })
    Object.defineProperty(input!, 'files', { configurable: true, value: [file] })

    await act(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector('.yd-flow-issues')).toBeNull()
    expect(onImportWarning).toHaveBeenCalledTimes(1)
    const warnings = onImportWarning.mock.calls[0]?.[0] as string[]
    expect(warnings.join(' ')).toContain('未知节点类型')
    expect(warnings.join(' ')).toContain('mystery')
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

  it('cancels an active run before a mutating toolbar action proceeds', async () => {
    const executor: YdWorkflowExecutor = (context) =>
      new Promise((resolve) => {
        context.signal.addEventListener('abort', () => resolve({ status: 'skipped' }), {
          once: true,
        })
      })
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} />,
    )

    await act(async () => click(buttonByLabel(container, '运行')))
    await settle(0)
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).not.toBeNull()

    await act(async () => {
      click(buttonByLabel(container, '自动布局'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).toBeNull()
    expect(buttonByLabel(container, '运行')).not.toBeNull()
  })

  it('cancels an active run before undo applies its history snapshot', async () => {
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
      pointer(nodeElement(container, 'n-start'), 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 50, clientY: 10 })
      pointer(window, 'pointerup', { clientX: 50, clientY: 10 })
    })
    await settle()
    expect(nodeElement(container, 'n-start').style.left).toBe('80px')

    await act(async () => click(buttonByLabel(container, '运行')))
    await settle(0)
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).not.toBeNull()

    await act(async () => {
      click(buttonByLabel(container, '撤销'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).toBeNull()
    expect(nodeElement(container, 'n-start').style.left).toBe('40px')
    expect(buttonByLabel(container, '运行')).not.toBeNull()
  })

  it('selects but never drags nodes while a run is active', async () => {
    const executor: YdWorkflowExecutor = (context) =>
      new Promise((resolve) => {
        context.signal.addEventListener('abort', () => resolve({ status: 'skipped' }), {
          once: true,
        })
      })
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} />,
    )
    await act(async () => click(buttonByLabel(container, '运行')))
    await settle(0)

    const node = nodeElement(container, 'n-start')
    const left = node.style.left
    const top = node.style.top
    await act(async () => {
      pointer(node, 'pointerdown', { clientX: 10, clientY: 10 })
      pointer(window, 'pointermove', { clientX: 300, clientY: 300 })
      pointer(window, 'pointerup', { clientX: 300, clientY: 300 })
    })
    await settle(0)

    expect(node.style.left).toBe(left)
    expect(node.style.top).toBe(top)
    expect(node.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('YdWorkflowDesigner script runtime', () => {
  function scriptConditionGraph(): YdWorkflowGraph {
    return makeGraph(
      [
        startNode(),
        createWorkflowNode('condition', { x: 240, y: 40 }, {
          id: 'n-condition',
          title: '条件',
          config: { expression: 'value > 1', mode: 'javascript' },
        }),
        endNode(480, 40),
      ],
      [
        { ...createWorkflowEdge('n-start', 'out', 'n-condition', 'in'), id: 'e-1' },
        { ...createWorkflowEdge('n-condition', 'true', 'n-end', 'in'), id: 'e-2' },
      ],
    )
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
    const executed: string[] = []
    const executor: YdWorkflowExecutor = (context) => {
      executed.push(context.node.id)
      return { status: 'success' }
    }
    const onRun = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner
        value={scriptConditionGraph()}
        executor={executor}
        scriptRuntime={scriptRuntime}
        scriptFunctions={scriptFunctions}
        scriptTimeoutMs={700}
        scriptMemoryLimitMb={8}
        onRun={onRun}
      />,
    )

    await act(async () => {
      click(buttonByLabel(container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(nodeElement(container, 'n-condition').getAttribute('data-status')).toBe('success')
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
    expect(executed).toContain('n-start')
    expect(executed).toContain('n-end')
    expect(executed).not.toContain('n-condition')
    const result = onRun.mock.calls[0]?.[0] as YdWorkflowRunResult
    expect(result.status).toBe('success')
    expect(result.nodes['n-condition']?.status).toBe('success')
  })

  it('warns without a runtime, keeps Run enabled and fails the condition node', async () => {
    const executed: string[] = []
    const executor: YdWorkflowExecutor = (context) => {
      executed.push(context.node.id)
      return { status: 'success' }
    }
    const onRun = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={scriptConditionGraph()} executor={executor} onRun={onRun} />,
    )

    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()
    const issues = container.querySelector('.yd-flow-issues')
    expect(issues).not.toBeNull()
    expect(issues?.textContent).toContain('未注入 JavaScript 沙箱运行时')
    // Missing runtime is a warning, never a blocking validation error. | 缺少运行时只是警告，绝不阻断校验。
    expect(buttonByLabel(container, '运行').disabled).toBe(false)

    await act(async () => {
      click(buttonByLabel(container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    const result = onRun.mock.calls[0]?.[0] as YdWorkflowRunResult
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.script_runtime_missing')
    expect(result.nodes['n-condition']?.status).toBe('failed')
    expect(result.nodes['n-condition']?.message).toBe('flow.script_runtime_missing')
    expect(nodeElement(container, 'n-condition').textContent).toContain(
      '未注入 JavaScript 沙箱运行时',
    )
    expect(container.querySelector('.yd-flow-log')?.textContent).toContain(
      '未注入 JavaScript 沙箱运行时',
    )
    expect(executed).not.toContain('n-condition')
  })

  it('renders the condition-mode select and its localized labels in the inspector', async () => {
    const graph = makeGraph([
      createWorkflowNode('loop', { x: 40, y: 40 }, {
        id: 'n-loop',
        title: '循环',
        config: { conditionMode: 'javascript' },
      }),
    ])
    const { container } = await mount(<YdWorkflowDesigner value={graph} />)
    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()
    // The loop node's JavaScript mode is reported without a runtime. | 循环节点的 JavaScript 模式在缺少运行时时被报告。
    expect(container.querySelector('.yd-flow-issues')?.textContent).toContain(
      '未注入 JavaScript 沙箱运行时',
    )
    await act(async () =>
      pointer(nodeElement(container, 'n-loop'), 'pointerdown', { clientX: 5, clientY: 5 }),
    )
    await settle()

    const inspector = container.querySelector('.yd-flow-inspector')
    expect(inspector?.textContent).toContain('条件模式')
    expect(inspector?.textContent).toContain('JavaScript 沙箱')
    const trigger = inspector?.querySelector('[role="combobox"]')
    expect(trigger).not.toBeNull()
    await act(async () => click(trigger as Element))
    await settle()
    expect(document.body.textContent).toContain('安全表达式')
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

  it('drops unknown node types, removes their edges and reports localized warnings', async () => {
    const onChange = vi.fn()
    const onImportWarning = vi.fn()
    const imported = makeGraph(
      [
        createWorkflowNode('start', { x: 10, y: 10 }, { id: 'import-start', title: '导入开始' }),
        createWorkflowNode('mystery', { x: 300, y: 10 }, { id: 'import-mystery', title: '未知' }),
        createWorkflowNode('end', { x: 600, y: 10 }, { id: 'import-end', title: '导入结束' }),
      ],
      [
        { ...createWorkflowEdge('import-start', 'out', 'import-mystery', 'in'), id: 'e-a' },
        { ...createWorkflowEdge('import-mystery', 'out', 'import-end', 'in'), id: 'e-b' },
      ],
    )
    const { container } = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        onChange={onChange}
        onImportWarning={onImportWarning}
      />,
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

    expect(container.querySelector('[data-yd-node-id="import-mystery"]')).toBeNull()
    expect(container.querySelector('[data-yd-node-id="import-start"]')).not.toBeNull()
    expect(container.querySelector('[data-yd-node-id="import-end"]')).not.toBeNull()
    expect(container.querySelectorAll('.yd-flow-connection')).toHaveLength(0)
    expect(onImportWarning).toHaveBeenCalledTimes(1)
    const warnings = onImportWarning.mock.calls[0]?.[0] as string[]
    expect(warnings.join(' ')).toContain('未知节点类型')
    expect(warnings.join(' ')).toContain('mystery')
    expect(container.querySelector('.yd-flow-issue[data-severity="warning"]')?.textContent).toContain(
      '未知节点类型',
    )
    expect(onChange).toHaveBeenCalledTimes(1)
    const emitted = onChange.mock.calls[0]?.[0] as YdWorkflowGraph
    expect(emitted.nodes).toHaveLength(2)
    expect(emitted.edges).toHaveLength(0)
  })

  it('surfaces normalized load warnings without blocking the import', async () => {
    const onChange = vi.fn()
    const onImportWarning = vi.fn()
    const imported = {
      version: 1,
      id: 'wf-warn',
      name: '警告导入',
      nodes: [
        'not-a-node',
        { id: 'import-start', type: 'start', position: { x: 10, y: 10 }, config: {} },
        { id: 'import-end', type: 'end', position: { x: 400, y: 10 }, config: {} },
      ],
      edges: [],
    }
    const { container } = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        onChange={onChange}
        onImportWarning={onImportWarning}
      />,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File([JSON.stringify(imported)], 'workflow.json', {
      type: 'application/json',
    })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })

    await act(async () => {
      input?.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(onImportWarning).toHaveBeenCalledTimes(1)
    const warnings = onImportWarning.mock.calls[0]?.[0] as string[]
    expect(warnings.join(' ')).toContain('校验未通过')
    expect(container.querySelector('[data-yd-node-id="import-start"]')).not.toBeNull()
    expect(container.querySelector('[data-yd-node-id="import-end"]')).not.toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)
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

  it('sanitizes non-finite node positions for rendering, fitting and the minimap', async () => {
    const graph = makeGraph(
      [
        createWorkflowNode(
          'start',
          { x: Number.POSITIVE_INFINITY, y: Number.NEGATIVE_INFINITY },
          { id: 'n-start', title: '开始' },
        ),
        createWorkflowNode('end', { x: 500, y: 200 }, { id: 'n-end', title: '结束' }),
      ],
      [{ ...createWorkflowEdge('n-start', 'out', 'n-end', 'in'), id: 'e-1' }],
    )
    const { container } = await mount(<YdWorkflowDesigner value={graph} />)
    const start = nodeElement(container, 'n-start')
    expect(start.style.left).toBe('0px')
    expect(start.style.top).toBe('0px')

    const stage = stageElement(container)
    expect(stage.style.transform).not.toMatch(/NaN|Infinity/)
    const path = container.querySelector('.yd-flow-edge-line')?.getAttribute('d') ?? ''
    expect(path).not.toBe('')
    expect(path).not.toMatch(/NaN|Infinity/)

    const minimapNode = container.querySelector('.yd-flow-minimap-node')
    expect(minimapNode?.getAttribute('x')).not.toMatch(/NaN|Infinity/)
    expect(minimapNode?.getAttribute('y')).not.toMatch(/NaN|Infinity/)

    await act(async () => click(buttonByLabel(container, '适应画布')))
    await settle()
    expect(zoomValue(container)).toMatch(/^\d+%$/)
    expect(stage.style.transform).not.toMatch(/NaN|Infinity/)
  })

  it('accepts a controlled viewport, emits changes and exposes imperative controls', async () => {
    const handle = createRef<YdWorkflowDesignerHandle>()
    const changes: YdWorkflowViewport[] = []
    const { container } = await mount(
      <YdWorkflowDesigner
        ref={handle}
        value={validGraph()}
        viewport={{ scale: 1.5, x: 12, y: 24 }}
        onViewportChange={(next) => changes.push(next)}
      />,
    )
    const stage = stageElement(container)
    expect(zoomValue(container)).toBe('150%')
    expect(stage.style.transform).toContain('scale(1.5)')

    await act(async () => handle.current?.resetZoom())
    await settle()
    expect(zoomValue(container)).toBe('100%')
    expect(changes.at(-1)?.scale).toBe(1)

    // Host values are clamped to the documented zoom range. | 宿主值被限制在文档化缩放范围内。
    await act(async () => handle.current?.setViewport({ scale: 0.05, x: 4, y: 8 }))
    await settle()
    expect(zoomValue(container)).toBe('25%')
    expect(changes.at(-1)).toEqual({ scale: 0.25, x: 4, y: 8 })

    await act(async () => handle.current?.zoomIn())
    await settle()
    expect(zoomValue(container)).toBe('30%')
  })

  it('draws nodes and connections in the minimap', async () => {
    const { container } = await mount(<YdWorkflowDesigner value={validGraph()} />)
    expect(container.querySelectorAll('.yd-flow-minimap-node')).toHaveLength(2)
    expect(container.querySelectorAll('.yd-flow-minimap-edge')).toHaveLength(1)
    expect(zoomValue(container)).toBe('100%')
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

  it('keeps single-node minimap geometry finite and maps clicks to the canvas', async () => {
    const { container } = await mount(
      <YdWorkflowDesigner value={makeGraph([startNode()])} />,
    )
    const minimap = container.querySelector('.yd-flow-minimap')
    const nodeRect = minimap?.querySelector('.yd-flow-minimap-node')
    expect(minimap?.querySelectorAll('.yd-flow-minimap-node')).toHaveLength(1)
    expect(Number(nodeRect?.getAttribute('width'))).toBeGreaterThan(0)
    expect(Number(nodeRect?.getAttribute('height'))).toBeGreaterThan(0)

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
    expect(stage.style.transform).not.toMatch(/NaN|Infinity/)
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

describe('YdWorkflowDesigner host callbacks', () => {
  async function importWorkflow(container: HTMLElement, file: File): Promise<void> {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!input) throw new Error('file input not found')
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }

  function mockDownload(): void {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:workflow'),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  }

  it('fires onValidate for the validate action, run pre-check and a successful import', async () => {
    const onValidate = vi.fn()
    const action = createWorkflowNode(
      'action',
      { x: 300, y: 40 },
      { id: 'n-action', title: '动作' },
    )
    const invalid = await mount(
      <YdWorkflowDesigner
        value={makeGraph([startNode(), action])}
        onValidate={onValidate}
      />,
    )

    await act(async () => click(buttonByLabel(invalid.container, '校验')))
    await settle()
    expect(onValidate).toHaveBeenCalledTimes(1)
    const issues = onValidate.mock.calls[0]?.[0] as YdWorkflowIssue[]
    expect(
      issues.some((issue) => issue.severity === 'error' && issue.nodeId === 'n-action'),
    ).toBe(true)

    const executor: YdWorkflowExecutor = () => ({ status: 'success' })
    const valid = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        executor={executor}
        onValidate={onValidate}
      />,
    )
    await act(async () => {
      click(buttonByLabel(valid.container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(onValidate).toHaveBeenCalledTimes(2)
    expect(onValidate.mock.calls[1]?.[0]).toEqual([])

    await importWorkflow(
      valid.container,
      new File([JSON.stringify(validGraph())], 'workflow.json', { type: 'application/json' }),
    )
    expect(onValidate).toHaveBeenCalledTimes(3)
    expect(onValidate.mock.calls[2]?.[0]).toEqual([])
  })

  it('reports node selection once and emits null for edges and clearing', async () => {
    const onNodeSelect = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onNodeSelect={onNodeSelect} />,
    )
    expect(onNodeSelect).not.toHaveBeenCalled()

    const start = nodeElement(container, 'n-start')
    await act(async () => {
      pointer(start, 'pointerdown', { clientX: 5, clientY: 5 })
      pointer(window, 'pointerup', { clientX: 5, clientY: 5 })
    })
    await settle()
    expect(onNodeSelect).toHaveBeenCalledTimes(1)
    expect((onNodeSelect.mock.calls[0]?.[0] as YdWorkflowNode).id).toBe('n-start')

    // Re-selecting the same node keeps the callback quiet. | 重复选中同一节点不再回调。
    await act(async () => {
      pointer(start, 'pointerdown', { clientX: 7, clientY: 7 })
      pointer(window, 'pointerup', { clientX: 7, clientY: 7 })
    })
    await settle()
    expect(onNodeSelect).toHaveBeenCalledTimes(1)

    await act(async () => click(edgeElement(container, 'e-1')))
    await settle()
    expect(onNodeSelect).toHaveBeenCalledTimes(2)
    expect(onNodeSelect.mock.calls[1]?.[0]).toBeNull()

    const end = nodeElement(container, 'n-end')
    await act(async () => {
      pointer(end, 'pointerdown', { clientX: 5, clientY: 5 })
      pointer(window, 'pointerup', { clientX: 5, clientY: 5 })
    })
    await settle()
    expect(onNodeSelect).toHaveBeenCalledTimes(3)
    expect((onNodeSelect.mock.calls[2]?.[0] as YdWorkflowNode).id).toBe('n-end')

    await act(async () => {
      keydown(container.querySelector('.yd-flow-designer') as Element, 'Escape')
    })
    await settle()
    expect(onNodeSelect).toHaveBeenCalledTimes(4)
    expect(onNodeSelect.mock.calls[3]?.[0]).toBeNull()
  })

  it('fires onRunStart before execution and onRun once with the final result', async () => {
    const order: string[] = []
    const onRunStart = vi.fn((_graph: YdWorkflowGraph) => {
      order.push('run-start')
    })
    const onRun = vi.fn((_result: YdWorkflowRunResult) => {
      order.push('run')
    })
    const executor: YdWorkflowExecutor = () => ({ status: 'success' })
    const { container } = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        executor={executor}
        onRunStart={onRunStart}
        onRun={onRun}
      />,
    )

    await act(async () => {
      click(buttonByLabel(container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(order).toEqual(['run-start', 'run'])
    expect(onRunStart).toHaveBeenCalledTimes(1)
    const startedGraph = onRunStart.mock.calls[0]?.[0] as YdWorkflowGraph
    expect(startedGraph.nodes.map((node) => node.id)).toEqual(['n-start', 'n-end'])
    expect(startedGraph.nodes.every((node) => (node.status ?? 'idle') === 'idle')).toBe(true)

    expect(onRun).toHaveBeenCalledTimes(1)
    const result = onRun.mock.calls[0]?.[0] as YdWorkflowRunResult
    expect(result.status).toBe('success')
    expect(result.nodes['n-start']?.status).toBe('success')
    expect(buttonByLabel(container, '运行').disabled).toBe(false)
  })

  it('emits a single cancelled onRun when Stop is pressed', async () => {
    const onRun = vi.fn()
    const executor: YdWorkflowExecutor = (context) =>
      new Promise((resolve) => {
        context.signal.addEventListener('abort', () => resolve({ status: 'skipped' }), {
          once: true,
        })
      })
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} executor={executor} onRun={onRun} />,
    )

    await act(async () => click(buttonByLabel(container, '运行')))
    await settle(0)
    expect(onRun).not.toHaveBeenCalled()

    const stop = buttonByLabel(container, '停止')
    await act(async () => {
      // A double Stop must still settle the run once. | 连续两次停止仍只收尾一次运行。
      click(stop)
      click(stop)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(onRun).toHaveBeenCalledTimes(1)
    const result = onRun.mock.calls[0]?.[0] as YdWorkflowRunResult
    expect(result.status).toBe('cancelled')
    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).toBeNull()
  })

  it('emits a single cancelled onRun when switching to read-only mid-run', async () => {
    const onRun = vi.fn()
    const graph = validGraph()
    const executor: YdWorkflowExecutor = (context) =>
      new Promise((resolve) => {
        context.signal.addEventListener('abort', () => resolve({ status: 'skipped' }), {
          once: true,
        })
      })
    const { container, root } = await mount(
      <YdWorkflowDesigner value={graph} executor={executor} onRun={onRun} />,
    )

    await act(async () => click(buttonByLabel(container, '运行')))
    await settle(0)
    expect(onRun).not.toHaveBeenCalled()

    await act(async () => {
      root.render(
        <YdProvider locale="zh-CN" persist={false} withToasts={false}>
          <YdWorkflowDesigner value={graph} executor={executor} readonly onRun={onRun} />
        </YdProvider>,
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(onRun).toHaveBeenCalledTimes(1)
    expect((onRun.mock.calls[0]?.[0] as YdWorkflowRunResult).status).toBe('cancelled')
    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(container.querySelector('.yd-flow-node[data-status="running"]')).toBeNull()
  })

  it('fires onImportError for invalid JSON, normalized errors and oversized files', async () => {
    const onImportError = vi.fn()
    const onImportWarning = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        onImportError={onImportError}
        onImportWarning={onImportWarning}
      />,
    )

    await importWorkflow(
      container,
      new File(['{ not json'], 'bad.json', { type: 'application/json' }),
    )
    expect(onImportError).toHaveBeenCalledTimes(1)
    expect(onImportError.mock.calls[0]?.[0]).toContain('JSON 格式无效')

    const duplicate = {
      version: 1,
      id: 'wf-dup',
      name: '重复 ID',
      nodes: [
        { id: 'dup', type: 'start', position: { x: 0, y: 0 }, config: {} },
        { id: 'dup', type: 'end', position: { x: 300, y: 0 }, config: {} },
      ],
      edges: [],
    }
    await importWorkflow(
      container,
      new File([JSON.stringify(duplicate)], 'duplicate.json', { type: 'application/json' }),
    )
    expect(onImportError).toHaveBeenCalledTimes(2)
    expect(onImportError.mock.calls[1]?.[0]).toContain('节点 ID 重复')

    const huge = new File(['{}'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(huge, 'size', { configurable: true, value: 5 * 1024 * 1024 + 1 })
    await importWorkflow(container, huge)
    expect(onImportError).toHaveBeenCalledTimes(3)
    expect(onImportError.mock.calls[2]?.[0]).toContain('校验未通过')
    expect(onImportWarning).not.toHaveBeenCalled()
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)
  })

  it('fires onSave with the exported graph', async () => {
    mockDownload()
    const onSave = vi.fn()
    const { container } = await mount(
      <YdWorkflowDesigner value={validGraph()} onSave={onSave} />,
    )

    await act(async () => click(buttonByLabel(container, '导出 JSON')))
    await settle()

    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0]?.[0] as YdWorkflowGraph
    expect(saved.nodes.map((node) => node.id)).toEqual(['n-start', 'n-end'])
    expect(saved.edges).toHaveLength(1)
  })

  it('keeps working when host callbacks throw', async () => {
    mockDownload()
    const onValidate = vi.fn(() => {
      throw new Error('validate failed')
    })
    const onNodeSelect = vi.fn(() => {
      throw new Error('select failed')
    })
    const onRunStart = vi.fn(() => {
      throw new Error('run-start failed')
    })
    const onRun = vi.fn(() => {
      throw new Error('run failed')
    })
    const onImportError = vi.fn(() => {
      throw new Error('import failed')
    })
    const onSave = vi.fn(() => {
      throw new Error('save failed')
    })
    const executor: YdWorkflowExecutor = () => ({ status: 'success' })
    const { container } = await mount(
      <YdWorkflowDesigner
        value={validGraph()}
        executor={executor}
        onValidate={onValidate}
        onNodeSelect={onNodeSelect}
        onRunStart={onRunStart}
        onRun={onRun}
        onImportError={onImportError}
        onSave={onSave}
      />,
    )

    await act(async () => click(buttonByLabel(container, '校验')))
    await settle()
    await act(async () => {
      pointer(nodeElement(container, 'n-start'), 'pointerdown', { clientX: 5, clientY: 5 })
      pointer(window, 'pointerup', { clientX: 5, clientY: 5 })
    })
    await settle()
    await act(async () => {
      click(buttonByLabel(container, '运行'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    await act(async () => click(buttonByLabel(container, '导出 JSON')))
    await settle()
    await importWorkflow(
      container,
      new File(['{ bad'], 'bad.json', { type: 'application/json' }),
    )

    expect(onNodeSelect).toHaveBeenCalledTimes(1)
    expect(onRunStart).toHaveBeenCalledTimes(1)
    expect(onRun).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onImportError).toHaveBeenCalledTimes(1)
    expect(onValidate).toHaveBeenCalledTimes(2)
    expect(container.querySelectorAll('.yd-flow-node')).toHaveLength(2)
    expect(container.querySelector('.yd-flow-running')).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('JSON 格式无效')
    expect(buttonByLabel(container, '运行').disabled).toBe(false)
  })
})
