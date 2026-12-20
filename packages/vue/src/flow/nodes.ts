/*
 * BaklavaJS node construction and graph/model conversion for the workflow designer.
 * 工作流设计器的 BaklavaJS 节点构建与图/模型转换。
 */
import { Node, NodeInterface } from 'baklavajs/dist/esm/index.js'
import type {
  AbstractNode,
  AbstractNodeConstructor,
  Connection,
  Editor,
  IBaklavaViewModel,
  INodeState,
} from 'baklavajs'
import {
  getWorkflowNodeDefinition,
  validateWorkflowGraph,
  type YdWorkflowArrowMode,
  type YdWorkflowGraph,
  type YdWorkflowIssue,
  type YdWorkflowNode,
  type YdWorkflowNodeDefinition,
  type YdWorkflowNodeStatus,
} from '@yd-uikit/headless'

export type WorkflowNodeInstance = AbstractNode & {
  type: string
  config: Record<string, unknown>
  position: { x: number; y: number }
  status: YdWorkflowNodeStatus
  message?: string
  durationMs?: number
  // Baklava stores a per-node resize width; rendering uses it to anchor chrome.
  // Baklava 为每个节点保存缩放宽度；渲染用它锚定附属控件。
  width?: number
}

export type WorkflowConnection = Connection & {
  arrow?: YdWorkflowArrowMode
  animated?: boolean
}

const constructorCache = new Map<string, AbstractNodeConstructor>()
// Flat node configs are replaced immutably on edit, so their serialized form can be reused by reference.
// Nested values may be shared with a caller-provided model, so they are serialized on every read.
// 扁平节点配置在编辑时按不可变方式替换，因此可按引用复用其序列化结果。
// 嵌套值可能与调用方模型共享，因此每次读取都重新序列化。
const configJsonCache = new WeakMap<object, string | null>()

/**
 * Serializes JSON-like data without throwing on cycles, BigInt or hostile toJSON values.
 * Cycles are replaced with a stable marker so the result stays valid JSON for downstream parsing.
 * 序列化类 JSON 数据，循环引用、BigInt 或恶意 toJSON 均不抛出。
 * 循环引用替换为稳定标记，保证结果仍是可被下游解析的合法 JSON。
 */
export function safeJsonStringify(value: unknown, fallback = '{}'): string {
  try {
    const seen = new WeakSet<object>()
    const json = JSON.stringify(value, (_key, item: unknown) => {
      // BigInt cannot be JSON-encoded; a stable marker preserves the rest of the payload.
      // BigInt 无法 JSON 编码；稳定标记可保留其余负载。
      if (typeof item === 'bigint') return `bigint:${item.toString()}`
      if (item !== null && typeof item === 'object') {
        if (seen.has(item)) return '[Circular]'
        seen.add(item)
      }
      return item
    })
    return json ?? fallback
  } catch {
    return fallback
  }
}

function configJson(config: Record<string, unknown>): string {
  const cached = configJsonCache.get(config)
  if (cached !== undefined) {
    if (cached !== null) return cached
    return safeJsonStringify(config)
  }
  const flat = Object.values(config).every(
    (value) => value === null || typeof value !== 'object',
  )
  const json = safeJsonStringify(config)
  configJsonCache.set(config, flat ? json : null)
  return json
}

/** Keys that must never become own clone properties. | 绝不可成为克隆自有属性的键。 */
const UNSAFE_CONFIG_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Defines a cloned config key as an own data property without invoking the legacy
 * `__proto__` setter, so untrusted keys cannot reassign the clone's prototype.
 * 将克隆配置键定义为自有数据属性，不触发遗留的 `__proto__` setter，
 * 使不可信键无法改写克隆对象的原型。
 */
function defineConfigKey(target: Record<string, unknown>, key: string, value: unknown): void {
  if (UNSAFE_CONFIG_KEYS.has(key)) return
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  })
}

