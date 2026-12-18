/*
 * Fixed-row virtual window for YdSelect option lists.
 * YdSelect 选项列表的固定行高虚拟窗口。
 *
 * Every row in a virtual list shares the same height, so absolutely positioned
 * rows can never overlap. The active row is always included in the rendered
 * window even when it is outside the viewport, which keeps
 * aria-activedescendant pointing at a node that exists in the DOM.
 * 虚拟列表中的每一行高度一致，绝对定位行不会重叠。即使当前活动行在视口外，
 * 也会始终纳入渲染窗口，保证 aria-activedescendant 指向真实存在的节点。
 */
import { Virtualizer, type ScrollToIndexOptions, type VirtualItem } from '@yd-uikit/headless'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
} from 'react'

/** Lists at or above this size switch to windowed rendering. | 达到该数量的列表启用窗口化渲染。 */
export const SELECT_VIRTUAL_THRESHOLD = 200
/** Vertical gap between rows, matching `.yd-select-options` gap. | 行间距，与 `.yd-select-options` 的 gap 一致。 */
export const SELECT_VIRTUAL_ROW_GAP = 2
/** Height for a single-line option row. | 单行选项行高。 */
export const SELECT_VIRTUAL_SINGLE_ROW_HEIGHT = 32
/** Height for a row with a description line. | 含描述行选项的行高。 */
export const SELECT_VIRTUAL_DESCRIPTION_ROW_HEIGHT = 48
/** Height for touch pointers, matching `--yd-touch-target`. | 触控指针下的行高，与 `--yd-touch-target` 一致。 */
export const SELECT_VIRTUAL_TOUCH_ROW_HEIGHT = 44
/** Vertical list inset, matching `.yd-select-options` padding. | 列表上下内边距，与 `.yd-select-options` 一致。 */
export const SELECT_VIRTUAL_LIST_PADDING = 6

const OVERSCAN = 6

/*
 * Layout effects avoid a blank first frame when the popover opens, but are
 * skipped during server rendering.
 * 布局副作用可避免弹层打开首帧空白，但在服务端渲染时跳过。
 */
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function sameItems(left: VirtualItem[], right: VirtualItem[]): boolean {
  if (left === right) return true
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]
    const b = right[index]
    if (
      a.index !== b.index ||
      a.key !== b.key ||
      a.start !== b.start ||
      a.size !== b.size ||
      a.end !== b.end
    ) {
      return false
    }
  }
  return true
}

export interface UseSelectVirtualizerOptions {
  count: number
  /** Uniform row height in pixels. | 统一行高（像素）。 */
  rowHeight: number
  activeIndex?: number
  /** Only measure and window while the popover is open. | 仅在弹层打开时测量并窗口化。 */
  open: boolean
}

export interface UseSelectVirtualizerResult {
  containerRef: RefObject<HTMLDivElement | null>
  items: VirtualItem[]
  totalSize: number
  onScroll: (event: UIEvent<HTMLElement>) => void
  scrollToIndex: (index: number, align?: ScrollToIndexOptions['align']) => void
}

/*
 * Virtual rows override the stylesheet's coarse-pointer min-height, so the row
 * height must follow the pointer type to keep 44px touch targets.
 * 虚拟行会覆盖样式表的粗指针最小高度，因此行高必须跟随指针类型以保持 44px 触控目标。
 */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(pointer: coarse)')
    const update = () => setCoarse(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return coarse
}

