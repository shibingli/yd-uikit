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
  // `parallel` is a fan-out/fan-in marker. The built-in runner starts same-level nodes
  // concurrently (bounded by `maxParallel`), activates every branch port by default, and only
  // runs a join once all of its active inbound edges have produced outputs.
  // It is not a sub-flow container and holds no iteration state.
  // `parallel` 是扇出/汇合标记。内置运行器并发启动同层节点（受 `maxParallel` 限制），
  // 默认激活所有分支端口；汇合节点在所有激活入边产出后才运行。它不是子流程容器，
  // 也不持有迭代状态。
  {
    type: 'parallel',
    category: 'logic',
    labelKey: 'flow.parallel',
    icon: 'split',
    color: WORKFLOW_COLORS.logic,
    inputs: [{ ...inPort, multiple: true }],
    outputs: [
      { id: 'out', labelKey: 'flow.branch_a', multiple: true },
      { id: 'out2', labelKey: 'flow.branch_b', multiple: true },
    ],
    config: [],
  },
  // `loop` is executed by the built-in runner: it calls the executor up to `maxIterations`
  // times and stops when the executor returns `condition: false`, emits `output.condition`,
  // or the configured safe expression evaluates to false. Arbitrary JavaScript is never run.
  // `loop` 由内置运行器执行：最多调用执行器 `maxIterations` 次；执行器返回 `condition: false`、
  // 输出对象包含 `condition`，或配置的安全表达式为 false 时停止。绝不执行任意 JavaScript。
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

/**
 * Clones JSON-like configuration values so node defaults never share object references.
 * 克隆类 JSON 配置值，确保节点默认值不会共享对象引用。
 */
function cloneWorkflowValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map((item) => cloneWorkflowValue(item)) as unknown as T
  }
  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) result[key] = cloneWorkflowValue(item)
  return result as T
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
    if (field.defaultValue !== undefined) config[field.key] = cloneWorkflowValue(field.defaultValue)
  }
  return {
    id: createWorkflowId('node'),
    type,
    // Localisation belongs to the host UI; never persist a raw `flow.*` key as a default title.
    // 本地化由宿主 UI 负责；默认标题不得保存为原始 `flow.*` 键。
    title: definition ? '' : type,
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
      const value = node.config[field.key]
      const empty = value === undefined || value === null || value === ''
      if (field.required && empty) {
        issues.push({
          severity: 'error',
          code: 'missing_config',
          messageKey: 'flow.issue_missing_config',
          params: { field: field.labelKey, node: node.title },
          nodeId: node.id,
        })
      }
      // JSON fields are validated whether or not the field is required. | 无论是否必填，JSON 字段都要校验。
      if (!empty && field.type === 'json' && typeof value === 'string') {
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
  // Count connections per target port; different ports have independent cardinality.
  // 按目标端口分别计数；不同端口的输入基数互不影响。
  const incomingCount = new Map<string, { nodeId: string; portId: string; count: number }>()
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
    const signature = `${edge.source}:${edge.sourcePort}->${edge.target}:${edge.targetPort}`
    const duplicate = seenEdges.has(signature)
    if (duplicate) {
      // Duplicate connections are structural errors; still validate their ports below.
      // 重复连线属于结构错误；下面仍继续校验其端口，不能提前跳过。
      issues.push({
        severity: 'error',
        code: 'duplicate_edge',
        messageKey: 'flow.issue_duplicate_edge',
        edgeId: edge.id,
      })
    } else {
      seenEdges.add(signature)
    }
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
    if (!duplicate) {
      const key = `${edge.target}\u0000${edge.targetPort}`
      const current = incomingCount.get(key)
      incomingCount.set(key, {
        nodeId: edge.target,
        portId: edge.targetPort,
        count: (current?.count ?? 0) + 1,
      })
    }
  }

  for (const { nodeId, portId, count } of incomingCount.values()) {
    const node = nodeMap.get(nodeId)
    const definition = node ? getWorkflowNodeDefinition(node.type, definitions) : undefined
    const input = definition?.inputs.find((port) => port.id === portId)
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
  if (raw.version !== undefined && raw.version !== 1) errors.push('unsupported_version')
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []
  if (rawNodes.length > GRAPH_LIMITS.nodes) errors.push('too_many_nodes')
  if (rawEdges.length > GRAPH_LIMITS.edges) errors.push('too_many_edges')
  const nodeIds = new Set<string>()
  const nodes: YdWorkflowNode[] = []
  for (const item of rawNodes.slice(0, GRAPH_LIMITS.nodes)) {
    if (!isRecord(item)) continue
    // Missing or empty ids must be reported, never silent. | 缺失或空 ID 必须报告，不能静默丢弃。
    if (typeof item.id !== 'string') {
      errors.push('invalid_node_id')
      continue
    }
    if (typeof item.type !== 'string') continue
    // Truncate first so deduplication and edge references use the stored id.
    // 先截断，确保去重与边引用使用实际存储的 ID。
    const id = item.id.slice(0, 128)
    if (!id) {
      errors.push('invalid_node_id')
      continue
    }
    if (nodeIds.has(id)) {
      // Duplicate ids are reported instead of being dropped silently. | 重复 ID 需报告，不能静默去重。
      errors.push('duplicate_node_id')
      continue
    }
    nodeIds.add(id)
    const type = item.type.slice(0, 64)
    const definition = getWorkflowNodeDefinition(type)
    const rawTitle = typeof item.title === 'string' ? item.title.slice(0, 200) : ''
    const position = isRecord(item.position) ? item.position : {}
    nodes.push({
      id,
      type,
      // Empty titles are localised by the host; unknown types fall back to their type name.
      // 空标题由宿主本地化；未知类型回退为类型名。
      title: rawTitle || (definition ? '' : type),
      position: {
        x: typeof position.x === 'number' && Number.isFinite(position.x) ? position.x : 0,
        y: typeof position.y === 'number' && Number.isFinite(position.y) ? position.y : 0,
      },
      config: isRecord(item.config) ? (cloneWorkflowValue(item.config) as Record<string, unknown>) : {},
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
    let id = typeof item.id === 'string' ? item.id.slice(0, 128) : ''
    if (!id) {
      // A missing edge id is safe to generate; only collisions lose identity.
      // 缺失连线 ID 可安全生成；只有冲突会造成身份丢失。
      id = createWorkflowId('edge')
    } else if (edgeIds.has(id)) {
      // Keep both edges but report the collision; never replace an id silently.
      // 保留两条边并报告冲突；不得静默替换 ID。
      errors.push('duplicate_edge_id')
      id = createWorkflowId('edge')
    }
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
  /** Values produced by active inbound edges, keyed by target port. | 激活入边产出的值，按目标端口键控。 */
  inputs: Record<string, unknown>
  signal: AbortSignal
  log: (message: string, level?: 'info' | 'warn' | 'error') => void
  /** Zero-based loop iteration; undefined for non-loop nodes. | 从零开始的循环轮次；非循环节点为 undefined。 */
  iteration?: number
  /** Output from the previous loop iteration. | 上一轮循环的输出。 */
  previousOutput?: unknown
}

export interface YdWorkflowNodeResult {
  status?: 'success' | 'failed' | 'skipped'
  output?: unknown
  /** Which output ports become active; defaults to all outputs. | 激活的输出端口；默认全部。 */
  branch?: string | string[]
  /**
   * Loop continuation flag: true continues, false stops. Takes precedence over
   * `output.condition` and the node's configured condition.
   * 循环续行标记：true 继续、false 停止。优先于 `output.condition` 与节点配置条件。
   */
  condition?: boolean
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

/** Safety caps for untrusted node configuration. | 不可信节点配置的安全上限。 */
const MAX_NODE_RETRIES = 10
const MAX_NODE_TIMEOUT_MS = 10 * 60 * 1000
const DEFAULT_LOOP_ITERATIONS = 3
const MAX_LOOP_ITERATIONS = 100

class WorkflowTimeoutError extends Error {
  constructor() {
    super('flow.node_timeout')
    this.name = 'WorkflowTimeoutError'
  }
}

class WorkflowAbortError extends Error {
  constructor() {
    super('workflow_aborted')
    this.name = 'WorkflowAbortError'
  }
}

interface NodeExecutionPolicy {
  timeoutMs: number
  retries: number
}

/**
 * Reads a finite number from JSON-like node configs; numeric strings are accepted because
 * imported graphs may store form values as text.
 * 从类 JSON 节点配置读取有限数字；导入图可能把表单值保存为文本，因此接受数字字符串。
 */
function readConfigNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

/**
 * Executor timeout is expressed in seconds and applies per attempt. Retries are clamped so a
 * hostile model cannot keep a run alive indefinitely.
 * 执行器超时以秒为单位并逐次生效。重试次数会被限制，避免恶意模型无限延长运行。
 */
function readNodeExecutionPolicy(node: YdWorkflowNode): NodeExecutionPolicy {
  const timeoutSeconds = readConfigNumber(node.config.timeout)
  const timeoutMs =
    timeoutSeconds !== null && timeoutSeconds > 0
      ? Math.min(Math.max(1, Math.round(timeoutSeconds * 1000)), MAX_NODE_TIMEOUT_MS)
      : 0
  const retriesValue = readConfigNumber(node.config.retries)
  const retries =
    retriesValue !== null && retriesValue > 0
      ? Math.min(Math.floor(retriesValue), MAX_NODE_RETRIES)
      : 0
  return { timeoutMs, retries }
}

/** Loop iteration count with a default and a hard upper bound. | 循环次数默认值与硬上限。 */
function readLoopIterations(value: unknown): number {
  const parsed = readConfigNumber(value)
  if (parsed === null) return DEFAULT_LOOP_ITERATIONS
  return Math.min(MAX_LOOP_ITERATIONS, Math.max(1, Math.floor(parsed)))
}

interface LoopExpressionScope {
  iteration: number
  output: unknown
  inputs: Record<string, unknown>
  config: Record<string, unknown>
}

type LoopExpressionToken =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'identifier'; value: string }
  | { type: 'operator'; value: string }
  | { type: 'dot' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'eof' }

const LOOP_IDENTIFIER_START = /[A-Za-z_$]/
const LOOP_IDENTIFIER_PART = /[A-Za-z0-9_$]/
const LOOP_DIGIT = /[0-9]/

/**
 * Tokenizes the deliberately small loop-condition language. No code is executed: only literals,
 * `iteration` / `output` / `inputs` / `config` paths, comparisons, `!`, `&&`, `||` and parentheses.
 * 对刻意收敛的循环条件语言做词法分析。不执行任何代码：仅支持字面量、
 * `iteration` / `output` / `inputs` / `config` 路径、比较、`!`、`&&`、`||` 与括号。
 */
function tokenizeLoopExpression(expression: string): LoopExpressionToken[] {
  const tokens: LoopExpressionToken[] = []
  let index = 0
  while (index < expression.length) {
    const char = expression[index]
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (char === '"' || char === "'") {
      const quote = char
      let value = ''
      index += 1
      let closed = false
      while (index < expression.length) {
        const current = expression[index]
        if (current === '\\') {
          const escaped = expression[index + 1]
          if (escaped === undefined) throw new Error('flow.loop_condition_invalid')
          value += escaped
          index += 2
          continue
        }
        if (current === quote) {
          closed = true
          index += 1
          break
        }
        value += current
        index += 1
      }
      if (!closed) throw new Error('flow.loop_condition_invalid')
      tokens.push({ type: 'string', value })
      continue
    }
    if (
      LOOP_DIGIT.test(char) ||
      (char === '-' && expression[index + 1] !== undefined && LOOP_DIGIT.test(expression[index + 1]))
    ) {
      const start = index
      index += 1
      while (index < expression.length && /[0-9.]/.test(expression[index])) index += 1
      const numeric = Number(expression.slice(start, index))
      if (!Number.isFinite(numeric)) throw new Error('flow.loop_condition_invalid')
      tokens.push({ type: 'number', value: numeric })
      continue
    }
    if (LOOP_IDENTIFIER_START.test(char)) {
      const start = index
      index += 1
      while (index < expression.length && LOOP_IDENTIFIER_PART.test(expression[index])) index += 1
      tokens.push({ type: 'identifier', value: expression.slice(start, index) })
      continue
    }
    const three = expression.slice(index, index + 3)
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'operator', value: three })
      index += 3
      continue
    }
    const two = expression.slice(index, index + 2)
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'operator', value: two })
      index += 2
      continue
    }
    if (['<', '>', '!'].includes(char)) {
      tokens.push({ type: 'operator', value: char })
      index += 1
      continue
    }
    if (char === '.') {
      tokens.push({ type: 'dot' })
      index += 1
      continue
    }
    if (char === '(') {
      tokens.push({ type: 'lparen' })
      index += 1
      continue
    }
    if (char === ')') {
      tokens.push({ type: 'rparen' })
      index += 1
      continue
    }
    throw new Error('flow.loop_condition_invalid')
  }
  tokens.push({ type: 'eof' })
  return tokens
}

