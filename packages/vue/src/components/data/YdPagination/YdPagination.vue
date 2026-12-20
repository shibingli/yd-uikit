<script setup lang="ts">
/*
 * Regular pagination with total, page-size and jump controls.
 * 常规分页，支持总数、每页条数与跳页。
 */
import { buildPaginationItems, clampPage, getPageCount } from '@yd-uikit/headless'
import { computed, ref, useId, watch } from 'vue'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdSelect from '../../forms/YdSelect/YdSelect.vue'

const props = withDefaults(
  defineProps<{
    total?: number
    pageCount?: number
    mode?: 'standard' | 'simple'
    siblingCount?: number
    boundaryCount?: number
    showTotal?: boolean
    showSizeChanger?: boolean
    pageSizes?: number[]
    showJump?: boolean
    showFirstLast?: boolean
    disabled?: boolean
    ariaLabel?: string
  }>(),
  {
    total: 0,
    pageCount: undefined,
    mode: 'standard',
    siblingCount: 1,
    boundaryCount: 1,
    showTotal: true,
    showSizeChanger: false,
    pageSizes: () => [10, 20, 50, 100],
    showJump: false,
    showFirstLast: false,
    disabled: false,
    ariaLabel: undefined,
  },
)

const page = defineModel<number>({ default: 1 })
const pageSize = defineModel<number>('pageSize', { default: 20 })
const emit = defineEmits<{
  change: [page: number]
  'page-size-change': [size: number]
}>()
const { t, locale } = useYdI18n()
const autoId = useId()
const jump = ref('')

const resolvedPageCount = computed(() =>
  props.pageCount !== undefined
    ? Math.max(0, props.pageCount)
    : getPageCount(props.total, pageSize.value),
)
const items = computed(() =>
  buildPaginationItems({
    page: page.value,
    pageCount: resolvedPageCount.value,
    siblingCount: props.siblingCount,
    boundaryCount: props.boundaryCount,
  }),
)
const currentPage = computed(() => clampPage(page.value, resolvedPageCount.value))
const range = computed(() => {
  if (!props.total) return ''
  const size = pageSize.value
  const start = (currentPage.value - 1) * size + 1
  const end = Math.min(props.total, currentPage.value * size)
  return t('pagination.range', { start, end, total: props.total })
})
const sizeOptions = computed(() =>
  props.pageSizes.map((size) => ({
    value: size,
    label: t('pagination.page_size', { size }),
  })),
)
const jumpEnabled = computed(
  () => resolvedPageCount.value > 7 && !props.disabled && props.mode === 'standard',
)
// First/last labels repeat the visible target page so the accessible name matches the content.
// 首/尾页标签重复可见目标页码，使可访问名称与内容一致。
const pageLabelSeparator = computed(() => (locale.value.startsWith('zh') ? '，' : ', '))
const firstLabel = computed(() =>
  resolvedPageCount.value > 0
    ? `${t('pagination.first')}${pageLabelSeparator.value}1`
    : t('pagination.first'),
)
const lastLabel = computed(() =>
  resolvedPageCount.value > 0
    ? `${t('pagination.last')}${pageLabelSeparator.value}${resolvedPageCount.value}`
    : t('pagination.last'),
)

watch(
  // React to both a shrinking page count and a caller-driven page change. | 同时响应总页数收缩与调用方直接修改当前页。
  () => [resolvedPageCount.value, page.value] as const,
  ([count, current]) => {
    if (count > 0 && current > count) goTo(count)
  },
  { immediate: true },
)

function goTo(target: number): void {
  if (props.disabled) return
  const next = clampPage(target, resolvedPageCount.value)
  if (next === page.value) return
  page.value = next
  emit('change', next)
}

function changePageSize(value: unknown): void {
  if (props.disabled) return
  const size = Number(Array.isArray(value) ? value[0] : value)
  if (!Number.isFinite(size) || size <= 0) return
  pageSize.value = size
  emit('page-size-change', size)
  goTo(1)
}

