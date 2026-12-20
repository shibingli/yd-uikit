/*
 * React data surfaces: pagination, tabs, virtual list and table.
 * React 数据界面：分页、标签页、虚拟列表与表格。
 */
import {
  buildPaginationItems,
  clampPage,
  cx,
  getPageCount,
  getPageWindow,
} from '@yd-uikit/headless'
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
  type UIEvent,
} from 'react'
import { YdCheckbox, YdSelect, YdSkeleton } from './primitives'
import { YdIcon } from './icon'
import { useYdI18n } from './provider'
import { applyYdStyle, useYdDomStyle } from './style'
import { useVirtualizer } from './useVirtualizer'
import type { YdSortDirection, YdTabItem, YdTableColumn } from './types'

/*
 * Emits a single clamp when the current page exceeds the page count, including when the
 * caller changes only the page. The guard keeps unstable callback identities from re-emitting.
 * 当前页超出总页数时只发送一次钳制事件，包括调用方仅修改当前页的情况。
 * 守卫可避免不稳定的回调引用重复发送。
 */
function usePageClamp(page: number, count: number, onPageChange?: (page: number) => void): void {
  const lastClamped = useRef<{ page: number; count: number } | null>(null)
  useEffect(() => {
    if (count > 0 && page > count) {
      const previous = lastClamped.current
      if (previous && previous.page === page && previous.count === count) return
      // Record only when a listener exists so adding one later still receives the clamp.
      // 仅在存在监听器时记录，使后续补充的监听器仍能收到钳制事件。
      if (!onPageChange) return
      lastClamped.current = { page, count }
      onPageChange(count)
      return
    }
    lastClamped.current = null
  }, [page, count, onPageChange])
}

