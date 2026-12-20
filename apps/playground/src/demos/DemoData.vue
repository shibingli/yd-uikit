<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  YdBadge,
  YdButton,
  YdCard,
  YdChart,
  YdChatPanel,
  YdCol,
  YdLogViewer,
  YdPageHeader,
  YdPagination,
  YdRow,
  YdTable,
  YdVirtualList,
  YdVirtualPagination,
  YdVirtualTable,
  useToast,
  type YdChartSeries,
  type YdChatAttachment,
  type YdChatMessage,
  type YdLogEntry,
  type YdSortDirection,
  type YdTableColumn,
} from '@yd-uikit/vue'
import { usePlaygroundI18n } from '../i18n'

type Row = Record<string, unknown>
type StatusKey = 'running' | 'pending' | 'paused' | 'completed'

const { t, locale } = usePlaygroundI18n()
const toast = useToast()
const statusKeys: StatusKey[] = ['running', 'pending', 'paused', 'completed']
const columns = computed<YdTableColumn<Row>[]>(() => [
  { key: 'id', label: t('data.col_id'), width: 90, mono: true },
  { key: 'name', label: t('data.col_name'), minWidth: 180 },
  { key: 'status', label: t('data.col_status'), width: 110 },
  { key: 'owner', label: t('data.col_owner'), width: 120 },
  { key: 'amount', label: t('data.col_amount'), width: 130, align: 'right', mono: true },
  { key: 'updated', label: t('data.col_updated'), width: 150, mono: true },
])

const owners = ['张三', '李四', '王五', 'Ada', 'Grace']
const projectNames = computed(() => [
  t('data.project_diagnosis'),
  t('data.project_orchestration'),
  t('data.project_retrieval'),
  t('data.project_governance'),
  t('data.project_gateway'),
])
const statusLabels = computed<Record<StatusKey, string>>(() => ({
  running: t('data.status_running'),
  pending: t('data.status_pending'),
  paused: t('data.status_paused'),
  completed: t('data.status_completed'),
}))
const statusTones: Record<StatusKey, 'success' | 'warning' | 'neutral' | 'primary'> = {
  running: 'success',
  pending: 'warning',
  paused: 'neutral',
  completed: 'primary',
}
const rows = computed<Row[]>(() =>
  Array.from({ length: 64 }, (_, index) => ({
    id: `PRJ-${String(index + 1).padStart(4, '0')}`,
    name: t('data.project_name', {
      name: projectNames.value[index % projectNames.value.length],
      index: index + 1,
    }),
    status: statusKeys[index % statusKeys.length],
    owner: owners[index % owners.length],
    amount: 120000 + index * 7500,
    updated: `2026-12-${String(10 + (index % 9)).padStart(2, '0')} 1${index % 9}:2${index % 6}`,
  })),
)
const sortKey = ref<string | undefined>('updated')
const sortDirection = ref<YdSortDirection>('desc')
const selected = ref<string[]>([])
const page = ref(1)
const pageSize = ref(10)
const vPage = ref(1)
const vPageSize = ref(50)

const virtualRows = computed(() =>
  Array.from({ length: 5000 }, (_, index) => ({
    id: `EVT-${index + 1}`,
    name: t('data.virtual_event', { index: index + 1 }),
    status: statusKeys[index % statusKeys.length],
    owner: owners[index % owners.length],
    amount: index * 37,
    updated: `2026-12-18 ${String(index % 24).padStart(2, '0')}:00`,
  })),
)

interface ListRow {
  id: string
  label: string
  status: StatusKey
}

const listRows = computed<ListRow[]>(() =>
  Array.from({ length: 1000 }, (_, index) => ({
    id: `LIST-${index + 1}`,
    label: t('data.virtual_event', { index: index + 1 }),
    status: statusKeys[index % statusKeys.length],
  })),
)

function listItemKey(item: ListRow): string {
  return item.id
}

const sortedRows = computed(() => {
  const copy = [...rows.value]
  const key = sortKey.value
  if (!key) return copy
  copy.sort((left, right) => {
    const a = left[key]
    const b = right[key]
    if (typeof a === 'number' && typeof b === 'number') {
      return sortDirection.value === 'asc' ? a - b : b - a
    }
    return sortDirection.value === 'asc'
      ? String(a).localeCompare(String(b), locale.value)
      : String(b).localeCompare(String(a), locale.value)
  })
  return copy
})
const pagedRows = computed(() =>
  sortedRows.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
)

