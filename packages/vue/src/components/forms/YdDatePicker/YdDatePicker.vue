<script setup lang="ts">
/*
 * Calendar date picker with localised labels, bounds and roving keyboard focus.
 * 日历日期选择器，提供本地化标签、范围边界与漫游键盘焦点。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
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
    ariaDescribedby?: string
  }>(),
  {
    id: undefined,
    name: undefined,
    size: 'md',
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

const model = defineModel<string>()
const emit = defineEmits<{ change: [value: string] }>()
const { t, locale } = useYdI18n()
const config = useYdConfig()
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-date-${autoId}`)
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

const viewYear = ref(today.getFullYear())
const viewMonth = ref(today.getMonth())
const focusedIso = ref(formatISO(today))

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

watch(isOpen, (open) => {
  if (!open) return
  const base = selectedDate.value ?? today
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
  if (!isOpen.value) return
  isOpen.value = false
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
    if (!value && isOpen.value) isOpen.value = false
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
  closePanel(true)
}

function changeMonth(delta: number): void {
  const next = new Date(viewYear.value, viewMonth.value + delta, 1)
  viewYear.value = next.getFullYear()
  viewMonth.value = next.getMonth()
  const focused = parseDate(focusedIso.value)
  const day = focused ? Math.min(focused.getDate(), 28) : 1
  focusedIso.value = formatISO(new Date(viewYear.value, viewMonth.value, day))
  void nextTick(() => focusCell(focusedIso.value))
}

function isDateDisabled(date: Date): boolean {
  const time = startOfDay(date).getTime()
  return (
    (minDate.value !== null && time < startOfDay(minDate.value).getTime()) ||
    (maxDate.value !== null && time > startOfDay(maxDate.value).getTime())
  )
}

function moveFocus(days: number): void {
  const base = parseDate(focusedIso.value) ?? selectedDate.value ?? today
  let next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
  for (let step = 0; step < 42 && isDateDisabled(next); step += 1) {
    next = new Date(next.getFullYear(), next.getMonth(), next.getDate() + days)
  }
  focusedIso.value = formatISO(next)
  if (next.getMonth() !== viewMonth.value || next.getFullYear() !== viewYear.value) {
    viewYear.value = next.getFullYear()
    viewMonth.value = next.getMonth()
  }
  focusCell(focusedIso.value)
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
  }
}

function onFocusCell(iso: string): void {
  focusedIso.value = iso
}

defineExpose({ focus: () => triggerRef.value?.focus(), open: openPanel, close: closePanel })
</script>

<template>
  <div class="relative min-w-0">
    <div
      :id="inputId"
      ref="triggerRef"
      class="yd-input-shell yd-select-trigger"
      :data-size="size === 'md' ? undefined : size"
      :data-invalid="invalid ? 'true' : undefined"
      :data-disabled="disabled ? 'true' : undefined"
      :data-readonly="readonly ? 'true' : undefined"
      :data-open="isOpen ? 'true' : undefined"
      role="button"
      aria-haspopup="dialog"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :aria-label="ariaLabel || t('date.label')"
      :aria-describedby="ariaDescribedby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-required="required ? 'true' : undefined"
      :tabindex="disabled ? -1 : 0"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <YdIcon name="calendar" :size="15" decorative class="text-subtle" />
      <span class="min-w-0 flex-1 truncate text-sm" :class="display ? 'text-foreground' : 'text-subtle'">
        {{ display || resolvedPlaceholder }}
      </span>
      <button
        v-if="clearable && display && !disabled && !readonly"
        type="button"
        class="yd-affix rounded-sm p-0.5"
        :aria-label="t('date.clear')"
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
          <button
            v-for="cell in cells"
            :key="cell.iso"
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
            :tabindex="focusedIso === cell.iso ? 0 : -1"
            @click="selectDate(cell.date)"
            @focus="onFocusCell(cell.iso)"
          >
            {{ cell.date.getDate() }}
          </button>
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