export function YdPagination({
  total,
  page,
  onPageChange,
  pageSize = 20,
  onPageSizeChange,
  pageCount,
  pageSizes = [10, 20, 50, 100],
  showSizeChanger = false,
  showJump = false,
  showFirstLast = false,
  siblingCount = 1,
  boundaryCount = 1,
  disabled = false,
  ariaLabel,
  mode = 'standard',
}: {
  total?: number
  page: number
  onPageChange?: (page: number) => void
  pageSize?: number
  onPageSizeChange?: (size: number) => void
  pageCount?: number
  pageSizes?: number[]
  showSizeChanger?: boolean
  showJump?: boolean
  showFirstLast?: boolean
  siblingCount?: number
  boundaryCount?: number
  disabled?: boolean
  ariaLabel?: string
  mode?: 'standard' | 'simple'
}) {
  const { t, locale } = useYdI18n()
  const jumpId = useId()
  const count = pageCount ?? getPageCount(total ?? 0, pageSize)
  const current = clampPage(page, count)
  // First/last labels repeat the visible target page so the accessible name matches the content.
  // 首/尾页标签重复可见目标页码，使可访问名称与内容一致。
  const pageLabelSeparator = locale.startsWith('zh') ? '，' : ', '
  const firstLabel = count > 0 ? `${t('pagination.first')}${pageLabelSeparator}1` : t('pagination.first')
  const lastLabel = count > 0 ? `${t('pagination.last')}${pageLabelSeparator}${count}` : t('pagination.last')
  usePageClamp(page, count, onPageChange)
  const items = useMemo(
    () => buildPaginationItems({ page: current, pageCount: count, siblingCount, boundaryCount }),
    [current, count, siblingCount, boundaryCount],
  )
  const goTo = (target: number) => {
    if (disabled) return
    const next = clampPage(target, count)
    if (next !== page) onPageChange?.(next)
  }
  const range =
    total !== undefined && total > 0
      ? t('pagination.range', {
          start: (current - 1) * pageSize + 1,
          end: Math.min(total, current * pageSize),
          total,
        })
      : ''
  const sizeOptions = pageSizes.map((size) => ({ value: size, label: t('pagination.page_size', { size }) }))
  return (
    <nav className="yd-pagination" aria-label={ariaLabel || t('pagination.label')} aria-disabled={disabled || undefined}>
      {range && <span className="mr-1 text-xs text-subtle">{range}</span>}
      {mode === 'simple' ? (
        <>
          <button type="button" className="yd-page-btn" aria-label={t('pagination.previous')} disabled={disabled || current <= 1} onClick={() => goTo(current - 1)}>
            <YdIcon name="chevron-left" size={15} decorative />
          </button>
          <span className="yd-numeric px-2 text-xs text-muted">{t('pagination.simple', { page: current, pageCount: count })}</span>
          <button type="button" className="yd-page-btn" aria-label={t('pagination.next')} disabled={disabled || current >= count} onClick={() => goTo(current + 1)}>
            <YdIcon name="chevron-right" size={15} decorative />
          </button>
        </>
      ) : (
        <>
          {showFirstLast && (
            <button type="button" className="yd-page-btn" aria-label={firstLabel} disabled={disabled || current <= 1} onClick={() => goTo(1)}>
              <YdIcon name="chevrons-left" size={15} decorative />
            </button>
          )}
          <button type="button" className="yd-page-btn" aria-label={t('pagination.previous')} disabled={disabled || current <= 1} onClick={() => goTo(current - 1)}>
            <YdIcon name="chevron-left" size={15} decorative />
          </button>
          {items.map((item) =>
            item.type === 'ellipsis' ? (
              <span key={item.key} className="yd-page-btn" data-ellipsis="true" aria-hidden="true">…</span>
            ) : (
              <button
                key={item.key}
                type="button"
                className="yd-page-btn"
                aria-label={t('pagination.page', { page: item.page })}
                aria-current={item.page === current ? 'page' : undefined}
                disabled={disabled}
                onClick={() => goTo(item.page ?? 1)}
              >
                {item.page}
              </button>
            ),
          )}
          <button type="button" className="yd-page-btn" aria-label={t('pagination.next')} disabled={disabled || current >= count} onClick={() => goTo(current + 1)}>
            <YdIcon name="chevron-right" size={15} decorative />
          </button>
          {showFirstLast && (
            <button type="button" className="yd-page-btn" aria-label={lastLabel} disabled={disabled || current >= count} onClick={() => goTo(count)}>
              <YdIcon name="chevrons-right" size={15} decorative />
            </button>
          )}
        </>
      )}
      {showSizeChanger && (
        <div className="ml-2 w-32">
          <YdSelect
            options={sizeOptions}
            value={pageSize}
            size="sm"
            clearable={false}
            disabled={disabled}
            ariaLabel={t('pagination.items_per_page')}
            onChange={(value) => {
              const size = Number(value)
              onPageSizeChange?.(size)
              if (page !== 1) onPageChange?.(1)
            }}
          />
        </div>
      )}
      {showJump && count > 1 && (
        <form
          className="ml-2 flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const target = Number(data.get('page'))
            if (Number.isFinite(target) && target > 0) goTo(target)
          }}
        >
          <label htmlFor={jumpId} className="text-xs text-subtle">{t('pagination.goto')}</label>
          <input
            id={jumpId}
            className="h-7 w-14 rounded-control border border-border-strong bg-surface px-2 text-center text-xs text-foreground outline-none"
            name="page"
            type="number"
            min={1}
            max={count}
            placeholder={t('pagination.jump_placeholder')}
            aria-label={t('pagination.jump_placeholder')}
            disabled={disabled}
          />
          <span className="text-xs text-subtle">/ {count}</span>
        </form>
      )}
    </nav>
  )
}