function resolveLoopIdentifier(name: string, scope: LoopExpressionScope): unknown {
  if (name === 'iteration') return scope.iteration
  if (name === 'output') return scope.output
  if (name === 'inputs') return scope.inputs
  if (name === 'config') return scope.config
  // Unqualified input values are convenient in simple conditions. | 简单条件可直接引用输入值。
  return scope.inputs[name]
}

function readLoopPath(root: unknown, path: readonly string[]): unknown {
  let value = root
  for (const key of path) {
    if (Array.isArray(value)) {
      const index = Number(key)
      value = Number.isInteger(index) ? value[index] : undefined
    } else if (isRecord(value)) {
      value = value[key]
    } else {
      return undefined
    }
  }
  return value
}

function compareLoopValues(operator: string, left: unknown, right: unknown): boolean {
  switch (operator) {
    case '===':
    case '==':
      return left === right
    case '!==':
    case '!=':
      return left !== right
    case '<':
      if (typeof left === 'number' && typeof right === 'number') return left < right
      if (typeof left === 'string' && typeof right === 'string') return left < right
      return false
    case '<=':
      if (typeof left === 'number' && typeof right === 'number') return left <= right
      if (typeof left === 'string' && typeof right === 'string') return left <= right
      return false
    case '>':
      if (typeof left === 'number' && typeof right === 'number') return left > right
      if (typeof left === 'string' && typeof right === 'string') return left > right
      return false
    case '>=':
      if (typeof left === 'number' && typeof right === 'number') return left >= right
      if (typeof left === 'string' && typeof right === 'string') return left >= right
      return false
    default:
      throw new Error('flow.loop_condition_invalid')
  }
}

