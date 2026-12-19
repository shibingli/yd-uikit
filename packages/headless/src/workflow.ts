/*
 * Workflow graph model, validation, auto-layout and execution planning.
 * The visual designer (BaklavaJS) and the execution adapter consume this framework-neutral model.
 * 工作流图模型、校验、自动布局与执行计划。
 * 可视化设计器（BaklavaJS）与执行适配器共同消费该框架无关模型。
 */

export type YdWorkflowCategory =
  | 'trigger'
  | 'action'
  | 'logic'
  | 'ai'
  | 'human'
  | 'io'
  | 'custom'

export interface YdWorkflowPort {
  id: string
  labelKey: string
  dataType?: string
  required?: boolean
  multiple?: boolean
}

export interface YdWorkflowConfigOption {
  value: string
  labelKey: string
}

export interface YdWorkflowConfigField {
  key: string
  type: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'json'
  labelKey: string
  required?: boolean
  placeholderKey?: string
  options?: YdWorkflowConfigOption[]
  defaultValue?: unknown
  min?: number
  max?: number
}

export interface YdWorkflowNodeDefinition {
  type: string
  category: YdWorkflowCategory
  labelKey: string
  descriptionKey?: string
  icon: string
  color: string
  inputs: YdWorkflowPort[]
  outputs: YdWorkflowPort[]
  config: YdWorkflowConfigField[]
  maxInstances?: number
}

export interface YdWorkflowNodePosition {
  x: number
  y: number
}

export type YdWorkflowNodeStatus = 'idle' | 'running' | 'success' | 'failed' | 'skipped'

export interface YdWorkflowNode {
  id: string
  type: string
  title: string
  position: YdWorkflowNodePosition
  config: Record<string, unknown>
  status?: YdWorkflowNodeStatus
  message?: string
  durationMs?: number
}

export type YdWorkflowArrowMode = 'none' | 'end' | 'both'

export interface YdWorkflowEdge {
  id: string
  source: string
  sourcePort: string
  target: string
  targetPort: string
  /** Arrowheads: none / target only / both ends. | 箭头：无 / 仅终点 / 两端。 */
  arrow?: YdWorkflowArrowMode
  /** Animated ticked data-flow line. | 刻度数据流动画。 */
  animated?: boolean
}

export interface YdWorkflowGraph {
  version: 1
  id: string
  name: string
  nodes: YdWorkflowNode[]
  edges: YdWorkflowEdge[]
  metadata?: Record<string, unknown>
}

export type YdWorkflowIssueSeverity = 'error' | 'warning'

export interface YdWorkflowIssue {
  severity: YdWorkflowIssueSeverity
  code: string
  messageKey: string
  params?: Record<string, string | number>
  nodeId?: string
  edgeId?: string
}

export const WORKFLOW_COLORS = {
  trigger: '#0f766e',
  action: '#175cd3',
  logic: '#7c3aed',
  ai: '#0e7490',
  human: '#b45309',
  io: '#4b5563',
  custom: '#475467',
} as const

const inPort: YdWorkflowPort = { id: 'in', labelKey: 'flow.inputs', required: true }
const outPort: YdWorkflowPort = { id: 'out', labelKey: 'flow.outputs' }

/**
 * Built-in workflow node catalogue. Applications can append domain-specific definitions.
 * 内置工作流节点目录。应用可追加领域专用定义。
 */
