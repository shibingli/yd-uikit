<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Data table with sorting, selection, states and an optional virtualized row mode.
 * 支持排序、选择、状态以及可选虚拟行模式的数据表格。
 */
import { computed, useSlots, watch } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdSortDirection, YdTableColumn } from '../../../types'
import { useVirtualizer } from '../../../composables/useVirtualizer'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdCheckbox from '../../primitives/YdCheckbox/YdCheckbox.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'

type Row = Record<string, unknown>

const props = withDefaults(
  defineProps<{
    columns: YdTableColumn<Row>[]
    rows: Row[]
    /**
     * Explicit row key field or resolver. Pass it whenever selection must survive sorting or
     * reordering; object rows without a key receive a stable internal object ID, while primitive
     * rows fall back to their index.
     * 显式行主键字段或解析函数。需要选择在排序或重排后保持稳定时请传入；
     * 缺少主键的对象行会获得稳定的内部对象 ID，原始类型行则回退到索引。
     */
    rowKey?: string | ((row: Row, index: number) => string | number)
    caption?: string
    loading?: boolean
    error?: string
    emptyTitle?: string
    emptyDescription?: string
    selectable?: boolean
    clickable?: boolean
    rowLabel?: (row: Row, index: number) => string
    virtual?: boolean
    rowHeight?: number
    height?: string | number
    overscan?: number
    loadingRows?: number
    stickyHeader?: boolean
    /** Override the actions column width, e.g. 'auto' or 120. | 覆盖操作列宽度，例如 'auto' 或 120。 */
    actionsWidth?: number | string
  }>(),
  {
    rowKey: 'id',
    caption: '',
    loading: false,
    error: '',
    emptyTitle: '',
    emptyDescription: '',
    selectable: false,
    clickable: false,
    rowLabel: undefined,
    virtual: false,
    rowHeight: 40,
    height: '24rem',
    overscan: 6,
    loadingRows: 5,
    stickyHeader: true,
    actionsWidth: undefined,
  },
)

const emit = defineEmits<{
  'row-click': [row: Row, index: number]
  sort: [value: { key: string; direction: YdSortDirection }]
  retry: []
}>()

const sortKey = defineModel<string | undefined>('sortKey')
const sortDirection = defineModel<YdSortDirection>('sortDirection', { default: 'asc' })
const selected = defineModel<string[]>('selected', { default: () => [] })

const { t } = useYdI18n()
const slots = useSlots()
// Hidden columns are removed from every table region, including captions and spans. | 隐藏列从表格所有区域移除，包括标题与跨度计算。
const visibleColumns = computed(() => props.columns.filter((column) => !column.hidden))
const columnCount = computed(() => visibleColumns.value.length + (props.selectable ? 1 : 0) + (slots.actions ? 1 : 0))
const hasActions = computed(() => Boolean(slots.actions))
const showState = computed(() => props.loading || Boolean(props.error) || props.rows.length === 0)
const virtualEnabled = computed(() => props.virtual && !showState.value)
const rowIds = computed(() => props.rows.map((row, index) => rowId(row, index)))
const selectedSet = computed(() => new Set(selected.value))
const allSelected = computed(
  () => rowIds.value.length > 0 && rowIds.value.every((id) => selectedSet.value.has(id)),
)
const someSelected = computed(() => selected.value.length > 0 && !allSelected.value)

const { containerRef, items: virtualItems, totalSize, onScroll, virtualizer } = useVirtualizer({
  count: () => (virtualEnabled.value ? props.rows.length : 0),
  estimateSize: props.rowHeight,
  overscan: props.overscan,
  getKey: (index) => rowIds.value[index] ?? index,
})

watch(
  () => [props.rowHeight, props.overscan],
  ([rowHeight, overscan]) => virtualizer.setOptions({ estimateSize: rowHeight, overscan }),
)

const displayRows = computed(() => {
  if (!virtualEnabled.value) {
    return props.rows.map((row, index) => ({
      row,
      index,
      key: rowIds.value[index] ?? index,
    }))
  }
  return virtualItems.value
    .filter((item) => item.index < props.rows.length)
    .map((item) => ({
      row: props.rows[item.index],
      index: item.index,
      key: rowIds.value[item.index] ?? item.key,
    }))
})
const topSpacer = computed(() => (virtualEnabled.value ? (virtualItems.value[0]?.start ?? 0) : 0))
const bottomSpacer = computed(() => {
  if (!virtualEnabled.value) return 0
  const last = virtualItems.value.at(-1)
  return Math.max(0, totalSize.value - (last?.end ?? 0))
})