/**
 * Clones JSON-like configuration values so defaults and incoming configs never share references.
 * A WeakMap tracks visited objects so hostile cyclic configs are cloned instead of overflowing.
 * 克隆类 JSON 配置值，确保默认值与传入配置不会共享对象引用。
 * 使用 WeakMap 记录已访问对象，使恶意循环配置可被克隆而不是栈溢出。
 */
function cloneConfigValue<T>(value: T, seen: WeakMap<object, unknown> = new WeakMap()): T {
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return seen.get(value) as T
  if (Array.isArray(value)) {
    const result: unknown[] = []
    seen.set(value, result)
    for (const item of value) result.push(cloneConfigValue(item, seen))
    return result as unknown as T
  }
  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  seen.set(value, result)
  for (const [key, item] of Object.entries(source)) {
    defineConfigKey(result, key, cloneConfigValue(item, seen))
  }
  return result as T
}

function cloneConfig(
  config: Record<string, unknown>,
  seen: WeakMap<object, unknown> = new WeakMap(),
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  seen.set(config, result)
  for (const [key, value] of Object.entries(config)) {
    defineConfigKey(result, key, cloneConfigValue(value, seen))
  }
  return result
}

/** Clones a caller config while preserving nested cycles. | 克隆调用方配置并保留嵌套循环引用。 */
export function cloneWorkflowConfig(config: Record<string, unknown>): Record<string, unknown> {
  return cloneConfig(config)
}

function defaultsFor(definition: YdWorkflowNodeDefinition): Record<string, unknown> {
  const config: Record<string, unknown> = {}
  for (const field of definition.config) {
    if (field.defaultValue !== undefined) config[field.key] = cloneConfigValue(field.defaultValue)
  }
  return config
}

/**
 * Content fingerprint so changed definitions never reuse a constructor with stale ports.
 * 内容指纹，确保定义变化后不会复用带旧端口的构造器。
 */
function definitionFingerprint(definition: YdWorkflowNodeDefinition): string {
  return safeJsonStringify(
    {
      type: definition.type,
      inputs: definition.inputs.map((port) => [
        port.id,
        port.dataType ?? '',
        port.required ?? false,
        port.multiple ?? false,
      ]),
      outputs: definition.outputs.map((port) => [
        port.id,
        port.dataType ?? '',
        port.required ?? false,
        port.multiple ?? false,
      ]),
      config: definition.config.map((field) => [
        field.key,
        field.type,
        field.required ?? false,
        field.min ?? null,
        field.max ?? null,
        // Distinguish a missing default from an explicit null default. | 区分缺省默认值与显式 null 默认值。
        field.defaultValue === undefined ? '\u0000undefined' : field.defaultValue,
      ]),
    },
    // Stable fallback keeps constructors distinct per type and port/config shape.
    // 稳定回退按类型与端口/配置形状保持构造器可区分。
    `${definition.type}:${definition.inputs.length}:${definition.outputs.length}:${definition.config.length}`,
  )
}

function buildConstructor(definition: YdWorkflowNodeDefinition): AbstractNodeConstructor {
  return class WorkflowDesignerNode extends Node<Record<string, unknown>, Record<string, unknown>> {
    override readonly type: string = definition.type
    inputs: Record<string, NodeInterface<unknown>> = {}
    outputs: Record<string, NodeInterface<unknown>> = {}
    config: Record<string, unknown> = defaultsFor(definition)
    override position = { x: 0, y: 0 }
    status: YdWorkflowNodeStatus = 'idle'
    message?: string

    constructor() {
      super()
      this.title = definition.type
      for (const port of definition.inputs) {
        this.addInput(port.id, new NodeInterface<unknown>(port.id, null).setPort(true))
      }
      for (const port of definition.outputs) {
        this.addOutput(port.id, new NodeInterface<unknown>(port.id, null).setPort(true))
      }
    }

    override save(): INodeState<Record<string, unknown>, Record<string, unknown>> {
      type PersistedState = INodeState<Record<string, unknown>, Record<string, unknown>> & {
        config: Record<string, unknown>
        position: { x: number; y: number }
      }
      const state = super.save() as PersistedState
      const result: PersistedState = {
        ...state,
        config: JSON.parse(configJson(this.config)) as Record<string, unknown>,
        position: { x: this.position.x, y: this.position.y },
      }
      return result
    }

    override load(state: INodeState<Record<string, unknown>, Record<string, unknown>>): void {
      super.load(state)
      const persisted = state as INodeState<Record<string, unknown>, Record<string, unknown>> & {
        config?: Record<string, unknown>
        position?: { x: number; y: number }
      }
      this.config = {
        ...defaultsFor(definition),
        ...(persisted.config ?? {}),
      }
      if (
        persisted.position &&
        typeof persisted.position.x === 'number' &&
        typeof persisted.position.y === 'number'
      ) {
        this.position = { x: persisted.position.x, y: persisted.position.y }
      }
    }
  }
}

