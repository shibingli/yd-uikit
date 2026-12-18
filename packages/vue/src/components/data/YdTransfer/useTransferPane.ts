/*
 * Virtual window helpers for one YdTransfer pane.
 * YdTransfer 单侧栏的虚拟窗口辅助逻辑。
 */
import { computed, nextTick, watch, type Ref } from 'vue'
import { useVirtualizer } from '../../../composables/useVirtualizer'
import type { YdTransferItem } from '../../../types'

/** Fixed row height that fits a label plus an optional description. | 可容纳标签与可选描述的固定行高。 */
export const TRANSFER_ROW_HEIGHT = 52
/** Panes above this count switch to virtual rendering. | 超过该数量时侧栏切换为虚拟渲染。 */
export const TRANSFER_VIRTUAL_THRESHOLD = 200

/**
 * Keeps the visible window, scroll offset and spacer size in sync for a filtered pane.
 * 为过滤后的侧栏同步可见窗口、滚动偏移与占位高度。
 */
export function useTransferPane(items: () => YdTransferItem[], query: Ref<string>) {
  const pane = useVirtualizer({
    count: () => items().length,
    estimateSize: TRANSFER_ROW_HEIGHT,
    overscan: 6,
    getKey: (index) => items()[index]?.value ?? index,
  })

  const rows = computed(() =>
    pane.items.value
      .filter((virtual) => virtual.index < items().length)
      .map((virtual) => ({ item: items()[virtual.index], virtual })),
  )

  /** Returns to the first result after the query or filtered data changes. | 检索或过滤数据变化后回到首条结果。 */
  function resetScroll(): void {
    const element = pane.containerRef.value
    if (element) element.scrollTop = 0
    pane.virtualizer.setScrollOffset(0)
    pane.refresh()
  }

  /** Keeps scroll offset within the new content bounds after items move. | 条目移动后把滚动偏移限制在新内容范围内。 */
  function clampScroll(): void {
    const element = pane.containerRef.value
    if (!element) return
    const max = Math.max(0, pane.virtualizer.getTotalSize() - element.clientHeight)
    const next = Math.min(Math.max(0, element.scrollTop), max)
    if (element.scrollTop !== next) element.scrollTop = next
    pane.virtualizer.setScrollOffset(next)
    pane.refresh()
  }

  watch(query, resetScroll, { flush: 'post' })
  watch(
    () => items().length,
    () => {
      void nextTick(clampScroll)
    },
  )

  return { ...pane, rows, resetScroll, clampScroll }
}

export type TransferPane = ReturnType<typeof useTransferPane>