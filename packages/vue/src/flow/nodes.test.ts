import { describe, expect, it } from 'vitest'
import { Editor, Graph, type IBaklavaViewModel } from 'baklavajs'
import {
  BUILTIN_WORKFLOW_NODES,
  createEmptyWorkflowGraph,
  createWorkflowEdge,
  createWorkflowNode,
  validateWorkflowGraph,
  type YdWorkflowGraph,
  type YdWorkflowNodeDefinition,
} from '@yd-uikit/headless'
import {
  applyWorkflowToBaklava,
  cloneWorkflowConfig,
  createWorkflowNodeInstance,
  findIntroducedConnectionIssues,
  getWorkflowNodeConstructor,
  graphToWorkflow,
  registerWorkflowNodeTypes,
  safeJsonStringify,
} from './nodes'

function sampleGraph(): YdWorkflowGraph {
  const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start', title: '开始' })
  const agent = createWorkflowNode(
    'agent',
    { x: 200, y: 0 },
    {
      id: 'agent',
      title: '智能体',
      config: { agent: 'diagnosis', prompt: '分析', temperature: 0.2 },
    },
  )
  const end = createWorkflowNode('end', { x: 400, y: 0 }, { id: 'end', title: '结束' })
  return {
    version: 1,
    id: 'test',
    name: 'Test',
    nodes: [start, agent, end],
    edges: [
      createWorkflowEdge('start', 'out', 'agent', 'in'),
      createWorkflowEdge('agent', 'out', 'end', 'in'),
    ],
  }
}

function viewModelFor(editor: Editor): IBaklavaViewModel {
  const graph = new Graph(editor)
  return {
    editor,
    displayedGraph: graph,
  } as unknown as IBaklavaViewModel
}

