/*
 * Native React workflow designer: palette, drag canvas, inspector, validation,
 * execution and JSON import/export on the shared headless workflow model.
 * 原生 React 工作流设计器：在共享无头工作流模型上提供节点面板、拖拽画布、
 * 属性检查、校验、执行与 JSON 导入导出。
 */
import {
  autoLayoutWorkflow,
  BUILTIN_WORKFLOW_NODES,
  createEmptyWorkflowGraph,
  createWorkflowDiagnostics,
  createWorkflowEdge,
  createWorkflowNode,
  downloadText,
  filterWorkflowDiagnostics,
  hasWorkflowErrors,
  isTypingTarget,
  normalizeWorkflowGraph,
  runWorkflowGraph,
  serializeWorkflowGraph,
  topologicalLevels,
  validateWorkflowGraph,
  type WorkflowScriptFunction,
  type WorkflowScriptRuntime,
  type YdWorkflowArrowMode,
  type YdWorkflowCategory,
  type YdWorkflowConfigField,
  type YdWorkflowDiagnosticFilter,
  type YdWorkflowEdge,
  type YdWorkflowExecutor,
  type YdWorkflowGraph,
  type YdWorkflowIssue,
  type YdWorkflowLoadDiagnostic,
  type YdWorkflowNode,
  type YdWorkflowNodeDefinition,
  type YdWorkflowNodeStatus,
  type YdWorkflowRunEvent,
  type YdWorkflowRunResult,
  type YdWorkflowValidationDiagnostic,
} from '@yd-uikit/headless'
import {
  forwardRef,
  Fragment,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ForwardedRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { YdIcon } from './icon'
import { YdConfirmDialog } from './overlays'
import { YdBadge, YdButton, YdInput, YdSelect, YdSpinner, YdSwitch, YdTextarea } from './primitives'
import { useYdI18n } from './provider'
import { applyYdStyle, useYdDomStyle } from './style'

// Re-export the opt-in script runtime contract and diagnostic helpers for flow-entry hosts.
// 为导入 flow 入口的宿主重新导出可选脚本运行时契约与诊断辅助函数。
export { createWorkflowDiagnostics, filterWorkflowDiagnostics } from '@yd-uikit/headless'
export type {
  WorkflowScriptAudit,
  WorkflowScriptAuditIssue,
  WorkflowScriptEvaluateOptions,
  WorkflowScriptFunction,
  WorkflowScriptMode,
  WorkflowScriptRuntime,
  WorkflowScriptScope,
  YdWorkflowDiagnostic,
  YdWorkflowDiagnosticFilter,
  YdWorkflowLoadDiagnostic,
  YdWorkflowValidationDiagnostic,
} from '@yd-uikit/headless'

const NODE_WIDTH = 240
const NODE_HEADER_HEIGHT = 36
const NODE_BODY_HEIGHT = 60
const NODE_HEIGHT = NODE_HEADER_HEIGHT + NODE_BODY_HEIGHT
// 5 MiB keeps imports well inside the 500-node / 2000-edge graph limits.
// 5 MiB 上限使导入远低于 500 节点 / 2000 边限制。
const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_LOG_ENTRIES = 200
const NODE_DRAG_DATA = 'application/x-yd-workflow-node'
// Viewport limits mirror the Baklava-based Vue designer. | 视口限制与基于 Baklava 的 Vue 设计器保持一致。
const MIN_ZOOM = 0.25
const MAX_ZOOM = 2
const ZOOM_STEP = 1.2
const FIT_PADDING = 80
// Undo history is bounded so long editing sessions stay predictable. | 撤销历史有上限，长时间编辑保持可预期。
const HISTORY_LIMIT = 50
const HISTORY_COALESCE_MS = 800
const MINIMAP_WIDTH = 168
const MINIMAP_HEIGHT = 112
const MINIMAP_PADDING = 10
// Server rendering and early test frames have no measurable canvas. | 服务端渲染与早期测试帧无法测量画布。
const FALLBACK_CANVAS_WIDTH = 800
const FALLBACK_CANVAS_HEIGHT = 600
// Positions from external graphs are clamped to a finite designer range. | 外部图的节点坐标被限制在有限的设计器范围内。
const MAX_NODE_COORDINATE = 1e6

const CATEGORY_LABEL_KEYS: Record<YdWorkflowCategory, string> = {
  trigger: 'flow.category_trigger',
  action: 'flow.category_action',
  logic: 'flow.category_logic',
  ai: 'flow.category_ai',
  human: 'flow.category_human',
  io: 'flow.category_io',
  custom: 'flow.custom',
}

const STATUS_TONES: Record<YdWorkflowNodeStatus, 'neutral' | 'primary' | 'success' | 'danger'> = {
  idle: 'neutral',
  running: 'primary',
  success: 'success',
  failed: 'danger',
  skipped: 'neutral',
}

const ARROW_VALUES: YdWorkflowArrowMode[] = ['none', 'end', 'both']

interface WorkflowLogEntry {
  level: 'info' | 'warn' | 'error'
  message: string
}

type FocusedItem = { kind: 'node'; id: string } | { kind: 'edge'; id: string }

interface PendingConnection {
  source: string
  sourcePort: string
}

interface MenuAnchor {
  x: number
  y: number
}

interface DragState {
  nodeId: string
  pointerId: number
  startClientX: number
  startClientY: number
  originX: number
  originY: number
  moved: boolean
  originGraph: YdWorkflowGraph
  captureTarget: HTMLElement
}

interface ViewportState {
  scale: number
  x: number
  y: number
}

/**
 * Canvas viewport in screen pixels: `x`/`y` translate the graph and `scale` zooms it.
 * 画布视口（屏幕像素）：`x`/`y` 平移图，`scale` 缩放图。
 */
export interface YdWorkflowViewport {
  scale: number
  x: number
  y: number
}

/** Imperative canvas controls exposed through `ref`. | 通过 `ref` 暴露的命令式画布控制。 */
export interface YdWorkflowDesignerHandle {
  getViewport(): YdWorkflowViewport
  setViewport(viewport: YdWorkflowViewport): void
  fitView(): void
  zoomIn(): void
  zoomOut(): void
  resetZoom(): void
  centerOn(x: number, y: number): void
}

interface CanvasSize {
  width: number
  height: number
}

interface PanState {
  pointerId: number
  startClientX: number
  startClientY: number
  originX: number
  originY: number
  moved: boolean
  captureTarget: HTMLElement
}

interface MinimapGeometry {
  minX: number
  minY: number
  scale: number
  offsetX: number
  offsetY: number
  viewX: number
  viewY: number
  viewWidth: number
  viewHeight: number
}

function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale))
}

/** Coerces one node coordinate to a finite value inside the designer range. | 将单个节点坐标收敛为设计器范围内的有限值。 */
function sanitizeCoordinate(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(MAX_NODE_COORDINATE, Math.max(-MAX_NODE_COORDINATE, value))
}

/** Sanitizes node coordinates for rendering, fitting, dragging and minimap math. | 为渲染、适配、拖拽与迷你地图计算清洗节点坐标。 */
function sanitizePosition(position: { x: number; y: number }): { x: number; y: number } {
  return { x: sanitizeCoordinate(position.x), y: sanitizeCoordinate(position.y) }
}

/** Captures the pointer when the environment implements pointer capture. | 环境实现指针捕获时捕获指针。 */
function capturePointer(target: Element, pointerId: number): void {
  if (typeof target.setPointerCapture !== 'function') return
  try {
    target.setPointerCapture(pointerId)
  } catch {
    // Synthetic pointer ids may not be capturable. | 合成指针 ID 可能无法捕获。
  }
}

/** Releases pointer capture when supported; a pointerup may have released it already. | 支持时释放指针捕获；pointerup 可能已经释放。 */
function releasePointerCapture(target: Element | null, pointerId: number): void {
  if (!target || typeof target.releasePointerCapture !== 'function') return
  try {
    target.releasePointerCapture(pointerId)
  } catch {
    // Releasing an uncaptured pointer is safe to ignore. | 释放未捕获的指针可安全忽略。
  }
}

/** Sanitizes host-provided viewport values so NaN/Infinity never reach the DOM. | 清洗宿主视口值，NaN/Infinity 不会进入 DOM。 */
function sanitizeViewport(
  viewport: Partial<YdWorkflowViewport> | null | undefined,
  fallback: ViewportState = { scale: 1, x: 0, y: 0 },
): ViewportState {
  const scale =
    typeof viewport?.scale === 'number' && Number.isFinite(viewport.scale)
      ? clampZoom(viewport.scale)
      : fallback.scale
  const x =
    typeof viewport?.x === 'number' && Number.isFinite(viewport.x) ? viewport.x : fallback.x
  const y =
    typeof viewport?.y === 'number' && Number.isFinite(viewport.y) ? viewport.y : fallback.y
  return { scale, x, y }
}

function sameViewport(left: ViewportState, right: ViewportState): boolean {
  return (
    Math.abs(left.scale - right.scale) < 0.0001 &&
    Math.abs(left.x - right.x) < 0.0001 &&
    Math.abs(left.y - right.y) < 0.0001
  )
}

/**
 * Reports JavaScript condition/loop nodes that need a host script runtime.
 * The warning never blocks execution; the run fails the node with `flow.script_runtime_missing`.
 * 报告需要宿主脚本运行时的 JavaScript 条件/循环节点。
 * 该警告不阻断执行；运行时会以 `flow.script_runtime_missing` 使节点失败。
 */
function scriptRuntimeIssues(
  current: YdWorkflowGraph,
  hasRuntime: boolean,
): YdWorkflowIssue[] {
  if (hasRuntime) return []
  const found: YdWorkflowIssue[] = []
  for (const node of current.nodes) {
    const usesJavascript =
      node.type === 'loop'
        ? node.config?.conditionMode === 'javascript'
        : node.type === 'condition' && node.config?.mode === 'javascript'
    if (!usesJavascript) continue
    found.push({
      severity: 'warning',
      code: 'script_runtime_missing',
      messageKey: 'flow.script_runtime_missing',
      nodeId: node.id,
    })
  }
  return found
}

export interface YdWorkflowDesignerProps {
  /** Controlled graph; internal edits still emit through `onChange`. | 受控图；内部编辑仍通过 `onChange` 上报。 */
  value?: YdWorkflowGraph
  onChange?: (graph: YdWorkflowGraph) => void
  definitions?: YdWorkflowNodeDefinition[]
  executor?: YdWorkflowExecutor
  /** Opt-in sandbox runtime for `javascript` condition/loop modes. | 可选的 `javascript` 条件/循环沙箱运行时。 */
  scriptRuntime?: WorkflowScriptRuntime
  /** Explicit synchronous host functions exposed to scripts. | 暴露给脚本的显式同步宿主函数。 */
  scriptFunctions?: Record<string, WorkflowScriptFunction>
  /** Per-evaluation time cap in milliseconds. | 单次脚本求值时间上限（毫秒）。 */
  scriptTimeoutMs?: number
  /** Per-evaluation memory cap in MiB. | 单次脚本求值内存上限（MiB）。 */
  scriptMemoryLimitMb?: number
  readonly?: boolean
  height?: string
  showPalette?: boolean
  showInspector?: boolean
  showMinimap?: boolean
  /** Controlled canvas viewport; use with `onViewportChange` to persist it. | 受控画布视口；配合 `onViewportChange` 可持久化。 */
  viewport?: YdWorkflowViewport
  /** Initial viewport for uncontrolled usage. | 非受控模式的初始视口。 */
  defaultViewport?: YdWorkflowViewport
  /** Fires whenever panning, zooming, fitting or minimap navigation changes the viewport. | 平移、缩放、适应或迷你地图导航改变视口时触发。 */
  onViewportChange?: (viewport: YdWorkflowViewport) => void
  /**
   * Presentation-only filter for validation issues and load warnings. Return `false` to hide
   * a diagnostic from the panel and counts; run-blocking validation still uses every issue.
   * 仅用于展示的校验问题/加载警告过滤器。返回 `false` 时从面板与计数隐藏该诊断；
   * 运行阻断校验仍使用全部问题。
   */
  diagnosticFilter?: YdWorkflowDiagnosticFilter
  /** Receives localized, non-blocking warnings collected while importing a graph. | 接收导入图时收集的本地化非阻断警告。 */
  onImportWarning?: (warnings: string[]) => void
  /**
   * Fires with the structural issues found by the explicit Validate action, by the run
   * pre-check, and when validation is surfaced after a successful import.
   * 显式“校验”操作、运行前检查以及成功导入后展示校验结果时，携带结构性 issues 触发。
   */
  onValidate?: (issues: YdWorkflowIssue[]) => void
  /**
   * Fires when the selected node changes. Selecting an edge or clearing the selection
   * reports `null`; re-selecting the same node does not fire again. Selection is not
   * reported on mount.
   * 选中节点变化时触发。选中连线或清空选中上报 `null`；重复选中同一节点不再触发。
   * 挂载时不上报选中。
   */
  onNodeSelect?: (node: YdWorkflowNode | null) => void
  /** Fires after validation passes and immediately before the executor starts. | 校验通过且执行器启动前触发。 */
  onRunStart?: (graph: YdWorkflowGraph) => void
  /**
   * Fires once per run with the final result, including the cancelled result synthesized
   * by Stop or by switching to read-only. Cancellations caused by graph replacement,
   * import, unmount or editing do not fire because those runs are superseded.
   * 每次运行结束时带最终结果触发一次，包括“停止”或切换只读时合成的取消结果。
   * 图替换、导入、卸载或编辑导致的取消不会触发，因为这些运行已被取代。
   */
  onRun?: (result: YdWorkflowRunResult) => void
  /**
   * Fires with a localized message when an import fails: oversized file, invalid JSON
   * or normalized graph errors. Non-blocking import warnings never trigger it.
   * 导入失败时以本地化消息触发：文件超限、JSON 无效或归一化图错误。
   * 非阻断的导入警告绝不会触发。
   */
  onImportError?: (message: string) => void
  /**
   * Optional checkpoint fired when the user exports JSON. Exporting stays fully
   * functional whether or not this callback is provided.
   * 用户导出 JSON 时触发的可选检查点。无论是否提供该回调，导出功能都完整可用。
   */
  onSave?: (graph: YdWorkflowGraph) => void
  ariaLabel?: string
}

