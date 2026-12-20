<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Combobox with optional search, groups, async options and multiple selection.
 * 支持可选检索、分组、异步选项与多选的组合框。
 */
import { filterFuzzy } from '@yd-uikit/headless'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useYdConfig, useYdControlSize, useYdI18n } from '../../../config'
import type { YdSelectOption, YdSize } from '../../../types'
import { useFloating } from '../../../composables/useFloating'
import { useVirtualizer } from '../../../composables/useVirtualizer'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'

type SelectValue = string | number
type SelectModel = SelectValue | SelectValue[] | null | undefined

const VIRTUALIZE_THRESHOLD = 100
const VIRTUAL_OVERSCAN = 6
const VIRTUAL_ROW_GAP = 2
const VIRTUAL_LIST_PADDING = 6
const GROUP_ROW_HEIGHT = 28
const OPTION_SINGLE_ROW_HEIGHT = 32
const OPTION_DESCRIPTION_ROW_HEIGHT = 48
const TOUCH_ROW_HEIGHT = 44

type SelectRow =
  | { kind: 'group'; key: string; label: string }
  | { kind: 'option'; key: string; option: YdSelectOption; index: number; group?: string }

interface RenderedRow {
  key: string
  row: SelectRow
  rowIndex: number
  start: number
  height: number
  virtual: boolean
}

const props = withDefaults(
  defineProps<{
    options: YdSelectOption[]
    id?: string
    name?: string
    placeholder?: string
    size?: YdSize
    multiple?: boolean
    searchable?: boolean
    search?: (query: string) => Promise<YdSelectOption[]> | YdSelectOption[]
    clearable?: boolean
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    required?: boolean
    loading?: boolean
    maxTagCount?: number
    ariaLabel?: string
    ariaLabelledby?: string
    ariaDescribedby?: string
  }>(),
  {
    id: undefined,
    name: undefined,
    placeholder: undefined,
    size: undefined,
    multiple: false,
    searchable: false,
    search: undefined,
    clearable: true,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    loading: false,
    maxTagCount: 3,
    ariaLabel: undefined,
    ariaLabelledby: undefined,
    ariaDescribedby: undefined,
  },
)

const model = defineModel<SelectModel>()
const emit = defineEmits<{
  change: [value: SelectModel, option: YdSelectOption | YdSelectOption[] | null]
  search: [query: string]
  'search-error': [error: unknown]
}>()

const { t } = useYdI18n()
const config = useYdConfig()
const resolvedSize = useYdControlSize(() => props.size)
const autoId = useId()
const selectId = computed(() => props.id ?? `yd-select-${autoId}`)
const listboxId = `${selectId.value}-listbox`
const searchRef = ref<HTMLInputElement | null>(null)
const query = ref('')
const remoteOptions = ref<YdSelectOption[] | null>(null)
const searching = ref(false)
const activeIndex = ref(-1)
const labelCache = ref(new Map<SelectValue, string>())
const floating = useFloating({ placement: 'bottom-start', matchWidth: true })
const { anchorRef, floatingRef } = floating
const triggerRef = anchorRef
const isOpen = ref(false)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const coarsePointer = ref(
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false,
)
let coarsePointerQuery: MediaQueryList | null = null
let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSequence = 0
let typeaheadBuffer = ''
let typeaheadTimer: ReturnType<typeof setTimeout> | null = null

function updateCoarsePointer(event: MediaQueryListEvent): void {
  coarsePointer.value = event.matches
}

const selectedValues = computed<SelectValue[]>(() => {
  const value = model.value
  if (Array.isArray(value)) return value
  if (value === null || value === undefined || value === '') return []
  return [value as SelectValue]
})

watch(
  () => props.options,
  (options) => {
    const cache = new Map(labelCache.value)
    for (const option of options) cache.set(option.value, option.label)
    labelCache.value = cache
    if (remoteOptions.value) {
      for (const option of remoteOptions.value) cache.set(option.value, option.label)
    }
  },
  { immediate: true, deep: false },
)