export const BUILTIN_WORKFLOW_NODES: YdWorkflowNodeDefinition[] = [
  {
    type: 'start',
    category: 'trigger',
    labelKey: 'flow.start',
    icon: 'play',
    color: WORKFLOW_COLORS.trigger,
    inputs: [],
    outputs: [{ ...outPort }],
    config: [],
    maxInstances: 1,
  },
  {
    type: 'webhook',
    category: 'trigger',
    labelKey: 'flow.webhook',
    icon: 'globe',
    color: WORKFLOW_COLORS.trigger,
    inputs: [],
    outputs: [{ ...outPort }],
    config: [
      { key: 'url', type: 'text', labelKey: 'flow.config_url', required: true },
      {
        key: 'method',
        type: 'select',
        labelKey: 'flow.config_method',
        defaultValue: 'POST',
        options: [
          { value: 'GET', labelKey: 'GET' },
          { value: 'POST', labelKey: 'POST' },
          { value: 'PUT', labelKey: 'PUT' },
        ],
      },
    ],
  },
  {
    type: 'end',
    category: 'action',
    labelKey: 'flow.end',
    icon: 'circle-stop',
    color: WORKFLOW_COLORS.action,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [],
    config: [],
    maxInstances: 1,
  },
  {
    type: 'action',
    category: 'action',
    labelKey: 'flow.category_action',
    icon: 'zap',
    color: WORKFLOW_COLORS.action,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [{ ...outPort }],
    config: [
      { key: 'name', type: 'text', labelKey: 'flow.config_name', required: true },
      { key: 'params', type: 'json', labelKey: 'flow.config_params', defaultValue: {} },
    ],
  },
  {
    type: 'condition',
    category: 'logic',
    labelKey: 'flow.condition',
    icon: 'git-branch',
    color: WORKFLOW_COLORS.logic,
    inputs: [inPort],
    outputs: [
      { id: 'true', labelKey: 'flow.true' },
      { id: 'false', labelKey: 'flow.false' },
    ],
    config: [
      { key: 'expression', type: 'textarea', labelKey: 'flow.config_expression', required: true },
    ],
  },
  {
    type: 'parallel',
    category: 'logic',
    labelKey: 'flow.parallel',
    icon: 'split',
    color: WORKFLOW_COLORS.logic,
    inputs: [inPort],
    outputs: [
      { id: 'out', labelKey: 'flow.branch_a', multiple: true },
      { id: 'out2', labelKey: 'flow.branch_b', multiple: true },
    ],
    config: [],
  },
  {
    type: 'loop',
    category: 'logic',
    labelKey: 'flow.loop',
    icon: 'repeat',
    color: WORKFLOW_COLORS.logic,
    inputs: [inPort],
    outputs: [{ ...outPort }],
    config: [
      { key: 'maxIterations', type: 'number', labelKey: 'flow.config_max_iterations', defaultValue: 3, min: 1 },
      { key: 'condition', type: 'textarea', labelKey: 'flow.config_condition' },
    ],
  },
  {
    type: 'agent',
    category: 'ai',
    labelKey: 'flow.agent',
    icon: 'bot',
    color: WORKFLOW_COLORS.ai,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [{ ...outPort }],
    config: [
      { key: 'agent', type: 'text', labelKey: 'flow.config_agent', required: true },
      { key: 'prompt', type: 'textarea', labelKey: 'flow.config_prompt', required: true },
      { key: 'model', type: 'text', labelKey: 'flow.config_model' },
      { key: 'temperature', type: 'number', labelKey: 'flow.config_temperature', defaultValue: 0.2, min: 0, max: 2 },
    ],
  },
  {
    type: 'tool',
    category: 'action',
    labelKey: 'flow.tool',
    icon: 'wrench',
    color: WORKFLOW_COLORS.action,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [{ ...outPort }],
    config: [
      { key: 'tool', type: 'text', labelKey: 'flow.config_tool', required: true },
      { key: 'args', type: 'json', labelKey: 'flow.config_args', defaultValue: {} },
      { key: 'timeout', type: 'number', labelKey: 'flow.config_timeout', defaultValue: 30, min: 1 },
      { key: 'retries', type: 'number', labelKey: 'flow.config_retries', defaultValue: 0, min: 0 },
    ],
  },
  {
    type: 'approval',
    category: 'human',
    labelKey: 'flow.approval',
    icon: 'user-check',
    color: WORKFLOW_COLORS.human,
    inputs: [inPort],
    outputs: [
      { id: 'approved', labelKey: 'flow.approved' },
      { id: 'rejected', labelKey: 'flow.rejected' },
    ],
    config: [
      { key: 'approver', type: 'text', labelKey: 'flow.config_approver', required: true },
      { key: 'instructions', type: 'textarea', labelKey: 'flow.config_instructions' },
    ],
  },
  {
    type: 'delay',
    category: 'logic',
    labelKey: 'flow.delay',
    icon: 'clock',
    color: WORKFLOW_COLORS.logic,
    inputs: [inPort],
    outputs: [{ ...outPort }],
    config: [
      { key: 'durationMs', type: 'number', labelKey: 'flow.config_duration', defaultValue: 1000, min: 0 },
    ],
  },
  {
    type: 'transform',
    category: 'io',
    labelKey: 'flow.transform',
    icon: 'square-function',
    color: WORKFLOW_COLORS.io,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [{ ...outPort }],
    config: [
      { key: 'expression', type: 'textarea', labelKey: 'flow.config_expression', required: true },
    ],
  },
  {
    type: 'custom',
    category: 'custom',
    labelKey: 'flow.custom',
    icon: 'blocks',
    color: WORKFLOW_COLORS.custom,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [{ ...outPort }],
    config: [
      { key: 'type', type: 'text', labelKey: 'flow.node_type', required: true },
      { key: 'config', type: 'json', labelKey: 'flow.node_config', defaultValue: {} },
    ],
  },
]