export function YdVirtualPagination({
  total,
  page,
  onPageChange,
  pageSize = 50,
  onPageSizeChange,
  pageCount,
  windowSize = 5,
  pageSizes = [20, 50, 100, 200],
  disabled = false,
  showSizeChanger = true,
  ariaLabel,
}: {
  total?: number
  page: number
  onPageChange?: (page: number) => void
  pageSize?: number
  onPageSizeChange?: (size: number) => void
  pageCount?: number
  windowSize?: number
  pageSizes?: number[]
  disabled?: boolean
  showSizeChanger?: boolean
  ariaLabel?: string
}) {
  const { t, locale } = useYdI18n()
  const count = pageCount ?? getPageCount(total ?? 0, pageSize)
  const current = clampPage(page, count)
  // The first/last buttons show their target number, so the name must repeat it.
  // 首尾页按钮直接显示目标页码，可访问名称必须重复该页码。
  const pageLabelSeparator = locale.startsWith('zh') ? '，' : ', '
  const firstLabel = count > 0 ? `${t('pagination.first')}${pageLabelSeparator}1` : t('pagination.first')
  const lastLabel = count > 0 ? `${t('pagination.last')}${pageLabelSeparator}${count}` : t('pagination.last')
  usePageClamp(page, count, onPageChange)
  const windowPages = getPageWindow(current, count, Math.max(3, windowSize))
  const start = windowPages[0] ?? 1
  const end = windowPages.at(-1) ?? 1
  const goTo = (target: number) => {
    if (disabled) return
    const next = clampPage(target, count)
    if (next !== page) onPageChange?.(next)
  }
  const sizeOptions = pageSizes.map((size) => ({ value: size, label: t('pagination.page_size', { size }) }))
  return (
    <nav className="yd-pagination" aria-label={ariaLabel || t('pagination.label')} aria-disabled={disabled || undefined}>
      <span className="mr-1 text-xs text-subtle">
        {total ? t('pagination.range', { start: (current - 1) * pageSize + 1, end: Math.min(total, current * pageSize), total }) : ''}
      </span>
      <button type="button" className="yd-page-btn" aria-label={t('pagination.previous')} disabled={disabled || current <= 1} onClick={() => goTo(current - 1)}>
        <YdIcon name="chevron-left" size={15} decorative />
      </button>
      {start > 1 && (
        <button type="button" className="yd-page-btn" aria-label={firstLabel} disabled={disabled} onClick={() => goTo(1)}>1</button>
      )}
      {start > 2 && <span className="yd-page-btn" data-ellipsis="true" aria-hidden="true">…</span>}
      {windowPages.map((item) => (
        <button
          key={item}
          type="button"
          className="yd-page-btn"
          aria-current={item === current ? 'page' : undefined}
          aria-label={t('pagination.page', { page: item })}
          disabled={disabled}
          onClick={() => goTo(item)}
        >
          {item}
        </button>
      ))}
      {end < count - 1 && <span className="yd-page-btn" data-ellipsis="true" aria-hidden="true">…</span>}
      {end < count && (
        <button type="button" className="yd-page-btn" aria-label={lastLabel} disabled={disabled} onClick={() => goTo(count)}>{count}</button>
      )}
      <button type="button" className="yd-page-btn" aria-label={t('pagination.next')} disabled={disabled || current >= count} onClick={() => goTo(current + 1)}>
        <YdIcon name="chevron-right" size={15} decorative />
      </button>
      {showSizeChanger && (
        <div className="ml-2 w-32">
          <YdSelect options={sizeOptions} value={pageSize} size="sm" clearable={false} disabled={disabled} ariaLabel={t('pagination.items_per_page')} onChange={(value) => {
              const size = Number(value)
              onPageSizeChange?.(size)
              if (page !== 1) onPageChange?.(1)
            }} />
        </div>
      )}
    </nav>
  )
}

