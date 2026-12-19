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
  type YdWorkflowNodeDefinition,
  type YdWorkflowNodeResult,
  type YdWorkflowRunEvent,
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
    // Structural rejection still terminates with finish. | 结构拒绝同样以 finish 收尾。
    expect(events.map((event) => event.type)).toEqual(['error', 'finish'])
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