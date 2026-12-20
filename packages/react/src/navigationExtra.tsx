/*
 * React navigation extras: wizard, tree menu, navigation menu and command palette.
 * React 导航扩展：步骤向导、树形菜单、导航菜单与命令面板。
 */
import {
  createFocusTrap,
  cx,
  filterFuzzy,
  fuzzyScore,
  isTypingTarget,
  lockBodyScroll,
} from '@yd-uikit/headless'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { YdBadge, YdButton, YdInput, YdSpinner } from './primitives'
import { YdPopover } from './overlays'
import { YdIcon } from './icon'
import { useYdConfig, useYdI18n } from './provider'
import { useYdDomStyle } from './style'
import { useVirtualizer } from './useVirtualizer'

function portalTarget(target: HTMLElement | string | null): HTMLElement {
  if (target instanceof HTMLElement) return target
  if (typeof target === 'string') return document.querySelector<HTMLElement>(target) ?? document.body
  return document.body
}

// ---------------------------------------------------------------------------
// Wizard | 步骤向导
// ---------------------------------------------------------------------------

export interface YdWizardStep {
  key: string
  title: string
  description?: string
  icon?: string
  optional?: boolean
  disabled?: boolean
  /** Validation hook; return false or an error string to block Next. | 校验钩子；返回 false 或错误文本阻止下一步。 */
  validate?: () => boolean | string | Promise<boolean | string>
}

export interface YdWizardContext {
  step: YdWizardStep | null
  index: number
  next: () => void
  previous: () => void
  finish: () => void
}

export interface YdWizardProps {
  steps: YdWizardStep[]
  /** Controlled current step; omit for uncontrolled usage. | 受控当前步骤；省略时使用非受控模式。 */
  current?: number
  defaultCurrent?: number
  onChange?: (index: number) => void
  onFinish?: () => void
  onStepError?: (index: number, message: string) => void
  orientation?: 'horizontal' | 'vertical'
  linear?: boolean
  hideFooter?: boolean
  hideNav?: boolean
  showProgress?: boolean
  finishLabel?: string
  nextLabel?: string
  backLabel?: string
  skipLabel?: string
  ariaLabel?: string
  className?: string
  children?: ReactNode | ((context: YdWizardContext) => ReactNode)
}

