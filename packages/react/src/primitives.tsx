/*
 * React primitives sharing the YD CSS layer and headless behaviour.
 * 与 YD CSS 层及无头行为共享的 React 基础组件。
 */
import {
  computePosition,
  cx,
  filterFuzzy,
  type PositionResult,
  type VirtualItem,
} from '@yd-uikit/headless'
import {
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { YdIcon } from './icon'
import { useYdConfig, useYdI18n } from './provider'
import {
  SELECT_VIRTUAL_DESCRIPTION_ROW_HEIGHT,
  SELECT_VIRTUAL_LIST_PADDING,
  SELECT_VIRTUAL_SINGLE_ROW_HEIGHT,
  SELECT_VIRTUAL_THRESHOLD,
  SELECT_VIRTUAL_TOUCH_ROW_HEIGHT,
  useCoarsePointer,
  useSelectVirtualizer,
} from './useSelectVirtualizer'
import type {
  YdButtonVariant,
  YdSelectOption,
  YdSize,
  YdTone,
} from './types'

function iconSize(size: YdSize): number {
  if (size === 'xs' || size === 'sm') return 14
  if (size === 'lg' || size === 'xl') return 18
  return 16
}

// ---------------------------------------------------------------------------
// Button, spinner, badge, avatar and tag
// ---------------------------------------------------------------------------

export interface YdButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: YdButtonVariant
  tone?: YdTone
  size?: YdSize
  icon?: string
  iconOnly?: boolean
  loading?: boolean
  block?: boolean
}

export const YdButton = forwardRef<HTMLButtonElement, YdButtonProps>(function YdButton(
  {
    variant = 'solid',
    tone = 'primary',
    size = 'md',
    icon,
    iconOnly = false,
    loading = false,
    block = false,
    children,
    className,
    disabled,
    type = 'button',
    onClick,
    ...rest
  },
  ref,
) {
  const isIconOnly = iconOnly || (!children && Boolean(icon))
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={cx('yd-btn', className)}
      data-variant={variant}
      data-tone={tone}
      data-size={size}
      data-icon-only={isIconOnly ? 'true' : undefined}
      data-block={block ? 'true' : undefined}
      data-loading={loading ? 'true' : undefined}
      disabled={disabled}
      aria-busy={loading || undefined}
      onClick={(event) => {
        if (disabled || loading) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        onClick?.(event)
      }}
    >
      {loading ? (
        <YdSpinner size={iconSize(size)} decorative />
      ) : icon ? (
        <YdIcon name={icon} size={iconSize(size)} decorative />
      ) : null}
      {!isIconOnly && children}
    </button>
  )
})

