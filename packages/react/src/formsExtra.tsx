/*
 * React form extras: date picker, time picker and checkbox group.
 * React 表单扩展：日期选择器、时间选择器与复选框组。
 */
import { cx } from '@yd-uikit/headless'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { YdCheckbox } from './primitives'
import { YdPopover } from './overlays'
import { YdIcon } from './icon'
import { useYdI18n, useYdSize } from './provider'
import type { YdSize } from './types'

// ---------------------------------------------------------------------------
// Shared date/time helpers | 共享日期/时间辅助函数
// ---------------------------------------------------------------------------

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Formats a local date as an ISO `YYYY-MM-DD` string. | 将本地日期格式化为 ISO `YYYY-MM-DD`。 */
function formatIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** Parses a strict ISO date without accepting rolled-over values. | 严格解析 ISO 日期，拒绝溢出值。 */
function parseIsoDate(value?: string | null): Date | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

function monthLabelFor(locale: string, year: number, month: number): string {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(
    new Date(year, month, 1),
  )
}

function dayLabelFor(locale: string, date: Date): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(date)
}

function weekdayLabelsFor(locale: string): string[] {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  // 2024-01-01 is a Monday; keep the grid aligned to Monday as the first column.
  // 2024-01-01 是周一；网格与首列周一保持对齐。
  return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(2024, 0, 1 + index)))
}

interface TimeParts {
  hour: number
  minute: number
  second: number
}

function parseTimeValue(value?: string | null): TimeParts | null {
  if (!value) return null
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  const second = Number(match[3] ?? 0)
  if (hour > 23 || minute > 59 || second > 59) return null
  return { hour, minute, second }
}

function formatTimeParts(parts: TimeParts, withSeconds: boolean): string {
  const base = `${pad2(parts.hour)}:${pad2(parts.minute)}`
  return withSeconds ? `${base}:${pad2(parts.second)}` : base
}

function toSeconds(parts: TimeParts): number {
  return parts.hour * 3600 + parts.minute * 60 + parts.second
}

function steppedValues(step: number): number[] {
  const safeStep = Math.max(1, Math.min(59, Math.floor(Number.isFinite(step) ? step : 1)))
  const values: number[] = []
  for (let value = 0; value < 60; value += safeStep) values.push(value)
  return values
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const rows: T[][] = []
  for (let index = 0; index < values.length; index += size) {
    rows.push(values.slice(index, index + size))
  }
  return rows
}

/*
 * A visible value must appear in the accessible name so speech input and
 * label-in-name checks never disagree with what the screen shows.
 * 可见值必须出现在可访问名称中，确保语音输入与标签一致性检查看到的文本相同。
 */
function composeAccessibleLabel(base: string, visible: string): string {
  if (!visible) return base
  return base.toLowerCase().includes(visible.toLowerCase()) ? base : `${base} ${visible}`
}

// ---------------------------------------------------------------------------
// Date picker | 日期选择器
// ---------------------------------------------------------------------------

export type YdDatePickerDisabledDates =
  | ReadonlyArray<string>
  | ((iso: string) => boolean)

export interface YdDatePickerProps {
  /** Controlled ISO value (`YYYY-MM-DD`); omit for uncontrolled usage. | 受控 ISO 值；省略时使用非受控模式。 */
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  size?: YdSize
  min?: string
  max?: string
  disabledDates?: YdDatePickerDisabledDates
  placeholder?: string
  disabled?: boolean
  readonly?: boolean
  invalid?: boolean
  required?: boolean
  clearable?: boolean
  ariaLabel?: string
  ariaLabelledby?: string
  ariaDescribedby?: string
  'aria-labelledby'?: string
  id?: string
  name?: string
  className?: string
}

type DateViewMode = 'days' | 'months' | 'years'

interface CalendarCell {
  date: Date
  iso: string
  inMonth: boolean
  selected: boolean
  today: boolean
  disabled: boolean
  label: string
}