/**
 * Evaluates a loop condition without `eval` / `new Function`. Unsupported syntax throws so the
 * caller can fail the node explicitly instead of silently continuing.
 * 不使用 `eval` / `new Function` 求值循环条件。不支持的语法会抛出，调用方须显式失败而非静默继续。
 */
function evaluateLoopExpression(expression: string, scope: LoopExpressionScope): boolean {
  const tokens = tokenizeLoopExpression(expression)
  let index = 0
  const peek = (): LoopExpressionToken => tokens[index] ?? { type: 'eof' }
  const advance = (): LoopExpressionToken => {
    const token = peek()
    index += 1
    return token
  }
  const matchOperator = (value: string): boolean => {
    const token = peek()
    if (token.type === 'operator' && token.value === value) {
      index += 1
      return true
    }
    return false
  }
  const parseOr = (): boolean => {
    let value = parseAnd()
    // Both sides are parsed even on a short-circuit so the whole token stream is consumed.
    // 即使短路也要解析右侧，确保整个词法流被消费。
    while (matchOperator('||')) value = parseAnd() || value
    return value
  }
  const parseAnd = (): boolean => {
    let value = Boolean(parseEquality())
    while (matchOperator('&&')) value = Boolean(parseEquality()) && value
    return value
  }
  const parseEquality = (): unknown => {
    let value: unknown = parseRelational()
    for (;;) {
      const token = peek()
      if (token.type !== 'operator' || !['===', '!==', '==', '!='].includes(token.value)) return value
      advance()
      value = compareLoopValues(token.value, value, parseRelational())
    }
  }
  const parseRelational = (): unknown => {
    let value: unknown = parseUnary()
    for (;;) {
      const token = peek()
      if (token.type !== 'operator' || !['<', '<=', '>', '>='].includes(token.value)) return value
      advance()
      const right = parseUnary()
      value = compareLoopValues(token.value, value, right)
    }
  }
  const parseUnary = (): unknown => {
    if (matchOperator('!')) return !parseUnary()
    return parsePrimary()
  }
  const parsePrimary = (): unknown => {
    const token = advance()
    if (token.type === 'number') return token.value
    if (token.type === 'string') return token.value
    if (token.type === 'lparen') {
      const value = parseOr()
      if (advance().type !== 'rparen') throw new Error('flow.loop_condition_invalid')
      return value
    }
    if (token.type === 'identifier') {
      if (token.value === 'true') return true
      if (token.value === 'false') return false
      if (token.value === 'null') return null
      const path = [token.value]
      while (peek().type === 'dot') {
        advance()
        const part = advance()
        if (part.type !== 'identifier') throw new Error('flow.loop_condition_invalid')
        path.push(part.value)
      }
      return readLoopPath(resolveLoopIdentifier(path[0]!, scope), path.slice(1))
    }
    throw new Error('flow.loop_condition_invalid')
  }
  const value = parseOr()
  if (peek().type !== 'eof') throw new Error('flow.loop_condition_invalid')
  return Boolean(value)
}

