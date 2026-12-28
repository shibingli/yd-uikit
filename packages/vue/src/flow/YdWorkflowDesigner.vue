<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Drag-and-drop workflow designer: palette, canvas, inspector, validation, execution and JSON I/O.
 * 拖拽式工作流设计器：节点面板、画布、属性检查、校验、执行与 JSON 导入导出。
 */
import {
  BUILTIN_WORKFLOW_NODES,
  autoLayoutWorkflow,
  createEmptyWorkflowGraph,
  createWorkflowDiagnostics,
  downloadText,
  filterWorkflowDiagnostics,
  hasWorkflowErrors,
  isTypingTarget,
  normalizeWorkflowGraph,
  runWorkflowGraph,
  serializeWorkflowGraph,
  validateWorkflowGraph,
  type WorkflowScriptFunction,
  type WorkflowScriptRuntime,
  type YdWorkflowArrowMode,
  type YdWorkflowDiagnosticFilter,
  type YdWorkflowExecutor,
  type YdWorkflowGraph,
  type YdWorkflowIssue,
  type YdWorkflowLoadDiagnostic,
  type YdWorkflowNodeDefinition,
  type YdWorkflowRunEvent,
  type YdWorkflowRunResult,
  type YdWorkflowValidationDiagnostic,
} from '@yd-uikit/headless'
import {
  BaklavaEditor,
  CLEAR_HISTORY_COMMAND,
  ZOOM_TO_FIT_GRAPH_COMMAND,
  useBaklava,
} from 'baklavajs/dist/esm/index.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, useId, watch } from 'vue'
import { useYdI18n } from '../config'
import YdBadge from '../components/primitives/YdBadge/YdBadge.vue'
import YdButton from '../components/primitives/YdButton/YdButton.vue'
import YdIcon from '../components/primitives/YdIcon/YdIcon.vue'
import YdInput from '../components/primitives/YdInput/YdInput.vue'
import YdSelect from '../components/forms/YdSelect/YdSelect.vue'
import YdSwitch from '../components/primitives/YdSwitch/YdSwitch.vue'
import YdTextarea from '../components/primitives/YdTextarea/YdTextarea.vue'
import YdSpinner from '../components/primitives/YdSpinner/YdSpinner.vue'
import YdConfirmDialog from '../components/feedback/YdConfirmDialog/YdConfirmDialog.vue'
import {
  applyWorkflowToBaklava,
  checkWorkflowConnection,
  cloneWorkflowConfig,
  createWorkflowNodeInstance,
  graphToWorkflow,
  registerWorkflowNodeTypes,
  safeJsonStringify,
  selectedWorkflowNode,
  workflowNodeSnapshot,
  type WorkflowConnection,
  type WorkflowNodeInstance,
} from './nodes'
import YdFlowConnection from './YdFlowConnection.vue'

const props = withDefaults(
  defineProps<{
    modelValue?: YdWorkflowGraph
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
    /** Shows the overview minimap; the toolbar toggle still controls it at runtime. | 显示概览迷你地图；运行时仍可用工具栏按钮切换。 */
    showMinimap?: boolean
    /**
     * Controlled canvas viewport in screen pixels: `x`/`y` translate the graph and `scale` zooms.
     * Use `update:viewport` or `viewport-change` to persist user navigation.
     * 受控画布视口（屏幕像素）：`x`/`y` 平移图，`scale` 缩放。
     * 通过 `update:viewport` 或 `viewport-change` 持久化用户导航。
     */
    viewport?: { scale: number; x: number; y: number }
    /**
     * Presentation-only filter for validation issues and load warnings. Return `false` to hide
     * a diagnostic from the panel and counts; run-blocking validation still uses every issue.
     * 仅用于展示的校验问题/加载警告过滤器。返回 `false` 时从面板与计数隐藏该诊断；
     * 运行阻断校验仍使用全部问题。
     */
    diagnosticFilter?: YdWorkflowDiagnosticFilter
    ariaLabel?: string
  }>(),
  {
    modelValue: undefined,
    definitions: undefined,
    executor: undefined,
    scriptRuntime: undefined,
    scriptFunctions: undefined,
    scriptTimeoutMs: undefined,
    scriptMemoryLimitMb: undefined,
    readonly: false,
    height: '42rem',
    showPalette: true,
    showInspector: true,
    showMinimap: true,
    viewport: undefined,
    diagnosticFilter: undefined,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{
  'update:modelValue': [graph: YdWorkflowGraph]
  change: [graph: YdWorkflowGraph]
  save: [graph: YdWorkflowGraph]
  validate: [issues: YdWorkflowIssue[]]
  'run-start': [graph: YdWorkflowGraph]
  run: [result: YdWorkflowRunResult]
  'node-select': [node: YdWorkflowGraph['nodes'][number] | null]
  'import-error': [message: string]
  /** Non-blocking load warnings (unknown nodes, rejected connections). | 非阻断加载警告（未知节点、被拒连线）。 */
  'import-warning': [warnings: string[]]
  /** Emitted with the screen-pixel viewport whenever panning, zooming or minimap navigation changes it. | 平移、缩放或迷你地图导航改变视口时以屏幕像素视口发出。 */
  'update:viewport': [viewport: { scale: number; x: number; y: number }]
  'viewport-change': [viewport: { scale: number; x: number; y: number }]
}>()

const { t } = useYdI18n()
const uid = useId()
const markerPrefix = `yd-flow-${uid}`
const edgeArrowId = `yd-flow-edge-arrow-${uid}`
const nodeTitleId = `yd-flow-node-title-${uid}`
const configFieldId = (key: string) => `yd-flow-config-${uid}-${key}`
const viewModel = useBaklava()
const graph = viewModel.displayedGraph
// Built-ins always participate; caller definitions override by type. | 内置定义始终生效；调用方按 type 覆盖。
const definitions = computed<YdWorkflowNodeDefinition[]>(() => {
  const merged = new Map<string, YdWorkflowNodeDefinition>(
    BUILTIN_WORKFLOW_NODES.map((definition) => [definition.type, definition]),
  )
  for (const definition of props.definitions ?? []) merged.set(definition.type, definition)
  return [...merged.values()]
})
const canvasRef = ref<HTMLElement | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const modelName = ref('')
const query = ref('')
const issues = ref<YdWorkflowIssue[]>([])
const warnings = ref<string[]>([])
const showIssues = ref(false)
// The host filter only hides presentation; run blocking and host events keep all issues.
// 宿主过滤器只影响展示；运行阻断与宿主事件仍保留全部问题。
const diagnostics = computed(() => createWorkflowDiagnostics(issues.value, warnings.value))
const visibleDiagnostics = computed(() =>
  filterWorkflowDiagnostics(diagnostics.value, props.diagnosticFilter),
)
const visibleIssues = computed(() =>
  visibleDiagnostics.value.filter(
    (diagnostic): diagnostic is YdWorkflowValidationDiagnostic => diagnostic.source === 'validation',
  ),
)
const visibleWarnings = computed(() =>
  visibleDiagnostics.value.filter(
    (diagnostic): diagnostic is YdWorkflowLoadDiagnostic => diagnostic.source === 'load',
  ),
)
const suppressedCount = computed(() => diagnostics.value.length - visibleDiagnostics.value.length)
const paletteVisible = ref(props.showPalette)
const inspectorVisible = ref(props.showInspector)
const running = ref(false)
const runLog = ref<Array<{ level: 'info' | 'warn' | 'error'; message: string }>>([])
const canvasStatusText = computed(() => {
  if (running.value) return t('flow.running')
  const last = runLog.value.length > 0 ? runLog.value[runLog.value.length - 1] : undefined
  return last?.message ?? ''
})
const jsonDrafts = ref<Record<string, string>>({})
const jsonErrors = ref<Record<string, string>>({})
// 5 MiB keeps a JSON import well inside the 500-node/2000-edge graph limits.
// 5 MiB 上限使 JSON 导入远低于 500 节点/2000 边限制。
const MAX_IMPORT_BYTES = 5 * 1024 * 1024
let abortController: AbortController | null = null
let runSequence = 0
let internalSignature = ''
let loadingModel = false
// Local mutation tracking: commit only after actual graph changes. | 本地变更跟踪：仅在实际图变化后提交。
let graphDirty = false
let lastCommittedName = ''
let lastLayoutSignature = ''
// Undo history is bounded so long editing sessions stay predictable.
// 撤销历史有上限，使长时间编辑保持可预期。
const HISTORY_LIMIT = 50
const HISTORY_COALESCE_MS = 800
// Minimap geometry mirrors the React designer: fixed SVG size and padding, screen-pixel viewport.
// 迷你地图几何与 React 设计器一致：固定 SVG 尺寸与留白、屏幕像素视口。
const MINIMAP_WIDTH = 168
const MINIMAP_HEIGHT = 112
const MINIMAP_PADDING = 10
const FALLBACK_CANVAS_WIDTH = 800
const FALLBACK_CANVAS_HEIGHT = 600
const MAX_NODE_COORDINATE = 1e6
const MAX_PANNING = 1e6
const MIN_ZOOM = 0.25
const MAX_ZOOM = 2
const NODE_WIDTH = 240
const NODE_HEIGHT = 96
let undoStack: YdWorkflowGraph[] = []
let redoStack: YdWorkflowGraph[] = []
let lastHistoryKey: string | null = null
let lastHistoryAt = 0
let pendingConnectionSnapshot: YdWorkflowGraph | null = null
// A rejected connection rolls back through remove events that must not become undo steps.
// 被拒连线通过移除事件回滚，这些事件不得成为撤销步骤。
let suppressHistoryWrites = false
// Removing a node also removes its connections; those belong to the node's own undo step.
// 移除节点会连带移除连线；这些连线属于节点自身的一步撤销。
let suppressConnectionHistory = false
const undoCount = ref(0)
const redoCount = ref(0)
// Node drags are tracked from pointer-down until the window-level pointer-up.
// 从指针按下到 window 级指针抬起期间跟踪节点拖拽。
let dragState: {
  pointerId: number
  snapshot: YdWorkflowGraph
  fingerprint: string
  moved: boolean
} | null = null
// External model sync is coalesced into one deferred signature pass. | 外部模型同步合并为一次延迟签名。
let externalCheckQueued = false
let externalCheckOwned = false
let lastEmittedModel: YdWorkflowGraph | null = null
let disposed = false

interface WorkflowViewport {
  scale: number
  x: number
  y: number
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

interface MinimapNodeView {
  id: string
  x: number
  y: number
  width: number
  height: number
  selected: boolean
}

interface MinimapEdgeView {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
  selected: boolean
  animated: boolean
}

const canvasSize = ref({ width: 0, height: 0 })
const minimapVisible = ref(props.showMinimap)
let resizeObserver: ResizeObserver | null = null
let minimapDragCleanup: (() => void) | null = null
// Last viewport represented in Baklava; used to drop echoes from controlled props.
// 最近一次体现在 Baklava 中的视口；用于丢弃受控属性的回声。
let lastViewport: WorkflowViewport = { scale: 1, x: 0, y: 0 }

/** Clamps a node coordinate to the finite designer range. | 将节点坐标钳制到有限的设计器范围。 */
function sanitizeCoordinate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.min(MAX_NODE_COORDINATE, Math.max(-MAX_NODE_COORDINATE, value))
}

/** Clamps Baklava panning so extreme navigation never overflows. | 钳制 Baklava 平移量，避免极端导航溢出。 */
function clampPanning(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(MAX_PANNING, Math.max(-MAX_PANNING, value))
}

function sanitizeScale(value: unknown, fallback: number): number {
  const scale = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale))
}

/** Sanitises host viewport values so NaN/Infinity never reach Baklava or the DOM. | 清洗宿主视口值，NaN/Infinity 不会进入 Baklava 或 DOM。 */
function sanitizeViewport(
  value: Partial<WorkflowViewport> | null | undefined,
  fallback: WorkflowViewport,
): WorkflowViewport {
  return {
    scale: sanitizeScale(value?.scale, fallback.scale),
    x:
      typeof value?.x === 'number' && Number.isFinite(value.x)
        ? Math.min(MAX_PANNING * MAX_ZOOM, Math.max(-MAX_PANNING * MAX_ZOOM, value.x))
        : fallback.x,
    y:
      typeof value?.y === 'number' && Number.isFinite(value.y)
        ? Math.min(MAX_PANNING * MAX_ZOOM, Math.max(-MAX_PANNING * MAX_ZOOM, value.y))
        : fallback.y,
  }
}

function sameViewport(left: WorkflowViewport, right: WorkflowViewport): boolean {
  return (
    Math.abs(left.scale - right.scale) < 0.0001 &&
    Math.abs(left.x - right.x) < 0.0001 &&
    Math.abs(left.y - right.y) < 0.0001
  )
}

/** Reads Baklava scaling/panning as screen-pixel translation. | 将 Baklava 缩放/平移读取为屏幕像素位移。 */
function readViewport(): WorkflowViewport {
  const scale = sanitizeScale(graph.scaling, 1)
  const panning = graph.panning
  const x = typeof panning?.x === 'number' ? clampPanning(panning.x) : 0
  const y = typeof panning?.y === 'number' ? clampPanning(panning.y) : 0
  return { scale, x: x * scale, y: y * scale }
}