export function useSelectVirtualizer({
  count,
  rowHeight,
  activeIndex = -1,
  open,
}: UseSelectVirtualizerOptions): UseSelectVirtualizerResult {
  const stride = Math.max(1, Math.ceil(rowHeight)) + SELECT_VIRTUAL_ROW_GAP
  const containerRef = useRef<HTMLDivElement | null>(null)
  const virtualizerRef = useRef<Virtualizer | null>(null)
  if (!virtualizerRef.current) {
    virtualizerRef.current = new Virtualizer({
      count: 0,
      estimateSize: stride,
      overscan: OVERSCAN,
      paddingStart: SELECT_VIRTUAL_LIST_PADDING,
      paddingEnd: SELECT_VIRTUAL_LIST_PADDING,
      getKey: (index) => index,
    })
  }
  const virtualizer = virtualizerRef.current

  /*
   * Keep the active row in the window regardless of scroll position so the
   * combobox's aria-activedescendant always resolves to an option node.
   * 无论滚动位置如何都保留活动行，确保组合框的 aria-activedescendant 始终可解析。
   */
  const buildItems = useCallback(() => {
    if (!open || count <= 0) return []
    return virtualizer.getVirtualItems()
  }, [count, open, virtualizer])

  const [items, setItems] = useState<VirtualItem[]>([])
  const [totalSize, setTotalSize] = useState(0)
  const refresh = useCallback(() => {
    const nextItems = buildItems()
    const nextTotalSize = open ? virtualizer.getTotalSize() : 0
    setItems((current) => (sameItems(current, nextItems) ? current : nextItems))
    setTotalSize((current) => (current === nextTotalSize ? current : nextTotalSize))
  }, [buildItems, open, virtualizer])

  /*
   * Merging during render keeps the active option mounted in the same commit
   * as the keyboard event, without an extra state update per key press.
   * 在渲染期合并活动行，使键盘事件当次提交即包含该选项，避免每次按键多一次状态更新。
   */
  const visibleItems = useMemo(() => {
    if (!open || count <= 0 || activeIndex < 0 || activeIndex >= count) return items
    if (items.some((item) => item.index === activeIndex)) return items
    const start = virtualizer.getOffsetForIndex(activeIndex)
    const size = virtualizer.getSizeForIndex(activeIndex)
    const activeItem: VirtualItem = {
      index: activeIndex,
      key: activeIndex,
      start,
      size,
      end: start + size,
    }
    const next = [...items]
    const insertAt = next.findIndex((item) => item.index > activeIndex)
    next.splice(insertAt < 0 ? next.length : insertAt, 0, activeItem)
    return next
  }, [activeIndex, count, items, open, virtualizer])

  useIsomorphicLayoutEffect(() => {
    virtualizer.setOptions({
      count: open ? Math.max(0, Math.floor(count)) : 0,
      estimateSize: stride,
      overscan: OVERSCAN,
      paddingStart: SELECT_VIRTUAL_LIST_PADDING,
      paddingEnd: SELECT_VIRTUAL_LIST_PADDING,
    })
    refresh()
    return virtualizer.subscribe(refresh)
  }, [virtualizer, stride, count, open, refresh])

  useIsomorphicLayoutEffect(() => {
    if (!open) return
    const element = containerRef.current
    if (!element) return
    const update = () => {
      virtualizer.setScrollOffset(element.scrollTop)
      virtualizer.setViewportSize(element.clientHeight)
      refresh()
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [virtualizer, open, refresh])

  const onScroll = (event: UIEvent<HTMLElement>) => {
    virtualizer.setScrollOffset(event.currentTarget.scrollTop)
  }

  /*
   * Scroll immediately instead of smoothly: keyboard repeat can move the active
   * row many times per second and ARIA must resolve within the same frame.
   * 立即滚动而非平滑滚动：按键连发时活动行每秒移动多次，ARIA 必须在同一帧内生效。
   */
  const scrollToIndex = useCallback(
    (index: number, align: ScrollToIndexOptions['align'] = 'auto') => {
      const element = containerRef.current
      if (!element || index < 0) return
      const offset = virtualizer.getScrollOffsetForIndex(index, { align })
      element.scrollTop = Math.max(0, offset)
      virtualizer.setScrollOffset(element.scrollTop)
    },
    [virtualizer],
  )

  return { containerRef, items: visibleItems, totalSize, onScroll, scrollToIndex }
}
