/*
 * Workflow graph model, validation, auto-layout and execution planning.
 * The visual designer (BaklavaJS) and the execution adapter consume this framework-neutral model.
 * 工作流图模型、校验、自动布局与执行计划。
 * 可视化设计器（BaklavaJS）与执行适配器共同消费该框架无关模型。
 */

import {
  compileWorkflowExpression,
  type CompiledWorkflowExpression,
  type WorkflowExpressionScope,
} from './workflowExpression.js'

/** Script execution mode for workflow conditions. | 工作流条件的脚本执行模式。 */
export type WorkflowScriptMode = 'expression' | 'body'

/** Explicitly allowlisted synchronous host function. | 显式允许的同步宿主函数。 */
export type WorkflowScriptFunction = (...args: unknown[]) => unknown

export interface WorkflowScriptScope extends WorkflowExpressionScope {
  /** Only functions explicitly registered by the host are callable. | 仅可调用宿主显式注册的函数。 */
  functions: Record<string, WorkflowScriptFunction>
}

export interface WorkflowScriptAuditIssue {
  code: string
  message: string
  line?: number
  column?: number
}

export interface WorkflowScriptAudit {
  ok: boolean
  issues: WorkflowScriptAuditIssue[]
  nodes: number
}

export interface WorkflowScriptEvaluateOptions {
  mode?: WorkflowScriptMode
  signal?: AbortSignal
  /** Evaluation deadline; implementations clamp to their own hard cap. | 求值截止时间；实现会钳制到自身硬上限。 */
  timeoutMs?: number
  /** Memory limit in MiB; implementations clamp to their own hard cap. | 内存上限（MiB）；实现会钳制到自身硬上限。 */
  memoryLimitMb?: number
}

/**
 * Host-injected sandbox runtime for arbitrary JavaScript conditions.
 * YD-UIKit never evaluates tenant JavaScript with `eval`/`new Function`; a runtime must
 * provide its own isolated interpreter (the reference implementation uses QuickJS WASM).
 * YD-UIKit 绝不用 `eval`/`new Function` 执行租户 JavaScript；运行时必须提供自身隔离解释器
 * （参考实现使用 QuickJS WASM）。
 */
export interface WorkflowScriptRuntime {
  audit(
    source: string,
    mode?: WorkflowScriptMode,
    allowedFunctions?: readonly string[],
  ): WorkflowScriptAudit
  evaluate(
    source: string,
    scope: WorkflowScriptScope,
    options?: WorkflowScriptEvaluateOptions,
  ): Promise<unknown>
}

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
  /**
   * Branch requirement for successful results. `required` nodes must name an output port;
   * `all` (the default) activates every output when no branch is returned.
   * 成功结果的分支要求。`required` 节点必须指定输出端口；`all`（默认）在未返回分支时激活全部输出。
   */
  branchPolicy?: 'all' | 'required'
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

/** Source of a diagnostic shown by the designer panel. | 设计器面板展示的诊断来源。 */
export type YdWorkflowDiagnosticSource = 'validation' | 'load'

/** Structural or runtime issue normalized for designer filtering. | 归一化供设计器过滤的结构/运行问题。 */
export interface YdWorkflowValidationDiagnostic extends YdWorkflowIssue {
  source: 'validation'
}

/** Non-blocking graph-load warning normalized for designer filtering. | 归一化供设计器过滤的非阻断加载警告。 */
export interface YdWorkflowLoadDiagnostic {
  source: 'load'
  severity: 'warning'
  code: string
  detail: string
  message: string
}

/** Diagnostic surfaced by the workflow designer. | 工作流设计器展示的诊断。 */
export type YdWorkflowDiagnostic = YdWorkflowValidationDiagnostic | YdWorkflowLoadDiagnostic

/**
 * Presentation filter for designer diagnostics. Returning `false` hides the diagnostic from
 * the panel and counts; it never bypasses run-blocking validation. Filters must be pure.
 * 设计器诊断的展示过滤器。返回 `false` 会从面板与计数中隐藏该诊断，但绝不绕过运行阻断校验。
 * 过滤器必须是纯函数。
 */
export type YdWorkflowDiagnosticFilter = (diagnostic: YdWorkflowDiagnostic) => boolean

/** Normalizes a `code:detail` load warning into stable fields. | 将 `code:detail` 加载警告拆为稳定字段。 */
function loadWarningDiagnostic(warning: string): YdWorkflowLoadDiagnostic {
  const separator = warning.indexOf(':')
  if (separator <= 0) {
    return { source: 'load', severity: 'warning', code: warning, detail: '', message: warning }
  }
  return {
    source: 'load',
    severity: 'warning',
    code: warning.slice(0, separator),
    detail: warning.slice(separator + 1),
    message: warning,
  }
}

/**
 * Combines validation issues and load warnings into one filterable diagnostic list.
 * 将校验问题与加载警告合并为可过滤的诊断列表。
 */
export function createWorkflowDiagnostics(
  issues: readonly YdWorkflowIssue[],
  warnings: readonly string[] = [],
): YdWorkflowDiagnostic[] {
  return [
    ...issues.map((issue): YdWorkflowValidationDiagnostic => ({ ...issue, source: 'validation' })),
    ...warnings.map(loadWarningDiagnostic),
  ]
}

/**
 * Keeps diagnostics unless the filter explicitly returns `false`; a throwing filter fails
 * visible so a host bug cannot silently hide problems.
 * 除非过滤器显式返回 `false`，否则保留诊断；过滤器抛错时保持可见，避免宿主缺陷静默隐藏问题。
 */
