import { describe, expect, it, vi } from 'vitest'
import {
  autoLayoutWorkflow,
  createEmptyWorkflowGraph,
  createWorkflowEdge,
  createWorkflowNode,
  normalizeWorkflowGraph,
  runWorkflowGraph,
  serializeWorkflowGraph,
  topologicalLevels,
  validateWorkflowGraph,
  type YdWorkflowGraph,
} from './workflow'

function validGraph(): YdWorkflowGraph {
  const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
  const action = createWorkflowNode(
    'action',
    { x: 100, y: 0 },
    { id: 'action', config: { name: 'Notify', params: {} } },
  )
  const end = createWorkflowNode('end', { x: 200, y: 0 }, { id: 'end' })
  return {
    version: 1,
    id: 'graph',
    name: 'Test',
    nodes: [start, action, end],
    edges: [
      createWorkflowEdge('start', 'out', 'action', 'in'),
      createWorkflowEdge('action', 'out', 'end', 'in'),
    ],
  }
}

describe('workflow validation', () => {
  it('accepts a connected acyclic graph', () => {
    const issues = validateWorkflowGraph(validGraph())
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(topologicalLevels(validGraph())).toEqual([['start'], ['action'], ['end']])
  })

  it('detects cycles', () => {
    const graph = validGraph()
    graph.edges.push(createWorkflowEdge('end', 'out', 'action', 'in'))
    const issues = validateWorkflowGraph(graph)
    expect(issues.some((issue) => issue.code === 'cycle')).toBe(true)
    expect(topologicalLevels(graph)).toBeNull()
  })

  it('flags missing configuration and unreachable nodes', () => {
    const graph = validGraph()
    graph.nodes[1].config = {}
    graph.nodes.push(
      createWorkflowNode('action', { x: 0, y: 300 }, { id: 'orphan', config: { name: 'Lonely' } }),
    )
    const issues = validateWorkflowGraph(graph)
    expect(issues.some((issue) => issue.code === 'missing_config')).toBe(true)
    expect(issues.some((issue) => issue.code === 'unreachable')).toBe(true)
  })

  it('auto-layouts nodes into distinct layers', () => {
    const laidOut = autoLayoutWorkflow(validGraph())
    const ys = laidOut.nodes.map((node) => node.position.y)
    expect(new Set(ys).size).toBe(3)
  })

  it('preserves connection arrowheads and data-flow animation', () => {
    const { graph } = normalizeWorkflowGraph({
      nodes: [
        { id: 'a', type: 'start', position: { x: 0, y: 0 }, config: {} },
        { id: 'b', type: 'end', position: { x: 100, y: 0 }, config: {} },
      ],
      edges: [{ id: 'e1', source: 'a', sourcePort: 'out', target: 'b', targetPort: 'in', arrow: 'both', animated: true }],
    })
    expect(graph.edges[0].arrow).toBe('both')
    expect(graph.edges[0].animated).toBe(true)
  })

  it('normalizes untrusted JSON and serializes deterministically', () => {
    const raw = {
      name: 'Untrusted',
      nodes: [{ id: 'a', type: 'start', position: { x: 1, y: 2 }, config: {} }],
      edges: [{ source: 'a', target: 'missing' }],
    }
    const { graph, errors } = normalizeWorkflowGraph(raw)
    expect(errors).toEqual([])
    expect(graph.nodes).toHaveLength(1)
    expect(graph.edges).toHaveLength(0)
    expect(serializeWorkflowGraph(graph)).toContain('"version": 1')
  })

  it('runs a workflow with branch activation', async () => {
    const graph = validGraph()
    const executor = vi.fn(async ({ node }) => ({ status: 'success' as const, output: node.id }))
    const events: string[] = []
    const result = await runWorkflowGraph(graph, {
      executor,
      onEvent: (event) => events.push(event.type),
    })
    expect(result.status).toBe('success')
    expect(executor).toHaveBeenCalledTimes(3)
    expect(events).toContain('start')
    expect(events).toContain('finish')
  })

  it('skips unreachable nodes that have no incoming edge', async () => {
    const graph = validGraph()
    graph.nodes.push(
      createWorkflowNode('action', { x: 0, y: 300 }, { id: 'orphan', config: { name: 'Lonely', params: {} } }),
    )
    const executor = vi.fn(async ({ node }) => ({ status: 'success' as const, output: node.id }))
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('success')
    expect(result.nodes.orphan?.status).toBe('skipped')
    expect(executor).toHaveBeenCalledTimes(3)
  })

  it('uses caller definitions for branch ports', async () => {
    const routerDefinition = {
      type: 'router',
      category: 'logic' as const,
      labelKey: 'router',
      icon: 'git-branch',
      color: '#336699',
      inputs: [{ id: 'in', labelKey: 'in' }],
      outputs: [
        { id: 'ok', labelKey: 'ok' },
        { id: 'err', labelKey: 'err' },
      ],
      config: [],
    }
    const graph = validGraph()
    graph.nodes = [
      createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' }),
      { id: 'router', type: 'router', title: 'Router', position: { x: 100, y: 0 }, config: {} },
      createWorkflowNode('action', { x: 200, y: 0 }, { id: 'ok-end', config: { name: 'OK', params: {} } }),
      createWorkflowNode('action', { x: 200, y: 120 }, { id: 'err-end', config: { name: 'ERR', params: {} } }),
    ]
    graph.edges = [
      createWorkflowEdge('start', 'out', 'router', 'in'),
      createWorkflowEdge('router', 'ok', 'ok-end', 'in'),
      createWorkflowEdge('router', 'err', 'err-end', 'in'),
    ]
    const executor = vi.fn(async ({ node }) =>
      node.id === 'router'
        ? { status: 'success' as const, branch: 'err' }
        : { status: 'success' as const },
    )
    const result = await runWorkflowGraph(graph, { executor, definitions: [routerDefinition] })
    expect(result.status).toBe('success')
    expect(result.nodes['err-end']?.status).toBe('success')
    expect(result.nodes['ok-end']?.status).toBe('skipped')
    expect(executor).toHaveBeenCalledTimes(3)
  })

  it('blocks execution on structural errors, not only cycles', async () => {
    const graph = validGraph()
    graph.nodes[1].type = 'unknown-type'
    const executor = vi.fn()
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('failed')
    expect(result.error).toContain('unknown_type')
    expect(executor).not.toHaveBeenCalled()
  })

  it('treats a webhook as a valid root', async () => {
    const graph = createEmptyWorkflowGraph()
    const webhook = createWorkflowNode('webhook', { x: 0, y: 0 }, {
      id: 'webhook',
      config: { url: 'https://example.com/hook', method: 'POST' },
    })
    const end = createWorkflowNode('end', { x: 200, y: 0 }, { id: 'end' })
    graph.nodes = [webhook, end]
    graph.edges = [createWorkflowEdge('webhook', 'out', 'end', 'in')]
    expect(validateWorkflowGraph(graph).filter((issue) => issue.severity === 'error')).toEqual([])
    const executor = vi.fn(async () => ({ status: 'success' as const }))
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('success')
    expect(executor).toHaveBeenCalledTimes(2)
  })

  it('skips the inactive branch of a condition', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const condition = createWorkflowNode(
      'condition',
      { x: 300, y: 0 },
      { id: 'condition', config: { expression: 'true' } },
    )
    const skipped = createWorkflowNode(
      'action',
      { x: 500, y: 100 },
      { id: 'skipped', config: { name: 'No' } },
    )
    graph.nodes = [start, end, condition, skipped]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', condition.id, 'in'),
      createWorkflowEdge(condition.id, 'true', end.id, 'in'),
      createWorkflowEdge(condition.id, 'false', skipped.id, 'in'),
    ]
    const executor = vi.fn(async ({ node }) => {
      if (node.id === 'condition') return { status: 'success' as const, branch: 'true' }
      return { status: 'success' as const }
    })
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('success')
    expect(result.nodes.skipped?.status).toBe('skipped')
    expect(executor).toHaveBeenCalledTimes(3)
  })
})