/** Applies a screen-pixel viewport to Baklava and returns the sanitised result. | 将屏幕像素视口应用到 Baklava 并返回清洗后的结果。 */
function applyViewport(next: WorkflowViewport): WorkflowViewport {
  const scale = sanitizeScale(next.scale, sanitizeScale(graph.scaling, 1))
  const panningX = clampPanning(next.x / scale)
  const panningY = clampPanning(next.y / scale)
  graph.scaling = scale
  graph.panning = { x: panningX, y: panningY }
  return { scale, x: panningX * scale, y: panningY * scale }
}

function canvasMetrics(): { width: number; height: number } {
  const rect = canvasRef.value?.getBoundingClientRect()
  if (rect && rect.width > 0 && rect.height > 0) {
    return { width: rect.width, height: rect.height }
  }
  if (canvasSize.value.width > 0 && canvasSize.value.height > 0) return { ...canvasSize.value }
  return { width: FALLBACK_CANVAS_WIDTH, height: FALLBACK_CANVAS_HEIGHT }
}

function measureCanvas(): void {
  const rect = canvasRef.value?.getBoundingClientRect()
  const width = rect ? Math.max(0, Math.round(rect.width)) : 0
  const height = rect ? Math.max(0, Math.round(rect.height)) : 0
  if (width === canvasSize.value.width && height === canvasSize.value.height) return
  canvasSize.value = { width, height }
}

/** Rendered rectangle for one node, using its resized width when present. | 单个节点的渲染矩形；存在缩放宽度时优先使用。 */
function nodeRect(node: WorkflowNodeInstance): {
  x: number
  y: number
  width: number
  height: number
} {
  const rawWidth = typeof node.width === 'number' && Number.isFinite(node.width) ? node.width : NODE_WIDTH
  return {
    x: sanitizeCoordinate(node.position?.x),
    y: sanitizeCoordinate(node.position?.y),
    width: Math.min(MAX_NODE_COORDINATE, Math.max(1, rawWidth)),
    height: NODE_HEIGHT,
  }
}

function connectionEndpointNode(
  connection: WorkflowConnection,
  side: 'from' | 'to',
): WorkflowNodeInstance | null {
  const intf = side === 'from' ? connection.from : connection.to
  const portsKey = side === 'from' ? 'outputs' : 'inputs'
  // Resolve by interface identity first: ids may be replaced after construction.
  // 优先按接口对象身份解析：ID 可能在构造后被替换。
  for (const raw of graph.nodes) {
    const node = raw as WorkflowNodeInstance
    const ports: unknown[] = Object.values(node[portsKey])
    if (ports.includes(intf)) return node
  }
  const fallback = graph.findNodeById(intf.nodeId) as WorkflowNodeInstance | undefined
  return fallback ?? null
}

/*
 * Minimap geometry is computed in SVG pixels so node rects, edges and the viewport
 * rectangle share one mapping. Click handlers invert the same mapping.
 * 迷你地图几何以 SVG 像素计算，节点矩形、连线与视口矩形共用同一映射；
 * 点击处理器按同一映射反算图坐标。
 */
const minimapGeometry = computed<MinimapGeometry | null>(() => {
  const nodes = graph.nodes as WorkflowNodeInstance[]
  if (nodes.length === 0) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const node of nodes) {
    const rect = nodeRect(node)
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }
  const contentWidth = Math.max(1, maxX - minX)
  const contentHeight = Math.max(1, maxY - minY)
  const innerWidth = MINIMAP_WIDTH - MINIMAP_PADDING * 2
  const innerHeight = MINIMAP_HEIGHT - MINIMAP_PADDING * 2
  const scale = Math.min(innerWidth / contentWidth, innerHeight / contentHeight)
  const offsetX = (MINIMAP_WIDTH - contentWidth * scale) / 2
  const offsetY = (MINIMAP_HEIGHT - contentHeight * scale) / 2
  const { width, height } = canvasMetrics()
  const viewport = readViewport()
  return {
    minX,
    minY,
    scale,
    offsetX,
    offsetY,
    viewX: -viewport.x / viewport.scale,
    viewY: -viewport.y / viewport.scale,
    viewWidth: width / viewport.scale,
    viewHeight: height / viewport.scale,
  }
})

const minimapNodes = computed<MinimapNodeView[]>(() => {
  const geometry = minimapGeometry.value
  if (!geometry) return []
  const selectedIds = new Set(graph.selectedNodes.map((node) => node.id))
  return (graph.nodes as WorkflowNodeInstance[]).map((node) => {
    const rect = nodeRect(node)
    return {
      id: node.id,
      x: geometry.offsetX + (rect.x - geometry.minX) * geometry.scale,
      y: geometry.offsetY + (rect.y - geometry.minY) * geometry.scale,
      width: Math.max(2, rect.width * geometry.scale),
      height: Math.max(2, rect.height * geometry.scale),
      selected: selectedIds.has(node.id),
    }
  })
})

const minimapEdges = computed<MinimapEdgeView[]>(() => {
  const geometry = minimapGeometry.value
  if (!geometry) return []
  const edges: MinimapEdgeView[] = []
  for (const connection of graph.connections) {
    const source = connectionEndpointNode(connection as WorkflowConnection, 'from')
    const target = connectionEndpointNode(connection as WorkflowConnection, 'to')
    if (!source || !target) continue
    const sourceRect = nodeRect(source)
    const targetRect = nodeRect(target)
    const setting = edgeSetting(connection.id)
    edges.push({
      id: connection.id,
      x1: geometry.offsetX + (sourceRect.x + sourceRect.width - geometry.minX) * geometry.scale,
      y1:
        geometry.offsetY +
        (sourceRect.y + sourceRect.height / 2 - geometry.minY) * geometry.scale,
      x2: geometry.offsetX + (targetRect.x - geometry.minX) * geometry.scale,
      y2:
        geometry.offsetY +
        (targetRect.y + targetRect.height / 2 - geometry.minY) * geometry.scale,
      selected: selectedEdgeId.value === connection.id,
      animated: setting.animated,
    })
  }
  return edges
})

const minimapViewport = computed<{ x: number; y: number; width: number; height: number } | null>(() => {
  const geometry = minimapGeometry.value
  if (!geometry) return null
  return {
    x: geometry.offsetX + (geometry.viewX - geometry.minX) * geometry.scale,
    y: geometry.offsetY + (geometry.viewY - geometry.minY) * geometry.scale,
    width: Math.max(2, geometry.viewWidth * geometry.scale),
    height: Math.max(2, geometry.viewHeight * geometry.scale),
  }
})

/** Maps a minimap-local client point to graph coordinates. | 将迷你地图局部客户端点映射为图坐标。 */
function minimapGraphPoint(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  const geometry = minimapGeometry.value
  if (!geometry) return null
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const localX = (clientX - rect.left) * (MINIMAP_WIDTH / rect.width)
  const localY = (clientY - rect.top) * (MINIMAP_HEIGHT / rect.height)
  const x = geometry.minX + (localX - geometry.offsetX) / geometry.scale
  const y = geometry.minY + (localY - geometry.offsetY) / geometry.scale
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

/** Centres the viewport on a graph point without changing zoom. | 在不改变缩放的情况下将视口居中到图坐标点。 */
function centerViewportAt(x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  const { width, height } = canvasMetrics()
  const scale = sanitizeScale(graph.scaling, 1)
  applyViewport({
    scale,
    x: width / 2 - x * scale,
    y: height / 2 - y * scale,
  })
}

/** Centres on the bounding box of all nodes for keyboard activation. | 键盘激活时居中到全部节点的边界框。 */
function centerViewportOnContent(): void {
  const nodes = graph.nodes as WorkflowNodeInstance[]
  if (nodes.length === 0) return
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const node of nodes) {
    const rect = nodeRect(node)
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }
  centerViewportAt((minX + maxX) / 2, (minY + maxY) / 2)
}

function removeMinimapDragListeners(): void {
  minimapDragCleanup?.()
  minimapDragCleanup = null
}

function onMinimapPointerDown(event: PointerEvent): void {
  if (typeof event.button === 'number' && event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  const svg = event.currentTarget
  if (!(svg instanceof SVGSVGElement)) return
  const point = minimapGraphPoint(svg, event.clientX, event.clientY)
  if (!point) return
  const pointerId = event.pointerId
  centerViewportAt(point.x, point.y)
  removeMinimapDragListeners()
  const onMove = (native: PointerEvent): void => {
    // Another pointer must not steer minimap navigation. | 其他指针不得操控迷你地图导航。
    if (typeof native.pointerId === 'number' && native.pointerId !== pointerId) return
    if (native.buttons === 0) {
      cleanup()
      return
    }
    const next = minimapGraphPoint(svg, native.clientX, native.clientY)
    if (next) centerViewportAt(next.x, next.y)
  }
  const onUp = (native: PointerEvent): void => {
    if (typeof native.pointerId === 'number' && native.pointerId !== pointerId) return
    cleanup()
  }
  const cleanup = (): void => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    if (minimapDragCleanup === cleanup) minimapDragCleanup = null
  }
  minimapDragCleanup = cleanup
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

function onMinimapClick(event: MouseEvent): void {
  event.stopPropagation()
  const svg = event.currentTarget
  if (!(svg instanceof SVGSVGElement)) return
  const point = minimapGraphPoint(svg, event.clientX, event.clientY)
  if (point) centerViewportAt(point.x, point.y)
}

function onMinimapKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  event.stopPropagation()
  centerViewportOnContent()
}

// Emit viewport changes from panning, zooming, fitting and minimap navigation. Echoes of a
// controlled prop are dropped because `lastViewport` already represents the applied values.
// 在平移、缩放、适应与迷你地图导航后发出视口变化。
// 受控属性的回声会因 `lastViewport` 已表示应用值而被丢弃。
watch(
  () => [graph.scaling, graph.panning?.x, graph.panning?.y] as const,
  () => {
    if (disposed) return
    const current = readViewport()
    if (sameViewport(current, lastViewport)) return
    lastViewport = current
    emit('update:viewport', { ...current })
    emit('viewport-change', { ...current })
  },
)

watch(
  () => props.viewport,
  (value) => {
    if (!value) return
    const next = sanitizeViewport(value, lastViewport)
    if (sameViewport(next, lastViewport)) return
    lastViewport = applyViewport(next)
  },
  { deep: true },
)

watch(
  () => props.showMinimap,
  (value) => {
    minimapVisible.value = value
  },
)

// Injecting or removing the runtime refreshes validation hints without touching the graph.
// 注入或移除运行时只刷新校验提示，绝不改动图。
watch(
  () => props.scriptRuntime,
  () => {
    if (disposed || loadingModel) return
    issues.value = validateModel(currentModel())
  },
)

/**
 * Aborts the active run and advances the generation so stale events and results are ignored.
 * A stopped run is different: `stop()` aborts without advancing the generation, so the current
 * run can still emit its cancelled result and commit its final statuses.
 * 中止当前运行并递增代次，使过期事件与结果被忽略。
 * 停止运行不同：`stop()` 只中止信号、不递增代次，当前运行仍可发出取消结果并提交最终状态。
 */
function cancelActiveRun(): void {
  abortController?.abort()
  abortController = null
  runSequence += 1
  running.value = false
}

const settings = viewModel.settings
settings.toolbar.enabled = false
settings.palette.enabled = false
settings.sidebar.enabled = false
settings.contextMenu.enabled = false
settings.enableMinimap = false
settings.displayValueOnHover = false
settings.nodes.defaultWidth = 240
settings.nodes.minWidth = 200
settings.nodes.maxWidth = 420
settings.panZoom.minScale = 0.25
settings.panZoom.maxScale = 2
viewModel.history.maxSteps = 50
registerWorkflowNodeTypes(viewModel.editor, definitions.value)
// Late-bound custom catalogues register their new types without touching existing nodes.
// 后置的自定义目录只注册新类型，不影响已有节点。
watch(
  definitions,
  (next) => registerWorkflowNodeTypes(viewModel.editor, next),
  { deep: true },
)
// Switching to read-only during a run cancels it through the same abort path as Stop.
// 运行期间切换为只读时，通过与“停止”相同的 abort 路径取消运行。
watch(
  () => props.readonly,
  (value) => {
    if (!value) return
    closeMenu()
    removeDragListeners()
    dragState = null
    if (running.value) stop()
  },
)

const hookToken = Symbol('ydWorkflowStatusHook')
let nodeMenu: HTMLElement | null = null
let closeNodeMenu: (() => void) | null = null
let menuReturnFocus: HTMLElement | null = null
// Menu triggers live beside their node, never inside the role="button" node wrapper.
// 菜单触发器位于节点旁，绝不嵌在 role="button" 的节点包装器内部。
const nodeMenuButtons = new WeakMap<object, HTMLButtonElement>()

type MenuNode = {
  id: string
  title: string
  type: string
}

/** Closes the menu and optionally returns focus to the element that opened it. | 关闭菜单，可选归还焦点到打开它的元素。 */
function closeMenu(restoreFocus = false): void {
  const returnTarget = menuReturnFocus
  menuReturnFocus = null
  returnTarget?.setAttribute('aria-expanded', 'false')
  closeNodeMenu?.()
  closeNodeMenu = null
  nodeMenu?.remove()
  nodeMenu = null
  if (restoreFocus) returnTarget?.focus()
}

function selectNodeForInspector(node: { id: string }): void {
  const instance = graph.findNodeById(node.id)
  if (instance) {
    selectedEdgeId.value = null
    graph.selectedNodes = [instance]
    focusedItem.value = { kind: 'node', id: node.id }
    refreshRovingTabIndex()
  }
}

/**
 * Keyboard contract: opening moves focus to the first menu item, ArrowUp/ArrowDown rove,
 * Home/End jump, and Escape closes the menu and restores focus to the trigger.
 * 键盘契约：打开后聚焦首项，方向键上下漫游，Home/End 跳转，Escape 关闭菜单并将焦点归还触发器。
 */
