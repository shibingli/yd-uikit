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
  downloadText,
  hasWorkflowErrors,
  isTypingTarget,
  normalizeWorkflowGraph,
  runWorkflowGraph,
  serializeWorkflowGraph,
  validateWorkflowGraph,
  type YdWorkflowArrowMode,
  type YdWorkflowExecutor,
  type YdWorkflowGraph,
  type YdWorkflowIssue,
  type YdWorkflowNodeDefinition,
  type YdWorkflowRunEvent,
  type YdWorkflowRunResult,
} from '@yd-uikit/headless'
import {
  BaklavaEditor,
  CLEAR_HISTORY_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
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
import {
  applyWorkflowToBaklava,
  createWorkflowNodeInstance,
  graphToWorkflow,
  registerWorkflowNodeTypes,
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
    readonly?: boolean
    height?: string
    showPalette?: boolean
    showInspector?: boolean
    ariaLabel?: string
  }>(),
  {
    modelValue: undefined,
    definitions: undefined,
    executor: undefined,
    readonly: false,
    height: '42rem',
    showPalette: true,
    showInspector: true,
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
}>()

const { t } = useYdI18n()
const uid = useId()
const markerPrefix = `yd-flow-${uid}`
const edgeArrowId = `yd-flow-edge-arrow-${uid}`
const nodeTitleId = `yd-flow-node-title-${uid}`
const configFieldId = (key: string) => `yd-flow-config-${uid}-${key}`
const viewModel = useBaklava()
const graph = viewModel.displayedGraph
const definitions = computed(() => props.definitions ?? BUILTIN_WORKFLOW_NODES)
const canvasRef = ref<HTMLElement | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const modelName = ref('')
const query = ref('')
const issues = ref<YdWorkflowIssue[]>([])
const warnings = ref<string[]>([])
const showIssues = ref(false)
const paletteVisible = ref(props.showPalette)
const inspectorVisible = ref(props.showInspector)
const running = ref(false)
const runLog = ref<Array<{ level: 'info' | 'warn' | 'error'; message: string }>>([])
const jsonDrafts = ref<Record<string, string>>({})
const jsonErrors = ref<Record<string, string>>({})
let abortController: AbortController | null = null
let runSequence = 0
let internalSignature = ''
let loadingModel = false
// Local mutation tracking: commit only after actual graph changes. | 本地变更跟踪：仅在实际图变化后提交。
let graphDirty = false
let lastCommittedName = ''
let lastLayoutSignature = ''
// External model sync is coalesced into one deferred signature pass. | 外部模型同步合并为一次延迟签名。
let externalCheckQueued = false
let externalCheckOwned = false
let lastEmittedModel: YdWorkflowGraph | null = null
let disposed = false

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

const hookToken = Symbol('ydWorkflowStatusHook')
let nodeMenu: HTMLElement | null = null
let closeNodeMenu: (() => void) | null = null

type MenuNode = {
  id: string
  title: string
  type: string
}

function closeMenu(): void {
  closeNodeMenu?.()
  closeNodeMenu = null
  nodeMenu?.remove()
  nodeMenu = null
}

function selectNodeForInspector(node: { id: string }): void {
  const instance = graph.findNodeById(node.id)
  if (instance) {
    selectedEdgeId.value = null
    graph.selectedNodes = [instance]
  }
}

function openNodeMenu(node: MenuNode, clientX: number, clientY: number): void {
  if (props.readonly) return
  closeMenu()
  const menu = document.createElement('div')
  menu.className = 'yd-flow-node-menu'
  menu.setAttribute('role', 'menu')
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

  document.body.appendChild(menu)
  nodeMenu = menu

  const onPointerDown = (event: PointerEvent): void => {
    if (event.target instanceof Node && menu.contains(event.target)) return
    closeMenu()
  }
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') closeMenu()
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeydown, true)
  closeNodeMenu = () => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeydown, true)
  }
}