const selectedSet = computed(() => new Set(selectedValues.value))
const optionIndex = computed(() => {
  const map = new Map<SelectValue, YdSelectOption>()
  for (const option of props.options) map.set(option.value, option)
  for (const option of remoteOptions.value ?? []) map.set(option.value, option)
  return map
})
const selectedOptions = computed(() =>
  selectedValues.value.map(
    (value) =>
      optionIndex.value.get(value) ?? {
        value,
        label: labelCache.value.get(value) ?? String(value),
      },
  ),
)
const hasSelection = computed(() => selectedValues.value.length > 0)
const visibleTags = computed(() => selectedOptions.value.slice(0, props.maxTagCount))
const extraTagCount = computed(() => Math.max(0, selectedOptions.value.length - props.maxTagCount))
const singleLabel = computed(() =>
  hasSelection.value ? (selectedOptions.value[0]?.label ?? '') : '',
)
const showPlaceholder = computed(() => !hasSelection.value)
const resolvedPlaceholder = computed(() => props.placeholder ?? t('select.placeholder'))
const busy = computed(() => props.loading || searching.value)

const displayOptions = computed<YdSelectOption[]>(() => {
  if (props.search) {
    if (!query.value) return props.options
    return remoteOptions.value ?? []
  }
  if (!props.searchable || !query.value.trim()) return props.options
  return filterFuzzy(props.options, query.value, (option) => [
    option.label,
    option.description ?? '',
    String(option.value),
  ])
})

const rows = computed<SelectRow[]>(() => {
  const result: SelectRow[] = []
  let optionIndex = 0
  let previousGroup: string | undefined
  for (const option of displayOptions.value) {
    const group = option.group ?? ''
    if (group !== previousGroup) {
      previousGroup = group
      if (group) {
        result.push({ kind: 'group', key: `group-${result.length}-${group}`, label: group })
      }
    }
    result.push({
      kind: 'option',
      key: `option-${optionIndex}-${String(option.value)}`,
      option,
      index: optionIndex,
      group: group || undefined,
    })
    optionIndex += 1
  }
  return result
})

const groupRowStride = GROUP_ROW_HEIGHT + VIRTUAL_ROW_GAP
// A description line raises every option row so heights stay uniform.
// 只要存在描述行就统一提高选项行高，保证行高一致。
const optionRowHeight = computed(() => {
  if (displayOptions.value.some((option) => Boolean(option.description))) {
    return OPTION_DESCRIPTION_ROW_HEIGHT
  }
  return coarsePointer.value ? TOUCH_ROW_HEIGHT : OPTION_SINGLE_ROW_HEIGHT
})
const optionRowStride = computed(() => optionRowHeight.value + VIRTUAL_ROW_GAP)

function resolveRowHeight(row: SelectRow): number {
  return row.kind === 'group' ? groupRowStride : optionRowStride.value
}

const rowSizes = computed(() => rows.value.map(resolveRowHeight))
const virtualized = computed(() => displayOptions.value.length >= VIRTUALIZE_THRESHOLD)
const rowIndexByOption = computed(() => {
  const map = new Map<number, number>()
  rows.value.forEach((row, index) => {
    if (row.kind === 'option') map.set(row.index, index)
  })
  return map
})

function estimateRowHeight(index: number): number {
  return rowSizes.value[index] ?? optionRowStride.value
}

const {
  containerRef: optionsRef,
  virtualizer,
  items: virtualItems,
  totalSize,
  onScroll: onOptionsScroll,
  refresh: refreshVirtualRows,
} = useVirtualizer({
  count: () => (virtualized.value ? rows.value.length : 0),
  estimateSize: estimateRowHeight,
  overscan: VIRTUAL_OVERSCAN,
  paddingStart: VIRTUAL_LIST_PADDING,
  paddingEnd: VIRTUAL_LIST_PADDING,
  getKey: (index) => rows.value[index]?.key ?? index,
})

const renderedRows = computed<RenderedRow[]>(() => {
  if (!virtualized.value) {
    return rows.value.map((row, rowIndex) => ({
      key: row.key,
      row,
      rowIndex,
      start: 0,
      height: 0,
      virtual: false,
    }))
  }
  const entries: RenderedRow[] = virtualItems.value
    .filter((item) => item.index < rows.value.length)
    .map((item) => {
      const row = rows.value[item.index]
      return {
        key: row.key,
        row,
        rowIndex: item.index,
        start: item.start,
        height: item.size,
        virtual: true,
      }
    })
  // Keep the active option mounted so aria-activedescendant never dangles.
  // 保持活动选项挂载，避免 aria-activedescendant 指向不存在的元素。
  const activeRowIndex = rowIndexByOption.value.get(activeIndex.value)
  if (
    activeRowIndex !== undefined &&
    activeRowIndex < rows.value.length &&
    !entries.some((entry) => entry.rowIndex === activeRowIndex)
  ) {
    const row = rows.value[activeRowIndex]
    entries.push({
      key: row.key,
      row,
      rowIndex: activeRowIndex,
      start: virtualizer.getOffsetForIndex(activeRowIndex),
      height: rowSizes.value[activeRowIndex] ?? optionRowStride.value,
      virtual: true,
    })
    entries.sort((left, right) => left.rowIndex - right.rowIndex)
  }
  return entries
})

