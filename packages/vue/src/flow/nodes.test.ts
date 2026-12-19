import { describe, expect, it } from 'vitest'
import { Editor, Graph, type IBaklavaViewModel } from 'baklavajs'
import {
  BUILTIN_WORKFLOW_NODES,
  createWorkflowEdge,
  createWorkflowNode,
  validateWorkflowGraph,
  type YdWorkflowGraph,
} from '@yd-uikit/headless'
import {
  applyWorkflowToBaklava,
  graphToWorkflow,
  registerWorkflowNodeTypes,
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