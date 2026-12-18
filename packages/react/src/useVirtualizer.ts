/*
 * React adapter for the headless virtualizer.
 * 无头虚拟滚动器的 React 适配。
 */
import { Virtualizer, type VirtualItem, type VirtualizerOptions } from '@yd-uikit/headless'
import { useCallback, useEffect, useRef, useState, type RefObject, type UIEvent } from 'react'

export interface UseVirtualizerOptions extends Omit<VirtualizerOptions, 'count'> {
  count: number
}

/*
 * State updates are skipped when the window is unchanged. This prevents an inline
 * estimate/getKey callback from causing a render loop.
 * 窗口未变化时跳过状态更新，避免内联 estimate/getKey 回调引发渲染循环。
 */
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

export function useVirtualizer(options: UseVirtualizerOptions): {
  containerRef: RefObject<HTMLDivElement | null>
  items: VirtualItem[]
  totalSize: number
  onScroll: (event: UIEvent<HTMLElement>) => void
  scrollToIndex: (index: number, align?: 'start' | 'center' | 'end' | 'auto') => void
} {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const virtualizerRef = useRef<Virtualizer | null>(null)
  if (!virtualizerRef.current) {
    virtualizerRef.current = new Virtualizer({
      count: options.count,
      estimateSize: options.estimateSize,
      overscan: options.overscan,
      horizontal: options.horizontal,
      getKey: options.getKey,
      paddingStart: options.paddingStart,
      paddingEnd: options.paddingEnd,
      scrollMargin: options.scrollMargin,
    })
  }
  const virtualizer = virtualizerRef.current
  const [items, setItems] = useState<VirtualItem[]>(() => virtualizer.getVirtualItems())
  const [totalSize, setTotalSize] = useState(() => virtualizer.getTotalSize())
  const refresh = useCallback(() => {
    const nextItems = virtualizer.getVirtualItems()
    const nextTotalSize = virtualizer.getTotalSize()
    setItems((current) => (sameItems(current, nextItems) ? current : nextItems))
    setTotalSize((current) => (current === nextTotalSize ? current : nextTotalSize))
  }, [virtualizer])

  useEffect(() => {
    virtualizer.setOptions({
      count: options.count,
      estimateSize: options.estimateSize,
      overscan: options.overscan,
      horizontal: options.horizontal,
      getKey: options.getKey,
      paddingStart: options.paddingStart,
      paddingEnd: options.paddingEnd,
      scrollMargin: options.scrollMargin,
    })
    refresh()
    return virtualizer.subscribe(refresh)
  }, [
    virtualizer,
    refresh,
    options.count,
    options.estimateSize,
    options.overscan,
    options.horizontal,
    options.paddingStart,
    options.paddingEnd,
    options.getKey,
    options.scrollMargin,
  ])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const update = () => {
      virtualizer.setViewportSize(virtualizer.horizontal ? element.clientWidth : element.clientHeight)
      refresh()
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [virtualizer, refresh, options.horizontal])

  const onScroll = (event: UIEvent<HTMLElement>) => {
    const element = event.currentTarget
    virtualizer.setScrollOffset(virtualizer.horizontal ? element.scrollLeft : element.scrollTop)
  }

  const scrollToIndex = (
    index: number,
    align: 'start' | 'center' | 'end' | 'auto' = 'auto',
  ) => {
    const element = containerRef.current
    if (!element) return
    const offset = virtualizer.getScrollOffsetForIndex(index, { align })
    if (virtualizer.horizontal) element.scrollTo({ left: offset, behavior: 'smooth' })
    else element.scrollTo({ top: offset, behavior: 'smooth' })
  }

  return { containerRef, items, totalSize, onScroll, scrollToIndex }
}