function virtualRowStyle(entry: RenderedRow): Record<string, string> | undefined {
  if (!entry.virtual) return undefined
  const height = `${Math.max(1, entry.height - VIRTUAL_ROW_GAP)}px`
  return {
    position: 'absolute',
    top: '0',
    left: '0',
    right: '0',
    height,
    minHeight: height,
    transform: `translateY(${entry.start}px)`,
    margin: '0',
    overflow: 'hidden',
    boxSizing: 'border-box',
  }
}

type SelectOptionRow = Extract<SelectRow, { kind: 'option' }>
type RenderedOptionRow = RenderedRow & { row: SelectOptionRow }

function isOptionEntry(entry: RenderedRow): entry is RenderedOptionRow {
  return entry.row.kind === 'option'
}

// Virtual rows have no group shells, so the group name joins the option's accessible name.
// 虚拟行没有分组外壳，因此将组名并入选项的可访问名称。
function virtualOptionLabel(entry: RenderedRow): string | undefined {
  if (entry.row.kind !== 'option') return undefined
  const group = entry.row.group
  if (!group) return undefined
  const description = entry.row.option.description
  return description
    ? `${group} · ${entry.row.option.label}, ${description}`
    : `${group} · ${entry.row.option.label}`
}

interface RenderedGroup {
  key: string
  label: string
  labelId: string
  rows: RenderedOptionRow[]
}

// Non-virtual lists group options so screen readers announce each category label.
// 非虚拟列表按分组包裹选项，使屏幕阅读器播报分组标签。
const renderedGroups = computed<RenderedGroup[]>(() => {
  if (virtualized.value) return []
  const groups: RenderedGroup[] = []
  let current: RenderedGroup | null = null
  for (const entry of renderedRows.value) {
    if (entry.row.kind === 'group') {
      current = {
        key: entry.key,
        label: entry.row.label,
        labelId: `${listboxId}-group-${entry.rowIndex}`,
        rows: [],
      }
      groups.push(current)
      continue
    }
    if (!current) {
      current = {
        key: `ungrouped-${groups.length}`,
        label: '',
        labelId: `${listboxId}-group-ungrouped-${groups.length}`,
        rows: [],
      }
      groups.push(current)
    }
    if (!isOptionEntry(entry)) continue
    current.rows.push(entry)
  }
  return groups
})

// Filtering and async results can change a row's kind at the same index.
// 筛选与异步结果可能改变同一索引处的行类型，因此重建尺寸表。
watch(
  rowSizes,
  () => {
    if (!virtualized.value) return
    virtualizer.setOptions({
      count: rows.value.length,
      estimateSize: (index: number) => rowSizes.value[index] ?? optionRowStride.value,
    })
    refreshVirtualRows()
  },
  { flush: 'post' },
)

watch(
  remoteOptions,
  (options) => {
    if (!options) return
    const cache = new Map(labelCache.value)
    for (const option of options) cache.set(option.value, option.label)
    labelCache.value = cache
  },
  { deep: false },
)

const activeOption = computed(() => displayOptions.value[activeIndex.value] ?? null)

watch(displayOptions, () => {
  if (!isOpen.value) return
  if (activeIndex.value < 0 || activeIndex.value >= displayOptions.value.length) {
    activeIndex.value = firstEnabledIndex()
  }
  void nextTick(scrollActiveIntoView)
})

watch(query, (value) => {
  if (!props.search) return
  emit('search', value)
  searchSequence += 1
  if (searchTimer) clearTimeout(searchTimer)
  if (!value) {
    remoteOptions.value = null
    searching.value = false
    return
  }
  searchTimer = setTimeout(() => {
    void runSearch(value)
  }, 220)
})