/**
 * Decides whether another loop iteration should run. Executor-provided flags win over the
 * configured expression so dynamic workflows can stop early.
 * 决定是否继续下一轮循环。执行器提供的标记优先于配置表达式，使动态工作流可以提前结束。
 */
function shouldContinueLoop(
  node: YdWorkflowNode,
  result: YdWorkflowNodeResult,
  scope: LoopExpressionScope,
): boolean | null {
  if (typeof result.condition === 'boolean') return result.condition
  if (isRecord(result.output) && typeof result.output.condition === 'boolean') {
    return result.output.condition
  }
  const configured = node.config.condition
  if (configured === undefined || configured === null || configured === '') return true
  if (typeof configured === 'boolean') return configured
  if (typeof configured !== 'string') return null
  if (configured.trim() === '') return true
  try {
    return evaluateLoopExpression(configured, scope)
  } catch {
    return null
  }
}

/**
 * Runs one executor attempt with a per-attempt AbortSignal. External abort and timeout settle
 * the race even when the executor ignores its signal.
 * 以单次尝试的 AbortSignal 运行执行器。即使执行器忽略信号，外部中止与超时也会结束竞速。
 */
async function executeNodeAttempt(
  executor: YdWorkflowExecutor,
  context: YdWorkflowExecutionContext,
  nodeSignal: AbortSignal,
  timeoutMs: number,
): Promise<YdWorkflowNodeResult> {
  if (nodeSignal.aborted) throw new WorkflowAbortError()
  const attemptController = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let abortTimer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      attemptController.abort()
      // Allow a signal-aware executor to return its terminal result in the current turn.
      // A failure produced while aborting must stay a failure, not become a cancellation.
      // 允许感知信号的执行器在当前轮返回终态结果。
      // 中止过程中产生的失败必须保持失败，不能改写为取消。
      abortTimer = setTimeout(() => reject(new WorkflowAbortError()), 0)
    }
    if (nodeSignal.aborted) {
      onAbort()
      return
    }
    nodeSignal.addEventListener('abort', onAbort, { once: true })
  })
  const timedOut =
    timeoutMs > 0
      ? new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            attemptController.abort()
            reject(new WorkflowTimeoutError())
          }, timeoutMs)
        })
      : null
  const execution = Promise.resolve().then(() =>
    executor({ ...context, signal: attemptController.signal }),
  )
  // The losing side of the race may reject later; keep those rejections handled.
  // 竞速失败的一方可能稍后拒绝；确保这些拒绝已被处理。
  execution.catch(() => undefined)
  aborted.catch(() => undefined)
  timedOut?.catch(() => undefined)
  try {
    return await (timedOut
      ? Promise.race([execution, timedOut, aborted])
      : Promise.race([execution, aborted]))
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    if (abortTimer !== undefined) clearTimeout(abortTimer)
    if (onAbort) nodeSignal.removeEventListener('abort', onAbort)
  }
}

/**
 * Applies timeout and retry policy. Exceptions, timeouts and explicit `failed` results are
 * retried; `skipped` is terminal. An aborted attempt never retries.
 * 应用超时与重试策略。异常、超时与显式 `failed` 结果都会重试；`skipped` 为终态。
 * 已中止的尝试绝不重试。
 */