export function getWorkflowNodeConstructor(
  definition: YdWorkflowNodeDefinition,
): AbstractNodeConstructor {
  const key = definitionFingerprint(definition)
  const cached = constructorCache.get(key)
  if (cached) return cached
  const constructor = buildConstructor(definition)
  constructorCache.set(key, constructor)
  return constructor
}

export function registerWorkflowNodeTypes(
  editor: Editor,
  definitions: readonly YdWorkflowNodeDefinition[],
): void {
  for (const definition of definitions) {
    const Constructor = getWorkflowNodeConstructor(definition)
    // Re-register only when the constructor content changed; existing nodes stay intact.
    // 仅当构造器内容变化时重新注册；已有节点不受影响。
    if (editor.nodeTypes.get(definition.type)?.type === Constructor) continue
    editor.registerNodeType(Constructor, {
      title: definition.type,
      category: definition.category,
    })
  }
}

export function createWorkflowNodeInstance(
  definition: YdWorkflowNodeDefinition,
  title: string,
  position: { x: number; y: number },
  config: Record<string, unknown> = {},
): WorkflowNodeInstance {
  const Constructor = getWorkflowNodeConstructor(definition)
  const node = new Constructor() as WorkflowNodeInstance
  node.title = title
  node.position = { ...position }
  node.config = { ...defaultsFor(definition), ...cloneConfig(config) }
  node.status = 'idle'
  return node
}

function portName(
  node: AbstractNode,
  direction: 'inputs' | 'outputs',
  interfaceId: string,
): string {
  for (const [name, intf] of Object.entries(node[direction])) {
    if (intf.id === interfaceId) return name
  }
  return ''
}

function asWorkflowNode(node: AbstractNode): WorkflowNodeInstance | null {
  const candidate = node as Partial<WorkflowNodeInstance>
  if (typeof candidate.type !== 'string' || !candidate.position) return null
  return node as WorkflowNodeInstance
}

/** Projects a live Baklava node into a plain, caller-safe workflow node. | 将实时 Baklava 节点投影为调用方安全的纯工作流节点。 */
export function workflowNodeSnapshot(node: WorkflowNodeInstance): YdWorkflowNode {
  return {
    id: node.id,
    type: node.type,
    title: node.title,
    position: { x: node.position.x, y: node.position.y },
    config: JSON.parse(configJson(node.config ?? {})) as Record<string, unknown>,
    status: node.status ?? 'idle',
    ...(node.message ? { message: node.message } : {}),
    ...(typeof node.durationMs === 'number' ? { durationMs: node.durationMs } : {}),
  }
}

