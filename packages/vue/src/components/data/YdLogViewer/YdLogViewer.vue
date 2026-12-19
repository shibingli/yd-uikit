<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Real-time log surface: fixed or streaming, follow/pause, filter, export, virtual rows.
 * 实时日志面板：固定或流式、跟随/暂停、筛选、导出与虚拟行。
 */
import {
  downloadText,
  formatTime,
  highlightSegments,
  type LogStreamOptions,
  type VirtualItem,
  type YdLogEntry,
  type YdLogLevel,
} from '@yd-uikit/headless'
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch } from 'vue'
import { useYdI18n } from '../../../config'
import { useVirtualizer } from '../../../composables/useVirtualizer'
import { useYdLogStream } from '../../../composables/useLogStream'
import YdBadge from '../../primitives/YdBadge/YdBadge.vue'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdInput from '../../primitives/YdInput/YdInput.vue'
import YdSelect from '../../forms/YdSelect/YdSelect.vue'
import YdSwitch from '../../primitives/YdSwitch/YdSwitch.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'

const props = withDefaults(
  defineProps<{
    entries?: YdLogEntry[]
    source?: LogStreamOptions
    streaming?: boolean
    loading?: boolean
    error?: string
    title?: string
    height?: string
    rowHeight?: number
    virtual?: boolean
    wrapLines?: boolean
    clearable?: boolean
    searchable?: boolean
    levelFilter?: boolean
    exportable?: boolean
    ariaLabel?: string
  }>(),
  {
    entries: () => [],
    source: undefined,
    streaming: undefined,
    loading: false,
    error: '',
    title: '',
    height: '20rem',
    rowHeight: 24,
    virtual: true,
    wrapLines: false,
    clearable: true,
    searchable: true,
    levelFilter: true,
    exportable: true,
    ariaLabel: undefined,
  },
)

const follow = defineModel<boolean>('follow', { default: true })
const emit = defineEmits<{ clear: []; retry: [] }>()
const { t } = useYdI18n()
const query = ref('')
const level = ref<YdLogLevel | 'all'>('all')
const pausedAt = ref(0)

const stream = useYdLogStream(() => props.source)
const allEntries = computed(() => (props.source ? stream.entries.value : props.entries))
const resolvedError = computed(() => (props.source ? stream.error.value : props.error))
const resolvedStreaming = computed(() => {
  if (props.streaming !== undefined) return props.streaming
  if (!props.source) return false
  return stream.status.value === 'open' || stream.status.value === 'connecting' || stream.status.value === 'reconnecting'
})
const levels = computed(() => [
  { value: 'all', label: t('log.level_all') },
  { value: 'trace', label: 'TRACE' },
  { value: 'debug', label: 'DEBUG' },
  { value: 'info', label: 'INFO' },
  { value: 'warn', label: 'WARN' },
  { value: 'error', label: 'ERROR' },
  { value: 'fatal', label: 'FATAL' },
])
const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return allEntries.value.filter((entry) => {
    if (level.value !== 'all' && entry.level !== level.value) return false
    if (!needle) return true
    return (
      entry.message.toLowerCase().includes(needle) ||
      entry.level.toLowerCase().includes(needle) ||
      (entry.source ?? '').toLowerCase().includes(needle)
    )
  })
})
/*
 * Wrapped lines always use the measured window: rendering all 10,000 wrapped rows
 * would defeat the streaming surface. `virtual=false` still opts out elsewhere.
 * 换行模式始终使用实测窗口：一次渲染 10,000 条换行行会拖垮流式面板；
 * 非换行场景仍可用 `virtual=false` 关闭虚拟化。
 */
const virtualEnabled = computed(() => props.virtual || props.wrapLines)
const {
  containerRef,
  items: virtualItems,
  totalSize,
  onScroll,
  measureItem,
  resetMeasurements,
} = useVirtualizer({
  count: () => (virtualEnabled.value ? filtered.value.length : 0),
  estimateSize: () => props.rowHeight,
  overscan: 8,
  getKey: (index) => filtered.value[index]?.id ?? index,
})

watch(
  () => props.rowHeight,
  () => {
    // Dropping measurements lets every row follow the new base height estimate.
    // 清除实测尺寸，使所有行跟随新的基础行高估算。
    resetMeasurements()
  },
)

function measureWrappedRows(): void {
  if (!virtualEnabled.value || !props.wrapLines) return
  const rows = containerRef.value?.querySelectorAll<HTMLElement>('.yd-log-row[data-virtual="true"]')
  if (!rows) return
  for (const row of rows) {
    const index = Number(row.dataset.index)
    // jsdom and detached nodes report zero height; keep the estimate in that case.
    // jsdom 与脱离文档的节点高度为零，此时保留估算值。
    if (!Number.isInteger(index) || row.getBoundingClientRect().height <= 0) continue
    measureItem(index, row)
  }
}