export function filterWorkflowDiagnostics(
  diagnostics: readonly YdWorkflowDiagnostic[],
  filter?: YdWorkflowDiagnosticFilter,
): YdWorkflowDiagnostic[] {
  if (!filter) return [...diagnostics]
  return diagnostics.filter((diagnostic) => {
    try {
      return filter(diagnostic) !== false
    } catch {
      return true
    }
  })
}

/**
 * Absolute safety caps applied to every workflow run, including imported graphs.
 * Applications cannot raise them at runtime; the values are documented in the
 * workflow design and exposed so editors can bound their configuration fields.
 * 每次工作流运行（含导入图）都会执行的绝对安全上限。
 * 应用不能在运行时提高这些值；设计文档会记录它们，编辑器据此限制配置字段。
 */
export const WORKFLOW_SAFETY_LIMITS = {
  /** Per-attempt executor timeout in seconds. | 单次执行器超时（秒）。 */
  nodeTimeoutSeconds: 600,
  /** Per-attempt executor timeout in milliseconds. | 单次执行器超时（毫秒）。 */
  nodeTimeoutMs: 10 * 60 * 1000,
  /** Retries after the first attempt. | 首次尝试之后的重试次数。 */
  nodeRetries: 10,
  /** Default loop iterations. | 默认循环轮次。 */
  defaultLoopIterations: 3,
  /** Absolute loop iteration cap. | 循环轮次绝对上限。 */
  loopIterations: 100,
  /** Maximum number of concurrent node executions. | 并发节点执行数上限。 */
  maxParallel: 16,
  /** Total wall-clock budget for one run. | 单次运行总时长预算。 */
  runDurationMs: 30 * 60 * 1000,
  /** Total executor attempts allowed in one run. | 单次运行允许的执行器总尝试次数。 */
  totalAttempts: 1000,
} as const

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
      {
        key: 'mode',
        type: 'select',
        labelKey: 'flow.config_condition_mode',
        defaultValue: 'executor',
        options: [
          { value: 'executor', labelKey: 'flow.condition_mode_executor' },
          { value: 'safe', labelKey: 'flow.condition_mode_safe' },
          { value: 'javascript', labelKey: 'flow.condition_mode_javascript' },
        ],
      },
      { key: 'expression', type: 'textarea', labelKey: 'flow.config_expression', required: true },
    ],
    branchPolicy: 'required',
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
      {
        key: 'maxIterations',
        type: 'number',
        labelKey: 'flow.config_max_iterations',
        defaultValue: WORKFLOW_SAFETY_LIMITS.defaultLoopIterations,
        min: 1,
        max: WORKFLOW_SAFETY_LIMITS.loopIterations,
      },
      {
        key: 'conditionMode',
        type: 'select',
        labelKey: 'flow.config_condition_mode',
        defaultValue: 'safe',
        options: [
          { value: 'safe', labelKey: 'flow.condition_mode_safe' },
          { value: 'javascript', labelKey: 'flow.condition_mode_javascript' },
        ],
      },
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
      {
        key: 'timeout',
        type: 'number',
        labelKey: 'flow.config_timeout',
        defaultValue: 30,
        min: 1,
        max: WORKFLOW_SAFETY_LIMITS.nodeTimeoutSeconds,
      },
      {
        key: 'retries',
        type: 'number',
        labelKey: 'flow.config_retries',
        defaultValue: 0,
        min: 0,
        max: WORKFLOW_SAFETY_LIMITS.nodeRetries,
      },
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
    branchPolicy: 'required',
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

// Keys that could mutate Object.prototype when assigned during a clone.
// 克隆赋值时可能污染 Object.prototype 的键。
const DANGEROUS_CONFIG_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Clones JSON-like configuration values so node defaults never share object references.
 * Prototype-polluting keys are dropped because imported graphs are untrusted.
 * 克隆类 JSON 配置值，确保节点默认值不会共享对象引用。
 * 导入图不可信，因此丢弃可能造成原型污染的键。
 */
function cloneWorkflowValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map((item) => cloneWorkflowValue(item)) as unknown as T
  }
  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    if (DANGEROUS_CONFIG_KEYS.has(key)) continue
    result[key] = cloneWorkflowValue(item)
  }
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
  // Config overrides merge onto generated defaults; every other override still replaces.
  // 配置覆盖会合并到生成的默认值之上；其他字段仍整体替换。
  const { config: configOverrides, ...restOverrides } = overrides
  return {
    id: createWorkflowId('node'),
    type,
    // Localisation belongs to the host UI; never persist a raw `flow.*` key as a default title.
    // 本地化由宿主 UI 负责；默认标题不得保存为原始 `flow.*` 键。
    title: definition ? '' : type,
    position,
    config: { ...config, ...configOverrides },
    status: 'idle',
    ...restOverrides,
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
    // Prototype-like ids would become object keys during execution; reject them explicitly.
    // 原型类 ID 会在执行时成为对象键；必须显式拒绝。
    if (DANGEROUS_CONFIG_KEYS.has(node.id)) {
      issues.push({
        severity: 'error',
        code: 'unsafe_node_id',
        messageKey: 'flow.issue_unsafe_node_id',
        params: { id: node.id },
        nodeId: node.id,
      })
    }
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
      // Typed fields reject malformed or out-of-range values instead of failing at run time.
      // 类型化字段拒绝非法或越界值，避免到运行时才失败。
      if (!empty && field.type === 'number') {
        const parsed = readConfigNumber(value)
        const outOfRange =
          parsed !== null &&
          ((field.min !== undefined && parsed < field.min) ||
            (field.max !== undefined && parsed > field.max))
        if (parsed === null || outOfRange) {
          issues.push({
            severity: 'error',
            code: 'invalid_number',
            messageKey: 'flow.issue_invalid_number',
            params: { field: field.labelKey, node: node.title },
            nodeId: node.id,
          })
        }
      } else if (!empty && field.type === 'select' && field.options && field.options.length > 0) {
        if (!field.options.some((option) => option.value === String(value))) {
          issues.push({
            severity: 'error',
            code: 'invalid_option',
            messageKey: 'flow.issue_invalid_option',
            params: { field: field.labelKey, node: node.title },
            nodeId: node.id,
          })
        }
      } else if (!empty && field.type === 'boolean' && typeof value !== 'boolean') {
        issues.push({
          severity: 'error',
          code: 'invalid_boolean',
          messageKey: 'flow.issue_invalid_boolean',
          params: { field: field.labelKey, node: node.title },
          nodeId: node.id,
        })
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
const WORKFLOW_POSITION_LIMIT = 1_000_000

export interface WorkflowNormalizeResult {
  graph: YdWorkflowGraph
  errors: string[]
  /**
   * Recoverable findings: dropped malformed nodes or edges and unknown node types.
   * Errors keep their original meaning so existing imports remain compatible.
   * 可恢复问题：被丢弃的畸形节点或连线，以及未知节点类型。
   * `errors` 语义保持不变，现有导入逻辑仍然兼容。
   */
  warnings?: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Coordinates outside this range are meaningless and bounded for layout safety. | 超出范围的坐标没有意义，为布局安全做边界限制。 */
function normalizeWorkflowCoordinate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.min(WORKFLOW_POSITION_LIMIT, Math.max(-WORKFLOW_POSITION_LIMIT, value))
}

/** Parses untrusted JSON into a bounded, structurally safe workflow graph. */
export function normalizeWorkflowGraph(raw: unknown): WorkflowNormalizeResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isRecord(raw)) {
    return { graph: createEmptyWorkflowGraph(), errors: ['invalid_graph'], warnings }
  }
  if (raw.version !== undefined && raw.version !== 1) errors.push('unsupported_version')
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []
  if (rawNodes.length > GRAPH_LIMITS.nodes) errors.push('too_many_nodes')
  if (rawEdges.length > GRAPH_LIMITS.edges) errors.push('too_many_edges')
  const nodeIds = new Set<string>()
  const nodes: YdWorkflowNode[] = []
  for (const item of rawNodes.slice(0, GRAPH_LIMITS.nodes)) {
    if (!isRecord(item)) {
      warnings.push('invalid_node')
      continue
    }
    // Missing or empty ids must be reported, never silent. | 缺失或空 ID 必须报告，不能静默丢弃。
    if (typeof item.id !== 'string') {
      errors.push('invalid_node_id')
      warnings.push('invalid_node')
      continue
    }
    if (typeof item.type !== 'string') {
      warnings.push('invalid_node')
      continue
    }
    // Truncate first so deduplication and edge references use the stored id.
    // 先截断，确保去重与边引用使用实际存储的 ID。
    const id = item.id.slice(0, 128)
    if (!id) {
      errors.push('invalid_node_id')
      warnings.push('invalid_node')
      continue
    }
    if (nodeIds.has(id)) {
      // Duplicate ids are reported instead of being dropped silently. | 重复 ID 需报告，不能静默去重。
      errors.push('duplicate_node_id')
      warnings.push('duplicate_node_id')
      continue
    }
    nodeIds.add(id)
    const type = item.type.slice(0, 64)
    const definition = getWorkflowNodeDefinition(type)
    // Unknown types are kept so hosts can render a degraded placeholder, but they are surfaced.
    // 未知类型会保留以便宿主渲染降级占位，同时显式上报。
    if (!definition) warnings.push('unknown_node_type')
    const rawTitle = typeof item.title === 'string' ? item.title.slice(0, 200) : ''
    const position = isRecord(item.position) ? item.position : {}
    nodes.push({
      id,
      type,
      // Empty titles are localised by the host; unknown types fall back to their type name.
      // 空标题由宿主本地化；未知类型回退为类型名。
      title: rawTitle || (definition ? '' : type),
      position: {
        x: normalizeWorkflowCoordinate(position.x),
        y: normalizeWorkflowCoordinate(position.y),
      },
      config: isRecord(item.config) ? (cloneWorkflowValue(item.config) as Record<string, unknown>) : {},
      status: 'idle',
    })
  }
  const edges: YdWorkflowEdge[] = []
  const edgeIds = new Set<string>()
  for (const item of rawEdges.slice(0, GRAPH_LIMITS.edges)) {
    if (!isRecord(item) || typeof item.source !== 'string' || typeof item.target !== 'string') {
      warnings.push('invalid_edge')
      continue
    }
    const source = item.source.slice(0, 128)
    const target = item.target.slice(0, 128)
    if (!nodeIds.has(source) || !nodeIds.has(target)) {
      warnings.push('dangling_edge')
      continue
    }
    let id = typeof item.id === 'string' ? item.id.slice(0, 128) : ''
    if (!id) {
      // A missing edge id is safe to generate; only collisions lose identity.
      // 缺失连线 ID 可安全生成；只有冲突会造成身份丢失。
      id = createWorkflowId('edge')
    } else if (edgeIds.has(id)) {
      // Keep both edges but report the collision; never replace an id silently.
      // 保留两条边并报告冲突；不得静默替换 ID。
      errors.push('duplicate_edge_id')
      warnings.push('duplicate_edge_id')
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
      // Metadata is untrusted too; deep-clone it so later host mutations stay isolated.
      // 元数据同样不可信；深拷贝后宿主后续修改不会互相影响。
      metadata: isRecord(raw.metadata)
        ? (cloneWorkflowValue(raw.metadata) as Record<string, unknown>)
        : undefined,
    },
    errors,
    warnings,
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
  /** Which output ports become active; defaults to all outputs unless the definition requires a branch. | 激活的输出端口；默认全部，定义要求分支时除外。 */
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
  /** Concurrent node executions; clamped to [1, WORKFLOW_SAFETY_LIMITS.maxParallel]. | 并发节点执行数，限制在安全范围内。 */
  maxParallel?: number
  /** Root node ids to run; defaults to every start and webhook node. | 要运行的根节点 ID，默认为全部开始与 Webhook 节点。 */
  rootIds?: string[]
  /** Wall-clock budget; callers may lower but never raise the safety cap. | 总时长预算；调用方可降低，不能超过安全上限。 */
  maxRunDurationMs?: number
  /** Total executor attempts; callers may lower but never raise the safety cap. | 执行器总尝试次数；调用方可降低，不能超过安全上限。 */
  maxTotalAttempts?: number
  /** Node catalog used for validation and branch ports. | 用于校验与分支端口解析的节点目录。 */
  definitions?: readonly YdWorkflowNodeDefinition[]
  /** Opt-in sandbox runtime for `javascript` condition/loop modes. | 可选的 `javascript` 条件/循环沙箱运行时。 */
  scriptRuntime?: WorkflowScriptRuntime
  /** Explicit synchronous host functions exposed as `scope.functions`. | 作为 `scope.functions` 暴露的显式同步宿主函数。 */
  scriptFunctions?: Record<string, WorkflowScriptFunction>
  /** Hard cap for one script evaluation in milliseconds (default 500, max 5000). | 单次脚本求值硬上限（默认 500，最大 5000）。 */
  scriptTimeoutMs?: number
  /** Memory cap per script runtime in MiB (default 16, max 64). | 单次脚本运行时内存上限（默认 16，最大 64）。 */
  scriptMemoryLimitMb?: number
}

/** Safety caps for untrusted node configuration. | 不可信节点配置的安全上限。 */
const MAX_NODE_RETRIES = WORKFLOW_SAFETY_LIMITS.nodeRetries
const MAX_NODE_TIMEOUT_MS = WORKFLOW_SAFETY_LIMITS.nodeTimeoutMs
const DEFAULT_LOOP_ITERATIONS = WORKFLOW_SAFETY_LIMITS.defaultLoopIterations
const MAX_LOOP_ITERATIONS = WORKFLOW_SAFETY_LIMITS.loopIterations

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

class WorkflowBudgetError extends Error {
  constructor(message: 'flow.run_timeout' | 'flow.attempts_exceeded') {
    super(message)
    this.name = 'WorkflowBudgetError'
  }
}

/** Shared run-level budget counted across retries and loop iterations. | 跨重试与循环轮次共享的运行预算。 */
interface WorkflowRunBudget {
  readonly maxAttempts: number
  readonly deadline: number
  readonly controller: AbortController
  attempts: number
  error?: 'flow.run_timeout' | 'flow.attempts_exceeded'
}

/** Invalid or hostile concurrency values fall back instead of skipping execution. | 非法或恶意并发值回退，而不是跳过执行。 */
function normalizeMaxParallel(value: number | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 4
  if (value === Number.POSITIVE_INFINITY) return WORKFLOW_SAFETY_LIMITS.maxParallel
  if (value === Number.NEGATIVE_INFINITY) return 1
  const floored = Math.floor(value)
  if (!Number.isFinite(floored)) return 4
  return Math.min(WORKFLOW_SAFETY_LIMITS.maxParallel, Math.max(1, floored))
}

/** Callers may shorten the run budget but never extend it past the safety cap. | 调用方可缩短运行预算，但不能超过安全上限。 */
function normalizeRunDuration(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return WORKFLOW_SAFETY_LIMITS.runDurationMs
  }
  return Math.min(value, WORKFLOW_SAFETY_LIMITS.runDurationMs)
}