function openNodeMenu(
  node: MenuNode,
  clientX: number,
  clientY: number,
  trigger?: HTMLElement,
): void {
  if (props.readonly) return
  closeMenu()
  menuReturnFocus = trigger ?? null
  trigger?.setAttribute('aria-expanded', 'true')
  const menu = document.createElement('div')
  menu.className = 'yd-flow-node-menu'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', t('flow.inspector'))
  menu.setAttribute('aria-orientation', 'vertical')
  menu.style.left = `${Math.min(clientX, window.innerWidth - 190)}px`
  menu.style.top = `${Math.min(clientY, window.innerHeight - 140)}px`

  const items: Array<{ label: string; action: () => void; danger?: boolean }> = [
    {
      label: t('flow.rename'),
      action: () => {
        inspectorVisible.value = true
        selectNodeForInspector(node)
        void nextTick(() => {
          const input = canvasRef.value?.parentElement?.querySelector<HTMLInputElement>(`#${nodeTitleId}`) ??
            document.querySelector<HTMLInputElement>(`#${nodeTitleId}`)
          input?.focus()
          input?.select()
        })
      },
    },
    {
      label: t('flow.duplicate'),
      action: () => {
        selectNodeForInspector(node)
        duplicateSelected()
      },
    },
    {
      label: t('flow.delete'),
      danger: true,
      action: () => {
        const instance = graph.findNodeById(node.id)
        if (instance) graph.removeNode(instance)
        commitGraph()
      },
    },
  ]

  for (const item of items) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'yd-menu-item'
    button.setAttribute('role', 'menuitem')
    button.tabIndex = -1
    if (item.danger) button.dataset.danger = 'true'
    button.textContent = item.label
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
      item.action()
    })
    menu.appendChild(button)
  }

  const menuButtons = (): HTMLButtonElement[] =>
    [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
  const focusAt = (index: number): void => {
    const buttons = menuButtons()
    if (buttons.length === 0) return
    const targetIndex = ((index % buttons.length) + buttons.length) % buttons.length
    for (const [buttonIndex, button] of buttons.entries()) {
      button.tabIndex = buttonIndex === targetIndex ? 0 : -1
    }
    buttons[targetIndex]?.focus()
  }
  const onMenuKeydown = (event: KeyboardEvent): void => {
    const buttons = menuButtons()
    const current = buttons.findIndex((button) => button === document.activeElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      focusAt(current + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      focusAt(current - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      event.stopPropagation()
      focusAt(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      focusAt(buttons.length - 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
    }
  }
  menu.addEventListener('keydown', onMenuKeydown)

  document.body.appendChild(menu)
  nodeMenu = menu
  // Opening the menu moves focus to its first item. | 打开菜单即聚焦首项。
  focusAt(0)

  const onPointerDown = (event: PointerEvent): void => {
    if (event.target instanceof Node && menu.contains(event.target)) return
    closeMenu()
  }
  const onKeydown = (event: KeyboardEvent): void => {
    // Only handle Escape when focus escaped the menu; the menu handler owns in-menu Esc.
    // 仅当焦点在菜单外时处理 Escape；菜单内 Esc 由菜单处理器负责。
    if (event.key === 'Escape') closeMenu(true)
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeydown)
  const removeMenuListeners = (): void => {
    menu.removeEventListener('keydown', onMenuKeydown)
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeydown)
  }
  closeNodeMenu = removeMenuListeners
}

viewModel.hooks.renderNode.subscribe(hookToken, ({ node, el }) => {
  const instance = node as WorkflowNodeInstance
  el.dataset.status = instance.status ?? 'idle'
  el.dataset.nodeType = node.type
  el.dataset.ydNodeId = instance.id
  // Roving tabindex keeps one node reachable with Tab; arrow keys move within the group.
  // 漫游 tabindex 使 Tab 只落到一个节点，方向键在组内移动。
  el.tabIndex = itemTabIndex('node', instance.id)
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', nodeDisplayTitle(instance.id))
  el.setAttribute('aria-pressed', graph.selectedNodes.some((selected) => selected.id === instance.id) ? 'true' : 'false')
  if (el.dataset.ydKeyboardBound !== 'true') {
    el.dataset.ydKeyboardBound = 'true'
    // Read the id from the live element: Baklava may recycle a node element across renders.
    // 从实时元素读取 ID：Baklava 可能在多次渲染间复用节点元素。
    const liveNodeId = (): string => el.dataset.ydNodeId ?? instance.id
    el.addEventListener('keydown', (event) => {
      handleItemKeydown(event, { kind: 'node', id: liveNodeId() })
    })
    el.addEventListener('focus', () => {
      focusedItem.value = { kind: 'node', id: liveNodeId() }
      refreshRovingTabIndex()
    })
    el.addEventListener('pointerdown', () => {
      focusedItem.value = { kind: 'node', id: liveNodeId() }
    })
  }

  // Replace Baklava's hard-coded English kebab menu with a localised, body-level menu.
  // The trigger is a sibling of the node so it never nests an interactive control in
  // the focusable role="button" node wrapper.
  // 用本地化、挂载到 body 的菜单替换 Baklava 硬编码英文菜单。
  // 触发器是节点的兄弟元素，避免在可聚焦的 role="button" 节点包装器内嵌套交互控件。
  const host = el.parentElement
  if (host) {
    let button = nodeMenuButtons.get(instance)
    if (!button) {
      const created = document.createElement('button')
      created.type = 'button'
      created.className = 'yd-flow-node-menu-button'
      created.dataset.ydNodeId = instance.id
      created.setAttribute('aria-label', t('flow.inspector'))
      created.setAttribute('aria-haspopup', 'menu')
      created.setAttribute('aria-expanded', 'false')
      created.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>'
      created.addEventListener('pointerdown', (event) => event.stopPropagation())
      created.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const rect = created.getBoundingClientRect()
        openNodeMenu(node as MenuNode, rect.right - 160, rect.bottom + 4, created)
      })
      nodeMenuButtons.set(instance, created)
      button = created
    }
    button.dataset.ydNodeId = instance.id
    if (button.parentElement !== host) host.appendChild(button)
    // Keep the sibling trigger anchored to the node's top-right corner through drags.
    // 拖动过程中让兄弟触发器始终锚定在节点右上角。
    const width =
      typeof instance.width === 'number' ? instance.width : viewModel.settings.nodes.defaultWidth
    const top = Number.parseFloat(el.style.top) || instance.position?.y || 0
    const left = Number.parseFloat(el.style.left) || instance.position?.x || 0
    button.style.top = `${top + 4}px`
    button.style.left = `${left + (typeof width === 'number' ? width : 240) - 6}px`
    button.style.transform = 'translateX(-100%)'
  }
  const title = el.querySelector<HTMLElement>('.__title')
  if (title && title.dataset.ydMenuBound !== 'true') {
    title.dataset.ydMenuBound = 'true'
    title.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      event.stopPropagation()
      openNodeMenu(node as MenuNode, event.clientX, event.clientY, el)
    })
  }
  return { node, el }
})

const eventTokens: symbol[] = []
function bindGraphEvent(
  target: { subscribe: (token: symbol, callback: () => void) => void },
): void {
  const token = Symbol('ydWorkflowGraphEvent')
  target.subscribe(token, () => {
    // Read-only graphs come from the caller; never emit local mutations. | 只读图来自调用方；不得回传本地变更。
    if (props.readonly) return
    graphDirty = true
    commitGraph()
  })
  eventTokens.push(token)
}
bindGraphEvent(graph.events.addNode)
bindGraphEvent(graph.events.removeNode)
bindGraphEvent(graph.events.removeConnection)

// Node removal also removes its out-of-wrapper menu trigger. | 节点移除时同步移除其外置菜单触发器。
const nodeMenuCleanupToken = Symbol('ydWorkflowNodeMenuCleanup')
graph.events.removeNode.subscribe(nodeMenuCleanupToken, (removed) => {
  const button = nodeMenuButtons.get(removed)
  if (button) {
    button.remove()
    nodeMenuButtons.delete(removed)
    return
  }
  // Reactive proxies may differ by identity; fall back to the live node id.
  // 响应式代理可能身份不同；回退到实时节点 ID 匹配。
  const id = (removed as WorkflowNodeInstance).id
  if (graph.nodes.some((node) => node.id === id)) return
  for (const candidate of canvasRef.value?.querySelectorAll<HTMLButtonElement>(
    '.yd-flow-node-menu-button',
  ) ?? []) {
    if (candidate.dataset.ydNodeId === id) candidate.remove()
  }
})
eventTokens.push(nodeMenuCleanupToken)

// Structural mutations record their pre-change model from the preventable "before" events.
// Connection additions are stashed first: a rejected connection rolls back and must not
// leave a phantom undo step.
// 结构性变更通过可阻止的 before 事件记录变更前模型。
// 连线新增先暂存快照：被拒连线会回滚，不得留下虚假撤销步骤。
const historyTokens: symbol[] = []
function bindHistoryEvent(
  target: { subscribe: (token: symbol, callback: () => void) => void },
  callback: () => void,
): void {
  const token = Symbol('ydWorkflowHistoryEvent')
  target.subscribe(token, () => {
    if (props.readonly || loadingModel || disposed || suppressHistoryWrites) return
    callback()
  })
  historyTokens.push(token)
}
bindHistoryEvent(graph.events.beforeAddNode, () => {
  pendingConnectionSnapshot = null
  recordHistory(currentModel())
})
bindHistoryEvent(graph.events.beforeRemoveNode, () => {
  pendingConnectionSnapshot = null
  // Consecutive removals (multi-select deletion) coalesce into one undo step.
  // 连续移除（多选删除）合并为一步撤销。
  recordHistory(currentModel(), 'remove-node')
  // Connection removals triggered by this node removal are synchronous; skip them.
  // 该节点移除触发的连线移除是同步的；跳过它们。
  suppressConnectionHistory = true
  queueMicrotask(() => {
    suppressConnectionHistory = false
  })
})
bindHistoryEvent(graph.events.beforeAddConnection, () => {
  if (props.readonly || loadingModel || disposed) {
    pendingConnectionSnapshot = null
    return
  }
  pendingConnectionSnapshot = currentModel()
})
bindHistoryEvent(graph.events.beforeRemoveConnection, () => {
  if (suppressConnectionHistory) return
  pendingConnectionSnapshot = null
  recordHistory(currentModel())
})

// Establish-time validation: the shared validator checks cycles, cardinality, port types and
// self-loops. Invalid connections are rolled back and surfaced as a visible warning.
// 建立时校验：共享校验器检查环路、基数、端口类型与自环。非法连线回滚并显示可见警告。
const connectionValidationToken = Symbol('ydWorkflowConnectionValidation')
graph.events.addConnection.subscribe(connectionValidationToken, (connection) => {
  if (props.readonly || loadingModel) return
  // Rollback removals are bookkeeping, not user edits. | 回滚移除属于内部账务，不是用户编辑。
  suppressHistoryWrites = true
  let rejected: YdWorkflowIssue[]
  try {
    rejected = checkWorkflowConnection(viewModel, connection.id, definitions.value)
  } finally {
    suppressHistoryWrites = false
  }
  if (rejected.length > 0) {
    pendingConnectionSnapshot = null
  } else if (pendingConnectionSnapshot) {
    recordHistory(pendingConnectionSnapshot)
    pendingConnectionSnapshot = null
  }
  graphDirty = true
  commitGraph()
  if (rejected.length > 0) {
    warnings.value = [...warnings.value, `connection_rejected:${connection.id}`]
    showIssues.value = true
  }
  refreshRovingTabIndex()
})
eventTokens.push(connectionValidationToken)

const selectedNode = computed(() => selectedWorkflowNode(viewModel))
const selectedEdgeId = ref<string | null>(null)

type FocusedWorkflowItem =
  | { kind: 'node'; id: string }
  | { kind: 'edge'; id: string }

const focusedItem = ref<FocusedWorkflowItem | null>(null)

function sameFocusedItem(
  left: FocusedWorkflowItem | null,
  right: FocusedWorkflowItem | null,
): boolean {
  return left !== null && right !== null && left.kind === right.kind && left.id === right.id
}

/** Nodes first, then connections: the deterministic roving order for arrow keys. | 先节点后连线：方向键的确定性漫游顺序。 */
function focusOrder(): FocusedWorkflowItem[] {
  return [
    ...graph.nodes.map((node) => ({ kind: 'node' as const, id: node.id })),
    ...graph.connections.map((connection) => ({ kind: 'edge' as const, id: connection.id })),
  ]
}

/**
 * Resolves the single item that owns `tabindex=0`. Focus, then explicit selection, then the
 * first item in the roving order keeps the group reachable from the keyboard.
 * 解析唯一持有 `tabindex=0` 的项。优先当前焦点，其次显式选中，最后回退到漫游顺序首项。
 */
function preferredFocusItem(): FocusedWorkflowItem | null {
  const order = focusOrder()
  if (focusedItem.value && order.some((item) => sameFocusedItem(item, focusedItem.value))) {
    return focusedItem.value
  }
  if (selectedEdgeId.value) {
    const edge = { kind: 'edge' as const, id: selectedEdgeId.value }
    if (order.some((item) => sameFocusedItem(item, edge))) return edge
  }
  const node = selectedNode.value
  if (node) {
    const item = { kind: 'node' as const, id: node.id }
    if (order.some((candidate) => sameFocusedItem(candidate, item))) return item
  }
  return order[0] ?? null
}