/** Optional load warnings exposed by newer headless normalizers. | 较新无头归一化器可选的加载警告。 */
interface WorkflowNormalizeWarnings {
  warnings?: string[]
}

/**
 * Reads a node title with a localised fallback for empty titles.
 * 读取节点标题；空标题回退到本地化定义名。
 */
function displayNodeTitle(
  node: YdWorkflowNode | undefined,
  definition: YdWorkflowNodeDefinition | undefined,
  t: (key: string) => string,
): string {
  if (!node) return ''
  if (node.title) return node.title
  if (definition) return t(definition.labelKey)
  return node.type
}

/** Port centre in graph coordinates; edges and port handles share this math. | 图坐标中的端口中心；连线与端口共用该计算。 */
function portCenterY(node: YdWorkflowNode, index: number, count: number): number {
  const safeCount = Math.max(1, count)
  return (
    sanitizeCoordinate(node.position.y) +
    NODE_HEADER_HEIGHT +
    ((index + 1) * NODE_BODY_HEIGHT) / (safeCount + 1)
  )
}

/** Builds the cubic bezier between one edge's source and target ports. | 构建一条连线源端口到目标端口的贝塞尔曲线。 */
function edgePath(
  edge: YdWorkflowEdge,
  nodes: Map<string, YdWorkflowNode>,
  definitions: Map<string, YdWorkflowNodeDefinition>,
): string | null {
  const source = nodes.get(edge.source)
  const target = nodes.get(edge.target)
  if (!source || !target) return null
  const sourceDefinition = definitions.get(source.type)
  const targetDefinition = definitions.get(target.type)
  const outputs = sourceDefinition?.outputs ?? []
  const inputs = targetDefinition?.inputs ?? []
  const sourceIndex = Math.max(
    0,
    outputs.findIndex((port) => port.id === edge.sourcePort),
  )
  const targetIndex = Math.max(
    0,
    inputs.findIndex((port) => port.id === edge.targetPort),
  )
  const x1 = sanitizeCoordinate(source.position.x) + NODE_WIDTH
  const y1 = portCenterY(source, sourceIndex, outputs.length)
  const x2 = sanitizeCoordinate(target.position.x)
  const y2 = portCenterY(target, targetIndex, inputs.length)
  const bend = Math.max(40, Math.abs(x2 - x1) / 2)
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
}

function cloneConfig(config: Record<string, unknown>): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(config)) as Record<string, unknown>
  } catch {
    return { ...config }
  }
}

function graphSignature(graph: YdWorkflowGraph): string {
  try {
    return JSON.stringify(graph)
  } catch {
    // Hostile or circular configuration must not break the designer. | 恶意或循环配置不得让设计器崩溃。
    return ''
  }
}

function sameFocusedItem(left: FocusedItem | null, right: FocusedItem | null): boolean {
  return left !== null && right !== null && left.kind === right.kind && left.id === right.id
}

/** Invokes an optional host callback, isolating its exceptions from designer state. | 调用可选宿主回调，隔离其异常以免影响设计器状态。 */
function invokeSafely<T>(callback: ((value: T) => void) | undefined, value: T): void {
  if (!callback) return
  try {
    callback(value)
  } catch {
    // A failing host callback must never interrupt editing or execution. | 宿主回调失败绝不能中断编辑或执行。
  }
}

function edgeKey(edge: YdWorkflowEdge): string {
  return `${edge.source}:${edge.sourcePort}->${edge.target}:${edge.targetPort}`
}