describe('workflow Baklava conversion', () => {
  it('round-trips nodes, ports and edges', () => {
    const editor = new Editor()
    registerWorkflowNodeTypes(editor, BUILTIN_WORKFLOW_NODES)
    const viewModel = viewModelFor(editor)
    const source = sampleGraph()
    source.edges[0].arrow = 'both'
    source.edges[0].animated = true
    const applied = applyWorkflowToBaklava(
      viewModel,
      source,
      BUILTIN_WORKFLOW_NODES,
      (definition) => definition.type,
    )
    expect(applied.warnings).toEqual([])
    expect(applied.added).toBe(3)
    expect(applied.connected).toBe(2)

    const projected = graphToWorkflow(viewModel)
    expect(projected.nodes.map((node) => node.id).sort()).toEqual(['agent', 'end', 'start'])
    expect(projected.edges).toHaveLength(2)
    const nodeIds = new Set(projected.nodes.map((node) => node.id))
    for (const edge of projected.edges) {
      expect(nodeIds.has(edge.source)).toBe(true)
      expect(nodeIds.has(edge.target)).toBe(true)
      expect(edge.sourcePort).toBe('out')
      expect(edge.targetPort).toBe('in')
    }
    expect(projected.edges[0].arrow).toBe('both')
    expect(projected.edges[0].animated).toBe(true)
    const issues = validateWorkflowGraph(projected, BUILTIN_WORKFLOW_NODES)
    expect(issues.some((issue) => issue.code === 'dangling_edge')).toBe(false)
  })

  it('reflects in-place nested config mutations', () => {
    const editor = new Editor()
    registerWorkflowNodeTypes(editor, BUILTIN_WORKFLOW_NODES)
    const viewModel = viewModelFor(editor)
    const source = sampleGraph()
    const agent = source.nodes.find((node) => node.id === 'agent')
    if (!agent) throw new Error('agent node missing')
    agent.config = { ...agent.config, nested: { value: 1 } }
    applyWorkflowToBaklava(viewModel, source, BUILTIN_WORKFLOW_NODES, (definition) => definition.type)

    const liveAgent = viewModel.displayedGraph.findNodeById('agent') as {
      config: { nested: { value: number } }
    } | undefined
    if (!liveAgent) throw new Error('agent node missing')
    liveAgent.config.nested.value = 2

    const projected = graphToWorkflow(viewModel)
    const agentProjection = projected.nodes.find((node) => node.id === 'agent')
    expect(agentProjection?.config.nested).toEqual({ value: 2 })
  })

  it('preserves graph id, name and metadata across conversion', () => {
    const editor = new Editor()
    registerWorkflowNodeTypes(editor, BUILTIN_WORKFLOW_NODES)
    const viewModel = viewModelFor(editor)
    const source = sampleGraph()
    source.metadata = { owner: 'team', tags: ['a'] }
    applyWorkflowToBaklava(viewModel, source, BUILTIN_WORKFLOW_NODES, (definition) => definition.type)

    const projected = graphToWorkflow(viewModel)
    expect(projected.id).toBe('test')
    expect(projected.name).toBe('Test')
    expect(projected.metadata).toEqual({ owner: 'team', tags: ['a'] })
  })

  it('falls back to built-in definitions when only custom definitions are supplied', () => {
    const editor = new Editor()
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
    registerWorkflowNodeTypes(editor, [customDefinition])
    const viewModel = viewModelFor(editor)
    const source = sampleGraph()
    for (const node of source.nodes) node.title = ''
    const applied = applyWorkflowToBaklava(
      viewModel,
      source,
      [customDefinition],
      (definition) => `localized:${definition.type}`,
    )
    // start/end are not in the custom catalogue but must still resolve. | 自定义目录只含一个类型，start/end 仍须解析。
    expect(applied.warnings).toEqual([])
    expect(applied.added).toBe(3)
    const live = viewModel.displayedGraph
    expect(live.findNodeById('start')?.title).toBe('localized:start')
    expect(live.findNodeById('agent')?.title).toBe('localized:agent')
    expect(live.findNodeById('end')?.title).toBe('localized:end')
  })

  it('localises empty and label-key titles while preserving explicit titles', () => {
    const editor = new Editor()
    registerWorkflowNodeTypes(editor, BUILTIN_WORKFLOW_NODES)
    const viewModel = viewModelFor(editor)
    const source = sampleGraph()
    source.nodes[0].title = ''
    source.nodes[1].title = '智能体'
    source.nodes[2].title = 'flow.end'
    applyWorkflowToBaklava(viewModel, source, BUILTIN_WORKFLOW_NODES, (definition) =>
      definition.type === 'start' ? '开始' : definition.type === 'end' ? '结束' : '智能体',
    )
    const live = viewModel.displayedGraph
    expect(live.findNodeById('start')?.title).toBe('开始')
    expect(live.findNodeById('agent')?.title).toBe('智能体')
    expect(live.findNodeById('end')?.title).toBe('结束')
  })

  it('caches constructors by definition content, not by type', () => {
    const first: YdWorkflowNodeDefinition = {
      type: 'cache-node',
      category: 'custom',
      labelKey: 'flow.custom',
      icon: 'blocks',
      color: '#475467',
      inputs: [{ id: 'alpha', labelKey: 'flow.inputs' }],
      outputs: [{ id: 'out', labelKey: 'flow.outputs' }],
      config: [],
    }
    const second: YdWorkflowNodeDefinition = {
      ...first,
      inputs: [{ id: 'beta', labelKey: 'flow.inputs' }],
    }
    const FirstConstructor = getWorkflowNodeConstructor(first)
    const SecondConstructor = getWorkflowNodeConstructor(second)
    expect(SecondConstructor).not.toBe(FirstConstructor)
    // Identical content reuses the cached constructor. | 内容相同则复用缓存构造器。
    expect(getWorkflowNodeConstructor({ ...first })).toBe(FirstConstructor)
    const firstNode = new FirstConstructor() as { inputs: Record<string, unknown> }
    const secondNode = new SecondConstructor() as { inputs: Record<string, unknown> }
    expect(Object.keys(firstNode.inputs)).toEqual(['alpha'])
    expect(Object.keys(secondNode.inputs)).toEqual(['beta'])
  })

  it('gives each node independent default config objects', () => {
    const definition = BUILTIN_WORKFLOW_NODES.find((item) => item.type === 'action')
    if (!definition) throw new Error('action definition missing')
    const first = createWorkflowNodeInstance(definition, 'a', { x: 0, y: 0 })
    const second = createWorkflowNodeInstance(definition, 'b', { x: 0, y: 0 })
    expect(first.config.params).not.toBe(second.config.params)
    const params = first.config.params as Record<string, unknown>
    params.injected = true
    expect(second.config.params).toEqual({})
  })

  it('drops prototype-manipulating config keys while cloning', () => {
    // JSON.parse creates own `__proto__` data properties without invoking the setter.
    // JSON.parse 生成自有的 `__proto__` 数据属性，且不触发 setter。
    const hostile = JSON.parse(
      '{"__proto__":{"injected":"yes"},"safe":"kept","list":[1,{"ok":true}],"nested":{"__proto__":{"injected":"yes"},"count":2}}',
    ) as Record<string, unknown>
    const cloned = cloneWorkflowConfig(hostile)
    expect(Object.getPrototypeOf(cloned)).toBe(Object.prototype)
    expect(Object.prototype.hasOwnProperty.call(cloned, '__proto__')).toBe(false)
    expect((cloned as { injected?: string }).injected).toBeUndefined()
    expect(cloned.safe).toBe('kept')
    expect(cloned.list).toEqual([1, { ok: true }])
    const nested = cloned.nested as Record<string, unknown>
    expect(Object.getPrototypeOf(nested)).toBe(Object.prototype)
    expect(Object.prototype.hasOwnProperty.call(nested, '__proto__')).toBe(false)
    expect((nested as { injected?: string }).injected).toBeUndefined()
    expect(nested.count).toBe(2)

    const reserved = JSON.parse(
      '{"constructor":{"prototype":{"polluted":true}},"prototype":"value","normal":1}',
    ) as Record<string, unknown>
    const filtered = cloneWorkflowConfig(reserved)
    expect(Object.prototype.hasOwnProperty.call(filtered, 'constructor')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(filtered, 'prototype')).toBe(false)
    expect(filtered.normal).toBe(1)
    expect((Object.prototype as { polluted?: boolean }).polluted).toBeUndefined()
  })

  it('projects cyclic host configs without throwing during load or render', () => {
    const editor = new Editor()
    registerWorkflowNodeTypes(editor, BUILTIN_WORKFLOW_NODES)
    const viewModel = viewModelFor(editor)
    const source = sampleGraph()
    const agent = source.nodes.find((node) => node.id === 'agent')
    if (!agent) throw new Error('agent node missing')
    const cyclic: Record<string, unknown> = { ...agent.config, nested: { value: 1 } }
    cyclic.self = cyclic
    agent.config = cyclic

    expect(() =>
      applyWorkflowToBaklava(viewModel, source, BUILTIN_WORKFLOW_NODES, (definition) => definition.type),
    ).not.toThrow()
    const projected = graphToWorkflow(viewModel)
    const agentProjection = projected.nodes.find((node) => node.id === 'agent')
    // Cyclic branches are cut so the projected model remains JSON-safe.
    // 循环分支被截断，使投影模型保持 JSON 安全。
    expect(agentProjection?.config.prompt).toBe('分析')
    expect(agentProjection?.config.self).toBeDefined()
    expect(() => JSON.stringify(projected)).not.toThrow()

    // Serialization stays deterministic and never throws on unsupported values.
    // 序列化保持确定性，且遇到不支持的值也不抛出。
    const shared = { key: 'value' }
    expect(safeJsonStringify({ first: shared, second: shared })).toBe(
      safeJsonStringify({ first: shared, second: shared }),
    )
    expect(safeJsonStringify({ value: BigInt(1) })).toBe('{"value":"bigint:1"}')
  })

  it('returns independent config clones even when serialization is cached', () => {
    const editor = new Editor()
    registerWorkflowNodeTypes(editor, BUILTIN_WORKFLOW_NODES)
    const viewModel = viewModelFor(editor)
    applyWorkflowToBaklava(viewModel, sampleGraph(), BUILTIN_WORKFLOW_NODES, (definition) => definition.type)

    const first = graphToWorkflow(viewModel)
    const firstAgent = first.nodes.find((node) => node.id === 'agent')
    if (!firstAgent) throw new Error('agent node missing')
    firstAgent.config.prompt = 'mutated'

    const second = graphToWorkflow(viewModel)
    const secondAgent = second.nodes.find((node) => node.id === 'agent')
    if (!secondAgent) throw new Error('agent node missing')
    expect(secondAgent).not.toBe(firstAgent)
    expect(secondAgent.config).not.toBe(firstAgent.config)
    expect(secondAgent.config.prompt).toBe('分析')
  })
})