const categories = computed(() =>
  Array.from({ length: 8 }, (_, index) =>
    new Intl.DateTimeFormat(locale.value, { month: 'short' }).format(new Date(2026, index, 1)),
  ),
)
const chartSeries = computed<YdChartSeries[]>(() => [
  { key: 'tasks', label: t('data.series_tasks'), values: [32, 45, 38, 62, 58, 72, 81, 76] },
  { key: 'agents', label: t('data.series_agents'), values: [18, 26, 31, 47, 52, 61, 69, 74] },
  { key: 'errors', label: t('data.series_errors'), values: [4, 5, 3, 6, 4, 2, 3, 2] },
])
const chartType = ref<'line' | 'bar' | 'area' | 'pie'>('line')
const pieSeries = computed<YdChartSeries[]>(() => [
  { key: 'mix', label: t('data.pie_label'), values: [45, 25, 18, 12] },
])
const pieCategories = computed(() => [
  t('data.pie_diagnosis'),
  t('data.pie_orchestration'),
  t('data.pie_retrieval'),
  t('data.pie_governance'),
])
const chartTypeKeys = {
  line: 'data.chart_line',
  area: 'data.chart_area',
  bar: 'data.chart_bar',
  pie: 'data.chart_pie',
} as const

function chartTypeLabel(type: keyof typeof chartTypeKeys): string {
  return t(chartTypeKeys[type])
}

const logs = ref<YdLogEntry[]>([])
let timer: ReturnType<typeof setInterval> | null = null
let seq = 0
const messages = [
  { level: 'info', message: 'GET /api/v1/projects 200 34ms' },
  { level: 'debug', message: 'cache hit tenant=yd-cloud key=project:list' },
  { level: 'info', message: 'workflow execution started id=wf_8f3a' },
  { level: 'warn', message: 'slow query detected duration=820ms table=audit_logs' },
  { level: 'error', message: 'tool call failed code=TOOL_TIMEOUT attempt=1' },
  { level: 'info', message: 'SSE heartbeat 15s subscribers=3' },
  { level: 'debug', message: 'A2UI surface updated id=main-chat revision=7' },
]

function pushLog(): void {
  seq += 1
  const source = messages[seq % messages.length]
  logs.value.push({
    id: `log-${seq}`,
    timestamp: Date.now(),
    level: source.level,
    message: `${source.message} #${seq}`,
    source: 'runtime',
  })
  if (logs.value.length > 800) logs.value.splice(0, logs.value.length - 800)
}

