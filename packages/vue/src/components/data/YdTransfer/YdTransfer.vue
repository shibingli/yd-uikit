<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Two-pane transfer control with search, select-all and disabled items.
 * 带检索、全选与禁用项的双栏穿梭框。
 */
import { computed, ref, useId, watch } from 'vue'
import { filterFuzzy } from '@yd-uikit/headless'
import { useYdI18n } from '../../../config'
import type { YdTransferItem } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdCheckbox from '../../primitives/YdCheckbox/YdCheckbox.vue'
import YdInput from '../../primitives/YdInput/YdInput.vue'
import {
  TRANSFER_ROW_HEIGHT,
  TRANSFER_VIRTUAL_THRESHOLD,
  useTransferPane,
} from './useTransferPane'

const props = withDefaults(
  defineProps<{
    items: YdTransferItem[]
    titles?: [string, string]
    searchable?: boolean
    disabled?: boolean
    readonly?: boolean
    height?: string
    ariaLabel?: string
  }>(),
  {
    titles: undefined,
    searchable: true,
    disabled: false,
    readonly: false,
    height: '18rem',
    ariaLabel: '',
  },
)

const model = defineModel<string[]>({ default: () => [] })
const emit = defineEmits<{ change: [value: string[]] }>()
const { t } = useYdI18n()
const autoId = useId()
const sourceTitle = computed(() => props.titles?.[0] ?? t('transfer.source'))
const targetTitle = computed(() => props.titles?.[1] ?? t('transfer.target'))
const label = computed(() => props.ariaLabel || t('transfer.label'))
const sourceSelected = ref<string[]>([])
const targetSelected = ref<string[]>([])
const sourceSelectedSet = computed(() => new Set(sourceSelected.value))
const targetSelectedSet = computed(() => new Set(targetSelected.value))
const sourceQuery = ref('')
const targetQuery = ref('')
const disabledState = computed(() => props.disabled || props.readonly)

const itemMap = computed(() => new Map(props.items.map((item) => [item.value, item])))
const targetSet = computed(() => new Set(model.value))
const sourceItems = computed(() => props.items.filter((item) => !targetSet.value.has(item.value)))
const targetItems = computed(() =>
  model.value
    .map((value) => itemMap.value.get(value))
    .filter((item): item is YdTransferItem => Boolean(item)),
)
const filteredSource = computed(() =>
  filterFuzzy(sourceItems.value, sourceQuery.value, (item) => [item.label, item.description ?? '']),
)
const filteredTarget = computed(() =>
  filterFuzzy(targetItems.value, targetQuery.value, (item) => [item.label, item.description ?? '']),
)
const sourceSelectableCount = computed(
  () => filteredSource.value.reduce((count, item) => count + (item.disabled ? 0 : 1), 0),
)
const sourceVirtualized = computed(() => filteredSource.value.length > TRANSFER_VIRTUAL_THRESHOLD)
const targetVirtualized = computed(() => filteredTarget.value.length > TRANSFER_VIRTUAL_THRESHOLD)
const {
  containerRef: sourceListRef,
  rows: sourceRows,
  totalSize: sourceTotalSize,
  onScroll: handleSourceScroll,
} = useTransferPane(() => filteredSource.value, sourceQuery)
const {
  containerRef: targetListRef,
  rows: targetRows,
  totalSize: targetTotalSize,
  onScroll: handleTargetScroll,
} = useTransferPane(() => filteredTarget.value, targetQuery)
const canMoveRight = computed(
  () => !disabledState.value && sourceSelected.value.some((value) => !itemMap.value.get(value)?.disabled),
)
const canMoveLeft = computed(() => !disabledState.value && targetSelected.value.length > 0)
const canMoveAllRight = computed(
  () => !disabledState.value && filteredSource.value.some((item) => !item.disabled),
)
const canMoveAllLeft = computed(() => !disabledState.value && filteredTarget.value.length > 0)

// Selections are scoped to the visible list; filtered-out items must not be moved silently.
// 选中范围限定为可见列表；被过滤的项不得被静默移动。
watch(filteredSource, (list) => {
  const visible = new Set(list.map((item) => item.value))
  if (sourceSelected.value.some((value) => !visible.has(value))) {
    sourceSelected.value = sourceSelected.value.filter((value) => visible.has(value))
  }
})
watch(filteredTarget, (list) => {
  const visible = new Set(list.map((item) => item.value))
  if (targetSelected.value.some((value) => !visible.has(value))) {
    targetSelected.value = targetSelected.value.filter((value) => visible.has(value))
  }
})

function toggle(side: 'source' | 'target', value: string, checked: boolean): void {
  if (disabledState.value) return
  const list = side === 'source' ? sourceSelected : targetSelected
  const next = new Set(list.value)
  if (checked) next.add(value)
  else next.delete(value)
  list.value = [...next]
}

