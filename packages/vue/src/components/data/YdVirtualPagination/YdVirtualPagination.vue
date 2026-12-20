<script setup lang="ts">
/*
 * Constant-DOM pagination for very large page counts. Only a sliding window plus first/last
 * and jump controls are rendered, so 1,000,000 pages cost the same as 10.
 * 面向超大页码的常量 DOM 分页。仅渲染滑动窗口、首尾页与跳页控件，百万页与十页开销相同。
 */
import { clampPage, getPageCount, getPageWindow } from '@yd-uikit/headless'
import { computed, ref, useId, watch } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdSize } from '../../../types'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdSelect from '../../forms/YdSelect/YdSelect.vue'

const props = withDefaults(
  defineProps<{
    total?: number
    pageCount?: number
    windowSize?: number
    pageSizes?: number[]
    showSizeChanger?: boolean
    disabled?: boolean
    size?: YdSize
    ariaLabel?: string
  }>(),
  {
    total: 0,
    pageCount: undefined,
    windowSize: 5,
    pageSizes: () => [20, 50, 100, 200],
    showSizeChanger: true,
    disabled: false,
    size: 'sm',
    ariaLabel: undefined,
  },
)

const page = defineModel<number>({ default: 1 })
const pageSize = defineModel<number>('pageSize', { default: 50 })
const emit = defineEmits<{ change: [page: number]; 'page-size-change': [size: number] }>()
const { t, locale } = useYdI18n()
const autoId = useId()
const jump = ref('')

const pageCount = computed(() =>
  props.pageCount !== undefined
    ? Math.max(0, props.pageCount)
    : getPageCount(props.total, pageSize.value),
)
const current = computed(() => clampPage(page.value, pageCount.value))
const windowPages = computed(() =>
  getPageWindow(current.value, pageCount.value, Math.max(3, props.windowSize)),
)
const windowStart = computed(() => windowPages.value[0] ?? 1)
const windowEnd = computed(() => windowPages.value.at(-1) ?? 1)
const showLeading = computed(() => windowStart.value > 1)
const showTrailing = computed(() => windowEnd.value < pageCount.value)
const range = computed(() => {
  if (!props.total) return ''
  const start = (current.value - 1) * pageSize.value + 1
  const end = Math.min(props.total, current.value * pageSize.value)
  return t('pagination.range', { start, end, total: props.total })
})
const sizeOptions = computed(() =>
  props.pageSizes.map((size) => ({ value: size, label: t('pagination.page_size', { size }) })),
)
// The first/last buttons show their target number, so the name must repeat it.
// 首尾页按钮直接显示目标页码，可访问名称必须重复该页码。
const pageLabelSeparator = computed(() => (locale.value.startsWith('zh') ? '，' : ', '))
const firstLabel = computed(() =>
  pageCount.value > 0
    ? `${t('pagination.first')}${pageLabelSeparator.value}1`
    : t('pagination.first'),
)
const lastLabel = computed(() =>
  pageCount.value > 0
    ? `${t('pagination.last')}${pageLabelSeparator.value}${pageCount.value}`
    : t('pagination.last'),
)

watch(
  // React to both a shrinking page count and a caller-driven page change. | 同时响应总页数收缩与调用方直接修改当前页。
  () => [pageCount.value, page.value] as const,
  ([count, current]) => {
    if (count > 0 && current > count) goTo(count)
  },
  { immediate: true },
)

function goTo(target: number): void {
  if (props.disabled) return
  const next = clampPage(target, pageCount.value)
  if (next === page.value) return
  page.value = next
  emit('change', next)
}

function submitJump(): void {
  const value = Number(jump.value)
  if (Number.isFinite(value) && value > 0) goTo(value)
  jump.value = ''
}

function onSizeChange(value: unknown): void {
  if (props.disabled) return
  const size = Number(Array.isArray(value) ? value[0] : value)
  if (!Number.isFinite(size) || size <= 0) return
  pageSize.value = size
  emit('page-size-change', size)
  goTo(1)
}
</script>

<template>
  <nav
    class="yd-pagination"
    :aria-label="ariaLabel || t('pagination.label')"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <span v-if="range" class="mr-1 text-xs text-subtle">{{ range }}</span>
    <button
      type="button"
      class="yd-page-btn"
      :aria-label="t('pagination.previous')"
      :disabled="disabled || current <= 1"
      @click="goTo(current - 1)"
    >
      <YdIcon name="chevron-left" :size="15" decorative />
    </button>
    <button
      v-if="showLeading"
      type="button"
      class="yd-page-btn"
      :aria-label="firstLabel"
      :disabled="disabled"
      @click="goTo(1)"
    >
      1
    </button>
    <span v-if="showLeading && windowStart > 2" class="yd-page-btn" data-ellipsis="true" aria-hidden="true">…</span>
    <button
      v-for="item in windowPages"
      :key="item"
      type="button"
      class="yd-page-btn"
      :aria-label="t('pagination.page', { page: item })"
      :aria-current="item === current ? 'page' : undefined"
      :disabled="disabled"
      @click="goTo(item)"
    >
      {{ item }}
    </button>
    <span v-if="showTrailing && windowEnd < pageCount - 1" class="yd-page-btn" data-ellipsis="true" aria-hidden="true">…</span>
    <button
      v-if="showTrailing"
      type="button"
      class="yd-page-btn"
      :aria-label="lastLabel"
      :disabled="disabled"
      @click="goTo(pageCount)"
    >
      {{ pageCount }}
    </button>
    <button
      type="button"
      class="yd-page-btn"
      :aria-label="t('pagination.next')"
      :disabled="disabled || current >= pageCount"
      @click="goTo(current + 1)"
    >
      <YdIcon name="chevron-right" :size="15" decorative />
    </button>

    <div v-if="showSizeChanger" class="ml-2 w-32">
      <YdSelect
        :model-value="pageSize"
        :options="sizeOptions"
        :size="size"
        :disabled="disabled"
        :clearable="false"
        :aria-label="t('pagination.items_per_page')"
        @update:model-value="onSizeChange"
      />
    </div>

    <form class="ml-2 flex items-center gap-1" @submit.prevent="submitJump">
      <label class="text-xs text-subtle" :for="`yd-vpage-${autoId}`">{{ t('pagination.goto') }}</label>
      <input
        :id="`yd-vpage-${autoId}`"
        v-model="jump"
        class="h-7 w-16 rounded-control border border-border-strong bg-surface px-2 text-center text-xs text-foreground outline-none"
        type="number"
        min="1"
        :max="pageCount"
        :placeholder="t('pagination.jump_placeholder')"
        :disabled="disabled"
      />
      <span class="text-xs text-subtle">/ {{ pageCount }}</span>
    </form>
  </nav>
</template>