viewModel.hooks.renderNode.subscribe(hookToken, ({ node, el }) => {
  const instance = node as WorkflowNodeInstance
  el.dataset.status = instance.status ?? 'idle'
  el.dataset.nodeType = node.type

  // Replace Baklava's hard-coded English kebab menu with a localised, body-level menu.
  // 用本地化、挂载到 body 的菜单替换 Baklava 硬编码英文菜单。
  if (!el.querySelector(':scope > .yd-flow-node-menu-button')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'yd-flow-node-menu-button'
    button.setAttribute('aria-label', t('flow.inspector'))
    button.setAttribute('aria-haspopup', 'menu')
    button.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>'
    button.addEventListener('pointerdown', (event) => event.stopPropagation())
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const rect = button.getBoundingClientRect()
      openNodeMenu(node as MenuNode, rect.right - 160, rect.bottom + 4)
    })
    el.appendChild(button)
  }
  const title = el.querySelector<HTMLElement>('.__title')
  if (title && title.dataset.ydMenuBound !== 'true') {
    title.dataset.ydMenuBound = 'true'
    title.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      event.stopPropagation()
      openNodeMenu(node as MenuNode, event.clientX, event.clientY)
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
bindGraphEvent(graph.events.addConnection)
bindGraphEvent(graph.events.removeConnection)

const selectedNode = computed(() => selectedWorkflowNode(viewModel))
const selectedEdgeId = ref<string | null>(null)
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
    emit('node-select', node ? workflowNodeSnapshot(node) : null)
  },
  { flush: 'post' },
)

function edgeSetting(id: string): { arrow: YdWorkflowArrowMode; animated: boolean } {
  return edgeSettings.value[id] ?? { arrow: 'end', animated: false }
}

function selectEdge(id: string): void {
  selectedEdgeId.value = id
  graph.selectedNodes = []
}

function updateEdgeSetting(patch: Partial<{ arrow: YdWorkflowArrowMode; animated: boolean }>): void {
  if (props.readonly || !selectedEdgeId.value) return
  const id = selectedEdgeId.value
  const next = { ...edgeSetting(id), ...patch }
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
  commitGraph()
}

function onArrowModeChange(value: unknown): void {
  const mode = String(value)
  if (mode === 'none' || mode === 'end' || mode === 'both') {
    updateEdgeSetting({ arrow: mode })
  }
}
const zoomPercent = computed(() => Math.round((graph.scaling ?? 1) * 100))
const errorCount = computed(() => issues.value.filter((issue) => issue.severity === 'error').length)
const warningCount = computed(() => issues.value.filter((issue) => issue.severity === 'warning').length)
const nodeCount = computed(() => graph.nodes.length)
const edgeCount = computed(() => graph.connections.length)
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
  // 序列化原始对象，避免父级响应式模型上的代理陷阱。
  return JSON.stringify(toRaw(model))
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

function commitGraph(force = false): void {
  if (loadingModel) return
  // Skip no-op commits (canvas clicks, empty undo/redo, untouched name input). | 跳过无变化的提交（画布点击、空撤销/重做、未改动的名称输入）。
  if (!force && !graphDirty && modelName.value === lastCommittedName) return
  const model = currentModel()
  const next = signature(model)
  graphDirty = false
  if (!force && next === internalSignature) {
    lastCommittedName = model.name
    return
  }
  internalSignature = next
  lastCommittedName = model.name
  lastEmittedModel = model
  lastLayoutSignature = layoutFingerprint()
  emit('update:modelValue', model)
  emit('change', model)
}

