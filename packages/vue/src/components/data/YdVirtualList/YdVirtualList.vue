<script setup lang="ts" generic="T">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Fixed-height virtual list. Only visible rows plus overscan are mounted.
 * 固定行高虚拟列表，仅挂载可见行与缓冲行。
 */
import { computed, watch } from 'vue'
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
const resolvedItemRole = computed(() => {
  if (props.itemRole) return props.itemRole
  if (props.role === 'listbox') return 'option'
  if (props.role === 'menu') return 'menuitem'
  if (props.role === 'tree') return 'treeitem'
  return 'listitem'
})
const virtualRows = computed(() =>
  virtualItems.value
    .filter((item) => item.index < props.items.length)
    .map((item) => ({
      item,
      key: props.itemKey?.(props.items[item.index], item.index) ?? item.index,
      value: props.items[item.index],
    })),
)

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

defineExpose({ scrollToIndex, scrollToBottom, scrollTop: (value: number) => {
  if (containerRef.value) containerRef.value.scrollTop = value
} })
</script>

<template>
  <div
    ref="containerRef"
    class="relative overflow-y-auto overscroll-contain"
    v-yd-style="{ height: toSize(height) }"
    :role="role"
    :aria-label="ariaLabel"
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