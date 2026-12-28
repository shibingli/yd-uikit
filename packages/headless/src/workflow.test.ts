import { describe, expect, it, vi } from 'vitest'
import {
  autoLayoutWorkflow,
  createEmptyWorkflowGraph,
  createWorkflowDiagnostics,
  createWorkflowEdge,
  createWorkflowNode,
  filterWorkflowDiagnostics,
  getWorkflowNodeDefinition,
  normalizeWorkflowGraph,
  runWorkflowGraph,
  serializeWorkflowGraph,
  topologicalLevels,
  validateWorkflowGraph,
  WORKFLOW_SAFETY_LIMITS,
  type YdWorkflowGraph,
  type YdWorkflowNode,
  type YdWorkflowNodeDefinition,
  type YdWorkflowNodeResult,
  type YdWorkflowRunEvent,
  type WorkflowScriptRuntime,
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
    const events: YdWorkflowRunEvent[] = []
    const result = await runWorkflowGraph(graph, {
      executor,
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toContain('unknown_type')
    expect(executor).not.toHaveBeenCalled()
    // Structural rejection still terminates with finish and leaves no node idle.
    // 结构拒绝同样以 finish 收尾，且不会让任何节点停留在空闲状态。
    expect(events[0]?.type).toBe('error')
    expect(events.at(-1)?.type).toBe('finish')
    expect(events.filter((event) => event.type === 'node-skip')).toHaveLength(graph.nodes.length)
    for (const node of graph.nodes) expect(result.nodes[node.id]?.status).toBe('skipped')
  })

  it('reports executor exceptions as failed nodes and emits error plus finish', async () => {
    const graph = validGraph()
    const events: YdWorkflowRunEvent[] = []
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        if (node.id === 'action') throw new Error('executor exploded')
        return { status: 'success' }
      },
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('executor exploded')
    expect(result.nodes.action?.status).toBe('failed')
    expect(result.nodes.action?.message).toBe('executor exploded')
    expect(
      events.some(
        (event) => event.type === 'error' && event.nodeId === 'action' && event.message === 'executor exploded',
      ),
    ).toBe(true)
    expect(events.at(-1)?.type).toBe('finish')
  })

  it('keeps failed status when the signal is aborted after a node failure', async () => {
    const graph = validGraph()
    const controller = new AbortController()
    const result = await runWorkflowGraph(graph, {
      signal: controller.signal,
      executor: ({ node }) => {
        if (node.id === 'start') {
          controller.abort()
          return { status: 'failed', message: 'start failed' }
        }
        return { status: 'success' }
      },
    })
    // Failure is terminal; abort must not rewrite the result as cancelled. | 失败为终态；中止不得改写为取消。
    expect(result.status).toBe('failed')
    expect(result.error).toBe('start failed')
  })

  it('cancels through the abort signal and emits finish', async () => {
    const graph = validGraph()
    const controller = new AbortController()
    const events: YdWorkflowRunEvent[] = []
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
    const execution = runWorkflowGraph(graph, {
      executor,
      signal: controller.signal,
      onEvent: (event) => events.push(event),
    })
    await Promise.resolve()
    expect(executor).toHaveBeenCalled()
    controller.abort()
    const result = await execution
    expect(result.status).toBe('cancelled')
    expect(events.at(-1)?.type).toBe('finish')
  })

  it('validates optional JSON fields as well as required ones', () => {
    const graph = validGraph()
    graph.nodes[1].config = { name: 'Notify', params: '{not-json' }
    const issues = validateWorkflowGraph(graph)
    expect(issues.some((issue) => issue.code === 'invalid_json' && issue.nodeId === 'action')).toBe(
      true,
    )
  })

  it('counts cardinality per target port and honours that port definition', () => {
    const mergeDefinition: YdWorkflowNodeDefinition = {
      type: 'merge',
      category: 'logic',
      labelKey: 'flow.parallel',
      icon: 'merge',
      color: '#336699',
      inputs: [
        { id: 'primary', labelKey: 'flow.inputs' },
        { id: 'extra', labelKey: 'flow.inputs', multiple: true },
      ],
      outputs: [{ id: 'out', labelKey: 'flow.outputs' }],
      config: [],
    }
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const merge = createWorkflowNode('merge', { x: 300, y: 0 }, { id: 'merge' })
    const webhooks = ['w1', 'w2', 'w3'].map((id, index) =>
      createWorkflowNode(
        'webhook',
        { x: index * 100, y: 200 },
        { id, config: { url: `https://example.com/${id}`, method: 'POST' } },
      ),
    )
    graph.nodes = [start, ...webhooks, merge]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', merge.id, 'primary'),
      createWorkflowEdge(webhooks[0].id, 'out', merge.id, 'primary'),
      createWorkflowEdge(webhooks[1].id, 'out', merge.id, 'extra'),
      createWorkflowEdge(webhooks[2].id, 'out', merge.id, 'extra'),
    ]
    const issues = validateWorkflowGraph(graph, [mergeDefinition])
    const cardinality = issues.filter((issue) => issue.code === 'cardinality')
    expect(cardinality).toHaveLength(1)
    expect(cardinality[0].nodeId).toBe('merge')
  })

  it('treats duplicate edges as errors and still validates their ports', () => {
    const graph = validGraph()
    graph.edges = [
      createWorkflowEdge('start', 'out', 'action', 'missing'),
      createWorkflowEdge('start', 'out', 'action', 'missing'),
    ]
    const issues = validateWorkflowGraph(graph)
    const duplicates = issues.filter((issue) => issue.code === 'duplicate_edge')
    expect(duplicates).toHaveLength(1)
    expect(duplicates[0].severity).toBe('error')
    // Port validation must still run for the duplicate. | 重复边仍须继续端口校验。
    expect(issues.filter((issue) => issue.code === 'unknown_port')).toHaveLength(2)
  })

  it('does not share default config references between nodes', () => {
    const first = createWorkflowNode('action', { x: 0, y: 0 }, { id: 'first' })
    const second = createWorkflowNode('action', { x: 0, y: 0 }, { id: 'second' })
    expect(first.config.params).not.toBe(second.config.params)
    const params = first.config.params as Record<string, unknown>
    params.injected = true
    expect(second.config.params).toEqual({})
  })

  it('never persists raw flow.* i18n keys as default titles', () => {
    expect(createWorkflowNode('start').title).toBe('')
    const { graph } = normalizeWorkflowGraph({
      nodes: [{ id: 'a', type: 'start', position: { x: 0, y: 0 } }],
      edges: [],
    })
    expect(graph.nodes[0].title).toBe('')
  })

  it('reports duplicate and empty ids plus unsupported versions during normalization', () => {
    const { graph, errors } = normalizeWorkflowGraph({
      version: 2,
      nodes: [
        { id: 'a', type: 'start', position: { x: 0, y: 0 } },
        { id: 'a', type: 'end', position: { x: 100, y: 0 } },
        { id: '', type: 'start', position: { x: 0, y: 100 } },
      ],
      edges: [
        { id: 'e', source: 'a', target: 'a', sourcePort: 'out', targetPort: 'in' },
        { id: 'e', source: 'a', target: 'a', sourcePort: 'out', targetPort: 'in' },
      ],
    })
    expect(errors).toContain('unsupported_version')
    expect(errors).toContain('duplicate_node_id')
    expect(errors).toContain('invalid_node_id')
    expect(errors).toContain('duplicate_edge_id')
    expect(graph.version).toBe(1)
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

  it('retries executor exceptions according to node config', async () => {
    const graph = validGraph()
    graph.nodes[1].config = { name: 'Notify', retries: 2 }
    let actionCalls = 0
    const executor = vi.fn(({ node }: { node: { id: string } }) => {
      if (node.id === 'action') {
        actionCalls += 1
        if (actionCalls < 3) throw new Error(`transient_${actionCalls}`)
        return { status: 'success' as const, output: 'recovered' }
      }
      return { status: 'success' as const }
    })
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('success')
    expect(actionCalls).toBe(3)
    expect(result.nodes.action?.output).toBe('recovered')
  })

  it('times out an attempt and retries with a fresh abortable signal', async () => {
    const graph = validGraph()
    graph.nodes[1].config = { name: 'Notify', timeout: 0.02, retries: 1 }
    const signals: AbortSignal[] = []
    let actionCalls = 0
    const executor = vi.fn(({ node, signal }: { node: { id: string }; signal: AbortSignal }) => {
      if (node.id !== 'action') return { status: 'success' as const }
      actionCalls += 1
      signals.push(signal)
      if (actionCalls === 1) return new Promise<YdWorkflowNodeResult>(() => undefined)
      return { status: 'success' as const, output: 'after-timeout' }
    })
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('success')
    expect(actionCalls).toBe(2)
    expect(signals[0]?.aborted).toBe(true)
    expect(signals[1]?.aborted).toBe(false)
    expect(result.nodes.action?.output).toBe('after-timeout')
  })

  it('fails with a timeout message when retries are exhausted', async () => {
    const graph = validGraph()
    graph.nodes[1].config = { name: 'Notify', timeout: 0.02, retries: 1 }
    const executor = vi.fn(({ node }: { node: { id: string } }) =>
      node.id === 'action'
        ? new Promise<YdWorkflowNodeResult>(() => undefined)
        : { status: 'success' as const },
    )
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.node_timeout')
    expect(result.nodes.action?.status).toBe('failed')
    expect(executor).toHaveBeenCalledTimes(3)
  })

  it('does not retry after the external signal aborts', async () => {
    const graph = validGraph()
    graph.nodes[1].config = { name: 'Notify', retries: 5 }
    const controller = new AbortController()
    let actionCalls = 0
    const result = await runWorkflowGraph(graph, {
      signal: controller.signal,
      executor: ({ node }) => {
        if (node.id === 'action') {
          actionCalls += 1
          controller.abort()
          throw new Error('aborted_transient')
        }
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('cancelled')
    expect(actionCalls).toBe(1)
    expect(result.nodes.action?.status).toBe('skipped')
  })

  it('injects active upstream outputs into downstream inputs', async () => {
    const graph = validGraph()
    const seen = new Map<string, Record<string, unknown>>()
    const executor = vi.fn(({ node, inputs }: { node: { id: string }; inputs: Record<string, unknown> }) => {
      seen.set(node.id, inputs)
      if (node.id === 'start') return { status: 'success' as const, output: { token: 'abc' } }
      if (node.id === 'action') return { status: 'success' as const, output: 'finished' }
      return { status: 'success' as const }
    })
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status).toBe('success')
    expect(seen.get('action')).toEqual({ in: { token: 'abc' } })
    expect(seen.get('end')).toEqual({ in: 'finished' })
  })

  it('keeps inputs empty when upstream nodes produce no output', async () => {
    const graph = validGraph()
    let actionInputs: Record<string, unknown> | undefined
    const result = await runWorkflowGraph(graph, {
      executor: ({ node, inputs }) => {
        if (node.id === 'action') actionInputs = inputs
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(actionInputs).toEqual({})
  })

  it('aggregates multiple edges into an ordered array when source ports collide', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const webhook = createWorkflowNode('webhook', { x: 0, y: 200 }, {
      id: 'webhook',
      config: { url: 'https://example.com/hook', method: 'POST' },
    })
    const action = createWorkflowNode('action', { x: 200, y: 100 }, {
      id: 'action',
      config: { name: 'Merge' },
    })
    graph.nodes = [start, webhook, action, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', action.id, 'in'),
      createWorkflowEdge(webhook.id, 'out', action.id, 'in'),
      createWorkflowEdge(action.id, 'out', end.id, 'in'),
    ]
    let actionInputs: Record<string, unknown> | undefined
    const result = await runWorkflowGraph(graph, {
      executor: ({ node, inputs }) => {
        if (node.id === action.id) actionInputs = inputs
        if (node.id === start.id) return { status: 'success', output: { from: 'start' } }
        if (node.id === webhook.id) return { status: 'success', output: { from: 'webhook' } }
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(actionInputs?.in).toEqual([{ from: 'start' }, { from: 'webhook' }])
  })

  it('aggregates distinct source ports into a sourcePort-keyed object', async () => {
    const routerDefinition: YdWorkflowNodeDefinition = {
      type: 'router',
      category: 'logic',
      labelKey: 'flow.condition',
      icon: 'git-branch',
      color: '#336699',
      inputs: [{ id: 'in', labelKey: 'flow.inputs' }],
      outputs: [
        { id: 'left', labelKey: 'flow.true' },
        { id: 'right', labelKey: 'flow.false' },
      ],
      config: [],
    }
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const router = createWorkflowNode('router', { x: 200, y: 0 }, { id: 'router' })
    graph.nodes = [start, router, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', router.id, 'in'),
      createWorkflowEdge(router.id, 'left', end.id, 'in'),
      createWorkflowEdge(router.id, 'right', end.id, 'in'),
    ]
    let endInputs: Record<string, unknown> | undefined
    const result = await runWorkflowGraph(graph, {
      definitions: [routerDefinition],
      executor: ({ node, inputs }) => {
        if (node.id === end.id) endInputs = inputs
        if (node.id === router.id) return { status: 'success', output: 'routed' }
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(endInputs?.in).toEqual({ left: 'routed', right: 'routed' })
  })

  it('repeats loop nodes up to maxIterations without a condition', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 3 },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    let loopCalls = 0
    let endInputs: Record<string, unknown> | undefined
    const result = await runWorkflowGraph(graph, {
      executor: ({ node, inputs, iteration, previousOutput }) => {
        if (node.id === loop.id) {
          loopCalls += 1
          expect(iteration).toBe(loopCalls - 1)
          if (loopCalls > 1) expect(previousOutput).toEqual({ round: loopCalls - 1 })
          return { status: 'success', output: { round: loopCalls } }
        }
        if (node.id === end.id) endInputs = inputs
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(loopCalls).toBe(3)
    expect(result.nodes.loop?.output).toEqual({ round: 3 })
    expect(endInputs?.in).toEqual({ round: 3 })
  })

  it('stops a loop on output.condition before maxIterations', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 10 },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    let loopCalls = 0
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        if (node.id === loop.id) {
          loopCalls += 1
          return { status: 'success', output: { condition: loopCalls < 3 } }
        }
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(loopCalls).toBe(3)
  })

  it('evaluates a safe configured loop expression', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 10, condition: 'iteration < 2' },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    let loopCalls = 0
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        if (node.id === loop.id) loopCalls += 1
        return { status: 'success', output: { done: loopCalls >= 2 } }
      },
    })
    expect(result.status).toBe('success')
    expect(loopCalls).toBe(2)
  })

  it('evaluates arithmetic, indexes and safe methods in loop conditions', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: {
        maxIterations: 20,
        // Continue while the page flag is "keep" and fewer than three rounds ran.
        // 当分页标记为 keep 且不足三轮时继续。
        condition:
          "output.items[0].toLowerCase() === 'keep' && Math.ceil(iteration / 2) < 2",
      },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    let loopCalls = 0
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        if (node.id !== loop.id) return { status: 'success' }
        loopCalls += 1
        return { status: 'success', output: { items: ['KEEP', loopCalls] } }
      },
    })
    expect(result.status).toBe('success')
    expect(loopCalls).toBe(3)
  })

  it('rejects maxIterations beyond the documented safety cap before running', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 100000 },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const executor = vi.fn()
    const result = await runWorkflowGraph(graph, { executor })
    // Config validation now blocks out-of-range iterations before execution.
    // 配置校验会在执行前阻止越界的迭代次数。
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.issue_invalid_number')
    expect(executor).not.toHaveBeenCalled()
  })

  it('uses the default loop cap when maxIterations is absent', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, { id: 'loop' })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    let loopCalls = 0
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        if (node.id === loop.id) loopCalls += 1
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(loopCalls).toBe(3)
  })

  it('applies the node timeout to every loop iteration', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 5, timeout: 0.02 },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) =>
        node.id === loop.id
          ? new Promise<YdWorkflowNodeResult>(() => undefined)
          : { status: 'success' as const },
    })
    expect(result.status).toBe('failed')
    expect(result.nodes.loop?.message).toBe('flow.node_timeout')
  })

  it('stops a loop when the external signal aborts', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 10 },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const controller = new AbortController()
    let loopCalls = 0
    const result = await runWorkflowGraph(graph, {
      signal: controller.signal,
      executor: ({ node }) => {
        if (node.id === loop.id) {
          loopCalls += 1
          if (loopCalls === 2) controller.abort()
        }
        return { status: 'success', output: { round: loopCalls } }
      },
    })
    expect(result.status).toBe('cancelled')
    expect(loopCalls).toBe(2)
    expect(result.nodes.loop?.status).toBe('skipped')
  })

  it('fails explicitly on an unsupported loop condition expression', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 5, condition: 'iteration <' },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const result = await runWorkflowGraph(graph, {
      executor: () => ({ status: 'success' }),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.loop_condition_invalid')
    expect(result.nodes.loop?.status).toBe('failed')
  })

  it('evaluates loop conditions through an injected script runtime', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 10, conditionMode: 'javascript', condition: 'iteration < 2' },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const calls: Array<{ source: string; iteration: number; functions: string[] }> = []
    const runtime: WorkflowScriptRuntime = {
      audit: () => ({ ok: true, issues: [], nodes: 0 }),
      evaluate: async (source, scope) => {
        calls.push({
          source,
          iteration: scope.iteration,
          functions: Object.keys(scope.functions),
        })
        return scope.iteration < 2
      },
    }
    const result = await runWorkflowGraph(graph, {
      scriptRuntime: runtime,
      scriptFunctions: { lookup: () => 'value' },
      executor: ({ node }) => (node.id === 'loop' ? { status: 'success' } : { status: 'success' }),
    })
    expect(result.status, result.error).toBe('success')
    expect(calls.map((call) => call.iteration)).toEqual([1, 2])
    expect(calls[0]?.source).toBe('iteration < 2')
    expect(calls[0]?.functions).toEqual(['lookup'])
  })

  it('fails a JavaScript loop without a sandbox runtime', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 3, conditionMode: 'javascript', condition: 'true' },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const result = await runWorkflowGraph(graph, {
      executor: () => ({ status: 'success' }),
    })
    expect(result.status).toBe('failed')
    expect(result.nodes.loop?.message).toBe('flow.script_runtime_missing')
  })

  it('requires JavaScript conditions to return a boolean', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 3, conditionMode: 'javascript', condition: 'output' },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const runtime: WorkflowScriptRuntime = {
      audit: () => ({ ok: true, issues: [], nodes: 0 }),
      evaluate: async () => 'not a boolean',
    }
    const result = await runWorkflowGraph(graph, {
      scriptRuntime: runtime,
      executor: () => ({ status: 'success' }),
    })
    expect(result.status).toBe('failed')
    expect(result.nodes.loop?.message).toBe('flow.script_result_invalid')
  })

  it('maps script runtime error codes without leaking internals', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 3, conditionMode: 'javascript', condition: 'true' },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    const runtime: WorkflowScriptRuntime = {
      audit: () => ({ ok: true, issues: [], nodes: 0 }),
      evaluate: async () => {
        throw Object.assign(new Error('secret host detail'), { code: 'flow.script_timeout' })
      },
    }
    const result = await runWorkflowGraph(graph, {
      scriptRuntime: runtime,
      executor: () => ({ status: 'success' }),
    })
    expect(result.status).toBe('failed')
    expect(result.nodes.loop?.message).toBe('flow.script_timeout')
  })

  it('evaluates safe and JavaScript condition nodes without the executor', async () => {
    const buildGraph = (mode: 'safe' | 'javascript'): YdWorkflowGraph => {
      const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
      const condition = createWorkflowNode('condition', { x: 200, y: 0 }, {
        id: 'condition',
        config: { mode, expression: 'inputs.in > 1' },
      })
      const yes = createWorkflowNode('action', { x: 400, y: 0 }, {
        id: 'yes',
        config: { name: 'Yes branch' },
      })
      const no = createWorkflowNode('action', { x: 400, y: 160 }, {
        id: 'no',
        config: { name: 'No branch' },
      })
      return {
        version: 1,
        id: 'condition-mode',
        name: 'Condition mode',
        nodes: [start, condition, yes, no],
        edges: [
          createWorkflowEdge('start', 'out', 'condition', 'in'),
          createWorkflowEdge('condition', 'true', 'yes', 'in'),
          createWorkflowEdge('condition', 'false', 'no', 'in'),
        ],
      }
    }
    const runtime: WorkflowScriptRuntime = {
      audit: () => ({ ok: true, issues: [], nodes: 0 }),
      evaluate: async (_source, scope) => Number(scope.inputs.in) > 1,
    }
    for (const mode of ['safe', 'javascript'] as const) {
      const calls: string[] = []
      const result = await runWorkflowGraph(buildGraph(mode), {
        scriptRuntime: runtime,
        executor: ({ node }) => {
          calls.push(node.id)
          return { status: 'success', output: 5 }
        },
      })
      expect(result.status, result.error).toBe('success')
      expect(calls).toEqual(['start', 'yes'])
      expect(calls).not.toContain('condition')
      expect(result.nodes.condition?.branch).toBe('true')
      expect(result.nodes.yes?.status).toBe('success')
      expect(result.nodes.no?.status).toBe('skipped')
    }
  })

  it('executes javascript conditions in the audited QuickJS sandbox', async () => {
    const { createQuickJsWorkflowRuntime } = await import('./script/index.js')
    const runtime = await createQuickJsWorkflowRuntime({ timeoutMs: 100 })
    const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 10, conditionMode: 'javascript', condition: 'iteration < 2' },
    })
    const condition = createWorkflowNode('condition', { x: 400, y: 0 }, {
      id: 'condition',
      config: { mode: 'javascript', expression: '(scope) => inputs.in === 5 && functions.allowed(5)' },
    })
    const yes = createWorkflowNode('action', { x: 600, y: 0 }, {
      id: 'yes',
      config: { name: 'Yes' },
    })
    const no = createWorkflowNode('action', { x: 600, y: 160 }, {
      id: 'no',
      config: { name: 'No' },
    })
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'quickjs-conditions',
      name: 'QuickJS conditions',
      nodes: [start, loop, condition, yes, no],
      edges: [
        createWorkflowEdge('start', 'out', loop.id, 'in'),
        createWorkflowEdge(loop.id, 'out', condition.id, 'in'),
        createWorkflowEdge(condition.id, 'true', yes.id, 'in'),
        createWorkflowEdge(condition.id, 'false', no.id, 'in'),
      ],
    }
    let loopCalls = 0
    const result = await runWorkflowGraph(graph, {
      scriptRuntime: runtime,
      scriptFunctions: { allowed: (value) => value === 5 },
      executor: ({ node }) => {
        if (node.id === loop.id) loopCalls += 1
        return { status: 'success', output: 5 }
      },
    })
    expect(result.status, result.error).toBe('success')
    expect(loopCalls).toBe(2)
    expect(result.nodes.condition?.branch).toBe('true')
    expect(result.nodes.yes?.status).toBe('success')
    expect(result.nodes.no?.status).toBe('skipped')
  })

  it('keeps executor mode for condition nodes by default', async () => {
    const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
    const condition = createWorkflowNode('condition', { x: 200, y: 0 }, {
      id: 'condition',
      config: { expression: 'inputs.in > 1' },
    })
    const yes = createWorkflowNode('end', { x: 400, y: 0 }, { id: 'yes' })
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'executor-condition',
      name: 'Executor condition',
      nodes: [start, condition, yes],
      edges: [
        createWorkflowEdge('start', 'out', 'condition', 'in'),
        createWorkflowEdge('condition', 'true', 'yes', 'in'),
      ],
    }
    const calls: string[] = []
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        calls.push(node.id)
        return node.id === 'condition'
          ? { status: 'success', branch: 'true' }
          : { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(calls).toEqual(['start', 'condition', 'yes'])
  })

  it('fans out parallel branches concurrently and joins after both finish', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const parallel = createWorkflowNode('parallel', { x: 200, y: 0 }, { id: 'parallel' })
    const left = createWorkflowNode('action', { x: 400, y: -100 }, {
      id: 'left',
      config: { name: 'Left' },
    })
    const right = createWorkflowNode('action', { x: 400, y: 100 }, {
      id: 'right',
      config: { name: 'Right' },
    })
    graph.nodes = [start, parallel, left, right, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', parallel.id, 'in'),
      createWorkflowEdge(parallel.id, 'out', left.id, 'in'),
      createWorkflowEdge(parallel.id, 'out2', right.id, 'in'),
      createWorkflowEdge(left.id, 'out', end.id, 'in'),
      createWorkflowEdge(right.id, 'out', end.id, 'in'),
    ]
    const started: string[] = []
    let endInputs: Record<string, unknown> | undefined
    let endCalls = 0
    let resolveLeft: ((result: YdWorkflowNodeResult) => void) | undefined
    let resolveRight: ((result: YdWorkflowNodeResult) => void) | undefined
    const execution = runWorkflowGraph(graph, {
      executor: ({ node, inputs }) => {
        if (node.id === left.id || node.id === right.id) {
          started.push(node.id)
          return new Promise<YdWorkflowNodeResult>((resolve) => {
            if (node.id === left.id) resolveLeft = resolve
            else resolveRight = resolve
          })
        }
        if (node.id === end.id) {
          endCalls += 1
          endInputs = inputs
        }
        return { status: 'success' }
      },
    })
    await vi.waitFor(() => expect(started).toEqual(['left', 'right']))
    resolveLeft?.({ status: 'success', output: 'L' })
    // The join must wait for the other active inbound edge. | 汇合必须等待另一条激活入边。
    await Promise.resolve()
    await Promise.resolve()
    expect(endCalls).toBe(0)
    resolveRight?.({ status: 'success', output: 'R' })
    const result = await execution
    expect(result.status).toBe('success')
    expect(endCalls).toBe(1)
    expect(endInputs?.in).toEqual(['L', 'R'])
  })

  it('cancels other executors in the same batch when one node fails', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const failing = createWorkflowNode('action', { x: 200, y: -100 }, {
      id: 'failing',
      config: { name: 'Failing' },
    })
    const hanging = createWorkflowNode('action', { x: 200, y: 100 }, {
      id: 'hanging',
      config: { name: 'Hanging' },
    })
    graph.nodes = [start, failing, hanging, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', failing.id, 'in'),
      createWorkflowEdge(start.id, 'out', hanging.id, 'in'),
      createWorkflowEdge(failing.id, 'out', end.id, 'in'),
      createWorkflowEdge(hanging.id, 'out', end.id, 'in'),
    ]
    let hangingSignal: AbortSignal | undefined
    const result = await runWorkflowGraph(graph, {
      executor: ({ node, signal }) => {
        if (node.id === failing.id) throw new Error('batch_failed')
        if (node.id === hanging.id) {
          hangingSignal = signal
          return new Promise<YdWorkflowNodeResult>(() => undefined)
        }
        return { status: 'success' }
      },
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('batch_failed')
    expect(result.nodes.hanging?.status).toBe('skipped')
    if (hangingSignal) expect(hangingSignal.aborted).toBe(true)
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

function conditionGraph(): YdWorkflowGraph {
  const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
  const condition = createWorkflowNode(
    'condition',
    { x: 200, y: 0 },
    { id: 'condition', config: { expression: 'true' } },
  )
  const yes = createWorkflowNode('action', { x: 400, y: -80 }, { id: 'yes', config: { name: 'Yes' } })
  const no = createWorkflowNode('action', { x: 400, y: 80 }, { id: 'no', config: { name: 'No' } })
  return {
    version: 1,
    id: 'condition-graph',
    name: 'Condition',
    nodes: [start, condition, yes, no],
    edges: [
      createWorkflowEdge('start', 'out', 'condition', 'in'),
      createWorkflowEdge('condition', 'true', 'yes', 'in'),
      createWorkflowEdge('condition', 'false', 'no', 'in'),
    ],
  }
}

function fanOutGraph(count: number): YdWorkflowGraph {
  const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
  const end = createWorkflowNode('end', { x: 400, y: 0 }, { id: 'end' })
  const actions = Array.from({ length: count }, (_item, index) =>
    createWorkflowNode(
      'action',
      { x: 200, y: index * 100 },
      { id: `a${index}`, config: { name: `Action ${index}` } },
    ),
  )
  return {
    version: 1,
    id: 'fan-out',
    name: 'Fan out',
    nodes: [start, ...actions, end],
    edges: [
      ...actions.map((action) => createWorkflowEdge('start', 'out', action.id, 'in')),
      ...actions.map((action) => createWorkflowEdge(action.id, 'out', 'end', 'in')),
    ],
  }
}

function singleNodeGraph(node: YdWorkflowNode): YdWorkflowGraph {
  const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
  const end = createWorkflowNode('end', { x: 300, y: 0 }, { id: 'end' })
  return {
    version: 1,
    id: 'single',
    name: 'Single',
    nodes: [start, node, end],
    edges: [
      createWorkflowEdge('start', 'out', node.id, 'in'),
      createWorkflowEdge(node.id, 'out', 'end', 'in'),
    ],
  }
}

describe('workflow engine hardening', () => {
  it('exposes documented safety caps for concurrency and run budgets', () => {
    expect(WORKFLOW_SAFETY_LIMITS.maxParallel).toBe(16)
    expect(WORKFLOW_SAFETY_LIMITS.runDurationMs).toBe(30 * 60 * 1000)
    expect(WORKFLOW_SAFETY_LIMITS.totalAttempts).toBe(1000)
  })

  it('marks condition and approval as required-branch nodes', () => {
    expect(getWorkflowNodeDefinition('condition')?.branchPolicy).toBe('required')
    expect(getWorkflowNodeDefinition('approval')?.branchPolicy).toBe('required')
    expect(getWorkflowNodeDefinition('action')?.branchPolicy).toBeUndefined()
  })

  it('fails a condition that omits its required branch', async () => {
    const graph = conditionGraph()
    const events: YdWorkflowRunEvent[] = []
    const executor = vi.fn(async ({ node }: { node: { id: string } }) =>
      node.id === 'condition'
        ? { status: 'success' as const }
        : { status: 'success' as const },
    )
    const result = await runWorkflowGraph(graph, {
      executor,
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.branch_required')
    expect(result.nodes.condition?.status).toBe('failed')
    expect(result.nodes.condition?.message).toBe('flow.branch_required')
    expect(result.nodes.yes?.status).toBe('skipped')
    expect(result.nodes.no?.status).toBe('skipped')
    expect(events.some((event) => event.type === 'node-skip' && event.nodeId === 'yes')).toBe(true)
  })

  it('fails a node that returns unknown branch ports and skips downstream', async () => {
    const graph = conditionGraph()
    const events: YdWorkflowRunEvent[] = []
    const executor = vi.fn(async ({ node }: { node: { id: string } }) =>
      node.id === 'condition'
        ? { status: 'success' as const, branch: ['true', 'maybe'] }
        : { status: 'success' as const },
    )
    const result = await runWorkflowGraph(graph, {
      executor,
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.branch_invalid')
    expect(result.nodes.condition?.status).toBe('failed')
    expect(result.nodes.condition?.message).toBe('flow.branch_invalid')
    expect(result.nodes.yes?.status).toBe('skipped')
    expect(result.nodes.no?.status).toBe('skipped')
    expect(events.some((event) => event.type === 'error' && event.nodeId === 'condition')).toBe(true)
  })

  it('activates every output when an all-policy node omits its branch', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const parallel = createWorkflowNode('parallel', { x: 200, y: 0 }, { id: 'parallel' })
    const left = createWorkflowNode('action', { x: 400, y: -80 }, { id: 'left', config: { name: 'L' } })
    const right = createWorkflowNode('action', { x: 400, y: 80 }, { id: 'right', config: { name: 'R' } })
    graph.nodes = [start, parallel, left, right]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', 'parallel', 'in'),
      createWorkflowEdge('parallel', 'out', 'left', 'in'),
      createWorkflowEdge('parallel', 'out2', 'right', 'in'),
    ]
    const executor = vi.fn(async () => ({ status: 'success' as const }))
    const result = await runWorkflowGraph(graph, { executor })
    expect(result.status, result.error).toBe('success')
    expect(result.nodes.left?.status).toBe('success')
    expect(result.nodes.right?.status).toBe('success')
  })

  it.each([Number.NaN, 0, 2.7, Number.POSITIVE_INFINITY])(
    'normalizes maxParallel %s without skipping execution',
    async (maxParallel) => {
      const graph = fanOutGraph(4)
      const executor = vi.fn(async () => ({ status: 'success' as const }))
      const result = await runWorkflowGraph(graph, { executor, maxParallel })
      expect(result.status).toBe('success')
      expect(executor).toHaveBeenCalledTimes(6)
      for (let index = 0; index < 4; index += 1) {
        expect(result.nodes[`a${index}`]?.status).toBe('success')
      }
    },
  )

  it('fails the run when the total attempt budget is exhausted', async () => {
    const graph = validGraph()
    const events: YdWorkflowRunEvent[] = []
    const executor = vi.fn(async () => ({ status: 'success' as const }))
    const result = await runWorkflowGraph(graph, {
      executor,
      maxTotalAttempts: 2,
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.attempts_exceeded')
    expect(executor).toHaveBeenCalledTimes(2)
    expect(result.nodes.end?.status).toBe('failed')
    expect(events.some((event) => event.type === 'error' && event.message === 'flow.attempts_exceeded')).toBe(true)
    expect(events.at(-1)?.type).toBe('finish')
  })

  it('counts retries against the total attempt budget', async () => {
    const graph = validGraph()
    graph.nodes[1].config = { name: 'Notify', retries: 5 }
    let actionCalls = 0
    const executor = vi.fn(async ({ node }: { node: { id: string } }) => {
      if (node.id === 'action') {
        actionCalls += 1
        return { status: 'failed' as const }
      }
      return { status: 'success' as const }
    })
    const result = await runWorkflowGraph(graph, { executor, maxTotalAttempts: 3 })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.attempts_exceeded')
    expect(actionCalls).toBe(2)
    expect(result.nodes.action?.status).toBe('failed')
    expect(result.nodes.action?.message).toBe('flow.attempts_exceeded')
  })

  it('counts loop iterations against the total attempt budget', async () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: 10 },
    })
    graph.nodes = [start, loop, end]
    graph.edges = [
      createWorkflowEdge(start.id, 'out', loop.id, 'in'),
      createWorkflowEdge(loop.id, 'out', end.id, 'in'),
    ]
    let loopCalls = 0
    const executor = vi.fn(async ({ node }: { node: { id: string } }) => {
      if (node.id === 'loop') loopCalls += 1
      return { status: 'success' as const }
    })
    const result = await runWorkflowGraph(graph, { executor, maxTotalAttempts: 3 })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.attempts_exceeded')
    expect(loopCalls).toBe(2)
    expect(result.nodes.loop?.message).toBe('flow.attempts_exceeded')
    expect(result.nodes[end.id]?.status).toBe('skipped')
  })

  it('aborts a run that exceeds its duration budget even when the executor hangs', async () => {
    const graph = validGraph()
    const events: YdWorkflowRunEvent[] = []
    const result = await runWorkflowGraph(graph, {
      maxRunDurationMs: 10,
      executor: () => new Promise<YdWorkflowNodeResult>(() => undefined),
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.run_timeout')
    expect(result.nodes.start?.status).toBe('failed')
    expect(events.some((event) => event.type === 'error' && event.message === 'flow.run_timeout')).toBe(true)
    expect(events.at(-1)?.type).toBe('finish')
    for (const node of graph.nodes) expect(result.nodes[node.id]).toBeDefined()
  })

  it.each([
    { label: 'maxIterations 0', config: { maxIterations: 0 }, field: 'flow.config_max_iterations' },
    { label: 'maxIterations 101', config: { maxIterations: 101 }, field: 'flow.config_max_iterations' },
    { label: 'maxIterations NaN', config: { maxIterations: Number.NaN }, field: 'flow.config_max_iterations' },
    {
      label: 'maxIterations Infinity',
      config: { maxIterations: Number.POSITIVE_INFINITY },
      field: 'flow.config_max_iterations',
    },
    { label: 'maxIterations text', config: { maxIterations: 'many' }, field: 'flow.config_max_iterations' },
  ])('rejects invalid number configs: $label', ({ config, field }) => {
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      title: 'Loop',
      config,
    })
    const issue = validateWorkflowGraph(singleNodeGraph(loop)).find(
      (item) => item.code === 'invalid_number' && item.nodeId === 'loop',
    )
    expect(issue).toBeDefined()
    expect(issue?.severity).toBe('error')
    expect(issue?.messageKey).toBe('flow.issue_invalid_number')
    expect(issue?.params).toEqual({ field, node: 'Loop' })
  })

  it('accepts numeric strings inside number bounds', () => {
    const loop = createWorkflowNode('loop', { x: 200, y: 0 }, {
      id: 'loop',
      config: { maxIterations: '5' },
    })
    const issues = validateWorkflowGraph(singleNodeGraph(loop))
    expect(issues.some((issue) => issue.code === 'invalid_number')).toBe(false)
  })

  it.each([
    { label: 'timeout -1', config: { tool: 'search', timeout: -1 }, field: 'flow.config_timeout' },
    { label: 'timeout 601', config: { tool: 'search', timeout: 601 }, field: 'flow.config_timeout' },
    { label: 'retries -1', config: { tool: 'search', retries: -1 }, field: 'flow.config_retries' },
    { label: 'retries 11', config: { tool: 'search', retries: 11 }, field: 'flow.config_retries' },
  ])('rejects out-of-range tool configs: $label', ({ config, field }) => {
    const tool = createWorkflowNode('tool', { x: 200, y: 0 }, {
      id: 'tool',
      title: 'Tool',
      config,
    })
    const issue = validateWorkflowGraph(singleNodeGraph(tool)).find(
      (item) => item.code === 'invalid_number' && item.nodeId === 'tool',
    )
    expect(issue).toBeDefined()
    expect(issue?.messageKey).toBe('flow.issue_invalid_number')
    expect(issue?.params).toEqual({ field, node: 'Tool' })
  })

  it('rejects select values outside the declared options', () => {
    const webhook = createWorkflowNode('webhook', { x: 0, y: 0 }, {
      id: 'webhook',
      title: 'Hook',
      config: { url: 'https://example.com/hook', method: 'PATCH' },
    })
    const end = createWorkflowNode('end', { x: 200, y: 0 }, { id: 'end' })
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'webhook-graph',
      name: 'Webhook',
      nodes: [webhook, end],
      edges: [createWorkflowEdge('webhook', 'out', 'end', 'in')],
    }
    const issue = validateWorkflowGraph(graph).find((item) => item.code === 'invalid_option')
    expect(issue).toBeDefined()
    expect(issue?.messageKey).toBe('flow.issue_invalid_option')
    expect(issue?.params).toEqual({ field: 'flow.config_method', node: 'Hook' })
  })

  it('rejects non-boolean values for boolean config fields', () => {
    const flagDefinition: YdWorkflowNodeDefinition = {
      type: 'flag',
      category: 'logic',
      labelKey: 'flag',
      icon: 'toggle',
      color: '#336699',
      inputs: [{ id: 'in', labelKey: 'flow.inputs' }],
      outputs: [{ id: 'out', labelKey: 'flow.outputs' }],
      config: [{ key: 'flag', type: 'boolean', labelKey: 'flow.config_name' }],
    }
    const invalid = createWorkflowNode('flag', { x: 200, y: 0 }, {
      id: 'flag',
      title: 'Flag',
      config: { flag: 'yes' },
    })
    const invalidIssue = validateWorkflowGraph(singleNodeGraph(invalid), [flagDefinition]).find(
      (item) => item.code === 'invalid_boolean',
    )
    expect(invalidIssue).toBeDefined()
    expect(invalidIssue?.messageKey).toBe('flow.issue_invalid_boolean')
    expect(invalidIssue?.params).toEqual({ field: 'flow.config_name', node: 'Flag' })

    const valid = createWorkflowNode('flag', { x: 200, y: 0 }, {
      id: 'flag',
      config: { flag: true },
    })
    expect(
      validateWorkflowGraph(singleNodeGraph(valid), [flagDefinition]).some(
        (item) => item.code === 'invalid_boolean',
      ),
    ).toBe(false)
  })

  it('runs only selected roots and skips the other triggers', async () => {
    const w1 = createWorkflowNode('webhook', { x: 0, y: 0 }, {
      id: 'w1',
      config: { url: 'https://example.com/one', method: 'POST' },
    })
    const w2 = createWorkflowNode('webhook', { x: 0, y: 200 }, {
      id: 'w2',
      config: { url: 'https://example.com/two', method: 'POST' },
    })
    const sink1 = createWorkflowNode('action', { x: 200, y: 0 }, {
      id: 'sink1',
      config: { name: 'Sink 1' },
    })
    const sink2 = createWorkflowNode('action', { x: 200, y: 200 }, {
      id: 'sink2',
      config: { name: 'Sink 2' },
    })
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'two-roots',
      name: 'Two roots',
      nodes: [w1, w2, sink1, sink2],
      edges: [
        createWorkflowEdge('w1', 'out', 'sink1', 'in'),
        createWorkflowEdge('w2', 'out', 'sink2', 'in'),
      ],
    }
    const events: YdWorkflowRunEvent[] = []
    const executor = vi.fn(async (_context: { node: { id: string } }) => ({
      status: 'success' as const,
    }))
    const result = await runWorkflowGraph(graph, {
      executor,
      rootIds: ['w1'],
      onEvent: (event) => events.push(event),
    })
    expect(result.status, result.error).toBe('success')
    expect(executor.mock.calls.map((call) => call[0].node.id).sort()).toEqual(['sink1', 'w1'])
    expect(result.nodes.w2?.status).toBe('skipped')
    expect(result.nodes.sink2?.status).toBe('skipped')
    expect(events.some((event) => event.type === 'node-skip' && event.nodeId === 'w2')).toBe(true)
  })

  it('rejects non-root selections before running', async () => {
    const graph = validGraph()
    const executor = vi.fn()
    const result = await runWorkflowGraph(graph, { executor, rootIds: ['action'] })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.root_invalid')
    expect(executor).not.toHaveBeenCalled()
    for (const node of graph.nodes) expect(result.nodes[node.id]?.status).toBe('skipped')
  })

  it('rejects an empty root selection instead of silently succeeding', async () => {
    const graph = validGraph()
    const executor = vi.fn()
    const result = await runWorkflowGraph(graph, { executor, rootIds: [] })
    expect(result.status).toBe('failed')
    expect(result.error).toBe('flow.root_invalid')
    expect(executor).not.toHaveBeenCalled()
  })

  it('does not activate downstream nodes when the trigger is skipped', async () => {
    const graph = validGraph()
    const calls: string[] = []
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) => {
        calls.push(node.id)
        return node.id === 'start' ? { status: 'skipped' } : { status: 'success' }
      },
    })
    expect(result.status).toBe('success')
    expect(calls).toEqual(['start'])
    expect(result.nodes.start?.status).toBe('skipped')
    expect(result.nodes.action?.status).toBe('skipped')
    expect(result.nodes.end?.status).toBe('skipped')
  })

  it('rejects prototype-like node ids before execution', () => {
    const graph = validGraph()
    graph.nodes[0] = { ...graph.nodes[0]!, id: '__proto__' }
    const issues = validateWorkflowGraph(graph)
    expect(issues.some((issue) => issue.code === 'unsafe_node_id')).toBe(true)
  })

  it('marks every unrun node skipped after a mid-graph failure', async () => {
    const graph = validGraph()
    const events: YdWorkflowRunEvent[] = []
    const result = await runWorkflowGraph(graph, {
      executor: ({ node }) =>
        node.id === 'action'
          ? { status: 'failed' as const, message: 'boom' }
          : { status: 'success' as const },
      onEvent: (event) => events.push(event),
    })
    expect(result.status).toBe('failed')
    expect(result.nodes.end?.status).toBe('skipped')
    expect(events.some((event) => event.type === 'node-skip' && event.nodeId === 'end')).toBe(true)
  })

  it('marks every unrun node skipped after cancellation', async () => {
    const graph = validGraph()
    const controller = new AbortController()
    const events: YdWorkflowRunEvent[] = []
    const executor = vi.fn(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise<YdWorkflowNodeResult>((resolve) => {
          signal.addEventListener('abort', () => resolve({ status: 'skipped' }), { once: true })
        }),
    )
    const execution = runWorkflowGraph(graph, {
      executor,
      signal: controller.signal,
      onEvent: (event) => events.push(event),
    })
    await vi.waitFor(() => expect(executor).toHaveBeenCalled())
    controller.abort()
    const result = await execution
    expect(result.status).toBe('cancelled')
    for (const node of graph.nodes) expect(result.nodes[node.id]).toBeDefined()
    expect(result.nodes.action?.status).toBe('skipped')
    expect(result.nodes.end?.status).toBe('skipped')
    expect(events.some((event) => event.type === 'node-skip' && event.nodeId === 'end')).toBe(true)
  })

  it('drops prototype-polluting config keys during normalization', () => {
    const config = JSON.parse(
      '{"name":"x","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"prototype":{"polluted":true}}',
    ) as Record<string, unknown>
    const { graph } = normalizeWorkflowGraph({
      nodes: [{ id: 'a', type: 'action', position: { x: 0, y: 0 }, config }],
      edges: [],
    })
    const stored = graph.nodes[0].config
    expect(Object.prototype.hasOwnProperty.call(stored, '__proto__')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(stored, 'constructor')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(stored, 'prototype')).toBe(false)
    expect(Object.getPrototypeOf(stored)).toBe(Object.prototype)
    const probe: Record<string, unknown> = {}
    expect(probe.polluted).toBeUndefined()
  })

  it('deep-clones graph metadata during normalization', () => {
    const raw = {
      nodes: [{ id: 'a', type: 'start', position: { x: 0, y: 0 } }],
      edges: [],
      metadata: { nested: { value: 1 } },
    }
    const { graph } = normalizeWorkflowGraph(raw)
    expect(graph.metadata).not.toBe(raw.metadata)
    raw.metadata.nested.value = 9
    expect((graph.metadata?.nested as { value: number }).value).toBe(1)
  })

  it('clamps positions and treats non-finite coordinates as zero', () => {
    const { graph } = normalizeWorkflowGraph({
      nodes: [
        { id: 'a', type: 'start', position: { x: 2_000_000, y: -2_000_000 } },
        { id: 'b', type: 'start', position: { x: Number.NaN, y: Number.POSITIVE_INFINITY } },
      ],
      edges: [],
    })
    expect(graph.nodes[0].position).toEqual({ x: 1_000_000, y: -1_000_000 })
    expect(graph.nodes[1].position).toEqual({ x: 0, y: 0 })
  })

  it('reports recoverable normalization warnings without changing errors', () => {
    const { graph, errors, warnings } = normalizeWorkflowGraph({
      nodes: [
        null,
        { id: 'a', type: 'start', position: { x: 0, y: 0 } },
        { id: 'a', type: 'start', position: { x: 0, y: 0 } },
        { id: 'b', type: 'mystery', position: { x: 0, y: 0 } },
      ],
      edges: [
        null,
        { id: 'e1', source: 'a', target: 'missing' },
        { id: 'e2', source: 'a', sourcePort: 'out', target: 'b', targetPort: 'in' },
      ],
    })
    expect(errors).toEqual(['duplicate_node_id'])
    expect(warnings).toContain('invalid_node')
    expect(warnings).toContain('duplicate_node_id')
    expect(warnings).toContain('unknown_node_type')
    expect(warnings).toContain('invalid_edge')
    expect(warnings).toContain('dangling_edge')
    expect(graph.nodes.some((node) => node.type === 'mystery')).toBe(true)
  })

  it('merges config overrides over generated defaults and keeps replacing other fields', () => {
    const tool = createWorkflowNode('tool', { x: 1, y: 2 }, {
      id: 'tool',
      title: 'Tool',
      config: { retries: 2 },
    })
    expect(tool.config.timeout).toBe(30)
    expect(tool.config.retries).toBe(2)
    expect(tool.config.args).toEqual({})

    const action = createWorkflowNode('action', { x: 0, y: 0 }, { config: { name: 'Notify' } })
    expect(action.config).toEqual({ name: 'Notify', params: {} })

    const replaced = createWorkflowNode('action', { x: 0, y: 0 }, {
      position: { x: 9, y: 9 },
      status: 'success',
      title: 'Custom',
    })
    expect(replaced.position).toEqual({ x: 9, y: 9 })
    expect(replaced.status).toBe('success')
    expect(replaced.title).toBe('Custom')
  })

  it('never fails a run when the host event callback throws', async () => {
    const graph = validGraph()
    const executor = vi.fn(({ node, log }: { node: { id: string }; log: (message: string) => void }) => {
      if (node.id === 'action') log('host callback check')
      return { status: 'success' as const }
    })
    const onEvent = vi.fn((_event: YdWorkflowRunEvent): void => {
      throw new Error('host_callback_failed')
    })
    const result = await runWorkflowGraph(graph, { executor, onEvent })
    expect(result.status).toBe('success')
    expect(executor).toHaveBeenCalledTimes(3)
    expect(onEvent).toHaveBeenCalled()
  })

  it('normalizes issues and load warnings into one diagnostic list', () => {
    const diagnostics = createWorkflowDiagnostics(
      [
        {
          severity: 'error',
          code: 'no_start',
          messageKey: 'flow.issue_no_start',
        },
      ],
      ['unsupported_node:mystery-node', 'connection_rejected'],
    )

    expect(diagnostics).toEqual([
      {
        source: 'validation',
        severity: 'error',
        code: 'no_start',
        messageKey: 'flow.issue_no_start',
      },
      {
        source: 'load',
        severity: 'warning',
        code: 'unsupported_node',
        detail: 'mystery-node',
        message: 'unsupported_node:mystery-node',
      },
      {
        source: 'load',
        severity: 'warning',
        code: 'connection_rejected',
        detail: '',
        message: 'connection_rejected',
      },
    ])
  })

  it('filters diagnostics only when the host predicate returns false', () => {
    const diagnostics = createWorkflowDiagnostics(
      [
        { severity: 'error', code: 'no_start', messageKey: 'flow.issue_no_start' },
        { severity: 'warning', code: 'no_end', messageKey: 'flow.issue_no_end' },
      ],
      ['unsupported_node:mystery'],
    )

    expect(filterWorkflowDiagnostics(diagnostics)).toEqual(diagnostics)
    expect(
      filterWorkflowDiagnostics(diagnostics, (diagnostic) => diagnostic.code !== 'no_end').map(
        (diagnostic) => diagnostic.code,
      ),
    ).toEqual(['no_start', 'unsupported_node'])
    // Only an explicit false suppresses; undefined keeps the diagnostic visible.
    // 仅显式 false 才抑制；undefined 保持可见。
    expect(
      filterWorkflowDiagnostics(diagnostics, () => undefined as unknown as boolean),
    ).toEqual(diagnostics)
    expect(
      filterWorkflowDiagnostics(diagnostics, () => {
        throw new Error('host_filter_failed')
      }),
    ).toEqual(diagnostics)
  })

  it('cancels the default delay executor promptly and clears its timer', async () => {
    vi.useFakeTimers()
    try {
      const graph = createEmptyWorkflowGraph()
      const start = graph.nodes[0]
      const end = graph.nodes[1]
      const delay = createWorkflowNode('delay', { x: 200, y: 0 }, {
        id: 'delay',
        config: { durationMs: 10_000 },
      })
      graph.nodes = [start, delay, end]
      graph.edges = [
        createWorkflowEdge(start.id, 'out', 'delay', 'in'),
        createWorkflowEdge('delay', 'out', end.id, 'in'),
      ]
      const controller = new AbortController()
      const execution = runWorkflowGraph(graph, { signal: controller.signal })
      await vi.advanceTimersByTimeAsync(120)
      await vi.advanceTimersByTimeAsync(0)
      controller.abort()
      const result = await execution
      expect(result.status).toBe('cancelled')
      expect(result.nodes.delay?.status).toBe('skipped')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})