async function runSearch(value: string): Promise<void> {
  if (!props.search) return
  const sequence = ++searchSequence
  searching.value = true
  try {
    const result = await props.search(value)
    if (sequence !== searchSequence) return
    remoteOptions.value = result
    activeIndex.value = firstEnabledIndex()
  } catch (error) {
    if (sequence !== searchSequence) return
    remoteOptions.value = []
    emit('search-error', error)
  } finally {
    if (sequence === searchSequence) searching.value = false
  }
}

function firstEnabledIndex(): number {
  return displayOptions.value.findIndex((option) => !option.disabled)
}

function openPanel(): void {
  if (props.disabled || props.readonly || isOpen.value) return
  resetVirtualScroll()
  isOpen.value = true
  floating.show()
  const preferred = selectedValues.value.length
    ? displayOptions.value.findIndex((option) => option.value === selectedValues.value[0])
    : -1
  activeIndex.value = preferred >= 0 ? preferred : firstEnabledIndex()
  void nextTick(() => {
    if (props.searchable || props.search) searchRef.value?.focus()
    else triggerRef.value?.focus()
    scrollActiveIntoView()
  })
}

function closePanel(focusTrigger = false): void {
  if (!isOpen.value) return
  isOpen.value = false
  floating.hide()
  query.value = ''
  remoteOptions.value = null
  activeIndex.value = -1
  searchSequence += 1
  searching.value = false
  resetVirtualScroll()
  if (focusTrigger) triggerRef.value?.focus()
}

function togglePanel(): void {
  if (isOpen.value) closePanel()
  else openPanel()
}

watch(
  () => floating.open.value,
  (value) => {
    if (!value && isOpen.value) {
      isOpen.value = false
      query.value = ''
      remoteOptions.value = null
      activeIndex.value = -1
      resetVirtualScroll()
    }
  },
)

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) closePanel()
  },
)

function moveActive(direction: 1 | -1): void {
  const list = displayOptions.value
  if (list.length === 0) return
  let index = activeIndex.value
  for (let step = 0; step < list.length; step += 1) {
    index = (index + direction + list.length) % list.length
    if (!list[index].disabled) {
      activeIndex.value = index
      scrollActiveAfterMove()
      return
    }
  }
}

function moveToEdge(edge: 'start' | 'end'): void {
  const list = displayOptions.value
  if (list.length === 0) return
  if (edge === 'start') {
    const index = list.findIndex((option) => !option.disabled)
    if (index >= 0) activeIndex.value = index
  } else {
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (!list[index].disabled) {
        activeIndex.value = index
        break
      }
    }
  }
  scrollActiveAfterMove()
}

function scrollActiveAfterMove(): void {
  if (virtualized.value) scrollActiveIntoView()
  else void nextTick(scrollActiveIntoView)
}

function scrollActiveIntoView(): void {
  if (activeIndex.value < 0) return
  if (virtualized.value) {
    scrollOptionRowIntoView(activeIndex.value)
    return
  }
  const id = optionId(activeIndex.value)
  // Tests and older engines may not implement scrollIntoView.
  // 测试环境与旧引擎可能未实现 scrollIntoView。
  document.getElementById(id)?.scrollIntoView?.({ block: 'nearest' })
}

function scrollOptionRowIntoView(optionIndex: number): void {
  const rowIndex = rowIndexByOption.value.get(optionIndex)
  const element = optionsRef.value
  if (rowIndex === undefined || !element) return
  const offset =
    virtualizer.viewportSize > 0
      ? virtualizer.getScrollOffsetForIndex(rowIndex, { align: 'auto' })
      : virtualizer.getOffsetForIndex(rowIndex)
  if (offset === virtualizer.scrollOffset) return
  element.scrollTop = offset
  virtualizer.setScrollOffset(offset)
  refreshVirtualRows()
}

function resetVirtualScroll(): void {
  if (virtualizer.scrollOffset === 0) return
  virtualizer.setScrollOffset(0)
  if (optionsRef.value) optionsRef.value.scrollTop = 0
  refreshVirtualRows()
}

function optionId(index: number): string {
  return `${listboxId}-option-${index}`
}

function choose(option: YdSelectOption): void {
  if (option.disabled || props.disabled || props.readonly) return
  if (props.multiple) {
    const next = new Set(selectedValues.value)
    if (next.has(option.value)) next.delete(option.value)
    else next.add(option.value)
    model.value = [...next]
    const options = selectedOptionsFor([...next])
    emit('change', [...next], options)
    query.value = ''
    void nextTick(() => {
      searchRef.value?.focus()
      scrollActiveIntoView()
    })
  } else {
    model.value = option.value
    emit('change', option.value, option)
    closePanel(true)
  }
}