function itemTabIndex(kind: FocusedWorkflowItem['kind'], id: string): number {
  const preferred = preferredFocusItem()
  return preferred?.kind === kind && preferred.id === id ? 0 : -1
}

function edgeTabIndex(id: string): number {
  return itemTabIndex('edge', id)
}

function findNodeElement(id: string): HTMLElement | null {
  for (const el of canvasRef.value?.querySelectorAll<HTMLElement>('.baklava-node') ?? []) {
    if ((el.dataset.ydNodeId ?? el.id) === id) return el
  }
  return null
}

function findEdgeElement(id: string): Element | null {
  for (const el of canvasRef.value?.querySelectorAll<Element>('.yd-flow-connection') ?? []) {
    if (el.getAttribute('data-yd-edge-id') === id) return el
  }
  return null
}

function refreshRovingTabIndex(): void {
  const preferred = preferredFocusItem()
  const selectedIds = new Set(graph.selectedNodes.map((node) => node.id))
  for (const el of canvasRef.value?.querySelectorAll<HTMLElement>('.baklava-node') ?? []) {
    const id = el.dataset.ydNodeId ?? el.id
    const focused = preferred?.kind === 'node' && preferred.id === id
    el.tabIndex = focused ? 0 : -1
    el.setAttribute('data-yd-focused', focused ? 'true' : 'false')
    el.setAttribute('aria-pressed', selectedIds.has(id) ? 'true' : 'false')
  }
}

function focusWorkflowItem(item: FocusedWorkflowItem): void {
  focusedItem.value = item
  refreshRovingTabIndex()
  void nextTick(() => {
    const target = item.kind === 'node' ? findNodeElement(item.id) : findEdgeElement(item.id)
    const focusable = target as (Element & { focus?: () => void }) | null
    focusable?.focus?.()
    refreshRovingTabIndex()
  })
}

function moveWorkflowFocus(delta: 1 | -1): void {
  const order = focusOrder()
  if (order.length === 0) return
  const current = focusedItem.value
    ? order.findIndex((item) => sameFocusedItem(item, focusedItem.value))
    : -1
  const nextIndex =
    current < 0
      ? delta > 0
        ? 0
        : order.length - 1
      : (current + delta + order.length) % order.length
  const item = order[nextIndex]
  if (item) focusWorkflowItem(item)
}

function selectWorkflowItem(item: FocusedWorkflowItem): void {
  if (item.kind === 'edge') {
    selectEdge(item.id)
    return
  }
  const instance = graph.findNodeById(item.id)
  if (instance) {
    selectedEdgeId.value = null
    graph.selectedNodes = [instance]
  }
  focusedItem.value = item
  refreshRovingTabIndex()
}

function clearWorkflowSelection(): void {
  graph.selectedNodes = []
  selectedEdgeId.value = null
  refreshRovingTabIndex()
}

function deleteWorkflowItem(item: FocusedWorkflowItem): void {
  if (props.readonly) return
  if (item.kind === 'edge') {
    const connection = graph.connections.find((candidate) => candidate.id === item.id)
    if (connection) {
      graph.removeConnection(connection)
      if (selectedEdgeId.value === item.id) selectedEdgeId.value = null
      focusedItem.value = null
      commitGraph()
      refreshRovingTabIndex()
    }
    return
  }
  const instance = graph.findNodeById(item.id)
  if (!instance) return
  selectedEdgeId.value = null
  graph.selectedNodes = [instance]
  // Destructive node deletion still asks for confirmation. | 破坏性节点删除仍需确认。
  deleteSelected()
}

/**
 * Shared keyboard contract for focused nodes and connections.
 * Enter/Space selects, Delete removes (nodes confirm), arrows rove, Esc clears selection.
 * 聚焦节点与连线的共享键盘契约。
 * Enter/Space 选择，Delete 删除（节点需确认），方向键漫游，Esc 清除选择。
 */
function handleItemKeydown(event: KeyboardEvent, item: FocusedWorkflowItem): void {
  if (isTypingTarget(event.target)) return
  switch (event.key) {
    case 'Enter':
    case ' ':
      event.preventDefault()
      event.stopPropagation()
      selectWorkflowItem(item)
      return
    case 'Delete':
    case 'Backspace':
      if (props.readonly) return
      event.preventDefault()
      event.stopPropagation()
      deleteWorkflowItem(item)
      return
    case 'Escape':
      event.preventDefault()
      event.stopPropagation()
      clearWorkflowSelection()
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
      const first = focusOrder()[0]
      if (first) focusWorkflowItem(first)
      return
    }
    case 'End': {
      event.preventDefault()
      event.stopPropagation()
      const order = focusOrder()
      const last = order[order.length - 1]
      if (last) focusWorkflowItem(last)
      return
    }
    default:
  }
}

const edgeSettings = ref<Record<string, { arrow: YdWorkflowArrowMode; animated: boolean }>>({})
const selectedConnection = computed(
  () => graph.connections.find((connection) => connection.id === selectedEdgeId.value) ?? null,
)
const selectedDefinition = computed(() => {
  const node = selectedNode.value
  return node ? definitions.value.find((definition) => definition.type === node.type) ?? null : null
})
const arrowOptions = computed(() => [
  { value: 'none', label: t('flow.arrow_none') },
  { value: 'end', label: t('flow.arrow_end') },
  { value: 'both', label: t('flow.arrow_both') },
])
const selectedEdgeSettings = computed(() =>
  selectedEdgeId.value
    ? (edgeSettings.value[selectedEdgeId.value] ?? { arrow: 'end' as const, animated: false })
    : { arrow: 'end' as const, animated: false },
)

watch(
  selectedNode,
  (node, previous) => {
    if (node) selectedEdgeId.value = null
    // Emit only when the selected instance changes; title/config edits keep the same node.
    // Compare identity rather than id: malformed models may reuse or omit ids.
    // 仅在选中实例变化时发送；标题/配置编辑不重复发送。
    // 比较实例而非 ID：外部模型可能复用或缺失 ID。
    if (node === previous) return
    if (node) focusedItem.value = { kind: 'node', id: node.id }
    emit('node-select', node ? workflowNodeSnapshot(node) : null)
    void nextTick(refreshRovingTabIndex)
  },
  { flush: 'post' },
)

function edgeSetting(id: string): { arrow: YdWorkflowArrowMode; animated: boolean } {
  return edgeSettings.value[id] ?? { arrow: 'end', animated: false }
}

function selectEdge(id: string): void {
  selectedEdgeId.value = id
  graph.selectedNodes = []
  focusedItem.value = { kind: 'edge', id }
  refreshRovingTabIndex()
}

function onEdgeFocus(id: string): void {
  focusedItem.value = { kind: 'edge', id }
  refreshRovingTabIndex()
}

function edgeAriaLabel(connection: {
  from: { nodeId: string }
  to: { nodeId: string }
}): string {
  return `${t('flow.edge_label')}: ${nodeDisplayTitle(connection.from.nodeId)} → ${nodeDisplayTitle(connection.to.nodeId)}`
}

function updateEdgeSetting(patch: Partial<{ arrow: YdWorkflowArrowMode; animated: boolean }>): void {
  if (props.readonly || !selectedEdgeId.value) return
  const id = selectedEdgeId.value
  const current = edgeSetting(id)
  const next = { ...current, ...patch }
  if (next.arrow === current.arrow && next.animated === current.animated) return
  const settingKey = Object.keys(patch).sort().join(',')
  recordHistory(currentModel(), `edge:${id}:${settingKey}`)
  edgeSettings.value = { ...edgeSettings.value, [id]: next }
  const connection = graph.connections.find((item) => item.id === id) as WorkflowConnection | undefined
  if (connection) Object.assign(connection, next)
  graphDirty = true
  commitGraph()
}

function deleteSelectedEdge(): void {
  if (props.readonly || !selectedConnection.value) return
  graph.removeConnection(selectedConnection.value)
  selectedEdgeId.value = null
  focusedItem.value = null
  commitGraph()
  refreshRovingTabIndex()
}

function onArrowModeChange(value: unknown): void {
  const mode = String(value)
  if (mode === 'none' || mode === 'end' || mode === 'both') {
    updateEdgeSetting({ arrow: mode })
  }
}
const zoomPercent = computed(() => Math.round((graph.scaling ?? 1) * 100))
// Blocking errors keep using every issue so a display filter can never enable Run.
// 阻断错误始终使用全部问题，展示过滤器绝不能让“运行”可用。
const errorCount = computed(() => issues.value.filter((issue) => issue.severity === 'error').length)
const visibleErrorCount = computed(
  () => visibleIssues.value.filter((issue) => issue.severity === 'error').length,
)
// The panel counts visible validation warnings plus visible load warnings.
// 面板计数包含可见的校验警告与加载警告。
const visibleWarningCount = computed(
  () =>
    visibleIssues.value.filter((issue) => issue.severity === 'warning').length +
    visibleWarnings.value.length,
)
// The live region announces the visible result count and any suppressed diagnostics.
// 实时区域播报可见结果数量与被抑制的诊断数量。
const issueAnnouncement = computed(() => {
  const parts: string[] = []
  if (visibleErrorCount.value > 0) parts.push(t('flow.errors', { count: visibleErrorCount.value }))
  if (visibleWarningCount.value > 0) {
    parts.push(t('flow.warnings', { count: visibleWarningCount.value }))
  }
  if (suppressedCount.value > 0) {
    parts.push(t('flow.diagnostics_filtered', { count: suppressedCount.value }))
  }
  return parts.length > 0 ? parts.join(' ') : t('flow.validation_passed')
})
const nodeCount = computed(() => graph.nodes.length)
const edgeCount = computed(() => graph.connections.length)

// Keep the roving tab stop valid as the graph or selection changes. | 图或选中变化时保持漫游 Tab 停靠点有效。
watch(
  [focusedItem, selectedNode, selectedEdgeId, nodeCount, edgeCount],
  () => {
    void nextTick(refreshRovingTabIndex)
  },
  { flush: 'post' },
)
const bodyColumns = computed(() => {
  const columns: string[] = []
  if (paletteVisible.value) columns.push('13rem')
  columns.push('minmax(0, 1fr)')
  if (inspectorVisible.value) columns.push('19rem')
  return columns.join(' ')
})

const categoryLabels: Record<string, string> = {
  trigger: 'flow.category_trigger',
  action: 'flow.category_action',
  logic: 'flow.category_logic',
  ai: 'flow.category_ai',
  human: 'flow.category_human',
  io: 'flow.category_io',
  custom: 'flow.custom',
}

const paletteGroups = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const filtered = definitions.value.filter((definition) => {
    if (!needle) return true
    const label = t(definition.labelKey).toLowerCase()
    return label.includes(needle) || definition.type.toLowerCase().includes(needle)
  })
  const groups = new Map<string, YdWorkflowNodeDefinition[]>()
  for (const definition of filtered) {
    const list = groups.get(definition.category) ?? []
    list.push(definition)
    groups.set(definition.category, list)
  }
  return [...groups.entries()].map(([category, items]) => ({
    category,
    label: t(categoryLabels[category] ?? 'flow.custom'),
    items,
  }))
})

function titleFor(definition: YdWorkflowNodeDefinition): string {
  return t(definition.labelKey)
}

function currentModel(): YdWorkflowGraph {
  return { ...graphToWorkflow(viewModel), name: modelName.value }
}

function signature(model: YdWorkflowGraph): string {
  // Serialize the raw object to avoid proxy traps on parent-owned reactive models.
  // Cycles and hostile config values fall back to a stable marker instead of throwing.
  // 序列化原始对象，避免父级响应式模型上的代理陷阱。
  // 循环引用与恶意配置值回退为稳定标记，而不是抛出异常。
  return safeJsonStringify(toRaw(model))
}

/** Cheap node layout fingerprint used to detect drags without serializing the graph. | 低成本节点布局指纹，用其检测拖拽而无需序列化整图。 */
function layoutFingerprint(): string {
  const parts: string[] = []
  for (const raw of graph.nodes) {
    const node = raw as WorkflowNodeInstance
    parts.push(`${node.id}:${node.position?.x ?? 0}:${node.position?.y ?? 0}`)
  }
  return parts.join('|')
}

function syncHistoryAvailability(): void {
  undoCount.value = undoStack.length
  redoCount.value = redoStack.length
}

function resetHistory(): void {
  undoStack = []
  redoStack = []
  lastHistoryKey = null
  lastHistoryAt = 0
  pendingConnectionSnapshot = null
  syncHistoryAvailability()
}

/**
 * Records a pre-edit snapshot. Consecutive edits with the same key (typing in one field)
 * coalesce into one undo step, matching the React designer's 800 ms contract.
 * 记录编辑前快照。相同键的连续编辑（同一字段输入）在 800ms 内合并为一步撤销，
 * 与 React 设计器契约一致。
 */
function recordHistory(snapshot: YdWorkflowGraph, historyKey?: string): void {
  if (props.readonly || loadingModel || disposed || suppressHistoryWrites) return
  const now = Date.now()
  const canCoalesce =
    historyKey !== undefined &&
    historyKey === lastHistoryKey &&
    now - lastHistoryAt < HISTORY_COALESCE_MS &&
    undoStack.length > 0
  if (!canCoalesce) {
    undoStack = [...undoStack, snapshot].slice(-HISTORY_LIMIT)
  }
  redoStack = []
  lastHistoryKey = historyKey ?? null
  lastHistoryAt = now
  syncHistoryAvailability()
}