function toCssSize(value: string | number): string {
  return typeof value === 'number' ? `${value}px` : value
}

// Object rows without a usable key get a WeakMap-backed internal ID so selection survives
// sorting and reordering. Primitive rows have no object identity, so their index remains the
// last resort; an explicit rowKey is still the recommended contract for both cases.
// 缺少可用主键的对象行通过 WeakMap 获得内部 ID，使选择在排序与重排后保持稳定。
// 原始类型行没有对象身份，只能回退到索引；两种场景仍推荐显式传入 rowKey。
const generatedRowIds = new WeakMap<object, string>()
let generatedRowIdSeed = 0

function isUsableKey(value: unknown): boolean {
  return value !== undefined && value !== null && value !== ''
}

function generatedRowId(row: object): string {
  const existing = generatedRowIds.get(row)
  if (existing) return existing
  generatedRowIdSeed += 1
  const id = `yd-row-auto-${generatedRowIdSeed}`
  generatedRowIds.set(row, id)
  return id
}

function rowId(row: Row, index: number): string {
  if (typeof props.rowKey === 'function') {
    const key = props.rowKey(row, index)
    if (isUsableKey(key)) return String(key)
  } else {
    const key = row[props.rowKey]
    if (isUsableKey(key)) return String(key)
  }
  if (row !== null && typeof row === 'object') return generatedRowId(row)
  return String(index)
}

function cellValue(row: Row, column: YdTableColumn<Row>): string {
  const value = row[column.key]
  if (column.format) return column.format(row, value)
  if (value === null || value === undefined || value === '') return t('common.empty_value')
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  try {
    return JSON.stringify(value)
  } catch {
    return t('common.empty_value')
  }
}

function alignClass(column: YdTableColumn<Row>): string {
  if (column.align === 'center') return 'text-center'
  if (column.align === 'right') return 'text-right'
  return 'text-left'
}

/*
 * Width and minimum width are written through CSSOM so strict CSP hosts keep working.
 * 宽度与最小宽度通过 CSSOM 写入，兼容严格 CSP 的宿主。
 */
function columnStyle(column: YdTableColumn<Row>): Record<string, string> | undefined {
  const style: Record<string, string> = {}
  if (column.width !== undefined) style.width = toCssSize(column.width)
  if (column.minWidth !== undefined) style.minWidth = toCssSize(column.minWidth)
  return Object.keys(style).length > 0 ? style : undefined
}

function fixedClass(column: YdTableColumn<Row>): string | undefined {
  if (column.fixed === 'left') return 'yd-table-fixed-left'
  if (column.fixed === 'right') return 'yd-table-fixed-right'
  return undefined
}

function ariaSort(column: YdTableColumn<Row>): 'ascending' | 'descending' | 'none' | undefined {
  if (!column.sortable) return undefined
  if (sortKey.value !== column.key) return 'none'
  return sortDirection.value === 'asc' ? 'ascending' : 'descending'
}

function toggleSort(column: YdTableColumn<Row>): void {
  if (!column.sortable) return
  const nextDirection: YdSortDirection =
    sortKey.value === column.key && sortDirection.value === 'asc' ? 'desc' : 'asc'
  sortKey.value = column.key
  sortDirection.value = nextDirection
  emit('sort', { key: column.key, direction: nextDirection })
}

function toggleAll(checked: boolean): void {
  selected.value = checked ? [...rowIds.value] : []
}

function toggleRow(id: string, checked: boolean): void {
  const next = new Set(selected.value)
  if (checked) next.add(id)
  else next.delete(id)
  selected.value = [...next]
}

function onRowClick(event: MouseEvent, row: Row, index: number): void {
  if (!props.clickable) return
  const target = event.target
  if (target instanceof Element) {
    const interactive = target.closest('a, button, input, select, textarea, label, [role="button"]')
    if (interactive) return
  }
  emit('row-click', row, index)
}