function selectedOptionsFor(values: SelectValue[]): YdSelectOption[] {
  return values.map(
    (value) =>
      optionIndex.value.get(value) ?? {
        value,
        label: labelCache.value.get(value) ?? String(value),
      },
  )
}

function removeValue(value: SelectValue): void {
  if (props.disabled || props.readonly) return
  const next = selectedValues.value.filter((item) => item !== value)
  model.value = next
  emit('change', next, selectedOptionsFor(next))
}

function clear(): void {
  if (props.disabled || props.readonly) return
  model.value = props.multiple ? [] : null
  emit('change', props.multiple ? [] : null, props.multiple ? [] : null)
  closePanel(true)
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (props.disabled || props.readonly) return
  const key = event.key
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault()
    if (!isOpen.value) openPanel()
    else moveActive(key === 'ArrowDown' ? 1 : -1)
    return
  }
  if (key === 'Enter' || key === ' ') {
    if (!isOpen.value) {
      event.preventDefault()
      openPanel()
      return
    }
    if (activeOption.value) {
      event.preventDefault()
      choose(activeOption.value)
    }
    return
  }
  if (key === 'Escape') {
    closePanel(true)
    return
  }
  if (key === 'Home' && isOpen.value) {
    event.preventDefault()
    moveToEdge('start')
    return
  }
  if (key === 'End' && isOpen.value) {
    event.preventDefault()
    moveToEdge('end')
    return
  }
  // Keyboard parity for the pointer-only clear and tag controls.
  // 为仅支持指针的清除与标签控件补齐键盘操作。
  if (
    hasSelection.value &&
    props.clearable &&
    (key === 'Delete' || (key === 'Backspace' && (event.ctrlKey || event.metaKey)))
  ) {
    event.preventDefault()
    clear()
    return
  }
  if (key === 'Backspace' && props.multiple && !query.value && hasSelection.value) {
    event.preventDefault()
    removeValue(selectedValues.value[selectedValues.value.length - 1])
    return
  }
  if (key === 'Tab') {
    closePanel()
    return
  }
  if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    typeaheadBuffer += key.toLowerCase()
    if (typeaheadTimer) clearTimeout(typeaheadTimer)
    typeaheadTimer = setTimeout(() => {
      typeaheadBuffer = ''
    }, 500)
    const index = displayOptions.value.findIndex(
      (option) => !option.disabled && option.label.toLowerCase().startsWith(typeaheadBuffer),
    )
    if (index >= 0) {
      if (!isOpen.value) openPanel()
      activeIndex.value = index
      if (isOpen.value) scrollActiveAfterMove()
    }
  }
}

function onSearchKeydown(event: KeyboardEvent): void {
  const key = event.key
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault()
    moveActive(key === 'ArrowDown' ? 1 : -1)
    return
  }
  if (key === 'Enter') {
    event.preventDefault()
    if (activeOption.value) choose(activeOption.value)
    return
  }
  if (key === 'Escape') {
    event.preventDefault()
    closePanel(true)
    return
  }
  if (key === 'Tab') {
    closePanel()
    return
  }
  if (key === 'Home') {
    event.preventDefault()
    moveToEdge('start')
    return
  }
  if (key === 'End') {
    event.preventDefault()
    moveToEdge('end')
    return
  }
  if (
    hasSelection.value &&
    props.clearable &&
    (key === 'Delete' || (key === 'Backspace' && (event.ctrlKey || event.metaKey)))
  ) {
    event.preventDefault()
    clear()
    return
  }
  if (key === 'Backspace' && !query.value && props.multiple && hasSelection.value) {
    event.preventDefault()
    removeValue(selectedValues.value[selectedValues.value.length - 1])
  }
}

onMounted(() => {
  if (typeof window.matchMedia !== 'function') return
  coarsePointerQuery = window.matchMedia('(pointer: coarse)')
  coarsePointer.value = coarsePointerQuery.matches
  coarsePointerQuery.addEventListener('change', updateCoarsePointer)
})

onBeforeUnmount(() => {
  coarsePointerQuery?.removeEventListener('change', updateCoarsePointer)
  if (searchTimer) clearTimeout(searchTimer)
  if (typeaheadTimer) clearTimeout(typeaheadTimer)
})