export function YdWizard({
  steps,
  current,
  defaultCurrent = 0,
  onChange,
  onFinish,
  onStepError,
  orientation = 'horizontal',
  linear = true,
  hideFooter = false,
  hideNav = false,
  showProgress = true,
  finishLabel,
  nextLabel,
  backLabel,
  skipLabel,
  ariaLabel,
  className,
  children,
}: YdWizardProps) {
  const { t } = useYdI18n()
  const navRef = useRef<HTMLElement | null>(null)
  const progressRef = useRef<HTMLDivElement | null>(null)
  const [internalCurrent, setInternalCurrent] = useState(defaultCurrent)
  const [validating, setValidating] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const stepCount = steps.length
  const rawIndex = current ?? internalCurrent
  const index = Math.min(Math.max(0, rawIndex), Math.max(0, stepCount - 1))
  const currentStep = steps[index] ?? null
  const isLast = stepCount > 0 && index >= stepCount - 1
  const nextStepDisabled = !isLast && Boolean(steps[index + 1]?.disabled)
  const progress = stepCount ? Math.round((index / Math.max(1, stepCount - 1)) * 100) : 0
  const navLabel = ariaLabel || t('wizard.label')

  useYdDomStyle(progressRef, { width: `${progress}%` })

  function changeIndex(next: number): void {
    const clamped = Math.min(Math.max(0, next), Math.max(0, stepCount - 1))
    if (current === undefined) setInternalCurrent(clamped)
    setErrorMessage('')
    onChange?.(clamped)
  }

  function stepState(stepIndex: number): 'complete' | 'current' | 'pending' | 'error' {
    if (stepIndex === index) return errorMessage ? 'error' : 'current'
    if (stepIndex < index) return 'complete'
    return 'pending'
  }

  function canGoTo(stepIndex: number): boolean {
    if (stepIndex < 0 || stepIndex >= stepCount) return false
    if (steps[stepIndex]?.disabled) return false
    if (!linear || stepIndex <= index) return true
    // Forward jumps must pass every intervening validation. | 向前跳转必须通过中间步骤校验。
    return false
  }

  async function validateCurrent(): Promise<boolean> {
    const step = currentStep
    setErrorMessage('')
    if (!step?.validate) return true
    setValidating(true)
    try {
      const result = await step.validate()
      if (result === false) {
        const message = t('wizard.error')
        setErrorMessage(message)
        onStepError?.(index, message)
        return false
      }
      if (typeof result === 'string') {
        const message = result || t('wizard.error')
        setErrorMessage(message)
        onStepError?.(index, message)
        return false
      }
      return true
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : t('wizard.error')
      setErrorMessage(message)
      onStepError?.(index, message)
      return false
    } finally {
      setValidating(false)
    }
  }

  async function next(): Promise<void> {
    if (validating) return
    if (!(await validateCurrent())) return
    if (isLast) {
      onFinish?.()
      return
    }
    const target = index + 1
    if (steps[target]?.disabled) return
    changeIndex(target)
  }

  function previous(): void {
    if (validating || index === 0) return
    changeIndex(index - 1)
  }

  function skip(): void {
    if (!currentStep?.optional || validating) return
    if (isLast) {
      onFinish?.()
      return
    }
    const target = index + 1
    if (steps[target]?.disabled) return
    changeIndex(target)
  }

  function goTo(stepIndex: number): void {
    if (!canGoTo(stepIndex) || validating) return
    changeIndex(stepIndex)
  }

  function finish(): void {
    onFinish?.()
  }

  function onNavKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    const buttons = Array.from(
      navRef.current?.querySelectorAll<HTMLButtonElement>('button[data-yd-step]:not(:disabled)') ?? [],
    )
    if (buttons.length === 0) return
    const active = document.activeElement
    const currentIndex = buttons.findIndex((button) => button === active || button.contains(active))
    let nextIndex: number
    if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = buttons.length - 1
    else {
      const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
      nextIndex =
        currentIndex < 0
          ? direction > 0
            ? 0
            : buttons.length - 1
          : (currentIndex + direction + buttons.length) % buttons.length
    }
    event.preventDefault()
    buttons[nextIndex]?.focus()
  }

  if (stepCount === 0) {
    return (
      <section className={cx('flex min-w-0 flex-col gap-4', className)} aria-label={navLabel}>
        <p className="py-6 text-center text-sm text-subtle" role="status">
          {t('state.no_data')}
        </p>
      </section>
    )
  }

  const context: YdWizardContext = {
    step: currentStep,
    index,
    next: () => {
      void next()
    },
    previous,
    finish,
  }

  return (
    <section className={cx('flex min-w-0 flex-col gap-4', className)} aria-label={navLabel}>
      {!hideNav && (
        <nav ref={navRef} className="min-w-0" aria-label={t('wizard.label')} onKeyDown={onNavKeyDown}>
          <ol className={cx('flex gap-1 overflow-x-auto', orientation === 'vertical' ? 'flex-col' : 'items-start')}>
            {steps.map((step, stepIndex) => {
              const state = stepState(stepIndex)
              const disabled = !canGoTo(stepIndex)
              const circleClass =
                state === 'current'
                  ? 'border-primary bg-primary text-on-primary'
                  : state === 'complete'
                    ? 'border-success bg-success text-on-success'
                    : state === 'error'
                      ? 'border-danger bg-danger text-on-danger'
                      : 'border-border bg-surface text-subtle'
              return (
                <li
                  key={step.key}
                  className={cx(
                    'flex min-w-0 items-center gap-2',
                    orientation === 'vertical' ? 'w-full' : 'flex-1 last:flex-none',
                  )}
                >
                  <button
                    type="button"
                    data-yd-step={step.key}
                    className="flex min-w-0 items-center gap-2 rounded-control px-1 py-1 text-left focus-visible:outline-2 focus-visible:outline-primary"
                    aria-current={stepIndex === index ? 'step' : undefined}
                    disabled={disabled}
                    onClick={() => goTo(stepIndex)}
                  >
                    <span
                      className={cx(
                        'grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold',
                        circleClass,
                      )}
                      aria-hidden="true"
                    >
                      {state === 'complete' ? (
                        <YdIcon name="check" size={14} decorative />
                      ) : state === 'error' ? (
                        <YdIcon name="x" size={14} decorative />
                      ) : (
                        stepIndex + 1
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-foreground">{step.title}</span>
                      {step.description && (
                        <span className="block truncate text-[11px] text-subtle">{step.description}</span>
                      )}
                      {step.optional && (
                        <span className="block text-[11px] text-subtle">{t('wizard.optional')}</span>
                      )}
                    </span>
                    <span className="sr-only">
                      {t('wizard.of', { step: stepIndex + 1, total: stepCount })}
                    </span>
                  </button>
                  {stepIndex < steps.length - 1 && (
                    <span
                      className={cx('h-px flex-1 bg-border', orientation === 'vertical' && 'hidden')}
                      aria-hidden="true"
                    />
                  )}
                </li>
              )
            })}
          </ol>
          {showProgress && (
            <div className="mt-3">
              <div
                className="h-1 overflow-hidden rounded-full bg-surface-3"
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t('wizard.progress', { percent: progress })}
              >
                <div ref={progressRef} className="h-full rounded-full bg-primary transition-[width]" />
              </div>
            </div>
          )}
        </nav>
      )}

      <div
        className="min-w-0"
        role="region"
        aria-label={currentStep ? t('wizard.of', { step: index + 1, total: stepCount }) : undefined}
      >
        {errorMessage && (
          <p className="mb-2 text-xs text-danger" role="alert">
            {errorMessage}
          </p>
        )}
        {typeof children === 'function' ? (
          children(context)
        ) : children !== undefined && children !== null ? (
          children
        ) : (
          <div className="text-sm text-muted">{currentStep?.title}</div>
        )}
      </div>

      {!hideFooter && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <YdButton
            variant="outline"
            tone="neutral"
            disabled={index === 0 || validating}
            onClick={previous}
          >
            {backLabel || t('wizard.back')}
          </YdButton>
          <div className="flex items-center gap-2">
            {currentStep?.optional && (
              <YdButton variant="ghost" disabled={validating} onClick={skip}>
                {skipLabel || t('wizard.skip')}
              </YdButton>
            )}
            <YdButton
              loading={validating}
              disabled={nextStepDisabled}
              onClick={() => void next()}
            >
              {isLast ? finishLabel || t('wizard.finish') : nextLabel || t('wizard.next')}
            </YdButton>
          </div>
        </footer>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Tree menu | 树形菜单
// ---------------------------------------------------------------------------

export interface YdTreeNode {
  key: string
  label: string
  icon?: string
  disabled?: boolean
  selectable?: boolean
  checkable?: boolean
  children?: YdTreeNode[]
  /** Additional searchable text. | 额外可检索文本。 */
  keywords?: string
  data?: unknown
}

export interface YdMenuTreeProps {
  nodes: YdTreeNode[]
  selected?: string
  defaultSelected?: string
  onSelect?: (node: YdTreeNode) => void
  expandedKeys?: string[]
  defaultExpandedKeys?: string[]
  onExpandedChange?: (keys: string[]) => void
  checkedKeys?: string[]
  defaultCheckedKeys?: string[]
  onCheckedChange?: (keys: string[]) => void
  checkable?: boolean
  selectable?: boolean
  searchable?: boolean
  defaultExpandAll?: boolean
  loading?: boolean
  emptyText?: string
  ariaLabel?: string
  showExpandControls?: boolean
  className?: string
}

interface TreeNodeMatch {
  node: YdTreeNode
  children: TreeNodeMatch[]
}

interface FlatTreeRow {
  node: YdTreeNode
  level: number
  parentKey: string | null
  hasChildren: boolean
  expanded: boolean
}

function collectParentKeys(nodes: YdTreeNode[]): string[] {
  const keys: string[] = []
  const walk = (list: YdTreeNode[]): void => {
    for (const node of list) {
      if (node.children?.length) {
        keys.push(node.key)
        walk(node.children)
      }
    }
  }
  walk(nodes)
  return keys
}

interface TreeIndex {
  nodeMap: Map<string, { node: YdTreeNode; parentKey: string | null }>
  parentMap: Map<string, string>
  parentKeys: string[]
  order: string[]
  indexByKey: Map<string, number>
  subtreeSize: Map<string, number>
}

type TreeCheckState = 'checked' | 'indeterminate' | 'unchecked'

/** Visible rows above which YdMenuTree switches to a virtual window. | 可见行超过该数量时 YdMenuTree 切换为虚拟窗口。 */
const MENU_TREE_VIRTUAL_THRESHOLD = 200
const MENU_TREE_ROW_HEIGHT = 36
const MENU_TREE_OVERSCAN = 5
const MENU_TREE_MAX_HEIGHT = '20rem'

interface TreeCheckInfo {
  state: TreeCheckState
  checked: boolean
  indeterminate: boolean
  descendantCount: number
  /** Checked nodes in this subtree including the node itself. | 子树中含自身的已勾选节点数。 */
  checkedCount: number
}

/*
 * One preorder pass supplies contiguous subtree ranges, O(1) key lookups and O(subtree)
 * check toggles. Rows then only read precomputed states instead of rescanning descendants.
 * 一次先序遍历提供连续子树区间、O(1) 键查找与 O(子树) 勾选切换。
 * 行渲染只读取预计算状态，不再重扫后代。
 */
function createTreeIndex(nodes: YdTreeNode[]): TreeIndex {
  const nodeMap = new Map<string, { node: YdTreeNode; parentKey: string | null }>()
  const parentMap = new Map<string, string>()
  const parentKeys: string[] = []
  const order: string[] = []
  const indexByKey = new Map<string, number>()
  const subtreeSize = new Map<string, number>()
  const stack: Array<{ node: YdTreeNode; parentKey: string | null }> = []
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]
    if (node) stack.push({ node, parentKey: null })
  }
  while (stack.length > 0) {
    const frame = stack.pop()
    if (!frame) break
    const { node, parentKey } = frame
    if (indexByKey.has(node.key)) continue
    indexByKey.set(node.key, order.length)
    order.push(node.key)
    subtreeSize.set(node.key, 1)
    nodeMap.set(node.key, { node, parentKey })
    if (parentKey !== null) parentMap.set(node.key, parentKey)
    const children = node.children ?? []
    if (children.length > 0) {
      parentKeys.push(node.key)
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index]
        if (child) stack.push({ node: child, parentKey: node.key })
      }
    }
  }
  // Preorder lists children after parents, so reverse accumulation folds subtree sizes. | 先序遍历中父节点先于子节点，倒序累加即可折叠出子树大小。
  for (let index = order.length - 1; index >= 0; index -= 1) {
    const key = order[index]
    if (key === undefined) continue
    const parent = parentMap.get(key)
    if (parent === undefined) continue
    subtreeSize.set(parent, (subtreeSize.get(parent) ?? 1) + (subtreeSize.get(key) ?? 1))
  }
  return { nodeMap, parentMap, parentKeys, order, indexByKey, subtreeSize }
}