/** Projects the live Baklava graph into the stable workflow model. | 将实时 Baklava 图投影为稳定的工作流模型。 */
export function graphToWorkflow(viewModel: IBaklavaViewModel): YdWorkflowGraph {
  const graph = viewModel.displayedGraph
  const nodes: YdWorkflowNode[] = []
  for (const raw of graph.nodes) {
    const node = asWorkflowNode(raw)
    if (!node) continue
    nodes.push(workflowNodeSnapshot(node))
  }
  const edges = graph.connections.map((connection) => {
    // Resolve by interface identity: node ids can be replaced after construction.
    // 通过接口对象身份解析：节点 ID 可能在构造后被替换。
    const source =
      graph.nodes.find((node) => Object.values(node.outputs).includes(connection.from)) ??
      graph.findNodeById(connection.from.nodeId)
    const target =
      graph.nodes.find((node) => Object.values(node.inputs).includes(connection.to)) ??
      graph.findNodeById(connection.to.nodeId)
    const typed = connection as WorkflowConnection
    return {
      id: connection.id,
      source: source?.id ?? connection.from.nodeId,
      sourcePort: source
        ? portName(source, 'outputs', connection.from.id) || connection.from.name
        : connection.from.name,
      target: target?.id ?? connection.to.nodeId,
      targetPort: target
        ? portName(target, 'inputs', connection.to.id) || connection.to.name
        : connection.to.name,
      arrow: typed.arrow ?? 'end',
      animated: typed.animated ?? false,
    }
  })
  const extras = graphExtras(graph)
  return {
    version: 1,
    id: extras.ydModelId ?? graph.id ?? 'workflow',
    name: extras.ydModelName ?? '',
    nodes,
    edges,
    ...(extras.ydMetadata ? { metadata: extras.ydMetadata } : {}),
  }
}

export interface ApplyWorkflowResult {
  warnings: string[]
  added: number
  connected: number
}

/**
 * Model fields that Baklava's Graph does not own. Stored on the live graph so the designer
 * and the public graph projection keep id/name/metadata across commits and exports.
 * Baklava 图不承载的模型字段；挂在实时图上，使设计器与公共投影在提交/导出后保留 id/name/metadata。
 */
interface WorkflowGraphExtras {
  ydModelId?: string
  ydModelName?: string
  ydMetadata?: Record<string, unknown>
}

function graphExtras(graph: object): WorkflowGraphExtras {
  return graph as WorkflowGraphExtras
}

/**
 * Replaces the live graph with a workflow model. Unknown node types and dangling or invalid
 * connections are skipped and reported instead of throwing.
 * 用工作流模型替换实时图。未知节点类型与悬空或非法连线会被跳过并报告，而不是抛出异常。
 */
export function applyWorkflowToBaklava(
  viewModel: IBaklavaViewModel,
  model: YdWorkflowGraph,
  definitions: readonly YdWorkflowNodeDefinition[],
  titleFor: (definition: YdWorkflowNodeDefinition) => string,
): ApplyWorkflowResult {
  const warnings: string[] = []
  const graph = viewModel.displayedGraph
  const extras = graphExtras(graph)
  extras.ydModelId = model.id
  extras.ydModelName = model.name
  // Hostile or cyclic metadata must not break loading; the stable fallback is an empty record.
  // 恶意或循环元数据不得中断加载；稳定回退为空记录。
  extras.ydMetadata = model.metadata
    ? (JSON.parse(safeJsonStringify(model.metadata)) as Record<string, unknown>)
    : undefined
  for (const node of [...graph.nodes]) graph.removeNode(node)
  const instances = new Map<string, WorkflowNodeInstance>()
  for (const source of model.nodes) {
    // Fall back to built-in definitions so a custom-only catalogue never loses start/end.
    // 回退到内置定义，避免只传自定义目录时丢失 start/end。
    const definition = getWorkflowNodeDefinition(source.type, definitions)
    if (!definition) {
      warnings.push(`unsupported_node:${source.type}`)
      continue
    }
    // Empty titles and untouched label keys are localised; explicit user titles are preserved.
    // 空标题与未修改的 labelKey 使用本地化标题；用户显式标题保持不变。
    const title =
      source.title && source.title !== definition.labelKey ? source.title : titleFor(definition)
    const instance = createWorkflowNodeInstance(definition, title, source.position, source.config)
    instance.id = source.id
    instance.status = 'idle'
    for (const intf of [...Object.values(instance.inputs), ...Object.values(instance.outputs)]) {
      intf.nodeId = source.id
    }
    if (!graph.addNode(instance)) {
      warnings.push(`add_node_failed:${source.id}`)
      continue
    }
    instances.set(source.id, instance)
  }
  let connected = 0
  for (const edge of model.edges) {
    const source = instances.get(edge.source)
    const target = instances.get(edge.target)
    if (!source || !target) {
      warnings.push(`dangling_edge:${edge.id}`)
      continue
    }
    const from = source.outputs[edge.sourcePort]
    const to = target.inputs[edge.targetPort]
    if (!from || !to) {
      warnings.push(`unknown_port:${edge.id}`)
      continue
    }
    const connection = graph.addConnection(from, to)
    if (!connection) {
      warnings.push(`connection_rejected:${edge.id}`)
      continue
    }
    connection.id = edge.id
    const typedConnection = connection as WorkflowConnection
    typedConnection.arrow = edge.arrow ?? 'end'
    typedConnection.animated = edge.animated ?? false
    connected += 1
  }
  return { warnings, added: instances.size, connected }
}