/** Replaces the live graph from a history snapshot without touching the stacks. | 用历史快照替换实时图，不改动栈。 */
function applyHistoryGraph(snapshot: YdWorkflowGraph): void {
  if (props.readonly || disposed) return
  lastHistoryKey = null
  lastHistoryAt = 0
  loadModel(snapshot, true)
  // History application is an explicit model change: always emit update/change.
  // 历史应用属于显式模型变更：始终发出 update/change。
  commitGraph(true)
}

function commitGraph(force = false): void {
  // Read-only graphs belong to the caller; unmounted/loading states must never emit.
  // 只读图归调用方所有；卸载或加载状态不得回传。
  if (disposed || loadingModel || props.readonly) return
  // Skip no-op commits (canvas clicks, empty undo/redo, untouched name input). | 跳过无变化的提交（画布点击、空撤销/重做、未改动的名称输入）。
  if (!force && !graphDirty && modelName.value === lastCommittedName) return
  const model = currentModel()
  const next = signature(model)
  graphDirty = false
  if (!force && next === internalSignature) {
    lastCommittedName = model.name
    return
  }
  const changed = next !== internalSignature
  internalSignature = next
  lastCommittedName = model.name
  lastEmittedModel = model
  lastLayoutSignature = layoutFingerprint()
  if (changed) {
    // Previous validation and load warnings no longer describe this graph.
    // 先前的校验结果与加载警告已不再描述当前图。
    issues.value = []
    warnings.value = []
    showIssues.value = false
  }
  emit('update:modelValue', model)
  emit('change', model)
}

function loadModel(model: YdWorkflowGraph, keepHistory = false): YdWorkflowGraph {
  // Replacing the graph invalidates any active run and its generation. | 替换图会中止当前运行并使其代次失效。
  cancelActiveRun()
  // External loads start a fresh history; undo/redo application preserves both stacks.
  // 外部加载重置历史；撤销/重做应用保留两个栈。
  if (!keepHistory) resetHistory()
  loadingModel = true
  // A loaded external model supersedes any earlier emission: future echoes are no longer skippable.
  // 载入的外部模型取代此前的本地发出模型：后续引用不能再按回声跳过。
  lastEmittedModel = null
  try {
    const result = applyWorkflowToBaklava(viewModel, model, definitions.value, titleFor)
    modelName.value = model.name ?? ''
    edgeSettings.value = Object.fromEntries(
      model.edges.map((edge) => [
        edge.id,
        { arrow: edge.arrow ?? 'end', animated: edge.animated ?? false },
      ]),
    )
    // Reloaded nodes are new instances; drop any selection that pointed at the old graph.
    // 重新加载后节点实例已替换，清除仍指向旧图的选中项。
    graph.selectedNodes = []
    selectedEdgeId.value = null
    focusedItem.value = null
    // Draft edits belong to the previous node instances. | 草稿编辑属于旧节点实例，必须随重载清空。
    jsonDrafts.value = {}
    jsonErrors.value = {}
    warnings.value = result.warnings
    // Build the applied model once and reuse it for validation and signing. | 仅构建一次应用后的模型，用于校验与签名。
    const applied = currentModel()
    issues.value = validateModel(applied)
    viewModel.commandHandler.executeCommand(CLEAR_HISTORY_COMMAND)
    internalSignature = signature(applied)
    lastCommittedName = applied.name ?? ''
    lastLayoutSignature = layoutFingerprint()
    // Warnings-only loads must open the panel unless the host filtered every diagnostic.
    // 只有警告的加载也必须展开校验面板，除非宿主已过滤全部诊断。
    showIssues.value = visibleDiagnostics.value.length > 0
    return applied
  } finally {
    graphDirty = false
    loadingModel = false
    void nextTick(refreshRovingTabIndex)
  }
}

function isOwnEmission(value: YdWorkflowGraph): boolean {
  return lastEmittedModel !== null && toRaw(value) === toRaw(lastEmittedModel)
}

/**
 * Defers external model signature comparison so a burst of deep mutations costs one pass.
 * 延迟外部模型签名比较，使连续深层变化只产生一次序列化。
 */
function scheduleExternalSync(evaluateOwned = false): void {
  if (evaluateOwned) externalCheckOwned = true
  if (externalCheckQueued || disposed) return
  externalCheckQueued = true
  queueMicrotask(() => {
    externalCheckQueued = false
    const evaluate = externalCheckOwned
    externalCheckOwned = false
    if (disposed || loadingModel) return
    const value = props.modelValue
    if (!value) return
    // v-model echoes of our own emission are already reflected by internalSignature.
    // 本组件发出的模型回声已由 internalSignature 反映。
    if (!evaluate && isOwnEmission(value)) return
    if (signature(value) === internalSignature) return
    loadModel(value)
  })
}

onMounted(() => {
  const initial = props.modelValue ?? createEmptyWorkflowGraph()
  const applied = loadModel(initial)
  if (!props.modelValue) {
    lastEmittedModel = applied
    emit('update:modelValue', applied)
  }
  // Track the canvas box for minimap geometry and fall back to 800x600 when unmeasurable.
  // 跟踪画布尺寸用于迷你地图几何；不可测量时回退到 800x600。
  measureCanvas()
  window.addEventListener('resize', measureCanvas)
  if (typeof ResizeObserver !== 'undefined' && canvasRef.value) {
    resizeObserver = new ResizeObserver(() => measureCanvas())
    resizeObserver.observe(canvasRef.value)
  }
  // Controlled viewport wins over Baklava's default 100%/origin. | 受控视口优先于 Baklava 默认的 100%/原点。
  lastViewport = props.viewport
    ? applyViewport(sanitizeViewport(props.viewport, readViewport()))
    : readViewport()
})

watch(
  () => props.modelValue,
  (value, oldValue) => {
    if (!value) return
    if (isOwnEmission(value)) {
      // A reference swap to our own emission is the v-model echo. In-place edits still need a check.
      // 引用切换为本组件发出的模型属于 v-model 回声；原地编辑仍需检查。
      if (value === oldValue) scheduleExternalSync(true)
      return
    }
    scheduleExternalSync()
  },
  { deep: true },
)

onBeforeUnmount(() => {
  disposed = true
  externalCheckQueued = false
  // Unmounting invalidates the active run before listeners are removed. | 卸载时先让当前运行失效，再移除监听。
  cancelActiveRun()
  closeMenu()
  removeDragListeners()
  removeMinimapDragListeners()
  window.removeEventListener('resize', measureCanvas)
  resizeObserver?.disconnect()
  resizeObserver = null
  dragState = null
  viewModel.hooks.renderNode.unsubscribe(hookToken)
  for (const token of eventTokens) {
    // Events share the same unsubscribe token contract. | 事件共享同一退订令牌约定。
    graph.events.addNode.unsubscribe(token)
    graph.events.removeNode.unsubscribe(token)
    graph.events.addConnection.unsubscribe(token)
    graph.events.removeConnection.unsubscribe(token)
  }
  // History listeners use their own token list. | 历史监听使用独立令牌列表。
  for (const token of historyTokens) {
    graph.events.beforeAddNode.unsubscribe(token)
    graph.events.beforeRemoveNode.unsubscribe(token)
    graph.events.beforeAddConnection.unsubscribe(token)
    graph.events.beforeRemoveConnection.unsubscribe(token)
  }
})

function viewportCenter(): { x: number; y: number } {
  const rect = canvasRef.value?.getBoundingClientRect()
  const scaling = graph.scaling ?? 1
  const panning = graph.panning ?? { x: 0, y: 0 }
  return {
    x: (rect?.width ?? 800) / 2 / scaling - panning.x,
    y: (rect?.height ?? 600) / 2 / scaling - panning.y,
  }
}

function addNode(type: string, position?: { x: number; y: number }): void {
  if (props.readonly) return
  const definition = definitions.value.find((item) => item.type === type)
  if (!definition) return
  const node = createInstance(definition, position ?? viewportCenter())
  if (!node) return
  graph.selectedNodes = [node]
  commitGraph()
}

function createInstance(
  definition: YdWorkflowNodeDefinition,
  position: { x: number; y: number },
): WorkflowNodeInstance | null {
  const node = createWorkflowNodeInstance(definition, titleFor(definition), position)
  if (!graph.addNode(node)) return null
  return node
}

function onPaletteDragStart(event: DragEvent, type: string): void {
  if (props.readonly || !event.dataTransfer) return
  event.dataTransfer.setData('application/x-yd-workflow-node', type)
  event.dataTransfer.effectAllowed = 'copy'
}

function onDrop(event: DragEvent): void {
  if (props.readonly) return
  const type = event.dataTransfer?.getData('application/x-yd-workflow-node')
  if (!type) return
  const rect = canvasRef.value?.getBoundingClientRect()
  if (!rect) return
  const scaling = graph.scaling ?? 1
  const panning = graph.panning ?? { x: 0, y: 0 }
  addNode(type, {
    x: (event.clientX - rect.left) / scaling - panning.x,
    y: (event.clientY - rect.top) / scaling - panning.y,
  })
}

function removeDragListeners(): void {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
}

function onWindowPointerMove(event: PointerEvent): void {
  // Moves from a second pointer must never extend or complete the active drag.
  // 第二个指针的移动不得延长或完成当前拖拽。
  if (!dragState || event.pointerId !== dragState.pointerId) return
  dragState.moved = true
}

function onWindowPointerUp(event: PointerEvent): void {
  commitPendingDrag(event.pointerId)
}

/**
 * Commits a node drag from a window-level pointer-up, including releases outside the canvas.
 * The pre-drag snapshot becomes one undo step only when the layout actually changed.
 * 在 window 级指针抬起时提交节点拖拽，包括画布外释放。
 * 仅当布局确实变化时，拖拽前快照才成为一步撤销。
 */
function commitPendingDrag(pointerId: number): void {
  const state = dragState
  if (!state || state.pointerId !== pointerId) return
  dragState = null
  removeDragListeners()
  if (props.readonly || disposed) {
    graphDirty = false
    return
  }
  // Node drags mutate positions without graph events; compare a cheap layout fingerprint.
  // 节点拖拽不会触发图事件；比较低成本的布局指纹。
  if (layoutFingerprint() === state.fingerprint) {
    graphDirty = false
    return
  }
  recordHistory(state.snapshot)
  graphDirty = true
  commitGraph()
  refreshRovingTabIndex()
}

function onCanvasPointerDown(event: PointerEvent): void {
  if (props.readonly) return
  const target = event.target
  if (!(target instanceof Element)) return
  if (typeof event.button === 'number' && event.button !== 0) return
  const nodeElement = target.closest('.baklava-node')
  if (nodeElement) {
    // Ignore a second pointer while the first drag is still active.
    // 第一个拖拽仍活动时忽略第二个指针。
    if (dragState && event.pointerId !== dragState.pointerId) return
    removeDragListeners()
    dragState = {
      pointerId: event.pointerId,
      snapshot: currentModel(),
      fingerprint: layoutFingerprint(),
      moved: false,
    }
    window.addEventListener('pointermove', onWindowPointerMove)
    window.addEventListener('pointerup', onWindowPointerUp)
    window.addEventListener('pointercancel', onWindowPointerUp)
  }
  // A drag may end outside the canvas; keep the graph dirty until the pointerup check.
  // 拖拽可能在画布外结束；在指针抬起检查前保持脏标记。
  graphDirty = true
}

function isCanvasBackgroundTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true
  return (
    target.closest(
      '.baklava-node, .yd-flow-connection, .yd-flow-node-menu, .yd-flow-node-menu-button, .yd-flow-minimap',
    ) === null
  )
}

/** Clears edge selection when the canvas background receives pointer-up or click. | 画布背景指针抬起或点击时清除连线选中。 */
function clearBackgroundEdgeSelection(target: EventTarget | null): void {
  if (!isCanvasBackgroundTarget(target) || !selectedEdgeId.value) return
  selectedEdgeId.value = null
  if (focusedItem.value?.kind === 'edge') focusedItem.value = null
  refreshRovingTabIndex()
}

function onCanvasPointerUp(event: PointerEvent): void {
  if (dragState) {
    commitPendingDrag(event.pointerId)
    return
  }
  clearBackgroundEdgeSelection(event.target)
  if (props.readonly) return
  if (layoutFingerprint() === lastLayoutSignature) {
    graphDirty = false
    return
  }
  graphDirty = true
  commitGraph()
}

function onCanvasClick(event: MouseEvent): void {
  clearBackgroundEdgeSelection(event.target)
}

function setZoom(next: number): void {
  const rect = canvasRef.value?.getBoundingClientRect()
  const clamped = Math.min(2, Math.max(0.25, next))
  const centerX = (rect?.width ?? 800) / 2
  const centerY = (rect?.height ?? 600) / 2
  const current = graph.scaling ?? 1
  const panning = graph.panning ?? { x: 0, y: 0 }
  const currentX = centerX / current - panning.x
  const currentY = centerY / current - panning.y
  const nextX = centerX / clamped - panning.x
  const nextY = centerY / clamped - panning.y
  panning.x += nextX - currentX
  panning.y += nextY - currentY
  graph.panning = panning
  graph.scaling = clamped
}

function fit(): void {
  viewModel.commandHandler.executeCommand(ZOOM_TO_FIT_GRAPH_COMMAND)
}

function undo(): void {
  if (props.readonly || undoStack.length === 0) return
  const snapshot = undoStack[undoStack.length - 1] as YdWorkflowGraph
  undoStack = undoStack.slice(0, -1)
  redoStack = [...redoStack, currentModel()].slice(-HISTORY_LIMIT)
  syncHistoryAvailability()
  applyHistoryGraph(snapshot)
}