function loadModel(model: YdWorkflowGraph): YdWorkflowGraph {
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
    // Draft edits belong to the previous node instances. | 草稿编辑属于旧节点实例，必须随重载清空。
    jsonDrafts.value = {}
    jsonErrors.value = {}
    warnings.value = result.warnings
    // Build the applied model once and reuse it for validation and signing. | 仅构建一次应用后的模型，用于校验与签名。
    const applied = currentModel()
    issues.value = validateWorkflowGraph(applied, definitions.value)
    viewModel.commandHandler.executeCommand(CLEAR_HISTORY_COMMAND)
    internalSignature = signature(applied)
    lastCommittedName = applied.name ?? ''
    lastLayoutSignature = layoutFingerprint()
    showIssues.value = issues.value.length > 0
    return applied
  } finally {
    graphDirty = false
    loadingModel = false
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
  abortController?.abort()
  closeMenu()
  viewModel.hooks.renderNode.unsubscribe(hookToken)
  for (const token of eventTokens) {
    // Events share the same unsubscribe token contract. | 事件共享同一退订令牌约定。
    graph.events.addNode.unsubscribe(token)
    graph.events.removeNode.unsubscribe(token)
    graph.events.addConnection.unsubscribe(token)
    graph.events.removeConnection.unsubscribe(token)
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

function onCanvasPointerDown(): void {
  if (props.readonly) return
  // A drag may end outside the canvas; keep the graph dirty until the pointerup check.
  // 拖拽可能在画布外结束；在指针抬起检查前保持脏标记。
  graphDirty = true
}

function onCanvasPointerUp(): void {
  if (props.readonly) return
  // Node drags mutate positions without graph events; compare a cheap layout fingerprint first.
  // 节点拖拽不会触发图事件；先比较低成本的布局指纹。
  if (layoutFingerprint() === lastLayoutSignature) {
    graphDirty = false
    return
  }
  graphDirty = true
  commitGraph()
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
  if (props.readonly) return
  viewModel.commandHandler.executeCommand(UNDO_COMMAND)
  graphDirty = true
  commitGraph()
}

function redo(): void {
  if (props.readonly) return
  viewModel.commandHandler.executeCommand(REDO_COMMAND)
  graphDirty = true
  commitGraph()
}

function deleteSelected(): void {
  if (props.readonly) return
  if (selectedEdgeId.value) {
    deleteSelectedEdge()
    return
  }
  for (const node of [...graph.selectedNodes]) graph.removeNode(node)
  commitGraph()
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
  copy.config = JSON.parse(JSON.stringify(source.config)) as Record<string, unknown>
  graph.addNode(copy)
  graph.selectedNodes = [copy]
  commitGraph()
}

function autoLayout(): void {
  if (props.readonly) return
  const laidOut = autoLayoutWorkflow(currentModel(), { direction: 'TB' })
  for (const node of graph.nodes) {
    const target = laidOut.nodes.find((item) => item.id === node.id)
    if (target) (node as WorkflowNodeInstance).position = { ...target.position }
  }
  fit()
  graphDirty = true
  commitGraph()
}

function validate(): YdWorkflowIssue[] {
  issues.value = validateWorkflowGraph(currentModel(), definitions.value)
  showIssues.value = true
  emit('validate', issues.value)
  return issues.value
}

function issueText(issue: YdWorkflowIssue): string {
  return t(issue.messageKey, issue.params)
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

function warningText(warning: string): string {
  const separator = warning.indexOf(':')
  if (separator <= 0) return warning
  const key = warningMessageKeys[warning.slice(0, separator)]
  if (!key) return warning
  const detail = warning.slice(separator + 1)
  return t(key, { type: detail, id: detail })
}

function selectIssue(issue: YdWorkflowIssue): void {
  if (!issue.nodeId) return
  const node = graph.findNodeById(issue.nodeId)
  if (node) graph.selectedNodes = [node]
}

function onNodeTitle(value: string | number | null | undefined): void {
  const node = selectedNode.value
  if (!node || props.readonly) return
  const next = String(value ?? '')
  if (node.title === next) return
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

function resetNodeStatuses(): void {
  for (const node of graph.nodes) {
    const instance = node as WorkflowNodeInstance
    instance.status = 'idle'
    instance.message = ''
    instance.events.update.emit(null)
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
  const model = currentModel()
  emit('run-start', model)
  const onEvent = (event: YdWorkflowRunEvent): void => {
    if (runId !== runSequence) return
    if (event.nodeId) {
      const node = graph.findNodeById(event.nodeId) as WorkflowNodeInstance | undefined
      if (node) {
        if (event.type === 'node-start') node.status = 'running'
        if (event.type === 'node-finish') {
          node.status = event.status === 'failed' ? 'failed' : event.status === 'skipped' ? 'skipped' : 'success'
          node.message = event.message ?? ''
        }
        if (event.type === 'node-skip') node.status = 'skipped'
        node.events.update.emit(null)
      }
    }
    if (event.type === 'log' && event.message) {
      runLog.value.push({ level: event.level ?? 'info', message: warningText(event.message) })
      if (runLog.value.length > 200) runLog.value.splice(0, runLog.value.length - 200)
    }
    if (event.type === 'error' && event.message) {
      runLog.value.push({ level: 'error', message: t(event.message) })
    }
  }
  try {
    const result = await runWorkflowGraph(model, {
      executor: props.executor,
      signal: controller.signal,
      onEvent,
      definitions: definitions.value,
    })
    if (runId !== runSequence) return
    emit('run', result)
    if (result.status === 'failed') {
      runLog.value.push({ level: 'error', message: t('flow.execution_failed', { message: result.error ?? '' }) })
    } else if (result.status === 'success') {
      runLog.value.push({ level: 'info', message: t('flow.execution_finished') })
    }
  } finally {
    // A newer run may already own the state; only the current run cleans up.
    // 更新的运行可能已接管状态；仅当前运行负责清理。
    if (runId === runSequence) {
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
  abortController?.abort()
  runSequence += 1
  running.value = false
  abortController = null
}

function save(): void {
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
  try {
    const text = await file.text()
    const parsed = JSON.parse(text)
    const normalized = normalizeWorkflowGraph(parsed)
    if (normalized.errors.length > 0) {
      emit('import-error', normalized.errors.join(', '))
      return
    }
    loadModel(normalized.graph)
    commitGraph(true)
  } catch (error) {
    emit('import-error', error instanceof Error ? error.message : String(error))
  }
}

function onCanvasKeydownCapture(event: KeyboardEvent): void {
  if (!props.readonly || isTypingTarget(event.target)) return
  // BaklavaJS handles editing hotkeys (delete, undo, redo, copy) on its own element even in
  // readonly mode. Intercept them before the editor sees the event, while keeping the
  // read-only-safe shortcuts handled by onCanvasKeydown.
  // BaklavaJS 即使处于只读模式也会在编辑器元素上处理删除、撤销、重做、复制等快捷键。
  // 在编辑器接收事件前拦截，同时保留 onCanvasKeydown 中的只读安全快捷键。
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
    deleteSelected()
  } else if (event.key === 'Escape') {
    showIssues.value = false
  }
}
</script>

<template>
  <div
    class="yd-flow yd-flow-designer"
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
          <YdInput v-model="modelName" size="sm" :aria-label="t('flow.title')" :disabled="readonly" @blur="commitGraph()" @enter="commitGraph()" />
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
        <YdButton variant="ghost" tone="neutral" size="sm" icon="undo-2" icon-only :aria-label="t('flow.undo')" :title="t('flow.undo')" :disabled="readonly" @click="undo" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="redo-2" icon-only :aria-label="t('flow.redo')" :title="t('flow.redo')" :disabled="readonly" @click="redo" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="plus" icon-only :aria-label="t('flow.zoom_in')" :title="t('flow.zoom_in')" @click="setZoom((graph.scaling ?? 1) * 1.2)" />
        <span class="yd-numeric w-10 text-center text-[11px] text-subtle">{{ zoomPercent }}%</span>
        <YdButton variant="ghost" tone="neutral" size="sm" icon="minus" icon-only :aria-label="t('flow.zoom_out')" :title="t('flow.zoom_out')" @click="setZoom((graph.scaling ?? 1) / 1.2)" />
        <YdButton variant="ghost" tone="neutral" size="sm" icon="target" icon-only :aria-label="t('flow.fit')" :title="t('flow.fit')" @click="fit" />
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
        @dragover.prevent
        @drop="onDrop"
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
              @click.stop="selectEdge(connection.id)"
            />
          </template>
        </BaklavaEditor>
        <div v-if="readonly" class="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
          <YdBadge tone="warning" variant="soft">{{ t('flow.readonly') }}</YdBadge>
        </div>
        <div v-if="running" class="absolute bottom-2 left-2 flex items-center gap-2 rounded-control border border-border bg-surface px-2 py-1 text-xs text-muted shadow-raised" role="status">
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
          <div class="max-h-40 overflow-y-auto px-3 pb-2 font-mono text-[11px]">
            <p v-for="(entry, index) in runLog" :key="index" :class="entry.level === 'error' ? 'text-danger' : entry.level === 'warn' ? 'text-warning' : 'text-muted'">
              {{ entry.message }}
            </p>
          </div>
        </details>
      </aside>
    </div>

    <section v-if="showIssues && (issues.length > 0 || warnings.length > 0)" class="yd-flow-issues" :aria-label="t('flow.validate')">
      <header class="flex items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-medium">
          <YdBadge v-if="errorCount" tone="danger" variant="soft">{{ t('flow.errors', { count: errorCount }) }}</YdBadge>
          <YdBadge v-if="warningCount" tone="warning" variant="soft">{{ t('flow.warnings', { count: warningCount }) }}</YdBadge>
          <span v-if="errorCount === 0 && warningCount === 0" class="text-success">{{ t('flow.validation_passed') }}</span>
        </span>
        <button type="button" class="text-xs text-subtle" :aria-label="t('common.close')" @click="showIssues = false">
          <YdIcon name="x" :size="13" decorative />
        </button>
      </header>
      <ul class="mt-1 max-h-28 overflow-y-auto">
        <li v-for="(issue, index) in issues" :key="`${issue.code}-${issue.nodeId ?? index}`">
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
        <li v-for="(warning, index) in warnings" :key="`${warning}-${index}`" class="px-1 py-0.5 text-[11px] text-warning">{{ warningText(warning) }}</li>
      </ul>
    </section>

    <footer class="yd-flow-footer">
      <span>{{ t('flow.nodes') }}: <span class="yd-numeric">{{ nodeCount }}</span></span>
      <span>{{ t('flow.edges') }}: <span class="yd-numeric">{{ edgeCount }}</span></span>
      <span class="ml-auto">{{ t('flow.canvas_hint') }}</span>
    </footer>

    <input ref="importInput" type="file" accept="application/json,.json" class="hidden" @change="onImportFile" />
  </div>
</template>