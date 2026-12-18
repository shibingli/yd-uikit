/*
 * Dependency-free virtualizer with a fixed-size fast path and measured variable-size path.
 * 无依赖虚拟滚动器，提供固定尺寸快速路径与实测可变尺寸路径。
 */

export interface VirtualItem {
  index: number
  key: string | number
  start: number
  size: number
  end: number
}

export interface VirtualizerOptions {
  count: number
  /** Fixed row height or a per-index estimate. | 固定行高或按索引估算。 */
  estimateSize: number | ((index: number) => number)
  overscan?: number
  horizontal?: boolean
  paddingStart?: number
  paddingEnd?: number
  getKey?: (index: number) => string | number
  scrollMargin?: number
}

export interface ScrollToIndexOptions {
  align?: 'start' | 'center' | 'end' | 'auto'
  behavior?: ScrollBehavior
}

type Listener = () => void

/**
 * Maintains scroll state and exposes only the visible range. Components own DOM scrolling.
 * 维护滚动状态并仅暴露可见范围；组件负责实际 DOM 滚动。
 */
export class Virtualizer {
  private readonly options: VirtualizerOptions
  private readonly fixedSize: boolean
  private sizes: number[] = []
  private starts: number[] | null = null
  private scrollOffsetValue = 0
  private viewportSizeValue = 0
  private listeners = new Set<Listener>()

  constructor(options: VirtualizerOptions) {
    this.options = options
    this.fixedSize = typeof options.estimateSize === 'number'
    if (!this.fixedSize) this.ensureSizes()
  }

  get horizontal(): boolean {
    return this.options.horizontal ?? false
  }

  get count(): number {
    return this.options.count
  }

  get scrollOffset(): number {
    return this.scrollOffsetValue
  }

  get viewportSize(): number {
    return this.viewportSizeValue
  }

  private estimate(index: number): number {
    const estimator = this.options.estimateSize
    if (typeof estimator === 'number') return estimator
    return Math.max(1, estimator(index))
  }

  private ensureSizes(): void {
    if (this.fixedSize) return
    const count = this.options.count
    if (this.sizes.length === count) return
    const next = new Array<number>(count)
    for (let index = 0; index < count; index += 1) {
      next[index] = this.sizes[index] ?? this.estimate(index)
    }
    this.sizes = next
    this.starts = null
  }

  private ensureStarts(): number[] {
    if (this.fixedSize) return []
    this.ensureSizes()
    if (this.starts) return this.starts
    const starts = new Array<number>(this.sizes.length)
    let offset = this.options.paddingStart ?? 0
    for (let index = 0; index < this.sizes.length; index += 1) {
      starts[index] = offset
      offset += this.sizes[index]
    }
    this.starts = starts
    return starts
  }

  /** Replaces count and estimates when the data changes. */
  setOptions(next: Partial<VirtualizerOptions>): void {
    const previousEstimate = this.options.estimateSize
    const previousPaddingStart = this.options.paddingStart ?? 0
    const previousFixed = typeof previousEstimate === 'number'
    Object.assign(this.options, next)
    const nextFixed = typeof this.options.estimateSize === 'number'
    // Preserve measured rows across append/prepend; only reset when the estimator changes.
    // 追加/前插时保留已测量行；仅在估算策略变化时重置。
    if (previousFixed !== nextFixed || (!nextFixed && this.options.estimateSize !== previousEstimate)) {
      this.sizes = []
      this.starts = null
    }
    if ((this.options.paddingStart ?? 0) !== previousPaddingStart) this.starts = null
    this.ensureSizes()
    this.emit()
  }

  setScrollOffset(offset: number): void {
    const next = Math.max(0, offset)
    if (next === this.scrollOffsetValue) return
    this.scrollOffsetValue = next
    this.emit()
  }

  setViewportSize(size: number): void {
    const next = Math.max(0, size)
    if (next === this.viewportSizeValue) return
    this.viewportSizeValue = next
    this.emit()
  }

