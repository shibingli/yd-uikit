<script setup lang="ts" generic="T">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Fixed-height virtual list. Only visible rows plus overscan are mounted.
 * 固定行高虚拟列表，仅挂载可见行与缓冲行。
 */
import { computed, useId, watch } from 'vue'
import { useVirtualizer } from '../../../composables/useVirtualizer'

const props = withDefaults(
  defineProps<{
    items: T[]
    itemHeight?: number
    height?: string | number
    overscan?: number
    itemKey?: (item: T, index: number) => string | number
    ariaLabel?: string
    role?: string
    itemRole?: string
    isItemSelected?: (item: T, index: number) => boolean
    itemId?: (item: T, index: number) => string
    activeIndex?: number
  }>(),
  {
    itemHeight: 40,
    height: '20rem',
    overscan: 6,
    itemKey: undefined,
    ariaLabel: undefined,
    role: 'list',
    itemRole: undefined,
    isItemSelected: undefined,
    itemId: undefined,
    activeIndex: undefined,
  },
)

const emit = defineEmits<{ scroll: [event: Event] }>()
const toSize = (value: string | number): string =>
  typeof value === 'number' ? `${value}px` : value

const { containerRef, items: virtualItems, totalSize, onScroll, scrollToIndex, virtualizer } = useVirtualizer({
  count: () => props.items.length,
  estimateSize: props.itemHeight,
  overscan: props.overscan,
  getKey: (index) => props.itemKey?.(props.items[index], index) ?? index,
})
const empty = computed(() => props.items.length === 0)
const autoId = useId()
const resolvedItemRole = computed(() => {
  if (props.itemRole) return props.itemRole
  if (props.role === 'listbox') return 'option'
  if (props.role === 'menu') return 'menuitem'
  if (props.role === 'tree') return 'treeitem'
  return 'listitem'
})

function itemDomId(item: T, index: number): string {
  return props.itemId?.(item, index) ?? `${autoId}-item-${index}`
}

const activeDescendantId = computed(() => {
  const index = props.activeIndex
  if (index === undefined || index < 0 || index >= props.items.length) return undefined
  return itemDomId(props.items[index], index)
})
// aria-activedescendant is only valid on composite widgets, not role="list".
// aria-activedescendant 仅适用于复合控件，role="list" 不绑定。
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
const containerActiveDescendantId = computed(() =>
  ACTIVE_DESCENDANT_ROLES.has(props.role) ? activeDescendantId.value : undefined,
)

const virtualRows = computed(() => {
  const rows = virtualItems.value
    .filter((item) => item.index < props.items.length)
    .map((item) => ({
      item,
      key: props.itemKey?.(props.items[item.index], item.index) ?? item.index,
      value: props.items[item.index],
    }))
  const active = props.activeIndex
  // Keep the active row mounted so aria-activedescendant never points at a missing node.
  // 保持活动行挂载，避免 aria-activedescendant 指向不存在的节点。
  if (
    active !== undefined &&
    active >= 0 &&
    active < props.items.length &&
    !rows.some((row) => row.item.index === active)
  ) {
    const start = virtualizer.getOffsetForIndex(active)
    const size = virtualizer.getSizeForIndex(active)
    const key = props.itemKey?.(props.items[active], active) ?? active
    rows.push({
      item: { index: active, key, start, size, end: start + size },
      key,
      value: props.items[active],
    })
    rows.sort((left, right) => left.item.index - right.item.index)
  }
  return rows
})

watch(
  () => [props.itemHeight, props.overscan],
  () => virtualizer.setOptions({ estimateSize: props.itemHeight, overscan: props.overscan }),
)

function handleScroll(event: Event): void {
  onScroll(event)
  emit('scroll', event)
}

function scrollToBottom(): void {
  const element = containerRef.value
  if (!element) return
  element.scrollTop = element.scrollHeight
}

function scrollTop(value: number): void {
  if (containerRef.value) containerRef.value.scrollTop = value
}

function getItemId(index: number): string | undefined {
  if (index < 0 || index >= props.items.length) return undefined
  return itemDomId(props.items[index], index)
}

defineExpose({ scrollToIndex, scrollToBottom, scrollTop, getItemId, activeDescendantId })
</script>

<template>
  <div
    ref="containerRef"
    class="relative overflow-y-auto overscroll-contain"
    v-yd-style="{ height: toSize(height) }"
    :role="role"
    :aria-label="ariaLabel"
    :aria-activedescendant="containerActiveDescendantId"
    @scroll.passive="handleScroll"
  >
    <div v-if="empty" class="grid h-full place-items-center">
      <slot name="empty" />
    </div>
    <div v-else class="relative w-full" v-yd-style="{ height: `${totalSize}px` }">
      <div
        v-for="row in virtualRows"
        :key="row.key"
        class="absolute inset-x-0 top-0"
        v-yd-style="{ transform: `translateY(${row.item.start}px)`, height: `${row.item.size}px` }"
        :id="itemDomId(row.value, row.item.index)"
        :role="resolvedItemRole"
        :aria-setsize="items.length"
        :aria-posinset="row.item.index + 1"
        :aria-selected="resolvedItemRole === 'option' ? Boolean(props.isItemSelected?.(row.value, row.item.index)) : undefined"
      >
        <slot :item="row.value" :index="row.item.index" />
      </div>
    </div>
  </div>
</template>