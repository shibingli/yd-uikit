/*
 * React adapter for the headless virtualizer.
 * 无头虚拟滚动器的 React 适配。
 */
import {
  Virtualizer,
  prefersReducedMotion,
  type VirtualItem,
  type VirtualizerOptions,
} from '@yd-uikit/headless'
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

interface AppliedOptions {
  count: number
  estimateKind: 'fixed' | 'measured'
  estimate: number
  overscan: number | undefined
  horizontal: boolean | undefined
  paddingStart: number | undefined
  paddingEnd: number | undefined
  scrollMargin: number | undefined
}

function appliedOptions(options: UseVirtualizerOptions): AppliedOptions {
  const fixed = typeof options.estimateSize === 'number'
  return {
    count: options.count,
    estimateKind: fixed ? 'fixed' : 'measured',
    estimate: fixed ? (options.estimateSize as number) : 0,
    overscan: options.overscan,
    horizontal: options.horizontal,
    paddingStart: options.paddingStart,
    paddingEnd: options.paddingEnd,
    scrollMargin: options.scrollMargin,
  }
}

export function useVirtualizer(options: UseVirtualizerOptions): {
  containerRef: RefObject<HTMLDivElement | null>
  items: VirtualItem[]
  totalSize: number
  onScroll: (event: UIEvent<HTMLElement>) => void
  scrollToIndex: (index: number, align?: 'start' | 'center' | 'end' | 'auto') => void
  /** Clears measured rows after prepends or estimate changes. | 前插或估算变化后清除已测量行。 */
  resetMeasurements: () => void
} {
  const containerRef = useRef<HTMLDivElement | null>(null)
  // Latest options for stable adapters; inline callbacks must not reset measurements.
  // 保存最新配置供稳定适配器读取；内联回调不应重置已测量尺寸。
  const optionsRef = useRef(options)
  optionsRef.current = options
  const stableEstimate = useRef((index: number) => {
    const estimate = optionsRef.current.estimateSize
    return typeof estimate === 'number' ? estimate : estimate(index)
  }).current
  const stableGetKey = useRef(
    (index: number) => optionsRef.current.getKey?.(index) ?? index,
  ).current
  const virtualizerRef = useRef<Virtualizer | null>(null)
  if (!virtualizerRef.current) {
    virtualizerRef.current = new Virtualizer({
      count: options.count,
      estimateSize:
        typeof options.estimateSize === 'number' ? options.estimateSize : stableEstimate,
      overscan: options.overscan,
      horizontal: options.horizontal,
      getKey: stableGetKey,
      paddingStart: options.paddingStart,
      paddingEnd: options.paddingEnd,
      scrollMargin: options.scrollMargin,
    })
  }
  const virtualizer = virtualizerRef.current
  const appliedRef = useRef<AppliedOptions>(appliedOptions(options))
  const [items, setItems] = useState<VirtualItem[]>(() => virtualizer.getVirtualItems())
  const [totalSize, setTotalSize] = useState(() => virtualizer.getTotalSize())
  const refresh = useCallback(() => {
    const nextItems = virtualizer.getVirtualItems()
    const nextTotalSize = virtualizer.getTotalSize()
    setItems((current) => (sameItems(current, nextItems) ? current : nextItems))
    setTotalSize((current) => (current === nextTotalSize ? current : nextTotalSize))
  }, [virtualizer])
  const estimateKind = typeof options.estimateSize === 'number' ? 'fixed' : 'measured'
  const fixedEstimate = typeof options.estimateSize === 'number' ? options.estimateSize : 0

  useEffect(() => {
    const current = optionsRef.current
    const next = appliedOptions(current)
    const applied = appliedRef.current
    const patch: Partial<VirtualizerOptions> = {}
    let changed = false
    if (next.count !== applied.count) {
      patch.count = current.count
      changed = true
    }
    // Only a changed estimate value/type resets the virtualizer; inline function identities do not.
    // 仅在估算值/类型变化时重置虚拟器；内联函数引用变化不会触发重置。
    if (
      next.estimateKind !== applied.estimateKind ||
      (next.estimateKind === 'fixed' && next.estimate !== applied.estimate)
    ) {
      patch.estimateSize =
        next.estimateKind === 'fixed' ? next.estimate : stableEstimate
      changed = true
    }
    if (next.overscan !== applied.overscan) {
      patch.overscan = current.overscan
      changed = true
    }
    if (next.horizontal !== applied.horizontal) {
      patch.horizontal = current.horizontal
      changed = true
    }
    if (next.paddingStart !== applied.paddingStart) {
      patch.paddingStart = current.paddingStart
      changed = true
    }
    if (next.paddingEnd !== applied.paddingEnd) {
      patch.paddingEnd = current.paddingEnd
      changed = true
    }
    if (next.scrollMargin !== applied.scrollMargin) {
      patch.scrollMargin = current.scrollMargin
      changed = true
    }
    appliedRef.current = next
    if (changed) virtualizer.setOptions(patch)
    refresh()
    return virtualizer.subscribe(refresh)
  }, [
    virtualizer,
    refresh,
    options.count,
    estimateKind,
    fixedEstimate,
    options.overscan,
    options.horizontal,
    options.paddingStart,
    options.paddingEnd,
    options.scrollMargin,
    stableEstimate,
  ])

  const resetMeasurements = useCallback(() => {
    // Explicit path after prepends or when a callback's output changes without a new reference.
    // 前插后或回调行为变化但引用未变时，提供显式重置路径。
    virtualizer.resetMeasurements()
    refresh()
  }, [virtualizer, refresh])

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
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    if (virtualizer.horizontal) element.scrollTo({ left: offset, behavior })
    else element.scrollTo({ top: offset, behavior })
  }

  return { containerRef, items, totalSize, onScroll, scrollToIndex, resetMeasurements }
}