describe('workflow connection validation', () => {
  function baseGraph(): YdWorkflowGraph {
    const start = createWorkflowNode('start', { x: 0, y: 0 }, { id: 'start' })
    const first = createWorkflowNode('action', { x: 200, y: 0 }, {
      id: 'first',
      config: { name: 'First' },
    })
    const second = createWorkflowNode('action', { x: 400, y: 0 }, {
      id: 'second',
      config: { name: 'Second' },
    })
    const end = createWorkflowNode('end', { x: 600, y: 0 }, { id: 'end' })
    return {
      version: 1,
      id: 'graph',
      name: 'Connection validation',
      nodes: [start, first, second, end],
      edges: [
        createWorkflowEdge('start', 'out', 'first', 'in'),
        createWorkflowEdge('first', 'out', 'second', 'in'),
        createWorkflowEdge('second', 'out', 'end', 'in'),
      ],
    }
  }

  it('accepts a connection that introduces no new error', () => {
    const graph = baseGraph()
    const edge = createWorkflowEdge('start', 'out', 'end', 'in')
    graph.edges.push(edge)
    expect(findIntroducedConnectionIssues(graph, edge.id, BUILTIN_WORKFLOW_NODES)).toEqual([])
  })

  it('detects a self-loop introduced by a connection', () => {
    const graph = baseGraph()
    const edge = createWorkflowEdge('first', 'out', 'first', 'in')
    graph.edges.push(edge)
    const codes = findIntroducedConnectionIssues(graph, edge.id, BUILTIN_WORKFLOW_NODES).map(
      (issue) => issue.code,
    )
    expect(codes).toContain('self_loop')
  })

  it('detects a cycle introduced by a connection', () => {
    const graph = baseGraph()
    const edge = createWorkflowEdge('second', 'out', 'first', 'in')
    graph.edges.push(edge)
    const codes = findIntroducedConnectionIssues(graph, edge.id, BUILTIN_WORKFLOW_NODES).map(
      (issue) => issue.code,
    )
    expect(codes).toContain('cycle')
  })

  it('detects cardinality overflow introduced by a connection', () => {
    const graph = createEmptyWorkflowGraph()
    const start = graph.nodes[0]
    const end = graph.nodes[1]
    const condition = createWorkflowNode('condition', { x: 200, y: 0 }, {
      id: 'condition',
      config: { expression: 'true' },
    })
    const other = createWorkflowNode('webhook', { x: 0, y: 200 }, {
      id: 'webhook',
      config: { url: 'https://example.com/hook', method: 'POST' },
    })
    graph.nodes = [start, other, condition, end]
    const existing = createWorkflowEdge(start.id, 'out', condition.id, 'in')
    const offending = createWorkflowEdge(other.id, 'out', condition.id, 'in')
    graph.edges = [existing, offending, createWorkflowEdge(condition.id, 'true', end.id, 'in')]
    const codes = findIntroducedConnectionIssues(
      graph,
      offending.id,
      BUILTIN_WORKFLOW_NODES,
    ).map((issue) => issue.code)
    expect(codes).toContain('cardinality')
  })

  it('detects incompatible port types introduced by a connection', () => {
    const stringDefinition: YdWorkflowNodeDefinition = {
      type: 'string-source',
      category: 'io',
      labelKey: 'flow.custom',
      icon: 'blocks',
      color: '#475467',
      inputs: [],
      outputs: [{ id: 'out', labelKey: 'flow.outputs', dataType: 'string' }],
      config: [],
    }
    const numberDefinition: YdWorkflowNodeDefinition = {
      type: 'number-target',
      category: 'io',
      labelKey: 'flow.custom',
      icon: 'blocks',
      color: '#475467',
      inputs: [{ id: 'in', labelKey: 'flow.inputs', dataType: 'number' }],
      outputs: [],
      config: [],
    }
    const definitions = [stringDefinition, numberDefinition]
    const graph: YdWorkflowGraph = {
      version: 1,
      id: 'types',
      name: 'Types',
      nodes: [
        createWorkflowNode('string-source', { x: 0, y: 0 }, { id: 'source' }, definitions),
        createWorkflowNode('number-target', { x: 200, y: 0 }, { id: 'target' }, definitions),
      ],
      edges: [createWorkflowEdge('source', 'out', 'target', 'in')],
    }
    const codes = findIntroducedConnectionIssues(
      graph,
      graph.edges[0].id,
      definitions,
    ).map((issue) => issue.code)
    expect(codes).toContain('port_type')
  })
})