const definitionMap = new Map(BUILTIN_WORKFLOW_NODES.map((definition) => [definition.type, definition]))

export function getWorkflowNodeDefinition(
  type: string,
  extra: readonly YdWorkflowNodeDefinition[] = [],
): YdWorkflowNodeDefinition | undefined {
  return extra.find((definition) => definition.type === type) ?? definitionMap.get(type)
}

export function registerWorkflowDefinitions(definitions: YdWorkflowNodeDefinition[]): void {
  for (const definition of definitions) definitionMap.set(definition.type, definition)
}

export function getWorkflowCategories(
  definitions: readonly YdWorkflowNodeDefinition[] = BUILTIN_WORKFLOW_NODES,
): YdWorkflowCategory[] {
  const order: YdWorkflowCategory[] = ['trigger', 'action', 'logic', 'ai', 'human', 'io', 'custom']
  return order.filter((category) => definitions.some((definition) => definition.category === category))
}

export function createWorkflowId(prefix = 'wf'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now().toString(36)}_${random}`
}

export function createWorkflowNode(
  type: string,
  position: YdWorkflowNodePosition = { x: 0, y: 0 },
  overrides: Partial<YdWorkflowNode> = {},
  definitions: readonly YdWorkflowNodeDefinition[] = BUILTIN_WORKFLOW_NODES,
): YdWorkflowNode {
  const definition = getWorkflowNodeDefinition(type, definitions)
  const config: Record<string, unknown> = {}
  for (const field of definition?.config ?? []) {
    if (field.defaultValue !== undefined) config[field.key] = field.defaultValue
  }
  return {
    id: createWorkflowId('node'),
    type,
    title: definition?.labelKey ?? type,
    position,
    config,
    status: 'idle',
    ...overrides,
  }
}

export function createWorkflowEdge(
  source: string,
  sourcePort: string,
  target: string,
  targetPort: string,
): YdWorkflowEdge {
  return {
    id: createWorkflowId('edge'),
    source,
    sourcePort,
    target,
    targetPort,
    arrow: 'end',
    animated: false,
  }
}

export function createEmptyWorkflowGraph(): YdWorkflowGraph {
  return {
    version: 1,
    id: createWorkflowId('graph'),
    name: '',
    nodes: [
      createWorkflowNode('start', { x: 80, y: 160 }),
      createWorkflowNode('end', { x: 520, y: 160 }),
    ],
    edges: [],
  }
}

function portCompatible(source?: string, target?: string): boolean {
  if (!source || !target || source === 'any' || target === 'any') return true
  return source === target
}

/**
 * Validates structure, connectivity, configuration and port compatibility.
 * 校验结构、连通性、配置与端口兼容性。
 */
export function validateWorkflowGraph(
  graph: YdWorkflowGraph,
  definitions: readonly YdWorkflowNodeDefinition[] = BUILTIN_WORKFLOW_NODES,
): YdWorkflowIssue[] {
  const issues: YdWorkflowIssue[] = []
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]))
  const seenNodeIds = new Set<string>()
  const duplicateNodeIds = new Set<string>()
  for (const node of graph.nodes) {
    if (seenNodeIds.has(node.id)) duplicateNodeIds.add(node.id)
    seenNodeIds.add(node.id)
  }
  for (const id of duplicateNodeIds) {
    issues.push({
      severity: 'error',
      code: 'duplicate_node_id',
      messageKey: 'flow.issue_duplicate_node_id',
      params: { id },
      nodeId: id,
    })
  }
  const seenEdgeIds = new Set<string>()
  const duplicateEdgeIds = new Set<string>()
  for (const edge of graph.edges) {
    if (seenEdgeIds.has(edge.id)) duplicateEdgeIds.add(edge.id)
    seenEdgeIds.add(edge.id)
  }
  for (const id of duplicateEdgeIds) {
    issues.push({
      severity: 'error',
      code: 'duplicate_edge_id',
      messageKey: 'flow.issue_duplicate_edge_id',
      params: { id },
    })
  }
  const starts = graph.nodes.filter((node) => node.type === 'start')
  const roots = graph.nodes.filter((node) => node.type === 'start' || node.type === 'webhook')
  const ends = graph.nodes.filter((node) => node.type === 'end')

  if (roots.length === 0) {
    issues.push({ severity: 'error', code: 'no_start', messageKey: 'flow.issue_no_start' })
  } else if (starts.length > 1) {
    issues.push({ severity: 'error', code: 'multiple_start', messageKey: 'flow.issue_multiple_start' })
  }
  if (ends.length === 0) {
    issues.push({ severity: 'warning', code: 'no_end', messageKey: 'flow.issue_no_end' })
  }

  const instanceCounts = new Map<string, number>()
  for (const node of graph.nodes) {
    const definition = getWorkflowNodeDefinition(node.type, definitions)
    if (!definition) {
      issues.push({
        severity: 'error',
        code: 'unknown_type',
        messageKey: 'flow.issue_unknown_type',
        params: { type: node.type },
        nodeId: node.id,
      })
      continue
    }
    instanceCounts.set(node.type, (instanceCounts.get(node.type) ?? 0) + 1)
    for (const field of definition.config) {
      if (!field.required) continue
      const value = node.config[field.key]
      if (value === undefined || value === null || value === '') {
        issues.push({
          severity: 'error',
          code: 'missing_config',
          messageKey: 'flow.issue_missing_config',
          params: { field: field.labelKey, node: node.title },
          nodeId: node.id,
        })
      }
      if (field.type === 'json' && typeof value === 'string' && value.trim()) {
        try {
          JSON.parse(value)
        } catch {
          issues.push({
            severity: 'error',
            code: 'invalid_json',
            messageKey: 'flow.issue_invalid_json',
            params: { field: field.labelKey, node: node.title },
            nodeId: node.id,
          })
        }
      }
    }
  }
  for (const [type, count] of instanceCounts) {
    const definition = getWorkflowNodeDefinition(type, definitions)
    if (definition?.maxInstances && count > definition.maxInstances) {
      issues.push({
        severity: 'error',
        code: 'max_instances',
        messageKey: 'flow.issue_max_instances',
        params: { type, max: definition.maxInstances },
      })
    }
  }

  const seenEdges = new Set<string>()
  const incomingCount = new Map<string, number>()
  for (const edge of graph.edges) {
    const source = nodeMap.get(edge.source)
    const target = nodeMap.get(edge.target)
    if (!source || !target) {
      issues.push({
        severity: 'error',
        code: 'dangling_edge',
        messageKey: 'flow.issue_bad_edge',
        edgeId: edge.id,
      })
      continue
    }
    if (source.id === target.id) {
      issues.push({
        severity: 'error',
        code: 'self_loop',
        messageKey: 'flow.issue_self_loop',
        edgeId: edge.id,
        nodeId: source.id,
      })
      continue
    }
    const duplicate = `${edge.source}:${edge.sourcePort}->${edge.target}:${edge.targetPort}`
    if (seenEdges.has(duplicate)) {
      issues.push({
        severity: 'warning',
        code: 'duplicate_edge',
        messageKey: 'flow.issue_duplicate_edge',
        edgeId: edge.id,
      })
      continue
    }
    seenEdges.add(duplicate)
    const sourceDefinition = getWorkflowNodeDefinition(source.type, definitions)
    const targetDefinition = getWorkflowNodeDefinition(target.type, definitions)
    const sourcePort = sourceDefinition?.outputs.find((port) => port.id === edge.sourcePort)
    const targetPort = targetDefinition?.inputs.find((port) => port.id === edge.targetPort)
    if (!sourcePort || !targetPort) {
      issues.push({
        severity: 'error',
        code: 'unknown_port',
        messageKey: 'flow.issue_unknown_port',
        edgeId: edge.id,
      })
      continue
    }
    if (!portCompatible(sourcePort.dataType, targetPort.dataType)) {
      issues.push({
        severity: 'error',
        code: 'port_type',
        messageKey: 'flow.issue_port_type',
        edgeId: edge.id,
      })
    }
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1)
  }

  for (const [nodeId, count] of incomingCount) {
    const node = nodeMap.get(nodeId)
    const definition = node ? getWorkflowNodeDefinition(node.type, definitions) : undefined
    const input = definition?.inputs[0]
    if (input && !input.multiple && count > 1) {
      issues.push({
        severity: 'error',
        code: 'cardinality',
        messageKey: 'flow.issue_cardinality',
        params: { max: 1 },
        nodeId,
      })
    }
  }

  // Connectivity and reachability. | 连通性与可达性。
  const outgoing = new Map<string, YdWorkflowEdge[]>()
  const incoming = new Map<string, YdWorkflowEdge[]>()
  for (const edge of graph.edges) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) continue
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge])
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge])
  }
  for (const node of graph.nodes) {
    const definition = getWorkflowNodeDefinition(node.type, definitions)
    if (!definition) continue
    if (definition.outputs.some((port) => port.required !== false) && !outgoing.has(node.id) && node.type !== 'end') {
      issues.push({
        severity: 'warning',
        code: 'no_outgoing',
        messageKey: 'flow.issue_no_outgoing',
        nodeId: node.id,
      })
    }
    if (
      definition.inputs.some((port) => port.required !== false) &&
      !incoming.has(node.id) &&
      node.type !== 'start' &&
      node.type !== 'webhook'
    ) {
      issues.push({
        severity: 'warning',
        code: 'no_incoming',
        messageKey: 'flow.issue_no_incoming',
        nodeId: node.id,
      })
    }
  }

  if (roots.length > 0) {
    const visited = new Set<string>()
    const queue = roots.map((node) => node.id)
    while (queue.length > 0) {
      const id = queue.shift()!
      if (visited.has(id)) continue
      visited.add(id)
      for (const edge of outgoing.get(id) ?? []) queue.push(edge.target)
    }
    for (const node of graph.nodes) {
      if (!visited.has(node.id)) {
        issues.push({
          severity: 'warning',
          code: 'unreachable',
          messageKey: 'flow.issue_unreachable',
          params: { name: node.title },
          nodeId: node.id,
        })
      }
    }
  }

  const order = topologicalLevels(graph)
  if (!order) {
    issues.push({ severity: 'error', code: 'cycle', messageKey: 'flow.issue_cycle' })
  }
  return issues
}

/** Returns topologically sorted levels, or null when the graph has a cycle. */
export function topologicalLevels(graph: YdWorkflowGraph): string[][] | null {
  const nodeIds = new Set(graph.nodes.map((node) => node.id))
  const indegree = new Map<string, number>()
  const adjacency = new Map<string, string[]>()
  for (const id of nodeIds) {
    indegree.set(id, 0)
    adjacency.set(id, [])
  }
  for (const edge of graph.edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue
    adjacency.get(edge.source)!.push(edge.target)
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1)
  }
  let frontier = [...nodeIds].filter((id) => (indegree.get(id) ?? 0) === 0)
  const levels: string[][] = []
  let processed = 0
  while (frontier.length > 0) {
    levels.push(frontier)
    const next: string[] = []
    for (const id of frontier) {
      processed += 1
      for (const target of adjacency.get(id) ?? []) {
        indegree.set(target, (indegree.get(target) ?? 0) - 1)
        if (indegree.get(target) === 0) next.push(target)
      }
    }
    frontier = next
  }
  return processed === nodeIds.size ? levels : null
}

export function hasWorkflowErrors(issues: readonly YdWorkflowIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error')
}

/**
 * Simple layered auto-layout. Keeps the graph readable without pulling in a layout engine.
 * 简单分层自动布局，无需引入布局引擎且保持图可读。
 */
export function autoLayoutWorkflow(
  graph: YdWorkflowGraph,
  options: {
    direction?: 'TB' | 'LR'
    nodeWidth?: number
    nodeHeight?: number
    gapX?: number
    gapY?: number
    originX?: number
    originY?: number
  } = {},
): YdWorkflowGraph {
  const {
    direction = 'TB',
    nodeWidth = 240,
    nodeHeight = 112,
    gapX = 72,
    gapY = 56,
    originX = 80,
    originY = 80,
  } = options
  const levels = topologicalLevels(graph) ?? [graph.nodes.map((node) => node.id)]
  const positions = new Map<string, YdWorkflowNodePosition>()
  levels.forEach((level, levelIndex) => {
    level.forEach((id, index) => {
      if (direction === 'TB') {
        positions.set(id, {
          x: originX + index * (nodeWidth + gapX) - ((level.length - 1) * (nodeWidth + gapX)) / 2,
          y: originY + levelIndex * (nodeHeight + gapY),
        })
      } else {
        positions.set(id, {
          x: originX + levelIndex * (nodeWidth + gapX),
          y: originY + index * (nodeHeight + gapY) - ((level.length - 1) * (nodeHeight + gapY)) / 2,
        })
      }
    })
  })
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  }
}

const GRAPH_LIMITS = { nodes: 500, edges: 2000 }

export interface WorkflowNormalizeResult {
  graph: YdWorkflowGraph
  errors: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Parses untrusted JSON into a bounded, structurally safe workflow graph. */
export function normalizeWorkflowGraph(raw: unknown): WorkflowNormalizeResult {
  const errors: string[] = []
  if (!isRecord(raw)) {
    return { graph: createEmptyWorkflowGraph(), errors: ['invalid_graph'] }
  }
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []
  if (rawNodes.length > GRAPH_LIMITS.nodes) errors.push('too_many_nodes')
  if (rawEdges.length > GRAPH_LIMITS.edges) errors.push('too_many_edges')
  const nodeIds = new Set<string>()
  const nodes: YdWorkflowNode[] = []
  for (const item of rawNodes.slice(0, GRAPH_LIMITS.nodes)) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.type !== 'string') continue
    // Truncate first so deduplication and edge references use the stored id.
    // 先截断，确保去重与边引用使用实际存储的 ID。
    const id = item.id.slice(0, 128)
    if (!id || nodeIds.has(id)) continue
    nodeIds.add(id)
    const position = isRecord(item.position) ? item.position : {}
    nodes.push({
      id,
      type: item.type.slice(0, 64),
      title: typeof item.title === 'string' ? item.title.slice(0, 200) : item.type,
      position: {
        x: typeof position.x === 'number' && Number.isFinite(position.x) ? position.x : 0,
        y: typeof position.y === 'number' && Number.isFinite(position.y) ? position.y : 0,
      },
      config: isRecord(item.config) ? JSON.parse(JSON.stringify(item.config)) : {},
      status: 'idle',
    })
  }
  const edges: YdWorkflowEdge[] = []
  const edgeIds = new Set<string>()
  for (const item of rawEdges.slice(0, GRAPH_LIMITS.edges)) {
    if (!isRecord(item) || typeof item.source !== 'string' || typeof item.target !== 'string') {
      continue
    }
    const source = item.source.slice(0, 128)
    const target = item.target.slice(0, 128)
    if (!nodeIds.has(source) || !nodeIds.has(target)) continue
    let id = typeof item.id === 'string' && item.id ? item.id.slice(0, 128) : ''
    if (!id || edgeIds.has(id)) id = createWorkflowId('edge')
    edgeIds.add(id)
    edges.push({
      id,
      source,
      target,
      sourcePort: typeof item.sourcePort === 'string' ? item.sourcePort : 'out',
      targetPort: typeof item.targetPort === 'string' ? item.targetPort : 'in',
      arrow:
        item.arrow === 'none' || item.arrow === 'both' || item.arrow === 'end'
          ? item.arrow
          : 'end',
      animated: item.animated === true,
    })
  }
  return {
    graph: {
      version: 1,
      id: typeof raw.id === 'string' ? raw.id.slice(0, 128) : createWorkflowId('graph'),
      name: typeof raw.name === 'string' ? raw.name.slice(0, 200) : '',
      nodes,
      edges,
      metadata: isRecord(raw.metadata) ? raw.metadata : undefined,
    },
    errors,
  }
}

export function serializeWorkflowGraph(graph: YdWorkflowGraph): string {
  return JSON.stringify(
    {
      version: 1,
      id: graph.id,
      name: graph.name,
      nodes: graph.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        title: node.title,
        position: node.position,
        config: node.config,
      })),
      edges: graph.edges,
      ...(graph.metadata ? { metadata: graph.metadata } : {}),
    },
    null,
    2,
  )
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

export interface YdWorkflowExecutionContext {
  node: YdWorkflowNode
  graph: YdWorkflowGraph
  inputs: Record<string, unknown>
  signal: AbortSignal
  log: (message: string, level?: 'info' | 'warn' | 'error') => void
}

export interface YdWorkflowNodeResult {
  status?: 'success' | 'failed' | 'skipped'
  output?: unknown
  /** Which output ports become active; defaults to all outputs. | 激活的输出端口；默认全部。 */
  branch?: string | string[]
  message?: string
  durationMs?: number
}

export type YdWorkflowExecutor = (
  context: YdWorkflowExecutionContext,
) => Promise<YdWorkflowNodeResult> | YdWorkflowNodeResult

export interface YdWorkflowRunEvent {
  type: 'start' | 'node-start' | 'node-finish' | 'node-skip' | 'log' | 'finish' | 'error'
  nodeId?: string
  status?: YdWorkflowNodeResult['status']
  message?: string
  level?: 'info' | 'warn' | 'error'
  result?: YdWorkflowRunResult
}

export interface YdWorkflowRunResult {
  status: 'success' | 'failed' | 'cancelled'
  nodes: Record<string, YdWorkflowNodeResult>
  startedAt: number
  finishedAt: number
  error?: string
}

export interface RunWorkflowOptions {
  executor?: YdWorkflowExecutor
  signal?: AbortSignal
  onEvent?: (event: YdWorkflowRunEvent) => void
  maxParallel?: number
  /** Node catalog used for validation and branch ports. | 用于校验与分支端口解析的节点目录。 */
  definitions?: readonly YdWorkflowNodeDefinition[]
}

async function defaultExecutor(context: YdWorkflowExecutionContext): Promise<YdWorkflowNodeResult> {
  const delay = context.node.type === 'delay' ? Number(context.node.config.durationMs ?? 0) : 120
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(delay, 10_000))))
  if (context.signal.aborted) return { status: 'skipped' }
  return { status: 'success', output: { node: context.node.id } }
}

/**
 * Executes reachable nodes in topological order. Branch ports control which downstream edges
 * activate; nodes without an active incoming edge are skipped. Consumer executors perform the
 * real work and can abort through the provided signal.
 * 按拓扑序执行可达节点。分支端口控制下游边是否激活；没有激活入边的节点会被跳过。
 * 调用方执行器负责真实工作，并可通过信号中止。
 */
export async function runWorkflowGraph(
  graph: YdWorkflowGraph,
  options: RunWorkflowOptions = {},
): Promise<YdWorkflowRunResult> {
  const startedAt = Date.now()
  const emit = options.onEvent ?? (() => undefined)
  const definitions = options.definitions ?? BUILTIN_WORKFLOW_NODES
  const issues = validateWorkflowGraph(graph, definitions)
  // Structural errors block execution, not only cycles. | 结构错误阻断执行，而不仅是环路。
  const blocking = issues.find((issue) => issue.severity === 'error')
  if (blocking) {
    const result: YdWorkflowRunResult = {
      status: 'failed',
      nodes: {},
      startedAt,
      finishedAt: Date.now(),
      error: blocking.messageKey,
    }
    emit({ type: 'error', message: blocking.messageKey, result })
    return result
  }
  const levels = topologicalLevels(graph) ?? []
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]))
  const outgoing = new Map<string, YdWorkflowEdge[]>()
  const incoming = new Map<string, YdWorkflowEdge[]>()
  for (const edge of graph.edges) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge])
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge])
  }
  const activeEdges = new Set<string>()
  const results: Record<string, YdWorkflowNodeResult> = {}
  const executor = options.executor ?? defaultExecutor
  const maxParallel = Math.max(1, options.maxParallel ?? 4)
  const startNodes = graph.nodes.filter((node) => node.type === 'start' || node.type === 'webhook')
  for (const edge of graph.edges) {
    if (startNodes.some((node) => node.id === edge.source)) activeEdges.add(edge.id)
  }
  emit({ type: 'start' })
  let failed = false

  const runNode = async (nodeId: string): Promise<void> => {
    const node = nodeMap.get(nodeId)
    if (!node || failed) return
    const incomingEdges = incoming.get(nodeId) ?? []
    const isRoot = node.type === 'start' || node.type === 'webhook'
    // Non-root nodes run only when at least one incoming edge is active. A node with no
    // incoming edge is unreachable unless it is a trigger, so it must be skipped.
    // 非根节点仅在至少一条入边激活时执行；无入边的节点不可达（触发器除外），必须跳过。
    if (!isRoot && !incomingEdges.some((edge) => activeEdges.has(edge.id))) {
      results[nodeId] = { status: 'skipped' }
      emit({ type: 'node-skip', nodeId, status: 'skipped' })
      return
    }
    if (options.signal?.aborted) return
    emit({ type: 'node-start', nodeId })
    const started = Date.now()
    try {
      const output = await executor({
        node,
        graph,
        inputs: {},
        signal: options.signal ?? new AbortController().signal,
        log: (message, level = 'info') => emit({ type: 'log', nodeId, message, level }),
      })
      const status = output.status ?? 'success'
      results[nodeId] = { ...output, status, durationMs: output.durationMs ?? Date.now() - started }
      emit({ type: 'node-finish', nodeId, status, message: output.message })
      if (status === 'failed') {
        failed = true
        return
      }
      if (status === 'success') {
        const definition = getWorkflowNodeDefinition(node.type, definitions)
        const allPorts = definition?.outputs.map((port) => port.id) ?? ['out']
        const branches =
          output.branch === undefined
            ? allPorts
            : Array.isArray(output.branch)
              ? output.branch
              : [output.branch]
        for (const edge of outgoing.get(nodeId) ?? []) {
          if (branches.includes(edge.sourcePort)) activeEdges.add(edge.id)
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      results[nodeId] = { status: 'failed', message }
      failed = true
      emit({ type: 'node-finish', nodeId, status: 'failed', message })
    }
  }

  for (const level of levels) {
    if (failed || options.signal?.aborted) break
    for (let index = 0; index < level.length; index += maxParallel) {
      const batch = level.slice(index, index + maxParallel)
      await Promise.all(batch.map(runNode))
      if (failed) break
    }
  }

  const cancelled = Boolean(options.signal?.aborted)
  const result: YdWorkflowRunResult = {
    status: cancelled ? 'cancelled' : failed ? 'failed' : 'success',
    nodes: results,
    startedAt,
    finishedAt: Date.now(),
    ...(failed ? { error: 'workflow_failed' } : {}),
  }
  emit({ type: 'finish', result })
  return result
}