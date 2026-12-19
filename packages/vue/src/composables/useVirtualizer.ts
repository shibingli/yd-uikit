/*
 * Vue adapter around the headless virtualizer.
 * 无头虚拟滚动器的 Vue 适配。
 */
import {
  createVirtualizer,
  prefersReducedMotion,
  type VirtualItem,
  type VirtualizerOptions,
} from '@yd-uikit/headless'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from 'vue'

export interface UseVirtualizerOptions extends Omit<VirtualizerOptions, 'count'> {
  count: () => number
}

export function useVirtualizer(options: UseVirtualizerOptions): {
  containerRef: Ref<HTMLElement | null>
  virtualizer: ReturnType<typeof createVirtualizer>
  items: Ref<VirtualItem[]>
  totalSize: Ref<number>
  onScroll: (event: Event) => void
  scrollToIndex: (index: number, align?: 'start' | 'center' | 'end' | 'auto') => void
  measureItem: (index: number, element: Element | null) => void
  /** Clears measured rows after prepends or estimate changes. | 前插或估算变化后清除已测量行。 */
  resetMeasurements: () => void
  refresh: () => void
} {
  const containerRef = ref<HTMLElement | null>(null)
  const version = ref(0)
  const virtualizer = createVirtualizer({ ...options, count: options.count() })
  const items = shallowRef<VirtualItem[]>(virtualizer.getVirtualItems())
  // Reading version makes the computed re-evaluate after every virtualizer change.
  // 读取 version 让 computed 在虚拟器变化后重新求值。
  const totalSize = computed(() => {
    void version.value
    return virtualizer.getTotalSize()
  })
  let resizeObserver: ResizeObserver | null = null
  let unsubscribe: (() => void) | null = null

  function refresh(): void {
    version.value += 1
    items.value = virtualizer.getVirtualItems()
  }

  function viewportSize(element: HTMLElement): number {
    return virtualizer.horizontal ? element.clientWidth : element.clientHeight
  }

  function observeContainer(element: HTMLElement | null): void {
    resizeObserver?.disconnect()
    resizeObserver = null
    if (!element) return
    virtualizer.setViewportSize(viewportSize(element))
    resizeObserver = new ResizeObserver(() => {
      const current = containerRef.value
      if (current) virtualizer.setViewportSize(viewportSize(current))
    })
    resizeObserver.observe(element)
    refresh()
  }

  function onScroll(event: Event): void {
    const target = event.currentTarget
    if (!(target instanceof HTMLElement)) return
    virtualizer.setScrollOffset(
      virtualizer.horizontal ? target.scrollLeft : target.scrollTop,
    )
    refresh()
  }

  function scrollToIndex(index: number, align: 'start' | 'center' | 'end' | 'auto' = 'auto'): void {
    const el = containerRef.value
    if (!el) return
    const offset = virtualizer.getScrollOffsetForIndex(index, { align })
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    if (virtualizer.horizontal) el.scrollTo({ left: offset, behavior })
    else el.scrollTo({ top: offset, behavior })
  }

  function measureItem(index: number, element: Element | null): void {
    if (!element) return
    const size = virtualizer.horizontal
      ? element.getBoundingClientRect().width
      : element.getBoundingClientRect().height
    virtualizer.measureItem(index, size)
    refresh()
  }

  function resetMeasurements(): void {
    // Explicit path for callers that prepend rows or replace an estimate callback.
    // 为前插行或替换估算回调的调用方提供显式重置路径。
    virtualizer.resetMeasurements()
    refresh()
  }

  watch(
    () => options.count(),
    (count) => {
      virtualizer.setOptions({
        count,
        estimateSize: options.estimateSize,
        overscan: options.overscan,
        horizontal: options.horizontal,
        paddingStart: options.paddingStart,
        paddingEnd: options.paddingEnd,
        getKey: options.getKey,
        scrollMargin: options.scrollMargin,
      })
      refresh()
    },
  )

  watch(
    () => [
      options.estimateSize,
      options.overscan,
      options.horizontal,
      options.paddingStart,
      options.paddingEnd,
      options.getKey,
      options.scrollMargin,
    ],
    () => {
      virtualizer.setOptions({
        estimateSize: options.estimateSize,
        overscan: options.overscan,
        horizontal: options.horizontal,
        paddingStart: options.paddingStart,
        paddingEnd: options.paddingEnd,
        getKey: options.getKey,
        scrollMargin: options.scrollMargin,
      })
      refresh()
    },
  )

  // The scroll container can appear after an empty state; re-measure whenever it changes.
  // 空态后滚动容器才出现时也需要重新测量。
  watch(containerRef, (element) => observeContainer(element), {
    flush: 'post',
    immediate: true,
  })

  onMounted(() => {
    unsubscribe = virtualizer.subscribe(refresh)
    refresh()
  })

  onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    unsubscribe?.()
    virtualizer.destroy()
  })

  return {
    containerRef,
    virtualizer,
    items,
    totalSize,
    onScroll,
    scrollToIndex,
    measureItem,
    resetMeasurements,
    refresh,
  }
}