function redo(): void {
  if (props.readonly || redoStack.length === 0) return
  const snapshot = redoStack[redoStack.length - 1] as YdWorkflowGraph
  redoStack = redoStack.slice(0, -1)
  undoStack = [...undoStack, currentModel()].slice(-HISTORY_LIMIT)
  syncHistoryAvailability()
  applyHistoryGraph(snapshot)
}

const deleteConfirmOpen = ref(false)
const deleteConfirmCount = ref(0)

function performDeleteSelected(): void {
  for (const node of [...graph.selectedNodes]) graph.removeNode(node)
  focusedItem.value = null
  commitGraph()
  refreshRovingTabIndex()
}

function deleteSelected(): void {
  if (props.readonly) return
  if (selectedEdgeId.value) {
    deleteSelectedEdge()
    return
  }
  const count = graph.selectedNodes.length
  if (count === 0) return
  // Destructive node deletion asks for confirmation; edges remain undoable.
  // 删除节点属破坏性操作，需确认；连线删除仍可撤销。
  deleteConfirmCount.value = count
  deleteConfirmOpen.value = true
}

function duplicateSelected(): void {
  if (props.readonly) return
  const source = selectedNode.value
  if (!source) return
  const definition = definitions.value.find((item) => item.type === source.type)
  if (!definition) return
  const copy = createWorkflowNodeInstance(definition, `${source.title}`, {
    x: source.position.x + 40,
    y: source.position.y + 40,
  })
  // Cycle-safe clone: a hostile host config must not break duplication. | 循环安全克隆：恶意宿主配置不得破坏复制。
  copy.config = cloneWorkflowConfig(source.config)
  graph.addNode(copy)
  graph.selectedNodes = [copy]
  commitGraph()
}

function autoLayout(): void {
  if (props.readonly) return
  recordHistory(currentModel())
  const laidOut = autoLayoutWorkflow(currentModel(), { direction: 'TB' })
  for (const node of graph.nodes) {
    const target = laidOut.nodes.find((item) => item.id === node.id)
    if (target) (node as WorkflowNodeInstance).position = { ...target.position }
  }
  fit()
  graphDirty = true
  commitGraph()
}

/**
 * Reports JavaScript condition/loop nodes that need a host script runtime.
 * The warning never blocks execution; the run fails the node with `flow.script_runtime_missing`.
 * 报告需要宿主脚本运行时的 JavaScript 条件/循环节点。
 * 该警告不阻断执行；运行时以 `flow.script_runtime_missing` 使节点失败。
 */