async function invokeNodeWithPolicy(
  executor: YdWorkflowExecutor,
  context: YdWorkflowExecutionContext,
  nodeSignal: AbortSignal,
  policy: NodeExecutionPolicy,
): Promise<YdWorkflowNodeResult> {
  let attempts = 0
  for (;;) {
    attempts += 1
    try {
      const result = await executeNodeAttempt(executor, context, nodeSignal, policy.timeoutMs)
      // Abort outranks retries. A failure that happened while aborting stays a failure.
      // 中止优先于重试。中止期间发生的失败保持为失败。
      if (nodeSignal.aborted) {
        return result.status === 'failed' ? result : { status: 'skipped' }
      }
      if (result.status === 'failed' && attempts <= policy.retries) continue
      return result
    } catch (error) {
      // Abort wins over retries: the run is being cancelled or another node failed.
      // 中止优先于重试：本次运行已取消，或同批其他节点失败。
      if (nodeSignal.aborted) return { status: 'skipped' }
      const message =
        error instanceof WorkflowTimeoutError
          ? 'flow.node_timeout'
          : error instanceof Error
            ? error.message
            : String(error)
      if (attempts > policy.retries) return { status: 'failed', message }
    }
  }
}

/**
 * Minimal complete loop semantics: run at least once, stop on an explicit condition or when
 * `maxIterations` is reached. Timeout and retry policy apply to every iteration.
 * 最小完整循环语义：至少运行一次；显式条件或达到 `maxIterations` 时停止。
 * 超时与重试策略逐轮生效。
 */
async function invokeLoopNode(
  executor: YdWorkflowExecutor,
  context: YdWorkflowExecutionContext,
  nodeSignal: AbortSignal,
  policy: NodeExecutionPolicy,
): Promise<YdWorkflowNodeResult> {
  const started = Date.now()
  const maxIterations = readLoopIterations(context.node.config.maxIterations)
  let last: YdWorkflowNodeResult | undefined
  let previousOutput: unknown
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    if (nodeSignal.aborted) return { status: 'skipped', durationMs: Date.now() - started }
    const result = await invokeNodeWithPolicy(
      executor,
      { ...context, iteration, previousOutput },
      nodeSignal,
      policy,
    )
    if (result.status === 'skipped') return { ...result, durationMs: Date.now() - started }
    if (result.status === 'failed') return { ...result, durationMs: Date.now() - started }
    last = result
    previousOutput = result.output
    const next = shouldContinueLoop(context.node, result, {
      iteration: iteration + 1,
      output: previousOutput,
      inputs: context.inputs,
      config: context.node.config,
    })
    if (next === null) {
      return {
        status: 'failed',
        message: 'flow.loop_condition_invalid',
        durationMs: Date.now() - started,
      }
    }
    if (!next) break
  }
  return {
    ...(last ?? {}),
    status: 'success',
    durationMs: Date.now() - started,
  }
}

interface WorkflowInputContribution {
  sourcePort: string
  value: unknown
}

/**
 * Projects active inbound edges into executor inputs. A single contribution is passed directly;
 * multiple contributions become a `sourcePort`-keyed object when the ports are unique, otherwise
 * an ordered array. Missing outputs contribute nothing, so a node with no values receives `{}`.
 * 将激活入边投影为执行器 inputs。单条贡献直接传值；多条贡献在端口唯一时按 `sourcePort`
 * 键控为对象，否则按边顺序组成数组。无输出不产生贡献，因此无值的节点收到 `{}`。
 */
function collectNodeInputs(
  nodeId: string,
  incoming: Map<string, YdWorkflowEdge[]>,
  activeEdges: Set<string>,
  results: Record<string, YdWorkflowNodeResult>,
): Record<string, unknown> {
  const byPort = new Map<string, WorkflowInputContribution[]>()
  for (const edge of incoming.get(nodeId) ?? []) {
    if (!activeEdges.has(edge.id)) continue
    const upstream = results[edge.source]
    if (!upstream || upstream.status !== 'success' || upstream.output === undefined) continue
    const contributions = byPort.get(edge.targetPort) ?? []
    contributions.push({ sourcePort: edge.sourcePort, value: upstream.output })
    byPort.set(edge.targetPort, contributions)
  }
  const inputs: Record<string, unknown> = {}
  for (const [port, contributions] of byPort) {
    if (contributions.length === 1) {
      inputs[port] = contributions[0].value
      continue
    }
    const sourcePorts = new Set(contributions.map((contribution) => contribution.sourcePort))
    if (sourcePorts.size === contributions.length) {
      const bySourcePort: Record<string, unknown> = {}
      for (const contribution of contributions) {
        bySourcePort[contribution.sourcePort] = contribution.value
      }
      inputs[port] = bySourcePort
    } else {
      inputs[port] = contributions.map((contribution) => contribution.value)
    }
  }
  return inputs
}