function submitJump(): void {
  const value = Number(jump.value)
  if (Number.isFinite(value) && value > 0) goTo(value)
  jump.value = ''
}
</script>

<template>
  <nav
    class="yd-pagination"
    :aria-label="ariaLabel || t('pagination.label')"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <span v-if="showTotal && range" class="mr-1 text-xs text-subtle">{{ range }}</span>
    <template v-if="mode === 'simple'">
      <button
        type="button"
        class="yd-page-btn"
        :aria-label="t('pagination.previous')"
        :disabled="disabled || currentPage <= 1"
        @click="goTo(currentPage - 1)"
      >
        <YdIcon name="chevron-left" :size="15" decorative />
      </button>
      <span class="yd-numeric px-2 text-xs text-muted" :aria-label="t('pagination.current', { page: currentPage, pageCount: resolvedPageCount })">
        {{ t('pagination.simple', { page: currentPage, pageCount: resolvedPageCount }) }}
      </span>
      <button
        type="button"
        class="yd-page-btn"
        :aria-label="t('pagination.next')"
        :disabled="disabled || currentPage >= resolvedPageCount"
        @click="goTo(currentPage + 1)"
      >
        <YdIcon name="chevron-right" :size="15" decorative />
      </button>
    </template>
    <template v-else>
      <button
        v-if="showFirstLast"
        type="button"
        class="yd-page-btn"
        :aria-label="firstLabel"
        :disabled="disabled || currentPage <= 1"
        @click="goTo(1)"
      >
        <YdIcon name="chevrons-left" :size="15" decorative />
      </button>
      <button
        type="button"
        class="yd-page-btn"
        :aria-label="t('pagination.previous')"
        :disabled="disabled || currentPage <= 1"
        @click="goTo(currentPage - 1)"
      >
        <YdIcon name="chevron-left" :size="15" decorative />
      </button>
      <template v-for="item in items" :key="item.key">
        <span v-if="item.type === 'ellipsis'" class="yd-page-btn" data-ellipsis="true" aria-hidden="true">…</span>
        <button
          v-else
          type="button"
          class="yd-page-btn"
          :aria-label="t('pagination.page', { page: item.page })"
          :aria-current="item.page === currentPage ? 'page' : undefined"
          :disabled="disabled"
          @click="goTo(item.page ?? 1)"
        >
          {{ item.page }}
        </button>
      </template>
      <button
        type="button"
        class="yd-page-btn"
        :aria-label="t('pagination.next')"
        :disabled="disabled || currentPage >= resolvedPageCount"
        @click="goTo(currentPage + 1)"
      >
        <YdIcon name="chevron-right" :size="15" decorative />
      </button>
      <button
        v-if="showFirstLast"
        type="button"
        class="yd-page-btn"
        :aria-label="lastLabel"
        :disabled="disabled || currentPage >= resolvedPageCount"
        @click="goTo(resolvedPageCount)"
      >
        <YdIcon name="chevrons-right" :size="15" decorative />
      </button>
    </template>

    <div v-if="showSizeChanger" class="ml-2 w-32">
      <YdSelect
        :model-value="pageSize"
        :options="sizeOptions"
        size="sm"
        :disabled="disabled"
        :aria-label="t('pagination.items_per_page')"
        :clearable="false"
        @update:model-value="changePageSize"
      />
    </div>

    <form v-if="showJump || jumpEnabled" class="ml-2 flex items-center gap-1" @submit.prevent="submitJump">
      <label class="text-xs text-subtle" :for="`yd-page-${autoId}-jump`">{{ t('pagination.goto') }}</label>
      <input
        :id="`yd-page-${autoId}-jump`"
        v-model="jump"
        class="h-7 w-14 rounded-control border border-border-strong bg-surface px-2 text-center text-xs text-foreground outline-none"
        type="number"
        min="1"
        :max="resolvedPageCount"
        :placeholder="t('pagination.jump_placeholder')"
        :disabled="disabled"
      />
      <span class="text-xs text-subtle">/ {{ resolvedPageCount }}</span>
    </form>
  </nav>
</template>