<script setup lang="ts">
/*
 * 24-hour time picker with hour/minute/second columns, step and min/max bounds.
 * 24 小时制时间选择器，提供时分秒列、步长与最小/最大边界。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useYdConfig, useYdControlSize, useYdI18n } from '../../../config'
import type { YdSize } from '../../../types'
import { useFloating } from '../../../composables/useFloating'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    size?: YdSize
    withSeconds?: boolean
    step?: number
    min?: string
    max?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    required?: boolean
    clearable?: boolean
    ariaLabel?: string
    ariaDescribedby?: string
  }>(),
  {
    id: undefined,
    name: undefined,
    size: undefined,
    withSeconds: false,
    step: 1,
    min: undefined,
    max: undefined,
    placeholder: undefined,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    clearable: true,
    ariaLabel: undefined,
    ariaDescribedby: undefined,
  },
)

interface TimeParts {
  hour: number
  minute: number
  second: number
}

const model = defineModel<string>()
const emit = defineEmits<{ change: [value: string] }>()
const { t } = useYdI18n()
const config = useYdConfig()
const resolvedSize = useYdControlSize(() => props.size)
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-time-${autoId}`)
const floating = useFloating({ placement: 'bottom-start', matchWidth: true })
const { anchorRef, floatingRef } = floating
const triggerRef = anchorRef
const isOpen = ref(false)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const resolvedPlaceholder = computed(() => props.placeholder ?? t('time.placeholder'))

function parseTime(value: string | undefined): TimeParts | null {
  if (!value) return null
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  const second = Number(match[3] ?? 0)
  if (hour > 23 || minute > 59 || second > 59) return null
  return { hour, minute, second }
}

const parts = computed(() => parseTime(model.value))
const display = computed(() => {
  const value = parts.value
  if (!value) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return props.withSeconds
    ? `${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}`
    : `${pad(value.hour)}:${pad(value.minute)}`
})
const hasValue = computed(() => Boolean(parts.value))

const hours = Array.from({ length: 24 }, (_, index) => index)
const minutes = computed(() =>
  Array.from({ length: Math.ceil(60 / Math.max(1, props.step)) }, (_, index) =>
    Math.min(59, index * Math.max(1, props.step)),
  ),
)
const seconds = computed(() =>
  Array.from({ length: Math.ceil(60 / Math.max(1, props.step)) }, (_, index) =>
    Math.min(59, index * Math.max(1, props.step)),
  ),
)

function toSeconds(partsValue: TimeParts): number {
  return partsValue.hour * 3600 + partsValue.minute * 60 + partsValue.second
}
const minSeconds = computed(() => {
  const parsed = parseTime(props.min)
  return parsed ? toSeconds(parsed) : null
})
const maxSeconds = computed(() => {
  const parsed = parseTime(props.max)
  return parsed ? toSeconds(parsed) : null
})

function boundCheck(partsValue: TimeParts): boolean {
  const total = toSeconds(partsValue)
  if (minSeconds.value !== null && total < minSeconds.value) return false
  if (maxSeconds.value !== null && total > maxSeconds.value) return false
  return true
}

// Hour availability ignores the not-yet-chosen minutes: an hour is selectable when at least
// one time inside it satisfies the bounds. Minute/second availability uses the chosen hour.
// 小时可用性忽略尚未选择的分钟：只要该小时内存在合法时间即可选；分/秒按已选小时判断。
function hourInRange(hour: number): boolean {
  const earliest = hour * 3600
  const latest = earliest + 3599
  if (minSeconds.value !== null && latest < minSeconds.value) return false
  if (maxSeconds.value !== null && earliest > maxSeconds.value) return false
  return true
}

function minuteInRange(minute: number): boolean {
  const current = parts.value ?? { hour: 0, minute: 0, second: 0 }
  const earliest = current.hour * 3600 + minute * 60
  const latest = earliest + (props.withSeconds ? 59 : 0)
  if (minSeconds.value !== null && latest < minSeconds.value) return false
  if (maxSeconds.value !== null && earliest > maxSeconds.value) return false
  return true
}

function secondInRange(second: number): boolean {
  const current = parts.value ?? { hour: 0, minute: 0, second: 0 }
  const total = current.hour * 3600 + current.minute * 60 + second
  if (minSeconds.value !== null && total < minSeconds.value) return false
  if (maxSeconds.value !== null && total > maxSeconds.value) return false
  return true
}

type TimeColumn = 'hour' | 'minute' | 'second'

// Roving tabindex state: tracks the keyboard-active option per column. Arrow navigation,
// clicks and Enter/Space confirmation all update it so aria-selected follows the active item.
// roving tabindex 状态：记录每列键盘活动项。方向键、点击与 Enter/Space 确认都会更新它，
// 使 aria-selected 跟随活动项。
const activeValues = ref<Record<TimeColumn, number | null>>({
  hour: null,
  minute: null,
  second: null,
})

// F2 edits one option at a time through a numeric input rendered outside the listboxes.
// F2 通过一个位于 listbox 之外的数字输入框一次编辑一个选项。
const editTarget = ref<{ column: TimeColumn; value: number } | null>(null)
const editValue = ref('')
const editInvalid = ref(false)
const editInputRef = ref<HTMLInputElement | null>(null)
const editInputId = computed(() => `${inputId.value}-edit`)
const editErrorId = computed(() => `${inputId.value}-edit-error`)

function columnValues(column: TimeColumn): number[] {
  if (column === 'hour') return hours
  if (column === 'minute') return minutes.value
  return seconds.value
}

function columnAvailable(column: TimeColumn, value: number): boolean {
  if (column === 'hour') return hourInRange(value)
  if (column === 'minute') return minuteInRange(value)
  return secondInRange(value)
}

function selectedColumnValue(column: TimeColumn): number | null {
  const current = parts.value
  return current ? current[column] : null
}

function firstAvailable(column: TimeColumn): number | null {
  return columnValues(column).find((value) => columnAvailable(column, value)) ?? null
}

// The tabbable option is the active one while it stays available; otherwise the model value
// and finally the first selectable option. | 活动项可用时为其本身，否则回退到模型值，最后是首个可选项。
function tabbableValue(column: TimeColumn): number | null {
  const values = columnValues(column)
  const active = activeValues.value[column]
  if (active !== null && values.includes(active) && columnAvailable(column, active)) return active
  const selected = selectedColumnValue(column)
  if (selected !== null && values.includes(selected) && columnAvailable(column, selected)) {
    return selected
  }
  return firstAvailable(column)
}

function optionTabindex(column: TimeColumn, value: number): number {
  return tabbableValue(column) === value ? 0 : -1
}

function isOptionSelected(column: TimeColumn, value: number): boolean {
  const active = activeValues.value[column]
  if (active !== null) {
    if (active === value && columnAvailable(column, active)) return true
    if (columnAvailable(column, active)) return false
  }
  return selectedColumnValue(column) === value
}

function setActive(column: TimeColumn, value: number): void {
  activeValues.value = { ...activeValues.value, [column]: value }
}

function resetActive(): void {
  activeValues.value = { hour: null, minute: null, second: null }
}

function focusOption(column: TimeColumn, value: number, listbox: HTMLElement | null): void {
  const option = listbox?.querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`)
  option?.focus()
  option?.scrollIntoView?.({ block: 'nearest' })
}

function columnLabel(column: TimeColumn): string {
  if (column === 'hour') return t('time.hour')
  if (column === 'minute') return t('time.minute')
  return t('time.second')
}

function resetOptionEdit(): void {
  editTarget.value = null
  editValue.value = ''
  editInvalid.value = false
}

function startOptionEdit(column: TimeColumn, value: number): void {
  if (props.disabled || props.readonly || editTarget.value !== null) return
  if (!columnAvailable(column, value)) return
  editTarget.value = { column, value }
  editValue.value = String(value).padStart(2, '0')
  editInvalid.value = false
  void nextTick(() => {
    editInputRef.value?.focus()
    editInputRef.value?.select()
  })
}

function restoreOptionFocus(column: TimeColumn): void {
  void nextTick(() => {
    const listbox = columnListbox(column)
    const value = tabbableValue(column)
    if (value !== null) focusOption(column, value, listbox)
    else listbox?.querySelector<HTMLElement>('[role="option"][tabindex="0"]')?.focus()
  })
}

function cancelOptionEdit(restoreFocus = false): void {
  const target = editTarget.value
  if (!target) return
  resetOptionEdit()
  if (restoreFocus) restoreOptionFocus(target.column)
}

// Enter commits the numeric value but keeps the popover open so column navigation can continue.
// Enter 提交数值但保持弹层打开，以便继续使用列导航。
function commitOptionEdit(): void {
  const target = editTarget.value
  if (!target) return
  const raw = editValue.value.trim()
  const max = target.column === 'hour' ? 23 : 59
  if (!/^\d{1,2}$/.test(raw) || Number(raw) > max) {
    editInvalid.value = true
    return
  }
  const value = Number(raw)
  const next = withPart(target.column, value)
  if (!boundCheck(next)) {
    editInvalid.value = true
    return
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const valueString = props.withSeconds
    ? `${pad(next.hour)}:${pad(next.minute)}:${pad(next.second)}`
    : `${pad(next.hour)}:${pad(next.minute)}`
  model.value = valueString
  emit('change', valueString)
  if (columnValues(target.column).includes(value)) setActive(target.column, value)
  resetOptionEdit()
  restoreOptionFocus(target.column)
}

function onOptionEditKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    commitOptionEdit()
  } else if (event.key === 'Escape') {
    // Capture guard normally handles Escape; keep this for environments without window capture.
    // 通常由捕获阶段守卫处理 Escape；为无 window 捕获的环境保留此分支。
    event.preventDefault()
    cancelOptionEdit(true)
  } else if (event.key === 'Tab') {
    event.preventDefault()
    cancelOptionEdit(true)
  }
}

// The popover listens for Escape at document capture; a window capture guard cancels the editor
// first and stops the panel from closing.
// 弹层在 document 捕获阶段监听 Escape；window 捕获守卫先取消编辑并阻止弹层关闭。
function onEditEscapeCapture(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || editTarget.value === null) return
  event.preventDefault()
  event.stopPropagation()
  cancelOptionEdit(true)
}

onMounted(() => window.addEventListener('keydown', onEditEscapeCapture, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onEditEscapeCapture, true))

function nextAvailableIndex(column: TimeColumn, start: number, direction: 1 | -1): number {
  const values = columnValues(column)
  for (let index = start; index >= 0 && index < values.length; index += direction) {
    if (columnAvailable(column, values[index])) return index
  }
  return -1
}

const columnOrder: TimeColumn[] = ['hour', 'minute', 'second']

function adjacentColumn(column: TimeColumn, direction: 1 | -1): TimeColumn | null {
  const visible = props.withSeconds ? columnOrder : columnOrder.slice(0, 2)
  const index = visible.indexOf(column)
  return visible[index + direction] ?? null
}

function columnListbox(column: TimeColumn): HTMLElement | null {
  const listboxes = floatingRef.value?.querySelectorAll<HTMLElement>('[role="listbox"]')
  return listboxes?.[columnOrder.indexOf(column)] ?? null
}

// Horizontal arrows move between columns, landing on the target column's remembered option and
// skipping unavailable values through the same tabbable fallback used inside a column.
// 左右方向键在列间移动，落在目标列最近的活动项；不可用值沿用列内相同的可聚焦回退逻辑跳过。
function moveToColumn(column: TimeColumn, direction: 1 | -1): void {
  const target = adjacentColumn(column, direction)
  if (!target) return
  const value = tabbableValue(target)
  if (value === null) return
  setActive(target, value)
  focusOption(target, value, columnListbox(target))
}

function onColumnKeydown(column: TimeColumn, event: KeyboardEvent): void {
  if (props.disabled || props.readonly) return
  const values = columnValues(column)
  if (values.length === 0) return
  if (event.key === 'F2') {
    event.preventDefault()
    const option =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>('[role="option"][data-value]')
        : null
    const raw = option?.dataset.value
    const value = raw !== undefined && raw !== '' ? Number(raw) : tabbableValue(column)
    if (value !== null) startOptionEdit(column, value)
    return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const direction: 1 | -1 = event.key === 'ArrowRight' ? 1 : -1
    moveToColumn(column, direction)
    return
  }
  const currentValue = tabbableValue(column)
  const currentIndex = currentValue === null ? -1 : values.indexOf(currentValue)
  let nextIndex: number
  if (event.key === 'ArrowDown') {
    nextIndex = nextAvailableIndex(column, currentIndex >= 0 ? currentIndex + 1 : 0, 1)
  } else if (event.key === 'ArrowUp') {
    nextIndex = nextAvailableIndex(
      column,
      currentIndex >= 0 ? currentIndex - 1 : values.length - 1,
      -1,
    )
  } else if (event.key === 'Home') {
    nextIndex = nextAvailableIndex(column, 0, 1)
  } else if (event.key === 'End') {
    nextIndex = nextAvailableIndex(column, values.length - 1, -1)
  } else {
    return
  }
  event.preventDefault()
  if (nextIndex < 0) return
  const value = values[nextIndex]
  setActive(column, value)
  focusOption(
    column,
    value,
    event.currentTarget instanceof HTMLElement ? event.currentTarget : null,
  )
}

function onOptionKeydown(column: TimeColumn, value: number, event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  setActive(column, value)
  commit(column, value)
}

function onOptionClick(column: TimeColumn, value: number): void {
  setActive(column, value)
  commit(column, value)
}

function withPart(part: 'hour' | 'minute' | 'second', value: number): TimeParts {
  const current = parts.value ?? { hour: 0, minute: 0, second: 0 }
  const next = { ...current, [part]: value }
  if (!props.withSeconds) next.second = 0
  return next
}

function commit(part: 'hour' | 'minute' | 'second', value: number): void {
  if (props.disabled || props.readonly) return
  const next = withPart(part, value)
  if (!boundCheck(next)) return
  const pad = (n: number) => String(n).padStart(2, '0')
  const valueString = props.withSeconds
    ? `${pad(next.hour)}:${pad(next.minute)}:${pad(next.second)}`
    : `${pad(next.hour)}:${pad(next.minute)}`
  model.value = valueString
  emit('change', valueString)
  const shouldClose =
    part === 'second' || (part === 'minute' && !props.withSeconds) || (part === 'hour' && !props.withSeconds && false)
  if (shouldClose) closePanel(true)
}

function openPanel(): void {
  if (props.disabled || props.readonly || isOpen.value) return
  resetActive()
  resetOptionEdit()
  isOpen.value = true
  floating.show()
  void nextTick(() => {
    const panel = floatingRef.value
    if (!panel) return
    panel.querySelectorAll<HTMLElement>('[data-selected="true"]').forEach((element) => {
      element.scrollIntoView?.({ block: 'center' })
    })
    const target =
      panel.querySelector<HTMLElement>('[role="listbox"] [tabindex="0"]') ??
      panel.querySelector<HTMLElement>('button:not(:disabled)')
    target?.focus()
  })
}

function closePanel(focusTrigger = false): void {
  resetOptionEdit()
  if (!isOpen.value) return
  isOpen.value = false
  resetActive()
  floating.hide()
  if (focusTrigger) triggerRef.value?.focus()
}

function toggle(): void {
  if (isOpen.value) closePanel()
  else openPanel()
}

watch(
  () => floating.open.value,
  (value) => {
    if (!value && isOpen.value) {
      isOpen.value = false
      resetOptionEdit()
    }
  },
)

function setNow(): void {
  const now = new Date()
  const next: TimeParts = {
    hour: now.getHours(),
    minute: Math.floor(now.getMinutes() / Math.max(1, props.step)) * Math.max(1, props.step),
    second: props.withSeconds ? now.getSeconds() : 0,
  }
  if (!boundCheck(next)) return
  const pad = (n: number) => String(n).padStart(2, '0')
  const valueString = props.withSeconds
    ? `${pad(next.hour)}:${pad(next.minute)}:${pad(next.second)}`
    : `${pad(next.hour)}:${pad(next.minute)}`
  model.value = valueString
  emit('change', valueString)
  closePanel(true)
}

function clear(): void {
  model.value = ''
  emit('change', '')
  closePanel(true)
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openPanel()
  } else if (event.key === 'Escape') {
    closePanel(true)
  } else if (
    props.clearable &&
    hasValue.value &&
    (event.key === 'Delete' ||
      (event.key === 'Backspace' && (event.ctrlKey || event.metaKey)))
  ) {
    // Keyboard parity for the pointer-only clear action.
    // 为仅支持指针的清除操作补齐键盘路径。
    event.preventDefault()
    clear()
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closePanel(true)
}

defineExpose({ focus: () => triggerRef.value?.focus(), open: openPanel, close: closePanel })
</script>

<template>
  <div class="relative min-w-0">
    <div
      :id="inputId"
      ref="triggerRef"
      class="yd-input-shell yd-select-trigger"
      :data-size="resolvedSize === 'md' ? undefined : resolvedSize"
      :data-invalid="invalid ? 'true' : undefined"
      :data-disabled="disabled ? 'true' : undefined"
      :data-readonly="readonly ? 'true' : undefined"
      :data-open="isOpen ? 'true' : undefined"
      role="combobox"
      aria-haspopup="dialog"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :aria-label="ariaLabel || t('time.placeholder')"
      :aria-describedby="ariaDescribedby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-required="required ? 'true' : undefined"
      :aria-keyshortcuts="clearable && hasValue ? 'Delete Control+Backspace' : undefined"
      :tabindex="disabled ? -1 : 0"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <YdIcon name="clock" :size="15" decorative class="text-subtle" />
      <span class="min-w-0 flex-1 truncate text-sm" :class="hasValue ? 'text-foreground' : 'text-subtle'">
        {{ display || resolvedPlaceholder }}
      </span>
      <button
        v-if="clearable && hasValue && !disabled && !readonly"
        type="button"
        class="yd-affix rounded-sm p-0.5"
        :aria-label="t('common.clear')"
        tabindex="-1"
        @click.stop="clear"
      >
        <YdIcon name="circle-x" :size="14" decorative />
      </button>
    </div>
    <input v-if="name" type="hidden" :name="name" :value="display" />

    <Teleport :to="teleportTarget">
      <div
        v-if="isOpen"
        ref="floatingRef"
        class="yd-popover yd-time-popover"
        role="dialog"
        :aria-label="t('time.placeholder')"
        @keydown="onKeydown"
      >
        <div
          v-if="editTarget"
          class="flex items-center gap-2 border-b border-border px-2 py-1.5"
          data-editing="true"
        >
          <label :for="editInputId" class="text-xs font-semibold text-subtle">
            {{ columnLabel(editTarget.column) }}
          </label>
          <input
            :id="editInputId"
            ref="editInputRef"
            v-model="editValue"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            class="h-7 w-16 rounded-control border bg-surface px-2 text-center text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            :class="editInvalid ? 'border-danger text-danger' : 'border-border-strong'"
            :aria-label="`${columnLabel(editTarget.column)}, ${t('common.edit')}`"
            :aria-invalid="editInvalid ? 'true' : undefined"
            :aria-describedby="editInvalid ? editErrorId : undefined"
            @input="editInvalid = false"
            @keydown.stop="onOptionEditKeydown"
            @blur="cancelOptionEdit()"
          />
          <span v-if="editInvalid" :id="editErrorId" class="text-xs text-danger" role="alert">
            {{ t('input.invalid') }}
          </span>
        </div>
        <div class="yd-time-columns">
          <div class="yd-time-column">
            <p class="yd-menu-label">{{ t('time.hour') }}</p>
            <div
              class="yd-time-scroll"
              role="listbox"
              :aria-label="t('time.hour')"
              @keydown="onColumnKeydown('hour', $event)"
            >
              <button
                v-for="hour in hours"
                :key="hour"
                type="button"
                class="yd-time-option"
                role="option"
                :aria-selected="isOptionSelected('hour', hour) ? 'true' : 'false'"
                :data-selected="isOptionSelected('hour', hour) ? 'true' : undefined"
                :data-value="hour"
                :tabindex="optionTabindex('hour', hour)"
                :disabled="!hourInRange(hour)"
                @click="onOptionClick('hour', hour)"
                @keydown="onOptionKeydown('hour', hour, $event)"
              >
                {{ String(hour).padStart(2, '0') }}
              </button>
            </div>
          </div>
          <div class="yd-time-column">
            <p class="yd-menu-label">{{ t('time.minute') }}</p>
            <div
              class="yd-time-scroll"
              role="listbox"
              :aria-label="t('time.minute')"
              @keydown="onColumnKeydown('minute', $event)"
            >
              <button
                v-for="minute in minutes"
                :key="minute"
                type="button"
                class="yd-time-option"
                role="option"
                :aria-selected="isOptionSelected('minute', minute) ? 'true' : 'false'"
                :data-selected="isOptionSelected('minute', minute) ? 'true' : undefined"
                :data-value="minute"
                :tabindex="optionTabindex('minute', minute)"
                :disabled="!minuteInRange(minute)"
                @click="onOptionClick('minute', minute)"
                @keydown="onOptionKeydown('minute', minute, $event)"
              >
                {{ String(minute).padStart(2, '0') }}
              </button>
            </div>
          </div>
          <div v-if="withSeconds" class="yd-time-column">
            <p class="yd-menu-label">{{ t('time.second') }}</p>
            <div
              class="yd-time-scroll"
              role="listbox"
              :aria-label="t('time.second')"
              @keydown="onColumnKeydown('second', $event)"
            >
              <button
                v-for="second in seconds"
                :key="second"
                type="button"
                class="yd-time-option"
                role="option"
                :aria-selected="isOptionSelected('second', second) ? 'true' : 'false'"
                :data-selected="isOptionSelected('second', second) ? 'true' : undefined"
                :data-value="second"
                :tabindex="optionTabindex('second', second)"
                :disabled="!secondInRange(second)"
                @click="onOptionClick('second', second)"
                @keydown="onOptionKeydown('second', second, $event)"
              >
                {{ String(second).padStart(2, '0') }}
              </button>
            </div>
          </div>
        </div>
        <div class="flex items-center justify-between border-t border-border px-2 py-1.5">
          <button type="button" class="yd-menu-item min-h-7 w-auto px-2" @click="setNow">
            {{ t('time.now') }}
          </button>
          <button
            v-if="clearable && hasValue"
            type="button"
            class="yd-menu-item min-h-7 w-auto px-2 text-subtle"
            @click="clear"
          >
            {{ t('common.clear') }}
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