/*
 * Computes tri-state values once per checked-key change in O(n); each row reads O(1).
 * 每次勾选键变化时以 O(n) 计算三态值；每行读取为 O(1)。
 */
function computeTreeCheckInfo(index: TreeIndex, checked: ReadonlySet<string>): Map<string, TreeCheckInfo> {
  const info = new Map<string, TreeCheckInfo>()
  const checkedDescendants = new Map<string, number>()
  for (let position = index.order.length - 1; position >= 0; position -= 1) {
    const key = index.order[position]
    if (key === undefined) continue
    const selfChecked = checked.has(key)
    const descendants = checkedDescendants.get(key) ?? 0
    const descendantCount = (index.subtreeSize.get(key) ?? 1) - 1
    const state: TreeCheckState = selfChecked
      ? 'checked'
      : descendants === 0
        ? 'unchecked'
        : descendants === descendantCount
          ? 'checked'
          : 'indeterminate'
    info.set(key, {
      state,
      checked: state === 'checked',
      indeterminate: state === 'indeterminate',
      descendantCount,
      checkedCount: (selfChecked ? 1 : 0) + descendants,
    })
    const parent = index.parentMap.get(key)
    if (parent !== undefined) {
      checkedDescendants.set(
        parent,
        (checkedDescendants.get(parent) ?? 0) + (selfChecked ? 1 : 0) + descendants,
      )
    }
  }
  return info
}

function TreeCheckbox({
  checked,
  indeterminate,
  disabled,
  label,
  onChange,
}: {
  checked: boolean
  indeterminate: boolean
  disabled: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label
      className={cx('yd-check', disabled && 'opacity-60')}
      data-disabled={disabled || undefined}
      onClick={(event) => event.stopPropagation()}
    >
      <input
        ref={inputRef}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        tabIndex={-1}
        aria-label={label}
        aria-checked={indeterminate ? 'mixed' : checked}
        onChange={(event) => {
          if (!disabled) onChange(event.target.checked)
        }}
        onClick={(event) => {
          event.stopPropagation()
          if (disabled) event.preventDefault()
        }}
      />
      <span className="yd-check-box" aria-hidden="true">
        {indeterminate ? (
          <YdIcon name="minus" size={12} decorative />
        ) : (
          <YdIcon name="check" size={12} decorative />
        )}
      </span>
    </label>
  )
}