onUpdated(() => {
  if (props.wrapLines) void nextTick(measureWrappedRows)
})

// Width changes reflow wrapped rows without a component update; re-measure them.
// 宽度变化会重排换行行但不触发组件更新，需要重新实测。
let resizeObserver: ResizeObserver | null = null
watch(
  containerRef,
  (element) => {
    resizeObserver?.disconnect()
    resizeObserver = null
    if (!element || !props.wrapLines || typeof ResizeObserver === 'undefined') return
    resizeObserver = new ResizeObserver(() => {
      void nextTick(measureWrappedRows)
    })
    resizeObserver.observe(element)
  },
  { flush: 'post' },
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
const virtualRows = computed(() =>
  virtualItems.value
    .map((item) => ({ item, entry: filtered.value[item.index] }))
    .filter((row): row is { item: (typeof virtualItems.value)[number]; entry: YdLogEntry } =>
      Boolean(row.entry),
    ),
)
const listLabel = computed(() => props.ariaLabel || t('log.title'))

function virtualRowStyle(item: VirtualItem): Record<string, string> {
  const style: Record<string, string> = {
    position: 'absolute',
    top: '0',
    left: '0',
    right: '0',
    transform: `translateY(${item.start}px)`,
  }
  if (props.wrapLines) {
    // Let wrapped content define the row height; the measured size feeds offsets.
    // 由换行内容决定行高，实测尺寸用于计算偏移。
    style.height = 'auto'
    style.minHeight = `${props.rowHeight}px`
  } else {
    style.height = `${item.size}px`
  }
  return style
}
const statusLabel = computed(() => {
  if (props.source) {
    const map: Record<string, string> = {
      connecting: t('log.connecting'),
      reconnecting: t('log.connecting'),
      open: t('log.connected'),
      closed: t('log.closed'),
      error: t('log.disconnected'),
      idle: t('log.closed'),
    }
    return map[stream.status.value] ?? t('log.closed')
  }
  return resolvedStreaming.value ? t('log.streaming') : t('log.closed')
})
const progressCount = computed(() =>
  // Stream buffers are capped; use the monotonic counter so new lines remain visible.
  // 流缓冲有上限；使用单调计数保证封顶后仍能显示新增行数。
  props.source ? stream.receivedCount.value : filtered.value.length,
)
const newCount = computed(() =>
  follow.value ? 0 : Math.max(0, progressCount.value - pausedAt.value),
)

function rowTime(entry: YdLogEntry): string {
  const base = formatTime(entry.timestamp, true)
  const ms = String(entry.timestamp % 1000).padStart(3, '0')
  return `${base}.${ms}`
}

function scrollToBottom(): void {
  const element = containerRef.value
  if (!element) return
  element.scrollTop = element.scrollHeight
}

function handleScroll(event: Event): void {
  if (virtualEnabled.value) onScroll(event)
  const element = containerRef.value
  if (!element) return
  const distance = element.scrollHeight - element.scrollTop - element.clientHeight
  if (follow.value && distance > 12) {
    follow.value = false
    pausedAt.value = progressCount.value
  }
}

watch(
  progressCount,
  () => {
    if (follow.value) void nextTick(scrollToBottom)
  },
  { flush: 'post' },
)

// Measured wrapped rows change the total height; keep following the tail.
// 换行行实测后总高度变化，跟随时继续贴底。
watch(
  totalSize,
  () => {
    if (follow.value) void nextTick(scrollToBottom)
  },
  { flush: 'post' },
)

onMounted(() => {
  if (follow.value) void nextTick(scrollToBottom)
  void nextTick(measureWrappedRows)
})

watch(follow, (value) => {
  if (value) {
    pausedAt.value = 0
    void nextTick(scrollToBottom)
  } else {
    pausedAt.value = progressCount.value
  }
})

watch(level, () => {
  if (follow.value) void nextTick(scrollToBottom)
})

function resume(): void {
  follow.value = true
}

function clear(): void {
  if (props.source) stream.clear()
  pausedAt.value = 0
  emit('clear')
}

function exportLogs(): void {
  const text = filtered.value
    .map((entry) => `[${rowTime(entry)}] ${String(entry.level).toUpperCase()} ${entry.message}`)
    .join('\n')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  downloadText(text, `logs-${stamp}.log`)
}

function retry(): void {
  if (props.source) stream.reconnect()
  emit('retry')
}

defineExpose({ scrollToBottom, entries: filtered })
</script>

<template>
  <section class="yd-log" :aria-label="listLabel">
    <header class="yd-log-header">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <YdBadge :tone="resolvedStreaming ? 'success' : 'neutral'" variant="soft">
          {{ statusLabel }}
        </YdBadge>
        <span v-if="title" class="truncate text-xs font-medium text-foreground">{{ title }}</span>
        <span class="yd-numeric text-xs text-subtle">{{ t('log.count', { count: filtered.length }) }}</span>
        <YdSpinner v-if="stream.status.value === 'connecting' || stream.status.value === 'reconnecting'" :size="12" decorative />
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <div v-if="searchable" class="w-44">
          <YdInput v-model="query" size="sm" prefix-icon="search" :placeholder="t('log.search')" :aria-label="t('log.search')" />
        </div>
        <div v-if="levelFilter" class="w-28">
          <YdSelect :model-value="level" :options="levels" size="sm" :clearable="false" :aria-label="t('log.level')" @update:model-value="level = $event as YdLogLevel | 'all'" />
        </div>
        <YdSwitch v-model="follow" size="sm" :label="t('log.follow')" hide-label :aria-label="t('log.follow')" />
        <YdButton
          v-if="clearable"
          variant="ghost"
          tone="neutral"
          size="sm"
          icon-only
          icon="trash"
          :aria-label="t('log.clear')"
          :title="t('log.clear')"
          @click="clear"
        />
        <YdButton
          v-if="exportable"
          variant="ghost"
          tone="neutral"
          size="sm"
          icon-only
          icon="download"
          :aria-label="t('log.export')"
          :title="t('log.export')"
          :disabled="filtered.length === 0"
          @click="exportLogs"
        />
      </div>
    </header>

    <p v-if="resolvedError" class="flex items-center gap-2 border-b border-border bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">
      <YdIcon name="circle-x" :size="14" decorative />
      <span class="min-w-0 flex-1">{{ resolvedError }}</span>
      <button type="button" class="underline" @click="retry">{{ t('log.reconnect') }}</button>
    </p>

    <div v-if="loading && filtered.length === 0" class="flex items-center justify-center gap-2 py-10 text-sm text-muted" role="status">
      <YdSpinner :size="16" />
      {{ t('common.loading') }}
    </div>
    <div v-else-if="filtered.length === 0" class="py-10 text-center text-sm text-subtle" role="status">
      {{ t('log.empty') }}
    </div>
    <div
      v-else
      ref="containerRef"
      class="yd-log-body"
      v-yd-style="{ height }"
      role="log"
      tabindex="0"
      :aria-label="listLabel"
      @scroll.passive="handleScroll"
    >
      <div v-if="virtualEnabled" class="yd-log-inner" v-yd-style="{ height: `${totalSize}px` }">
        <div
          v-for="row in virtualRows"
          :key="row.entry.id || row.item.index"
          class="yd-log-row"
          :class="wrapLines ? 'whitespace-pre-wrap' : 'whitespace-nowrap'"
          data-virtual="true"
          :data-index="row.item.index"
          :data-wrap="wrapLines ? 'true' : undefined"
          :data-level="row.entry.level"
          v-yd-style="virtualRowStyle(row.item)"
        >
          <span class="yd-log-time">{{ rowTime(row.entry) }}</span>
          <span class="yd-log-level">{{ String(row.entry.level).toUpperCase() }}</span>
          <span class="yd-log-message" :title="row.entry.message">
            <template v-for="(segment, index) in highlightSegments(row.entry.message, query)" :key="index">
              <mark v-if="segment.matched" class="rounded-sm bg-warning-soft text-warning">{{ segment.text }}</mark>
              <template v-else>{{ segment.text }}</template>
            </template>
          </span>
        </div>
      </div>
      <div v-else>
        <div
          v-for="(entry, index) in filtered"
          :key="entry.id || index"
          class="yd-log-row"
          :data-level="entry.level"
          :class="wrapLines ? 'whitespace-pre-wrap' : 'whitespace-nowrap'"
        >
          <span class="yd-log-time">{{ rowTime(entry) }}</span>
          <span class="yd-log-level">{{ String(entry.level).toUpperCase() }}</span>
          <span class="yd-log-message" :title="entry.message">
            <template v-for="(segment, segIndex) in highlightSegments(entry.message, query)" :key="segIndex">
              <mark v-if="segment.matched" class="rounded-sm bg-warning-soft text-warning">{{ segment.text }}</mark>
              <template v-else>{{ segment.text }}</template>
            </template>
          </span>
        </div>
      </div>
    </div>

    <button
      v-if="newCount > 0"
      type="button"
      class="yd-btn absolute bottom-3 left-1/2 z-10 -translate-x-1/2"
      data-variant="solid"
      data-size="sm"
      @click="resume"
    >
      <YdIcon name="arrow-down" :size="14" decorative />
      {{ t('log.new_lines', { count: newCount }) }}
    </button>
  </section>
</template>