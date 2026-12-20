<script setup lang="ts">
/*
 * Calendar date picker with localised labels, bounds and roving keyboard focus.
 * 日历日期选择器，提供本地化标签、范围边界与漫游键盘焦点。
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
    min?: string
    max?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    required?: boolean
    clearable?: boolean
    ariaLabel?: string
    ariaLabelledby?: string
    ariaDescribedby?: string
  }>(),
  {
    id: undefined,
    name: undefined,
    size: undefined,
    min: undefined,
    max: undefined,
    placeholder: undefined,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    clearable: true,
    ariaLabel: undefined,
    ariaLabelledby: undefined,
    ariaDescribedby: undefined,
  },
)

const model = defineModel<string>()
const emit = defineEmits<{ change: [value: string] }>()
const { t, locale } = useYdI18n()
const config = useYdConfig()
const resolvedSize = useYdControlSize(() => props.size)
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-date-${autoId}`)
const valueId = computed(() => `${inputId.value}-value`)
const floating = useFloating({ placement: 'bottom-start' })
const { anchorRef, floatingRef } = floating
const triggerRef = anchorRef
const isOpen = ref(false)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const gridRef = ref<HTMLElement | null>(null)

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatISO(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseDate(value?: string): Date | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return date.getMonth() === Number(match[2]) - 1 ? date : null
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

const today = startOfDay(new Date())
const selectedDate = computed(() => parseDate(model.value))
const minDate = computed(() => parseDate(props.min))
const maxDate = computed(() => parseDate(props.max))
const display = computed(() => model.value || '')
const resolvedPlaceholder = computed(() => props.placeholder ?? t('date.placeholder'))
const visibleText = computed(() => display.value || resolvedPlaceholder.value)
// The trigger is a role=button, so its accessible name must contain the visible text.
// 触发器为 role=button，可访问名称必须包含可见文本。
const triggerLabelledby = computed(() =>
  props.ariaLabelledby ? `${props.ariaLabelledby} ${valueId.value}` : undefined,
)
const triggerLabel = computed(() => {
  if (props.ariaLabelledby) return undefined
  const base = props.ariaLabel || t('date.label')
  const text = visibleText.value
  return text && !base.toLowerCase().includes(text.toLowerCase()) ? `${base} ${text}` : base
})
const showClear = computed(
  () => props.clearable && Boolean(display.value) && !props.disabled && !props.readonly,
)

const viewYear = ref(today.getFullYear())
const viewMonth = ref(today.getMonth())
const focusedIso = ref(formatISO(today))

// F2 turns the focused day cell into a text editor; only one cell can be edited at a time.
// F2 将聚焦的日期单元格切换为文本编辑器；同一时间只允许一个单元格处于编辑状态。
const editingIso = ref<string | null>(null)
const editValue = ref('')
const editInvalid = ref(false)
const editErrorId = computed(() => `${inputId.value}-edit-error`)

const monthLabel = computed(() =>
  new Intl.DateTimeFormat(locale.value, { year: 'numeric', month: 'long' }).format(
    new Date(viewYear.value, viewMonth.value, 1),
  ),
)

const weekdays = computed(() => {
  const formatter = new Intl.DateTimeFormat(locale.value, { weekday: 'short' })
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(2024, 0, 1 + index)
    return formatter.format(date)
  })
})

interface CalendarCell {
  date: Date
  iso: string
  inMonth: boolean
  selected: boolean
  today: boolean
  disabled: boolean
  label: string
}

const cells = computed<CalendarCell[]>(() => {
  const first = new Date(viewYear.value, viewMonth.value, 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(viewYear.value, viewMonth.value, 1 - offset)
  const dayFormatter = new Intl.DateTimeFormat(locale.value, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  })
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    const time = startOfDay(date).getTime()
    const disabled =
      (minDate.value !== null && time < startOfDay(minDate.value).getTime()) ||
      (maxDate.value !== null && time > startOfDay(maxDate.value).getTime())
    const selected = selectedDate.value !== null && time === startOfDay(selectedDate.value).getTime()
    return {
      date,
      iso: formatISO(date),
      inMonth: date.getMonth() === viewMonth.value,
      selected,
      today: time === today.getTime(),
      disabled,
      label: dayFormatter.format(date),
    }
  })
})

// A grid requires row-owned cells; grouping preserves the CSS grid via display: contents.
// grid 要求由行拥有单元格；用 display: contents 分组以保留 CSS 网格布局。
const weeks = computed<CalendarCell[][]>(() => {
  const result: CalendarCell[][] = []
  for (let index = 0; index < cells.value.length; index += 7) {
    result.push(cells.value.slice(index, index + 7))
  }
  return result
})

// One grid cell stays tabbable even when the tracked focus date became disabled, so keyboard
// users never lose the grid after bounds change or a month switch.
// 即使跟踪的焦点日期变为禁用，网格仍保留一个可 Tab 单元格，避免边界变化或跨月后丢失焦点。
const tabbableIso = computed(() => {
  const focused = cells.value.find((cell) => cell.iso === focusedIso.value)
  if (focused && !focused.disabled) return focused.iso
  const selectedIso = selectedDate.value ? formatISO(selectedDate.value) : null
  const selected = selectedIso
    ? cells.value.find((cell) => cell.iso === selectedIso && !cell.disabled)
    : undefined
  if (selected) return selected.iso
  const todayIso = formatISO(today)
  const todayCell = cells.value.find((cell) => cell.iso === todayIso && !cell.disabled)
  if (todayCell) return todayCell.iso
  return cells.value.find((cell) => !cell.disabled)?.iso ?? null
})

watch(isOpen, (open) => {
  if (!open) return
  const base = nearestEnabledDate(selectedDate.value ?? today)
  viewYear.value = base.getFullYear()
  viewMonth.value = base.getMonth()
  focusedIso.value = formatISO(base)
  void nextTick(() => focusCell(focusedIso.value))
})


function focusCell(iso: string): void {
  if (!gridRef.value) return
  void nextTick(() => {
    const grid = gridRef.value
    if (!grid) return
    const target =
      grid.querySelector<HTMLButtonElement>(`[data-date="${iso}"]:not(:disabled)`) ??
      grid.querySelector<HTMLButtonElement>('button:not(:disabled)')
    if (!target) return
    const nextIso = target.dataset.date
    if (nextIso) focusedIso.value = nextIso
    target.focus({ preventScroll: false })
  })
}

function openPanel(): void {
  if (props.disabled || props.readonly || isOpen.value) return
  isOpen.value = true
  floating.show()
}

function closePanel(focusTrigger = false): void {
  resetEditState()
  if (!isOpen.value) return
  isOpen.value = false
  floating.hide()
  if (focusTrigger) triggerRef.value?.focus()
}

function resetEditState(): void {
  editingIso.value = null
  editValue.value = ''
  editInvalid.value = false
}

function startCellEdit(): void {
  if (props.disabled || props.readonly || editingIso.value !== null) return
  const cell = cells.value.find((item) => item.iso === focusedIso.value)
  if (!cell || cell.disabled) return
  editingIso.value = cell.iso
  // Outside cells seed the full ISO date so Enter keeps that exact day; digits still target
  // the visible month.
  // 外部单元格以完整 ISO 日期初始化，Enter 保持该日期；输入数字仍按可见月份解析。
  editValue.value = cell.inMonth ? String(cell.date.getDate()) : cell.iso
  editInvalid.value = false
  void nextTick(() => {
    const editor = gridRef.value?.querySelector<HTMLInputElement>('[data-editing="true"] input')
    editor?.focus()
    editor?.select()
  })
}

// A day number selects within the visible month; a full ISO date may target another month.
// 日期数字在可见月份内选择；完整 ISO 日期可定位到其他月份。
function commitCellEdit(): void {
  if (editingIso.value === null) return
  const raw = editValue.value.trim()
  let target: Date | null = null
  if (/^\d{1,2}$/.test(raw)) {
    const day = Number(raw)
    const lastDay = new Date(viewYear.value, viewMonth.value + 1, 0).getDate()
    if (day >= 1 && day <= lastDay) target = new Date(viewYear.value, viewMonth.value, day)
  } else {
    target = parseDate(raw)
  }
  if (!target || isDateDisabled(target)) {
    editInvalid.value = true
    return
  }
  resetEditState()
  selectDate(target)
}

function cancelCellEdit(restoreFocus = false): void {
  if (editingIso.value === null) return
  const iso = editingIso.value
  resetEditState()
  if (restoreFocus) focusCell(iso)
}

// Tab leaves the editor without committing and advances the roving focus one day. When the
// bound blocks the move, focus returns to the edited cell instead of falling to the body.
// Tab 不提交并退出编辑器，同时把漫游焦点前移一天；边界阻断移动时焦点回到原单元格，而非落到 body。
function leaveCellEdit(direction: 1 | -1): void {
  if (editingIso.value === null) return
  const iso = editingIso.value
  resetEditState()
  focusedIso.value = iso
  if (!moveFocus(direction)) focusCell(iso)
}

function onEditKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    commitCellEdit()
  } else if (event.key === 'Escape') {
    // Capture guard normally handles Escape; keep this for environments without window capture.
    // 通常由捕获阶段守卫处理 Escape；为无 window 捕获的环境保留此分支。
    event.preventDefault()
    cancelCellEdit(true)
  } else if (event.key === 'Tab') {
    event.preventDefault()
    leaveCellEdit(event.shiftKey ? -1 : 1)
  }
}

// The popover listens for Escape at document capture; a window capture guard cancels the editor
// first and stops the panel from closing.
// 弹层在 document 捕获阶段监听 Escape；window 捕获守卫先取消编辑并阻止弹层关闭。
function onEditEscapeCapture(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || editingIso.value === null) return
  event.preventDefault()
  event.stopPropagation()
  cancelCellEdit(true)
}

onMounted(() => window.addEventListener('keydown', onEditEscapeCapture, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onEditEscapeCapture, true))

function toggle(): void {
  if (isOpen.value) closePanel()
  else openPanel()
}

watch(
  () => floating.open.value,
  (value) => {
    if (!value && isOpen.value) {
      isOpen.value = false
      resetEditState()
    }
  },
)

function selectDate(date: Date): void {
  if (props.disabled || props.readonly) return
  const iso = formatISO(date)
  const cell = cells.value.find((item) => item.iso === iso)
  if (cell?.disabled) return
  model.value = iso
  emit('change', iso)
  closePanel(true)
}

function selectToday(): void {
  if (minDate.value && today.getTime() < startOfDay(minDate.value).getTime()) return
  if (maxDate.value && today.getTime() > startOfDay(maxDate.value).getTime()) return
  selectDate(today)
}

function clear(): void {
  model.value = ''
  emit('change', '')
  closePanel()
  // The clear affordance sits outside the trigger, so restore focus after it disappears.
  // 清除按钮位于触发器之外，移除后需要把焦点交还给触发器。
  triggerRef.value?.focus()
}

function isDateDisabled(date: Date): boolean {
  const time = startOfDay(date).getTime()
  return (
    (minDate.value !== null && time < startOfDay(minDate.value).getTime()) ||
    (maxDate.value !== null && time > startOfDay(maxDate.value).getTime())
  )
}

// Selected and current dates can fall outside the bounds; open on the closest enabled bound so
// the grid always starts with a focusable cell.
// 选中日期与当前日期可能超出范围；打开时落在最近的可用边界，确保网格始终有可聚焦单元格。
function nearestEnabledDate(date: Date): Date {
  if (!isDateDisabled(date)) return date
  const time = startOfDay(date).getTime()
  const min = minDate.value
  if (min && time < startOfDay(min).getTime() && !isDateDisabled(min)) return min
  const max = maxDate.value
  if (max && time > startOfDay(max).getTime() && !isDateDisabled(max)) return max
  return date
}

function monthHasEnabledDay(year: number, month: number): boolean {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  for (let day = 1; day <= daysInMonth; day += 1) {
    if (!isDateDisabled(new Date(year, month, day))) return true
  }
  return false
}

// Keep the day-of-month when possible, then settle on the nearest enabled day in that month.
// 尽量保留当月日期，若被禁用则落在该月最近的可用日期上。
function nearestEnabledDay(year: number, month: number, desiredDay: number): number | null {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const target = Math.min(Math.max(desiredDay, 1), daysInMonth)
  for (let distance = 0; distance < daysInMonth; distance += 1) {
    const after = target + distance
    if (after <= daysInMonth && !isDateDisabled(new Date(year, month, after))) return after
    const before = target - distance
    if (before >= 1 && !isDateDisabled(new Date(year, month, before))) return before
  }
  return null
}

function changeMonth(delta: number): void {
  const focused = parseDate(focusedIso.value) ?? selectedDate.value ?? today
  let next = new Date(viewYear.value, viewMonth.value + delta, 1)
  // Skip fully disabled months in the requested direction; refuse to move when none exists.
  // 跳过目标方向上整月禁用的月份；不存在可用月份时保持当前视图与焦点。
  for (
    let step = 0;
    step < 120 && !monthHasEnabledDay(next.getFullYear(), next.getMonth());
    step += 1
  ) {
    next = new Date(next.getFullYear(), next.getMonth() + delta, 1)
  }
  if (!monthHasEnabledDay(next.getFullYear(), next.getMonth())) return
  const day = nearestEnabledDay(next.getFullYear(), next.getMonth(), focused.getDate())
  if (day === null) return
  viewYear.value = next.getFullYear()
  viewMonth.value = next.getMonth()
  focusedIso.value = formatISO(new Date(viewYear.value, viewMonth.value, day))
  void nextTick(() => focusCell(focusedIso.value))
}

// Returns whether the move focused a cell; callers can fall back to the current focus target.
// 返回是否已聚焦单元格；调用方可在失败时回退到当前焦点目标。
function moveFocus(days: number): boolean {
  const base = parseDate(focusedIso.value) ?? selectedDate.value ?? today
  if (days === 0) {
    focusCell(focusedIso.value)
    return true
  }
  const limit = days > 0 ? maxDate.value : minDate.value
  const limitTime = limit ? startOfDay(limit).getTime() : null
  let next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
  // Disabled dates are skipped in the requested direction; if the bound blocks every candidate,
  // focus stays on the current date instead of falling outside the grid.
  // 按方向跳过禁用日期；若边界阻断所有候选，焦点停留在当前日期，避免落到网格之外。
  for (let step = 0; step < 42 && isDateDisabled(next); step += 1) {
    if (
      limitTime !== null &&
      (days > 0 ? startOfDay(next).getTime() > limitTime : startOfDay(next).getTime() < limitTime)
    ) {
      return false
    }
    next = new Date(next.getFullYear(), next.getMonth(), next.getDate() + days)
  }
  if (isDateDisabled(next)) return false
  focusedIso.value = formatISO(next)
  if (next.getMonth() !== viewMonth.value || next.getFullYear() !== viewYear.value) {
    viewYear.value = next.getFullYear()
    viewMonth.value = next.getMonth()
  }
  focusCell(focusedIso.value)
  return true
}

function onGridKeydown(event: KeyboardEvent): void {
  const key = event.key
  if (key === 'ArrowLeft') {
    event.preventDefault()
    moveFocus(-1)
  } else if (key === 'ArrowRight') {
    event.preventDefault()
    moveFocus(1)
  } else if (key === 'ArrowUp') {
    event.preventDefault()
    moveFocus(-7)
  } else if (key === 'ArrowDown') {
    event.preventDefault()
    moveFocus(7)
  } else if (key === 'Home') {
    event.preventDefault()
    const base = parseDate(focusedIso.value) ?? today
    moveFocus(-((base.getDay() + 6) % 7))
  } else if (key === 'End') {
    event.preventDefault()
    const base = parseDate(focusedIso.value) ?? today
    moveFocus(6 - ((base.getDay() + 6) % 7))
  } else if (key === 'PageUp') {
    event.preventDefault()
    changeMonth(-1)
  } else if (key === 'PageDown') {
    event.preventDefault()
    changeMonth(1)
  } else if (key === 'F2') {
    event.preventDefault()
    startCellEdit()
  } else if (key === 'Enter' || key === ' ') {
    event.preventDefault()
    const date = parseDate(focusedIso.value)
    if (date) selectDate(date)
  } else if (key === 'Escape') {
    closePanel(true)
  }
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openPanel()
  } else if (event.key === 'Escape') {
    closePanel(true)
  } else if (
    props.clearable &&
    display.value &&
    (event.key === 'Delete' ||
      (event.key === 'Backspace' && (event.ctrlKey || event.metaKey)))
  ) {
    // Keyboard parity for the pointer-only clear action.
    // 为仅支持指针的清除操作补齐键盘路径。
    event.preventDefault()
    clear()
  }
}

function onFocusCell(iso: string): void {
  focusedIso.value = iso
}

defineExpose({ focus: () => triggerRef.value?.focus(), open: openPanel, close: closePanel })
</script>

<template>
  <div class="relative min-w-0">
    <div class="relative">
      <div
        :id="inputId"
        ref="triggerRef"
        class="yd-input-shell yd-select-trigger"
        :class="showClear ? 'pr-9' : undefined"
        :data-size="resolvedSize === 'md' ? undefined : resolvedSize"
        :data-invalid="invalid ? 'true' : undefined"
        :data-disabled="disabled ? 'true' : undefined"
        :data-readonly="readonly ? 'true' : undefined"
        :data-open="isOpen ? 'true' : undefined"
        role="button"
        aria-haspopup="dialog"
        :aria-expanded="isOpen ? 'true' : 'false'"
        :aria-label="triggerLabel"
        :aria-labelledby="triggerLabelledby"
        :aria-describedby="ariaDescribedby"
        :aria-invalid="invalid ? 'true' : undefined"
        :aria-required="required ? 'true' : undefined"
        :aria-keyshortcuts="clearable && display ? 'Delete Control+Backspace' : undefined"
        :tabindex="disabled ? -1 : 0"
        @click="toggle"
        @keydown="onTriggerKeydown"
      >
        <YdIcon name="calendar" :size="15" decorative class="text-subtle" />
        <span
          :id="valueId"
          class="min-w-0 flex-1 truncate text-sm"
          :class="display ? 'text-foreground' : 'text-subtle'"
        >
          {{ display || resolvedPlaceholder }}
        </span>
      </div>
      <button
        v-if="showClear"
        type="button"
        class="yd-affix absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5"
        :aria-label="t('date.clear')"
        tabindex="-1"
        @click="clear"
      >
        <YdIcon name="circle-x" :size="14" decorative />
      </button>
    </div>
    <input v-if="name" type="hidden" :name="name" :value="display" />

    <Teleport :to="teleportTarget">
      <div
        v-if="isOpen"
        ref="floatingRef"
        class="yd-popover yd-date-popover"
        role="dialog"
        :aria-label="t('date.label')"
      >
        <div class="flex items-center justify-between gap-1 px-2 pb-1 pt-2">
          <button
            type="button"
            class="yd-page-btn"
            :aria-label="t('date.previous_month')"
            @click="changeMonth(-1)"
          >
            <YdIcon name="chevron-left" :size="16" decorative />
          </button>
          <span class="text-sm font-semibold" aria-live="polite">{{ monthLabel }}</span>
          <button
            type="button"
            class="yd-page-btn"
            :aria-label="t('date.next_month')"
            @click="changeMonth(1)"
          >
            <YdIcon name="chevron-right" :size="16" decorative />
          </button>
        </div>
        <div class="yd-calendar-weekdays" aria-hidden="true">
          <span v-for="day in weekdays" :key="day">{{ day }}</span>
        </div>
        <div
          ref="gridRef"
          class="yd-calendar-grid"
          role="grid"
          :aria-label="monthLabel"
          @keydown="onGridKeydown"
        >
          <div v-for="(week, weekIndex) in weeks" :key="weekIndex" role="row" class="contents">
            <template v-for="cell in week" :key="cell.iso">
              <div
                v-if="editingIso === cell.iso"
                class="yd-calendar-day relative p-0"
                role="gridcell"
                :data-date="cell.iso"
                data-editing="true"
                :data-outside="cell.inMonth ? undefined : 'true'"
                :data-selected="cell.selected ? 'true' : undefined"
                :data-today="cell.today ? 'true' : undefined"
                :aria-selected="cell.selected ? 'true' : 'false'"
                :aria-current="cell.today ? 'date' : undefined"
                :aria-label="cell.label"
                tabindex="-1"
              >
                <input
                  v-model="editValue"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  class="h-full w-full min-w-0 bg-transparent p-0 text-center text-[0.8125rem] tabular-nums focus-visible:outline-2 focus-visible:outline-primary"
                  :class="editInvalid ? 'text-danger' : undefined"
                  :aria-label="`${cell.label}, ${t('common.edit')}`"
                  :aria-invalid="editInvalid ? 'true' : undefined"
                  :aria-describedby="editInvalid ? editErrorId : undefined"
                  @input="editInvalid = false"
                  @keydown.stop="onEditKeydown"
                  @blur="cancelCellEdit()"
                />
                <span v-if="editInvalid" :id="editErrorId" class="sr-only" role="alert">
                  {{ t('input.invalid') }}
                </span>
              </div>
              <button
                v-else
                type="button"
                class="yd-calendar-day"
                role="gridcell"
                :data-date="cell.iso"
                :data-outside="cell.inMonth ? undefined : 'true'"
                :data-selected="cell.selected ? 'true' : undefined"
                :data-today="cell.today ? 'true' : undefined"
                :aria-selected="cell.selected ? 'true' : 'false'"
                :aria-current="cell.today ? 'date' : undefined"
                :aria-label="cell.label"
                :disabled="cell.disabled"
                :tabindex="tabbableIso === cell.iso ? 0 : -1"
                @click="selectDate(cell.date)"
                @focus="onFocusCell(cell.iso)"
              >
                {{ cell.date.getDate() }}
              </button>
            </template>
          </div>
        </div>
        <div class="flex items-center justify-between border-t border-border px-2 py-1.5">
          <button type="button" class="yd-menu-item min-h-7 w-auto px-2" @click="selectToday">
            {{ t('common.today') }}
          </button>
          <button
            v-if="clearable && display"
            type="button"
            class="yd-menu-item min-h-7 w-auto px-2 text-subtle"
            @click="clear"
          >
            {{ t('date.clear') }}
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>