export function YdMenuTree({
  nodes,
  selected,
  defaultSelected = '',
  onSelect,
  expandedKeys,
  defaultExpandedKeys,
  onExpandedChange,
  checkedKeys,
  defaultCheckedKeys,
  onCheckedChange,
  checkable = false,
  selectable = true,
  searchable = false,
  defaultExpandAll = false,
  loading = false,
  emptyText,
  ariaLabel,
  showExpandControls = false,
  className,
}: YdMenuTreeProps) {
  const { t } = useYdI18n()
  const [query, setQuery] = useState('')
  const [focusedKey, setFocusedKey] = useState('')
  const [internalSelected, setInternalSelected] = useState(defaultSelected)
  const [internalExpanded, setInternalExpanded] = useState<string[]>(() =>
    defaultExpandAll ? collectParentKeys(nodes) : (defaultExpandedKeys ?? []),
  )
  const [internalChecked, setInternalChecked] = useState<string[]>(defaultCheckedKeys ?? [])
  const currentSelected = selected ?? internalSelected
  const currentExpanded = expandedKeys ?? internalExpanded
  const currentChecked = checkedKeys ?? internalChecked
  const treeLabel = ariaLabel || t('tree.label')

  const index = useMemo(() => createTreeIndex(nodes), [nodes])
  const { nodeMap, parentMap, parentKeys, order, indexByKey, subtreeSize } = index

  const trimmedQuery = query.trim()
  const filteredNodes = useMemo<TreeNodeMatch[]>(() => {
    const matches = (node: YdTreeNode): boolean =>
      !trimmedQuery || fuzzyScore(trimmedQuery, `${node.label} ${node.keywords ?? ''}`) >= 0
    if (!trimmedQuery) return nodes.map((node) => ({ node, children: [] }))
    const filterNode = (node: YdTreeNode): TreeNodeMatch | null => {
      const children = (node.children ?? [])
        .map(filterNode)
        .filter((entry): entry is TreeNodeMatch => entry !== null)
      if (!matches(node) && children.length === 0) return null
      return { node, children }
    }
    return nodes.map(filterNode).filter((entry): entry is TreeNodeMatch => entry !== null)
  }, [nodes, trimmedQuery])

  const rows = useMemo<FlatTreeRow[]>(() => {
    const result: FlatTreeRow[] = []
    const expandedSet = new Set(currentExpanded)
    const walk = (entries: TreeNodeMatch[], level: number, parentKey: string | null): void => {
      for (const entry of entries) {
        const hasChildren = Boolean(entry.node.children?.length)
        // Filtering reveals every matching branch without mutating the user's expansion state.
        // 过滤时展开所有匹配分支，但不修改用户的展开状态。
        const expanded = trimmedQuery ? true : expandedSet.has(entry.node.key)
        result.push({ node: entry.node, level, parentKey, hasChildren, expanded })
        if (hasChildren && expanded) {
          const childEntries = trimmedQuery
            ? entry.children
            : (entry.node.children ?? []).map((node) => ({ node, children: [] }))
          walk(childEntries, level + 1, entry.node.key)
        }
      }
    }
    walk(filteredNodes, 0, null)
    return result
  }, [filteredNodes, currentExpanded, trimmedQuery])

  const rowIndexByKey = useMemo(() => {
    const map = new Map<string, number>()
    rows.forEach((row, index) => map.set(row.node.key, index))
    return map
  }, [rows])

  const virtualized = rows.length > MENU_TREE_VIRTUAL_THRESHOLD
  // Count stays zero for small trees so the hook never competes with normal flow. | 小树保持计数为零，虚拟钩子不与正常文档流争抢布局。
  const {
    containerRef,
    items: virtualItems,
    totalSize,
    onScroll: handleTreeScroll,
  } = useVirtualizer({
    count: virtualized ? rows.length : 0,
    estimateSize: MENU_TREE_ROW_HEIGHT,
    overscan: MENU_TREE_OVERSCAN,
    getKey: (index) => rows[index]?.node.key ?? index,
  })

  interface RenderedTreeRow extends FlatTreeRow {
    index: number
    start: number
    positioned: boolean
  }

  const renderedRows = useMemo<RenderedTreeRow[]>(() => {
    if (!virtualized) {
      return rows.map((row, index) => ({ ...row, index, start: 0, positioned: false }))
    }
    const mounted = new Set<number>()
    const list: RenderedTreeRow[] = []
    for (const item of virtualItems) {
      const row = rows[item.index]
      if (!row) continue
      mounted.add(item.index)
      list.push({ ...row, index: item.index, start: item.start, positioned: true })
    }
    // Keep the roving-focus row mounted while it scrolls outside the window. | 漫游焦点行滚出窗口时继续挂载，避免焦点目标消失。
    const focusedIndex = rowIndexByKey.get(focusedKey) ?? -1
    if (focusedIndex >= 0 && !mounted.has(focusedIndex)) {
      const row = rows[focusedIndex]
      if (row) {
        list.push({
          ...row,
          index: focusedIndex,
          start: focusedIndex * MENU_TREE_ROW_HEIGHT,
          positioned: true,
        })
      }
    }
    list.sort((left, right) => left.index - right.index)
    return list
  }, [virtualized, rows, virtualItems, rowIndexByKey, focusedKey])

  const treeStyle: CSSProperties | undefined = virtualized
    ? {
        maxHeight: MENU_TREE_MAX_HEIGHT,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
      }
    : undefined

  const tabbableKey = rows.some((row) => row.node.key === focusedKey)
    ? focusedKey
    : (rows[0]?.node.key ?? '')

  const checkedSet = useMemo(() => new Set(currentChecked), [currentChecked])
  const checkInfoByKey = useMemo(
    () => computeTreeCheckInfo(index, checkedSet),
    [index, checkedSet],
  )

  function checkState(node: YdTreeNode): TreeCheckState {
    return checkInfoByKey.get(node.key)?.state ?? 'unchecked'
  }

  function commitSelected(next: string): void {
    if (selected === undefined) setInternalSelected(next)
    const node = nodeMap.get(next)?.node
    if (node) onSelect?.(node)
  }

  function commitExpanded(next: string[]): void {
    if (expandedKeys === undefined) setInternalExpanded(next)
    onExpandedChange?.(next)
  }

  function commitChecked(next: string[]): void {
    if (checkedKeys === undefined) setInternalChecked(next)
    onCheckedChange?.(next)
  }

  function isDisabled(node: YdTreeNode): boolean {
    return Boolean(node.disabled)
  }

  function selectNode(node: YdTreeNode): void {
    if (!selectable || isDisabled(node) || node.selectable === false) return
    commitSelected(node.key)
  }

  function toggleExpand(node: YdTreeNode): void {
    if (!node.children?.length || isDisabled(node)) return
    const set = new Set(currentExpanded)
    if (set.has(node.key)) set.delete(node.key)
    else set.add(node.key)
    commitExpanded([...set])
  }

  function toggleCheck(node: YdTreeNode, checked: boolean): void {
    if (!checkable || isDisabled(node)) return
    const set = new Set(currentChecked)
    const start = indexByKey.get(node.key)
    if (start === undefined) {
      if (checked) set.add(node.key)
      else set.delete(node.key)
      commitChecked([...set])
      return
    }
    const size = subtreeSize.get(node.key) ?? 1
    const end = start + size
    const previousCount = checkInfoByKey.get(node.key)?.checkedCount ?? 0
    // The subtree occupies a contiguous preorder range, so this loop is O(subtree). | 子树在先序数组中连续，因此该循环为 O(子树大小)。
    for (let position = start; position < end; position += 1) {
      const key = order[position]
      if (key === undefined) continue
      if (checked) set.add(key)
      else set.delete(key)
    }
    let pendingDelta = checked ? size - previousCount : -previousCount
    let parent = parentMap.get(node.key)
    // Walk the ancestor chain once and derive each parent from its subtree count. | 只遍历一次祖先链，并依据子树计数推导每个父节点。
    while (parent !== undefined) {
      const parentSize = subtreeSize.get(parent) ?? 1
      const parentInfo = checkInfoByKey.get(parent)
      const parentSelfChecked = parentInfo?.checked ?? false
      const parentCount = (parentInfo?.checkedCount ?? 0) + pendingDelta
      const descendantsChecked = parentCount - (parentSelfChecked ? 1 : 0)
      let ownDelta = 0
      if (!parentSelfChecked && descendantsChecked === parentSize - 1) {
        set.add(parent)
        ownDelta = 1
      } else if (parentSelfChecked && descendantsChecked !== parentSize - 1) {
        set.delete(parent)
        ownDelta = -1
      }
      pendingDelta += ownDelta
      parent = parentMap.get(parent)
    }
    commitChecked([...set])
  }

  function findRowElement(key: string): HTMLElement | null {
    const container = containerRef.current
    if (!container) return null
    for (const row of container.querySelectorAll<HTMLElement>('[data-tree-key]')) {
      if (row.dataset.treeKey === key) return row
    }
    return null
  }

  function focusRow(key: string): void {
    setFocusedKey(key)
    if (virtualized) {
      const index = rowIndexByKey.get(key) ?? -1
      const element = containerRef.current
      // jsdom lacks scrollTo, and the fixed row height makes the offset exact. | jsdom 不支持 scrollTo，固定行高使偏移量可直接计算。
      if (index >= 0 && element) element.scrollTop = index * MENU_TREE_ROW_HEIGHT
    }
    requestAnimationFrame(() => findRowElement(key)?.focus())
  }

  function onTreeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (isTypingTarget(event.target)) return
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('button, input, [role="checkbox"]')
    ) {
      return
    }
    if (rows.length === 0) return
    const index = rowIndexByKey.get(tabbableKey) ?? -1
    const current = rows[index]
    if (!current) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusRow(rows[Math.min(rows.length - 1, index + 1)].node.key)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusRow(rows[Math.max(0, index - 1)].node.key)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusRow(rows[0].node.key)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusRow(rows[rows.length - 1].node.key)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (current.hasChildren && !current.expanded) toggleExpand(current.node)
      else if (current.hasChildren) {
        const child = rows[index + 1]
        if (child) focusRow(child.node.key)
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (current.hasChildren && current.expanded) toggleExpand(current.node)
      else if (current.parentKey) focusRow(current.parentKey)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      selectNode(current.node)
    } else if (event.key === ' ') {
      event.preventDefault()
      if (checkable) toggleCheck(current.node, checkState(current.node) !== 'checked')
      else selectNode(current.node)
    }
  }

  function onRowClick(event: React.MouseEvent<HTMLDivElement>, node: YdTreeNode): void {
    const target = event.target
    if (target instanceof Element && target.closest('button, input, [role="checkbox"]')) return
    setFocusedKey(node.key)
    event.currentTarget.focus()
    selectNode(node)
  }

  function expandAll(): void {
    commitExpanded([...parentKeys])
  }

  function collapseAll(): void {
    commitExpanded([])
  }

  function renderTreeRow(row: RenderedTreeRow): ReactNode {
    const state = checkable ? checkState(row.node) : null
    const checkLabel =
      state === 'checked'
        ? t('tree.uncheck')
        : state === 'indeterminate'
          ? t('tree.indeterminate')
          : t('tree.check')
    const rowStyle: CSSProperties | undefined = row.positioned
      ? {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: `${MENU_TREE_ROW_HEIGHT}px`,
          minHeight: `${MENU_TREE_ROW_HEIGHT}px`,
          transform: `translateY(${row.start}px)`,
        }
      : undefined
    return (
      <div
        key={row.node.key}
        className="yd-tree-row"
        data-tree-key={row.node.key}
        data-selected={currentSelected === row.node.key ? 'true' : undefined}
        data-disabled={isDisabled(row.node) ? 'true' : undefined}
        style={rowStyle}
        role="treeitem"
        aria-level={row.level + 1}
        aria-expanded={row.hasChildren ? row.expanded : undefined}
        aria-selected={selectable ? currentSelected === row.node.key : undefined}
        aria-setsize={virtualized ? rows.length : undefined}
        aria-posinset={virtualized ? row.index + 1 : undefined}
        aria-checked={
          checkable
            ? state === 'checked'
              ? 'true'
              : state === 'indeterminate'
                ? 'mixed'
                : 'false'
            : undefined
        }
        aria-disabled={isDisabled(row.node) ? 'true' : undefined}
        tabIndex={tabbableKey === row.node.key ? 0 : -1}
        onClick={(event) => onRowClick(event, row.node)}
        onFocus={() => setFocusedKey(row.node.key)}
      >
        {row.hasChildren ? (
          <button
            type="button"
            className="yd-tree-toggle"
            aria-label={row.expanded ? t('tree.collapse') : t('tree.expand')}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation()
              toggleExpand(row.node)
            }}
          >
            <YdIcon
              name="chevron-right"
              size={14}
              decorative
              className={cx('transition-transform', row.expanded && 'rotate-90')}
            />
          </button>
        ) : (
          <span className="w-5 shrink-0" />
        )}
        {checkable && (
          <TreeCheckbox
            checked={state === 'checked'}
            indeterminate={state === 'indeterminate'}
            disabled={isDisabled(row.node)}
            label={`${row.node.label}, ${checkLabel}`}
            onChange={(checked) => toggleCheck(row.node, checked)}
          />
        )}
        {row.node.icon && (
          <YdIcon name={row.node.icon} size={15} decorative className="shrink-0 text-subtle" />
        )}
        <span className="min-w-0 flex-1 truncate">{row.node.label}</span>
      </div>
    )
  }

  return (
    <section className={cx('flex min-w-0 flex-col gap-2', className)} aria-label={treeLabel}>
      {(searchable || showExpandControls) && (
        <div className="flex items-center gap-1">
          {searchable && (
            <YdInput
              value={query}
              onChange={(next) => {
                setQuery(next)
                setFocusedKey('')
              }}
              size="sm"
              prefixIcon="search"
              placeholder={t('tree.search')}
              ariaLabel={t('tree.search')}
              clearable
            />
          )}
          {showExpandControls && (
            <>
              <YdButton
                variant="ghost"
                size="sm"
                icon="chevrons-down"
                iconOnly
                aria-label={t('common.expand')}
                title={t('common.expand')}
                onClick={expandAll}
              />
              <YdButton
                variant="ghost"
                size="sm"
                icon="chevrons-up"
                iconOnly
                aria-label={t('common.collapse')}
                title={t('common.collapse')}
                onClick={collapseAll}
              />
            </>
          )}
        </div>
      )}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted" role="status">
          <YdSpinner size={16} decorative />
          {t('tree.loading')}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-6 text-center text-sm text-subtle" role="status">
          {emptyText || t('tree.empty')}
        </div>
      ) : (
        <div
          ref={containerRef}
          className="yd-tree"
          role="tree"
          aria-label={treeLabel}
          aria-multiselectable={checkable || undefined}
          style={treeStyle}
          onKeyDown={onTreeKeyDown}
          onScroll={virtualized ? handleTreeScroll : undefined}
        >
          {virtualized ? (
            <div
              role="none"
              style={{ position: 'relative', height: `${totalSize}px`, flexShrink: 0 }}
            >
              {renderedRows.map(renderTreeRow)}
            </div>
          ) : (
            renderedRows.map(renderTreeRow)
          )}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Navigation menu | 导航菜单
// ---------------------------------------------------------------------------

export type YdNavItemKind = 'link' | 'group' | 'divider'

export interface YdNavItem {
  key: string
  label: string
  icon?: string
  href?: string
  badge?: string | number
  disabled?: boolean
  active?: boolean
  kind?: YdNavItemKind
  children?: YdNavItem[]
}

export interface YdNavMenuProps {
  items: YdNavItem[]
  orientation?: 'horizontal' | 'vertical'
  activeKey?: string
  showIcons?: boolean
  collapsible?: boolean
  collapsed?: boolean
  defaultCollapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  defaultExpandedKeys?: string[]
  expandedKeys?: string[]
  onExpandedChange?: (keys: string[]) => void
  onSelect?: (item: YdNavItem) => void
  ariaLabel?: string
  className?: string
}

function findNavPath(items: YdNavItem[], target: string, path: string[] = []): string[] | null {
  for (const item of items) {
    if (item.key === target) return path
    if (item.children) {
      const found = findNavPath(item.children, target, [...path, item.key])
      if (found) return found
    }
  }
  return null
}

function navBadge(value: string | number | undefined): ReactNode {
  if (value === undefined) return null
  const numeric = typeof value === 'number' ? value : Number(value)
  const isNumeric = String(value).trim() !== '' && Number.isFinite(numeric)
  return (
    <YdBadge
      count={isNumeric ? numeric : undefined}
      label={isNumeric ? undefined : String(value)}
      tone="primary"
      variant="soft"
    />
  )
}

interface NavBranchProps {
  items: YdNavItem[]
  level: number
  collapsed: boolean
  menuMode: boolean
  activeKey?: string
  expanded: Set<string>
  showIcons: boolean
  tabbableKey: string
  ariaLabel?: string
  onSelect: (item: YdNavItem) => void
  onToggle: (key: string) => void
  onExpandRail: (key: string) => void
  onFocusItem: (key: string) => void
}

function NavBranch({
  items,
  level,
  collapsed,
  menuMode,
  activeKey,
  expanded,
  showIcons,
  tabbableKey,
  ariaLabel,
  onSelect,
  onToggle,
  onExpandRail,
  onFocusItem,
}: NavBranchProps) {
  const isActive = (item: YdNavItem): boolean =>
    item.active === true || (activeKey !== undefined && item.key === activeKey)
  const tabIndexFor = (item: YdNavItem): number =>
    menuMode || item.key === tabbableKey ? 0 : -1
  return (
    <div
      className={cx('yd-nav', level > 0 && 'mt-1 border-l border-border pl-2')}
      role="group"
      aria-label={ariaLabel}
    >
      {items.map((item) => {
        if (item.kind === 'divider') {
          return <hr key={item.key} className="yd-divider my-1.5" />
        }
        if (item.kind === 'group') {
          if (collapsed) return null
          return (
            <p key={item.key} className="yd-nav-group" role="presentation">
              {item.label}
            </p>
          )
        }
        const hasChildren = Boolean(item.children?.length)
        const isExpanded = expanded.has(item.key)
        const active = isActive(item)
        if (hasChildren) {
          return (
            <div key={item.key}>
              <button
                type="button"
                className="yd-nav-item"
                data-yd-nav-key={menuMode ? undefined : item.key}
                data-active={active ? 'true' : undefined}
                data-collapsed={collapsed ? 'true' : undefined}
                role={menuMode ? 'menuitem' : undefined}
                tabIndex={tabIndexFor(item)}
                disabled={item.disabled}
                title={collapsed ? item.label : undefined}
                aria-expanded={collapsed ? undefined : isExpanded}
                aria-haspopup={menuMode ? 'menu' : undefined}
                onFocus={() => onFocusItem(item.key)}
                onClick={() => {
                  if (item.disabled) return
                  if (collapsed) onExpandRail(item.key)
                  else onToggle(item.key)
                }}
              >
                {showIcons && item.icon && (
                  <YdIcon name={item.icon} size={17} decorative className="shrink-0" />
                )}
                {!collapsed && (
                  <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                )}
                {!collapsed && navBadge(item.badge)}
                {!collapsed && (
                  <YdIcon
                    name="chevron-right"
                    size={14}
                    decorative
                    className={cx('shrink-0 text-subtle transition-transform', isExpanded && 'rotate-90')}
                  />
                )}
              </button>
              {hasChildren && isExpanded && !collapsed && (
                <div className="mt-0.5" role="group" aria-label={item.label}>
                  <NavBranch
                    items={item.children ?? []}
                    level={level + 1}
                    collapsed={false}
                    menuMode={menuMode}
                    activeKey={activeKey}
                    expanded={expanded}
                    showIcons={showIcons}
                    tabbableKey={tabbableKey}
                    ariaLabel={item.label}
                    onSelect={onSelect}
                    onToggle={onToggle}
                    onExpandRail={onExpandRail}
                    onFocusItem={onFocusItem}
                  />
                </div>
              )}
            </div>
          )
        }
        if (item.href) {
          return (
            <a
              key={item.key}
              href={item.href}
              className="yd-nav-item"
              data-yd-nav-key={menuMode ? undefined : item.key}
              data-active={active ? 'true' : undefined}
              data-collapsed={collapsed ? 'true' : undefined}
              role={menuMode ? 'menuitem' : undefined}
              tabIndex={item.disabled ? -1 : tabIndexFor(item)}
              aria-current={active ? 'page' : undefined}
              aria-disabled={item.disabled || undefined}
              title={collapsed ? item.label : undefined}
              onFocus={() => onFocusItem(item.key)}
              onClick={(event) => {
                if (item.disabled) {
                  event.preventDefault()
                  return
                }
                onSelect(item)
              }}
            >
              {showIcons && item.icon && (
                <YdIcon name={item.icon} size={17} decorative className="shrink-0" />
              )}
              {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
              {!collapsed && navBadge(item.badge)}
            </a>
          )
        }
        return (
          <button
            key={item.key}
            type="button"
            className="yd-nav-item"
            data-yd-nav-key={menuMode ? undefined : item.key}
            data-active={active ? 'true' : undefined}
            data-collapsed={collapsed ? 'true' : undefined}
            role={menuMode ? 'menuitem' : undefined}
            tabIndex={tabIndexFor(item)}
            disabled={item.disabled}
            title={collapsed ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            onFocus={() => onFocusItem(item.key)}
            onClick={() => {
              if (item.disabled) return
              onSelect(item)
            }}
          >
            {showIcons && item.icon && (
              <YdIcon name={item.icon} size={17} decorative className="shrink-0" />
            )}
            {!collapsed && (
              <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
            )}
            {!collapsed && navBadge(item.badge)}
          </button>
        )
      })}
    </div>
  )
}

export function YdNavMenu({
  items,
  orientation = 'vertical',
  activeKey,
  showIcons = true,
  collapsible = true,
  collapsed,
  defaultCollapsed = false,
  onCollapsedChange,
  defaultExpandedKeys,
  expandedKeys,
  onExpandedChange,
  onSelect,
  ariaLabel,
  className,
}: YdNavMenuProps) {
  const { t } = useYdI18n()
  const navRef = useRef<HTMLElement | null>(null)
  const [internalCollapsed, setInternalCollapsed] = useState(defaultCollapsed)
  const [internalExpanded, setInternalExpanded] = useState<string[]>(defaultExpandedKeys ?? [])
  const [focusKey, setFocusKey] = useState('')
  const isCollapsed = collapsed ?? internalCollapsed
  const currentExpanded = expandedKeys ?? internalExpanded
  const navLabel = ariaLabel || t('nav.label')

  function setCollapsed(next: boolean): void {
    if (collapsed === undefined) setInternalCollapsed(next)
    onCollapsedChange?.(next)
  }

  function commitExpanded(next: string[]): void {
    if (expandedKeys === undefined) setInternalExpanded(next)
    onExpandedChange?.(next)
  }

  function toggle(key: string): void {
    const set = new Set(currentExpanded)
    if (set.has(key)) set.delete(key)
    else set.add(key)
    commitExpanded([...set])
  }

  function expandRail(key: string): void {
    setCollapsed(false)
    if (!currentExpanded.includes(key)) toggle(key)
  }

  function selectItem(item: YdNavItem): void {
    if (item.disabled) return
    onSelect?.(item)
  }

  useEffect(() => {
    if (!activeKey) return
    const path = findNavPath(items, activeKey)
    if (!path) return
    const next = [...new Set([...currentExpanded, ...path])]
    if (next.length !== currentExpanded.length) commitExpanded(next)
    // Only the active key should reveal its ancestors automatically. | 仅当活动项变化时自动展开其祖先。
  }, [activeKey, items])

  const visibleKeys = useMemo(() => {
    const keys: string[] = []
    const walk = (list: YdNavItem[]): void => {
      for (const item of list) {
        if (item.kind === 'group' || item.kind === 'divider') continue
        if (item.disabled) continue
        keys.push(item.key)
        if (
          orientation === 'vertical' &&
          !isCollapsed &&
          item.children?.length &&
          currentExpanded.includes(item.key)
        ) {
          walk(item.children)
        }
      }
    }
    walk(items)
    return keys
  }, [items, orientation, isCollapsed, currentExpanded])

  const tabbableKey = visibleKeys.includes(focusKey) ? focusKey : (visibleKeys[0] ?? '')

  function onNavKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (isTypingTarget(event.target)) return
    const vertical = orientation === 'vertical'
    const forward = vertical ? 'ArrowDown' : 'ArrowRight'
    const backward = vertical ? 'ArrowUp' : 'ArrowLeft'
    if (
      event.key !== forward &&
      event.key !== backward &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    const root = navRef.current
    if (!root) return
    const elements = Array.from(
      root.querySelectorAll<HTMLElement>('[data-yd-nav-key]'),
    ).filter(
      (element) =>
        !element.hasAttribute('disabled') && element.getAttribute('aria-disabled') !== 'true',
    )
    if (elements.length === 0) return
    const active = document.activeElement
    const currentIndex = elements.findIndex(
      (element) => element === active || element.contains(active),
    )
    let nextIndex: number
    if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = elements.length - 1
    else {
      const direction = event.key === forward ? 1 : -1
      nextIndex =
        currentIndex < 0
          ? direction > 0
            ? 0
            : elements.length - 1
          : (currentIndex + direction + elements.length) % elements.length
    }
    event.preventDefault()
    const nextElement = elements[nextIndex]
    nextElement?.focus()
    const key = nextElement?.dataset.ydNavKey
    if (key) setFocusKey(key)
  }

  const isActive = (item: YdNavItem): boolean =>
    item.active === true || (activeKey !== undefined && item.key === activeKey)

  if (items.length === 0) {
    return (
      <nav className={cx('min-w-0', className)} aria-label={navLabel}>
        <p className="px-2 py-4 text-center text-sm text-subtle" role="status">
          {t('menu.empty')}
        </p>
      </nav>
    )
  }

  if (orientation === 'horizontal') {
    return (
      <nav
        ref={navRef}
        className={cx('flex min-w-0 flex-row items-center gap-1', className)}
        aria-label={navLabel}
        onKeyDown={onNavKeyDown}
      >
        {items.map((item) => {
          if (item.kind === 'divider') {
            return <hr key={item.key} className="mx-1 h-5 w-px shrink-0 border-0 bg-border" />
          }
          if (item.kind === 'group') {
            return (
              <span key={item.key} className="px-2 text-xs font-semibold text-subtle">
                {item.label}
              </span>
            )
          }
          const active = isActive(item)
          if (item.children?.length) {
            return (
              <YdPopover
                key={item.key}
                title={item.label}
                placement="bottom-start"
                ariaLabel={item.label}
                trigger={(attrs) => (
                  <button
                    {...attrs}
                    type="button"
                    className="yd-nav-item w-auto"
                    data-yd-nav-key={item.key}
                    data-active={active ? 'true' : undefined}
                    tabIndex={item.key === tabbableKey ? 0 : -1}
                    disabled={item.disabled}
                    aria-current={active ? 'page' : undefined}
                    onFocus={() => setFocusKey(item.key)}
                  >
                    {showIcons && item.icon && (
                      <YdIcon name={item.icon} size={16} decorative />
                    )}
                    <span>{item.label}</span>
                    <YdIcon name="chevron-down" size={13} decorative className="text-subtle" />
                  </button>
                )}
              >
                {(close) => (
                  <div role="menu" aria-label={item.label}>
                    <NavBranch
                      items={item.children ?? []}
                      level={0}
                      collapsed={false}
                      menuMode
                      activeKey={activeKey}
                      expanded={new Set(currentExpanded)}
                      showIcons={showIcons}
                      tabbableKey={tabbableKey}
                      ariaLabel={item.label}
                      onSelect={(selected) => {
                        selectItem(selected)
                        close()
                      }}
                      onToggle={(key) => {
                        const set = new Set(currentExpanded)
                        if (set.has(key)) set.delete(key)
                        else set.add(key)
                        commitExpanded([...set])
                      }}
                      onExpandRail={() => undefined}
                      onFocusItem={setFocusKey}
                    />
                  </div>
                )}
              </YdPopover>
            )
          }
          if (item.href) {
            return (
              <a
                key={item.key}
                href={item.href}
                className="yd-nav-item w-auto"
                data-yd-nav-key={item.key}
                data-active={active ? 'true' : undefined}
                tabIndex={item.disabled ? -1 : item.key === tabbableKey ? 0 : -1}
                aria-current={active ? 'page' : undefined}
                aria-disabled={item.disabled || undefined}
                onFocus={() => setFocusKey(item.key)}
                onClick={(event) => {
                  if (item.disabled) {
                    event.preventDefault()
                    return
                  }
                  selectItem(item)
                }}
              >
                {showIcons && item.icon && <YdIcon name={item.icon} size={16} decorative />}
                <span>{item.label}</span>
                {navBadge(item.badge)}
              </a>
            )
          }
          return (
            <button
              key={item.key}
              type="button"
              className="yd-nav-item w-auto"
              data-yd-nav-key={item.key}
              data-active={active ? 'true' : undefined}
              tabIndex={item.key === tabbableKey ? 0 : -1}
              disabled={item.disabled}
              aria-current={active ? 'page' : undefined}
              onFocus={() => setFocusKey(item.key)}
              onClick={() => selectItem(item)}
            >
              {showIcons && item.icon && <YdIcon name={item.icon} size={16} decorative />}
              <span>{item.label}</span>
              {navBadge(item.badge)}
            </button>
          )
        })}
      </nav>
    )
  }

  return (
    <nav
      ref={navRef}
      className={cx('flex min-w-0 flex-col gap-1', className)}
      aria-label={navLabel}
      onKeyDown={onNavKeyDown}
    >
      <div className="min-w-0 flex-1">
        <NavBranch
          items={items}
          level={0}
          collapsed={isCollapsed}
          menuMode={false}
          activeKey={activeKey}
          expanded={new Set(currentExpanded)}
          showIcons={showIcons}
          tabbableKey={tabbableKey}
          onSelect={selectItem}
          onToggle={toggle}
          onExpandRail={expandRail}
          onFocusItem={setFocusKey}
        />
      </div>
      {collapsible && (
        <button
          type="button"
          className="yd-nav-item mt-1 border-t border-border pt-2"
          aria-label={isCollapsed ? t('nav.expand') : t('nav.collapse')}
          title={isCollapsed ? t('nav.expand') : t('nav.collapse')}
          data-collapsed={isCollapsed ? 'true' : undefined}
          onClick={() => setCollapsed(!isCollapsed)}
        >
          <YdIcon
            name={isCollapsed ? 'panel-left-open' : 'panel-left-close'}
            size={16}
            decorative
          />
          {!isCollapsed && <span>{t('nav.collapse')}</span>}
        </button>
      )}
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Command palette | 命令面板
// ---------------------------------------------------------------------------

export interface YdCommandItem {
  id: string
  label: string
  description?: string
  icon?: string
  group?: string
  keywords?: string
  disabled?: boolean
  action: () => void | Promise<void>
}

export interface YdCommandPaletteProps {
  open: boolean
  onOpenChange?: (open: boolean) => void
  items: YdCommandItem[]
  onSelect?: (item: YdCommandItem) => void
  placeholder?: string
  emptyText?: string
  ariaLabel?: string
  closeOnSelect?: boolean
}

interface CommandGroup {
  group: string
  items: Array<{ item: YdCommandItem; index: number }>
}

export function YdCommandPalette({
  open,
  onOpenChange,
  items,
  onSelect,
  placeholder,
  emptyText,
  ariaLabel,
  closeOnSelect = true,
}: YdCommandPaletteProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const autoId = useId().replace(/:/g, '')
  const listboxId = `yd-command-list-${autoId}`
  const panelRef = useRef<HTMLElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
  }, [open])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const panel = panelRef.current
    if (!panel) return
    const release = lockBodyScroll()
    // The trap records the opener and restores focus on every close path, including Escape.
    // 焦点陷阱记录打开者，并在包括 Escape 在内的所有关闭路径上归还焦点。
    const releaseTrap = createFocusTrap(panel, {
      initialFocus: inputRef.current,
      onEscape: () => onOpenChangeRef.current?.(false),
    })
    return () => {
      releaseTrap()
      release()
    }
  }, [open])

  const filtered = useMemo(
    () =>
      filterFuzzy(items, query, (item) => [
        item.label,
        item.description ?? '',
        item.keywords ?? '',
        item.group ?? '',
      ]),
    [items, query],
  )

  const groups = useMemo<CommandGroup[]>(() => {
    const result: CommandGroup[] = []
    filtered.forEach((item, index) => {
      const group = item.group ?? ''
      let entry = result.at(-1)
      if (!entry || entry.group !== group) {
        entry = { group, items: [] }
        result.push(entry)
      }
      entry.items.push({ item, index })
    })
    return result
  }, [filtered])

  const activeItem = filtered[activeIndex] ?? null

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, filtered.length - 1)))
  }, [filtered])

  useEffect(() => {
    if (!open) return
    panelRef.current
      ?.querySelector<HTMLElement>(`[data-command-index="${activeIndex}"]`)
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, open])

  function close(): void {
    onOpenChangeRef.current?.(false)
  }

  function move(direction: 1 | -1): void {
    const length = filtered.length
    if (length === 0) return
    setActiveIndex((current) => (current + direction + length) % length)
  }

  function execute(item: YdCommandItem): void {
    if (item.disabled) return
    onSelect?.(item)
    if (closeOnSelect) close()
    void item.action()
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(Math.max(0, filtered.length - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeItem) execute(activeItem)
    }
  }

  function optionId(index: number): string {
    return `${listboxId}-option-${index}`
  }

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="yd-overlay"
      data-command="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <section
        ref={panelRef}
        className="yd-command"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || t('command.placeholder')}
        tabIndex={-1}
      >
        <input
          ref={inputRef}
          className="yd-command-input"
          type="text"
          role="combobox"
          value={query}
          placeholder={placeholder || t('command.placeholder')}
          aria-label={ariaLabel || t('command.placeholder')}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-activedescendant={activeItem ? optionId(activeIndex) : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={onInputKeyDown}
        />
        <div id={listboxId} className="yd-command-list" role="listbox" aria-label={t('command.navigate')}>
          {groups.map((group, groupIndex) => {
            const groupId = `${listboxId}-group-${groupIndex}`
            return (
              <div
                key={group.group || 'default'}
                className="yd-command-group"
                role="group"
                aria-labelledby={group.group ? groupId : undefined}
              >
                {group.group && (
                  <p id={groupId} className="yd-menu-label">
                    {group.group}
                  </p>
                )}
                {group.items.map((entry) => (
                  <button
                    key={entry.item.id}
                    id={optionId(entry.index)}
                    type="button"
                    className="yd-menu-item"
                    role="option"
                    tabIndex={-1}
                    data-command-index={entry.index}
                    data-active={activeIndex === entry.index ? 'true' : undefined}
                    aria-selected={activeIndex === entry.index}
                    aria-disabled={entry.item.disabled || undefined}
                    disabled={entry.item.disabled}
                    onMouseDown={(event) => {
                      // Keep focus in the combobox so arrow keys stay live after pointer selection.
                      // 将焦点保留在组合框内，使指针选择后方向键仍然可用。
                      event.preventDefault()
                    }}
                    onMouseEnter={() => setActiveIndex(entry.index)}
                    onClick={() => execute(entry.item)}
                  >
                    {entry.item.icon && (
                      <YdIcon name={entry.item.icon} size={15} decorative className="text-subtle" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{entry.item.label}</span>
                      {entry.item.description && (
                        <span className="block truncate text-xs text-subtle">
                          {entry.item.description}
                        </span>
                      )}
                    </span>
                    <YdIcon name="arrow-right" size={13} decorative className="text-subtle" />
                  </button>
                ))}
              </div>
            )
          })}
        </div>
        {filtered.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-subtle" role="status">
            {emptyText || t('command.empty')}
          </p>
        )}
        <footer className="border-t border-border px-3 py-2 text-xs text-subtle">
          {t('command.hint')}
        </footer>
      </section>
    </div>,
    portalTarget(config.teleportTo),
  )
}