export function YdSpinner({
  size = 16,
  label,
  decorative = false,
}: {
  size?: number | string
  label?: string
  decorative?: boolean
}) {
  const { t } = useYdI18n()
  const px = typeof size === 'number' ? `${size}px` : size
  return (
    <span
      className="yd-spinner"
      style={{ width: px, height: px }}
      role={decorative ? undefined : 'status'}
      aria-label={decorative ? undefined : label || t('common.loading')}
      aria-hidden={decorative || undefined}
    >
      {label && !decorative ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}

export interface YdBadgeProps {
  count?: number
  max?: number
  dot?: boolean
  showZero?: boolean
  tone?: YdTone
  variant?: 'solid' | 'soft'
  label?: string
  ariaLabel?: string
  className?: string
  children?: ReactNode
}

export function YdBadge({
  count,
  max = 99,
  dot = false,
  showZero = false,
  tone = 'danger',
  variant = 'solid',
  label,
  ariaLabel,
  className,
  children,
}: YdBadgeProps) {
  const hasBadgeData = dot || Boolean(label) || count !== undefined
  const hasAnchor = Boolean(children) && hasBadgeData
  const hasContent = Boolean(children) && !hasAnchor
  const display = count === undefined ? '' : count > max ? `${max}+` : String(count)
  const visible = hasContent || dot || Boolean(label) || (count !== undefined && (count > 0 || showZero))
  const accessible = ariaLabel || label || (dot ? '' : display)
  if (!visible) return <>{children}</>
  const badge = (
    <span
      className={cx('yd-badge', className)}
      data-tone={tone}
      data-variant={variant}
      data-dot={dot ? 'true' : undefined}
      aria-label={accessible || undefined}
      role={accessible ? 'status' : undefined}
    >
      {dot ? null : hasAnchor ? (label || display) : (children ?? label ?? display)}
    </span>
  )
  if (hasAnchor) {
    return (
      <span className="yd-badge-anchor">
        {children}
        {badge}
      </span>
    )
  }
  return badge
}

export function YdAvatar({
  src,
  alt,
  name,
  size = 'md',
  icon = 'user',
  className,
}: {
  src?: string
  alt?: string
  name?: string
  size?: 'sm' | 'md' | 'lg'
  icon?: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  const initials = useMemo(() => {
    const text = name?.trim() ?? ''
    if (!text) return ''
    const parts = text.split(/\s+/)
    if (parts.length > 1) return `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase()
    return text.slice(0, 2).toUpperCase()
  }, [name])
  const label = alt || name || undefined
  return (
    <span className={cx('yd-avatar', className)} data-size={size} role={label ? 'img' : undefined} aria-label={label}>
      {src && !failed ? (
        <img src={src} alt={alt ?? ''} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : initials ? (
        initials
      ) : (
        <YdIcon name={icon} size={size === 'lg' ? 22 : size === 'sm' ? 14 : 18} decorative />
      )}
    </span>
  )
}

export function YdTag({
  icon,
  closable,
  closeLabel,
  onClose,
  children,
  className,
}: {
  icon?: string
  closable?: boolean
  closeLabel?: string
  onClose?: () => void
  children: ReactNode
  className?: string
}) {
  const { t } = useYdI18n()
  const resolvedCloseLabel = closeLabel || t('common.remove')
  return (
    <span className={cx('yd-tag', className)}>
      {icon && <YdIcon name={icon} size={12} decorative />}
      {children}
      {closable && (
        <button
          type="button"
          className="inline-grid size-4 place-items-center rounded-sm text-subtle"
          aria-label={resolvedCloseLabel}
          onClick={onClose}
        >
          <YdIcon name="x" size={12} decorative />
        </button>
      )}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Progress and skeleton
// ---------------------------------------------------------------------------

export function YdProgress({
  value = 0,
  max = 100,
  indeterminate = false,
  tone = 'primary',
  size = 'md',
  label,
  showValue = false,
}: {
  value?: number
  max?: number
  indeterminate?: boolean
  tone?: YdTone
  size?: 'sm' | 'md' | 'lg'
  label?: string
  showValue?: boolean
}) {
  const { t } = useYdI18n()
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return (
    <div className="flex w-full flex-col gap-1">
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span>{label}</span>
          {showValue && <span className="yd-numeric ml-auto">{Math.round(percent)}%</span>}
        </div>
      )}
      <div
        className="yd-progress"
        data-size={size}
        data-tone={tone}
        data-indeterminate={indeterminate ? 'true' : undefined}
        role="progressbar"
        aria-label={label || t('progress.label')}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={indeterminate ? undefined : value}
        aria-valuetext={indeterminate ? t('progress.indeterminate') : `${Math.round(percent)}%`}
      >
        <div
          className="yd-progress-bar"
          style={indeterminate ? undefined : { width: `${percent}%` }}
        />
      </div>
    </div>
  )
}

export function YdSkeleton({
  width = '100%',
  height = 12,
  lines = 1,
  circle = false,
}: {
  width?: string | number
  height?: string | number
  lines?: number
  circle?: boolean
}) {
  const toSize = (value: string | number) => (typeof value === 'number' ? `${value}px` : value)
  const style = {
    width: circle ? toSize(height) : toSize(width),
    height: toSize(height),
    borderRadius: circle ? '50%' : undefined,
  }
  return (
    <div className={lines > 1 ? 'flex flex-col gap-2' : undefined} aria-hidden="true">
      {Array.from({ length: Math.max(1, lines) }, (_, index) => (
        <span
          key={index}
          className="yd-skeleton"
          style={index === lines - 1 && lines > 1 ? { ...style, width: '65%' } : style}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inputs and form field
// ---------------------------------------------------------------------------

export interface YdInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'size'> {
  value?: string | number | null
  onChange?: (value: string) => void
  size?: YdSize
  invalid?: boolean
  clearable?: boolean
  showPasswordToggle?: boolean
  loading?: boolean
  prefixIcon?: string
  suffixIcon?: string
  showCounter?: boolean
  ariaLabel?: string
  ariaDescribedby?: string
}

export const YdInput = forwardRef<HTMLInputElement, YdInputProps>(function YdInput(
  {
    value,
    onChange,
    size = 'md',
    invalid = false,
    clearable = false,
    showPasswordToggle = false,
    loading = false,
    prefixIcon,
    suffixIcon,
    showCounter = false,
    maxLength,
    type = 'text',
    disabled,
    readOnly,
    className,
    id,
    ariaLabel,
    ariaDescribedby,
    'aria-describedby': rawDescribedBy,
    ...rest
  },
  ref,
) {
  const { t } = useYdI18n()
  const autoId = useId()
  const inputId = id ?? `yd-input-${autoId}`
  const describedBy = ariaDescribedby ?? rawDescribedBy
  const [passwordVisible, setPasswordVisible] = useState(false)
  const currentType = type === 'password' && passwordVisible ? 'text' : type
  const hasValue = value !== '' && value !== null && value !== undefined
  const canClear = clearable && !disabled && !readOnly && hasValue
  return (
    <div
      className="yd-input-shell"
      data-size={size === 'md' ? undefined : size}
      data-invalid={invalid ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-readonly={readOnly ? 'true' : undefined}
    >
      {prefixIcon && <YdIcon name={prefixIcon} size={16} decorative className="yd-affix" />}
      <input
        {...rest}
        ref={ref}
        id={inputId}
        className={cx('yd-input', className)}
        type={currentType}
        value={value ?? ''}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange?.(event.target.value)}
      />
      {loading && <YdSpinner size={14} decorative />}
      {canClear && (
        <button
          type="button"
          className="yd-affix rounded-sm p-0.5"
          aria-label={t('input.clear')}
          tabIndex={-1}
          onClick={() => onChange?.('')}
        >
          <YdIcon name="circle-x" size={14} decorative />
        </button>
      )}
      {showPasswordToggle && type === 'password' && (
        <button
          type="button"
          className="yd-affix rounded-sm p-0.5"
          aria-label={passwordVisible ? t('input.hide_password') : t('input.show_password')}
          tabIndex={-1}
          onClick={() => setPasswordVisible((visible) => !visible)}
        >
          <YdIcon name={passwordVisible ? 'eye-off' : 'eye'} size={15} decorative />
        </button>
      )}
      {!showPasswordToggle && suffixIcon && <YdIcon name={suffixIcon} size={16} decorative className="yd-affix" />}
      {showCounter && maxLength !== undefined && (
        <span className="yd-input-counter" data-limit={String(value ?? '').length >= maxLength || undefined}>
          {String(value ?? '').length}/{maxLength}
        </span>
      )}
    </div>
  )
})

export interface YdTextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
  value?: string
  onChange?: (value: string) => void
  invalid?: boolean
  autoResize?: boolean
  maxRows?: number
  showCounter?: boolean
  ariaLabel?: string
  ariaDescribedby?: string
}

export const YdTextarea = forwardRef<HTMLTextAreaElement, YdTextareaProps>(function YdTextarea(
  {
    value = '',
    onChange,
    invalid = false,
    autoResize = false,
    maxRows = 12,
    showCounter = false,
    maxLength,
    className,
    id,
    ariaLabel,
    ariaDescribedby,
    'aria-describedby': rawDescribedBy,
    rows = 4,
    ...rest
  },
  ref,
) {
  const { t } = useYdI18n()
  const autoId = useId()
  const describedBy = ariaDescribedby ?? rawDescribedBy
  const localRef = useRef<HTMLTextAreaElement | null>(null)
  const setRef = (element: HTMLTextAreaElement | null) => {
    localRef.current = element
    if (typeof ref === 'function') ref(element)
    else if (ref) ref.current = element
  }
  const resize = () => {
    const element = localRef.current
    if (!element || !autoResize) return
    element.style.height = 'auto'
    const lineHeight = Number.parseFloat(window.getComputedStyle(element).lineHeight) || 20
    element.style.height = `${Math.min(element.scrollHeight, lineHeight * maxRows + 20)}px`
  }
  useEffect(resize, [value, autoResize, maxRows])
  return (
    <div className="flex w-full flex-col gap-1">
      <textarea
        {...rest}
        ref={setRef}
        id={id ?? `yd-textarea-${autoId}`}
        className={cx('yd-textarea', className)}
        rows={rows}
        value={value}
        maxLength={maxLength}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-invalid={invalid ? 'true' : undefined}
        onChange={(event) => onChange?.(event.target.value)}
      />
      {showCounter && maxLength !== undefined && (
        <div className="flex justify-end">
          <span className="yd-input-counter" data-limit={value.length >= maxLength || undefined}>
            {t('common.character_count', { count: value.length, max: maxLength })}
          </span>
        </div>
      )}
    </div>
  )
})

export function YdFormField({
  label,
  hint,
  error,
  required = false,
  optional = false,
  labelHidden = false,
  htmlFor,
  className,
  children,
}: {
  label?: string
  hint?: string
  error?: string
  required?: boolean
  optional?: boolean
  labelHidden?: boolean
  htmlFor?: string
  className?: string
  children: ReactNode
}) {
  const { t } = useYdI18n()
  const autoId = useId()
  const id = htmlFor ?? `yd-field-${autoId}`
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedby = [hint && !error ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id,
        'aria-describedby': describedby,
        invalid: Boolean(error),
      })
    : children
  return (
    <div className={cx('yd-field', className)}>
      {label && (
        <label className={cx('yd-label', labelHidden && 'sr-only')} htmlFor={id} data-required={required || undefined}>
          {label}
          {optional && <span className="text-xs font-normal text-subtle">({t('common.optional')})</span>}
        </label>
      )}
      {control}
      {hint && !error && (
        <p id={hintId} className="yd-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="yd-error-text" role="alert">
          <YdIcon name="circle-exclamation-point" size={13} decorative className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}

export const YdCheckbox = forwardRef<
  HTMLInputElement,
  {
    checked: boolean
    onChange?: (checked: boolean) => void
    label?: string
    hideLabel?: boolean
    indeterminate?: boolean
    disabled?: boolean
    id?: string
    name?: string
    ariaLabel?: string
    'aria-describedby'?: string
  }
>(function YdCheckbox(
  {
    checked,
    onChange,
    label = '',
    hideLabel = false,
    indeterminate = false,
    disabled,
    id,
    name,
    ariaLabel,
    'aria-describedby': describedBy,
  },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? `yd-checkbox-${autoId}`
  const localRef = useRef<HTMLInputElement | null>(null)
  const setRef = (element: HTMLInputElement | null) => {
    localRef.current = element
    if (element) element.indeterminate = indeterminate
    if (typeof ref === 'function') ref(element)
    else if (ref) ref.current = element
  }
  useEffect(() => {
    if (localRef.current) localRef.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label className={cx('yd-check', disabled && 'opacity-60')} data-disabled={disabled || undefined} htmlFor={inputId}>
      <input
        ref={setRef}
        id={inputId}
        type="checkbox"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-label={hideLabel ? ariaLabel || label : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange?.(event.target.checked)}
      />
      <span className="yd-check-box" aria-hidden="true">
        {indeterminate ? <YdIcon name="minus" size={12} decorative /> : <YdIcon name="check" size={12} decorative />}
      </span>
      {!hideLabel && <span className="min-w-0 leading-snug">{label}</span>}
    </label>
  )
})

export function YdRadioGroup<T extends string | number>({
  options,
  value,
  onChange,
  label,
  name,
  direction = 'column',
  disabled = false,
}: {
  options: Array<{ value: T; label: string; description?: string; disabled?: boolean }>
  value?: T
  onChange?: (value: T) => void
  label?: string
  name?: string
  direction?: 'row' | 'column'
  disabled?: boolean
}) {
  const autoId = useId()
  const groupName = name ?? `yd-radio-${autoId}`
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" disabled={disabled}>
      {label && <legend className="yd-label mb-2">{label}</legend>}
      <div className={direction === 'row' ? 'flex flex-wrap gap-2' : 'flex flex-col gap-2'} role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <label
            key={String(option.value)}
            className="yd-check"
            htmlFor={`${groupName}-${String(option.value)}`}
            data-disabled={option.disabled || disabled || undefined}
          >
            <input
              id={`${groupName}-${String(option.value)}`}
              type="radio"
              name={groupName}
              checked={value === option.value}
              disabled={disabled || option.disabled}
              onChange={() => onChange?.(option.value)}
            />
            <span className="yd-check-box yd-radio-box" aria-hidden="true">
              <span className="yd-radio-dot" />
            </span>
            <span className="leading-snug">
              {option.label}
              {option.description && <span className="block text-xs text-subtle">{option.description}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function YdSwitch({
  checked,
  onChange,
  label = '',
  hideLabel = false,
  disabled = false,
  size = 'md',
  id,
  name,
  ariaLabel,
}: {
  checked: boolean
  onChange?: (checked: boolean) => void
  label?: string
  hideLabel?: boolean
  disabled?: boolean
  size?: 'sm' | 'md'
  id?: string
  name?: string
  ariaLabel?: string
}) {
  const autoId = useId()
  const inputId = id ?? `yd-switch-${autoId}`
  return (
    <label className="yd-switch-label" data-size={size} data-disabled={disabled || undefined} htmlFor={inputId}>
      <input
        id={inputId}
        type="checkbox"
        role="switch"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-label={hideLabel ? ariaLabel || label : ariaLabel}
        onChange={(event) => onChange?.(event.target.checked)}
      />
      <span className="yd-switch" aria-hidden="true">
        <span className="yd-switch-knob" />
      </span>
      {!hideLabel && label && <span className="min-w-0">{label}</span>}
    </label>
  )
}

export function YdSlider({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  showValue = true,
  disabled = false,
  id,
  name,
}: {
  value: number
  onChange?: (value: number) => void
  min?: number
  max?: number
  step?: number
  label?: string
  showValue?: boolean
  disabled?: boolean
  id?: string
  name?: string
}) {
  const autoId = useId()
  const { t } = useYdI18n()
  const inputId = id ?? `yd-slider-${autoId}`
  const displayValue = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
  return (
    <div className="yd-field">
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label className="yd-label" htmlFor={inputId}>
              {label}
            </label>
          )}
          {showValue && <span className="yd-numeric text-xs text-muted">{displayValue}</span>}
        </div>
      )}
      <input
        id={inputId}
        className="yd-slider"
        type="range"
        name={name}
        min={min}
        max={max}
        step={step}
        value={displayValue}
        disabled={disabled}
        aria-label={label || t('slider.label')}
        onChange={(event) => onChange?.(Number(event.target.value))}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Select
// ---------------------------------------------------------------------------

export interface YdSelectProps {
  options: YdSelectOption[]
  value?: string | number | Array<string | number> | null
  onChange?: (value: string | number | Array<string | number> | null) => void
  placeholder?: string
  multiple?: boolean
  searchable?: boolean
  disabled?: boolean
  invalid?: boolean
  clearable?: boolean
  loading?: boolean
  size?: YdSize
  id?: string
  name?: string
  ariaLabel?: string
  ariaDescribedby?: string
  'aria-describedby'?: string
  maxTagCount?: number
  className?: string
}

export function YdSelect({
  options,
  value,
  onChange,
  placeholder,
  multiple = false,
  searchable = false,
  disabled = false,
  invalid = false,
  clearable = true,
  loading = false,
  size = 'md',
  id,
  name,
  ariaLabel,
  ariaDescribedby,
  'aria-describedby': rawDescribedBy,
  maxTagCount = 3,
  className,
}: YdSelectProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const describedBy = ariaDescribedby ?? rawDescribedBy
  const autoId = useId()
  const selectId = id ?? `yd-select-${autoId}`
  const listboxId = `${selectId}-listbox`
  const optionId = (index: number) => `${listboxId}-option-${index}`
  const triggerRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState<PositionResult | null>(null)

  const selectedValues = useMemo<Array<string | number>>(() => {
    if (Array.isArray(value)) return value
    if (value === null || value === undefined || value === '') return []
    return [value]
  }, [value])
  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues])
  const baseOptions = useMemo(() => {
    if (!query.trim()) return options
    return filterFuzzy(options, query, (option) => [option.label, option.description ?? '', String(option.value)])
  }, [options, query])
  const optionMap = useMemo(() => new Map(options.map((option) => [option.value, option])), [options])
  const selectedOptions = selectedValues.map(
    (selected) =>
      optionMap.get(selected) ?? {
        value: selected,
        label: String(selected),
      },
  )
  const displayOptions = baseOptions
  const activeOption = displayOptions[active]
  const firstEnabledIndex = () => displayOptions.findIndex((option) => !option.disabled)
  /*
   * Small lists keep the plain DOM path. Large lists render a fixed-height
   * window; rows with descriptions get a taller uniform row so text never
   * overlaps a neighbour.
   * 小列表沿用普通 DOM；大列表使用固定行高窗口，含描述时整体提高行高，
   * 避免文本与相邻行重叠。
   */
  const virtualized = displayOptions.length >= SELECT_VIRTUAL_THRESHOLD
  const coarsePointer = useCoarsePointer()
  const virtualRowHeight = useMemo(() => {
    if (virtualized && displayOptions.some((option) => Boolean(option.description))) {
      return SELECT_VIRTUAL_DESCRIPTION_ROW_HEIGHT
    }
    return coarsePointer ? SELECT_VIRTUAL_TOUCH_ROW_HEIGHT : SELECT_VIRTUAL_SINGLE_ROW_HEIGHT
  }, [coarsePointer, displayOptions, virtualized])
  const virtual = useSelectVirtualizer({
    count: virtualized ? displayOptions.length : 0,
    rowHeight: virtualRowHeight,
    activeIndex: active,
    open: open && virtualized,
  })

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActive(0)
      return
    }
    const preferred = selectedValues.length
      ? displayOptions.findIndex((option) => option.value === selectedValues[0])
      : -1
    const fallback = firstEnabledIndex()
    setActive(preferred >= 0 ? preferred : fallback >= 0 ? fallback : 0)
  }, [open])

  useEffect(() => {
    if (!open) return
    const option = displayOptions[active]
    if (option && !option.disabled) return
    const next = firstEnabledIndex()
    if (next >= 0 && next !== active) setActive(next)
  }, [active, displayOptions, open])

  useEffect(() => {
    if (!open || active < 0) return
    if (virtualized) {
      virtual.scrollToIndex(active)
      return
    }
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active, displayOptions, open, virtualized, virtual.scrollToIndex])

  const updatePosition = () => {
    const trigger = triggerRef.current
    const panel = panelRef.current
    if (!trigger || !panel) return
    const rect = trigger.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const result = computePosition(
      { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      { width: panelRect.width, height: panelRect.height },
      { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
      { placement: 'bottom-start', offset: 6, padding: 8 },
    )
    panel.style.width = `${Math.max(rect.width, 160)}px`
    panel.style.left = `${Math.round(result.x)}px`
    panel.style.top = `${Math.round(result.y)}px`
    setPosition(result)
  }

  useEffect(() => {
    if (!open) return
    updatePosition()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeydown, true)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open])

  const commit = (option: YdSelectOption) => {
    if (option.disabled || disabled) return
    if (multiple) {
      const set = new Set(selectedValues)
      if (set.has(option.value)) set.delete(option.value)
      else set.add(option.value)
      onChange?.([...set])
      setQuery('')
      searchRef.current?.focus()
    } else {
      onChange?.(option.value)
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  const move = (direction: 1 | -1) => {
    if (displayOptions.length === 0) return
    let index = active
    for (let step = 0; step < displayOptions.length; step += 1) {
      index = (index + direction + displayOptions.length) % displayOptions.length
      if (!displayOptions[index].disabled) {
        setActive(index)
        return
      }
    }
  }

  const onKeydown = (event: ReactKeyboardEvent) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) setOpen(true)
      else move(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (!open) {
        event.preventDefault()
        setOpen(true)
      } else if (activeOption) {
        event.preventDefault()
        commit(activeOption)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    } else if ((event.key === 'Home' || event.key === 'End') && open) {
      event.preventDefault()
      const list = displayOptions
      if (event.key === 'Home') {
        const index = list.findIndex((option) => !option.disabled)
        if (index >= 0) setActive(index)
      } else {
        for (let index = list.length - 1; index >= 0; index -= 1) {
          if (!list[index].disabled) {
            setActive(index)
            break
          }
        }
      }
    } else if (event.key === 'Backspace' && multiple && !query && selectedValues.length > 0) {
      event.preventDefault()
      onChange?.(selectedValues.slice(0, -1))
    }
  }

  // Space is a legitimate search character; only Enter commits from the search box.
  // 空格是合法搜索字符；搜索框内只有 Enter 才提交选项。
  const onSearchKeydown = (event: ReactKeyboardEvent) => {
    if (event.key === ' ') return
    onKeydown(event)
  }

  const clear = () => {
    onChange?.(multiple ? [] : null)
    setOpen(false)
  }

  const target =
    typeof document === 'undefined'
      ? null
      : config.teleportTo instanceof HTMLElement
        ? config.teleportTo
        : typeof config.teleportTo === 'string'
          ? document.querySelector(config.teleportTo) ?? document.body
          : document.body

  const visibleTags = selectedOptions.slice(0, maxTagCount)
  const extra = Math.max(0, selectedOptions.length - maxTagCount)

  const renderOption = (option: YdSelectOption, index: number, virtualItem?: VirtualItem) => {
    const isSelected = selectedSet.has(option.value)
    return (
      <div
        key={String(option.value)}
        id={optionId(index)}
        className="yd-menu-item"
        role="option"
        aria-selected={isSelected}
        aria-disabled={option.disabled || undefined}
        aria-setsize={virtualized ? displayOptions.length : undefined}
        aria-posinset={virtualized ? index + 1 : undefined}
        data-active={active === index || undefined}
        style={
          virtualItem
            ? {
                position: 'absolute',
                top: virtualItem.start + SELECT_VIRTUAL_LIST_PADDING,
                left: 0,
                right: 0,
                height: virtualRowHeight,
                minHeight: virtualRowHeight,
                boxSizing: 'border-box',
                overflow: 'hidden',
              }
            : undefined
        }
        onMouseEnter={() => {
          if (!option.disabled) setActive(index)
        }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => commit(option)}
      >
        {option.icon && <YdIcon name={option.icon} size={15} decorative className="text-subtle" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate">{option.label}</span>
          {option.description && <span className="block truncate text-xs text-subtle">{option.description}</span>}
        </span>
        {isSelected && (
          <YdIcon name="check" size={14} decorative className="yd-option-check" />
        )}
      </div>
    )
  }

  return (
    <div className={cx('relative min-w-0', className)}>
      <div
        ref={triggerRef}
        id={selectId}
        className="yd-input-shell yd-select-trigger"
        data-size={size === 'md' ? undefined : size}
        data-invalid={invalid || undefined}
        data-disabled={disabled || undefined}
        data-open={open || undefined}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeOption ? optionId(active) : undefined}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) setOpen((value) => !value)
        }}
        onKeyDown={onKeydown}
      >
        {multiple && selectedOptions.length > 0 ? (
          <div className="yd-select-chips">
            {visibleTags.map((option) => (
              <span key={String(option.value)} className="yd-select-tag">
                <span className="yd-truncate max-w-40">{option.label}</span>
                <button
                  type="button"
                  className="yd-select-tag-close"
                  aria-label={t('select.remove', { label: option.label })}
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation()
                    onChange?.(selectedValues.filter((item) => item !== option.value))
                  }}
                >
                  <YdIcon name="x" size={11} decorative />
                </button>
              </span>
            ))}
            {extra > 0 && <span className="yd-select-tag">+{extra}</span>}
          </div>
        ) : (
          <span className={cx('min-w-0 flex-1 truncate text-sm', selectedValues.length === 0 ? 'text-subtle' : 'text-foreground')}>
            {selectedValues.length > 0 ? selectedOptions[0]?.label : placeholder || t('select.placeholder')}
          </span>
        )}
        {loading && <YdSpinner size={14} decorative />}
        {clearable && selectedValues.length > 0 && !disabled && (
          <button
            type="button"
            className="yd-affix rounded-sm p-0.5"
            aria-label={t('select.clear')}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation()
              clear()
            }}
          >
            <YdIcon name="circle-x" size={14} decorative />
          </button>
        )}
        <YdIcon name="chevron-down" size={15} decorative className={cx('yd-affix transition-transform', open && 'rotate-180')} />
      </div>
      {name && selectedValues.map((selected) => <input key={String(selected)} type="hidden" name={name} value={String(selected)} />)}

      {open && target &&
        createPortal(
          <div
            ref={panelRef}
            className="yd-popover yd-select-popover"
            style={{ left: position?.x, top: position?.y }}
          >
            {(searchable || multiple) && (
              <div className="yd-select-search">
                <YdIcon name="search" size={14} decorative className="text-subtle" />
                <input
                  ref={searchRef}
                  className="yd-input"
                  type="search"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded="true"
                  aria-controls={listboxId}
                  aria-activedescendant={activeOption ? optionId(active) : undefined}
                  value={query}
                  placeholder={t('select.search_placeholder')}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setActive(0)
                  }}
                  onKeyDown={onSearchKeydown}
                />
              </div>
            )}
            <div
              ref={virtualized ? virtual.containerRef : undefined}
              id={listboxId}
              className="yd-select-options"
              role="listbox"
              aria-multiselectable={multiple || undefined}
              aria-label={ariaLabel || t('select.placeholder')}
              style={virtualized ? { paddingTop: 0, paddingBottom: 0 } : undefined}
              onScroll={virtualized ? virtual.onScroll : undefined}
            >
              {virtualized ? (
                <div
                  data-yd-select-virtual="true"
                  style={{ position: 'relative', width: '100%', height: virtual.totalSize }}
                >
                  {virtual.items.map((item) => {
                    const option = displayOptions[item.index]
                    return option ? renderOption(option, item.index, item) : null
                  })}
                </div>
              ) : (
                displayOptions.map((option, index) => renderOption(option, index))
              )}
              {displayOptions.length === 0 && (
                <div className="px-3 py-6 text-center text-sm text-subtle">
                  {loading ? t('select.loading') : t('select.no_options')}
                </div>
              )}
            </div>
          </div>,
          target,
        )}
    </div>
  )
}

export function YdSearchSelect(props: Omit<YdSelectProps, 'searchable'>) {
  return <YdSelect {...props} searchable />
}