  /** Measures a variable-size item after render. No-op for the fixed path. */
  measureItem(index: number, size: number): void {
    if (this.fixedSize) return
    const nextSize = Math.max(1, size)
    this.ensureSizes()
    if (this.sizes[index] === nextSize) return
    this.sizes[index] = nextSize
    this.starts = null
    this.emit()
  }

  getTotalSize(): number {
    const padding = (this.options.paddingStart ?? 0) + (this.options.paddingEnd ?? 0)
    if (this.fixedSize) return this.options.count * (this.options.estimateSize as number) + padding
    const starts = this.ensureStarts()
    const last = starts.length - 1
    return (last >= 0 ? starts[last] + this.sizes[last] : 0) + (this.options.paddingEnd ?? 0)
  }

  getOffsetForIndex(index: number): number {
    if (index <= 0) return 0
    if (this.fixedSize) return index * (this.options.estimateSize as number)
    const starts = this.ensureStarts()
    return starts[Math.min(index, starts.length - 1)] ?? 0
  }

  getSizeForIndex(index: number): number {
    if (this.fixedSize) return this.options.estimateSize as number
    this.ensureSizes()
    return this.sizes[index] ?? this.estimate(index)
  }

  private findStartIndex(offset: number): number {
    if (this.fixedSize) {
      const size = this.options.estimateSize as number
      return Math.max(0, Math.min(this.options.count - 1, Math.floor(offset / size)))
    }
    const starts = this.ensureStarts()
    let low = 0
    let high = starts.length - 1
    let result = 0
    while (low <= high) {
      const mid = (low + high) >> 1
      if (starts[mid] <= offset) {
        result = mid
        low = mid + 1
      } else {
        high = mid - 1
      }
    }
    return result
  }

  getVirtualItems(): VirtualItem[] {
    if (this.options.count === 0) return []
    const paddingStart = this.options.paddingStart ?? 0
    const overscan = this.options.overscan ?? 4
    const scroll = Math.max(0, this.scrollOffsetValue - paddingStart)
    const viewport = this.viewportSizeValue || 1
    const startIndex = this.findStartIndex(scroll)
    const items: VirtualItem[] = []
    let index = Math.max(0, startIndex - overscan)
    let start = this.getOffsetForIndex(index)
    const endLimit = scroll + viewport
    while (index < this.options.count && start <= endLimit) {
      const size = this.getSizeForIndex(index)
      items.push({
        index,
        key: this.options.getKey?.(index) ?? index,
        start,
        size,
        end: start + size,
      })
      start += size
      index += 1
    }
    // Render a small tail overscan so fast scrolling never exposes blank rows.
    // 渲染少量尾部缓冲，避免快速滚动时出现空白行。
    let remaining = overscan
    while (index < this.options.count && remaining > 0) {
      const size = this.getSizeForIndex(index)
      items.push({
        index,
        key: this.options.getKey?.(index) ?? index,
        start,
        size,
        end: start + size,
      })
      start += size
      index += 1
      remaining -= 1
    }
    return items
  }

  /** Returns the scroll offset that brings an index into view. */
  getScrollOffsetForIndex(index: number, options: ScrollToIndexOptions = {}): number {
    const align = options.align ?? 'auto'
    const paddingStart = this.options.paddingStart ?? 0
    const itemStart = this.getOffsetForIndex(index) + paddingStart
    const itemEnd = itemStart + this.getSizeForIndex(index)
    const viewStart = this.scrollOffsetValue
    const viewEnd = viewStart + this.viewportSizeValue
    if (align === 'start') return itemStart
    if (align === 'end') return itemEnd - this.viewportSizeValue
    if (align === 'center') return itemStart - (this.viewportSizeValue - (itemEnd - itemStart)) / 2
    if (itemStart < viewStart) return itemStart
    if (itemEnd > viewEnd) return itemEnd - this.viewportSizeValue
    return this.scrollOffsetValue
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  destroy(): void {
    this.listeners.clear()
  }
}

export function createVirtualizer(options: VirtualizerOptions): Virtualizer {
  return new Virtualizer(options)
}