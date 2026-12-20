/*
 * React data and feedback extras: transfer, tooltip, unauthorized state and messages.
 * React 数据与反馈补充：穿梭框、提示、权限状态与轻量消息。
 *
 * Everything here shares the token palette, headless positioning and the
 * provider i18n controller. No new runtime dependency is introduced.
 * 此处所有能力共享 Token 色板、无头定位与 Provider 的 i18n 控制器，
 * 不引入新的运行时依赖。
 */
import {
  computePosition,
  cx,
  filterFuzzy,
  type YdPlacement,
} from '@yd-uikit/headless'
import {
  cloneElement,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  type UIEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { YdAlert, YdEmptyState } from './feedback'
import { YdIcon } from './icon'
import { YdButton, YdCheckbox, YdInput } from './primitives'
import { useYdConfig, useYdI18n } from './provider'
import { applyYdStyle, useYdDomStyle, useYdIsomorphicLayoutEffect } from './style'
import { useVirtualizer } from './useVirtualizer'
import type { YdTone } from './types'

/** Fixed transfer row height that fits a label plus an optional description. | 可容纳标签与可选描述的穿梭框行高。 */
const TRANSFER_ROW_HEIGHT = 52
/** Panes at or above this count switch to virtual rendering. | 达到该数量的侧栏切换为虚拟渲染。 */
const TRANSFER_VIRTUAL_THRESHOLD = 200

function resolvePortalTarget(target: HTMLElement | string | null): HTMLElement {
  if (target instanceof HTMLElement) return target
  if (typeof target === 'string') {
    return document.querySelector<HTMLElement>(target) ?? document.body
  }
  return document.body
}

// ---------------------------------------------------------------------------
// Transfer
// ---------------------------------------------------------------------------

export interface YdTransferItem {
  /** Stable model value. | 稳定的模型值。 */
  value: string
  /** Primary visible label. | 主要可见标签。 */
  label: string
  /** Optional secondary line used by search and display. | 可选的辅助说明，用于检索与展示。 */
  description?: string
  /** Disabled items stay visible but cannot move between panes. | 禁用项保持可见但不可在栏间移动。 */
  disabled?: boolean
}

export interface YdTransferProps {
  /** All selectable items in source order. | 按来源顺序排列的全部可选条目。 */
  items: YdTransferItem[]
  /** Controlled selected values. | 受控的已选值。 */
  value?: string[]
  /** Initial values for uncontrolled usage. | 非受控模式的初始值。 */
  defaultValue?: string[]
  /** Emits the next controlled array after every user action. | 每次用户操作后发出下一个受控数组。 */
  onChange?: (value: string[]) => void
  /** Pane titles: source then target. | 栏标题：待选、已选。 */
  titles?: [string, string]
  /** Show a fuzzy search field in each pane. | 是否在两侧显示模糊检索框。 */
  searchable?: boolean
  disabled?: boolean
  readonly?: boolean
  /** Scroll viewport height for each pane. | 每侧滚动区域高度。 */
  height?: string | number
  ariaLabel?: string
  className?: string
}

interface TransferPaneRow {
  item: YdTransferItem
  index: number
}

function TransferPane({
  side,
  headingId,
  title,
  count,
  query,
  searchPlaceholder,
  searchable,
  searchDisabled,
  selectionDisabled,
  selectedCount,
  allSelected,
  someSelected,
  emptyText,
  items,
  selectedSet,
  virtualized,
  rowHeight,
  containerRef,
  virtualItems,
  totalSize,
  onScroll,
  onQueryChange,
  onSelectAll,
  onToggle,
  heightStyle,
  listLabel,
}: {
  side: 'source' | 'target'
  headingId: string
  title: string
  count: number
  query: string
  searchPlaceholder: string
  searchable: boolean
  searchDisabled: boolean
  selectionDisabled: boolean
  selectedCount: string
  allSelected: boolean
  someSelected: boolean
  emptyText: string
  items: TransferPaneRow[]
  selectedSet: Set<string>
  virtualized: boolean
  rowHeight: number
  containerRef: RefObject<HTMLDivElement | null>
  virtualItems: Array<{ index: number; start: number; size: number }>
  totalSize: number
  onScroll: ((event: UIEvent<HTMLElement>) => void) | undefined
  onQueryChange: (value: string) => void
  onSelectAll: (checked: boolean) => void
  onToggle: (value: string, checked: boolean) => void
  heightStyle: { height: string } | null
  listLabel: string
}) {
  const listRef = containerRef
  // Height is written through the style helper so strict CSP is preserved. | 高度经样式助手写入，保持严格 CSP 兼容。
  useYdDomStyle(listRef, heightStyle)
  const inputId = (index: number) => `${headingId}-item-${index}`
  const row = (entry: TransferPaneRow, virtual?: { start: number; size: number }) => {
    const id = inputId(entry.index)
    const disabled = selectionDisabled
    return (
      <div
        key={entry.item.value}
        className={cx(
          'yd-transfer-row flex items-start gap-2 px-2',
          virtual ? 'absolute inset-x-0 top-0 overflow-hidden' : 'py-1',
        )}
        role="listitem"
        aria-setsize={items.length}
        aria-posinset={entry.index + 1}
        data-side={side}
        ref={
          virtual
            ? (node) =>
                applyYdStyle(node, {
                  transform: `translateY(${virtual.start}px)`,
                  height: `${rowHeight}px`,
                })
            : undefined
        }
      >
        <YdCheckbox
          id={id}
          checked={selectedSet.has(entry.item.value)}
          disabled={disabled || entry.item.disabled}
          hideLabel
          label={entry.item.label}
          ariaLabel={entry.item.label}
          onChange={(checked) => onToggle(entry.item.value, checked)}
        />
        <label
          htmlFor={id}
          className={cx(
            'min-w-0 flex-1 cursor-pointer leading-snug',
            (disabled || entry.item.disabled) && 'cursor-not-allowed opacity-60',
          )}
        >
          <span className="block truncate">{entry.item.label}</span>
          {entry.item.description && (
            <span className="block truncate text-xs text-subtle">{entry.item.description}</span>
          )}
        </label>
      </div>
    )
  }

  return (
    <section className="yd-surface flex min-w-0 flex-1 flex-col" aria-labelledby={headingId}>
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h3 id={headingId} className="truncate text-xs font-semibold text-foreground">
          {title}
        </h3>
        <span className="yd-numeric text-xs text-subtle">{count}</span>
      </header>
      {searchable && (
        <div className="border-b border-border p-2">
          <YdInput
            value={query}
            onChange={onQueryChange}
            size="sm"
            prefixIcon="search"
            placeholder={searchPlaceholder}
            ariaLabel={searchPlaceholder}
            disabled={searchDisabled}
          />
        </div>
      )}
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        <YdCheckbox
          checked={allSelected}
          indeterminate={someSelected}
          hideLabel
          label={listLabel}
          // Pane titles keep the two select-all controls distinguishable. | 用栏标题区分两个全选控件。
          ariaLabel={`${listLabel} · ${title}`}
          disabled={selectionDisabled}
          onChange={onSelectAll}
        />
        <span className="text-xs text-subtle">{selectedCount}</span>
      </div>
      <div
        ref={listRef}
        className="yd-transfer-list min-h-0 overflow-y-auto overscroll-contain p-1"
        role={items.length > 0 ? 'list' : undefined}
        aria-labelledby={headingId}
        onScroll={onScroll}
      >
        {items.length === 0 ? (
          <p className="py-6 text-center text-xs text-subtle">{emptyText}</p>
        ) : virtualized ? (
          <div
            className="yd-transfer-spacer relative w-full"
            ref={(node) => applyYdStyle(node, { height: `${totalSize}px` })}
          >
            {virtualItems.map((virtual) => {
              const entry = items[virtual.index]
              return entry ? row(entry, virtual) : null
            })}
          </div>
        ) : (
          items.map((entry) => row(entry))
        )}
      </div>
    </section>
  )
}

export function YdTransfer({
  items,
  value,
  defaultValue,
  onChange,
  titles,
  searchable = true,
  disabled = false,
  readonly = false,
  height = '18rem',
  ariaLabel,
  className,
}: YdTransferProps) {
  const { t } = useYdI18n()
  const autoId = useId()
  const [internalValue, setInternalValue] = useState<string[]>(defaultValue ?? [])
  const [sourceSelected, setSourceSelected] = useState<string[]>([])
  const [targetSelected, setTargetSelected] = useState<string[]>([])
  const [sourceQuery, setSourceQuery] = useState('')
  const [targetQuery, setTargetQuery] = useState('')
  const controlled = value !== undefined
  const currentValue = controlled ? value : internalValue
  const disabledState = disabled || readonly

  const sourceTitle = titles?.[0] ?? t('transfer.source')
  const targetTitle = titles?.[1] ?? t('transfer.target')
  const groupLabel = ariaLabel || t('transfer.label')
  const heightValue = typeof height === 'number' ? `${height}px` : height

  const itemMap = useMemo(() => new Map(items.map((item) => [item.value, item])), [items])
  const targetSet = useMemo(() => new Set(currentValue), [currentValue])
  const sourceItems = useMemo(
    () => items.filter((item) => !targetSet.has(item.value)),
    [items, targetSet],
  )
  const targetItems = useMemo(
    () =>
      currentValue
        .map((selected) => itemMap.get(selected))
        .filter((item): item is YdTransferItem => Boolean(item)),
    [currentValue, itemMap],
  )
  const filteredSource = useMemo(
    () =>
      filterFuzzy(sourceItems, sourceQuery, (item) => [
        item.label,
        item.description ?? '',
        item.value,
      ]),
    [sourceItems, sourceQuery],
  )
  const filteredTarget = useMemo(
    () =>
      filterFuzzy(targetItems, targetQuery, (item) => [
        item.label,
        item.description ?? '',
        item.value,
      ]),
    [targetItems, targetQuery],
  )

  // Selections belong to the visible pane; filtered-out values must never move silently.
  // 选中范围属于当前可见侧栏；被过滤掉的值不得被静默移动。
  const sourceVisibleSet = useMemo(
    () => new Set(filteredSource.map((item) => item.value)),
    [filteredSource],
  )
  const targetVisibleSet = useMemo(
    () => new Set(filteredTarget.map((item) => item.value)),
    [filteredTarget],
  )
  useEffect(() => {
    setSourceSelected((previous) => {
      const next = previous.filter((selected) => sourceVisibleSet.has(selected))
      return next.length === previous.length ? previous : next
    })
  }, [sourceVisibleSet])
  useEffect(() => {
    setTargetSelected((previous) => {
      const next = previous.filter((selected) => targetVisibleSet.has(selected))
      return next.length === previous.length ? previous : next
    })
  }, [targetVisibleSet])

  const sourceSelectedSet = useMemo(() => new Set(sourceSelected), [sourceSelected])
  const targetSelectedSet = useMemo(() => new Set(targetSelected), [targetSelected])
  const sourceSelectableCount = filteredSource.reduce(
    (count, item) => count + (item.disabled ? 0 : 1),
    0,
  )
  const allSourceSelected =
    sourceSelectableCount > 0 &&
    filteredSource.every((item) => item.disabled || sourceSelectedSet.has(item.value))
  const someSourceSelected =
    !allSourceSelected && filteredSource.some((item) => sourceSelectedSet.has(item.value))
  const allTargetSelected =
    filteredTarget.length > 0 && filteredTarget.every((item) => targetSelectedSet.has(item.value))
  const someTargetSelected =
    !allTargetSelected && filteredTarget.some((item) => targetSelectedSet.has(item.value))

  const sourceVirtualized = filteredSource.length >= TRANSFER_VIRTUAL_THRESHOLD
  const targetVirtualized = filteredTarget.length >= TRANSFER_VIRTUAL_THRESHOLD
  const sourceVirtual = useVirtualizer({
    count: sourceVirtualized ? filteredSource.length : 0,
    estimateSize: TRANSFER_ROW_HEIGHT,
    overscan: 6,
    getKey: (index) => filteredSource[index]?.value ?? index,
  })
  const targetVirtual = useVirtualizer({
    count: targetVirtualized ? filteredTarget.length : 0,
    estimateSize: TRANSFER_ROW_HEIGHT,
    overscan: 6,
    getKey: (index) => filteredTarget[index]?.value ?? index,
  })

  // A new query starts at the first result; virtual offsets reset with the content.
  // 新检索从首条结果开始；虚拟偏移随内容一起复位。
  const sourceContainer = sourceVirtual.containerRef
  const targetContainer = targetVirtual.containerRef
  useEffect(() => {
    if (sourceContainer.current) sourceContainer.current.scrollTop = 0
  }, [sourceQuery, sourceContainer])
  useEffect(() => {
    if (targetContainer.current) targetContainer.current.scrollTop = 0
  }, [targetQuery, targetContainer])

  const emitValue = (next: string[]) => {
    if (!controlled) setInternalValue(next)
    onChange?.(next)
  }

  const toggleSource = (selected: string, checked: boolean) => {
    if (disabledState) return
    setSourceSelected((previous) => {
      const set = new Set(previous)
      if (checked) set.add(selected)
      else set.delete(selected)
      return [...set]
    })
  }
  const toggleTarget = (selected: string, checked: boolean) => {
    if (disabledState) return
    setTargetSelected((previous) => {
      const set = new Set(previous)
      if (checked) set.add(selected)
      else set.delete(selected)
      return [...set]
    })
  }

  const canMoveRight =
    !disabledState &&
    sourceSelected.some((selected) => !itemMap.get(selected)?.disabled)
  const canMoveAllRight =
    !disabledState && filteredSource.some((item) => !item.disabled)
  const canMoveLeft = !disabledState && targetSelected.length > 0
  const canMoveAllLeft = !disabledState && filteredTarget.length > 0

  const moveRight = (all: boolean) => {
    if (disabledState) return
    if (all ? !canMoveAllRight : !canMoveRight) return
    const selected = new Set(sourceSelected)
    const moving = (all ? filteredSource : filteredSource.filter((item) => selected.has(item.value)))
      .filter((item) => !item.disabled)
      .map((item) => item.value)
    if (moving.length === 0) return
    const next = [...currentValue]
    const existing = new Set(next)
    for (const selectedValue of moving) {
      if (existing.has(selectedValue)) continue
      existing.add(selectedValue)
      next.push(selectedValue)
    }
    setSourceSelected([])
    emitValue(next)
  }

  const moveLeft = (all: boolean) => {
    if (disabledState) return
    if (all ? !canMoveAllLeft : !canMoveLeft) return
    const moving = new Set(
      all ? filteredTarget.map((item) => item.value) : targetSelected,
    )
    if (moving.size === 0) return
    setTargetSelected([])
    emitValue(currentValue.filter((selected) => !moving.has(selected)))
  }

  const selectAllSource = (checked: boolean) => {
    if (disabledState) return
    setSourceSelected(
      checked
        ? filteredSource.filter((item) => !item.disabled).map((item) => item.value)
        : [],
    )
  }
  const selectAllTarget = (checked: boolean) => {
    if (disabledState) return
    setTargetSelected(checked ? filteredTarget.map((item) => item.value) : [])
  }

  const sourceRows: TransferPaneRow[] = filteredSource.map((item, index) => ({ item, index }))
  const targetRows: TransferPaneRow[] = filteredTarget.map((item, index) => ({ item, index }))

  return (
    <div className={cx('flex flex-col gap-2', className)} role="group" aria-label={groupLabel}>
      <div className="flex items-stretch gap-2">
        <TransferPane
          side="source"
          headingId={`${autoId}-source`}
          title={sourceTitle}
          count={sourceItems.length}
          query={sourceQuery}
          searchPlaceholder={t('transfer.search_source')}
          searchable={searchable}
          searchDisabled={disabled}
          selectionDisabled={disabledState}
          selectedCount={t('transfer.selected', { count: sourceSelected.length })}
          allSelected={allSourceSelected}
          someSelected={someSourceSelected}
          emptyText={t('transfer.empty')}
          items={sourceRows}
          selectedSet={sourceSelectedSet}
          virtualized={sourceVirtualized}
          rowHeight={TRANSFER_ROW_HEIGHT}
          containerRef={sourceContainer}
          virtualItems={sourceVirtual.items}
          totalSize={sourceVirtual.totalSize}
          onScroll={sourceVirtualized ? sourceVirtual.onScroll : undefined}
          onQueryChange={setSourceQuery}
          onSelectAll={selectAllSource}
          onToggle={toggleSource}
          heightStyle={{ height: heightValue }}
          listLabel={t('checkbox.select_all')}
        />
        <div className="flex flex-col justify-center gap-1.5">
          <YdButton
            variant="outline"
            tone="neutral"
            size="sm"
            icon="chevrons-right"
            disabled={!canMoveAllRight}
            aria-label={t('transfer.add_all')}
            title={t('transfer.add_all')}
            onClick={() => moveRight(true)}
          />
          <YdButton
            variant="outline"
            tone="neutral"
            size="sm"
            icon="chevron-right"
            disabled={!canMoveRight}
            aria-label={t('transfer.add')}
            title={t('transfer.add')}
            onClick={() => moveRight(false)}
          />
          <YdButton
            variant="outline"
            tone="neutral"
            size="sm"
            icon="chevron-left"
            disabled={!canMoveLeft}
            aria-label={t('transfer.remove')}
            title={t('transfer.remove')}
            onClick={() => moveLeft(false)}
          />
          <YdButton
            variant="outline"
            tone="neutral"
            size="sm"
            icon="chevrons-left"
            disabled={!canMoveAllLeft}
            aria-label={t('transfer.remove_all')}
            title={t('transfer.remove_all')}
            onClick={() => moveLeft(true)}
          />
        </div>
        <TransferPane
          side="target"
          headingId={`${autoId}-target`}
          title={targetTitle}
          count={targetItems.length}
          query={targetQuery}
          searchPlaceholder={t('transfer.search_target')}
          searchable={searchable}
          searchDisabled={disabled}
          selectionDisabled={disabledState}
          selectedCount={t('transfer.selected', { count: targetSelected.length })}
          allSelected={allTargetSelected}
          someSelected={someTargetSelected}
          emptyText={t('transfer.empty')}
          items={targetRows}
          selectedSet={targetSelectedSet}
          virtualized={targetVirtualized}
          rowHeight={TRANSFER_ROW_HEIGHT}
          containerRef={targetContainer}
          virtualItems={targetVirtual.items}
          totalSize={targetVirtual.totalSize}
          onScroll={targetVirtualized ? targetVirtual.onScroll : undefined}
          onQueryChange={setTargetQuery}
          onSelectAll={selectAllTarget}
          onToggle={toggleTarget}
          heightStyle={{ height: heightValue }}
          listLabel={t('checkbox.select_all')}
        />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

export interface YdTooltipProps {
  /** Tooltip body; empty content disables the tooltip. | 提示内容；为空时不显示。 */
  content?: ReactNode
  placement?: YdPlacement
  /** Delay before a hover or focus shows the tooltip. | 悬停或聚焦后显示提示的延迟。 */
  showDelay?: number
  /** Delay before leaving hides the tooltip. | 离开后隐藏提示的延迟。 */
  hideDelay?: number
  disabled?: boolean
  /**
   * Trigger content. A render prop receives the description id so custom triggers
   * can forward it to the focusable element.
   * 触发内容。渲染函数会收到描述 ID，便于自定义触发器转发到可聚焦元素。
   */
  children: ReactNode | ((attrs: { 'aria-describedby'?: string; open: boolean }) => ReactNode)
  className?: string
}

export function YdTooltip({
  content,
  placement = 'top',
  showDelay = 300,
  hideDelay = 80,
  disabled = false,
  children,
  className,
}: YdTooltipProps) {
  const config = useYdConfig()
  const autoId = useId()
  // Colon-free ids stay valid in selectors and remain unique per instance.
  // 去除冒号的 ID 在选择器中保持有效，并且在每个实例间唯一。
  const tooltipId = `yd-tooltip-${autoId.replace(/:/g, '')}`
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(false)
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reasons = useRef(new Set<'hover' | 'focus'>())
  const disabledRef = useRef(disabled)
  useEffect(() => {
    disabledRef.current = disabled
  }, [disabled])
  const hasContent = content !== undefined && content !== null && content !== ''
  // A native disabled trigger cannot receive focus; pointer events must not reveal the tooltip.
  // 原生禁用触发器无法获得焦点；指针事件也不应显示提示。
  const triggerDisabled =
    isValidElement(children) &&
    (() => {
      const triggerProps = children.props as {
        disabled?: boolean
        'aria-disabled'?: boolean | 'true' | 'false'
      }
      return (
        triggerProps.disabled === true ||
        triggerProps['aria-disabled'] === true ||
        triggerProps['aria-disabled'] === 'true'
      )
    })()
  const blockedRef = useRef(triggerDisabled || disabled)
  useEffect(() => {
    blockedRef.current = disabled || triggerDisabled
  }, [disabled, triggerDisabled])

  const clearTimers = useCallback(() => {
    if (showTimer.current) clearTimeout(showTimer.current)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    showTimer.current = null
    hideTimer.current = null
  }, [])

  const hideNow = useCallback(() => {
    clearTimers()
    reasons.current.clear()
    setVisible(false)
  }, [clearTimers])

  const scheduleShow = useCallback(() => {
    if (disabledRef.current || blockedRef.current || !hasContent) return
    if (hideTimer.current) {
      clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
    if (visible || showTimer.current) return
    showTimer.current = setTimeout(() => {
      showTimer.current = null
      if (disabledRef.current) return
      setVisible(true)
    }, Math.max(0, showDelay))
  }, [hasContent, showDelay, visible])

  const scheduleHide = useCallback(() => {
    if (showTimer.current) {
      clearTimeout(showTimer.current)
      showTimer.current = null
    }
    if (reasons.current.size > 0) return
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      hideTimer.current = null
      setVisible(false)
    }, Math.max(0, hideDelay))
  }, [hideDelay])

  const enter = (reason: 'hover' | 'focus') => {
    if (disabledRef.current || blockedRef.current || !hasContent) return
    reasons.current.add(reason)
    scheduleShow()
  }
  const leave = (reason: 'hover' | 'focus') => {
    reasons.current.delete(reason)
    if (reasons.current.size === 0) scheduleHide()
  }

  useEffect(() => {
    if (!visible) return
    // A hover-only tooltip never receives key events, so Escape is handled at document level.
    // 仅悬停打开的提示不会收到键盘事件，因此在文档级处理 Escape。
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideNow()
    }
    document.addEventListener('keydown', onKeydown)
    return () => document.removeEventListener('keydown', onKeydown)
  }, [visible, hideNow])

  useEffect(() => {
    if (disabled || triggerDisabled || !hasContent) hideNow()
  }, [disabled, triggerDisabled, hasContent, hideNow])

  useEffect(() => clearTimers, [clearTimers])

  const updatePosition = () => {
    const anchor = anchorRef.current
    const panel = panelRef.current
    if (!anchor || !panel) return
    const rect = anchor.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const result = computePosition(
      { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      { width: panelRect.width, height: panelRect.height },
      {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      },
      { placement, offset: 6, padding: 8 },
    )
    // CSSOM writes keep the component compatible with `style-src-attr 'none'`.
    // 通过 CSSOM 写入，保持与 `style-src-attr 'none'` 兼容。
    panel.style.left = `${Math.round(result.x)}px`
    panel.style.top = `${Math.round(result.y)}px`
  }

  useYdIsomorphicLayoutEffect(() => {
    if (visible) updatePosition()
  }, [visible, placement])

  useEffect(() => {
    if (!visible) return
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [visible, placement])

  const describedBy = visible ? tooltipId : undefined
  const renderedChildren = (() => {
    if (typeof children === 'function') {
      return children({ 'aria-describedby': describedBy, open: visible })
    }
    if (isValidElement(children)) {
      const current = children as ReactElement<Record<string, unknown>>
      const existing = current.props['aria-describedby']
      const merged = [typeof existing === 'string' ? existing : '', describedBy]
        .filter(Boolean)
        .join(' ')
      return cloneElement(current, {
        'aria-describedby': merged || undefined,
      })
    }
    return <span aria-describedby={describedBy}>{children}</span>
  })()

  return (
    <>
      <span
        ref={anchorRef}
      className="inline-flex"
      onPointerEnter={() => enter('hover')}
      onPointerLeave={() => leave('hover')}
      onFocus={() => enter('focus')}
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        leave('focus')
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !visible) return
        event.preventDefault()
        event.stopPropagation()
        hideNow()
      }}
    >
      {renderedChildren}
      </span>
      {visible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={tooltipId}
            ref={panelRef}
            className={cx('yd-popover max-w-xs p-1.5 text-xs', className)}
            role="tooltip"
          >
            {content}
          </div>,
          resolvePortalTarget(config.teleportTo),
        )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Unauthorized state
// ---------------------------------------------------------------------------

export interface YdUnauthorizedStateProps {
  title?: string
  description?: string
  /** Default action label rendered as a ghost button. | 默认操作文案，渲染为幽灵按钮。 */
  actionLabel?: string
  onAction?: () => void
  /** Custom action node that replaces the default button. | 替代默认按钮的自定义操作节点。 */
  action?: ReactNode
  className?: string
}

/*
 * Permission boundary state. It never reveals whether the protected object exists.
 * 权限边界状态，不泄露受保护对象是否存在。
 */
export function YdUnauthorizedState({
  title,
  description,
  actionLabel,
  onAction,
  action,
  className,
}: YdUnauthorizedStateProps) {
  const { t } = useYdI18n()
  const resolvedTitle = title || t('state.unauthorized_title')
  const resolvedDescription = description || t('state.unauthorized_description')
  if (!action) {
    return (
      <YdEmptyState
        title={resolvedTitle}
        description={resolvedDescription}
        icon="lock"
        actionLabel={actionLabel}
        onAction={onAction}
      />
    )
  }
  return (
    <div className={cx('yd-empty', className)} role="status">
      <span className="yd-empty-icon" aria-hidden="true">
        <YdIcon name="lock" size={22} decorative />
      </span>
      <p className="text-sm font-semibold text-foreground">{resolvedTitle}</p>
      <p className="max-w-md text-xs text-muted">{resolvedDescription}</p>
      <div className="mt-1">{action}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Message API
// ---------------------------------------------------------------------------

export interface YdMessageOptions {
  message: ReactNode
  title?: string
  tone?: YdTone
  /** Milliseconds before auto-dismiss; 0 keeps the message. | 自动关闭毫秒数；0 表示常驻。 */
  duration?: number
  dismissible?: boolean
  /** Alias of `dismissible` shared with Vue. | 与 Vue 共用的 `dismissible` 别名。 */
  closable?: boolean
  /** Optional caller-owned id for updates and dismissal. | 可选调用方 ID，用于更新与关闭。 */
  id?: string
}

export interface YdMessageItem extends YdMessageOptions {
  id: string
}

export interface YdMessageHandle {
  show: (options: YdMessageOptions) => string
  /** Alias of `show` shared with Vue. | 与 Vue 共用的 `show` 别名。 */
  open: (options: YdMessageOptions) => string
  success: (message: ReactNode, title?: string) => string
  error: (message: ReactNode, title?: string) => string
  warning: (message: ReactNode, title?: string) => string
  info: (message: ReactNode, title?: string) => string
  dismiss: (id: string) => void
  /** Alias of `dismiss` shared with Vue. | 与 Vue 共用的 `dismiss` 别名。 */
  close: (id: string) => void
  clear: () => void
}

export interface YdMessageProps {
  /** Maximum simultaneous messages; the oldest are dropped. | 同时显示的最大消息数，超出时丢弃最旧项。 */
  max?: number
  /** Default auto-dismiss delay. | 默认自动关闭延迟。 */
  defaultDuration?: number
  /** Alias of `defaultDuration` shared with Vue. | 与 Vue 共用的 `defaultDuration` 别名。 */
  duration?: number
  /** Portal target; defaults to the provider teleport target. | 传送目标，默认使用 Provider 配置。 */
  teleportTo?: HTMLElement | string
  /** Inline body; mirrors the Vue default slot. | 行内正文；对应 Vue 默认插槽。 */
  message?: string
  title?: string
  tone?: YdTone
  dismissible?: boolean
  /** Alias of `dismissible` shared with Vue. | 与 Vue 共用的 `dismissible` 别名。 */
  closable?: boolean
  showIcon?: boolean
  children?: ReactNode
  className?: string
  onClose?: () => void
}

let messageSequence = 0

/*
 * Imperative lightweight message stack with its own portal. It is SSR safe:
 * the server render is empty and timers/portals only exist after client mount.
 * 独立的轻量消息栈，自带传送门。SSR 安全：服务端渲染为空，
 * 定时器与传送门只在客户端挂载后存在。
 */
export const YdMessage = forwardRef<YdMessageHandle, YdMessageProps>(function YdMessage(
  {
    max = 5,
    defaultDuration,
    duration,
    teleportTo,
    message,
    title,
    tone = 'info',
    dismissible,
    closable,
    showIcon = true,
    children,
    className,
    onClose,
  },
  ref: Ref<YdMessageHandle>,
) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const [messages, setMessages] = useState<YdMessageItem[]>([])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const deadlines = useRef(new Map<string, number>())
  const remaining = useRef(new Map<string, number>())
  const holdReasons = useRef(new Map<string, Set<'hover' | 'focus'>>())
  const resolvedDuration = duration ?? defaultDuration ?? 3000

  /** Pauses auto-dismiss while the pointer or keyboard focus rests on a message. | 指针或键盘焦点停留时暂停自动关闭。 */
  function pauseTimer(id: string): void {
    const timer = timers.current.get(id)
    if (!timer) return
    clearTimeout(timer)
    timers.current.delete(id)
    const deadline = deadlines.current.get(id)
    deadlines.current.delete(id)
    if (deadline !== undefined) remaining.current.set(id, Math.max(0, deadline - Date.now()))
  }

  function resumeTimer(id: string): void {
    if (timers.current.has(id)) return
    const left = remaining.current.get(id)
    if (left === undefined) return
    remaining.current.delete(id)
    if (left <= 0) {
      dismiss(id)
      return
    }
    deadlines.current.set(id, Date.now() + left)
    timers.current.set(
      id,
      setTimeout(() => dismiss(id), left),
    )
  }

  function hold(id: string, reason: 'hover' | 'focus'): void {
    const reasons = holdReasons.current.get(id) ?? new Set<'hover' | 'focus'>()
    const first = reasons.size === 0
    reasons.add(reason)
    holdReasons.current.set(id, reasons)
    if (first) pauseTimer(id)
  }

  function release(id: string, reason: 'hover' | 'focus'): void {
    const reasons = holdReasons.current.get(id)
    if (!reasons) return
    reasons.delete(reason)
    if (reasons.size > 0) return
    holdReasons.current.delete(id)
    resumeTimer(id)
  }

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
    deadlines.current.delete(id)
    remaining.current.delete(id)
    holdReasons.current.delete(id)
    setMessages((list) => list.filter((item) => item.id !== id))
  }, [])

  const show = useCallback(
    (options: YdMessageOptions) => {
      messageSequence += 1
      const id = options.id ?? `yd-message-${Date.now().toString(36)}-${messageSequence}`
      const item: YdMessageItem = {
        ...options,
        id,
        tone: options.tone ?? 'info',
        dismissible: options.dismissible ?? options.closable ?? true,
      }
      setMessages((list) => {
        const next = list.filter((entry) => entry.id !== id).concat(item)
        return next.slice(-Math.max(1, max))
      })
      const existing = timers.current.get(id)
      if (existing) clearTimeout(existing)
      timers.current.delete(id)
      deadlines.current.delete(id)
      remaining.current.delete(id)
      const delay = options.duration ?? resolvedDuration ?? 3000
      if (delay > 0) {
        deadlines.current.set(id, Date.now() + delay)
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), delay),
        )
      }
      return id
    },
    [dismiss, max, resolvedDuration],
  )

  const clear = useCallback(() => {
    for (const timer of timers.current.values()) clearTimeout(timer)
    timers.current.clear()
    deadlines.current.clear()
    remaining.current.clear()
    holdReasons.current.clear()
    setMessages([])
  }, [])

  useEffect(
    () => () => {
      // Timers are the only resource owned by the stack; state disappears with the component.
      // 定时器是消息栈唯一持有的资源；状态随组件卸载消失。
      for (const timer of timers.current.values()) clearTimeout(timer)
      timers.current.clear()
      deadlines.current.clear()
      remaining.current.clear()
      holdReasons.current.clear()
    },
    [],
  )

  const api = useMemo<YdMessageHandle>(
    () => ({
      show,
      open: show,
      dismiss,
      close: dismiss,
      clear,
      success: (message, title) => show({ message, title, tone: 'success' }),
      error: (message, title) => show({ message, title, tone: 'danger', duration: 5000 }),
      warning: (message, title) => show({ message, title, tone: 'warning', duration: 4000 }),
      info: (message, title) => show({ message, title, tone: 'info' }),
    }),
    [clear, dismiss, show],
  )
  useImperativeHandle(ref, () => api, [api])

  const inline = Boolean(title || message || children)
  if (!inline && (messages.length === 0 || typeof document === 'undefined')) return null
  const target =
    messages.length > 0 && typeof document !== 'undefined'
      ? resolvePortalTarget(teleportTo ?? config.teleportTo)
      : null
  const icons: Record<string, string> = {
    success: 'circle-check',
    danger: 'circle-x',
    warning: 'triangle-exclamation-point',
    info: 'info',
    primary: 'info',
    neutral: 'info',
  }
  const toneClass = (tone?: YdTone): string => {
    if (tone === 'danger') return 'mt-0.5 shrink-0 text-danger'
    if (tone === 'success') return 'mt-0.5 shrink-0 text-success'
    if (tone === 'warning') return 'mt-0.5 shrink-0 text-warning'
    return 'mt-0.5 shrink-0 text-info'
  }
  const region =
    target === null
      ? null
      : createPortal(
    <div
      className={cx('yd-message-region', className)}
      aria-live="polite"
      aria-relevant="additions"
      data-yd-message="true"
    >
      {messages.map((item) => (
        <div
          key={item.id}
          className="yd-toast yd-message"
          data-tone={item.tone}
          role={item.tone === 'danger' ? 'alert' : 'status'}
          onMouseEnter={() => hold(item.id, 'hover')}
          onMouseLeave={() => release(item.id, 'hover')}
          onFocus={() => hold(item.id, 'focus')}
          onBlur={(event) => {
            const next = event.relatedTarget
            if (next instanceof Node && event.currentTarget.contains(next)) return
            release(item.id, 'focus')
          }}
        >
          <YdIcon
            name={icons[item.tone ?? 'info'] ?? 'info'}
            size={16}
            decorative
            className={toneClass(item.tone)}
          />
          <div className="min-w-0 flex-1">
            {item.title && <p className="text-sm font-semibold">{item.title}</p>}
            <div className="text-sm text-muted">{item.message}</div>
          </div>
          {(item.closable ?? item.dismissible) !== false && (
            <button
              type="button"
              className="rounded-sm p-0.5 text-subtle"
              aria-label={t('toast.close')}
              onClick={() => dismiss(item.id)}
            >
              <YdIcon name="x" size={14} decorative />
            </button>
          )}
        </div>
      ))}
    </div>,
    target,
  )
  return (
    <>
      {inline && (
        <YdAlert
          tone={tone}
          title={title}
          dismissible={dismissible ?? closable ?? false}
          showIcon={showIcon}
          onDismiss={onClose}
        >
          {children ?? message}
        </YdAlert>
      )}
      {region}
    </>
  )
})