function onRowKeydown(event: KeyboardEvent, row: Row, index: number): void {
  if (!props.clickable) return
  if (event.target !== event.currentTarget) return
  if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
    event.preventDefault()
    emit('row-click', row, index)
  }
}

function handleScroll(event: Event): void {
  if (virtualEnabled.value) onScroll(event)
}

function rowName(row: Row, index: number): string {
  return props.rowLabel?.(row, index) ?? t('table.row_number') + ` ${index + 1}`
}

const scrollHeight = computed(() => (props.virtual ? toCssSize(props.height) : undefined))
const actionsColumnStyle = computed(() =>
  props.actionsWidth === undefined ? undefined : { width: toCssSize(props.actionsWidth) },
)
</script>

<template>
  <div
    ref="containerRef"
    class="yd-table-wrap"
    :data-sticky-header="stickyHeader ? 'true' : 'false'"
    v-yd-style="{ height: scrollHeight }"
    @scroll.passive="handleScroll"
  >
    <div v-if="$slots.toolbar" class="yd-table-toolbar">
      <slot name="toolbar" />
    </div>
    <table
      class="yd-table"
      :data-virtual="virtualEnabled ? 'true' : undefined"
      :data-sticky-header="stickyHeader ? 'true' : 'false'"
      :aria-rowcount="rows.length + 1"
      :aria-busy="loading ? 'true' : undefined"
    >
      <caption class="sr-only">{{ caption || t('table.caption') }}</caption>
      <colgroup>
        <col v-if="selectable" class="yd-table-select-col" />
        <col
          v-for="column in visibleColumns"
          :key="column.key"
          v-yd-style="column.width !== undefined ? { width: toCssSize(column.width) } : undefined"
        />
        <col v-if="hasActions" class="yd-table-actions-col" v-yd-style="actionsColumnStyle" />
      </colgroup>
      <thead :class="stickyHeader ? 'sticky top-0 z-[1]' : undefined" :data-sticky="stickyHeader ? 'true' : undefined">
        <tr aria-rowindex="1">
          <th v-if="selectable" scope="col" class="w-11">
            <YdCheckbox
              :model-value="allSelected"
              :indeterminate="someSelected"
              hide-label
              :label="t('table.select_all')"
              :aria-label="t('table.select_all')"
              :disabled="rows.length === 0"
              @update:model-value="toggleAll"
            />
          </th>
          <th
            v-for="column in visibleColumns"
            :key="column.key"
            scope="col"
            :class="[alignClass(column), fixedClass(column)]"
            :data-fixed="column.fixed"
            :aria-sort="ariaSort(column)"
            v-yd-style="columnStyle(column)"
          >
            <button
              v-if="column.sortable"
              type="button"
              class="yd-table-sort"
              :title="sortKey === column.key && sortDirection === 'asc' ? t('table.sort_desc') : t('table.sort_asc')"
              @click="toggleSort(column)"
            >
              <span>{{ column.label }}</span>
              <YdIcon
                :name="
                  sortKey === column.key
                    ? sortDirection === 'asc'
                      ? 'arrow-up'
                      : 'arrow-down'
                    : 'arrow-up-down'
                "
                :size="13"
                decorative
                :class="sortKey === column.key ? 'text-primary' : 'text-subtle'"
              />
            </button>
            <span v-else>{{ column.label }}</span>
          </th>
          <th v-if="hasActions" scope="col" class="text-right">{{ t('common.actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <template v-if="loading">
          <tr v-for="index in loadingRows" :key="`skeleton-${index}`">
            <td v-if="selectable"><div class="yd-skeleton h-4 w-4" /></td>
            <td v-for="column in visibleColumns" :key="column.key">
              <div class="yd-skeleton h-3" v-yd-style="{ width: `${40 + ((index * 17) % 45)}%` }" />
            </td>
            <td v-if="hasActions"><div class="yd-skeleton ml-auto h-3 w-14" /></td>
          </tr>
        </template>
        <tr v-else-if="error">
          <td :colspan="columnCount">
            <div class="flex flex-col items-center gap-2 py-6 text-sm text-danger">
              <YdIcon name="circle-x" :size="20" decorative />
              <p>{{ error }}</p>
              <button type="button" class="yd-btn" data-variant="outline" data-size="sm" @click="emit('retry')">
                {{ t('common.retry') }}
              </button>
            </div>
          </td>
        </tr>
        <tr v-else-if="rows.length === 0">
          <td :colspan="columnCount">
            <slot name="empty">
              <div class="yd-empty" role="status">
                <span class="yd-empty-icon" aria-hidden="true"><YdIcon name="file-text" :size="20" decorative /></span>
                <p class="text-sm font-semibold text-foreground">{{ emptyTitle || t('table.empty_title') }}</p>
                <p class="max-w-md text-xs text-muted">{{ emptyDescription || t('table.empty_description') }}</p>
              </div>
            </slot>
          </td>
        </tr>
        <template v-else>
          <tr v-if="virtualEnabled && topSpacer > 0" aria-hidden="true">
            <td :colspan="columnCount" v-yd-style="{ height: `${topSpacer}px`, padding: 0, border: 0 }" />
          </tr>
          <tr
            v-for="entry in displayRows"
            :key="entry.key"
            :aria-rowindex="entry.index + 2"
            :data-selected="selectedSet.has(rowId(entry.row, entry.index)) ? 'true' : undefined"
            v-yd-style="virtualEnabled ? { height: `${rowHeight}px` } : undefined"
            :tabindex="clickable ? 0 : undefined"
            :class="clickable ? 'cursor-pointer outline-none focus-visible:bg-surface-2' : undefined"
            :aria-label="clickable ? rowName(entry.row, entry.index) : undefined"
            @click="onRowClick($event, entry.row, entry.index)"
            @keydown="onRowKeydown($event, entry.row, entry.index)"
          >
            <td v-if="selectable" @click.stop>
              <YdCheckbox
                :model-value="selectedSet.has(rowId(entry.row, entry.index))"
                hide-label
                :label="t('table.select_row')"
                :aria-label="t('table.select_row')"
                @update:model-value="(checked) => toggleRow(rowId(entry.row, entry.index), checked)"
              />
            </td>
            <td
              v-for="column in visibleColumns"
              :key="column.key"
              :class="[
                alignClass(column),
                column.mono ? 'yd-numeric' : undefined,
                column.ellipsis ? 'truncate' : undefined,
                fixedClass(column),
              ]"
              :data-fixed="column.fixed"
              v-yd-style="columnStyle(column)"
            >
              <slot
                :name="`cell-${column.key}`"
                :row="entry.row"
                :value="entry.row[column.key]"
                :index="entry.index"
              >
                {{ cellValue(entry.row, column) }}
              </slot>
            </td>
            <td v-if="hasActions" class="text-right" @click.stop>
              <slot name="actions" :row="entry.row" :index="entry.index" />
            </td>
          </tr>
          <tr v-if="virtualEnabled && bottomSpacer > 0" aria-hidden="true">
            <td :colspan="columnCount" v-yd-style="{ height: `${bottomSpacer}px`, padding: 0, border: 0 }" />
          </tr>
        </template>
      </tbody>
    </table>
    <div v-if="virtualEnabled && loading" class="absolute inset-x-0 top-0 flex justify-center p-2">
      <YdSpinner :size="16" decorative />
    </div>
  </div>
</template>

<style scoped>
/*
 * Scope the token sticky header to the opt-in flag without editing shared tokens CSS.
 * 通过局部样式把 Token 的粘性表头限定到显式开关，无需修改共享 Token CSS。
 */
.yd-table[data-sticky-header='false'] :deep(th) {
  position: static;
  z-index: auto;
}

/*
 * Fixed columns stick to their edge; the token table keeps separate borders and backgrounds.
 * 固定列吸附到对应边缘；Token 表格继续使用独立边框与背景。
 */
.yd-table-wrap :deep(.yd-table-fixed-left) {
  position: sticky;
  left: 0;
  z-index: 3;
  background: var(--color-surface);
}

.yd-table-wrap :deep(.yd-table-fixed-right) {
  position: sticky;
  right: 0;
  z-index: 3;
  background: var(--color-surface);
}

.yd-table-wrap :deep(thead .yd-table-fixed-left),
.yd-table-wrap :deep(thead .yd-table-fixed-right) {
  background: var(--color-surface-2);
}
</style>