/** Callers may lower the attempt budget but never raise it past the safety cap. | 调用方可降低尝试预算，但不能超过安全上限。 */
function normalizeTotalAttempts(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    return WORKFLOW_SAFETY_LIMITS.totalAttempts
  }
  return Math.min(Math.floor(value), WORKFLOW_SAFETY_LIMITS.totalAttempts)
}

/**
 * Reserves one executor attempt. Exhaustion aborts the shared run signal so concurrent
 * executors stop promptly even when they ignore cancellation.
 * 预占一次执行器尝试。预算耗尽会中止共享运行信号，使并发执行器即使忽略取消也能及时停止。
 */
function consumeWorkflowAttempt(budget: WorkflowRunBudget): void {
  if (budget.error) throw new WorkflowBudgetError(budget.error)
  if (Date.now() >= budget.deadline) {
    budget.error = 'flow.run_timeout'
    budget.controller.abort()
    throw new WorkflowBudgetError('flow.run_timeout')
  }
  budget.attempts += 1
  if (budget.attempts > budget.maxAttempts) {
    budget.error = 'flow.attempts_exceeded'
    budget.controller.abort()
    throw new WorkflowBudgetError('flow.attempts_exceeded')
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

/**
 * Lazily compiled configured condition. Malformed expressions fail only when the
 * executor has not already provided a continuation signal.
 * 按需编译的配置条件。仅当执行器未提供续行信号时才因非法表达式失败。
 */
interface LoopConditionState {
  compiled?: CompiledWorkflowExpression | null
}


/**
 * Decides whether another loop iteration should run. Executor-provided flags win over the
 * configured expression so dynamic workflows can stop early.
 * 决定是否继续下一轮循环。执行器提供的标记优先于配置表达式，使动态工作流可以提前结束。
 */
const SCRIPT_TIMEOUT_DEFAULT_MS = 500
const SCRIPT_TIMEOUT_MAX_MS = 5000
const SCRIPT_MEMORY_DEFAULT_MB = 16
const SCRIPT_MEMORY_MAX_MB = 64

/** Clamps script resource limits so hostile node config cannot raise them. | 钳制脚本资源上限，恶意节点配置无法提高。 */
function normalizeScriptTimeout(value: unknown): number {
  const parsed = readConfigNumber(value)
  if (parsed === null || parsed <= 0) return SCRIPT_TIMEOUT_DEFAULT_MS
  return Math.min(SCRIPT_TIMEOUT_MAX_MS, Math.max(1, Math.floor(parsed)))
}

function normalizeScriptMemory(value: unknown): number {
  const parsed = readConfigNumber(value)
  if (parsed === null || parsed <= 0) return SCRIPT_MEMORY_DEFAULT_MB
  return Math.min(SCRIPT_MEMORY_MAX_MB, Math.max(1, Math.floor(parsed)))
}

/** Loop conditions keep the safe evaluator unless JavaScript is explicitly selected. | 循环条件默认安全求值器，除非显式选择 JavaScript。 */
function readLoopConditionMode(value: unknown): 'safe' | 'javascript' {
  return value === 'javascript' ? 'javascript' : 'safe'
}

/** Condition nodes keep the executor contract unless a built-in mode is selected. | 条件节点默认执行器契约，除非选择内置模式。 */
function readConditionNodeMode(value: unknown): 'safe' | 'javascript' | 'executor' {
  return value === 'javascript' || value === 'safe' ? value : 'executor'
}

interface ScriptEvaluationContext {
  runtime?: WorkflowScriptRuntime
  functions: Record<string, WorkflowScriptFunction>
  timeoutMs: number
  memoryLimitMb: number
  signal: AbortSignal
}

/**
 * Evaluates a configured condition with the selected mode. Executor-provided flags always win.
 * 按所选模式求值配置条件；执行器提供的标记始终优先。
 */
async function resolveLoopCondition(
  node: YdWorkflowNode,
  result: YdWorkflowNodeResult,
  scope: WorkflowExpressionScope,
  conditionState: LoopConditionState,
  script: ScriptEvaluationContext,
): Promise<{ next: boolean } | { error: string }> {
  if (typeof result.condition === 'boolean') return { next: result.condition }
  if (isRecord(result.output) && typeof result.output.condition === 'boolean') {
    return { next: result.output.condition }
  }
  const configured = node.config.condition
  if (configured === undefined || configured === null || configured === '') return { next: true }
  if (typeof configured === 'boolean') return { next: configured }
  if (typeof configured !== 'string') return { error: 'flow.loop_condition_invalid' }
  if (configured.trim() === '') return { next: true }
  if (readLoopConditionMode(node.config.conditionMode) === 'javascript') {
    if (!script.runtime) return { error: 'flow.script_runtime_missing' }
    try {
      const value = await script.runtime.evaluate(
        configured,
        { ...scope, functions: script.functions },
        {
          mode: 'expression',
          signal: script.signal,
          timeoutMs: script.timeoutMs,
          memoryLimitMb: script.memoryLimitMb,
        },
      )
      if (typeof value !== 'boolean') return { error: 'flow.script_result_invalid' }
      return { next: value }
    } catch (error) {
      const code = (error as { code?: unknown }).code
      return {
        error:
          typeof code === 'string' && code.startsWith('flow.script_')
            ? code
            : 'flow.script_evaluation_failed',
      }
    }
  }
  if (conditionState.compiled === undefined) {
    try {
      conditionState.compiled = compileWorkflowExpression(configured)
    } catch {
      conditionState.compiled = null
    }
  }
  if (conditionState.compiled === null) return { error: 'flow.loop_condition_invalid' }
  try {
    return { next: Boolean(conditionState.compiled(scope)) }
  } catch {
    return { error: 'flow.loop_condition_invalid' }
  }
}

/**
 * Built-in condition node evaluation for `safe` / `javascript` modes. Executor mode keeps the
 * existing host-decision contract and never reaches this function.
 * `safe`/`javascript` 模式的内置条件节点求值；executor 模式保持既有宿主决策契约。
 */
async function evaluateConditionNode(
  node: YdWorkflowNode,
  mode: 'safe' | 'javascript',
  inputs: Record<string, unknown>,
  script: ScriptEvaluationContext,
): Promise<YdWorkflowNodeResult> {
  const expression = node.config.expression
  if (typeof expression !== 'string' || expression.trim() === '') {
    return { status: 'failed', message: 'flow.condition_expression_required' }
  }
  let value: unknown
  if (mode === 'javascript') {
    if (!script.runtime) return { status: 'failed', message: 'flow.script_runtime_missing' }
    try {
      value = await script.runtime.evaluate(
        expression,
        {
          iteration: 0,
          output: undefined,
          previousOutput: undefined,
          inputs,
          config: node.config,
          functions: script.functions,
        },
        {
          mode: 'expression',
          signal: script.signal,
          timeoutMs: script.timeoutMs,
          memoryLimitMb: script.memoryLimitMb,
        },
      )
    } catch (error) {
      const code = (error as { code?: unknown }).code
      return {
        status: 'failed',
        message:
          typeof code === 'string' && code.startsWith('flow.script_')
            ? code
            : 'flow.script_evaluation_failed',
      }
    }
  } else {
    try {
      value = compileWorkflowExpression(expression)({
        iteration: 0,
        output: undefined,
        previousOutput: undefined,
        inputs,
        config: node.config,
      })
    } catch {
      return { status: 'failed', message: 'flow.condition_expression_invalid' }
    }
  }
  if (typeof value !== 'boolean') return { status: 'failed', message: 'flow.script_result_invalid' }
  return {
    status: 'success',
    branch: value ? 'true' : 'false',
    output: { condition: value },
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
  budget: WorkflowRunBudget,
): Promise<YdWorkflowNodeResult> {
  let attempts = 0
  for (;;) {
    attempts += 1
    try {
      consumeWorkflowAttempt(budget)
      const result = await executeNodeAttempt(executor, context, nodeSignal, policy.timeoutMs)
      // Budget exhaustion outranks success and retries. | 预算耗尽优先于成功与重试。
      if (budget.error) return { status: 'failed', message: budget.error }
      // Abort outranks retries. A failure that happened while aborting stays a failure.
      // 中止优先于重试。中止期间发生的失败保持为失败。
      if (nodeSignal.aborted) {
        return result.status === 'failed' ? result : { status: 'skipped' }
      }
      if (result.status === 'failed' && attempts <= policy.retries) continue
      return result
    } catch (error) {
      // Budget exhaustion is a run-level failure, not a cancellation. | 预算耗尽属于运行级失败，而非取消。
      if (budget.error) return { status: 'failed', message: budget.error }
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
  budget: WorkflowRunBudget,
  script: ScriptEvaluationContext,
): Promise<YdWorkflowNodeResult> {
  const started = Date.now()
  const maxIterations = readLoopIterations(context.node.config.maxIterations)
  const conditionState: LoopConditionState = {}
  let last: YdWorkflowNodeResult | undefined
  let previousOutput: unknown
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    if (nodeSignal.aborted) return { status: 'skipped', durationMs: Date.now() - started }
    const result = await invokeNodeWithPolicy(
      executor,
      { ...context, iteration, previousOutput },
      nodeSignal,
      policy,
      budget,
    )
    if (result.status === 'skipped') return { ...result, durationMs: Date.now() - started }
    if (result.status === 'failed') return { ...result, durationMs: Date.now() - started }
    last = result
    const priorOutput = previousOutput
    previousOutput = result.output
    const evaluation = await resolveLoopCondition(
      context.node,
      result,
      {
        iteration: iteration + 1,
        output: previousOutput,
        previousOutput: priorOutput,
        inputs: context.inputs,
        config: context.node.config,
      },
      conditionState,
      { ...script, signal: nodeSignal },
    )
    if ('error' in evaluation) {
      return {
        status: 'failed',
        message: evaluation.error,
        durationMs: Date.now() - started,
      }
    }
    if (!evaluation.next) break
  }
  return {
    ...(last ?? {}),
    status: 'success',
    durationMs: Date.now() - started,
  }
}

/**
 * Resolves the output ports activated by a successful node. Unknown ports fail the node
 * instead of silently succeeding; required-policy nodes must return a branch.
 * 解析成功节点激活的输出端口。未知端口使节点失败而非静默成功；required 策略节点必须返回分支。
 */
function resolveWorkflowBranches(
  branch: YdWorkflowNodeResult['branch'],
  outputPorts: readonly string[],
  policy: 'all' | 'required',
): { branches?: string[]; error?: 'flow.branch_required' | 'flow.branch_invalid' } {
  if (branch === undefined || branch === null) {
    return policy === 'required'
      ? { error: 'flow.branch_required' }
      : { branches: [...outputPorts] }
  }
  const requested = Array.isArray(branch) ? branch : [branch]
  if (requested.length === 0) return { error: 'flow.branch_invalid' }
  for (const port of requested) {
    if (!outputPorts.includes(port)) return { error: 'flow.branch_invalid' }
  }
  return { branches: requested }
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
  const inputs: Record<string, unknown> = Object.create(null) as Record<string, unknown>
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

/**
 * Abort-aware delay used by the built-in executor. Clearing the timer on abort prevents
 * stale timers from keeping the process or test runner alive.
 * 内置执行器使用的可中止等待。中止时清除定时器，避免残留计时器阻止进程或测试运行。
 */
function waitForWorkflowDelay(delayMs: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }
    const onAbort = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve(false)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve(true)
    }, delayMs)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function defaultExecutor(context: YdWorkflowExecutionContext): Promise<YdWorkflowNodeResult> {
  const configured = context.node.type === 'delay' ? Number(context.node.config.durationMs ?? 0) : 120
  // Built-in waits stay short and bounded even for imported configurations.
  // 即使来自导入配置，内置等待也保持短且受限。
  const delay = Number.isFinite(configured) ? Math.max(0, Math.min(configured, 10_000)) : 0
  const completed = await waitForWorkflowDelay(delay, context.signal)
  if (!completed || context.signal.aborted) return { status: 'skipped' }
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
 * - `branchPolicy: 'required'` nodes must return a known branch; unknown ports fail the node.
 * - `rootIds` limits execution to selected triggers; every other node still receives a result.
 * - Run duration and total attempt budgets abort the run once exhausted.
 *
 * 按拓扑序执行可达节点。分支端口控制下游边是否激活；没有激活入边的节点会被跳过。
 *
 * - 激活入边把上游输出注入 `inputs`，按目标端口键控。
 * - 节点配置 `timeout`（秒）与 `retries` 包裹每次执行器尝试；终态失败通过信号中止同批其他执行器。
 * - `loop` 最多重复执行器 `maxIterations` 次，遇到显式条件即停止。
 * - `parallel` 扇出到同层分支；汇合节点等待全部激活入边产出后才运行。并发仍受 `maxParallel` 限制。
 * - `branchPolicy: 'required'` 节点必须返回已知分支；未知端口会使节点失败。
 * - `rootIds` 限定运行选中的触发器；其余节点仍会得到结果。
 * - 运行时长与总尝试预算耗尽后会中止本次运行。
 */
export async function runWorkflowGraph(
  graph: YdWorkflowGraph,
  options: RunWorkflowOptions = {},
): Promise<YdWorkflowRunResult> {
  const startedAt = Date.now()
  // Host callbacks must never fail a node or reject the run. | 宿主回调绝不能使节点失败或拒绝运行。
  const emit = (event: YdWorkflowRunEvent): void => {
    try {
      options.onEvent?.(event)
    } catch {
      // Swallow host callback failures; the workflow keeps running. | 忽略宿主回调异常，工作流继续运行。
    }
  }
  const definitions = options.definitions ?? BUILTIN_WORKFLOW_NODES

  /** Fills every node without a result so UIs never leave nodes idle after a run. | 为没有结果的节点补上跳过状态，避免运行后 UI 仍显示空闲。 */
  const finalizeNodes = (nodes: Record<string, YdWorkflowNodeResult>): void => {
    for (const node of graph.nodes) {
      if (nodes[node.id] !== undefined) continue
      nodes[node.id] = { status: 'skipped' }
      emit({ type: 'node-skip', nodeId: node.id, status: 'skipped' })
    }
  }

  /** Terminal structural rejection: no executor runs and every node ends skipped. | 结构性拒绝：不执行任何执行器，所有节点标记跳过。 */
  const rejectRun = (message: string): YdWorkflowRunResult => {
    const nodes: Record<string, YdWorkflowNodeResult> = {}
    for (const node of graph.nodes) {
      if (nodes[node.id] === undefined) nodes[node.id] = { status: 'skipped' }
    }
    const result: YdWorkflowRunResult = {
      status: 'failed',
      nodes,
      startedAt,
      finishedAt: Date.now(),
      error: message,
    }
    emit({ type: 'error', message, result })
    // Every node is announced once, even when the graph contains duplicate ids.
    // 即使图中存在重复 ID，每个节点也只通知一次。
    for (const nodeId of Object.keys(nodes)) {
      emit({ type: 'node-skip', nodeId, status: 'skipped' })
    }
    // Every terminal path emits finish, including structural rejection. | 所有终止路径都发出 finish，结构拒绝也不例外。
    emit({ type: 'finish', result })
    return result
  }

  const issues = validateWorkflowGraph(graph, definitions)
  // Structural errors block execution, not only cycles. | 结构错误阻断执行，而不仅是环路。
  const blocking = issues.find((issue) => issue.severity === 'error')
  if (blocking) return rejectRun(blocking.messageKey)

  const roots = graph.nodes.filter((node) => node.type === 'start' || node.type === 'webhook')
  const allRootIds = new Set(roots.map((node) => node.id))
  let selectedRootIds = allRootIds
  if (options.rootIds !== undefined) {
    // A non-root or empty selection is a structural error before any executor runs.
    // 选择非根节点或空集合属于结构错误，执行器不得启动。
    if (
      options.rootIds.length === 0 ||
      options.rootIds.some((id) => !allRootIds.has(id))
    ) {
      return rejectRun('flow.root_invalid')
    }
    selectedRootIds = new Set(options.rootIds)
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
  // Null-prototype maps keep `__proto__`-like ids as data instead of mutating prototypes.
  // 空原型映射让 `__proto__` 类 ID 只作为数据，不会改写原型。
  const results: Record<string, YdWorkflowNodeResult> = Object.create(null) as Record<
    string,
    YdWorkflowNodeResult
  >
  const executor = options.executor ?? defaultExecutor
  const maxParallel = normalizeMaxParallel(options.maxParallel)
  // Trigger outputs activate only after the trigger succeeds and selects its branches;
  // a skipped trigger must never light up the whole downstream graph.
  // 触发器仅在成功并选择分支后激活输出；跳过的触发器不得点亮整条下游。
  emit({ type: 'start' })
  let failed = false
  let failureMessage: string | undefined
  // A failed node aborts the shared signal so concurrent executors in the same batch stop
  // promptly even when their promises ignore cancellation.
  // 失败节点会中止共享信号，使同批并发执行器即使忽略取消也能及时停止。
  const failureController = new AbortController()
  const runDurationMs = normalizeRunDuration(options.maxRunDurationMs)
  const budget: WorkflowRunBudget = {
    maxAttempts: normalizeTotalAttempts(options.maxTotalAttempts),
    deadline: startedAt + runDurationMs,
    controller: new AbortController(),
    attempts: 0,
  }
  // The run-level timer settles a hung executor even without a per-node timeout.
  // 运行级计时器即使没有节点超时配置，也能结束挂起的执行器。
  const budgetTimer = setTimeout(() => {
    if (budget.error) return
    budget.error = 'flow.run_timeout'
    budget.controller.abort()
  }, runDurationMs)

  const failRun = (message: string): void => {
    if (!failed) {
      failed = true
      failureMessage = message
    }
    failureController.abort()
  }
  const scriptContext: ScriptEvaluationContext = {
    runtime: options.scriptRuntime,
    functions: options.scriptFunctions ?? {},
    timeoutMs: normalizeScriptTimeout(options.scriptTimeoutMs),
    memoryLimitMb: normalizeScriptMemory(options.scriptMemoryLimitMb),
    signal: options.signal ?? new AbortController().signal,
  }

  const runNode = async (nodeId: string): Promise<void> => {
    const node = nodeMap.get(nodeId)
    if (!node || failed) return
    const incomingEdges = incoming.get(nodeId) ?? []
    const isRoot = node.type === 'start' || node.type === 'webhook'
    // Triggers that were not selected are skipped and activate nothing. | 未选中的触发器直接跳过，不激活任何连线。
    if (isRoot && !selectedRootIds.has(nodeId)) {
      results[nodeId] = { status: 'skipped' }
      emit({ type: 'node-skip', nodeId, status: 'skipped' })
      return
    }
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
    if (budget.controller.signal.aborted) nodeController.abort()
    else budget.controller.signal.addEventListener('abort', abortNode, { once: true })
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
      const conditionMode = node.type === 'condition' ? readConditionNodeMode(node.config.mode) : 'executor'
      const script = { ...scriptContext, signal: nodeController.signal }
      const output =
        node.type === 'loop'
          ? await invokeLoopNode(executor, context, nodeController.signal, policy, budget, script)
          : conditionMode !== 'executor'
            ? await evaluateConditionNode(node, conditionMode, inputs, script)
            : await invokeNodeWithPolicy(executor, context, nodeController.signal, policy, budget)
      let status = output.status ?? 'success'
      let message = output.message
      let branches: string[] | undefined
      if (status === 'success') {
        const definition = getWorkflowNodeDefinition(node.type, definitions)
        const outputPorts = definition?.outputs.map((port) => port.id) ?? ['out']
        const resolution = resolveWorkflowBranches(
          output.branch,
          outputPorts,
          definition?.branchPolicy ?? 'all',
        )
        if (resolution.error) {
          // Invalid or missing branches must fail the node, never silently succeed.
          // 分支缺失或非法必须使节点失败，绝不能静默成功。
          status = 'failed'
          message = resolution.error
        } else {
          branches = resolution.branches
        }
      }
      results[nodeId] = {
        ...output,
        status,
        ...(message !== undefined ? { message } : {}),
        durationMs: output.durationMs ?? Date.now() - started,
      }
      emit({ type: 'node-finish', nodeId, status, message })
      if (status === 'failed') {
        const failure = message ?? 'workflow_failed'
        failRun(failure)
        // Surface runtime failures explicitly; finish still closes the run. | 显式上报运行时失败；finish 仍负责收尾。
        emit({ type: 'error', nodeId, message: failure })
        return
      }
      if (status === 'success') {
        for (const edge of outgoing.get(nodeId) ?? []) {
          if (branches?.includes(edge.sourcePort)) activeEdges.add(edge.id)
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      results[nodeId] = { status: 'failed', message }
      failRun(message)
      emit({ type: 'node-finish', nodeId, status: 'failed', message })
      emit({ type: 'error', nodeId, message })
    } finally {
      options.signal?.removeEventListener('abort', abortNode)
      failureController.signal.removeEventListener('abort', abortNode)
      budget.controller.signal.removeEventListener('abort', abortNode)
    }
  }

  try {
    for (const level of levels) {
      if (failed || options.signal?.aborted) break
      for (let index = 0; index < level.length; index += maxParallel) {
        const batch = level.slice(index, index + maxParallel)
        await Promise.all(batch.map(runNode))
        if (failed) break
      }
    }
  } finally {
    clearTimeout(budgetTimer)
  }

  if (!failed && budget.error) {
    // Exhaustion can fire between batches; report it before finishing. | 预算可能在批次之间耗尽；收尾前显式上报。
    failed = true
    failureMessage = budget.error
    emit({ type: 'error', message: budget.error })
  }
  finalizeNodes(results)
  const cancelled = Boolean(options.signal?.aborted)
  const result: YdWorkflowRunResult = {
    // A failure is terminal even when the caller aborts afterwards. | 已失败后再中止不得覆盖为取消。
    status: failed ? 'failed' : cancelled ? 'cancelled' : 'success',
    nodes: results,
    startedAt,
    finishedAt: Date.now(),
    ...(failed ? { error: failureMessage ?? 'workflow_failed' } : {}),
  }
  emit({ type: 'finish', result })
  return result
}