function workflowIssueSignature(issue: YdWorkflowIssue): string {
  return [
    issue.code,
    issue.nodeId ?? '',
    issue.edgeId ?? '',
    safeJsonStringify(issue.params ?? {}),
  ].join('|')
}

/**
 * Finds validation errors introduced by one connection. The graph without that edge is the
 * baseline, so pre-existing errors do not reject an otherwise harmless new connection.
 * 找出某条连线引入的校验错误。以移除该边后的图作为基线，避免已有错误误伤无害的新连线。
 */
export function findIntroducedConnectionIssues(
  graph: YdWorkflowGraph,
  connectionId: string,
  definitions: readonly YdWorkflowNodeDefinition[],
): YdWorkflowIssue[] {
  if (!graph.edges.some((edge) => edge.id === connectionId)) return []
  const baseline = new Set(
    validateWorkflowGraph(
      { ...graph, edges: graph.edges.filter((edge) => edge.id !== connectionId) },
      definitions,
    )
      .filter((issue) => issue.severity === 'error')
      .map(workflowIssueSignature),
  )
  return validateWorkflowGraph(graph, definitions).filter(
    (issue) => issue.severity === 'error' && !baseline.has(workflowIssueSignature(issue)),
  )
}

/**
 * Validates a newly established live connection with the single shared graph validator and
 * rolls it back when it introduces self-loop, cycle, cardinality or port-type errors. The caller
 * surfaces the returned issues as a visible warning; invalid edges never remain in the graph.
 * 用唯一的共享图校验器校验刚建立的实时连线；若引入自环、环路、基数或端口类型错误则回滚。
 * 调用方须将返回问题呈现为可见警告；非法边绝不留在图中。
 */
export function checkWorkflowConnection(
  viewModel: IBaklavaViewModel,
  connectionId: string,
  definitions: readonly YdWorkflowNodeDefinition[],
): YdWorkflowIssue[] {
  const graph = viewModel.displayedGraph
  const issues = findIntroducedConnectionIssues(graphToWorkflow(viewModel), connectionId, definitions)
  if (issues.length > 0) {
    const connection = graph.connections.find((item) => item.id === connectionId)
    if (connection) graph.removeConnection(connection)
  }
  return issues
}

export function selectedWorkflowNode(viewModel: IBaklavaViewModel): WorkflowNodeInstance | null {
  const graph = viewModel.displayedGraph
  const node = graph.selectedNodes[0]
  // Removal and undo can leave the selection array pointing at a detached node.
  // 删除与撤销可能让选中数组仍指向已移除节点，此时视为未选中。
  if (!node || !graph.nodes.includes(node)) return null
  return asWorkflowNode(node)
}