function YdWorkflowDesignerInner(
  {
    value,
    onChange,
    definitions: customDefinitions,
    executor,
    scriptRuntime,
    scriptFunctions,
    scriptTimeoutMs,
    scriptMemoryLimitMb,
    readonly = false,
    height = '42rem',
    showPalette = true,
    showInspector = true,
    showMinimap = true,
    viewport: viewportProp,
    defaultViewport,
    onViewportChange,
    diagnosticFilter,
    onImportWarning,
    onValidate,
    onNodeSelect,
    onRunStart,
    onRun,
    onImportError,
    onSave,
    ariaLabel,
  }: YdWorkflowDesignerProps,
  ref: ForwardedRef<YdWorkflowDesignerHandle>,
) {
  const { t } = useYdI18n()
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuTriggerRef = useRef<HTMLElement | null>(null)
  const nodeElements = useRef(new Map<string, HTMLDivElement>())
  const edgeElements = useRef(new Map<string, SVGGElement>())
  const titleInputRef = useRef<HTMLInputElement | null>(null)

  const [graph, setGraph] = useState<YdWorkflowGraph>(() => value ?? createEmptyWorkflowGraph())
  const graphRef = useRef(graph)
  graphRef.current = graph
  const readonlyRef = useRef(readonly)
  readonlyRef.current = readonly
  const lastEmittedRef = useRef<YdWorkflowGraph | null>(null)
  // Tracks the last selection already reported to `onNodeSelect`. | 记录已上报给 `onNodeSelect` 的上一次选中。
  const lastSelectedNodeIdRef = useRef<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [focusedItem, setFocusedItem] = useState<FocusedItem | null>(null)
  const [paletteVisible, setPaletteVisible] = useState(showPalette)
  const [inspectorVisible, setInspectorVisible] = useState(showInspector)
  const [query, setQuery] = useState('')
  const [showIssues, setShowIssues] = useState(false)
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({})
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({})
  const [running, setRunning] = useState(false)
  const [runLog, setRunLog] = useState<WorkflowLogEntry[]>([])
  const [notice, setNotice] = useState('')
  const [importError, setImportError] = useState('')
  const [importWarnings, setImportWarnings] = useState<string[]>([])
  const [pendingConnection, setPendingConnection] = useState<PendingConnection | null>(null)
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null)
  const [menuNodeId, setMenuNodeId] = useState<string | null>(null)
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null)
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null)
  const [viewport, setViewport] = useState<ViewportState>(() =>
    sanitizeViewport(viewportProp ?? defaultViewport),
  )
  const [canvasSize, setCanvasSize] = useState<CanvasSize>({ width: 0, height: 0 })
  const [panningCanvas, setPanningCanvas] = useState(false)
  const [minimapVisible, setMinimapVisible] = useState(showMinimap)
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 })

  const viewportRef = useRef(viewport)
  viewportRef.current = viewport
  const onViewportChangeRef = useRef(onViewportChange)
  onViewportChangeRef.current = onViewportChange
  const lastEmittedViewportRef = useRef<YdWorkflowViewport | null>(null)
  const panRef = useRef<PanState | null>(null)
  const viewportCleanupRef = useRef<(() => void) | null>(null)
  const suppressCanvasClickRef = useRef(false)
  const undoStackRef = useRef<YdWorkflowGraph[]>([])
  const redoStackRef = useRef<YdWorkflowGraph[]>([])
  const lastHistoryKeyRef = useRef<string | null>(null)
  const lastHistoryAtRef = useRef(0)

  const dragRef = useRef<DragState | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const pendingConnectionRef = useRef<PendingConnection | null>(null)
  const runningRef = useRef(false)
  const controllerRef = useRef<AbortController | null>(null)
  const runIdRef = useRef(0)
  const mountedRef = useRef(true)

  useYdDomStyle(rootRef, { height })

  /** Invalidates the active run so imported or external graphs cannot receive stale status writes. | 使当前运行失效，避免导入图或外部图收到过期状态写入。 */
  function cancelActiveRun(): void {
    controllerRef.current?.abort()
    controllerRef.current = null
    runIdRef.current += 1
    runningRef.current = false
    if (!mountedRef.current) return
    setRunning(false)
    // Cancelled runs must never leave nodes spinning forever. | 取消的运行不得让节点永久转圈。
    mutateLocal((current) => {
      if (!current.nodes.some((node) => node.status === 'running')) return current
      return {
        ...current,
        nodes: current.nodes.map((node) =>
          node.status === 'running'
            ? { ...node, status: 'skipped', message: '', durationMs: undefined }
            : node,
        ),
      }
    })
  }

  /** Closes the node menu, optionally returning focus to its trigger. | 关闭节点菜单，可选将焦点归还触发按钮。 */
  function closeNodeMenu(restoreFocus: boolean): void {
    setMenuNodeId(null)
    if (restoreFocus) {
      const trigger = menuTriggerRef.current
      menuTriggerRef.current = null
      trigger?.focus()
    }
  }

  const mergedDefinitions = useMemo<YdWorkflowNodeDefinition[]>(() => {
    const merged = new Map<string, YdWorkflowNodeDefinition>(
      BUILTIN_WORKFLOW_NODES.map((definition) => [definition.type, definition]),
    )
    for (const definition of customDefinitions ?? []) merged.set(definition.type, definition)
    return [...merged.values()]
  }, [customDefinitions])

  const definitionMap = useMemo(
    () => new Map(mergedDefinitions.map((definition) => [definition.type, definition])),
    [mergedDefinitions],
  )

  const nodeMap = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes])

  const issues = useMemo(
    () => [
      ...validateWorkflowGraph(graph, mergedDefinitions),
      ...scriptRuntimeIssues(graph, Boolean(scriptRuntime)),
    ],
    // `scriptRuntime` participates because missing-runtime hints depend on the prop.
    // 缺少运行时提示依赖该属性，因此纳入依赖。
    [graph, mergedDefinitions, scriptRuntime],
  )
  // The host filter only hides presentation; run blocking and host callbacks keep all issues.
  // 宿主过滤器只影响展示；运行阻断与宿主回调仍保留全部问题。
  const diagnostics = useMemo(
    () => createWorkflowDiagnostics(issues, importWarnings),
    [issues, importWarnings],
  )
  const visibleDiagnostics = useMemo(
    () => filterWorkflowDiagnostics(diagnostics, diagnosticFilter),
    [diagnostics, diagnosticFilter],
  )
  const visibleIssues = useMemo(
    () =>
      visibleDiagnostics.filter(
        (diagnostic): diagnostic is YdWorkflowValidationDiagnostic =>
          diagnostic.source === 'validation',
      ),
    [visibleDiagnostics],
  )
  const visibleImportWarnings = useMemo(
    () =>
      visibleDiagnostics.filter(
        (diagnostic): diagnostic is YdWorkflowLoadDiagnostic => diagnostic.source === 'load',
      ),
    [visibleDiagnostics],
  )
  const suppressedDiagnosticCount = diagnostics.length - visibleDiagnostics.length
  // Blocking errors stay unfiltered so a display filter can never enable Run.
  // 阻断错误保持未过滤，展示过滤器绝不能让“运行”可用。
  const errorCount = issues.filter((issue) => issue.severity === 'error').length
  const visibleErrorCount = visibleIssues.filter((issue) => issue.severity === 'error').length
  const visibleWarningCount =
    visibleIssues.filter((issue) => issue.severity === 'warning').length +
    visibleImportWarnings.length
  const statusText = running
    ? t('flow.running')
    : runLog.length > 0
      ? (runLog[runLog.length - 1]?.message ?? '')
      : notice

  const selectedNode = selectedNodeId ? (nodeMap.get(selectedNodeId) ?? null) : null
  const selectedEdge = selectedEdgeId
    ? (graph.edges.find((edge) => edge.id === selectedEdgeId) ?? null)
    : null
  const selectedDefinition = selectedNode ? (definitionMap.get(selectedNode.type) ?? null) : null

  const focusOrder = useMemo<FocusedItem[]>(() => {
    const nodeIds = new Set(graph.nodes.map((node) => node.id))
    return [
      ...graph.nodes.map((node) => ({ kind: 'node' as const, id: node.id })),
      // Dangling edges are invalid and have no focusable geometry. | 悬空边非法且没有可聚焦几何。
      ...graph.edges
        .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
        .map((edge) => ({ kind: 'edge' as const, id: edge.id })),
    ]
  }, [graph.nodes, graph.edges])

  const preferredFocusItem = useMemo<FocusedItem | null>(() => {
    if (focusedItem && focusOrder.some((item) => sameFocusedItem(item, focusedItem)))
      return focusedItem
    if (selectedEdgeId) {
      const edge = { kind: 'edge' as const, id: selectedEdgeId }
      if (focusOrder.some((item) => sameFocusedItem(item, edge))) return edge
    }
    if (selectedNodeId) {
      const node = { kind: 'node' as const, id: selectedNodeId }
      if (focusOrder.some((item) => sameFocusedItem(item, node))) return node
    }
    return focusOrder[0] ?? null
  }, [focusedItem, focusOrder, selectedEdgeId, selectedNodeId])

  const stageSize = useMemo(() => {
    let width = 900
    let height = 560
    for (const node of graph.nodes) {
      const position = sanitizePosition(node.position)
      width = Math.max(width, position.x + NODE_WIDTH + 200)
      height = Math.max(height, position.y + NODE_HEIGHT + 200)
    }
    return { width, height }
  }, [graph.nodes])

  const zoomPercent = Math.round(viewport.scale * 100)

  /*
   * Minimap geometry is computed in SVG pixels so node rects and the viewport
   * rectangle share one mapping. Click handlers invert the same mapping.
   * 迷你地图几何以 SVG 像素计算，节点矩形与视口矩形共用同一映射；
   * 点击处理器按同一映射反算图坐标。
   */
  const minimapGeometry = useMemo<MinimapGeometry | null>(() => {
    if (graph.nodes.length === 0) return null
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const node of graph.nodes) {
      const position = sanitizePosition(node.position)
      minX = Math.min(minX, position.x)
      minY = Math.min(minY, position.y)
      maxX = Math.max(maxX, position.x + NODE_WIDTH)
      maxY = Math.max(maxY, position.y + NODE_HEIGHT)
    }
    const contentWidth = Math.max(1, maxX - minX)
    const contentHeight = Math.max(1, maxY - minY)
    const innerWidth = MINIMAP_WIDTH - MINIMAP_PADDING * 2
    const innerHeight = MINIMAP_HEIGHT - MINIMAP_PADDING * 2
    const scale = Math.min(innerWidth / contentWidth, innerHeight / contentHeight)
    const offsetX = (MINIMAP_WIDTH - contentWidth * scale) / 2
    const offsetY = (MINIMAP_HEIGHT - contentHeight * scale) / 2
    const metricsWidth = canvasSize.width > 0 ? canvasSize.width : FALLBACK_CANVAS_WIDTH
    const metricsHeight = canvasSize.height > 0 ? canvasSize.height : FALLBACK_CANVAS_HEIGHT
    const safeScale = viewport.scale || 1
    return {
      minX,
      minY,
      scale,
      offsetX,
      offsetY,
      viewX: -viewport.x / safeScale,
      viewY: -viewport.y / safeScale,
      viewWidth: metricsWidth / safeScale,
      viewHeight: metricsHeight / safeScale,
    }
  }, [canvasSize.height, canvasSize.width, graph.nodes, viewport])

  const paletteGroups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const filtered = mergedDefinitions.filter((definition) => {
      if (!needle) return true
      return (
        t(definition.labelKey).toLowerCase().includes(needle) ||
        definition.type.toLowerCase().includes(needle)
      )
    })
    const groups = new Map<YdWorkflowCategory, YdWorkflowNodeDefinition[]>()
    for (const definition of filtered) {
      const list = groups.get(definition.category) ?? []
      list.push(definition)
      groups.set(definition.category, list)
    }
    return [...groups.entries()].map(([category, items]) => ({
      category,
      label: t(CATEGORY_LABEL_KEYS[category]),
      items,
    }))
  }, [mergedDefinitions, query, t])

  const arrowOptions = useMemo(
    () => [
      { value: 'none', label: t('flow.arrow_none') },
      { value: 'end', label: t('flow.arrow_end') },
      { value: 'both', label: t('flow.arrow_both') },
    ],
    [t],
  )

  useEffect(() => {
    setPaletteVisible(showPalette)
  }, [showPalette])

  useEffect(() => {
    setInspectorVisible(showInspector)
  }, [showInspector])

  // External value updates replace the internal graph unless this is our own echo.
  // 外部 value 更新替换内部图，但本组件自身发出的回声除外。
  useEffect(() => {
    if (value === undefined) return
    if (value === lastEmittedRef.current) return
    if (graphSignature(value) === graphSignature(graphRef.current)) return
    cancelActiveRun()
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
    setDraggingNodeId(null)
    graphRef.current = value
    setGraph(value)
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
    setFocusedItem(null)
    setJsonDrafts({})
    setJsonErrors({})
    setImportWarnings([])
    setPendingConnection(null)
    pendingConnectionRef.current = null
    setMenuNodeId(null)
    // A replaced graph starts a new editing baseline. | 被替换的图开启新的编辑基线。
    resetHistory()
  }, [value])

  // Report host-visible node selection changes; edges and clears report null.
  // 上报宿主可见的节点选中变化；选中连线与清空选中报告 null。
  useEffect(() => {
    if (selectedNodeId === lastSelectedNodeIdRef.current) return
    lastSelectedNodeIdRef.current = selectedNodeId
    invokeSafely(onNodeSelect, selectedNodeId ? (nodeMap.get(selectedNodeId) ?? null) : null)
  }, [nodeMap, onNodeSelect, selectedNodeId])

  // Keep the roving focus target and selections valid as the graph changes.
  // 图变化时保持漫游焦点与选中项有效。
  useEffect(() => {
    if (selectedNodeId && !graph.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null)
    }
    if (selectedEdgeId && !graph.edges.some((edge) => edge.id === selectedEdgeId)) {
      setSelectedEdgeId(null)
    }
    if (focusedItem) {
      const exists =
        focusedItem.kind === 'node'
          ? graph.nodes.some((node) => node.id === focusedItem.id)
          : graph.edges.some((edge) => edge.id === focusedItem.id)
      if (!exists) setFocusedItem(null)
    }
  }, [graph, focusedItem, selectedEdgeId, selectedNodeId])

  useEffect(() => {
    if (!menuNodeId) return
    // Opening the menu moves focus to its first item. | 打开菜单即把焦点移到首项。
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')
    first?.focus()
  }, [menuNodeId])

  useEffect(() => {
    if (!menuNodeId) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && menuRef.current?.contains(target)) return
      closeNodeMenu(false)
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeNodeMenu(true)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    // Bubble phase lets the menu's own Escape handler own in-menu keys. | 冒泡阶段让菜单自身处理菜单内的 Escape。
    document.addEventListener('keydown', onKeydown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeydown)
    }
  }, [menuNodeId])

  useEffect(() => {
    if (!readonly) return
    // Switching to read-only must also stop an in-flight drag/pan or pointer capture
    // would keep mutating positions after the mode change.
    // 切换只读时必须同时终止进行中的拖拽/平移，否则指针捕获会在模式切换后继续改位置。
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
    setDraggingNodeId(null)
    viewportCleanupRef.current?.()
    viewportCleanupRef.current = null
    setPanningCanvas(false)
    // Read-only cancellation uses Stop so `onRun` still reports the cancelled result.
    // 只读取消复用“停止”路径，使 `onRun` 仍能上报取消结果。
    if (runningRef.current) {
      stop()
      return
    }
    cancelActiveRun()
  }, [readonly])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      runIdRef.current += 1
      controllerRef.current?.abort()
      controllerRef.current = null
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
      viewportCleanupRef.current?.()
      viewportCleanupRef.current = null
    }
  }, [])

  // Track canvas size for fit and minimap geometry; ResizeObserver is optional.
  // 为适应画布与迷你地图几何跟踪画布尺寸；ResizeObserver 可选。
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const measure = (): void => {
      const rect = canvas.getBoundingClientRect()
      const width = Math.max(0, Math.round(rect.width))
      const height = Math.max(0, Math.round(rect.height))
      setCanvasSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      )
    }
    measure()
    window.addEventListener('resize', measure)
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      observer.observe(canvas)
    }
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [paletteVisible, inspectorVisible])

  // Wheel zooming needs a non-passive listener so the page never scrolls/zooms.
  // 滚轮缩放需要非被动监听，避免页面滚动或浏览器缩放。
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP
      zoomAtLocal(
        event.clientX - rect.left,
        event.clientY - rect.top,
        viewportRef.current.scale * factor,
      )
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [])

  function mutateLocal(updater: (current: YdWorkflowGraph) => YdWorkflowGraph): YdWorkflowGraph {
    const next = updater(graphRef.current)
    graphRef.current = next
    setGraph(next)
    return next
  }

  function emitCurrentGraph(): void {
    if (readonlyRef.current || !mountedRef.current) return
    const current = graphRef.current
    lastEmittedRef.current = current
    onChange?.(current)
  }

  function syncHistoryCounts(): void {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    })
  }

  function resetHistory(): void {
    undoStackRef.current = []
    redoStackRef.current = []
    lastHistoryKeyRef.current = null
    lastHistoryAtRef.current = 0
    syncHistoryCounts()
  }

  /**
   * Records a pre-edit snapshot. Consecutive edits with the same key (typing in
   * one field) coalesce into one undo step.
   * 记录编辑前快照；同一字段的连续编辑（如输入文字）合并为一步撤销。
   */
  function recordHistory(snapshot: YdWorkflowGraph, historyKey?: string): void {
    const now = Date.now()
    const canCoalesce =
      historyKey !== undefined &&
      historyKey === lastHistoryKeyRef.current &&
      now - lastHistoryAtRef.current < HISTORY_COALESCE_MS &&
      undoStackRef.current.length > 0
    if (!canCoalesce) {
      undoStackRef.current = [...undoStackRef.current, snapshot].slice(-HISTORY_LIMIT)
    }
    redoStackRef.current = []
    lastHistoryKeyRef.current = historyKey ?? null
    lastHistoryAtRef.current = now
    syncHistoryCounts()
  }

  function commitGraph(
    updater: (current: YdWorkflowGraph) => YdWorkflowGraph,
    historyKey?: string,
  ): YdWorkflowGraph | null {
    if (readonlyRef.current) return null
    // Editing during a run would race the executor's status writes. | 运行期间编辑会与执行器的状态写入竞态。
    if (runningRef.current) cancelActiveRun()
    const previous = graphRef.current
    const next = updater(previous)
    if (next !== previous) recordHistory(previous, historyKey)
    graphRef.current = next
    setGraph(next)
    lastEmittedRef.current = next
    onChange?.(next)
    return next
  }

  function applyHistoryGraph(next: YdWorkflowGraph): void {
    graphRef.current = next
    setGraph(next)
    lastEmittedRef.current = next
    lastHistoryKeyRef.current = null
    lastHistoryAtRef.current = 0
    syncHistoryCounts()
    setNotice('')
    if (mountedRef.current) onChange?.(next)
  }

  function undo(): void {
    if (readonlyRef.current) return
    if (runningRef.current) cancelActiveRun()
    const snapshot = undoStackRef.current[undoStackRef.current.length - 1]
    if (!snapshot) return
    undoStackRef.current = undoStackRef.current.slice(0, -1)
    redoStackRef.current = [...redoStackRef.current, graphRef.current].slice(-HISTORY_LIMIT)
    applyHistoryGraph(snapshot)
  }

  function redo(): void {
    if (readonlyRef.current) return
    if (runningRef.current) cancelActiveRun()
    const snapshot = redoStackRef.current[redoStackRef.current.length - 1]
    if (!snapshot) return
    redoStackRef.current = redoStackRef.current.slice(0, -1)
    undoStackRef.current = [...undoStackRef.current, graphRef.current].slice(-HISTORY_LIMIT)
    applyHistoryGraph(snapshot)
  }

  function setPending(next: PendingConnection | null): void {
    pendingConnectionRef.current = next
    setPendingConnection(next)
  }

  function focusElement(item: FocusedItem): void {
    const element =
      item.kind === 'node' ? nodeElements.current.get(item.id) : edgeElements.current.get(item.id)
    const focusable = element as (Element & { focus?: () => void }) | undefined
    focusable?.focus?.()
  }

  function focusWorkflowItem(item: FocusedItem): void {
    setFocusedItem(item)
    focusElement(item)
  }

  function selectNode(nodeId: string): void {
    setSelectedNodeId(nodeId)
    setSelectedEdgeId(null)
    setFocusedItem({ kind: 'node', id: nodeId })
    setPending(null)
  }

  function selectEdge(edgeId: string): void {
    setSelectedEdgeId(edgeId)
    setSelectedNodeId(null)
    setFocusedItem({ kind: 'edge', id: edgeId })
    setPending(null)
  }

  function clearSelection(): void {
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
    setPending(null)
  }

  function moveWorkflowFocus(delta: 1 | -1): void {
    if (focusOrder.length === 0) return
    const current = focusedItem
      ? focusOrder.findIndex((item) => sameFocusedItem(item, focusedItem))
      : -1
    const nextIndex =
      current < 0
        ? delta > 0
          ? 0
          : focusOrder.length - 1
        : (current + delta + focusOrder.length) % focusOrder.length
    const item = focusOrder[nextIndex]
    if (item) focusWorkflowItem(item)
  }

  function nodeDisplayTitle(nodeId: string): string {
    const node = nodeMap.get(nodeId)
    return displayNodeTitle(node, node ? definitionMap.get(node.type) : undefined, t)
  }

  function displayFieldLabel(labelKey: string): string {
    return labelKey.includes('.') ? t(labelKey) : labelKey
  }

  function optionLabel(labelKey: string): string {
    return labelKey.includes('.') ? t(labelKey) : labelKey
  }

  function issueText(issue: YdWorkflowIssue): string {
    const params = issue.params ? { ...issue.params } : undefined
    if (params && typeof params.field === 'string') {
      params.field = displayFieldLabel(params.field)
    }
    if (params && issue.nodeId && !String(params.node ?? '').trim()) {
      params.node = nodeDisplayTitle(issue.nodeId)
    }
    return t(issue.messageKey, params)
  }

  function localizedRunMessage(message: string): string {
    return message.startsWith('flow.') ? t(message) : message
  }

  function executionErrorText(error?: string): string {
    if (!error) return t('flow.failed')
    if (error.startsWith('flow.')) return t(error)
    if (error === 'workflow_failed') return t('flow.failed')
    return error
  }

  /** Localizes headless load warning codes while keeping unknown diagnostics verbatim. | 本地化无头加载警告码，未知诊断保留原文。 */
  function importWarningText(warning: string): string {
    if (warning.startsWith('flow.')) return t(warning)
    const separator = warning.indexOf(':')
    const code = separator > 0 ? warning.slice(0, separator) : warning
    const detail = separator > 0 ? warning.slice(separator + 1) : ''
    switch (code) {
      case 'invalid_node':
        return `${t('flow.invalid')}: ${code}`
      case 'invalid_edge':
      case 'dangling_edge':
        return t('flow.issue_bad_edge')
      case 'unsupported_node':
      case 'unknown_node_type':
        return t('flow.issue_unknown_type', { type: detail || code })
      case 'add_node_failed':
        return t('flow.issue_duplicate_node_id', { id: detail || code })
      case 'unknown_port':
        return t('flow.issue_unknown_port')
      case 'connection_rejected':
        return t('flow.connection_invalid')
      default:
        return warning
    }
  }

  function importErrorText(error: string): string {
    const separator = error.indexOf(':')
    const code = separator > 0 ? error.slice(0, separator) : error
    const detail = separator > 0 ? error.slice(separator + 1) : ''
    if (code === 'duplicate_node_id') {
      return t('flow.issue_duplicate_node_id', { id: detail || code })
    }
    if (code === 'duplicate_edge_id') {
      return t('flow.issue_duplicate_edge_id', { id: detail || code })
    }
    return `${t('flow.invalid')}: ${error}`
  }

  function pushRunLog(level: WorkflowLogEntry['level'], message: string): void {
    setRunLog((current) => {
      const next = [...current, { level, message }]
      return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next
    })
  }

  function nodeStatusPatch(nodeId: string, patch: Partial<YdWorkflowNode>): void {
    mutateLocal((current) => ({
      ...current,
      nodes: current.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)),
    }))
  }

  function updateNode(nodeId: string, patch: Partial<YdWorkflowNode>): void {
    commitGraph(
      (current) => ({
        ...current,
        nodes: current.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)),
      }),
      `node:${nodeId}:${Object.keys(patch).sort().join('|')}`,
    )
  }

  function updateConfig(nodeId: string, key: string, nextValue: unknown): void {
    if (readonly) return
    const node = nodeMap.get(nodeId)
    if (!node) return
    if (Object.is(node.config[key], nextValue)) return
    commitGraph(
      (current) => ({
        ...current,
        nodes: current.nodes.map((item) =>
          item.id === nodeId ? { ...item, config: { ...item.config, [key]: nextValue } } : item,
        ),
      }),
      `node:${nodeId}:config:${key}`,
    )
  }

  function updateEdge(edgeId: string, patch: Partial<YdWorkflowEdge>): void {
    commitGraph(
      (current) => ({
        ...current,
        edges: current.edges.map((edge) => (edge.id === edgeId ? { ...edge, ...patch } : edge)),
      }),
      `edge:${edgeId}:${Object.keys(patch).sort().join('|')}`,
    )
  }

  function jsonDraftKey(nodeId: string, key: string): string {
    return `${nodeId}:${key}`
  }

  function jsonDraft(node: YdWorkflowNode, field: YdWorkflowConfigField): string {
    const key = jsonDraftKey(node.id, field.key)
    if (jsonDrafts[key] !== undefined) return jsonDrafts[key]
    try {
      return JSON.stringify(node.config[field.key] ?? {}, null, 2)
    } catch {
      return '{}'
    }
  }

  function updateJsonDraft(node: YdWorkflowNode, field: YdWorkflowConfigField, text: string): void {
    const key = jsonDraftKey(node.id, field.key)
    setJsonDrafts((current) => ({ ...current, [key]: text }))
    try {
      const parsed: unknown = JSON.parse(text)
      setJsonErrors((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      updateConfig(node.id, field.key, parsed)
    } catch {
      setJsonErrors((current) => ({ ...current, [key]: t('flow.invalid_json') }))
    }
  }

  function canvasMetrics(): CanvasSize {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (rect && rect.width > 0 && rect.height > 0) {
      return { width: rect.width, height: rect.height }
    }
    if (canvasSize.width > 0 && canvasSize.height > 0) return canvasSize
    return { width: FALLBACK_CANVAS_WIDTH, height: FALLBACK_CANVAS_HEIGHT }
  }

  function updateViewport(next: ViewportState): void {
    const safe = sanitizeViewport(next, viewportRef.current)
    if (sameViewport(safe, viewportRef.current)) return
    viewportRef.current = safe
    setViewport(safe)
    lastEmittedViewportRef.current = safe
    onViewportChangeRef.current?.(safe)
  }

  useImperativeHandle(
    ref,
    () => ({
      getViewport: () => ({ ...viewportRef.current }),
      setViewport: (next: YdWorkflowViewport) => updateViewport(sanitizeViewport(next)),
      fitView: fitToCanvas,
      zoomIn: () => zoomBy(ZOOM_STEP),
      zoomOut: () => zoomBy(1 / ZOOM_STEP),
      resetZoom,
      centerOn: centerViewportAt,
    }),
    // The handle reads live refs, so it never needs a stale closure rebuild.
    // 句柄读取实时 ref，无需因闭包过期而重建。
  )

  // Apply host-controlled viewport changes without echoing our own updates.
  // 应用宿主受控视口变化，同时不回声自身更新。
  useEffect(() => {
    if (!viewportProp) return
    const next = sanitizeViewport(viewportProp, viewportRef.current)
    if (sameViewport(next, viewportRef.current)) return
    viewportRef.current = next
    setViewport(next)
  }, [viewportProp])

  useEffect(() => {
    setMinimapVisible(showMinimap)
  }, [showMinimap])

  /** Zooms around a canvas-local point so the graph under the pointer stays fixed. | 围绕画布局部点缩放，指针下的图保持不动。 */
  function zoomAtLocal(localX: number, localY: number, nextScale: number): void {
    const current = viewportRef.current
    const clamped = clampZoom(nextScale)
    if (Math.abs(clamped - current.scale) < 0.0001) return
    const graphX = (localX - current.x) / current.scale
    const graphY = (localY - current.y) / current.scale
    updateViewport({
      scale: clamped,
      x: localX - graphX * clamped,
      y: localY - graphY * clamped,
    })
  }

  function zoomBy(factor: number): void {
    const size = canvasMetrics()
    zoomAtLocal(size.width / 2, size.height / 2, viewportRef.current.scale * factor)
  }

  function resetZoom(): void {
    const size = canvasMetrics()
    zoomAtLocal(size.width / 2, size.height / 2, 1)
  }

  /** Fits all node bounds inside the canvas with padding. | 以留白将全部节点边界适配到画布。 */
  function fitToCanvas(): void {
    const nodes = graphRef.current.nodes
    const size = canvasMetrics()
    if (nodes.length === 0) {
      updateViewport({ scale: 1, x: 0, y: 0 })
      return
    }
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const node of nodes) {
      const position = sanitizePosition(node.position)
      minX = Math.min(minX, position.x)
      minY = Math.min(minY, position.y)
      maxX = Math.max(maxX, position.x + NODE_WIDTH)
      maxY = Math.max(maxY, position.y + NODE_HEIGHT)
    }
    const contentWidth = Math.max(1, maxX - minX)
    const contentHeight = Math.max(1, maxY - minY)
    const availableWidth = Math.max(1, size.width - FIT_PADDING * 2)
    const availableHeight = Math.max(1, size.height - FIT_PADDING * 2)
    const scale = clampZoom(
      Math.min(availableWidth / contentWidth, availableHeight / contentHeight),
    )
    updateViewport({
      scale,
      x: (size.width - contentWidth * scale) / 2 - minX * scale,
      y: (size.height - contentHeight * scale) / 2 - minY * scale,
    })
  }

  /** Runs the headless layered layout and keeps ids (and therefore selection). | 调用无头分层布局，保留 ID 因而保留选中。 */
  function autoLayout(): void {
    if (readonlyRef.current) return
    // Match the Vue designer: headless defaults for widths/gaps, top-to-bottom.
    // 与 Vue 设计器一致：使用无头默认宽高与间距，自上而下。
    const next = commitGraph((current) =>
      autoLayoutWorkflow(current, { direction: 'TB' }),
    )
    if (!next) return
    fitToCanvas()
  }

  /** Graph coordinates for a client point under the current transform. | 当前变换下客户端点对应的图坐标。 */
  function graphPointFromClient(clientX: number, clientY: number): { x: number; y: number } {
    const rect = canvasRef.current?.getBoundingClientRect()
    const localX = rect ? clientX - rect.left : clientX
    const localY = rect ? clientY - rect.top : clientY
    const current = viewportRef.current
    return {
      x: (localX - current.x) / current.scale,
      y: (localY - current.y) / current.scale,
    }
  }

  /** Centres the viewport on a graph point without changing zoom. | 在不改变缩放的情况下将视口居中到图坐标点。 */
  function centerViewportAt(x: number, y: number): void {
    const size = canvasMetrics()
    const current = viewportRef.current
    updateViewport({
      scale: current.scale,
      x: size.width / 2 - x * current.scale,
      y: size.height / 2 - y * current.scale,
    })
  }

  function defaultNodePosition(): { x: number; y: number } {
    const size = canvasMetrics()
    const offset = (graphRef.current.nodes.length % 5) * 24
    const point = graphPointFromClient(size.width / 2, size.height / 2)
    return {
      x: Math.max(0, Math.round(point.x - NODE_WIDTH / 2 + offset)),
      y: Math.max(0, Math.round(point.y - NODE_HEIGHT / 2 + offset)),
    }
  }

  function addNode(type: string, position?: { x: number; y: number }): void {
    if (readonly) return
    const definition = definitionMap.get(type)
    if (!definition) return
    const node = createWorkflowNode(
      type,
      position ?? defaultNodePosition(),
      { title: t(definition.labelKey) },
      mergedDefinitions,
    )
    commitGraph((current) => ({ ...current, nodes: [...current.nodes, node] }))
    setSelectedNodeId(node.id)
    setSelectedEdgeId(null)
    setFocusedItem({ kind: 'node', id: node.id })
    setNotice('')
    focusElement({ kind: 'node', id: node.id })
  }

  function duplicateNode(nodeId: string): void {
    if (readonly) return
    const source = nodeMap.get(nodeId)
    if (!source) return
    const definition = definitionMap.get(source.type)
    const copy = createWorkflowNode(
      source.type,
      sanitizePosition({ x: source.position.x + 40, y: source.position.y + 40 }),
      {
        title: displayNodeTitle(source, definition, t),
        config: cloneConfig(source.config),
      },
      mergedDefinitions,
    )
    commitGraph((current) => ({ ...current, nodes: [...current.nodes, copy] }))
    setSelectedNodeId(copy.id)
    setSelectedEdgeId(null)
    setFocusedItem({ kind: 'node', id: copy.id })
    closeNodeMenu(false)
  }

  function removeNodes(ids: string[]): void {
    if (readonly || ids.length === 0) return
    const remove = new Set(ids)
    commitGraph((current) => ({
      ...current,
      nodes: current.nodes.filter((node) => !remove.has(node.id)),
      edges: current.edges.filter((edge) => !remove.has(edge.source) && !remove.has(edge.target)),
    }))
    if (selectedNodeId && remove.has(selectedNodeId)) setSelectedNodeId(null)
    if (focusedItem?.kind === 'node' && remove.has(focusedItem.id)) setFocusedItem(null)
    if (selectedEdgeId && !graphRef.current.edges.some((edge) => edge.id === selectedEdgeId)) {
      setSelectedEdgeId(null)
    }
    setPendingDeleteIds(null)
    setMenuNodeId(null)
  }

  function requestDeleteNodes(ids: string[]): void {
    if (readonly || ids.length === 0) return
    // Destructive node deletion always asks for confirmation. | 节点删除属于破坏性操作，始终需要确认。
    setPendingDeleteIds(ids)
  }

  function removeEdge(edgeId: string): void {
    if (readonly) return
    commitGraph((current) => ({
      ...current,
      edges: current.edges.filter((edge) => edge.id !== edgeId),
    }))
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null)
    if (focusedItem?.kind === 'edge' && focusedItem.id === edgeId) setFocusedItem(null)
  }

  function canAddEdge(current: YdWorkflowGraph, edge: YdWorkflowEdge): boolean {
    if (edge.source === edge.target) return false
    if (current.edges.some((existing) => edgeKey(existing) === edgeKey(edge))) return false
    const source = current.nodes.find((node) => node.id === edge.source)
    const target = current.nodes.find((node) => node.id === edge.target)
    if (!source || !target) return false
    const sourceDefinition = definitionMap.get(source.type)
    const targetDefinition = definitionMap.get(target.type)
    const sourcePort = sourceDefinition?.outputs.find((port) => port.id === edge.sourcePort)
    const targetPort = targetDefinition?.inputs.find((port) => port.id === edge.targetPort)
    if (!sourcePort || !targetPort) return false
    if (
      sourcePort.dataType &&
      targetPort.dataType &&
      sourcePort.dataType !== 'any' &&
      targetPort.dataType !== 'any' &&
      sourcePort.dataType !== targetPort.dataType
    ) {
      return false
    }
    if (!targetPort.multiple) {
      const count = current.edges.filter(
        (existing) => existing.target === edge.target && existing.targetPort === edge.targetPort,
      ).length
      if (count > 0) return false
    }
    const candidate: YdWorkflowGraph = { ...current, edges: [...current.edges, edge] }
    return topologicalLevels(candidate) !== null
  }

  function startConnection(
    nodeId: string,
    portId: string,
    event: ReactMouseEvent | ReactPointerEvent,
  ): void {
    if (readonly) return
    event.preventDefault()
    event.stopPropagation()
    const pending = pendingConnectionRef.current
    if (pending?.source === nodeId && pending.sourcePort === portId) {
      setPending(null)
      return
    }
    setPending({ source: nodeId, sourcePort: portId })
    setNotice(t('flow.connection_hint'))
  }

  function completeConnection(
    nodeId: string,
    portId: string,
    event: ReactMouseEvent | ReactPointerEvent,
  ): void {
    if (readonly) return
    event.preventDefault()
    event.stopPropagation()
    const pending = pendingConnectionRef.current
    if (!pending) return
    setPending(null)
    const edge = createWorkflowEdge(pending.source, pending.sourcePort, nodeId, portId)
    if (!canAddEdge(graphRef.current, edge)) {
      setNotice(t('flow.connection_invalid'))
      return
    }
    commitGraph((current) => ({ ...current, edges: [...current.edges, edge] }))
    setSelectedEdgeId(edge.id)
    setSelectedNodeId(null)
    setFocusedItem({ kind: 'edge', id: edge.id })
    setNotice('')
  }

  function deleteFocusedItem(item: FocusedItem): void {
    if (readonly) return
    if (item.kind === 'edge') {
      removeEdge(item.id)
      return
    }
    requestDeleteNodes([item.id])
  }

  function handleItemKeydown(event: ReactKeyboardEvent<Element>, item: FocusedItem): void {
    if (isTypingTarget(event.target)) return
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault()
        event.stopPropagation()
        if (item.kind === 'edge') selectEdge(item.id)
        else selectNode(item.id)
        return
      case 'Delete':
      case 'Backspace':
        if (readonly) return
        event.preventDefault()
        event.stopPropagation()
        deleteFocusedItem(item)
        return
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        clearSelection()
        return
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault()
        event.stopPropagation()
        moveWorkflowFocus(1)
        return
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault()
        event.stopPropagation()
        moveWorkflowFocus(-1)
        return
      case 'Home': {
        event.preventDefault()
        event.stopPropagation()
        const first = focusOrder[0]
        if (first) focusWorkflowItem(first)
        return
      }
      case 'End': {
        event.preventDefault()
        event.stopPropagation()
        const last = focusOrder[focusOrder.length - 1]
        if (last) focusWorkflowItem(last)
        return
      }
      default:
    }
  }

  function onRootKeydown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (isTypingTarget(event.target)) return
    const key = event.key.toLowerCase()
    const mod = event.ctrlKey || event.metaKey
    if (event.key === 'Escape') {
      setShowIssues(false)
      clearSelection()
      setMenuNodeId(null)
      return
    }
    // Undo/redo stays available outside read-only; view shortcuts stay available in read-only.
    // 撤销/重做仅在可编辑时可用；视图快捷键在只读下仍可用。
    if (mod && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
      return
    }
    if (mod && key === 'y') {
      event.preventDefault()
      redo()
      return
    }
    if (event.key === '+' || event.key === '=' || event.key === 'Add') {
      event.preventDefault()
      zoomBy(ZOOM_STEP)
      return
    }
    if (event.key === '-' || event.key === '_' || event.key === 'Subtract') {
      event.preventDefault()
      zoomBy(1 / ZOOM_STEP)
      return
    }
    if (event.key === '0') {
      event.preventDefault()
      resetZoom()
      return
    }
    if (key === 'f' && !mod) {
      event.preventDefault()
      fitToCanvas()
      return
    }
    if (key === 'l' && !mod) {
      event.preventDefault()
      autoLayout()
      return
    }
    if (readonly || (event.key !== 'Delete' && event.key !== 'Backspace')) return
    // Item handlers stop propagation; this fallback covers selection made with the pointer.
    // 项处理器会阻止冒泡；此处兜底处理指针选中后的删除。
    const item =
      focusedItem ??
      (selectedEdgeId
        ? { kind: 'edge' as const, id: selectedEdgeId }
        : selectedNodeId
          ? { kind: 'node' as const, id: selectedNodeId }
          : null)
    if (!item) return
    event.preventDefault()
    deleteFocusedItem(item)
  }

  function onNodePointerDown(event: ReactPointerEvent<HTMLDivElement>, nodeId: string): void {
    if (event.button !== 0) return
    const target = event.target
    if (target instanceof Element && target.closest('button')) return
    event.stopPropagation()
    // Read-only keeps selection and inspection but never starts a drag. | 只读模式保留选中与查看，但不启动拖拽。
    selectNode(nodeId)
    if (readonly) return
    // Running workflows lock node geometry without blocking selection. | 运行中的工作流锁定节点位置，但不阻止选中。
    if (runningRef.current) return
    const node = nodeMap.get(nodeId)
    if (!node) return
    const position = sanitizePosition(node.position)
    dragCleanupRef.current?.()
    const captureTarget = event.currentTarget
    dragRef.current = {
      nodeId,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
      // Keep a pre-drag snapshot for one undo step. | 为一步撤销保留拖拽前快照。
      originGraph: graphRef.current,
      captureTarget,
    }
    capturePointer(captureTarget, event.pointerId)
    setDraggingNodeId(nodeId)
    const onMove = (native: PointerEvent): void => {
      const drag = dragRef.current
      if (!drag) return
      // Another pointer must not move this node. | 其他指针不得移动该节点。
      if (typeof native.pointerId === 'number' && native.pointerId !== drag.pointerId) return
      // A released button means pointerup happened outside the window. | 按钮已释放说明 pointerup 发生在窗口外。
      if (native.buttons === 0) {
        finish()
        return
      }
      const dx = native.clientX - drag.startClientX
      const dy = native.clientY - drag.startClientY
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return
      drag.moved = true
      const scale = viewportRef.current.scale || 1
      const x = Math.max(0, Math.round(drag.originX + dx / scale))
      const y = Math.max(0, Math.round(drag.originY + dy / scale))
      mutateLocal((current) => ({
        ...current,
        nodes: current.nodes.map((item) =>
          item.id === drag.nodeId ? { ...item, position: { x, y } } : item,
        ),
      }))
    }
    const finish = (native?: PointerEvent): void => {
      const drag = dragRef.current
      if (!drag) return
      // Ignore releases from a different pointer so the drag keeps its owner. | 忽略其他指针的释放，保持拖拽归属。
      if (native && typeof native.pointerId === 'number' && native.pointerId !== drag.pointerId)
        return
      dragRef.current = null
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
      setDraggingNodeId(null)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      releasePointerCapture(drag.captureTarget, drag.pointerId)
      if (drag.moved) {
        recordHistory(drag.originGraph)
        emitCurrentGraph()
      }
    }
    dragCleanupRef.current = () => {
      const drag = dragRef.current
      dragRef.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      if (drag) releasePointerCapture(drag.captureTarget, drag.pointerId)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  function onPaletteDragStart(event: ReactDragEvent<HTMLButtonElement>, type: string): void {
    if (readonly || !event.dataTransfer) return
    event.dataTransfer.setData(NODE_DRAG_DATA, type)
    event.dataTransfer.effectAllowed = 'copy'
  }

  function onCanvasDrop(event: ReactDragEvent<HTMLDivElement>): void {
    if (readonly || !event.dataTransfer) return
    const type = event.dataTransfer.getData(NODE_DRAG_DATA)
    if (!type) return
    event.preventDefault()
    const point = graphPointFromClient(event.clientX, event.clientY)
    const position = {
      x: Math.max(0, Math.round(point.x - NODE_WIDTH / 2)),
      y: Math.max(0, Math.round(point.y - NODE_HEIGHT / 2)),
    }
    addNode(type, position)
  }

  function onCanvasPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return
    const target = event.target
    const onBackground =
      target === event.currentTarget ||
      (target instanceof Element && target.getAttribute('data-yd-canvas-bg') === 'true')
    if (!onBackground) return
    viewportCleanupRef.current?.()
    const current = viewportRef.current
    const captureTarget = event.currentTarget
    panRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: current.x,
      originY: current.y,
      moved: false,
      captureTarget,
    }
    capturePointer(captureTarget, event.pointerId)
    suppressCanvasClickRef.current = false
    setPanningCanvas(true)
    const onMove = (native: PointerEvent): void => {
      const pan = panRef.current
      if (!pan) return
      // Another pointer must not move the canvas. | 其他指针不得移动画布。
      if (typeof native.pointerId === 'number' && native.pointerId !== pan.pointerId) return
      // A released button means pointerup happened outside the window. | 按钮已释放说明 pointerup 发生在窗口外。
      if (native.buttons === 0) {
        finish()
        return
      }
      const dx = native.clientX - pan.startClientX
      const dy = native.clientY - pan.startClientY
      if (!pan.moved && Math.abs(dx) + Math.abs(dy) < 3) return
      pan.moved = true
      updateViewport({
        scale: viewportRef.current.scale,
        x: pan.originX + dx,
        y: pan.originY + dy,
      })
    }
    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      const pan = panRef.current
      panRef.current = null
      viewportCleanupRef.current = null
      if (pan) releasePointerCapture(pan.captureTarget, pan.pointerId)
    }
    const finish = (native?: PointerEvent): void => {
      const pan = panRef.current
      if (!pan) return
      // Ignore releases from a different pointer. | 忽略其他指针的释放。
      if (native && typeof native.pointerId === 'number' && native.pointerId !== pan.pointerId)
        return
      cleanup()
      setPanningCanvas(false)
      // A completed pan must not also clear the selection via the click event.
      // 完成的平移不得再通过 click 事件清空选中。
      if (pan.moved) suppressCanvasClickRef.current = true
    }
    viewportCleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  function onCanvasClick(event: ReactMouseEvent<HTMLDivElement>): void {
    if (suppressCanvasClickRef.current) {
      suppressCanvasClickRef.current = false
      return
    }
    const target = event.target
    if (target !== event.currentTarget) {
      if (!(target instanceof HTMLElement) || target.dataset.ydCanvasBg !== 'true') return
    }
    clearSelection()
  }

  /** Maps a minimap-local point to graph coordinates. | 将迷你地图局部点映射为图坐标。 */
  function minimapGraphPoint(
    svg: SVGSVGElement,
    clientX: number,
    clientY: number,
  ): { x: number; y: number } | null {
    const geometry = minimapGeometry
    if (!geometry) return null
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const localX = (clientX - rect.left) * (MINIMAP_WIDTH / rect.width)
    const localY = (clientY - rect.top) * (MINIMAP_HEIGHT / rect.height)
    return {
      x: geometry.minX + (localX - geometry.offsetX) / geometry.scale,
      y: geometry.minY + (localY - geometry.offsetY) / geometry.scale,
    }
  }

  function onMinimapPointerDown(event: ReactPointerEvent<SVGSVGElement>): void {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    viewportCleanupRef.current?.()
    const svg = event.currentTarget
    const point = minimapGraphPoint(svg, event.clientX, event.clientY)
    if (!point) return
    const pointerId = event.pointerId
    centerViewportAt(point.x, point.y)
    const onMove = (native: PointerEvent): void => {
      // Another pointer must not steer minimap navigation. | 其他指针不得操控迷你地图导航。
      if (typeof native.pointerId === 'number' && native.pointerId !== pointerId) return
      if (native.buttons === 0) {
        finish()
        return
      }
      const next = minimapGraphPoint(svg, native.clientX, native.clientY)
      if (next) centerViewportAt(next.x, next.y)
    }
    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      viewportCleanupRef.current = null
    }
    const finish = (native?: PointerEvent): void => {
      if (native && typeof native.pointerId === 'number' && native.pointerId !== pointerId) return
      cleanup()
    }
    viewportCleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  /** Plain clicks (keyboard/programmatic activation and synthetic tests) also re-centre. | 普通点击（键盘/程序激活与合成测试）同样重新居中。 */
  function onMinimapClick(event: ReactMouseEvent<SVGSVGElement>): void {
    event.stopPropagation()
    const point = minimapGraphPoint(event.currentTarget, event.clientX, event.clientY)
    if (point) centerViewportAt(point.x, point.y)
  }

  function openNodeMenu(nodeId: string, trigger: HTMLElement): void {
    if (readonly) return
    const rect = trigger.getBoundingClientRect()
    menuTriggerRef.current = trigger
    setMenuNodeId(nodeId)
    setMenuAnchor({
      x: Math.max(8, Math.round(rect.right - 176)),
      y: Math.max(8, Math.round(rect.bottom + 4)),
    })
  }

  /** Keeps menu navigation local and restores trigger focus on Escape. | 保持菜单内导航并在 Escape 时归还触发按钮焦点。 */
  function onMenuKeydown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    )
    if (items.length === 0) return
    const current = items.findIndex((item) => item === document.activeElement)
    const focusAt = (index: number): void => {
      const targetIndex = ((index % items.length) + items.length) % items.length
      items[targetIndex]?.focus()
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        event.stopPropagation()
        focusAt(current < 0 ? 0 : current + 1)
        return
      case 'ArrowUp':
        event.preventDefault()
        event.stopPropagation()
        focusAt(current < 0 ? items.length - 1 : current - 1)
        return
      case 'Home':
        event.preventDefault()
        event.stopPropagation()
        focusAt(0)
        return
      case 'End':
        event.preventDefault()
        event.stopPropagation()
        focusAt(items.length - 1)
        return
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        closeNodeMenu(true)
        return
      default:
    }
  }

  function validate(): YdWorkflowIssue[] {
    const current = graphRef.current
    const found = [
      ...validateWorkflowGraph(current, mergedDefinitions),
      ...scriptRuntimeIssues(current, Boolean(scriptRuntime)),
    ]
    setShowIssues(true)
    setImportError('')
    invokeSafely(onValidate, found)
    return found
  }

  function selectIssue(issue: YdWorkflowIssue): void {
    if (issue.edgeId && graphRef.current.edges.some((edge) => edge.id === issue.edgeId)) {
      selectEdge(issue.edgeId)
      return
    }
    if (issue.nodeId && graphRef.current.nodes.some((node) => node.id === issue.nodeId)) {
      selectNode(issue.nodeId)
    }
  }

  function applyRunResult(result: YdWorkflowRunResult): void {
    mutateLocal((current) => ({
      ...current,
      nodes: current.nodes.map((node) => {
        const nodeResult = result.nodes[node.id]
        if (nodeResult) {
          return {
            ...node,
            status: nodeResult.status ?? 'success',
            message: nodeResult.message ? localizedRunMessage(nodeResult.message) : '',
            durationMs: nodeResult.durationMs,
          }
        }
        // Cancelled runs must not leave a permanent spinner. | 取消的运行不得留下永久加载态。
        if (node.status === 'running') {
          return { ...node, status: 'skipped', message: '', durationMs: undefined }
        }
        return node
      }),
    }))
  }

  async function run(): Promise<void> {
    if (readonly || runningRef.current) return
    const current = graphRef.current
    const found = [
      ...validateWorkflowGraph(current, mergedDefinitions),
      ...scriptRuntimeIssues(current, Boolean(scriptRuntime)),
    ]
    invokeSafely(onValidate, found)
    if (hasWorkflowErrors(found)) {
      setShowIssues(true)
      return
    }
    runningRef.current = true
    setRunning(true)
    setRunLog([])
    setNotice('')
    const runId = ++runIdRef.current
    const controller = new AbortController()
    controllerRef.current = controller
    const startedAt = Date.now()
    const model: YdWorkflowGraph = {
      ...current,
      nodes: current.nodes.map((node) => ({
        ...node,
        status: 'idle',
        message: '',
        durationMs: undefined,
      })),
    }
    mutateLocal(() => model)
    invokeSafely(onRunStart, model)
    pushRunLog('info', t('flow.execution_started'))
    let acceptingEvents = true
    const onEvent = (event: YdWorkflowRunEvent): void => {
      if (!acceptingEvents || !mountedRef.current || runId !== runIdRef.current) return
      // Aborting must never leave a node visually running. | 中止后不得让节点继续显示为运行中。
      if (event.nodeId && !controller.signal.aborted) {
        if (event.type === 'node-start') {
          nodeStatusPatch(event.nodeId, { status: 'running', message: '', durationMs: undefined })
        } else if (event.type === 'node-finish') {
          nodeStatusPatch(event.nodeId, {
            status:
              event.status === 'failed'
                ? 'failed'
                : event.status === 'skipped'
                  ? 'skipped'
                  : 'success',
            message: event.message ? localizedRunMessage(event.message) : '',
          })
        } else if (event.type === 'node-skip') {
          nodeStatusPatch(event.nodeId, { status: 'skipped' })
        }
      }
      if (event.type === 'node-finish' && event.status === 'failed') {
        const title = nodeDisplayTitle(event.nodeId ?? '')
        const detail = event.message ? `${title}: ${localizedRunMessage(event.message)}` : title
        pushRunLog('error', t('flow.execution_failed', { message: detail }))
      }
      if (event.type === 'log' && event.message) {
        pushRunLog(event.level ?? 'info', localizedRunMessage(event.message))
      }
      if (event.type === 'error' && event.message && !event.nodeId) {
        pushRunLog('error', localizedRunMessage(event.message))
      }
    }
    const execution = runWorkflowGraph(model, {
      executor,
      signal: controller.signal,
      onEvent,
      definitions: mergedDefinitions,
      // Opt-in sandbox runtime and limits configure `javascript` condition/loop modes.
      // 可选的沙箱运行时与限制用于 `javascript` 条件/循环模式。
      scriptRuntime,
      scriptFunctions,
      scriptTimeoutMs,
      scriptMemoryLimitMb,
    })
    void execution.catch(() => undefined)
    let cancelListener: (() => void) | undefined
    const cancelSignal = new Promise<null>((resolve) => {
      cancelListener = () => resolve(null)
      if (controller.signal.aborted) resolve(null)
      else controller.signal.addEventListener('abort', cancelListener, { once: true })
    })
    try {
      const completed = await Promise.race([execution, cancelSignal])
      if (cancelListener) controller.signal.removeEventListener('abort', cancelListener)
      if (!mountedRef.current || runId !== runIdRef.current) return
      const result: YdWorkflowRunResult = completed ?? {
        status: 'cancelled',
        nodes: {},
        startedAt,
        finishedAt: Date.now(),
      }
      acceptingEvents = false
      applyRunResult(result)
      // One final result per settled run; superseded runs return before this point.
      // 每次正常收尾的运行只上报一次最终结果；被取代的运行会在此之前返回。
      invokeSafely(onRun, result)
      if (result.status === 'failed') {
        pushRunLog(
          'error',
          t('flow.execution_failed', { message: executionErrorText(result.error) }),
        )
      } else if (result.status === 'success') {
        pushRunLog('info', t('flow.execution_finished'))
      }
    } finally {
      acceptingEvents = false
      if (mountedRef.current && runId === runIdRef.current) {
        runningRef.current = false
        setRunning(false)
        controllerRef.current = null
        // Run statuses are part of the editable graph surface. | 运行状态属于可编辑图的一部分。
        emitCurrentGraph()
      }
    }
  }

  function stop(): void {
    controllerRef.current?.abort()
  }

  function saveExport(): void {
    const current = graphRef.current
    downloadText(serializeWorkflowGraph(current), 'workflow.json', 'application/json')
    setNotice(t('flow.exported'))
    // Export doubles as the closest React equivalent of the Vue Save checkpoint. | 导出兼作最接近 Vue Save 的检查点。
    invokeSafely(onSave, current)
  }

  function triggerImport(): void {
    if (readonly) return
    fileInputRef.current?.click()
  }

  async function onImportFile(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file || readonly) return
    setImportWarnings([])
    /** Surfaces one import failure to the panel and the host callback. | 将一次导入失败同时展示到面板并通知宿主回调。 */
    const reportImportError = (message: string): void => {
      setImportError(message)
      setShowIssues(true)
      invokeSafely(onImportError, message)
    }
    if (file.size > MAX_IMPORT_BYTES) {
      reportImportError(`${t('flow.invalid')}: ${file.size}`)
      return
    }
    try {
      const text = await file.text()
      const parsed: unknown = JSON.parse(text)
      const normalized = normalizeWorkflowGraph(parsed)
      if (normalized.errors.length > 0) {
        reportImportError(normalized.errors.map(importErrorText).join('; '))
        return
      }
      const warnings: string[] = []
      const normalizeWarnings = (normalized as unknown as WorkflowNormalizeWarnings).warnings
      if (Array.isArray(normalizeWarnings)) {
        for (const warning of normalizeWarnings) {
          if (typeof warning !== 'string') continue
          const separator = warning.indexOf(':')
          const code = separator > 0 ? warning.slice(0, separator) : warning
          // The per-node pass below reports unknown types with their type name. | 下方逐节点处理会带类型名上报未知类型。
          if (code === 'unknown_node_type') continue
          // Keep raw codes so `diagnosticFilter` sees stable values; localize at render.
          // 保留原始代码供 diagnosticFilter 匹配稳定值，展示时再本地化。
          warnings.push(warning)
        }
      }
      // Undefined node types cannot be rendered or executed; drop them and their edges.
      // 未定义节点类型无法渲染或执行；移除它们及其连线。
      const knownNodes = normalized.graph.nodes.filter((node) => definitionMap.has(node.type))
      for (const node of normalized.graph.nodes) {
        if (definitionMap.has(node.type)) continue
        warnings.push(`unsupported_node:${node.type}`)
      }
      const knownIds = new Set(knownNodes.map((node) => node.id))
      const next: YdWorkflowGraph = {
        ...normalized.graph,
        nodes: knownNodes,
        edges: normalized.graph.edges.filter(
          (edge) => knownIds.has(edge.source) && knownIds.has(edge.target),
        ),
      }
      cancelActiveRun()
      graphRef.current = next
      setGraph(next)
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      setFocusedItem(null)
      setJsonDrafts({})
      setJsonErrors({})
      setImportWarnings(warnings)
      setPendingConnection(null)
      pendingConnectionRef.current = null
      setMenuNodeId(null)
      // Import starts a new baseline; earlier edits must not be undone into it.
      // 导入开启新基线；不得撤销到导入前的图。
      resetHistory()
      setImportError('')
      setNotice(t('flow.imported'))
      // Warnings are reported but never block a structurally valid import. Host callbacks keep
      // receiving localized text while the panel filter uses raw codes.
      // 警告会被报告，但绝不阻断结构有效的导入。宿主回调仍接收本地化文案，面板过滤器使用原始代码。
      if (warnings.length > 0) {
        invokeSafely(
          onImportWarning,
          warnings.map((warning) => importWarningText(warning)),
        )
      }
      const appliedIssues = [
        ...validateWorkflowGraph(next, mergedDefinitions),
        ...scriptRuntimeIssues(next, Boolean(scriptRuntime)),
      ]
      const appliedDiagnostics = filterWorkflowDiagnostics(
        createWorkflowDiagnostics(appliedIssues, warnings),
        diagnosticFilter,
      )
      // Host-filtered diagnostics stay out of the panel but are still reported by onValidate.
      // 宿主已过滤的诊断不进入面板，但仍由 onValidate 上报。
      setShowIssues(appliedDiagnostics.length > 0)
      invokeSafely(onValidate, appliedIssues)
      lastEmittedRef.current = next
      onChange?.(next)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      reportImportError(`${t('flow.invalid_json')}: ${detail}`)
    }
  }

  function configValue(node: YdWorkflowNode, field: YdWorkflowConfigField): unknown {
    return node.config[field.key]
  }

  function onArrowModeChange(
    edge: YdWorkflowEdge,
    next: string | number | Array<string | number> | null,
  ): void {
    const mode = typeof next === 'string' ? next : ''
    if ((ARROW_VALUES as string[]).includes(mode)) {
      updateEdge(edge.id, { arrow: mode as YdWorkflowArrowMode })
    }
  }

  function tabIndexFor(kind: FocusedItem['kind'], id: string): number {
    return preferredFocusItem?.kind === kind && preferredFocusItem.id === id ? 0 : -1
  }

  function nodeAccent(node: YdWorkflowNode): string | null {
    return definitionMap.get(node.type)?.color ?? null
  }

  function renderPorts(node: YdWorkflowNode): ReactNode {
    const definition = definitionMap.get(node.type)
    if (!definition) return null
    const position = sanitizePosition(node.position)
    const ports: ReactNode[] = []
    definition.inputs.forEach((port, index) => {
      const top = portCenterY(node, index, definition.inputs.length) - 6
      ports.push(
        <button
          key={`in:${port.id}`}
          type="button"
          className="yd-flow-port yd-flow-port-in"
          data-yd-port={port.id}
          data-yd-port-direction="in"
          data-yd-port-node={node.id}
          data-pending={
            pendingConnection?.source === node.id && pendingConnection.sourcePort === port.id
              ? 'true'
              : undefined
          }
          disabled={readonly}
          aria-label={`${t('flow.inputs')}: ${displayFieldLabel(port.labelKey)}`}
          title={`${t('flow.inputs')}: ${displayFieldLabel(port.labelKey)}`}
          ref={(element) =>
            applyYdStyle(element, { left: `${position.x - 6}px`, top: `${top}px` })
          }
          onPointerUp={(event) => completeConnection(node.id, port.id, event)}
          onClick={(event) => completeConnection(node.id, port.id, event)}
        />,
      )
    })
    definition.outputs.forEach((port, index) => {
      const top = portCenterY(node, index, definition.outputs.length) - 6
      ports.push(
        <button
          key={`out:${port.id}`}
          type="button"
          className="yd-flow-port yd-flow-port-out"
          data-yd-port={port.id}
          data-yd-port-direction="out"
          data-yd-port-node={node.id}
          data-pending={
            pendingConnection?.source === node.id && pendingConnection.sourcePort === port.id
              ? 'true'
              : undefined
          }
          disabled={readonly}
          aria-label={`${t('flow.outputs')}: ${displayFieldLabel(port.labelKey)}`}
          title={`${t('flow.outputs')}: ${displayFieldLabel(port.labelKey)}`}
          ref={(element) =>
            applyYdStyle(element, {
              left: `${position.x + NODE_WIDTH - 6}px`,
              top: `${top}px`,
            })
          }
          onPointerDown={(event) => startConnection(node.id, port.id, event)}
          onClick={(event) => {
            // Keyboard activation has detail 0; pointer activation already started on pointerdown.
            // 键盘激活 detail 为 0；指针激活已在 pointerdown 阶段开始连线。
            if (event.detail === 0) startConnection(node.id, port.id, event)
          }}
        />,
      )
    })
    return ports
  }

  function renderNode(node: YdWorkflowNode): ReactNode {
    const definition = definitionMap.get(node.type)
    const title = displayNodeTitle(node, definition, t)
    const selected = selectedNodeId === node.id
    const position = sanitizePosition(node.position)
    return (
      <div
        key={node.id}
        ref={(element) => {
          if (element) nodeElements.current.set(node.id, element)
          else nodeElements.current.delete(node.id)
          applyYdStyle(element, {
            left: `${position.x}px`,
            top: `${position.y}px`,
            width: `${NODE_WIDTH}px`,
            '--yd-flow-accent': nodeAccent(node),
          })
        }}
        className="yd-flow-node"
        data-yd-node-id={node.id}
        data-node-type={node.type}
        data-status={node.status ?? 'idle'}
        data-selected={selected ? 'true' : undefined}
        data-dragging={draggingNodeId === node.id ? 'true' : undefined}
        data-focused={
          focusedItem?.kind === 'node' && focusedItem.id === node.id ? 'true' : undefined
        }
        role="button"
        tabIndex={tabIndexFor('node', node.id)}
        aria-label={title}
        aria-pressed={selected}
        onPointerDown={(event) => onNodePointerDown(event, node.id)}
        onClick={(event) => event.stopPropagation()}
        onFocus={() => setFocusedItem({ kind: 'node', id: node.id })}
        onKeyDown={(event) => handleItemKeydown(event, { kind: 'node', id: node.id })}
      >
        <div className="yd-flow-node-header">
          <span className="yd-flow-node-icon" aria-hidden="true">
            <YdIcon name={definition?.icon ?? 'blocks'} size={14} decorative />
          </span>
          <span className="yd-flow-node-title">{title}</span>
          {node.status && node.status !== 'idle' && (
            <span
              className={`yd-flow-status-dot yd-flow-status-${node.status}`}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="yd-flow-node-body">
          <code className="yd-flow-node-type">{node.type}</code>
          {node.message && <p className="yd-flow-node-message">{node.message}</p>}
          {typeof node.durationMs === 'number' && (
            <span className="yd-numeric yd-flow-node-duration">{node.durationMs} ms</span>
          )}
        </div>
      </div>
    )
  }

  function renderNodeMenuButton(node: YdWorkflowNode): ReactNode {
    if (readonly) return null
    const position = sanitizePosition(node.position)
    return (
      <button
        key={`menu:${node.id}`}
        type="button"
        className="yd-flow-node-menu-button"
        aria-label={t('flow.inspector')}
        title={displayNodeTitle(node, definitionMap.get(node.type), t)}
        aria-haspopup="menu"
        aria-expanded={menuNodeId === node.id}
        ref={(element) =>
          applyYdStyle(element, {
            left: `${position.x + NODE_WIDTH - 28}px`,
            top: `${position.y + 4}px`,
          })
        }
        onClick={(event) => {
          event.stopPropagation()
          openNodeMenu(node.id, event.currentTarget)
        }}
      >
        <YdIcon name="menu" size={14} decorative />
      </button>
    )
  }

  const menuNode = menuNodeId ? (nodeMap.get(menuNodeId) ?? null) : null

  return (
    <div
      ref={rootRef}
      className="yd-flow yd-flow-designer"
      data-readonly={readonly ? 'true' : undefined}
      role="region"
      aria-label={ariaLabel || t('flow.title')}
      onKeyDown={onRootKeydown}
    >
      <svg className="yd-flow-markers" width="0" height="0" aria-hidden="true">
        <defs>
          <marker
            id={`${uid}-arrow-end`}
            className="yd-flow-arrow-marker"
            viewBox="0 0 10 8"
            refX="10"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0 0 L10 4 L0 8 Z" fill="currentColor" />
          </marker>
          <marker
            id={`${uid}-arrow-start`}
            className="yd-flow-arrow-marker"
            viewBox="0 0 10 8"
            refX="0"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M10 0 L0 4 L10 8 Z" fill="currentColor" />
          </marker>
          <marker
            id={`${uid}-arrow-end-active`}
            className="yd-flow-arrow-marker yd-flow-arrow-marker-active"
            viewBox="0 0 10 8"
            refX="10"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0 0 L10 4 L0 8 Z" fill="currentColor" />
          </marker>
          <marker
            id={`${uid}-arrow-start-active`}
            className="yd-flow-arrow-marker yd-flow-arrow-marker-active"
            viewBox="0 0 10 8"
            refX="0"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M10 0 L0 4 L10 8 Z" fill="currentColor" />
          </marker>
        </defs>
      </svg>

      <header className="yd-flow-toolbar">
        <div className="yd-flow-toolbar-main">
          <span className="yd-flow-brand" aria-hidden="true">
            <YdIcon name="workflow" size={16} decorative />
          </span>
          <div className="yd-flow-name">
            <YdInput
              size="sm"
              value={graph.name}
              disabled={readonly}
              aria-label={t('flow.title')}
              onChange={(next) => {
                if (readonly) return
                commitGraph((current) => ({ ...current, name: next }), 'graph:name')
              }}
            />
          </div>
          <YdButton
            variant="ghost"
            tone="neutral"
            size="sm"
            icon="panel-left-close"
            iconOnly
            aria-label={t('flow.palette')}
            title={t('flow.palette')}
            onClick={() => setPaletteVisible((visible) => !visible)}
          />
          <YdButton
            variant="ghost"
            tone="neutral"
            size="sm"
            icon="panel-right"
            iconOnly
            aria-label={t('flow.inspector')}
            title={t('flow.inspector')}
            onClick={() => setInspectorVisible((visible) => !visible)}
          />
        </div>
        <div className="yd-flow-toolbar-actions">
          <div className="yd-flow-view-tools" role="group" aria-label={t('flow.canvas')}>
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="layout-grid"
              iconOnly
              aria-label={t('flow.auto_layout')}
              title={t('flow.auto_layout')}
              disabled={readonly}
              onClick={autoLayout}
            />
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="undo-2"
              iconOnly
              aria-label={t('flow.undo')}
              title={t('flow.undo')}
              disabled={readonly || historyCounts.undo === 0}
              onClick={undo}
            />
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="redo-2"
              iconOnly
              aria-label={t('flow.redo')}
              title={t('flow.redo')}
              disabled={readonly || historyCounts.redo === 0}
              onClick={redo}
            />
            <span className="yd-flow-toolbar-separator" aria-hidden="true" />
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="plus"
              iconOnly
              aria-label={t('flow.zoom_in')}
              title={t('flow.zoom_in')}
              onClick={() => zoomBy(ZOOM_STEP)}
            />
            <button
              type="button"
              className="yd-flow-zoom-value yd-numeric"
              aria-label={t('flow.reset_zoom')}
              title={t('flow.reset_zoom')}
              onClick={resetZoom}
            >
              {zoomPercent}%
            </button>
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="minus"
              iconOnly
              aria-label={t('flow.zoom_out')}
              title={t('flow.zoom_out')}
              onClick={() => zoomBy(1 / ZOOM_STEP)}
            />
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="target"
              iconOnly
              aria-label={t('flow.fit')}
              title={t('flow.fit')}
              onClick={fitToCanvas}
            />
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="map"
              iconOnly
              aria-label={t('flow.minimap')}
              title={t('flow.minimap')}
              aria-pressed={minimapVisible}
              onClick={() => setMinimapVisible((visible) => !visible)}
            />
          </div>
          <YdButton
            variant="outline"
            tone="neutral"
            size="sm"
            icon="circle-check"
            aria-label={t('flow.validate')}
            title={t('flow.validate')}
            onClick={() => {
              validate()
            }}
          >
            {t('flow.validate')}
            {errorCount > 0 && <YdBadge tone="danger" count={errorCount} />}
          </YdButton>
          <YdButton
            variant="ghost"
            tone="neutral"
            size="sm"
            icon="download"
            iconOnly
            aria-label={t('flow.export_json')}
            title={t('flow.export_json')}
            onClick={saveExport}
          />
          <YdButton
            variant="ghost"
            tone="neutral"
            size="sm"
            icon="upload"
            iconOnly
            aria-label={t('flow.import_json')}
            title={t('flow.import_json')}
            disabled={readonly}
            onClick={triggerImport}
          />
          {running ? (
            <YdButton
              variant="soft"
              tone="danger"
              size="sm"
              icon="circle-stop"
              aria-label={t('flow.stop')}
              onClick={stop}
            >
              {t('flow.stop')}
            </YdButton>
          ) : (
            <YdButton
              variant="solid"
              tone="primary"
              size="sm"
              icon="play"
              aria-label={t('flow.run')}
              title={errorCount > 0 ? t('flow.run_disabled') : undefined}
              disabled={readonly || errorCount > 0}
              onClick={() => {
                void run()
              }}
            >
              {t('flow.run')}
            </YdButton>
          )}
        </div>
      </header>

      <div
        className="yd-flow-body"
        data-palette={paletteVisible ? 'true' : 'false'}
        data-inspector={inspectorVisible ? 'true' : 'false'}
      >
        {paletteVisible && (
          <aside className="yd-flow-palette" aria-label={t('flow.palette')}>
            <div className="yd-flow-palette-search">
              <YdInput
                size="sm"
                value={query}
                prefixIcon="search"
                placeholder={t('flow.palette_search')}
                aria-label={t('flow.palette_search')}
                onChange={setQuery}
              />
            </div>
            <div className="yd-flow-palette-scroll">
              {paletteGroups.length === 0 && (
                <p className="yd-flow-palette-empty">{t('common.no_results')}</p>
              )}
              {paletteGroups.map((group) => (
                <section key={group.category} className="yd-flow-palette-group">
                  <p className="yd-menu-label">{group.label}</p>
                  {group.items.map((definition) => (
                    <button
                      key={definition.type}
                      type="button"
                      className="yd-flow-palette-item"
                      data-yd-definition={definition.type}
                      draggable={!readonly}
                      disabled={readonly}
                      onDragStart={(event) => onPaletteDragStart(event, definition.type)}
                      onClick={() => addNode(definition.type)}
                    >
                      <span
                        className="yd-flow-palette-icon"
                        aria-hidden="true"
                        ref={(element) =>
                          applyYdStyle(element, { '--yd-flow-accent': definition.color })
                        }
                      >
                        <YdIcon name={definition.icon} size={13} decorative />
                      </span>
                      <span className="yd-flow-palette-label">{t(definition.labelKey)}</span>
                    </button>
                  ))}
                </section>
              ))}
            </div>
            <p className="yd-flow-palette-hint">{t('flow.drop_hint')}</p>
          </aside>
        )}

        <div className="yd-flow-center">
          <div
            ref={canvasRef}
            className="yd-flow-canvas"
            role="group"
            aria-label={t('flow.canvas')}
            aria-busy={running ? 'true' : undefined}
            data-panning={panningCanvas ? 'true' : undefined}
            onDragOver={(event) => {
              if (!readonly) event.preventDefault()
            }}
            onDrop={onCanvasDrop}
            onClick={onCanvasClick}
            onPointerDown={onCanvasPointerDown}
          >
            <div
              className="yd-flow-stage"
              data-yd-canvas-bg="true"
              ref={(element) => {
                stageRef.current = element
                applyYdStyle(element, {
                  width: `${stageSize.width}px`,
                  height: `${stageSize.height}px`,
                  // All viewport geometry is CSSOM-applied for strict CSP. | 全部视口几何经 CSSOM 写入以符合严格 CSP。
                  transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
                })
              }}
            >
              <div className="yd-flow-grid" aria-hidden="true" data-yd-canvas-bg="true" />
              <svg className="yd-flow-edge-layer">
                {graph.edges.map((edge) => {
                  const path = edgePath(edge, nodeMap, definitionMap)
                  if (!path) return null
                  const active = selectedEdgeId === edge.id || edge.animated === true
                  const suffix = active ? '-active' : ''
                  const sourceTitle = nodeDisplayTitle(edge.source)
                  const targetTitle = nodeDisplayTitle(edge.target)
                  return (
                    <g
                      key={edge.id}
                      ref={(element) => {
                        if (element) edgeElements.current.set(edge.id, element)
                        else edgeElements.current.delete(edge.id)
                      }}
                      className="yd-flow-connection"
                      data-yd-edge-id={edge.id}
                      data-selected={selectedEdgeId === edge.id ? 'true' : undefined}
                      data-animated={edge.animated ? 'true' : undefined}
                      data-arrow={edge.arrow ?? 'end'}
                      role="button"
                      tabIndex={tabIndexFor('edge', edge.id)}
                      aria-label={`${t('flow.edge_label')}: ${sourceTitle} → ${targetTitle}`}
                      aria-pressed={selectedEdgeId === edge.id}
                      onFocus={() => setFocusedItem({ kind: 'edge', id: edge.id })}
                      onClick={(event) => {
                        event.stopPropagation()
                        selectEdge(edge.id)
                      }}
                      onKeyDown={(event) => handleItemKeydown(event, { kind: 'edge', id: edge.id })}
                    >
                      <path className="yd-flow-edge-hit" d={path} />
                      <path
                        className="yd-flow-edge-line"
                        d={path}
                        data-animated={edge.animated ? 'true' : undefined}
                        markerEnd={
                          edge.arrow === 'none' ? undefined : `url(#${uid}-arrow-end${suffix})`
                        }
                        markerStart={
                          edge.arrow === 'both' ? `url(#${uid}-arrow-start${suffix})` : undefined
                        }
                      />
                    </g>
                  )
                })}
              </svg>
              {graph.nodes.map(renderNode)}
              {graph.nodes.map((node) => (
                <Fragment key={`ports:${node.id}`}>{renderPorts(node)}</Fragment>
              ))}
              {graph.nodes.map(renderNodeMenuButton)}
            </div>
            {minimapVisible && minimapGeometry && (
              <div
                className="yd-flow-minimap"
                role="group"
                aria-label={t('flow.minimap')}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <div className="yd-flow-minimap-head">
                  <span className="yd-flow-minimap-title">{t('flow.minimap')}</span>
                  <button
                    type="button"
                    className="yd-flow-minimap-close"
                    aria-label={t('common.close')}
                    title={t('common.close')}
                    onClick={() => setMinimapVisible(false)}
                  >
                    <YdIcon name="x" size={11} decorative />
                  </button>
                </div>
                <svg
                  className="yd-flow-minimap-svg"
                  width={MINIMAP_WIDTH}
                  height={MINIMAP_HEIGHT}
                  viewBox={`0 0 ${MINIMAP_WIDTH} ${MINIMAP_HEIGHT}`}
                  aria-hidden="true"
                  focusable="false"
                  onPointerDown={onMinimapPointerDown}
                  onClick={onMinimapClick}
                >
                  {graph.nodes.map((node) => {
                    const position = sanitizePosition(node.position)
                    return (
                      <rect
                        key={`minimap:${node.id}`}
                        className="yd-flow-minimap-node"
                        data-selected={selectedNodeId === node.id ? 'true' : undefined}
                        x={
                          minimapGeometry.offsetX +
                          (position.x - minimapGeometry.minX) * minimapGeometry.scale
                        }
                        y={
                          minimapGeometry.offsetY +
                          (position.y - minimapGeometry.minY) * minimapGeometry.scale
                        }
                        width={Math.max(2, NODE_WIDTH * minimapGeometry.scale)}
                        height={Math.max(2, NODE_HEIGHT * minimapGeometry.scale)}
                        rx={1.5}
                      />
                    )
                  })}
                  {graph.edges.map((edge) => {
                    const source = nodeMap.get(edge.source)
                    const target = nodeMap.get(edge.target)
                    if (!source || !target) return null
                    const sourceDefinition = definitionMap.get(source.type)
                    const targetDefinition = definitionMap.get(target.type)
                    const outputs = sourceDefinition?.outputs ?? []
                    const inputs = targetDefinition?.inputs ?? []
                    const sourceIndex = Math.max(
                      0,
                      outputs.findIndex((port) => port.id === edge.sourcePort),
                    )
                    const targetIndex = Math.max(
                      0,
                      inputs.findIndex((port) => port.id === edge.targetPort),
                    )
                    const mapX = (x: number) =>
                      minimapGeometry.offsetX +
                      (x - minimapGeometry.minX) * minimapGeometry.scale
                    const mapY = (y: number) =>
                      minimapGeometry.offsetY +
                      (y - minimapGeometry.minY) * minimapGeometry.scale
                    return (
                      <line
                        key={`minimap-edge:${edge.id}`}
                        className="yd-flow-minimap-edge"
                        data-selected={selectedEdgeId === edge.id ? 'true' : undefined}
                        data-animated={edge.animated ? 'true' : undefined}
                        x1={mapX(sanitizeCoordinate(source.position.x) + NODE_WIDTH)}
                        y1={mapY(portCenterY(source, sourceIndex, outputs.length))}
                        x2={mapX(sanitizeCoordinate(target.position.x))}
                        y2={mapY(portCenterY(target, targetIndex, inputs.length))}
                      />
                    )
                  })}
                  <rect
                    className="yd-flow-minimap-viewport"
                    x={
                      minimapGeometry.offsetX +
                      (minimapGeometry.viewX - minimapGeometry.minX) * minimapGeometry.scale
                    }
                    y={
                      minimapGeometry.offsetY +
                      (minimapGeometry.viewY - minimapGeometry.minY) * minimapGeometry.scale
                    }
                    width={Math.max(2, minimapGeometry.viewWidth * minimapGeometry.scale)}
                    height={Math.max(2, minimapGeometry.viewHeight * minimapGeometry.scale)}
                  />
                </svg>
              </div>
            )}
            {readonly && (
              <div className="yd-flow-readonly-badge">
                <YdBadge tone="warning" variant="soft" label={t('flow.readonly')} />
              </div>
            )}
            {running && (
              <div className="yd-flow-running" role="status" aria-live="polite">
                <YdSpinner size={12} decorative />
                {t('flow.running')}
              </div>
            )}
            <p className="sr-only" role="status" aria-live="polite">
              {statusText}
            </p>
          </div>

          {runLog.length > 0 && (
            <section className="yd-flow-log" aria-label={t('flow.execution_log')}>
              <p className="yd-flow-log-title">{t('flow.execution_log')}</p>
              <div
                className="yd-flow-log-body"
                role="log"
                aria-live="polite"
                aria-relevant="additions"
              >
                {runLog.map((entry, index) => (
                  <p key={index} className="yd-flow-log-entry" data-level={entry.level}>
                    {entry.message}
                  </p>
                ))}
              </div>
            </section>
          )}
        </div>

        {inspectorVisible && (
          <aside className="yd-flow-inspector" aria-label={t('flow.inspector')}>
            <header className="yd-flow-inspector-header">
              <h3 className="yd-flow-inspector-title">
                {selectedEdge ? t('flow.edge_properties') : t('flow.inspector')}
              </h3>
              {selectedNode && (
                <YdBadge
                  tone={STATUS_TONES[selectedNode.status ?? 'idle']}
                  variant="soft"
                  label={t(`flow.${selectedNode.status ?? 'idle'}`)}
                />
              )}
            </header>

            {selectedEdge ? (
              <div className="yd-flow-inspector-scroll">
                <div className="yd-field">
                  <label className="yd-label" htmlFor={`${uid}-edge-arrow`}>
                    {t('flow.arrow_mode')}
                  </label>
                  <YdSelect
                    id={`${uid}-edge-arrow`}
                    value={selectedEdge.arrow ?? 'end'}
                    options={arrowOptions}
                    size="sm"
                    clearable={false}
                    disabled={readonly}
                    onChange={(next) => onArrowModeChange(selectedEdge, next)}
                  />
                </div>
                <div className="yd-field">
                  <YdSwitch
                    checked={selectedEdge.animated === true}
                    label={t('flow.animated')}
                    disabled={readonly}
                    onChange={(checked) => updateEdge(selectedEdge.id, { animated: checked })}
                  />
                  <p className="yd-hint">{t('flow.animated_hint')}</p>
                </div>
                <code className="yd-tag w-fit">{selectedEdge.id}</code>
                <div className="yd-flow-inspector-actions">
                  <YdButton
                    variant="ghost"
                    tone="danger"
                    size="xs"
                    icon="trash"
                    disabled={readonly}
                    onClick={() => removeEdge(selectedEdge.id)}
                  >
                    {t('flow.delete_edge')}
                  </YdButton>
                </div>
              </div>
            ) : !selectedNode ? (
              <p className="yd-flow-inspector-empty">{t('flow.inspector_empty')}</p>
            ) : (
              <div className="yd-flow-inspector-scroll">
                <div className="yd-field">
                  <label className="yd-label" htmlFor={`${uid}-node-title`}>
                    {t('flow.node_title')}
                  </label>
                  <YdInput
                    id={`${uid}-node-title`}
                    ref={titleInputRef}
                    size="sm"
                    value={selectedNode.title}
                    disabled={readonly}
                    onChange={(next) => updateNode(selectedNode.id, { title: next })}
                  />
                </div>
                <div className="yd-field">
                  <span className="yd-label">{t('flow.node_type')}</span>
                  <code className="yd-tag w-fit">{selectedNode.type}</code>
                </div>
                {selectedNode.message && (
                  <div className="yd-field">
                    <span className="yd-label">{t('flow.status')}</span>
                    <p
                      className={
                        selectedNode.status === 'failed' ? 'yd-hint text-danger' : 'yd-hint'
                      }
                    >
                      {selectedNode.message}
                    </p>
                  </div>
                )}
                {typeof selectedNode.durationMs === 'number' && (
                  <div className="yd-field">
                    <span className="yd-label">{t('flow.duration')}</span>
                    <span className="yd-numeric text-xs text-muted">
                      {selectedNode.durationMs} ms
                    </span>
                  </div>
                )}
                {selectedDefinition?.config.map((field, index) => {
                  const id = `${uid}-config-${selectedNode.id.replace(/[^a-zA-Z0-9_-]/g, '-')}-${index}`
                  const value = configValue(selectedNode, field)
                  const draftKey = jsonDraftKey(selectedNode.id, field.key)
                  return (
                    <div key={field.key} className="yd-field">
                      <label className="yd-label" htmlFor={id}>
                        {displayFieldLabel(field.labelKey)}
                        {field.required && <span className="text-danger"> *</span>}
                      </label>
                      {field.type === 'boolean' ? (
                        <YdSwitch
                          id={id}
                          checked={Boolean(value)}
                          label={displayFieldLabel(field.labelKey)}
                          disabled={readonly}
                          onChange={(checked) => updateConfig(selectedNode.id, field.key, checked)}
                        />
                      ) : field.type === 'select' ? (
                        <YdSelect
                          id={id}
                          value={String(value ?? '')}
                          options={(field.options ?? []).map((option) => ({
                            value: option.value,
                            label: optionLabel(option.labelKey),
                          }))}
                          size="sm"
                          clearable={false}
                          disabled={readonly}
                          onChange={(next) =>
                            updateConfig(
                              selectedNode.id,
                              field.key,
                              typeof next === 'string' || typeof next === 'number'
                                ? String(next)
                                : null,
                            )
                          }
                        />
                      ) : field.type === 'number' ? (
                        <YdInput
                          id={id}
                          type="number"
                          value={typeof value === 'number' ? value : Number(value ?? 0)}
                          size="sm"
                          min={field.min}
                          max={field.max}
                          disabled={readonly}
                          onChange={(next) => {
                            if (next === '') {
                              updateConfig(selectedNode.id, field.key, null)
                              return
                            }
                            const parsed = Number(next)
                            if (Number.isFinite(parsed)) {
                              updateConfig(selectedNode.id, field.key, parsed)
                            }
                          }}
                        />
                      ) : field.type === 'json' ? (
                        <>
                          <YdTextarea
                            id={id}
                            value={jsonDraft(selectedNode, field)}
                            rows={4}
                            invalid={Boolean(jsonErrors[draftKey])}
                            disabled={readonly}
                            onChange={(next) => updateJsonDraft(selectedNode, field, next)}
                          />
                          {jsonErrors[draftKey] && (
                            <p className="yd-error-text">{jsonErrors[draftKey]}</p>
                          )}
                        </>
                      ) : field.type === 'textarea' ? (
                        <YdTextarea
                          id={id}
                          value={String(value ?? '')}
                          rows={3}
                          disabled={readonly}
                          onChange={(next) => updateConfig(selectedNode.id, field.key, next)}
                        />
                      ) : (
                        <YdInput
                          id={id}
                          size="sm"
                          value={String(value ?? '')}
                          disabled={readonly}
                          onChange={(next) => updateConfig(selectedNode.id, field.key, next)}
                        />
                      )}
                    </div>
                  )
                })}
                {selectedDefinition && (
                  <div className="yd-flow-inspector-actions">
                    <YdButton
                      variant="ghost"
                      tone="neutral"
                      size="xs"
                      icon="copy"
                      disabled={readonly}
                      onClick={() => duplicateNode(selectedNode.id)}
                    >
                      {t('flow.duplicate')}
                    </YdButton>
                    <YdButton
                      variant="ghost"
                      tone="danger"
                      size="xs"
                      icon="trash"
                      disabled={readonly}
                      onClick={() => requestDeleteNodes([selectedNode.id])}
                    >
                      {t('flow.delete')}
                    </YdButton>
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {showIssues && (
        <section className="yd-flow-issues" aria-label={t('flow.validate')} aria-live="polite">
          <header className="yd-flow-issues-header">
            <span className="yd-flow-issues-summary">
              {visibleErrorCount > 0 && (
                <YdBadge
                  tone="danger"
                  variant="soft"
                  label={t('flow.errors', { count: visibleErrorCount })}
                />
              )}
              {visibleWarningCount > 0 && (
                <YdBadge
                  tone="warning"
                  variant="soft"
                  label={t('flow.warnings', { count: visibleWarningCount })}
                />
              )}
              {visibleErrorCount === 0 &&
                visibleWarningCount === 0 &&
                suppressedDiagnosticCount === 0 &&
                !importError && <span className="text-success">{t('flow.validation_passed')}</span>}
              {suppressedDiagnosticCount > 0 && (
                <span className="text-subtle" data-yd-diagnostics-suppressed="true">
                  {t('flow.diagnostics_filtered', { count: suppressedDiagnosticCount })}
                </span>
              )}
            </span>
            <button
              type="button"
              className="yd-flow-issues-close"
              aria-label={t('common.close')}
              onClick={() => setShowIssues(false)}
            >
              <YdIcon name="x" size={13} decorative />
            </button>
          </header>
          {importError && (
            <p className="yd-flow-import-error" role="alert">
              {importError}
            </p>
          )}
          <ul className="yd-flow-issue-list">
            {visibleImportWarnings.map((warning, index) => (
              <li key={`import-warning-${warning.message}-${index}`}>
                <p className="yd-flow-issue" data-severity="warning">
                  <YdIcon name="triangle-exclamation-point" size={12} decorative />
                  <span>{importWarningText(warning.message)}</span>
                </p>
              </li>
            ))}
            {visibleIssues.map((issue, index) => (
              <li
                key={`${issue.code}-${issue.nodeId ?? ''}-${issue.edgeId ?? ''}-${JSON.stringify(issue.params ?? {})}-${index}`}
              >
                <button
                  type="button"
                  className="yd-flow-issue"
                  data-severity={issue.severity}
                  onClick={() => selectIssue(issue)}
                >
                  <YdIcon
                    name={issue.severity === 'error' ? 'circle-x' : 'triangle-exclamation-point'}
                    size={12}
                    decorative
                  />
                  <span>{issueText(issue)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="yd-flow-footer">
        <span>
          {t('flow.nodes')}: <span className="yd-numeric">{graph.nodes.length}</span>
        </span>
        <span>
          {t('flow.edges')}: <span className="yd-numeric">{graph.edges.length}</span>
        </span>
        {notice && (
          <span className="yd-flow-notice" role="status" aria-live="polite">
            {notice}
          </span>
        )}
        <span className="yd-flow-footer-hint">{t('flow.canvas_hint')}</span>
      </footer>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label={t('flow.import_json')}
        onChange={(event) => {
          void onImportFile(event)
        }}
      />

      {menuNode && menuAnchor && (
        <div
          ref={(element) => {
            menuRef.current = element
            applyYdStyle(element, {
              left: `${menuAnchor.x}px`,
              top: `${menuAnchor.y}px`,
            })
          }}
          className="yd-flow-node-menu"
          role="menu"
          aria-label={t('flow.inspector')}
          aria-orientation="vertical"
          onKeyDown={onMenuKeydown}
        >
          <button
            type="button"
            className="yd-menu-item"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              const nodeId = menuNode.id
              closeNodeMenu(false)
              selectNode(nodeId)
              setInspectorVisible(true)
              requestAnimationFrame(() => {
                titleInputRef.current?.focus()
                titleInputRef.current?.select()
              })
            }}
          >
            {t('flow.rename')}
          </button>
          <button
            type="button"
            className="yd-menu-item"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              closeNodeMenu(false)
              duplicateNode(menuNode.id)
            }}
          >
            {t('flow.duplicate')}
          </button>
          <button
            type="button"
            className="yd-menu-item"
            role="menuitem"
            data-danger="true"
            tabIndex={-1}
            onClick={() => {
              closeNodeMenu(false)
              requestDeleteNodes([menuNode.id])
            }}
          >
            {t('flow.delete')}
          </button>
        </div>
      )}

      <YdConfirmDialog
        open={pendingDeleteIds !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteIds(null)
        }}
        title={t('flow.confirm_delete', { count: pendingDeleteIds?.length ?? 0 })}
        onConfirm={() => {
          const ids = pendingDeleteIds
          setPendingDeleteIds(null)
          if (ids) removeNodes(ids)
        }}
      />
    </div>
  )
}

/**
 * Native React workflow designer. The forwarded ref exposes viewport controls so
 * hosts can fit, zoom or persist the canvas without reaching into component state.
 * 原生 React 工作流设计器。转发 ref 暴露视口控制，宿主无需接触组件内部状态
 * 即可适应画布、缩放或持久化。
 */
export const YdWorkflowDesigner = forwardRef<
  YdWorkflowDesignerHandle,
  YdWorkflowDesignerProps
>(YdWorkflowDesignerInner)
YdWorkflowDesigner.displayName = 'YdWorkflowDesigner'