function emitValue(values: string[]): void {
  model.value = values
  emit('change', values)
}

function moveRight(all = false): void {
  if (!canMoveRight.value && !all) return
  const selected = new Set(sourceSelected.value)
  const moving = (all ? filteredSource.value : filteredSource.value.filter((item) => selected.has(item.value)))
    .filter((item) => !item.disabled)
    .map((item) => item.value)
  const next = [...model.value]
  const existing = new Set(next)
  for (const value of moving) {
    if (existing.has(value)) continue
    existing.add(value)
    next.push(value)
  }
  sourceSelected.value = []
  emitValue(next)
}

function moveLeft(all = false): void {
  if (!canMoveLeft.value && !all) return
  const moving = new Set(
    all ? filteredTarget.value.map((item) => item.value) : targetSelected.value,
  )
  emitValue(model.value.filter((value) => !moving.has(value)))
  targetSelected.value = []
}

function selectAllSource(checked: boolean): void {
  sourceSelected.value = checked
    ? filteredSource.value.filter((item) => !item.disabled).map((item) => item.value)
    : []
}

function selectAllTarget(checked: boolean): void {
  targetSelected.value = checked ? filteredTarget.value.map((item) => item.value) : []
}
</script>

<template>
  <div class="flex flex-col gap-2" role="group" :aria-label="label">
    <div class="flex items-stretch gap-2">
      <section class="yd-surface flex min-w-0 flex-1 flex-col" :aria-labelledby="`${autoId}-source`">
        <header class="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <h3 :id="`${autoId}-source`" class="truncate text-xs font-semibold text-foreground">{{ sourceTitle }}</h3>
          <span class="yd-numeric text-xs text-subtle">{{ sourceItems.length }}</span>
        </header>
        <div v-if="searchable" class="border-b border-border p-2">
          <YdInput
            v-model="sourceQuery"
            size="sm"
            prefix-icon="search"
            :placeholder="t('transfer.search_source')"
            :disabled="disabled"
            :aria-label="t('transfer.search_source')"
          />
        </div>
        <div class="flex items-center gap-2 border-b border-border px-3 py-1.5">
          <YdCheckbox
            :model-value="sourceSelectableCount > 0 && sourceSelected.length === sourceSelectableCount"
            :indeterminate="sourceSelectableCount > 0 && sourceSelected.length > 0 && sourceSelected.length < sourceSelectableCount"
            hide-label
            :label="t('checkbox.select_all')"
            :aria-label="`${t('checkbox.select_all')} · ${sourceTitle}`"
            :disabled="disabledState || sourceSelectableCount === 0"
            @update:model-value="selectAllSource"
          />
          <span class="text-xs text-subtle">{{ t('transfer.selected', { count: sourceSelected.length }) }}</span>
        </div>
        <div
          ref="sourceListRef"
          class="yd-transfer-list min-h-0 overflow-y-auto overscroll-contain p-1"
          v-yd-style="{ height }"
          :role="filteredSource.length > 0 ? 'list' : undefined"
          :aria-labelledby="`${autoId}-source`"
          @scroll.passive="handleSourceScroll"
        >
          <p v-if="filteredSource.length === 0" class="py-6 text-center text-xs text-subtle">{{ t('transfer.empty') }}</p>
          <div v-else-if="!sourceVirtualized">
            <div
              v-for="(item, index) in filteredSource"
              :key="item.value"
              class="yd-transfer-row px-2 py-1"
              role="listitem"
              :aria-setsize="filteredSource.length"
              :aria-posinset="index + 1"
            >
              <YdCheckbox
                :model-value="sourceSelectedSet.has(item.value)"
                :disabled="disabledState || item.disabled"
                :label="item.label"
                @update:model-value="(checked) => toggle('source', item.value, checked)"
              >
                <span class="block truncate">{{ item.label }}</span>
                <span v-if="item.description" class="block truncate text-xs text-subtle">{{ item.description }}</span>
              </YdCheckbox>
            </div>
          </div>
          <div v-else class="yd-transfer-spacer relative w-full" v-yd-style="{ height: `${sourceTotalSize}px` }">
            <div
              v-for="row in sourceRows"
              :key="row.item.value"
              class="yd-transfer-row absolute inset-x-0 top-0 flex items-center overflow-hidden px-2"
              v-yd-style="{ transform: `translateY(${row.virtual.start}px)`, height: `${TRANSFER_ROW_HEIGHT}px` }"
              role="listitem"
              :aria-setsize="filteredSource.length"
              :aria-posinset="row.virtual.index + 1"
            >
              <YdCheckbox
                :model-value="sourceSelectedSet.has(row.item.value)"
                :disabled="disabledState || row.item.disabled"
                :label="row.item.label"
                @update:model-value="(checked) => toggle('source', row.item.value, checked)"
              >
                <span class="block truncate">{{ row.item.label }}</span>
                <span v-if="row.item.description" class="block truncate text-xs text-subtle">{{ row.item.description }}</span>
              </YdCheckbox>
            </div>
          </div>
        </div>
      </section>

      <div class="flex flex-col justify-center gap-1.5">
        <YdButton
          variant="outline"
          tone="neutral"
          size="sm"
          icon="chevrons-right"
          :disabled="!canMoveAllRight"
          :aria-label="t('transfer.add_all')"
          :title="t('transfer.add_all')"
          @click="moveRight(true)"
        />
        <YdButton
          variant="outline"
          tone="neutral"
          size="sm"
          icon="chevron-right"
          :disabled="!canMoveRight"
          :aria-label="t('transfer.add')"
          :title="t('transfer.add')"
          @click="moveRight(false)"
        />
        <YdButton
          variant="outline"
          tone="neutral"
          size="sm"
          icon="chevron-left"
          :disabled="!canMoveLeft"
          :aria-label="t('transfer.remove')"
          :title="t('transfer.remove')"
          @click="moveLeft(false)"
        />
        <YdButton
          variant="outline"
          tone="neutral"
          size="sm"
          icon="chevrons-left"
          :disabled="!canMoveAllLeft"
          :aria-label="t('transfer.remove_all')"
          :title="t('transfer.remove_all')"
          @click="moveLeft(true)"
        />
      </div>

      <section class="yd-surface flex min-w-0 flex-1 flex-col" :aria-labelledby="`${autoId}-target`">
        <header class="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <h3 :id="`${autoId}-target`" class="truncate text-xs font-semibold text-foreground">{{ targetTitle }}</h3>
          <span class="yd-numeric text-xs text-subtle">{{ targetItems.length }}</span>
        </header>
        <div v-if="searchable" class="border-b border-border p-2">
          <YdInput
            v-model="targetQuery"
            size="sm"
            prefix-icon="search"
            :placeholder="t('transfer.search_target')"
            :disabled="disabled"
            :aria-label="t('transfer.search_target')"
          />
        </div>
        <div class="flex items-center gap-2 border-b border-border px-3 py-1.5">
          <YdCheckbox
            :model-value="targetSelected.length > 0 && targetSelected.length === filteredTarget.length"
            :indeterminate="targetSelected.length > 0 && targetSelected.length < filteredTarget.length"
            hide-label
            :label="t('checkbox.select_all')"
            :aria-label="`${t('checkbox.select_all')} · ${targetTitle}`"
            :disabled="disabledState"
            @update:model-value="selectAllTarget"
          />
          <span class="text-xs text-subtle">{{ t('transfer.selected', { count: targetSelected.length }) }}</span>
        </div>
        <div
          ref="targetListRef"
          class="yd-transfer-list min-h-0 overflow-y-auto overscroll-contain p-1"
          v-yd-style="{ height }"
          :role="filteredTarget.length > 0 ? 'list' : undefined"
          :aria-labelledby="`${autoId}-target`"
          @scroll.passive="handleTargetScroll"
        >
          <p v-if="filteredTarget.length === 0" class="py-6 text-center text-xs text-subtle">{{ t('transfer.empty') }}</p>
          <div v-else-if="!targetVirtualized">
            <div
              v-for="(item, index) in filteredTarget"
              :key="item.value"
              class="yd-transfer-row px-2 py-1"
              role="listitem"
              :aria-setsize="filteredTarget.length"
              :aria-posinset="index + 1"
            >
              <YdCheckbox
                :model-value="targetSelectedSet.has(item.value)"
                :disabled="disabledState"
                :label="item.label"
                @update:model-value="(checked) => toggle('target', item.value, checked)"
              >
                <span class="block truncate">{{ item.label }}</span>
                <span v-if="item.description" class="block truncate text-xs text-subtle">{{ item.description }}</span>
              </YdCheckbox>
            </div>
          </div>
          <div v-else class="yd-transfer-spacer relative w-full" v-yd-style="{ height: `${targetTotalSize}px` }">
            <div
              v-for="row in targetRows"
              :key="row.item.value"
              class="yd-transfer-row absolute inset-x-0 top-0 flex items-center overflow-hidden px-2"
              v-yd-style="{ transform: `translateY(${row.virtual.start}px)`, height: `${TRANSFER_ROW_HEIGHT}px` }"
              role="listitem"
              :aria-setsize="filteredTarget.length"
              :aria-posinset="row.virtual.index + 1"
            >
              <YdCheckbox
                :model-value="targetSelectedSet.has(row.item.value)"
                :disabled="disabledState"
                :label="row.item.label"
                @update:model-value="(checked) => toggle('target', row.item.value, checked)"
              >
                <span class="block truncate">{{ row.item.label }}</span>
                <span v-if="row.item.description" class="block truncate text-xs text-subtle">{{ row.item.description }}</span>
              </YdCheckbox>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>