function scriptRuntimeIssues(model: YdWorkflowGraph): YdWorkflowIssue[] {
  if (props.scriptRuntime) return []
  const found: YdWorkflowIssue[] = []
  for (const node of model.nodes) {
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

/** Structural validation plus non-blocking script-runtime hints. | 结构校验附加非阻断的脚本运行时提示。 */
function validateModel(model: YdWorkflowGraph): YdWorkflowIssue[] {
  return [...validateWorkflowGraph(model, definitions.value), ...scriptRuntimeIssues(model)]
}

function validate(): YdWorkflowIssue[] {
  issues.value = validateModel(currentModel())
  showIssues.value = true
  emit('validate', issues.value)
  return issues.value
}

function nodeDisplayTitle(nodeId: string): string {
  const node = graph.findNodeById(nodeId) as WorkflowNodeInstance | undefined
  if (!node) return nodeId
  if (node.title) return node.title
  const definition = definitions.value.find((item) => item.type === node.type)
  return definition ? titleFor(definition) : node.type
}

function issueText(issue: YdWorkflowIssue): string {
  const params = issue.params ? { ...issue.params } : undefined
  if (params && typeof params.field === 'string') {
    // Config fields store i18n keys; translate them before interpolation. | 配置字段保存 i18n 键，插值前先翻译。
    params.field = displayFieldLabel(params.field)
  }
  if (params && issue.nodeId && !String(params.node ?? '').trim()) {
    // Empty/default titles fall back to the localised definition label. | 空标题回退到本地化定义名。
    params.node = nodeDisplayTitle(issue.nodeId)
  }
  return t(issue.messageKey, params)
}

// Graph-load warnings arrive as `code:detail`; map known codes to localised copy while keeping
// unknown codes verbatim for diagnostics.
// 图加载警告以 `code:detail` 形式到达；已知代码映射为本地化文案，未知代码保留原文用于诊断。
const warningMessageKeys: Record<string, string> = {
  unsupported_node: 'flow.unsupported_node',
  add_node_failed: 'flow.issue_duplicate_node_id',
  dangling_edge: 'flow.issue_bad_edge',
  unknown_port: 'flow.issue_unknown_port',
  connection_rejected: 'flow.connection_invalid',
}

function loadWarningText(diagnostic: YdWorkflowLoadDiagnostic): string {
  const key = warningMessageKeys[diagnostic.code]
  if (!key) return diagnostic.message
  return t(key, { type: diagnostic.detail, id: diagnostic.detail })
}

// Run-log messages share the `code:detail` convention; keep the older string entry point.
// 运行日志消息沿用 `code:detail` 约定；保留原有的字符串入口。
function warningText(warning: string): string {
  const separator = warning.indexOf(':')
  if (separator <= 0) return warning
  const key = warningMessageKeys[warning.slice(0, separator)]
  if (!key) return warning
  const detail = warning.slice(separator + 1)
  return t(key, { type: detail, id: detail })
}

// Normalised import errors are compact diagnostic codes. Keep the code for support while
// prefixing it with localised copy instead of exposing a bare English-looking token.
// 归一化导入错误是紧凑诊断码。保留代码便于排查，同时加上本地化前缀，避免裸露诊断词。
function importErrorText(error: string): string {
  const separator = error.indexOf(':')
  const code = separator > 0 ? error.slice(0, separator) : error
  const detail = separator > 0 ? error.slice(separator + 1) : ''
  switch (code) {
    case 'duplicate_node_id':
      return t('flow.issue_duplicate_node_id', { id: detail || code })
    case 'duplicate_edge_id':
      return t('flow.issue_duplicate_edge_id', { id: detail || code })
    default:
      return `${t('flow.invalid')}: ${error}`
  }
}

function selectIssue(issue: YdWorkflowIssue): void {
  // Edge issues take precedence so duplicate/port errors focus the offending connection.
  // 连线问题优先定位到对应连线，便于处理重复或端口错误。
  if (issue.edgeId && graph.connections.some((connection) => connection.id === issue.edgeId)) {
    selectEdge(issue.edgeId)
    return
  }
  if (!issue.nodeId) return
  const node = graph.findNodeById(issue.nodeId)
  if (node) {
    selectedEdgeId.value = null
    graph.selectedNodes = [node]
  }
}

/**
 * Commits the graph name and records the previous committed name as one undo step.
 * 提交图名称，并把上一次已提交名称记录为一步撤销。
 */
function commitModelName(): void {
  if (props.readonly) return
  if (modelName.value !== lastCommittedName) {
    const snapshot = currentModel()
    snapshot.name = lastCommittedName
    recordHistory(snapshot, 'graph:name')
  }
  commitGraph()
}

function onNodeTitle(value: string | number | null | undefined): void {
  const node = selectedNode.value
  if (!node || props.readonly) return
  const next = String(value ?? '')
  if (node.title === next) return
  recordHistory(currentModel(), `node:${node.id}:title`)
  node.title = next
  graphDirty = true
  commitGraph()
}

function updateConfig(
  node: WorkflowNodeInstance | null,
  key: string,
  value: unknown,
): void {
  if (!node || props.readonly) return
  if (Object.is(node.config[key], value)) return
  // Same-field typing coalesces into one undo step. | 同一字段连续输入合并为一步撤销。
  recordHistory(currentModel(), `node:${node.id}:config:${key}`)
  node.config = { ...node.config, [key]: value }
  node.events.update.emit(null)
  graphDirty = true
  commitGraph()
}

function configValue(node: WorkflowNodeInstance | null, key: string): unknown {
  return node?.config[key]
}

function displayFieldLabel(labelKey: string): string {
  return labelKey.startsWith('flow.') || labelKey.includes('.') ? t(labelKey) : labelKey
}

function optionLabel(labelKey: string): string {
  return labelKey.includes('.') ? t(labelKey) : labelKey
}

function jsonDraftKey(node: WorkflowNodeInstance | null, key: string): string {
  return node ? `${node.id}:${key}` : ''
}

function jsonDraft(node: WorkflowNodeInstance | null, key: string): string {
  if (!node) return '{}'
  const id = jsonDraftKey(node, key)
  if (jsonDrafts.value[id] !== undefined) return jsonDrafts.value[id]
  try {
    return JSON.stringify(node.config[key] ?? {}, null, 2)
  } catch {
    return '{}'
  }
}

function updateJsonDraft(
  node: WorkflowNodeInstance | null,
  key: string,
  value: string | undefined,
): void {
  if (!node) return
  const text = value ?? ''
  const id = jsonDraftKey(node, key)
  jsonDrafts.value = { ...jsonDrafts.value, [id]: text }
  try {
    const parsed = JSON.parse(text)
    const nextErrors = { ...jsonErrors.value }
    delete nextErrors[id]
    jsonErrors.value = nextErrors
    updateConfig(node, key, parsed)
  } catch {
    jsonErrors.value = { ...jsonErrors.value, [id]: t('flow.invalid_json') }
  }
}

/**
 * Emits the node update and mirrors the new status onto its rendered element immediately.
 * Baklava's render hook owns `data-status`; run events do not trigger a component update.
 * 发出节点更新事件，并立即把新状态同步到已渲染元素。
 * `data-status` 由 Baklava 渲染钩子维护；运行事件本身不会触发组件更新。
 */
function syncNodeStatusDom(node: WorkflowNodeInstance): void {
  node.events.update.emit(null)
  const element = findNodeElement(node.id)
  if (element) element.dataset.status = node.status ?? 'idle'
}

function resetNodeStatuses(): void {
  for (const node of graph.nodes) {
    const instance = node as WorkflowNodeInstance
    instance.status = 'idle'
    instance.message = ''
    instance.durationMs = undefined
    syncNodeStatusDom(instance)
  }
}

function pushRunLog(level: 'info' | 'warn' | 'error', message: string): void {
  runLog.value.push({ level, message })
  if (runLog.value.length > 200) runLog.value.splice(0, runLog.value.length - 200)
}

/** Localises known message keys while leaving executor-provided messages verbatim. | 本地化已知键，执行器原始消息保持原样。 */
function localizedRunMessage(message: string): string {
  return message.startsWith('flow.') ? t(message) : message
}

function executionErrorText(error?: string): string {
  if (!error) return t('flow.failed')
  if (error.startsWith('flow.')) return t(error)
  if (error === 'workflow_failed') return t('flow.failed')
  return error
}

/**
 * Applies final run statuses to live nodes. Nodes still marked running when a run is cancelled
 * become skipped instead of leaking a permanent spinner.
 * 将运行结果写回实时节点；取消时仍为 running 的节点变为 skipped，避免永久停留。
 */
function applyRunResult(result: YdWorkflowRunResult): void {
  for (const raw of graph.nodes) {
    const node = raw as WorkflowNodeInstance
    const nodeResult = result.nodes[node.id]
    if (nodeResult) {
      node.status = nodeResult.status ?? 'success'
      node.message = nodeResult.message ? localizedRunMessage(nodeResult.message) : ''
      node.durationMs = nodeResult.durationMs
    } else if (node.status === 'running') {
      node.status = 'skipped'
      node.message = ''
      node.durationMs = undefined
    }
    syncNodeStatusDom(node)
  }
}

async function run(): Promise<void> {
  if (running.value) return
  const found = validate()
  if (hasWorkflowErrors(found)) return
  resetNodeStatuses()
  runLog.value = []
  running.value = true
  // Each run owns a token so a stale run cannot mutate status or clear a newer controller.
  // 每次运行持有令牌，避免旧运行修改状态或清空新运行的控制器。
  const runId = ++runSequence
  const controller = new AbortController()
  abortController = controller
  const startedAt = Date.now()
  const model = currentModel()
  emit('run-start', model)
  // Events stop being accepted once this run settles or is aborted. | 本次运行结束后（含中止）不再接受事件。
  let acceptingEvents = true
  const onEvent = (event: YdWorkflowRunEvent): void => {
    if (!acceptingEvents || disposed || runId !== runSequence) return
    // After abort no node may be shown as running. | 中止后不得再把节点显示为运行中。
    const aborted = controller.signal.aborted
    if (event.nodeId && !aborted) {
      const node = graph.findNodeById(event.nodeId) as WorkflowNodeInstance | undefined
      if (node) {
        if (event.type === 'node-start') node.status = 'running'
        if (event.type === 'node-finish') {
          node.status = event.status === 'failed' ? 'failed' : event.status === 'skipped' ? 'skipped' : 'success'
          node.message = event.message ? localizedRunMessage(event.message) : ''
        }
        if (event.type === 'node-skip') node.status = 'skipped'
        syncNodeStatusDom(node)
      }
    }
    if (event.type === 'node-finish' && event.status === 'failed') {
      const title = nodeDisplayTitle(event.nodeId ?? '')
      const detail = event.message ? `${title}: ${localizedRunMessage(event.message)}` : title
      pushRunLog('error', t('flow.execution_failed', { message: detail }))
    }
    if (event.type === 'log' && event.message) {
      pushRunLog(event.level ?? 'info', warningText(event.message))
    }
    if (event.type === 'error' && event.message && !event.nodeId) {
      pushRunLog('error', localizedRunMessage(event.message))
    }
  }
  const execution = runWorkflowGraph(model, {
    executor: props.executor,
    signal: controller.signal,
    onEvent,
    definitions: definitions.value,
    // Opt-in sandbox runtime and limits configure `javascript` condition/loop modes.
    // 可选的沙箱运行时与限制用于 `javascript` 条件/循环模式。
    scriptRuntime: props.scriptRuntime,
    scriptFunctions: props.scriptFunctions,
    scriptTimeoutMs: props.scriptTimeoutMs,
    scriptMemoryLimitMb: props.scriptMemoryLimitMb,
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
    if (disposed || runId !== runSequence) return
    const result: YdWorkflowRunResult = completed ?? {
      // Stop wins the race even if a host executor ignores the signal. | 即使宿主执行器忽略信号，停止也能立即收尾。
      status: 'cancelled',
      nodes: {},
      startedAt,
      finishedAt: Date.now(),
    }
    acceptingEvents = false
    applyRunResult(result)
    emit('run', result)
    if (result.status === 'failed') {
      pushRunLog('error', t('flow.execution_failed', { message: executionErrorText(result.error) }))
    } else if (result.status === 'success') {
      pushRunLog('info', t('flow.execution_finished'))
    }
  } finally {
    acceptingEvents = false
    // A newer run may already own the state; only the current run cleans up.
    // 更新的运行可能已接管状态；仅当前运行负责清理。
    if (!disposed && runId === runSequence) {
      running.value = false
      abortController = null
      // Execution updates statuses on the live graph; commit only if they reached the model.
      // 执行会更新实时图上的状态；仅当状态进入模型后才提交。
      graphDirty = true
      commitGraph()
    }
  }
}

function stop(): void {
  // Stop aborts the signal but keeps the run generation, so this run emits its cancelled result.
  // It never starts a second run and never lets an old run overwrite a newer one.
  // 停止只中止信号并保留运行代次，使当前运行仍能发出取消结果；
  // 不会启动新的运行，也不会让旧运行覆盖新运行。
  abortController?.abort()
}

function save(): void {
  if (props.readonly || disposed) return
  // Saving is an explicit checkpoint: verify the live graph even without tracked events.
  // 保存是显式检查点：即使没有跟踪事件也要核对实时图。
  graphDirty = true
  commitGraph()
  emit('save', currentModel())
}

function exportJson(): void {
  downloadText(serializeWorkflowGraph(currentModel()), 'workflow.json', 'application/json')
}

function triggerImport(): void {
  importInput.value?.click()
}

async function onImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  // Reject oversized files before reading them into memory. | 读取前拒绝超大文件，避免占用内存。
  if (file.size > MAX_IMPORT_BYTES) {
    emit('import-error', `${t('flow.invalid')}: ${file.size}`)
    return
  }
  try {
    const text = await file.text()
    const parsed = JSON.parse(text) as unknown
    const normalized = normalizeWorkflowGraph(parsed)
    if (normalized.errors.length > 0) {
      emit('import-error', normalized.errors.map(importErrorText).join('; '))
      return
    }
    loadModel(normalized.graph)
    commitGraph(true)
    // Load warnings stay visible unless filtered and are always forwarded to hosts that log imports.
    // 加载警告保持可见（除非被过滤），并始终转发给需要记录导入结果的宿主。
    if (warnings.value.length > 0) {
      if (visibleDiagnostics.value.length > 0) showIssues.value = true
      emit('import-warning', [...warnings.value])
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    emit('import-error', `${t('flow.invalid_json')}: ${detail}`)
  }
}

function onCanvasKeydownCapture(event: KeyboardEvent): void {
  if (isTypingTarget(event.target)) return
  const mod = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  // Undo/redo is owned by the local snapshot history, never by Baklava's command stack.
  // Capture prevents the editor from executing a second, structural-only undo.
  // 撤销/重做由本地快照历史负责，绝不使用 Baklava 命令栈。
  // 捕获阶段拦截可避免编辑器再执行一次仅覆盖结构变更的撤销。
  if (mod && (key === 'z' || key === 'y')) {
    event.preventDefault()
    event.stopPropagation()
    if (props.readonly) return
    if (key === 'y' || event.shiftKey) redo()
    else undo()
    return
  }
  if (!props.readonly) return
  // BaklavaJS handles editing hotkeys on its own element even in readonly mode. Intercept only
  // those keys so Enter/Space/arrows/Escape can still reach focused nodes and connections.
  // BaklavaJS 即使只读也会在编辑器元素上处理编辑快捷键。仅拦截这些键，
  // 让 Enter/Space/方向键/Escape 仍能到达聚焦的节点与连线。
  const editingShortcut =
    event.key === 'Delete' ||
    event.key === 'Backspace' ||
    (mod && ['x', 'v'].includes(key))
  if (!editingShortcut) return
  event.stopPropagation()
  onCanvasKeydown(event)
}

function onCanvasKeydown(event: KeyboardEvent): void {
  if (isTypingTarget(event.target)) return
  const mod = event.ctrlKey || event.metaKey
  // The Baklava editor already handles undo/redo/delete hotkeys on its own element.
  // Avoid executing the same command a second time when the event bubbles to the wrapper.
  // Baklava 编辑器已在自身元素上处理撤销/重做/删除快捷键；事件冒泡到外层时不得重复执行。
  const insideEditor =
    event.target instanceof Element && Boolean(event.target.closest('.baklava-editor'))
  if (
    insideEditor &&
    (event.key === 'Delete' ||
      event.key === 'Backspace' ||
      (mod && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')))
  ) {
    return
  }
  if (mod && event.key.toLowerCase() === 's') {
    event.preventDefault()
    save()
  } else if (mod && event.key === 'Enter') {
    event.preventDefault()
    validate()
  } else if (mod && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (props.readonly) return
    if (event.shiftKey) redo()
    else undo()
  } else if (mod && event.key.toLowerCase() === 'y') {
    event.preventDefault()
    if (props.readonly) return
    redo()
  } else if ((event.key === 'Delete' || event.key === 'Backspace') && !props.readonly) {
    event.preventDefault()
    if (focusedItem.value) deleteWorkflowItem(focusedItem.value)
    else deleteSelected()
  } else if (event.key === 'Escape') {
    showIssues.value = false
    clearWorkflowSelection()
  }
}
</script>

<template>
  <div
    class="yd-flow yd-flow-designer"
    role="region"
    :data-readonly="readonly ? 'true' : undefined"
    v-yd-style="{ height }"
    :aria-label="ariaLabel || t('flow.title')"
    @keydown="onCanvasKeydown"
  >
    <svg class="yd-flow-markers" width="0" height="0" aria-hidden="true">
      <defs>
        <marker
          :id="`${markerPrefix}-arrow-end`"
          viewBox="0 0 10 8"
          refX="10"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <path d="M0 0 L10 4 L0 8 Z" fill="var(--color-border-strong)" />
        </marker>
        <marker
          :id="`${markerPrefix}-arrow-start`"
          viewBox="0 0 10 8"
          refX="0"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <path d="M10 0 L0 4 L10 8 Z" fill="var(--color-border-strong)" />
        </marker>
        <marker
          :id="`${markerPrefix}-arrow-end-active`"
          viewBox="0 0 10 8"
          refX="10"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <path d="M0 0 L10 4 L0 8 Z" fill="var(--color-primary)" />
        </marker>
        <marker
          :id="`${markerPrefix}-arrow-start-active`"
          viewBox="0 0 10 8"
          refX="0"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <path d="M10 0 L0 4 L10 8 Z" fill="var(--color-primary)" />
        </marker>
      </defs>
    </svg>
    <header class="yd-flow-toolbar">
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <span class="grid size-7 shrink-0 place-items-center rounded-control bg-primary-soft text-primary" aria-hidden="true">
          <YdIcon name="workflow" :size="16" decorative />
        </span>
        <div class="w-44 shrink-0">
          <YdInput v-model="modelName" size="sm" :aria-label="t('flow.title')" :disabled="readonly" @blur="commitModelName()" @enter="commitModelName()" />
        </div>
        <YdButton variant="ghost" tone="neutral" size="sm" icon="panel-left-close" icon-only :aria-label="t('flow.palette')" :title="t('flow.palette')" @click="paletteVisible = !paletteVisible" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="panel-right" icon-only :aria-label="t('flow.inspector')" :title="t('flow.inspector')" @click="inspectorVisible = !inspectorVisible" />
      </div>
      <div class="flex flex-wrap items-center justify-end gap-1">
        <YdButton variant="outline" tone="neutral" size="sm" icon="circle-check" :aria-label="t('flow.validate')" :title="t('flow.validate')" @click="validate">
          {{ t('flow.validate') }}
          <YdBadge v-if="errorCount" tone="danger" :count="errorCount" />
        </YdButton>
        <YdButton variant="ghost" tone="neutral" size="sm" icon="layout-grid" icon-only :aria-label="t('flow.auto_layout')" :title="t('flow.auto_layout')" :disabled="readonly" @click="autoLayout" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="undo-2" icon-only :aria-label="t('flow.undo')" :title="t('flow.undo')" :disabled="readonly || undoCount === 0" @click="undo" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="redo-2" icon-only :aria-label="t('flow.redo')" :title="t('flow.redo')" :disabled="readonly || redoCount === 0" @click="redo" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="plus" icon-only :aria-label="t('flow.zoom_in')" :title="t('flow.zoom_in')" @click="setZoom((graph.scaling ?? 1) * 1.2)" />
        <span class="yd-numeric w-10 text-center text-[11px] text-subtle">{{ zoomPercent }}%</span>
        <YdButton variant="ghost" tone="neutral" size="sm" icon="minus" icon-only :aria-label="t('flow.zoom_out')" :title="t('flow.zoom_out')" @click="setZoom((graph.scaling ?? 1) / 1.2)" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="target" icon-only :aria-label="t('flow.fit')" :title="t('flow.fit')" @click="fit" />
        <YdButton
          variant="ghost"
          tone="neutral"
          size="sm"
          icon="map"
          icon-only
          :aria-label="t('flow.minimap')"
          :title="t('flow.minimap')"
          :aria-pressed="minimapVisible"
          @click="minimapVisible = !minimapVisible"
        />
        <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="save" icon-only :aria-label="t('flow.save')" :title="t('flow.save')" @click="save" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="download" icon-only :aria-label="t('flow.export_json')" :title="t('flow.export_json')" @click="exportJson" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="upload" icon-only :aria-label="t('flow.import_json')" :title="t('flow.import_json')" :disabled="readonly" @click="triggerImport" />
        <YdButton
          v-if="!running"
          variant="solid"
          tone="primary"
          size="sm"
          icon="play"
          :aria-label="t('flow.run')"
          :disabled="readonly || errorCount > 0"
          @click="run"
        >
          {{ t('flow.run') }}
        </YdButton>
        <YdButton v-else variant="soft" tone="danger" size="sm" icon="circle-stop" :aria-label="t('flow.stop')" @click="stop">
          {{ t('flow.stop') }}
        </YdButton>
      </div>
    </header>

    <div
      class="yd-flow-body"
      :data-palette="paletteVisible ? 'true' : undefined"
      :data-inspector="inspectorVisible ? 'true' : undefined"
      v-yd-style="{ gridTemplateColumns: bodyColumns }"
    >
      <aside v-if="paletteVisible" class="yd-flow-palette" :aria-label="t('flow.palette')">
        <div class="border-b border-border p-2">
          <YdInput v-model="query" size="sm" prefix-icon="search" :placeholder="t('flow.palette_search')" :aria-label="t('flow.palette_search')" />
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-2">
          <p v-if="paletteGroups.length === 0" class="py-4 text-center text-xs text-subtle">{{ t('common.no_results') }}</p>
          <section v-for="group in paletteGroups" :key="group.category" class="mb-2">
            <p class="yd-menu-label">{{ group.label }}</p>
            <button
              v-for="definition in group.items"
              :key="definition.type"
              type="button"
              class="yd-flow-palette-item"
              :draggable="!readonly"
              :disabled="readonly"
              @dragstart="onPaletteDragStart($event, definition.type)"
              @click="addNode(definition.type)"
            >
              <span class="grid size-6 shrink-0 place-items-center rounded" v-yd-style="{ background: `${definition.color}18`, color: definition.color }">
                <YdIcon :name="definition.icon" :size="13" decorative />
              </span>
              <span class="min-w-0 flex-1 truncate text-left">{{ t(definition.labelKey) }}</span>
            </button>
          </section>
        </div>
        <p class="border-t border-border p-2 text-[11px] text-subtle">{{ t('flow.drop_hint') }}</p>
      </aside>

      <div
        ref="canvasRef"
        class="yd-flow-canvas"
        :aria-busy="running ? 'true' : undefined"
        @dragover.prevent
        @drop="onDrop"
        @click="onCanvasClick"
        @keydown.capture="onCanvasKeydownCapture"
        @pointerdown.capture="onCanvasPointerDown"
        @pointerup.capture="onCanvasPointerUp"
      >
        <BaklavaEditor :view-model="viewModel">
          <template #background>
            <div class="yd-flow-grid" aria-hidden="true" />
          </template>
          <template #connection="{ connection }">
            <YdFlowConnection
              :connection="connection"
              :marker-prefix="markerPrefix"
              :arrow="edgeSetting(connection.id).arrow"
              :animated="edgeSetting(connection.id).animated"
              :selected="selectedEdgeId === connection.id"
              :focused="focusedItem?.kind === 'edge' && focusedItem.id === connection.id"
              :label="edgeAriaLabel(connection)"
              :tabindex="edgeTabIndex(connection.id)"
              @focus="onEdgeFocus(connection.id)"
              @keydown="handleItemKeydown($event, { kind: 'edge', id: connection.id })"
              @click.stop="selectEdge(connection.id)"
            />
          </template>
        </BaklavaEditor>
        <div
          v-if="minimapVisible"
          class="yd-flow-minimap"
          role="group"
          :aria-label="t('flow.minimap')"
          @pointerdown.stop
        >
          <div class="yd-flow-minimap-head">
            <span class="yd-flow-minimap-title">{{ t('flow.minimap') }}</span>
            <button
              type="button"
              class="yd-flow-minimap-close"
              :aria-label="t('common.close')"
              :title="t('common.close')"
              @click.stop="minimapVisible = false"
            >
              <YdIcon name="x" :size="11" decorative />
            </button>
          </div>
          <svg
            class="yd-flow-minimap-svg"
            :width="MINIMAP_WIDTH"
            :height="MINIMAP_HEIGHT"
            :viewBox="`0 0 ${MINIMAP_WIDTH} ${MINIMAP_HEIGHT}`"
            role="button"
            tabindex="0"
            :aria-label="t('flow.minimap')"
            @pointerdown.stop="onMinimapPointerDown"
            @click.stop="onMinimapClick"
            @keydown.stop="onMinimapKeydown"
          >
            <line
              v-for="(edge, index) in minimapEdges"
              :key="`minimap-edge-${index}-${edge.id}`"
              class="yd-flow-minimap-edge"
              :data-yd-edge-id="edge.id"
              :data-selected="edge.selected ? 'true' : undefined"
              :data-animated="edge.animated ? 'true' : undefined"
              :x1="edge.x1"
              :y1="edge.y1"
              :x2="edge.x2"
              :y2="edge.y2"
            />
            <rect
              v-for="(node, index) in minimapNodes"
              :key="`minimap-node-${index}-${node.id}`"
              class="yd-flow-minimap-node"
              :data-yd-node-id="node.id"
              :data-selected="node.selected ? 'true' : undefined"
              :x="node.x"
              :y="node.y"
              :width="node.width"
              :height="node.height"
              rx="1.5"
            />
            <rect
              v-if="minimapViewport"
              class="yd-flow-minimap-viewport"
              :x="minimapViewport.x"
              :y="minimapViewport.y"
              :width="minimapViewport.width"
              :height="minimapViewport.height"
            />
          </svg>
        </div>
        <p class="sr-only" role="status" aria-live="polite">{{ canvasStatusText }}</p>
        <div v-if="readonly" class="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
          <YdBadge tone="warning" variant="soft">{{ t('flow.readonly') }}</YdBadge>
        </div>
        <div v-if="running" class="absolute bottom-2 left-2 flex items-center gap-2 rounded-control border border-border bg-surface px-2 py-1 text-xs text-muted shadow-raised" role="status" aria-live="polite">
          <YdSpinner :size="12" />
          {{ t('flow.running') }}
        </div>
      </div>

      <aside v-if="inspectorVisible" class="yd-flow-inspector" :aria-label="t('flow.inspector')">
        <header class="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <h3 class="text-xs font-semibold text-foreground">
            {{ selectedConnection ? t('flow.edge_properties') : t('flow.inspector') }}
          </h3>
          <YdBadge v-if="selectedNode && !selectedConnection" :tone="selectedNode.status === 'failed' ? 'danger' : selectedNode.status === 'success' ? 'success' : selectedNode.status === 'running' ? 'primary' : 'neutral'" variant="soft">
            {{ t(`flow.${selectedNode.status ?? 'idle'}`) }}
          </YdBadge>
        </header>
        <div v-if="selectedConnection" class="min-h-0 flex-1 overflow-y-auto p-3">
          <div class="flex flex-col gap-3">
            <div class="yd-field">
              <label class="yd-label" :for="edgeArrowId">{{ t('flow.arrow_mode') }}</label>
              <YdSelect
                :id="edgeArrowId"
                :model-value="selectedEdgeSettings.arrow"
                :options="arrowOptions"
                size="sm"
                :clearable="false"
                :disabled="readonly"
                @update:model-value="onArrowModeChange"
              />
            </div>
            <div class="yd-field">
              <YdSwitch
                :model-value="selectedEdgeSettings.animated"
                :label="t('flow.animated')"
                :disabled="readonly"
                @update:model-value="(value) => updateEdgeSetting({ animated: value })"
              />
              <p class="yd-hint">{{ t('flow.animated_hint') }}</p>
            </div>
            <code class="yd-tag w-fit">{{ selectedConnection.id }}</code>
            <div class="flex flex-wrap gap-1.5 border-t border-border pt-2">
              <YdButton variant="ghost" tone="danger" size="xs" icon="trash" :disabled="readonly" @click="deleteSelectedEdge">
                {{ t('flow.delete_edge') }}
              </YdButton>
            </div>
          </div>
        </div>
        <div v-else-if="!selectedNode" class="p-4 text-xs text-subtle">{{ t('flow.inspector_empty') }}</div>
        <div v-else class="min-h-0 flex-1 overflow-y-auto p-3">
          <div class="flex flex-col gap-3">
            <div class="yd-field">
              <label class="yd-label" :for="nodeTitleId">{{ t('flow.node_title') }}</label>
              <YdInput :id="nodeTitleId" :model-value="selectedNode.title" size="sm" :disabled="readonly" @update:model-value="onNodeTitle" />
            </div>
            <div class="yd-field">
              <span class="yd-label">{{ t('flow.node_type') }}</span>
              <code class="yd-tag w-fit">{{ selectedNode.type }}</code>
            </div>
            <div v-if="selectedNode.message" class="yd-field">
              <span class="yd-label">{{ t('flow.status') }}</span>
              <p class="yd-hint break-words" :class="selectedNode.status === 'failed' ? 'text-danger' : undefined">
                {{ selectedNode.message }}
              </p>
            </div>
            <div v-if="typeof selectedNode.durationMs === 'number'" class="yd-field">
              <span class="yd-label">{{ t('flow.duration') }}</span>
              <span class="yd-numeric text-xs text-muted">{{ selectedNode.durationMs }} ms</span>
            </div>
            <template v-if="selectedDefinition">
              <div v-for="field in selectedDefinition.config" :key="field.key" class="yd-field">
                <label class="yd-label" :for="configFieldId(field.key)">
                  {{ displayFieldLabel(field.labelKey) }}
                  <span v-if="field.required" class="text-danger">*</span>
                </label>
                <YdSwitch
                  v-if="field.type === 'boolean'"
                  :model-value="Boolean(configValue(selectedNode, field.key))"
                  :label="displayFieldLabel(field.labelKey)"
                  :disabled="readonly"
                  @update:model-value="(value) => updateConfig(selectedNode, field.key, value)"
                />
                <YdSelect
                  v-else-if="field.type === 'select'"
                  :id="configFieldId(field.key)"
                  :model-value="String(configValue(selectedNode, field.key) ?? '')"
                  :options="(field.options ?? []).map((option) => ({ value: option.value, label: optionLabel(option.labelKey) }))"
                  size="sm"
                  :clearable="false"
                  :disabled="readonly"
                  @update:model-value="(value) => updateConfig(selectedNode, field.key, value)"
                />
                <YdInput
                  v-else-if="field.type === 'number'"
                  :id="configFieldId(field.key)"
                  type="number"
                  :model-value="Number(configValue(selectedNode, field.key) ?? 0)"
                  size="sm"
                  :min="field.min"
                  :max="field.max"
                  :disabled="readonly"
                  @update:model-value="(value) => updateConfig(selectedNode, field.key, value === '' ? null : Number(value))"
                />
                <YdTextarea
                  v-else-if="field.type === 'json'"
                  :id="configFieldId(field.key)"
                  :model-value="jsonDraft(selectedNode, field.key)"
                  :rows="4"
                  :disabled="readonly"
                  :invalid="Boolean(jsonErrors[jsonDraftKey(selectedNode, field.key)])"
                  @update:model-value="(value) => updateJsonDraft(selectedNode, field.key, value)"
                />
                <YdTextarea
                  v-else-if="field.type === 'textarea'"
                  :id="configFieldId(field.key)"
                  :model-value="String(configValue(selectedNode, field.key) ?? '')"
                  :rows="3"
                  :disabled="readonly"
                  @update:model-value="(value) => updateConfig(selectedNode, field.key, value)"
                />
                <YdInput
                  v-else
                  :id="configFieldId(field.key)"
                  :model-value="String(configValue(selectedNode, field.key) ?? '')"
                  size="sm"
                  :disabled="readonly"
                  @update:model-value="(value) => updateConfig(selectedNode, field.key, value)"
                />
                <p v-if="jsonErrors[jsonDraftKey(selectedNode, field.key)]" class="text-[11px] text-danger">
                  {{ jsonErrors[jsonDraftKey(selectedNode, field.key)] }}
                </p>
              </div>
              <div class="flex flex-wrap gap-1.5 border-t border-border pt-2">
                <YdButton variant="ghost" tone="neutral" size="xs" icon="copy" :disabled="readonly" @click="duplicateSelected">
                  {{ t('flow.duplicate') }}
                </YdButton>
                <YdButton variant="ghost" tone="danger" size="xs" icon="trash" :disabled="readonly" @click="deleteSelected">
                  {{ t('flow.delete') }}
                </YdButton>
              </div>
            </template>
          </div>
        </div>

        <details v-if="runLog.length > 0" class="border-t border-border">
          <summary class="cursor-pointer px-3 py-2 text-xs font-medium text-muted">{{ t('flow.execution_log') }}</summary>
          <div class="max-h-40 overflow-y-auto px-3 pb-2 font-mono text-[11px]" role="log" aria-live="polite" aria-relevant="additions">
            <p v-for="(entry, index) in runLog" :key="index" :class="entry.level === 'error' ? 'text-danger' : entry.level === 'warn' ? 'text-warning' : 'text-muted'">
              {{ entry.message }}
            </p>
          </div>
        </details>
      </aside>
    </div>

    <section v-if="showIssues" class="yd-flow-issues" :aria-label="t('flow.validate')">
      <p class="sr-only" aria-live="polite" aria-atomic="true">{{ issueAnnouncement }}</p>
      <header class="flex items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-medium">
          <YdBadge v-if="visibleErrorCount" tone="danger" variant="soft">{{ t('flow.errors', { count: visibleErrorCount }) }}</YdBadge>
          <YdBadge v-if="visibleWarningCount" tone="warning" variant="soft">{{ t('flow.warnings', { count: visibleWarningCount }) }}</YdBadge>
          <span v-if="visibleErrorCount === 0 && visibleWarningCount === 0 && suppressedCount === 0" class="text-success">{{ t('flow.validation_passed') }}</span>
          <span v-if="suppressedCount > 0" class="text-[11px] text-subtle" data-yd-diagnostics-suppressed="true">{{ t('flow.diagnostics_filtered', { count: suppressedCount }) }}</span>
        </span>
        <button type="button" class="text-xs text-subtle" :aria-label="t('common.close')" @click="showIssues = false">
          <YdIcon name="x" :size="13" decorative />
        </button>
      </header>
      <ul class="mt-1 max-h-28 overflow-y-auto">
        <li v-for="(issue, index) in visibleIssues" :key="`${issue.code}-${issue.nodeId ?? ''}-${issue.edgeId ?? ''}-${JSON.stringify(issue.params ?? {})}-${index}`">
          <button
            type="button"
            class="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-[11px]"
            :class="issue.severity === 'error' ? 'text-danger' : 'text-warning'"
            @click="selectIssue(issue)"
          >
            <YdIcon :name="issue.severity === 'error' ? 'circle-x' : 'triangle-exclamation-point'" :size="12" decorative class="mt-0.5 shrink-0" />
            <span>{{ issueText(issue) }}</span>
          </button>
        </li>
        <li v-for="(warning, index) in visibleWarnings" :key="`${warning.message}-${index}`" class="px-1 py-0.5 text-[11px] text-warning">{{ loadWarningText(warning) }}</li>
      </ul>
    </section>

    <footer class="yd-flow-footer">
      <span>{{ t('flow.nodes') }}: <span class="yd-numeric">{{ nodeCount }}</span></span>
      <span>{{ t('flow.edges') }}: <span class="yd-numeric">{{ edgeCount }}</span></span>
      <span class="ml-auto">{{ t('flow.canvas_hint') }}</span>
    </footer>

    <input ref="importInput" type="file" accept="application/json,.json" class="hidden" @change="onImportFile" />

    <YdConfirmDialog
      v-model="deleteConfirmOpen"
      :title="t('flow.confirm_delete', { count: deleteConfirmCount })"
      @confirm="performDeleteSelected"
    />
  </div>
</template>

<style scoped>
/* Keyboard focus stays visible without decorative pointer hover. | 键盘焦点可见，但不做指针悬停装饰。 */
.yd-flow-canvas :deep(.baklava-node:focus-visible) {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.yd-flow-canvas :deep(.yd-flow-connection:focus-visible) {
  outline: 2px solid var(--color-primary);
  outline-offset: 4px;
  border-radius: var(--radius-control);
}

.yd-flow-canvas :deep(.yd-flow-connection:focus-visible .baklava-connection) {
  stroke: var(--color-primary);
}
</style>