defineExpose({
  focus: () => triggerRef.value?.focus(),
  open: openPanel,
  close: closePanel,
})
</script>

<template>
  <div class="relative min-w-0">
    <div
      :id="selectId"
      ref="triggerRef"
      class="yd-input-shell yd-select-trigger"
      :data-size="resolvedSize === 'md' ? undefined : resolvedSize"
      :data-invalid="invalid ? 'true' : undefined"
      :data-disabled="disabled ? 'true' : undefined"
      :data-readonly="readonly ? 'true' : undefined"
      :data-open="isOpen ? 'true' : undefined"
      role="combobox"
      :tabindex="disabled ? -1 : 0"
      aria-haspopup="listbox"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :aria-controls="isOpen ? listboxId : undefined"
      :aria-label="ariaLabelledby ? undefined : ariaLabel"
      :aria-labelledby="ariaLabelledby"
      :aria-describedby="ariaDescribedby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-required="required ? 'true' : undefined"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-activedescendant="
        isOpen && activeIndex >= 0 && !(searchable || search) ? optionId(activeIndex) : undefined
      "
      :aria-busy="busy ? 'true' : undefined"
      :aria-keyshortcuts="
        hasSelection && clearable ? 'Delete Control+Backspace' : undefined
      "
      @click="togglePanel"
      @keydown="onTriggerKeydown"
    >
      <div v-if="multiple && hasSelection" class="yd-select-chips">
        <span v-for="option in visibleTags" :key="String(option.value)" class="yd-select-tag">
          <span class="yd-truncate max-w-40">{{ option.label }}</span>
          <button
            type="button"
            class="yd-select-tag-close"
            :aria-label="t('select.remove', { label: option.label })"
            tabindex="-1"
            @click.stop="removeValue(option.value)"
          >
            <YdIcon name="x" :size="11" decorative />
          </button>
        </span>
        <span v-if="extraTagCount > 0" class="yd-select-tag">+{{ extraTagCount }}</span>
      </div>
      <span
        v-else
        class="min-w-0 flex-1 truncate text-sm"
        :class="showPlaceholder ? 'text-subtle' : 'text-foreground'"
      >
        {{ showPlaceholder ? resolvedPlaceholder : singleLabel }}
      </span>
      <YdSpinner v-if="busy" :size="14" decorative class="text-subtle" />
      <button
        v-if="clearable && hasSelection && !disabled && !readonly"
        type="button"
        class="yd-affix rounded-sm p-0.5"
        :aria-label="t('select.clear')"
        tabindex="-1"
        @click.stop="clear"
      >
        <YdIcon name="circle-x" :size="14" decorative />
      </button>
      <YdIcon
        name="chevron-down"
        :size="15"
        decorative
        class="yd-affix transition-transform"
        :class="isOpen ? 'rotate-180' : undefined"
      />
    </div>

    <div v-if="name" aria-hidden="true">
      <input
        v-for="value in multiple ? selectedValues : selectedValues.slice(0, 1)"
        :key="String(value)"
        type="hidden"
        :name="name"
        :value="String(value)"
      />
    </div>

    <Teleport :to="teleportTarget">
      <div
        v-if="isOpen"
        ref="floatingRef"
        class="yd-popover yd-select-popover"
        @keydown.esc.stop="closePanel(true)"
      >
        <div v-if="searchable || search" class="yd-select-search">
          <YdIcon name="search" :size="14" decorative class="text-subtle" />
          <input
            ref="searchRef"
            v-model="query"
            class="yd-input"
            type="search"
            role="combobox"
            :aria-label="t('select.search_placeholder')"
            aria-autocomplete="list"
            :aria-expanded="'true'"
            :aria-controls="listboxId"
            :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
            :placeholder="t('select.search_placeholder')"
            autocomplete="off"
            @keydown="onSearchKeydown"
          />
          <YdSpinner v-if="searching" :size="13" decorative />
        </div>
        <div
          :id="listboxId"
          ref="optionsRef"
          class="yd-select-options"
          role="listbox"
          :aria-multiselectable="multiple ? 'true' : undefined"
          :aria-label="ariaLabel || t('select.placeholder')"
          v-yd-style="virtualized ? { paddingTop: '0', paddingBottom: '0' } : undefined"
          @scroll.passive="onOptionsScroll"
        >
          <template v-if="!virtualized">
            <div
              v-for="group in renderedGroups"
              :key="group.key"
              class="yd-select-group"
              role="group"
              :aria-labelledby="group.label ? group.labelId : undefined"
            >
              <div v-if="group.label" :id="group.labelId" class="yd-menu-label">
                {{ group.label }}
              </div>
              <div
                v-for="entry in group.rows"
                :id="optionId(entry.row.index)"
                :key="entry.key"
                class="yd-menu-item"
                role="option"
                :aria-selected="selectedSet.has(entry.row.option.value) ? 'true' : 'false'"
                :aria-disabled="entry.row.option.disabled ? 'true' : undefined"
                :data-active="activeIndex === entry.row.index ? 'true' : undefined"
                @mouseenter="!entry.row.option.disabled && (activeIndex = entry.row.index)"
                @mousedown.prevent
                @click="choose(entry.row.option)"
              >
                <YdIcon
                  v-if="entry.row.option.icon"
                  :name="entry.row.option.icon"
                  :size="15"
                  decorative
                  class="text-subtle"
                />
                <span class="min-w-0 flex-1">
                  <slot
                    name="option"
                    :option="entry.row.option"
                    :selected="selectedSet.has(entry.row.option.value)"
                  >
                    <span class="block truncate">{{ entry.row.option.label }}</span>
                    <span
                      v-if="entry.row.option.description"
                      class="block truncate text-xs text-subtle"
                    >
                      {{ entry.row.option.description }}
                    </span>
                  </slot>
                </span>
                <YdIcon
                  v-if="selectedSet.has(entry.row.option.value)"
                  name="check"
                  :size="14"
                  decorative
                  class="yd-option-check"
                />
              </div>
            </div>
          </template>
          <div
            v-else-if="renderedRows.length > 0"
            data-yd-select-virtual="true"
            class="relative w-full"
            v-yd-style="{ height: `${totalSize}px`, flexShrink: '0' }"
          >
            <template v-for="entry in renderedRows" :key="entry.key">
              <div
                v-if="entry.row.kind === 'group'"
                class="yd-menu-label"
                role="presentation"
                v-yd-style="virtualRowStyle(entry)"
              >
                {{ entry.row.label }}
              </div>
              <div
                v-else
                :id="optionId(entry.row.index)"
                class="yd-menu-item"
                role="option"
                :aria-label="virtualOptionLabel(entry)"
                :aria-selected="selectedSet.has(entry.row.option.value) ? 'true' : 'false'"
                :aria-disabled="entry.row.option.disabled ? 'true' : undefined"
                :aria-setsize="displayOptions.length"
                :aria-posinset="entry.row.index + 1"
                :data-active="activeIndex === entry.row.index ? 'true' : undefined"
                v-yd-style="virtualRowStyle(entry)"
                @mouseenter="!entry.row.option.disabled && (activeIndex = entry.row.index)"
                @mousedown.prevent
                @click="choose(entry.row.option)"
              >
                <YdIcon
                  v-if="entry.row.option.icon"
                  :name="entry.row.option.icon"
                  :size="15"
                  decorative
                  class="text-subtle"
                />
                <span class="min-w-0 flex-1">
                  <slot
                    name="option"
                    :option="entry.row.option"
                    :selected="selectedSet.has(entry.row.option.value)"
                  >
                    <span class="block truncate">{{ entry.row.option.label }}</span>
                    <span
                      v-if="entry.row.option.description"
                      class="block truncate text-xs text-subtle"
                    >
                      {{ entry.row.option.description }}
                    </span>
                  </slot>
                </span>
                <YdIcon
                  v-if="selectedSet.has(entry.row.option.value)"
                  name="check"
                  :size="14"
                  decorative
                  class="yd-option-check"
                />
              </div>
            </template>
          </div>
        </div>
        <div
          v-if="displayOptions.length === 0"
          class="px-3 py-6 text-center text-sm text-subtle"
          role="status"
        >
          {{ busy ? t('select.loading') : t('select.no_options') }}
        </div>
        <div
          v-if="loading"
          class="flex items-center gap-2 border-t border-border px-3 py-2 text-xs text-subtle"
        >
          <YdSpinner :size="12" decorative />
          {{ t('select.loading') }}
        </div>
      </div>
    </Teleport>
  </div>
</template>