export function YdTabs({
  items,
  activeKey,
  defaultActiveKey,
  onChange,
  ariaLabel,
  variant = 'line',
  orientation = 'horizontal',
  autoSelect = true,
  panel = true,
  closable = false,
  onClose,
  addable = false,
  onAdd,
  addLabel,
  children,
}: {
  items: YdTabItem[]
  /** Controlled active key. | 受控活动键。 */
  activeKey?: string
  /** Initial key for uncontrolled usage. | 非受控使用的初始活动键。 */
  defaultActiveKey?: string
  onChange?: (key: string) => void
  ariaLabel?: string
  variant?: 'line' | 'segment'
  /** Tab list direction; vertical moves with Up/Down. | 标签方向；纵向使用上下方向键。 */
  orientation?: 'horizontal' | 'vertical'
  /** Fall back to the first enabled tab when the active key is empty. | 活动键为空时是否自动选中第一个可用标签。 */
  autoSelect?: boolean
  /** Render the tabpanel wrapper and children. | 是否渲染面板容器与子内容。 */
  panel?: boolean
  /** Show a close control on every tab. | 是否在每个标签上显示关闭控件。 */
  closable?: boolean
  onClose?: (key: string) => void
  /** Show the add-tab control after the tab list. | 是否在标签列表后显示新增控件。 */
  addable?: boolean
  onAdd?: () => void
  /** Accessible label for the add control; defaults to the shared open key. | 新增控件的可访问名称；默认复用“打开”词条。 */
  addLabel?: string
  children?: ReactNode
}) {
  const { t } = useYdI18n()
  const autoId = useId()
  const vertical = orientation === 'vertical'
  const [internalKey, setInternalKey] = useState(defaultActiveKey ?? '')
  const controlled = activeKey !== undefined
  const modelKey = controlled ? activeKey : internalKey
  const enabledItems = items.filter((item) => !item.disabled)
  const current =
    modelKey && items.some((item) => item.key === modelKey && !item.disabled)
      ? modelKey
      : autoSelect
        ? enabledItems[0]?.key ?? ''
        : ''
  const commit = (key: string) => {
    if (!controlled) setInternalKey(key)
    onChange?.(key)
  }
  // Keep controlled and uncontrolled models aligned with the resolved tab, including when an
  // active tab becomes disabled in place. Mount-time initialisation is silent.
  // 受控与非受控模型都与解析结果保持一致，包括活动标签被就地禁用的情况；挂载初始化不发送事件。
  const tabsReady = useRef(false)
  const lastFallback = useRef<string | null>(null)
  useEffect(() => {
    if (!autoSelect || !current || modelKey === current) {
      tabsReady.current = true
      lastFallback.current = null
      return
    }
    if (!controlled) setInternalKey(current)
    if (tabsReady.current && lastFallback.current !== current) {
      lastFallback.current = current
      onChange?.(current)
    }
    tabsReady.current = true
  }, [autoSelect, current, modelKey, controlled, onChange])
  const tabbableKey = current || enabledItems[0]?.key || ''
  const tabId = (key: string) => `${autoId}-tab-${key}`
  const panelId = (key: string) => `${autoId}-panel-${key}`
  const focusTab = (key: string) => {
    requestAnimationFrame(() => document.getElementById(tabId(key))?.focus())
  }
  return (
    <div className={cx('flex min-w-0 flex-col gap-3', vertical && 'md:flex-row')}>
      <div className={cx('flex min-w-0 items-center gap-1', vertical && 'md:flex-col md:items-stretch')}>
        <div
          className={cx(
            'yd-tablist min-w-0 flex-1',
            variant === 'segment' && 'yd-segmented',
            vertical && 'md:flex-col md:border-b-0',
          )}
          role="tablist"
          aria-label={ariaLabel || t('tabs.label')}
          aria-orientation={orientation}
        >
          {items.map((item) => (
            <div
              key={item.key}
              id={tabId(item.key)}
              className={cx('yd-tab', vertical && 'md:justify-start')}
              role="tab"
              data-variant={variant === 'segment' ? 'segment' : undefined}
              aria-selected={current === item.key}
              aria-controls={panel && current === item.key ? panelId(item.key) : undefined}
              aria-disabled={item.disabled || undefined}
              tabIndex={tabbableKey === item.key ? 0 : -1}
              onClick={() => {
                if (!item.disabled) commit(item.key)
              }}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return
                if (event.key === 'Home' || event.key === 'End') {
                  event.preventDefault()
                  const enabled = items.filter((entry) => !entry.disabled)
                  const next = event.key === 'Home' ? enabled[0] : enabled.at(-1)
                  if (next) {
                    commit(next.key)
                    focusTab(next.key)
                  }
                  return
                }
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
                  event.preventDefault()
                  if (!item.disabled) commit(item.key)
                  return
                }
                if (event.key === 'Delete' && closable) {
                  event.preventDefault()
                  onClose?.(item.key)
                  return
                }
                const horizontalKey =
                  event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                const verticalKey =
                  event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
                const direction = vertical ? verticalKey : horizontalKey
                if (direction === 0) return
                event.preventDefault()
                const enabled = items.filter((entry) => !entry.disabled)
                const index = enabled.findIndex((entry) => entry.key === current)
                const next = enabled[(index + direction + enabled.length) % enabled.length]
                if (next) {
                  commit(next.key)
                  focusTab(next.key)
                }
              }}
            >
              {item.icon && <YdIcon name={item.icon} size={15} decorative />}
              <span className="truncate">{item.label}</span>
              {item.badge !== undefined && <span className="yd-badge" data-tone="primary" data-variant="soft">{item.badge}</span>}
              {closable && (
                <button
                  type="button"
                  className="ml-1 rounded-sm p-0.5 text-subtle"
                  aria-label={t('tabs.close')}
                  onClick={(event) => {
                    event.stopPropagation()
                    onClose?.(item.key)
                  }}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <YdIcon name="x" size={12} decorative />
                </button>
              )}
            </div>
          ))}
        </div>
        {addable && (
          <button
            type="button"
            className="yd-page-btn shrink-0"
            aria-label={addLabel || t('common.open')}
            onClick={() => onAdd?.()}
          >
            <YdIcon name="plus" size={15} decorative />
          </button>
        )}
      </div>
      {panel && current && (
        <div id={panelId(current)} role="tabpanel" aria-labelledby={tabId(current)} tabIndex={0}>
          {children}
        </div>
      )}
    </div>
  )
}