async function defaultExecutor(context: YdWorkflowExecutionContext): Promise<YdWorkflowNodeResult> {
  const delay = context.node.type === 'delay' ? Number(context.node.config.durationMs ?? 0) : 120
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(delay, 10_000))))
  if (context.signal.aborted) return { status: 'skipped' }
  return { status: 'success', output: { node: context.node.id } }
}

/**
 * Executes reachable nodes in topological order. Branch ports control which downstream edges
 * activate; nodes without an active incoming edge are skipped.
 *
 * - Active inbound edges inject upstream outputs into `inputs`, keyed by target port.
 * - Node config `timeout` (seconds) and `retries` wrap every executor attempt; a terminal
 *   failure aborts other executors in the same batch through their signals.
 * - `loop` repeats the executor up to `maxIterations`, stopping on an explicit condition.
 * - `parallel` fans out to same-level branches; joins run only after all active inbound edges
 *   have produced outputs. Concurrency remains bounded by `maxParallel`.
 *
 * 按拓扑序执行可达节点。分支端口控制下游边是否激活；没有激活入边的节点会被跳过。
 *
 * - 激活入边把上游输出注入 `inputs`，按目标端口键控。
 * - 节点配置 `timeout`（秒）与 `retries` 包裹每次执行器尝试；终态失败通过信号中止同批其他执行器。
 * - `loop` 最多重复执行器 `maxIterations` 次，遇到显式条件即停止。
 * - `parallel` 扇出到同层分支；汇合节点等待全部激活入边产出后才运行。并发仍受 `maxParallel` 限制。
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
    // Every terminal path emits finish, including structural rejection. | 所有终止路径都发出 finish，结构拒绝也不例外。
    emit({ type: 'finish', result })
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
  let failedNodeId: string | undefined
  // A failed node aborts the shared signal so concurrent executors in the same batch stop
  // promptly even when their promises ignore cancellation.
  // 失败节点会中止共享信号，使同批并发执行器即使忽略取消也能及时停止。
  const failureController = new AbortController()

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
    const nodeController = new AbortController()
    const abortNode = (): void => nodeController.abort()
    if (options.signal) {
      if (options.signal.aborted) nodeController.abort()
      else options.signal.addEventListener('abort', abortNode, { once: true })
    }
    if (failureController.signal.aborted) nodeController.abort()
    else failureController.signal.addEventListener('abort', abortNode, { once: true })
    try {
      const inputs = collectNodeInputs(nodeId, incoming, activeEdges, results)
      const policy = readNodeExecutionPolicy(node)
      const context: YdWorkflowExecutionContext = {
        node,
        graph,
        inputs,
        signal: nodeController.signal,
        log: (message, level = 'info') => emit({ type: 'log', nodeId, message, level }),
      }
      const output =
        node.type === 'loop'
          ? await invokeLoopNode(executor, context, nodeController.signal, policy)
          : await invokeNodeWithPolicy(executor, context, nodeController.signal, policy)
      const status = output.status ?? 'success'
      results[nodeId] = { ...output, status, durationMs: output.durationMs ?? Date.now() - started }
      emit({ type: 'node-finish', nodeId, status, message: output.message })
      if (status === 'failed') {
        if (!failed) {
          failed = true
          failedNodeId = nodeId
        }
        failureController.abort()
        // Surface runtime failures explicitly; finish still closes the run. | 显式上报运行时失败；finish 仍负责收尾。
        emit({ type: 'error', nodeId, message: output.message ?? 'workflow_failed' })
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
      if (!failed) {
        failed = true
        failedNodeId = nodeId
      }
      failureController.abort()
      emit({ type: 'node-finish', nodeId, status: 'failed', message })
      emit({ type: 'error', nodeId, message })
    } finally {
      options.signal?.removeEventListener('abort', abortNode)
      failureController.signal.removeEventListener('abort', abortNode)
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
  const failure = failedNodeId ? results[failedNodeId]?.message : undefined
  const result: YdWorkflowRunResult = {
    // A failure is terminal even when the caller aborts afterwards. | 已失败后再中止不得覆盖为取消。
    status: failed ? 'failed' : cancelled ? 'cancelled' : 'success',
    nodes: results,
    startedAt,
    finishedAt: Date.now(),
    ...(failed ? { error: failure ?? 'workflow_failed' } : {}),
  }
  emit({ type: 'finish', result })
  return result
}