export function YdDatePicker({
  value,
  defaultValue,
  onChange,
  size,
  min,
  max,
  disabledDates,
  placeholder,
  disabled = false,
  readonly = false,
  invalid = false,
  required = false,
  clearable = true,
  ariaLabel,
  ariaLabelledby,
  ariaDescribedby,
  'aria-labelledby': rawLabelledBy,
  id,
  name,
  className,
}: YdDatePickerProps) {
  const { t, locale } = useYdI18n()
  const resolvedSize = useYdSize(size)
  const autoId = useId()
  const triggerId = id ?? `yd-date-${autoId.replace(/:/g, '')}`
  const valueId = `${triggerId}-value`
  const triggerRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [internalValue, setInternalValue] = useState(defaultValue ?? '')
  const [isOpen, setIsOpen] = useState(false)
  const [viewMode, setViewMode] = useState<DateViewMode>('days')
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear())
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth())
  const [focusedIso, setFocusedIso] = useState('')
  const [focusedMonth, setFocusedMonth] = useState(() => new Date().getMonth())
  const [focusedYear, setFocusedYear] = useState(() => new Date().getFullYear())
  // F2 turns the focused day cell into a text editor; only one cell edits at a time.
  // F2 将聚焦的日期单元格切换为文本编辑器；同一时间只编辑一个单元格。
  const [editorIso, setEditorIso] = useState<string | null>(null)
  const [editorValue, setEditorValue] = useState('')
  const [editorInvalid, setEditorInvalid] = useState(false)
  const editorRef = useRef<HTMLInputElement | null>(null)
  const editorErrorId = `${triggerId}-edit-error`

  const currentValue = value !== undefined ? value : internalValue
  const today = useMemo(() => startOfDay(new Date()), [])
  const selectedDate = parseIsoDate(currentValue)
  const minDate = parseIsoDate(min)
  const maxDate = parseIsoDate(max)
  const disabledSet = useMemo(
    () => (Array.isArray(disabledDates) ? new Set(disabledDates) : null),
    [disabledDates],
  )
  const resolvedPlaceholder = placeholder ?? t('date.placeholder')

  function isDateDisabled(date: Date): boolean {
    const time = startOfDay(date).getTime()
    if (minDate && time < startOfDay(minDate).getTime()) return true
    if (maxDate && time > startOfDay(maxDate).getTime()) return true
    const iso = formatIsoDate(date)
    if (disabledSet) return disabledSet.has(iso)
    if (typeof disabledDates === 'function') return disabledDates(iso)
    return false
  }

  function monthHasEnabledDay(year: number, month: number): boolean {
    const total = daysInMonth(year, month)
    for (let day = 1; day <= total; day += 1) {
      if (!isDateDisabled(new Date(year, month, day))) return true
    }
    return false
  }

  function nearestEnabledDay(year: number, month: number, desiredDay: number): number | null {
    const total = daysInMonth(year, month)
    const target = Math.min(Math.max(desiredDay, 1), total)
    for (let distance = 0; distance < total; distance += 1) {
      const after = target + distance
      if (after <= total && !isDateDisabled(new Date(year, month, after))) return after
      const before = target - distance
      if (before >= 1 && !isDateDisabled(new Date(year, month, before))) return before
    }
    return null
  }

  function nearestEnabledDate(date: Date): Date {
    if (!isDateDisabled(date)) return date
    const time = startOfDay(date).getTime()
    if (minDate && time < startOfDay(minDate).getTime() && !isDateDisabled(minDate)) return minDate
    if (maxDate && time > startOfDay(maxDate).getTime() && !isDateDisabled(maxDate)) return maxDate
    return date
  }

  function commitValue(next: string): void {
    if (value === undefined) setInternalValue(next)
    onChange?.(next)
  }

  function focusTrigger(): void {
    requestAnimationFrame(() => triggerRef.current?.focus())
  }

  function closeAndFocus(): void {
    setEditorIso(null)
    setEditorInvalid(false)
    setIsOpen(false)
    focusTrigger()
  }

  function focusDay(iso: string): void {
    requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return
      const target =
        panel.querySelector<HTMLButtonElement>(`[data-date="${iso}"]:not(:disabled)`) ??
        panel.querySelector<HTMLButtonElement>('[data-date]:not(:disabled)')
      if (!target) return
      const actual = target.dataset.date
      if (actual) setFocusedIso(actual)
      target.focus()
    })
  }

  function focusSelector(selector: string): void {
    requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLButtonElement>(selector)?.focus()
    })
  }

  function selectDate(date: Date): void {
    if (disabled || readonly || isDateDisabled(date)) return
    const iso = formatIsoDate(date)
    commitValue(iso)
    closeAndFocus()
  }

  function clear(): void {
    if (disabled || readonly) return
    commitValue('')
    closeAndFocus()
  }

  function selectToday(): void {
    if (disabled || readonly || isDateDisabled(today)) return
    selectDate(today)
  }

  // Returns whether the move focused a cell; callers can fall back to the current focus target.
  // 返回是否已聚焦单元格；调用方可在失败时回退到当前焦点目标。
  function moveFocus(days: number): boolean {
    const base = parseIsoDate(focusedIso) ?? selectedDate ?? today
    if (days === 0) {
      focusDay(formatIsoDate(base))
      return true
    }
    const direction = days > 0 ? 1 : -1
    let next = addDays(base, days)
    // Skip disabled dates in the requested direction and stop at the bounds.
    // 按方向跳过禁用日期，并在边界处停止。
    for (let step = 0; step < 400 && isDateDisabled(next); step += 1) {
      const time = startOfDay(next).getTime()
      if (direction < 0 && minDate && time < startOfDay(minDate).getTime()) return false
      if (direction > 0 && maxDate && time > startOfDay(maxDate).getTime()) return false
      next = addDays(next, days)
    }
    if (isDateDisabled(next)) return false
    if (next.getFullYear() !== viewYear || next.getMonth() !== viewMonth) {
      setViewYear(next.getFullYear())
      setViewMonth(next.getMonth())
    }
    const iso = formatIsoDate(next)
    setFocusedIso(iso)
    focusDay(iso)
    return true
  }

  function changeMonth(delta: number): void {
    const base = parseIsoDate(focusedIso) ?? selectedDate ?? today
    let next = new Date(viewYear, viewMonth + delta, 1)
    // Skip fully disabled months so keyboard paging never lands on a dead grid.
    // 跳过整月禁用的月份，避免键盘翻页落入无可用日期的网格。
    for (let step = 0; step < 120 && !monthHasEnabledDay(next.getFullYear(), next.getMonth()); step += 1) {
      next = new Date(next.getFullYear(), next.getMonth() + delta, 1)
    }
    if (!monthHasEnabledDay(next.getFullYear(), next.getMonth())) return
    const day = nearestEnabledDay(next.getFullYear(), next.getMonth(), base.getDate())
    if (day === null) return
    setViewYear(next.getFullYear())
    setViewMonth(next.getMonth())
    const iso = formatIsoDate(new Date(next.getFullYear(), next.getMonth(), day))
    setFocusedIso(iso)
    focusDay(iso)
  }

  function changeViewYear(delta: number): void {
    const next = viewYear + delta
    setViewYear(next)
    setFocusedYear(next)
    focusSelector(`[data-month="${viewMonth}"]`)
  }

  function changeDecade(delta: number): void {
    const next = viewYear + delta * 12
    setViewYear(next)
    setFocusedYear(next)
    focusSelector(`[data-year="${next}"]`)
  }

  function chooseMonth(month: number): void {
    setViewMonth(month)
    setViewMode('days')
    const base = parseIsoDate(focusedIso) ?? selectedDate ?? today
    const day = nearestEnabledDay(viewYear, month, base.getDate())
    const iso = formatIsoDate(new Date(viewYear, month, day ?? Math.min(base.getDate(), daysInMonth(viewYear, month))))
    setFocusedIso(iso)
    focusDay(iso)
  }

  function chooseYear(year: number): void {
    setViewYear(year)
    setFocusedYear(year)
    setViewMode('months')
    focusSelector(`[data-month="${viewMonth}"]`)
  }

  function onDayGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveFocus(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveFocus(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(-7)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(7)
    } else if (event.key === 'Home') {
      event.preventDefault()
      const base = parseIsoDate(focusedIso) ?? today
      moveFocus(-((base.getDay() + 6) % 7))
    } else if (event.key === 'End') {
      event.preventDefault()
      const base = parseIsoDate(focusedIso) ?? today
      moveFocus(6 - ((base.getDay() + 6) % 7))
    } else if (event.key === 'PageUp') {
      event.preventDefault()
      changeMonth(-1)
    } else if (event.key === 'PageDown') {
      event.preventDefault()
      changeMonth(1)
    } else if (event.key === 'F2') {
      event.preventDefault()
      startDayEdit()
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const date = parseIsoDate(focusedIso)
      if (date) selectDate(date)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeAndFocus()
    }
  }

  function onMonthGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const next = Math.max(0, focusedMonth - 1)
      setFocusedMonth(next)
      focusSelector(`[data-month="${next}"]`)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      const next = Math.min(11, focusedMonth + 1)
      setFocusedMonth(next)
      focusSelector(`[data-month="${next}"]`)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = Math.max(0, focusedMonth - 3)
      setFocusedMonth(next)
      focusSelector(`[data-month="${next}"]`)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = Math.min(11, focusedMonth + 3)
      setFocusedMonth(next)
      focusSelector(`[data-month="${next}"]`)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setFocusedMonth(0)
      focusSelector('[data-month="0"]')
    } else if (event.key === 'End') {
      event.preventDefault()
      setFocusedMonth(11)
      focusSelector('[data-month="11"]')
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      chooseMonth(focusedMonth)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeAndFocus()
    }
  }

  function onYearGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const decadeStart = Math.floor(viewYear / 12) * 12
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const next = Math.max(decadeStart, focusedYear - 1)
      setFocusedYear(next)
      focusSelector(`[data-year="${next}"]`)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      const next = Math.min(decadeStart + 11, focusedYear + 1)
      setFocusedYear(next)
      focusSelector(`[data-year="${next}"]`)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = Math.max(decadeStart, focusedYear - 3)
      setFocusedYear(next)
      focusSelector(`[data-year="${next}"]`)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = Math.min(decadeStart + 11, focusedYear + 3)
      setFocusedYear(next)
      focusSelector(`[data-year="${next}"]`)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setFocusedYear(decadeStart)
      focusSelector(`[data-year="${decadeStart}"]`)
    } else if (event.key === 'End') {
      event.preventDefault()
      setFocusedYear(decadeStart + 11)
      focusSelector(`[data-year="${decadeStart + 11}"]`)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      chooseYear(focusedYear)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeAndFocus()
    }
  }

  function onTriggerKeyDown(
    event: ReactKeyboardEvent<HTMLDivElement>,
    external?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void,
  ): void {
    if (disabled || readonly) return
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault()
        closeAndFocus()
      }
    } else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setIsOpen(true)
    } else if (
      clearable &&
      currentValue &&
      (event.key === 'Delete' || (event.key === 'Backspace' && (event.ctrlKey || event.metaKey)))
    ) {
      event.preventDefault()
      clear()
    }
    external?.(event as unknown as ReactKeyboardEvent<HTMLButtonElement>)
  }

  useEffect(() => {
    if (!isOpen) {
      setEditorIso(null)
      setEditorInvalid(false)
      return
    }
    const base = nearestEnabledDate(selectedDate ?? today)
    setViewMode('days')
    setViewYear(base.getFullYear())
    setViewMonth(base.getMonth())
    setFocusedMonth(base.getMonth())
    setFocusedYear(base.getFullYear())
    const iso = formatIsoDate(base)
    setFocusedIso(iso)
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return
      const target =
        panel.querySelector<HTMLButtonElement>(`[data-date="${iso}"]:not(:disabled)`) ??
        panel.querySelector<HTMLButtonElement>('[data-date]:not(:disabled)')
      target?.focus()
      const actual = target?.dataset.date
      if (actual) setFocusedIso(actual)
    })
    return () => cancelAnimationFrame(frame)
    // Opening is the only moment that must reposition the calendar; later value edits keep the view.
    // 仅在打开时重置日历视图；后续值变化不打断用户浏览。
  }, [isOpen])

  const cells = useMemo<CalendarCell[]>(() => {
    const first = new Date(viewYear, viewMonth, 1)
    const offset = (first.getDay() + 6) % 7
    const start = new Date(viewYear, viewMonth, 1 - offset)
    const selectedTime = selectedDate ? startOfDay(selectedDate).getTime() : null
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
      const time = startOfDay(date).getTime()
      const iso = formatIsoDate(date)
      return {
        date,
        iso,
        inMonth: date.getMonth() === viewMonth,
        selected: selectedTime !== null && time === selectedTime,
        today: time === today.getTime(),
        disabled: isDateDisabled(date),
        label: dayLabelFor(locale, date),
      }
    })
    // `isDateDisabled` closes over every bound and exclusion source used by the grid.
    // `isDateDisabled` 已捕获网格所需的全部边界与排除条件。
  }, [viewYear, viewMonth, selectedDate, today, locale, minDate, maxDate, disabledSet, disabledDates])

  const weeks = useMemo(() => chunk(cells, 7), [cells])
  const weekdays = useMemo(() => weekdayLabelsFor(locale), [locale])
  const monthLabel = monthLabelFor(locale, viewYear, viewMonth)
  const monthNames = useMemo(
    () =>
      Array.from({ length: 12 }, (_, month) => ({
        short: new Intl.DateTimeFormat(locale, { month: 'short' }).format(
          new Date(viewYear, month, 1),
        ),
        long: new Intl.DateTimeFormat(locale, { month: 'long' }).format(
          new Date(viewYear, month, 1),
        ),
      })),
    [locale, viewYear],
  )
  const decadeStart = Math.floor(viewYear / 12) * 12
  const years = useMemo(
    () => Array.from({ length: 12 }, (_, index) => decadeStart + index),
    [decadeStart],
  )
  const monthRows = useMemo(() => chunk(Array.from({ length: 12 }, (_, index) => index), 3), [])
  const yearRows = useMemo(() => chunk(years, 3), [years])

  const tabbableIso = useMemo(() => {
    const focusedCell = cells.find((cell) => cell.iso === focusedIso)
    if (focusedCell && !focusedCell.disabled) return focusedCell.iso
    if (selectedDate) {
      const selectedIso = formatIsoDate(selectedDate)
      const selectedCell = cells.find((cell) => cell.iso === selectedIso && !cell.disabled)
      if (selectedCell) return selectedCell.iso
    }
    const todayIso = formatIsoDate(today)
    const todayCell = cells.find((cell) => cell.iso === todayIso && !cell.disabled)
    if (todayCell) return todayCell.iso
    return cells.find((cell) => !cell.disabled)?.iso ?? null
  }, [cells, focusedIso, selectedDate, today])

  /*
   * F2 cell editing targets day cells only. Month and year grids already advance one
   * level per activation, so a numeric editor there would add no keyboard benefit.
   * F2 单元格编辑仅针对日期单元格；月/年网格每次确认即前进一级，额外数字编辑器没有键盘收益。
   */
  function resetDayEdit(): void {
    setEditorIso(null)
    setEditorValue('')
    setEditorInvalid(false)
  }

  function startDayEdit(): void {
    if (disabled || readonly || editorIso !== null) return
    const cell = cells.find((item) => item.iso === focusedIso)
    if (!cell || cell.disabled) return
    setEditorIso(cell.iso)
    // Outside cells seed the full ISO date so Enter keeps that exact day; digits still target
    // the visible month. | 外部单元格以完整 ISO 日期初始化，Enter 保持该日期；输入数字仍按可见月份解析。
    setEditorValue(cell.inMonth ? String(cell.date.getDate()) : cell.iso)
    setEditorInvalid(false)
  }

  // A day number selects within the visible month; a full ISO date may target another month.
  // 日期数字在可见月份内选择；完整 ISO 日期可定位到其他月份。
  function commitDayEdit(): void {
    if (editorIso === null) return
    const raw = editorValue.trim()
    let target: Date | null = null
    if (/^\d{1,2}$/.test(raw)) {
      const day = Number(raw)
      const lastDay = daysInMonth(viewYear, viewMonth)
      if (day >= 1 && day <= lastDay) target = new Date(viewYear, viewMonth, day)
    } else {
      target = parseIsoDate(raw)
    }
    if (!target || isDateDisabled(target)) {
      setEditorInvalid(true)
      return
    }
    resetDayEdit()
    selectDate(target)
  }

  function cancelDayEdit(restoreFocus = false): void {
    if (editorIso === null) return
    const iso = editorIso
    resetDayEdit()
    if (restoreFocus) {
      setFocusedIso(iso)
      focusDay(iso)
    }
  }

  // Tab leaves the editor without committing and advances the roving focus one day. When the
  // bound blocks the move, focus returns to the edited cell instead of falling to the body.
  // Tab 不提交并退出编辑器，同时把漫游焦点前移一天；边界阻断移动时焦点回到原单元格，而非落到 body。
  function leaveDayEdit(direction: 1 | -1): void {
    if (editorIso === null) return
    const iso = editorIso
    resetDayEdit()
    setFocusedIso(iso)
    if (!moveFocus(direction)) focusDay(iso)
  }

  function onDayEditorKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    // Arrow keys must move the caret, never the grid. | 方向键必须移动光标，而不是网格。
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      commitDayEdit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      cancelDayEdit(true)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      leaveDayEdit(event.shiftKey ? -1 : 1)
    }
  }

  useEffect(() => {
    if (!editorIso) return
    const frame = requestAnimationFrame(() => {
      editorRef.current?.focus()
      editorRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [editorIso])

  // The popover listens for Escape at document capture; a window capture guard cancels the
  // editor first and stops the panel from closing.
  // 弹层在 document 捕获阶段监听 Escape；window 捕获守卫先取消编辑并阻止弹层关闭。
  useEffect(() => {
    if (!editorIso) return
    function onEscapeCapture(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      cancelDayEdit(true)
    }
    window.addEventListener('keydown', onEscapeCapture, true)
    return () => window.removeEventListener('keydown', onEscapeCapture, true)
  }, [editorIso])

  const displayValue = currentValue || ''
  const visibleText = displayValue || resolvedPlaceholder
  const externalLabelledby = ariaLabelledby ?? rawLabelledBy
  const triggerLabelledby = externalLabelledby
    ? `${externalLabelledby} ${valueId}`
    : undefined
  const triggerLabel = triggerLabelledby
    ? undefined
    : composeAccessibleLabel(ariaLabel || t('date.label'), visibleText)
  const showClear = clearable && Boolean(displayValue) && !disabled && !readonly
  const selectedMonth = selectedDate ? selectedDate.getMonth() : null
  const selectedYear = selectedDate ? selectedDate.getFullYear() : null

  return (
    <div className={cx('relative min-w-0', className)}>
      <YdPopover
        open={isOpen}
        onOpenChange={(next) => {
          if (next && (disabled || readonly)) return
          if (!next) {
            setEditorIso(null)
            setEditorInvalid(false)
          }
          setIsOpen(next)
        }}
        placement="bottom-start"
        ariaLabel={t('date.label')}
        trigger={(attrs) => (
          <div className="relative">
            <div
              ref={triggerRef}
              id={triggerId}
              className={cx('yd-input-shell yd-select-trigger', showClear && 'pr-9')}
              data-size={resolvedSize === 'md' ? undefined : resolvedSize}
              data-invalid={invalid ? 'true' : undefined}
              data-disabled={disabled ? 'true' : undefined}
              data-readonly={readonly ? 'true' : undefined}
              data-open={isOpen ? 'true' : undefined}
              role="combobox"
              tabIndex={disabled ? -1 : 0}
              aria-label={triggerLabel}
              aria-labelledby={triggerLabelledby}
              aria-describedby={ariaDescribedby}
              aria-invalid={invalid || undefined}
              aria-required={required || undefined}
              aria-keyshortcuts={clearable && displayValue ? 'Delete Control+Backspace' : undefined}
              aria-haspopup={attrs['aria-haspopup']}
              aria-expanded={attrs['aria-expanded']}
              aria-controls={attrs['aria-controls']}
              aria-disabled={attrs['aria-disabled']}
              onClick={(event) => {
                if (disabled || readonly) return
                attrs.onClick?.(event as unknown as ReactMouseEvent<HTMLButtonElement>)
              }}
              onKeyDown={(event) => onTriggerKeyDown(event, attrs.onKeyDown)}
            >
              <YdIcon name="calendar" size={15} decorative className="text-subtle" />
              <span
                id={valueId}
                className={cx(
                  'min-w-0 flex-1 truncate text-sm',
                  displayValue ? 'text-foreground' : 'text-subtle',
                )}
              >
                {displayValue || resolvedPlaceholder}
              </span>
            </div>
            {showClear && (
              <button
                type="button"
                className="yd-affix absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5"
                aria-label={t('date.clear')}
                tabIndex={-1}
                onClick={clear}
              >
                <YdIcon name="circle-x" size={14} decorative />
              </button>
            )}
          </div>
        )}
      >
        <div ref={panelRef}>
          <div className="flex items-center justify-between gap-1 px-2 pb-1 pt-2">
            {viewMode === 'days' ? (
              <>
                <button
                  type="button"
                  className="yd-page-btn"
                  aria-label={t('date.previous_month')}
                  onClick={() => changeMonth(-1)}
                >
                  <YdIcon name="chevron-left" size={16} decorative />
                </button>
                <button
                  type="button"
                  className="text-sm font-semibold"
                  aria-label={t('date.choose_month')}
                  onClick={() => {
                    setFocusedMonth(viewMonth)
                    setViewMode('months')
                    focusSelector(`[data-month="${viewMonth}"]`)
                  }}
                >
                  <span aria-live="polite">{monthLabel}</span>
                </button>
                <button
                  type="button"
                  className="yd-page-btn"
                  aria-label={t('date.next_month')}
                  onClick={() => changeMonth(1)}
                >
                  <YdIcon name="chevron-right" size={16} decorative />
                </button>
              </>
            ) : viewMode === 'months' ? (
              <>
                <button
                  type="button"
                  className="yd-page-btn"
                  aria-label={t('common.previous')}
                  onClick={() => changeViewYear(-1)}
                >
                  <YdIcon name="chevron-left" size={16} decorative />
                </button>
                <button
                  type="button"
                  className="text-sm font-semibold"
                  aria-label={t('date.choose_year')}
                  onClick={() => {
                    setFocusedYear(viewYear)
                    setViewMode('years')
                    focusSelector(`[data-year="${viewYear}"]`)
                  }}
                >
                  {viewYear}
                </button>
                <button
                  type="button"
                  className="yd-page-btn"
                  aria-label={t('common.next')}
                  onClick={() => changeViewYear(1)}
                >
                  <YdIcon name="chevron-right" size={16} decorative />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="yd-page-btn"
                  aria-label={t('common.previous')}
                  onClick={() => changeDecade(-1)}
                >
                  <YdIcon name="chevron-left" size={16} decorative />
                </button>
                <span className="text-sm font-semibold" aria-live="polite">
                  {decadeStart}–{decadeStart + 11}
                </span>
                <button
                  type="button"
                  className="yd-page-btn"
                  aria-label={t('common.next')}
                  onClick={() => changeDecade(1)}
                >
                  <YdIcon name="chevron-right" size={16} decorative />
                </button>
              </>
            )}
          </div>

          {viewMode === 'days' && (
            <>
              <div className="yd-calendar-weekdays" aria-hidden="true">
                {weekdays.map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>
              <div
                className="yd-calendar-grid"
                role="grid"
                aria-label={monthLabel}
                onKeyDown={onDayGridKeyDown}
              >
                {weeks.map((week, weekIndex) => (
                  <div key={weekIndex} role="row" className="contents">
                    {week.map((cell) =>
                      editorIso === cell.iso ? (
                        <div
                          key={cell.iso}
                          className="yd-calendar-day relative p-0"
                          role="gridcell"
                          data-date={cell.iso}
                          data-editing="true"
                          data-outside={cell.inMonth ? undefined : 'true'}
                          data-selected={cell.selected ? 'true' : undefined}
                          data-today={cell.today ? 'true' : undefined}
                          aria-selected={cell.selected}
                          aria-current={cell.today ? 'date' : undefined}
                          aria-label={cell.label}
                          tabIndex={-1}
                        >
                          <input
                            ref={editorRef}
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            className={cx(
                              'h-full w-full min-w-0 bg-transparent p-0 text-center text-[0.8125rem] tabular-nums focus-visible:outline-2 focus-visible:outline-primary',
                              editorInvalid && 'text-danger',
                            )}
                            value={editorValue}
                            aria-label={`${cell.label}, ${t('common.edit')}`}
                            aria-invalid={editorInvalid || undefined}
                            aria-describedby={editorInvalid ? editorErrorId : undefined}
                            onChange={(event) => {
                              setEditorValue(event.target.value)
                              setEditorInvalid(false)
                            }}
                            onKeyDown={onDayEditorKeyDown}
                            onClick={(event) => event.stopPropagation()}
                            onBlur={() => {
                              if (editorIso !== null) cancelDayEdit()
                            }}
                          />
                          {editorInvalid && (
                            <span id={editorErrorId} className="sr-only" role="alert">
                              {t('input.invalid')}
                            </span>
                          )}
                        </div>
                      ) : (
                        <button
                          key={cell.iso}
                          type="button"
                          className="yd-calendar-day"
                          role="gridcell"
                          data-date={cell.iso}
                          data-outside={cell.inMonth ? undefined : 'true'}
                          data-selected={cell.selected ? 'true' : undefined}
                          data-today={cell.today ? 'true' : undefined}
                          aria-selected={cell.selected}
                          aria-current={cell.today ? 'date' : undefined}
                          aria-label={cell.label}
                          disabled={cell.disabled}
                          tabIndex={tabbableIso === cell.iso ? 0 : -1}
                          onClick={() => selectDate(cell.date)}
                          onFocus={() => setFocusedIso(cell.iso)}
                        >
                          {cell.date.getDate()}
                        </button>
                      ),
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {viewMode === 'months' && (
            <div
              className="yd-calendar-grid"
              role="grid"
              aria-label={t('date.choose_month')}
              onKeyDown={onMonthGridKeyDown}
            >
              {monthRows.map((row, rowIndex) => (
                <div key={rowIndex} role="row" className="contents">
                  {row.map((month) => (
                    <button
                      key={month}
                      type="button"
                      className="yd-calendar-day"
                      role="gridcell"
                      data-month={month}
                      data-selected={selectedMonth === month && selectedYear === viewYear ? 'true' : undefined}
                      aria-selected={selectedMonth === month && selectedYear === viewYear}
                      aria-label={monthNames[month]?.long ?? String(month + 1)}
                      tabIndex={focusedMonth === month ? 0 : -1}
                      onClick={() => chooseMonth(month)}
                      onFocus={() => setFocusedMonth(month)}
                    >
                      {monthNames[month]?.short ?? String(month + 1)}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {viewMode === 'years' && (
            <div
              className="yd-calendar-grid"
              role="grid"
              aria-label={t('date.choose_year')}
              onKeyDown={onYearGridKeyDown}
            >
              {yearRows.map((row, rowIndex) => (
                <div key={rowIndex} role="row" className="contents">
                  {row.map((year) => (
                    <button
                      key={year}
                      type="button"
                      className="yd-calendar-day"
                      role="gridcell"
                      data-year={year}
                      data-selected={selectedYear === year ? 'true' : undefined}
                      aria-selected={selectedYear === year}
                      aria-label={String(year)}
                      tabIndex={focusedYear === year ? 0 : -1}
                      onClick={() => chooseYear(year)}
                      onFocus={() => setFocusedYear(year)}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border px-2 py-1.5">
            <button type="button" className="yd-menu-item min-h-7 w-auto px-2" onClick={selectToday}>
              {t('common.today')}
            </button>
            {clearable && displayValue && (
              <button
                type="button"
                className="yd-menu-item min-h-7 w-auto px-2 text-subtle"
                onClick={clear}
              >
                {t('date.clear')}
              </button>
            )}
          </div>
        </div>
      </YdPopover>
      {name && <input type="hidden" name={name} value={displayValue} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Time picker | 时间选择器
// ---------------------------------------------------------------------------

export interface YdTimePickerProps {
  /** Controlled time value (`HH:mm` or `HH:mm:ss`); omit for uncontrolled usage. | 受控时间值；省略时使用非受控模式。 */
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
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
  ariaLabelledby?: string
  ariaDescribedby?: string
  'aria-labelledby'?: string
  id?: string
  name?: string
  className?: string
}

type TimeColumn = 'hour' | 'minute' | 'second'

const TIME_COLUMNS: TimeColumn[] = ['hour', 'minute', 'second']
const HOURS = Array.from({ length: 24 }, (_, index) => index)

export function YdTimePicker({
  value,
  defaultValue,
  onChange,
  size,
  withSeconds = false,
  step = 1,
  min,
  max,
  placeholder,
  disabled = false,
  readonly = false,
  invalid = false,
  required = false,
  clearable = true,
  ariaLabel,
  ariaLabelledby,
  ariaDescribedby,
  'aria-labelledby': rawLabelledBy,
  id,
  name,
  className,
}: YdTimePickerProps) {
  const { t } = useYdI18n()
  const resolvedSize = useYdSize(size)
  const autoId = useId()
  const triggerId = id ?? `yd-time-${autoId.replace(/:/g, '')}`
  const valueId = `${triggerId}-value`
  const triggerRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [internalValue, setInternalValue] = useState(defaultValue ?? '')
  const [isOpen, setIsOpen] = useState(false)
  const [activeValues, setActiveValues] = useState<Record<TimeColumn, number | null>>({
    hour: null,
    minute: null,
    second: null,
  })
  // F2 edits one option at a time through a numeric input rendered outside the listboxes.
  // F2 通过一个位于 listbox 之外的数字输入框一次编辑一个选项。
  const [editor, setEditor] = useState<{ column: TimeColumn; value: number } | null>(null)
  const [editorValue, setEditorValue] = useState('')
  const [editorInvalid, setEditorInvalid] = useState(false)
  const editorRef = useRef<HTMLInputElement | null>(null)
  const editorInputId = `${triggerId}-edit`
  const editorErrorId = `${triggerId}-edit-error`

  const currentValue = value !== undefined ? value : internalValue
  const parts = parseTimeValue(currentValue)
  const display = parts ? formatTimeParts(parts, withSeconds) : ''
  const resolvedPlaceholder = placeholder ?? t('time.placeholder')
  const visibleText = display || resolvedPlaceholder
  const externalLabelledby = ariaLabelledby ?? rawLabelledBy
  const triggerLabelledby = externalLabelledby
    ? `${externalLabelledby} ${valueId}`
    : undefined
  const triggerLabel = triggerLabelledby
    ? undefined
    : composeAccessibleLabel(ariaLabel || t('time.placeholder'), visibleText)
  const showClear = clearable && Boolean(display) && !disabled && !readonly
  const minutes = useMemo(() => steppedValues(step), [step])
  const seconds = minutes
  const minSeconds = (() => {
    const parsed = parseTimeValue(min)
    return parsed ? toSeconds(parsed) : null
  })()
  const maxSeconds = (() => {
    const parsed = parseTimeValue(max)
    return parsed ? toSeconds(parsed) : null
  })()

  function boundCheck(next: TimeParts): boolean {
    const total = toSeconds(next)
    if (minSeconds !== null && total < minSeconds) return false
    if (maxSeconds !== null && total > maxSeconds) return false
    return true
  }

  // Hour availability ignores the not-yet-chosen minutes; minute/second availability uses the
  // chosen hour so users never select an option that cannot satisfy the bounds.
  // 小时可用性忽略尚未选择的分钟；分/秒按已选小时判断，避免用户选中无法满足边界的选项。
  function hourInRange(hour: number): boolean {
    const earliest = hour * 3600
    const latest = earliest + 3599
    if (minSeconds !== null && latest < minSeconds) return false
    if (maxSeconds !== null && earliest > maxSeconds) return false
    return true
  }

  function minuteInRange(minute: number): boolean {
    const current = parts ?? { hour: 0, minute: 0, second: 0 }
    const earliest = current.hour * 3600 + minute * 60
    const latest = earliest + (withSeconds ? 59 : 0)
    if (minSeconds !== null && latest < minSeconds) return false
    if (maxSeconds !== null && earliest > maxSeconds) return false
    return true
  }

  function secondInRange(second: number): boolean {
    const current = parts ?? { hour: 0, minute: 0, second: 0 }
    const total = current.hour * 3600 + current.minute * 60 + second
    if (minSeconds !== null && total < minSeconds) return false
    if (maxSeconds !== null && total > maxSeconds) return false
    return true
  }

  function columnValues(column: TimeColumn): number[] {
    if (column === 'hour') return HOURS
    if (column === 'minute') return minutes
    return seconds
  }

  function columnAvailable(column: TimeColumn, option: number): boolean {
    if (column === 'hour') return hourInRange(option)
    if (column === 'minute') return minuteInRange(option)
    return secondInRange(option)
  }

  function selectedColumnValue(column: TimeColumn): number | null {
    return parts ? parts[column] : null
  }

  function firstAvailable(column: TimeColumn): number | null {
    return columnValues(column).find((option) => columnAvailable(column, option)) ?? null
  }

  function tabbableValue(column: TimeColumn): number | null {
    const values = columnValues(column)
    const active = activeValues[column]
    if (active !== null && values.includes(active) && columnAvailable(column, active)) return active
    const selected = selectedColumnValue(column)
    if (selected !== null && values.includes(selected) && columnAvailable(column, selected)) {
      return selected
    }
    return firstAvailable(column)
  }

  function isOptionSelected(column: TimeColumn, option: number): boolean {
    const active = activeValues[column]
    if (active !== null) {
      if (active === option && columnAvailable(column, active)) return true
      if (columnAvailable(column, active)) return false
    }
    return selectedColumnValue(column) === option
  }

  function setActive(column: TimeColumn, option: number): void {
    setActiveValues((current) => ({ ...current, [column]: option }))
  }

  function focusOption(column: TimeColumn, option: number): void {
    panelRef.current
      ?.querySelector<HTMLElement>(`[data-col="${column}"][data-value="${option}"]`)
      ?.focus()
  }

  function columnLabel(column: TimeColumn): string {
    if (column === 'hour') return t('time.hour')
    if (column === 'minute') return t('time.minute')
    return t('time.second')
  }

  function resetOptionEdit(): void {
    setEditor(null)
    setEditorValue('')
    setEditorInvalid(false)
  }

  function startOptionEdit(column: TimeColumn, option: number): void {
    if (disabled || readonly || editor !== null) return
    if (!columnAvailable(column, option)) return
    setEditor({ column, value: option })
    setEditorValue(pad2(option))
    setEditorInvalid(false)
  }

  function restoreOptionFocus(column: TimeColumn): void {
    requestAnimationFrame(() => {
      const option = tabbableValue(column)
      if (option !== null) {
        setActive(column, option)
        focusOption(column, option)
        return
      }
      panelRef.current
        ?.querySelector<HTMLElement>(`[data-col="${column}"][tabindex="0"]`)
        ?.focus()
    })
  }

  function cancelOptionEdit(restoreFocus = false): void {
    const target = editor
    if (!target) return
    resetOptionEdit()
    if (restoreFocus) restoreOptionFocus(target.column)
  }

  // Enter commits the numeric value but keeps the popover open so column navigation can continue.
  // Enter 提交数值但保持弹层打开，以便继续使用列导航。
  function commitOptionEdit(): void {
    const target = editor
    if (!target) return
    const raw = editorValue.trim()
    const maximum = target.column === 'hour' ? 23 : 59
    if (!/^\d{1,2}$/.test(raw) || Number(raw) > maximum) {
      setEditorInvalid(true)
      return
    }
    const option = Number(raw)
    const base = parts ?? { hour: 0, minute: 0, second: 0 }
    const next: TimeParts = { ...base, [target.column]: option }
    if (!withSeconds) next.second = 0
    if (!boundCheck(next)) {
      setEditorInvalid(true)
      return
    }
    const text = formatTimeParts(next, withSeconds)
    if (value === undefined) setInternalValue(text)
    onChange?.(text)
    resetOptionEdit()
    requestAnimationFrame(() => {
      if (columnValues(target.column).includes(option)) {
        setActive(target.column, option)
        focusOption(target.column, option)
      } else {
        restoreOptionFocus(target.column)
      }
    })
  }

  function onEditorKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      commitOptionEdit()
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      cancelOptionEdit(true)
    }
  }

  useEffect(() => {
    if (!editor) return
    const frame = requestAnimationFrame(() => {
      editorRef.current?.focus()
      editorRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [editor])

  // The popover listens for Escape at document capture; a window capture guard cancels the
  // editor first and stops the panel from closing.
  // 弹层在 document 捕获阶段监听 Escape；window 捕获守卫先取消编辑并阻止弹层关闭。
  useEffect(() => {
    if (!editor) return
    function onEscapeCapture(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      cancelOptionEdit(true)
    }
    window.addEventListener('keydown', onEscapeCapture, true)
    return () => window.removeEventListener('keydown', onEscapeCapture, true)
  }, [editor])

  function nextAvailableIndex(column: TimeColumn, start: number, direction: 1 | -1): number {
    const values = columnValues(column)
    for (let index = start; index >= 0 && index < values.length; index += direction) {
      if (columnAvailable(column, values[index])) return index
    }
    return -1
  }

  function adjacentColumn(column: TimeColumn, direction: 1 | -1): TimeColumn | null {
    const visible = withSeconds ? TIME_COLUMNS : TIME_COLUMNS.slice(0, 2)
    return visible[visible.indexOf(column) + direction] ?? null
  }

  function moveToColumn(column: TimeColumn, direction: 1 | -1): void {
    const target = adjacentColumn(column, direction)
    if (!target) return
    const option = tabbableValue(target)
    if (option === null) return
    setActive(target, option)
    focusOption(target, option)
  }

  function onColumnKeyDown(column: TimeColumn, event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (disabled || readonly) return
    const values = columnValues(column)
    if (values.length === 0) return
    if (event.key === 'F2') {
      event.preventDefault()
      const element = event.target instanceof HTMLElement ? event.target : null
      const raw = element?.closest<HTMLElement>('[role="option"][data-value]')?.dataset.value
      const option = raw !== undefined && raw !== '' ? Number(raw) : tabbableValue(column)
      if (option !== null) startOptionEdit(column, option)
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      moveToColumn(column, event.key === 'ArrowRight' ? 1 : -1)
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
    const option = values[nextIndex]
    setActive(column, option)
    focusOption(column, option)
  }

  function commit(column: TimeColumn, option: number): void {
    if (disabled || readonly) return
    const base = parts ?? { hour: 0, minute: 0, second: 0 }
    const next: TimeParts = { ...base, [column]: option }
    if (!withSeconds) next.second = 0
    if (!boundCheck(next)) return
    const text = formatTimeParts(next, withSeconds)
    if (value === undefined) setInternalValue(text)
    onChange?.(text)
    setActive(column, option)
    const lastColumn = withSeconds ? 'second' : 'minute'
    if (column === lastColumn) closeAndFocus()
  }

  function closeAndFocus(): void {
    resetOptionEdit()
    setIsOpen(false)
    requestAnimationFrame(() => triggerRef.current?.focus())
  }

  function clear(): void {
    if (disabled || readonly) return
    if (value === undefined) setInternalValue('')
    onChange?.('')
    closeAndFocus()
  }

  function setNow(): void {
    if (disabled || readonly) return
    const now = new Date()
    const safeStep = Math.max(1, Math.min(59, Math.floor(Number.isFinite(step) ? step : 1)))
    const next: TimeParts = {
      hour: now.getHours(),
      minute: Math.floor(now.getMinutes() / safeStep) * safeStep,
      second: withSeconds ? now.getSeconds() : 0,
    }
    if (!boundCheck(next)) return
    const text = formatTimeParts(next, withSeconds)
    if (value === undefined) setInternalValue(text)
    onChange?.(text)
    closeAndFocus()
  }

  function onTriggerKeyDown(
    event: ReactKeyboardEvent<HTMLDivElement>,
    external?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void,
  ): void {
    if (disabled || readonly) return
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault()
        closeAndFocus()
      }
    } else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setIsOpen(true)
    } else if (
      clearable &&
      display &&
      (event.key === 'Delete' || (event.key === 'Backspace' && (event.ctrlKey || event.metaKey)))
    ) {
      event.preventDefault()
      clear()
    }
    external?.(event as unknown as ReactKeyboardEvent<HTMLButtonElement>)
  }

  useEffect(() => {
    if (!isOpen) {
      resetOptionEdit()
      return
    }
    setActiveValues({ hour: null, minute: null, second: null })
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return
      panel
        .querySelector<HTMLElement>(`[data-col="hour"][tabindex="0"]:not(:disabled)`)
        ?.focus()
      const selectedOptions = panel.querySelectorAll<HTMLElement>('[data-selected="true"]')
      selectedOptions.forEach((element) => element.scrollIntoView?.({ block: 'center' }))
    })
    return () => cancelAnimationFrame(frame)
    // Reset roving state only when opening; commits keep the active option under the user's finger.
    // 仅在打开时重置漫游状态；确认选项后保留用户当前的活动项。
  }, [isOpen])

  return (
    <div className={cx('relative min-w-0', className)}>
      <YdPopover
        open={isOpen}
        onOpenChange={(next) => {
          if (next && (disabled || readonly)) return
          if (!next) resetOptionEdit()
          setIsOpen(next)
        }}
        placement="bottom-start"
        ariaLabel={t('time.placeholder')}
        trigger={(attrs) => (
          <div className="relative">
            <div
              ref={triggerRef}
              id={triggerId}
              className={cx('yd-input-shell yd-select-trigger', showClear && 'pr-9')}
              data-size={resolvedSize === 'md' ? undefined : resolvedSize}
              data-invalid={invalid ? 'true' : undefined}
              data-disabled={disabled ? 'true' : undefined}
              data-readonly={readonly ? 'true' : undefined}
              data-open={isOpen ? 'true' : undefined}
              role="combobox"
              tabIndex={disabled ? -1 : 0}
              aria-label={triggerLabel}
              aria-labelledby={triggerLabelledby}
              aria-describedby={ariaDescribedby}
              aria-invalid={invalid || undefined}
              aria-required={required || undefined}
              aria-keyshortcuts={clearable && display ? 'Delete Control+Backspace' : undefined}
              aria-haspopup={attrs['aria-haspopup']}
              aria-expanded={attrs['aria-expanded']}
              aria-controls={attrs['aria-controls']}
              aria-disabled={attrs['aria-disabled']}
              onClick={(event) => {
                if (disabled || readonly) return
                attrs.onClick?.(event as unknown as ReactMouseEvent<HTMLButtonElement>)
              }}
              onKeyDown={(event) => onTriggerKeyDown(event, attrs.onKeyDown)}
            >
              <YdIcon name="clock" size={15} decorative className="text-subtle" />
              <span
                id={valueId}
                className={cx(
                  'min-w-0 flex-1 truncate text-sm',
                  display ? 'text-foreground' : 'text-subtle',
                )}
              >
                {display || resolvedPlaceholder}
              </span>
            </div>
            {showClear && (
              <button
                type="button"
                className="yd-affix absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5"
                aria-label={t('common.clear')}
                tabIndex={-1}
                onClick={clear}
              >
                <YdIcon name="circle-x" size={14} decorative />
              </button>
            )}
          </div>
        )}
      >
        <div ref={panelRef}>
          {editor && (
            <div
              className="flex items-center gap-2 border-b border-border px-2 py-1.5"
              data-editing="true"
            >
              <label htmlFor={editorInputId} className="text-xs font-semibold text-subtle">
                {columnLabel(editor.column)}
              </label>
              <input
                ref={editorRef}
                id={editorInputId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                className={cx(
                  'h-7 w-16 rounded-control border bg-surface px-2 text-center text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary',
                  editorInvalid ? 'border-danger text-danger' : 'border-border-strong',
                )}
                value={editorValue}
                aria-label={`${columnLabel(editor.column)}, ${t('common.edit')}`}
                aria-invalid={editorInvalid || undefined}
                aria-describedby={editorInvalid ? editorErrorId : undefined}
                onChange={(event) => {
                  setEditorValue(event.target.value)
                  setEditorInvalid(false)
                }}
                onKeyDown={onEditorKeyDown}
                onBlur={() => {
                  if (editor) cancelOptionEdit()
                }}
              />
              {editorInvalid && (
                <span id={editorErrorId} className="text-xs text-danger" role="alert">
                  {t('input.invalid')}
                </span>
              )}
            </div>
          )}
          <div className="yd-time-columns">
            <div className="yd-time-column">
              <p className="yd-menu-label">{t('time.hour')}</p>
              <div
                className="yd-time-scroll"
                role="listbox"
                aria-label={t('time.hour')}
                onKeyDown={(event) => onColumnKeyDown('hour', event)}
              >
                {HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    className="yd-time-option"
                    role="option"
                    data-col="hour"
                    data-value={hour}
                    data-selected={isOptionSelected('hour', hour) ? 'true' : undefined}
                    aria-selected={isOptionSelected('hour', hour)}
                    tabIndex={tabbableValue('hour') === hour ? 0 : -1}
                    disabled={!hourInRange(hour)}
                    onClick={() => commit('hour', hour)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        commit('hour', hour)
                      }
                    }}
                  >
                    {pad2(hour)}
                  </button>
                ))}
              </div>
            </div>
            <div className="yd-time-column">
              <p className="yd-menu-label">{t('time.minute')}</p>
              <div
                className="yd-time-scroll"
                role="listbox"
                aria-label={t('time.minute')}
                onKeyDown={(event) => onColumnKeyDown('minute', event)}
              >
                {minutes.map((minute) => (
                  <button
                    key={minute}
                    type="button"
                    className="yd-time-option"
                    role="option"
                    data-col="minute"
                    data-value={minute}
                    data-selected={isOptionSelected('minute', minute) ? 'true' : undefined}
                    aria-selected={isOptionSelected('minute', minute)}
                    tabIndex={tabbableValue('minute') === minute ? 0 : -1}
                    disabled={!minuteInRange(minute)}
                    onClick={() => commit('minute', minute)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        commit('minute', minute)
                      }
                    }}
                  >
                    {pad2(minute)}
                  </button>
                ))}
              </div>
            </div>
            {withSeconds && (
              <div className="yd-time-column">
                <p className="yd-menu-label">{t('time.second')}</p>
                <div
                  className="yd-time-scroll"
                  role="listbox"
                  aria-label={t('time.second')}
                  onKeyDown={(event) => onColumnKeyDown('second', event)}
                >
                  {seconds.map((second) => (
                    <button
                      key={second}
                      type="button"
                      className="yd-time-option"
                      role="option"
                      data-col="second"
                      data-value={second}
                      data-selected={isOptionSelected('second', second) ? 'true' : undefined}
                      aria-selected={isOptionSelected('second', second)}
                      tabIndex={tabbableValue('second') === second ? 0 : -1}
                      disabled={!secondInRange(second)}
                      onClick={() => commit('second', second)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          commit('second', second)
                        }
                      }}
                    >
                      {pad2(second)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-border px-2 py-1.5">
            <button type="button" className="yd-menu-item min-h-7 w-auto px-2" onClick={setNow}>
              {t('time.now')}
            </button>
            {clearable && display && (
              <button
                type="button"
                className="yd-menu-item min-h-7 w-auto px-2 text-subtle"
                onClick={clear}
              >
                {t('common.clear')}
              </button>
            )}
          </div>
        </div>
      </YdPopover>
      {name && <input type="hidden" name={name} value={display} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Checkbox group | 复选框组
// ---------------------------------------------------------------------------

export interface YdCheckboxGroupOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

export interface YdCheckboxGroupProps {
  options: YdCheckboxGroupOption[]
  /** Controlled selected values; omit for uncontrolled usage. | 受控选中值；省略时使用非受控模式。 */
  value?: string[]
  defaultValue?: string[]
  onChange?: (values: string[]) => void
  label?: string
  ariaLabel?: string
  hideLabel?: boolean
  direction?: 'row' | 'column'
  disabled?: boolean
  readonly?: boolean
  showSelectAll?: boolean
  invalid?: boolean
  required?: boolean
  error?: string
  name?: string
  ariaDescribedby?: string
  className?: string
  children?: ReactNode
}

export function YdCheckboxGroup({
  options,
  value,
  defaultValue,
  onChange,
  label,
  ariaLabel,
  hideLabel = false,
  direction = 'column',
  disabled = false,
  readonly = false,
  showSelectAll = false,
  invalid = false,
  required = false,
  error,
  name,
  ariaDescribedby,
  className,
  children,
}: YdCheckboxGroupProps) {
  const { t } = useYdI18n()
  const autoId = useId()
  const labelId = `yd-checkbox-group-${autoId.replace(/:/g, '')}`
  const errorId = `${labelId}-error`
  const requiredHintId = `${labelId}-required`
  const [internalValue, setInternalValue] = useState<string[]>(defaultValue ?? [])
  const currentValue = value ?? internalValue
  const selected = useMemo(() => new Set(currentValue), [currentValue])
  const enabledValues = useMemo(
    () => options.filter((option) => !option.disabled).map((option) => option.value),
    [options],
  )
  const allSelected =
    enabledValues.length > 0 && enabledValues.every((option) => selected.has(option))
  const someSelected = enabledValues.some((option) => selected.has(option)) && !allSelected
  const describedBy =
    [ariaDescribedby, required ? requiredHintId : '', error ? errorId : '']
      .filter(Boolean)
      .join(' ') || undefined

  function commit(next: string[]): void {
    if (value === undefined) setInternalValue(next)
    onChange?.(next)
  }

  function toggle(option: string, checked: boolean): void {
    if (disabled || readonly) return
    const next = new Set(currentValue)
    if (checked) next.add(option)
    else next.delete(option)
    commit([...next])
  }

  function toggleAll(checked: boolean): void {
    if (disabled || readonly) return
    const next = new Set(currentValue)
    for (const option of enabledValues) {
      if (checked) next.add(option)
      else next.delete(option)
    }
    commit([...next])
  }

  return (
    <fieldset
      className={cx('m-0 min-w-0 border-0 p-0', className)}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      data-invalid={invalid ? 'true' : undefined}
      data-required={required || undefined}
      data-readonly={readonly || undefined}
    >
      {label && (
        <legend id={labelId} className={cx('yd-label mb-2', hideLabel && 'sr-only')}>
          {label}
        </legend>
      )}
      {required && (
        // `aria-required` is unsupported on fieldset/group, so the hint carries the requirement.
        // fieldset/group 不支持 `aria-required`，因此由提示文本说明必填。
        <span id={requiredHintId} className="sr-only">
          {t('common.required_hint')}
        </span>
      )}
      <div
        className={cx('flex gap-2', direction === 'row' ? 'flex-row flex-wrap' : 'flex-col')}
        role="group"
        aria-labelledby={label ? labelId : undefined}
        aria-label={!label ? ariaLabel : undefined}
        data-readonly={readonly || undefined}
      >
        {showSelectAll && (
          <YdCheckbox
            checked={allSelected}
            indeterminate={someSelected}
            label={t('checkbox.select_all')}
            disabled={disabled || readonly || enabledValues.length === 0}
            onChange={toggleAll}
          />
        )}
        {options.map((option) => (
          <div key={option.value} className="flex flex-col gap-0.5">
            <YdCheckbox
              checked={selected.has(option.value)}
              label={option.label}
              name={name}
              disabled={disabled || option.disabled}
              readonly={readonly}
              ariaLabel={option.label}
              aria-describedby={option.description ? `${labelId}-${option.value}` : undefined}
              onChange={(checked) => toggle(option.value, checked)}
            />
            {option.description && (
              <span id={`${labelId}-${option.value}`} className="pl-6 text-xs text-subtle">
                {option.description}
              </span>
            )}
          </div>
        ))}
        {children}
      </div>
      {error && (
        <p id={errorId} className="yd-error-text mt-1" role="alert">
          <YdIcon name="circle-exclamation-point" size={13} decorative className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </fieldset>
  )
}