export interface YdVirtualListActiveItem<T> {
  /** Flat index in the caller-provided items array. | 调用方 items 数组中的下标。 */
  index: number
  /** Stable DOM id of the mounted row. | 已挂载行元素的稳定 DOM ID。 */
  id: string
  /** Item value at the index. | 该下标对应的数据项。 */
  item: T
}

export interface YdVirtualListProps<T> {
  items: T[]
  itemHeight?: number
  height?: string | number
  overscan?: number
  renderItem: (item: T, index: number) => ReactNode
  empty?: ReactNode
  ariaLabel?: string
  role?: string
  itemRole?: string
  isItemSelected?: (item: T, index: number) => boolean
  itemId?: (item: T, index: number) => string
  /** Stable row key; defaults to the flat index. | 稳定行 key；默认使用索引。 */
  itemKey?: (item: T, index: number) => string | number
  activeIndex?: number
  /**
   * Called with the active row id after mount and whenever it changes.
   * 在挂载后及活动行 ID 变化时回调，供外部组合框绑定 aria-activedescendant。
   */
  onActiveChange?: (active: YdVirtualListActiveItem<T> | null) => void
  /** Native scroll notification, fired after the virtual window updates. | 虚拟窗口更新后发送原生滚动通知。 */
  onScroll?: (event: UIEvent<HTMLElement>) => void
}

export interface YdVirtualListHandle {
  scrollToIndex: (index: number, align?: 'start' | 'center' | 'end' | 'auto') => void
  scrollToBottom: () => void
  scrollTop: (value: number) => void
  getItemId: (index: number) => string | undefined
  getActiveDescendantId: () => string | undefined
}

const ACTIVE_DESCENDANT_ROLES = new Set([
  'combobox',
  'grid',
  'listbox',
  'menu',
  'menubar',
  'radiogroup',
  'tablist',
  'tree',
  'treegrid',
])

