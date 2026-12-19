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
import YdConfirmDialog from '../components/feedback/YdConfirmDialog/YdConfirmDialog.vue'
import {
  applyWorkflowToBaklava,
  checkWorkflowConnection,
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
  /** Non-blocking load warnings (unknown nodes, rejected connections). | 非阻断加载警告（未知节点、被拒连线）。 */
  'import-warning': [warnings: string[]]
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
// External model sync is coalesced into one deferred signature pass. | 外部模型同步合并为一次延迟签名。
let externalCheckQueued = false
let externalCheckOwned = false
let lastEmittedModel: YdWorkflowGraph | null = null
let disposed = false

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

const hookToken = Symbol('ydWorkflowStatusHook')
let nodeMenu: HTMLElement | null = null
let closeNodeMenu: (() => void) | null = null
let menuReturnFocus: HTMLElement | null = null

type MenuNode = {
  id: string
  title: string
  type: string
}

/** Closes the menu and optionally returns focus to the element that opened it. | 关闭菜单，可选归还焦点到打开它的元素。 */
function closeMenu(restoreFocus = false): void {
  const returnTarget = menuReturnFocus
  menuReturnFocus = null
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

function openNodeMenu(
  node: MenuNode,
  clientX: number,
  clientY: number,
  trigger?: HTMLElement,
): void {
  if (props.readonly) return
  closeMenu()
  menuReturnFocus = trigger ?? null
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
      openNodeMenu(node as MenuNode, rect.right - 160, rect.bottom + 4, button)
    })
    el.appendChild(button)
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

// Establish-time validation: the shared validator checks cycles, cardinality, port types and
// self-loops. Invalid connections are rolled back and surfaced as a visible warning.
// 建立时校验：共享校验器检查环路、基数、端口类型与自环。非法连线回滚并显示可见警告。
const connectionValidationToken = Symbol('ydWorkflowConnectionValidation')
graph.events.addConnection.subscribe(connectionValidationToken, (connection) => {
  if (props.readonly || loadingModel) return
  const rejected = checkWorkflowConnection(viewModel, connection.id, definitions.value)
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
const errorCount = computed(() => issues.value.filter((issue) => issue.severity === 'error').length)
const warningCount = computed(() => issues.value.filter((issue) => issue.severity === 'warning').length)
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

function loadModel(model: YdWorkflowGraph): YdWorkflowGraph {
  // Replacing the graph invalidates any active run and its generation. | 替换图会中止当前运行并使其代次失效。
  cancelActiveRun()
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
    issues.value = validateWorkflowGraph(applied, definitions.value)
    viewModel.commandHandler.executeCommand(CLEAR_HISTORY_COMMAND)
    internalSignature = signature(applied)
    lastCommittedName = applied.name ?? ''
    lastLayoutSignature = layoutFingerprint()
    // Warnings-only loads must open the panel too. | 只有警告的加载也必须展开校验面板。
    showIssues.value = issues.value.length > 0 || warnings.value.length > 0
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
    instance.durationMs = undefined
    instance.events.update.emit(null)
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
    node.events.update.emit(null)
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
        node.events.update.emit(null)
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
    // Load warnings stay visible and are forwarded to hosts that log imports.
    // 加载警告保持可见，并转发给需要记录导入结果的宿主。
    if (warnings.value.length > 0) {
      showIssues.value = true
      emit('import-warning', [...warnings.value])
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    emit('import-error', `${t('flow.invalid_json')}: ${detail}`)
  }
}

function onCanvasKeydownCapture(event: KeyboardEvent): void {
  if (!props.readonly || isTypingTarget(event.target)) return
  const mod = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  // BaklavaJS handles editing hotkeys on its own element even in readonly mode. Intercept only
  // those keys so Enter/Space/arrows/Escape can still reach focused nodes and connections.
  // BaklavaJS 即使只读也会在编辑器元素上处理编辑快捷键。仅拦截这些键，
  // 让 Enter/Space/方向键/Escape 仍能到达聚焦的节点与连线。
  const editingShortcut =
    event.key === 'Delete' ||
    event.key === 'Backspace' ||
    (mod && ['z', 'y', 'x', 'v'].includes(key))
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
        :aria-busy="running ? 'true' : undefined"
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
              :focused="focusedItem?.kind === 'edge' && focusedItem.id === connection.id"
              :label="edgeAriaLabel(connection)"
              :tabindex="edgeTabIndex(connection.id)"
              @focus="onEdgeFocus(connection.id)"
              @keydown="handleItemKeydown($event, { kind: 'edge', id: connection.id })"
              @click.stop="selectEdge(connection.id)"
            />
          </template>
        </BaklavaEditor>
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
      <header class="flex items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-medium">
          <YdBadge v-if="errorCount" tone="danger" variant="soft">{{ t('flow.errors', { count: errorCount }) }}</YdBadge>
          <YdBadge v-if="warningCount" tone="warning" variant="soft">{{ t('flow.warnings', { count: warningCount }) }}</YdBadge>
          <span v-if="errorCount === 0 && warningCount === 0 && warnings.length === 0" class="text-success">{{ t('flow.validation_passed') }}</span>
        </span>
        <button type="button" class="text-xs text-subtle" :aria-label="t('common.close')" @click="showIssues = false">
          <YdIcon name="x" :size="13" decorative />
        </button>
      </header>
      <ul class="mt-1 max-h-28 overflow-y-auto">
        <li v-for="(issue, index) in issues" :key="`${issue.code}-${issue.nodeId ?? ''}-${issue.edgeId ?? ''}-${JSON.stringify(issue.params ?? {})}-${index}`">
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