onMounted(() => {
  for (let index = 0; index < 24; index += 1) pushLog()
  timer = setInterval(() => {
    pushLog()
    if (seq % 3 === 0) pushLog()
  }, 900)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

function statusTone(status: unknown): 'success' | 'warning' | 'neutral' | 'primary' | 'danger' {
  return statusTones[status as StatusKey] ?? 'neutral'
}

function statusLabel(status: unknown): string {
  return statusLabels.value[status as StatusKey] ?? String(status)
}

function formatNumber(value: unknown): string {
  return new Intl.NumberFormat(locale.value).format(Number(value))
}

let chatSequence = 0

function buildChatMessages(): YdChatMessage[] {
  const now = Date.now()
  return [
    {
      id: 'demo-chat-user',
      role: 'user',
      content: t('advanced.suggestion_2'),
      createdAt: now - 120_000,
      status: 'complete',
    },
    {
      id: 'demo-chat-assistant',
      role: 'assistant',
      content: t('advanced.chat_chart_message'),
      createdAt: now - 90_000,
      status: 'complete',
    },
    {
      id: 'demo-chat-caption',
      role: 'assistant',
      content: t('advanced.chat_chart_caption'),
      createdAt: now - 60_000,
      status: 'complete',
    },
  ]
}

const chatMessages = ref<YdChatMessage[]>(buildChatMessages())
const chatSuggestions = computed(() => [
  t('advanced.suggestion_1'),
  t('advanced.suggestion_2'),
  t('advanced.suggestion_3'),
])

watch(locale, () => {
  const seeds = new Map(buildChatMessages().map((message) => [message.id, message.content]))
  chatMessages.value = chatMessages.value.map((message) => {
    const content = seeds.get(message.id)
    return content === undefined ? message : { ...message, content }
  })
})

function sendChat(payload: {
  text: string
  attachments: YdChatAttachment[]
  thinking: boolean
}): void {
  chatSequence += 1
  const now = Date.now()
  chatMessages.value = [
    ...chatMessages.value,
    {
      id: `demo-chat-user-${chatSequence}`,
      role: 'user',
      content: payload.text,
      createdAt: now,
      status: 'complete',
      attachments: payload.attachments.length > 0 ? payload.attachments : undefined,
    },
    {
      id: `demo-chat-assistant-${chatSequence}`,
      role: 'assistant',
      content: t('advanced.chat_chart_caption'),
      createdAt: now,
      status: 'complete',
    },
  ]
}

function clearChat(): void {
  chatMessages.value = []
}

function onChatFeedback(_message: YdChatMessage, value: 'up' | 'down' | null): void {
  const label =
    value === 'up'
      ? t('advanced.feedback_up')
      : value === 'down'
        ? t('advanced.feedback_down')
        : t('advanced.feedback_cancelled')
  toast.info(t('advanced.feedback_value', { value: label }), t('advanced.feedback_title'))
}
</script>

<template>
  <!-- eslint-disable vue/no-restricted-html-elements -->
  <div class="demo-section">
    <YdPageHeader
      :title="t('data.title')"
      :description="t('data.description')"
    >
      <template #actions>
        <YdButton
          variant="outline"
          tone="neutral"
          icon="refresh-cw"
          @click="toast.info(t('data.refreshed'))"
        >
          {{ t('data.refresh') }}
        </YdButton>
      </template>
    </YdPageHeader>

    <YdCard :title="t('data.table_title')" :description="t('data.table_desc')">
      <template #header>
        <div class="flex w-full flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-semibold text-foreground">{{ t('data.projects_title') }}</h3>
            <p class="text-xs text-muted">
              {{ t('data.selected_page', { selected: selected.length, page }) }}
            </p>
            <p class="text-xs text-subtle">{{ t('data.actions_width_note') }}</p>
          </div>
          <div class="flex items-center gap-1.5">
            <YdBadge tone="primary" variant="soft">
              {{ t('data.total', { count: rows.length }) }}
            </YdBadge>
            <YdButton size="sm" variant="outline" tone="neutral" icon="filter">
              {{ t('data.filter') }}
            </YdButton>
          </div>
        </div>
      </template>
      <YdTable
        v-model:sort-key="sortKey"
        v-model:sort-direction="sortDirection"
        v-model:selected="selected"
        :columns="columns"
        :rows="pagedRows"
        row-key="id"
        actions-width="auto"
        selectable
        clickable
        @row-click="(row) => toast.info(t('data.open_project', { name: String(row.name) }))"
      >
        <template #cell-status="{ value }">
          <YdBadge :tone="statusTone(value)" variant="soft">{{ statusLabel(value) }}</YdBadge>
        </template>
        <template #cell-amount="{ value }">
          {{ formatNumber(value) }}
        </template>
        <template #actions="{ row }">
          <YdButton
            size="xs"
            variant="ghost"
            tone="neutral"
            icon="pencil"
            icon-only
            :aria-label="t('data.edit')"
            @click="toast.info(t('data.edit_project', { name: String(row.name) }))"
          />
          <YdButton
            size="xs"
            variant="ghost"
            tone="neutral"
            icon="copy"
            icon-only
            :aria-label="t('data.duplicate')"
            @click="toast.info(t('data.duplicate_project', { name: String(row.name) }))"
          />
        </template>
      </YdTable>
      <template #footer>
        <YdPagination
          v-model="page"
          v-model:page-size="pageSize"
          :total="rows.length"
          show-size-changer
          show-first-last
        />
      </template>
    </YdCard>

    <YdCard :title="t('data.virtual_title')" :description="t('data.virtual_desc')">
      <YdVirtualTable
        :columns="columns"
        :rows="virtualRows"
        row-key="id"
        height="20rem"
        :row-height="40"
        selectable
      >
        <template #cell-status="{ value }">
          <YdBadge :tone="statusTone(value)" variant="soft">{{ statusLabel(value) }}</YdBadge>
        </template>
        <template #cell-amount="{ value }">
          <span class="yd-numeric">{{ formatNumber(value) }}</span>
        </template>
      </YdVirtualTable>
      <template #footer>
        <YdVirtualPagination
          v-model="vPage"
          v-model:page-size="vPageSize"
          :total="500000"
          :window-size="5"
        />
      </template>
    </YdCard>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('data.virtual_list_title')" :description="t('data.virtual_list_desc')">
          <YdVirtualList
            :items="listRows"
            :item-height="36"
            height="20rem"
            :item-key="listItemKey"
            :aria-label="t('data.virtual_list_aria')"
            tabindex="0"
          >
            <template #default="{ item, index }">
              <div class="flex h-full items-center gap-3 border-b border-border px-2 text-xs">
                <span class="w-12 shrink-0 font-mono text-subtle">
                  {{ String(index + 1).padStart(4, '0') }}
                </span>
                <span class="min-w-0 flex-1 truncate text-foreground">{{ item.label }}</span>
                <YdBadge :tone="statusTone(item.status)" variant="soft">
                  {{ statusLabel(item.status) }}
                </YdBadge>
              </div>
            </template>
          </YdVirtualList>
        </YdCard>
      </YdCol>
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('data.chat_title')" :description="t('data.chat_desc')">
          <YdChatPanel
            v-model="chatMessages"
            :title="t('advanced.chat_assistant_name')"
            :suggestions="chatSuggestions"
            height="20rem"
            :allow-attachments="false"
            :allow-regenerate="false"
            :allow-edit="false"
            @send="sendChat"
            @feedback="onChatFeedback"
            @clear="clearChat"
          />
        </YdCard>
      </YdCol>
    </YdRow>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="16">
        <YdCard :title="t('data.chart_title')" :description="t('data.chart_desc')">
          <template #header>
            <div class="flex w-full flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">{{ t('data.trend_title') }}</h3>
              <div class="yd-segmented" role="group" :aria-label="t('data.chart_title')">
                <button
                  v-for="type in (['line', 'area', 'bar', 'pie'] as const)"
                  :key="type"
                  type="button"
                  class="yd-tab px-2.5 text-xs"
                  :data-variant="'segment'"
                  :aria-pressed="chartType === type ? 'true' : 'false'"
                  @click="chartType = type"
                >
                  {{ chartTypeLabel(type) }}
                </button>
              </div>
            </div>
          </template>
          <YdChart
            :type="chartType"
            :categories="chartType === 'pie' ? pieCategories : categories"
            :series="chartType === 'pie' ? pieSeries : chartSeries"
            :height="260"
            :aria-label="t('data.chart_aria')"
          />
        </YdCard>
      </YdCol>
      <YdCol :span="24" :lg="8">
        <YdCard :title="t('data.metrics_title')">
          <div class="flex flex-col gap-4">
            <div class="flex items-end justify-between border-b border-border pb-2">
              <span class="text-xs text-muted">{{ t('data.month_tasks') }}</span>
              <span class="yd-numeric text-2xl font-semibold">8,421</span>
            </div>
            <div class="flex items-end justify-between border-b border-border pb-2">
              <span class="text-xs text-muted">{{ t('data.success_rate') }}</span>
              <span class="yd-numeric text-2xl font-semibold text-success">99.2%</span>
            </div>
            <div class="flex items-end justify-between border-b border-border pb-2">
              <span class="text-xs text-muted">{{ t('data.avg_duration') }}</span>
              <span class="yd-numeric text-2xl font-semibold">1.8s</span>
            </div>
            <p class="text-xs text-subtle">
              {{ t('data.chart_note') }}
            </p>
          </div>
        </YdCard>
      </YdCol>
    </YdRow>

    <YdCard :title="t('data.logs_title')" :description="t('data.logs_desc')">
      <YdLogViewer
        :entries="logs"
        streaming
        height="16rem"
        title="runtime.log"
        @clear="logs = []"
      />
    </YdCard>
  </div>
</template>