function YdVirtualListInner<T>(
  {
    items,
    itemHeight = 40,
    height = '20rem',
    overscan = 6,
    renderItem,
    empty,
    ariaLabel,
    role = 'list',
    itemRole,
    isItemSelected,
    itemId,
    itemKey,
    activeIndex,
    onActiveChange,
    onScroll: onScrollProp,
  }: YdVirtualListProps<T>,
  ref: Ref<YdVirtualListHandle>,
) {
  const autoId = useId()
  const {
    containerRef,
    items: virtualItems,
    totalSize,
    onScroll,
    scrollToIndex,
  } = useVirtualizer({
    count: items.length,
    estimateSize: itemHeight,
    overscan,
    getKey: itemKey ? (index) => itemKey(items[index], index) : undefined,
  })
  const heightValue = typeof height === 'number' ? `${height}px` : height
  useYdDomStyle(containerRef, { height: heightValue })
  const resolvedItemRole =
    itemRole ??
    (role === 'listbox' ? 'option' : role === 'menu' ? 'menuitem' : role === 'tree' ? 'treeitem' : 'listitem')
  const rowId = (item: T, index: number): string =>
    itemId?.(item, index) ?? `${autoId}-item-${index}`
  const visibleItems = virtualItems.filter((item) => item.index < items.length)
  // Keep the active row mounted so aria-activedescendant never points at a missing node.
  // 保持活动行挂载，避免 aria-activedescendant 指向不存在的节点。
  if (
    activeIndex !== undefined &&
    activeIndex >= 0 &&
    activeIndex < items.length &&
    !visibleItems.some((item) => item.index === activeIndex)
  ) {
    const start = activeIndex * itemHeight
    visibleItems.push({
      index: activeIndex,
      key: activeIndex,
      start,
      size: itemHeight,
      end: start + itemHeight,
    })
    visibleItems.sort((left, right) => left.index - right.index)
  }
  const activeItem: YdVirtualListActiveItem<T> | null =
    activeIndex !== undefined && activeIndex >= 0 && activeIndex < items.length
      ? { index: activeIndex, id: rowId(items[activeIndex], activeIndex), item: items[activeIndex] }
      : null
  const activeDescendantId = activeItem?.id
  const containerActiveDescendantId = ACTIVE_DESCENDANT_ROLES.has(role)
    ? activeDescendantId
    : undefined
  // Deliver the active id through a callback so an external combobox can own aria-activedescendant.
  // 通过回调交付活动行 ID，供外部组合框自行维护 aria-activedescendant。
  const activeChangeRef = useRef(onActiveChange)
  useEffect(() => {
    activeChangeRef.current = onActiveChange
  }, [onActiveChange])
  const hasActiveChange = onActiveChange !== undefined
  useEffect(() => {
    activeChangeRef.current?.(activeItem)
  }, [activeIndex, activeDescendantId, hasActiveChange])
  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex,
      scrollToBottom: () => {
        const element = containerRef.current
        if (element) element.scrollTop = element.scrollHeight
      },
      scrollTop: (value: number) => {
        if (containerRef.current) containerRef.current.scrollTop = value
      },
      getItemId: (index: number) =>
        index >= 0 && index < items.length ? rowId(items[index], index) : undefined,
      getActiveDescendantId: () => activeDescendantId,
    }),
    [scrollToIndex, containerRef, items, activeDescendantId, autoId, itemId],
  )
  return (
    <div
      ref={containerRef}
      className="relative overflow-y-auto overscroll-contain"
      role={role}
      aria-label={ariaLabel}
      aria-activedescendant={containerActiveDescendantId}
      onScroll={(event) => {
        onScroll(event)
        onScrollProp?.(event)
      }}
    >
      {items.length === 0 ? (
        <div className="grid h-full place-items-center">{empty}</div>
      ) : (
        <div
          className="relative w-full"
          ref={(node) => applyYdStyle(node, { height: `${totalSize}px` })}
        >
          {visibleItems.map((item) => (
            <div
              key={item.key}
              id={rowId(items[item.index], item.index)}
              className="absolute inset-x-0 top-0"
              ref={(node) =>
                applyYdStyle(node, {
                  transform: `translateY(${item.start}px)`,
                  height: `${item.size}px`,
                })
              }
              role={resolvedItemRole}
              aria-setsize={resolvedItemRole === 'listitem' ? undefined : items.length}
              aria-posinset={resolvedItemRole === 'listitem' ? undefined : item.index + 1}
              aria-selected={
                resolvedItemRole === 'option'
                  ? Boolean(isItemSelected?.(items[item.index], item.index))
                  : undefined
              }
            >
              {renderItem(items[item.index], item.index)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export const YdVirtualList = forwardRef(YdVirtualListInner) as <T>(
  props: YdVirtualListProps<T> & { ref?: Ref<YdVirtualListHandle> },
) => ReactElement | null

type Row = Record<string, unknown>

export interface YdTableProps {
  columns: YdTableColumn<Row>[]
  rows: Row[]
  rowKey?: string | ((row: Row, index: number) => string | number)
  loading?: boolean
  error?: string
  empty?: ReactNode
  selectable?: boolean
  selected?: string[]
  onSelectedChange?: (selected: string[]) => void
  sortKey?: string
  sortDirection?: YdSortDirection
  onSortChange?: (sort: { key: string; direction: YdSortDirection }) => void
  onRowClick?: (row: Row, index: number) => void
  /** Accessible name for a clickable row; defaults to the localized row number. | 可点击行的可访问名称；默认使用本地化的行序号。 */
  rowLabel?: (row: Row, index: number) => string
  virtual?: boolean
  rowHeight?: number
  height?: string | number
  overscan?: number
  actions?: (row: Row, index: number) => ReactNode
  /** Override the actions column width, e.g. 'auto' or 120. | 覆盖操作列宽度，例如 'auto' 或 120。 */
  actionsWidth?: number | string
  caption?: string
}

export function YdTable({
  columns,
  rows,
  rowKey = 'id',
  loading = false,
  error = '',
  empty,
  selectable = false,
  selected = [],
  onSelectedChange,
  sortKey,
  sortDirection = 'asc',
  onSortChange,
  onRowClick,
  rowLabel,
  virtual = false,
  rowHeight = 40,
  height = '26rem',
  overscan = 6,
  actions,
  actionsWidth,
  caption,
}: YdTableProps) {
  const { t } = useYdI18n()
  const fallbackRowIds = useRef(new WeakMap<object, string>())
  const fallbackRowSequence = useRef(0)
  const rowId = (row: Row, index: number): string => {
    if (typeof rowKey === 'function') return String(rowKey(row, index))
    const explicit = row[rowKey as string]
    if (explicit !== undefined && explicit !== null) return String(explicit)
    if (row && typeof row === 'object') {
      let id = fallbackRowIds.current.get(row)
      if (!id) {
        fallbackRowSequence.current += 1
        id = `yd-row-auto-${fallbackRowSequence.current}`
        fallbackRowIds.current.set(row, id)
      }
      return id
    }
    return `yd-row-index-${index}`
  }
  const rowIds = useMemo(() => rows.map((row, index) => rowId(row, index)), [rows, rowKey])
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const rowKeyForIndex = useMemo(
    () => (index: number): string | number => rowIds[index] ?? index,
    [rowIds],
  )
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selectedSet.has(id))
  const someSelected = selected.length > 0 && !allSelected
  const showState = loading || Boolean(error) || rows.length === 0
  const virtualEnabled = virtual && !showState
  const { containerRef, items: virtualItems, totalSize, onScroll } = useVirtualizer({
    count: virtualEnabled ? rows.length : 0,
    estimateSize: rowHeight,
    overscan,
    getKey: rowKeyForIndex,
  })
  const displayRows = virtualEnabled
    ? virtualItems
        .filter((item) => item.index < rows.length)
        .map((item) => ({ row: rows[item.index], index: item.index, key: rowIds[item.index] ?? item.key }))
    : rows.map((row, index) => ({ row, index, key: rowIds[index] ?? index }))
  const topSpacer = virtualEnabled ? (virtualItems[0]?.start ?? 0) : 0
  const lastItem = virtualItems.at(-1)
  const bottomSpacer = virtualEnabled ? Math.max(0, totalSize - (lastItem?.end ?? 0)) : 0
  const columnCount = columns.length + (selectable ? 1 : 0) + (actions ? 1 : 0)
  const heightValue = typeof height === 'number' ? `${height}px` : height
  useYdDomStyle(containerRef, virtual ? { height: heightValue } : null)
  const actionsColumnStyle =
    actionsWidth === undefined
      ? undefined
      : { width: typeof actionsWidth === 'number' ? `${actionsWidth}px` : actionsWidth }
  const rowAccessibleName = (row: Row, index: number): string =>
    rowLabel?.(row, index) ?? `${t('table.row_number')} ${index + 1}`

  const toggleAll = (checked: boolean) => onSelectedChange?.(checked ? rowIds : [])
  const toggleRow = (id: string, checked: boolean) => {
    const next = new Set(selected)
    if (checked) next.add(id)
    else next.delete(id)
    onSelectedChange?.([...next])
  }
  const toggleSort = (key: string) => {
    const direction: YdSortDirection = sortKey === key && sortDirection === 'asc' ? 'desc' : 'asc'
    onSortChange?.({ key, direction })
  }
  const format = (row: Row, column: YdTableColumn<Row>, index: number) => {
    if (column.render) return column.render(row, row[column.key], index)
    const value = row[column.key]
    if (value === null || value === undefined || value === '') return t('common.empty_value')
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : (() => {
          try {
            return JSON.stringify(value)
          } catch {
            return t('common.empty_value')
          }
        })()
  }

  return (
    <div ref={containerRef} className="yd-table-wrap" onScroll={virtualEnabled ? onScroll : undefined}>
      <table className="yd-table" data-virtual={virtualEnabled ? 'true' : undefined} aria-rowcount={rows.length + 1} aria-busy={loading || undefined}>
        <caption className="sr-only">{caption || t('table.caption')}</caption>
        <thead>
          <tr aria-rowindex={1}>
            {selectable && (
              <th scope="col" className="w-11">
                <YdCheckbox checked={allSelected} indeterminate={someSelected} hideLabel label={t('table.select_all')} ariaLabel={t('table.select_all')} disabled={rows.length === 0} onChange={toggleAll} />
              </th>
            )}
            {columns.map((column) => (
              <th
              key={column.key}
              scope="col"
              className={column.align === 'center' ? 'text-center' : column.align === 'right' ? 'text-right' : 'text-left'}
              ref={(node) =>
                applyYdStyle(
                  node,
                  column.width
                    ? { width: typeof column.width === 'number' ? `${column.width}px` : column.width }
                    : null,
                )
              }
              aria-sort={column.sortable ? (sortKey === column.key ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
            >
                {column.sortable ? (
                  <button type="button" className="yd-table-sort" onClick={() => toggleSort(column.key)}>
                    {column.label}
                    <YdIcon name={sortKey === column.key ? (sortDirection === 'asc' ? 'arrow-up' : 'arrow-down') : 'arrow-up-down'} size={13} decorative />
                  </button>
                ) : (
                  column.label
                )}
              </th>
            ))}
            {actions && (
              <th
                scope="col"
                className="text-right"
                ref={(node) => applyYdStyle(node, actionsColumnStyle)}
              >
                {t('common.actions')}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 5 }, (_, index) => (
              <tr key={index}>
                {selectable && <td><YdSkeleton width={16} height={16} /></td>}
                {columns.map((column) => <td key={column.key}><YdSkeleton height={12} /></td>)}
                {actions && <td><YdSkeleton height={12} width={60} /></td>}
              </tr>
            ))
          ) : error ? (
            <tr><td colSpan={columnCount}><div className="py-6 text-center text-sm text-danger">{error}</div></td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={columnCount}>{empty ?? <div className="yd-empty" role="status"><p className="text-sm text-muted">{t('table.empty_title')}</p></div>}</td></tr>
          ) : (
            <>
              {virtualEnabled && topSpacer > 0 && (
                <tr aria-hidden="true">
                  <td
                    colSpan={columnCount}
                    ref={(node) =>
                      applyYdStyle(node, {
                        height: `${topSpacer}px`,
                        padding: '0',
                        border: '0',
                      })
                    }
                  />
                </tr>
              )}
              {displayRows.map(({ row, index, key }) => (
                <tr
                  key={key}
                  className={onRowClick ? 'cursor-pointer outline-none focus-visible:bg-surface-2' : undefined}
                  data-selected={selectedSet.has(rowIds[index]) || undefined}
                  ref={(node) =>
                    applyYdStyle(node, virtualEnabled ? { height: `${rowHeight}px` } : null)
                  }
                  tabIndex={onRowClick ? 0 : undefined}
                  aria-rowindex={index + 2}
                  aria-label={onRowClick ? rowAccessibleName(row, index) : undefined}
                  onClick={(event) => {
                    const target = event.target
                    if (target instanceof Element && target.closest('a, button, input, select, textarea, label, [role="button"]')) return
                    onRowClick?.(row, index)
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || !onRowClick) return
                    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
                      event.preventDefault()
                      onRowClick(row, index)
                    }
                  }}
                >
                  {selectable && (
                    <td onClick={(event) => event.stopPropagation()}>
                      <YdCheckbox checked={selectedSet.has(rowIds[index])} hideLabel label={t('table.select_row')} ariaLabel={t('table.select_row')} onChange={(checked) => toggleRow(rowIds[index], checked)} />
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.key} className={cx(column.align === 'center' ? 'text-center' : column.align === 'right' ? 'text-right' : 'text-left', column.mono && 'yd-numeric', column.ellipsis && 'truncate')}>
                      {format(row, column, index)}
                    </td>
                  ))}
                  {actions && <td className="text-right" ref={(node) => applyYdStyle(node, actionsColumnStyle)} onClick={(event) => event.stopPropagation()}>{actions(row, index)}</td>}
                </tr>
              ))}
              {virtualEnabled && bottomSpacer > 0 && (
                <tr aria-hidden="true">
                  <td
                    colSpan={columnCount}
                    ref={(node) =>
                      applyYdStyle(node, {
                        height: `${bottomSpacer}px`,
                        padding: '0',
                        border: '0',
                      })
                    }
                  />
                </tr>
              )}
            </>
          )}
        </tbody>
      </table>
    </div>
  )
}

export type YdVirtualTableProps = Omit<YdTableProps, 'virtual'>

/*
 * High-performance table entry: always virtualizes rows and forwards every table prop.
 * 高性能表格入口：始终虚拟化行，并透传全部表格属性。
 */
export function YdVirtualTable({
  height = '26rem',
  rowHeight = 40,
  ...props
}: YdVirtualTableProps) {
  return <YdTable {...props} virtual height={height} rowHeight={rowHeight} />
}