/*
 * React primitives sharing the YD CSS layer and headless behaviour.
 * 与 YD CSS 层及无头行为共享的 React 基础组件。
 */
import {
  computePosition,
  createOverlayEscapeGuard,
  cx,
  filterFuzzy,
  type OverlayEscapeGuard,
  type PositionResult,
  type VirtualItem,
} from '@yd-uikit/headless'
import {
  Fragment,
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
import { useYdConfig, useYdI18n, useYdSize } from './provider'
import {
  applyYdStyle,
  useYdDomStyle,
  useYdIsomorphicLayoutEffect,
  type YdStyleMap,
} from './style'
import {
  SELECT_VIRTUAL_DESCRIPTION_ROW_HEIGHT,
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
    size,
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
  const resolvedSize = useYdSize(size)
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={cx('yd-btn', className)}
      data-variant={variant}
      data-tone={tone}
      data-size={resolvedSize}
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
        <YdSpinner size={iconSize(resolvedSize)} decorative />
      ) : icon ? (
        <YdIcon name={icon} size={iconSize(resolvedSize)} decorative />
      ) : null}
      {!isIconOnly && children}
    </button>
  )
})

export function YdSpinner({
  size,
  label,
  decorative = false,
}: {
  size?: number | string
  label?: string
  decorative?: boolean
}) {
  const { t } = useYdI18n()
  // An omitted pixel size follows the provider size. | 未指定像素尺寸时跟随 Provider 尺寸。
  const resolvedSize = size ?? iconSize(useYdSize())
  const px = typeof resolvedSize === 'number' ? `${resolvedSize}px` : resolvedSize
  const spinnerRef = useRef<HTMLSpanElement>(null)
  useYdDomStyle(spinnerRef, { width: px, height: px })
  return (
    <span
      ref={spinnerRef}
      className="yd-spinner"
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
  const percentText = t('progress.percent', { percent: Math.round(percent) })
  const barRef = useRef<HTMLDivElement>(null)
  useYdDomStyle(barRef, indeterminate ? null : { width: `${percent}%` })
  return (
    <div className="flex w-full flex-col gap-1">
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span>{label}</span>
          {showValue && <span className="yd-numeric ml-auto">{percentText}</span>}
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
        aria-valuetext={indeterminate ? t('progress.indeterminate') : percentText}
      >
        <div ref={barRef} className="yd-progress-bar" />
      </div>
    </div>
  )
}

function YdSkeletonLine({ style }: { style: YdStyleMap }) {
  const lineRef = useRef<HTMLSpanElement>(null)
  useYdDomStyle(lineRef, style)
  return <span ref={lineRef} className="yd-skeleton" />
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
  const style: YdStyleMap = {
    width: circle ? toSize(height) : toSize(width),
    height: toSize(height),
    borderRadius: circle ? '50%' : undefined,
  }
  return (
    <div className={lines > 1 ? 'flex flex-col gap-2' : undefined} aria-hidden="true">
      {Array.from({ length: Math.max(1, lines) }, (_, index) => (
        <YdSkeletonLine
          key={index}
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
    size,
    invalid = false,
    clearable = false,
    showPasswordToggle = false,
    loading = false,
    prefixIcon,
    suffixIcon,
    showCounter = false,
    maxLength,
    placeholder,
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
  const resolvedSize = useYdSize(size)
  const autoId = useId()
  const inputId = id ?? `yd-input-${autoId}`
  const describedBy = ariaDescribedby ?? rawDescribedBy
  const [passwordVisible, setPasswordVisible] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const setRef = (element: HTMLInputElement | null) => {
    inputRef.current = element
    if (typeof ref === 'function') ref(element)
    else if (ref) ref.current = element
  }
  const currentType = type === 'password' && passwordVisible ? 'text' : type
  const hasValue = value !== '' && value !== null && value !== undefined
  const canClear = clearable && !disabled && !readOnly && hasValue
  return (
    <div
      className="yd-input-shell"
      data-size={resolvedSize === 'md' ? undefined : resolvedSize}
      data-invalid={invalid ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-readonly={readOnly ? 'true' : undefined}
    >
      {prefixIcon && <YdIcon name={prefixIcon} size={16} decorative className="yd-affix" />}
      <input
        {...rest}
        ref={setRef}
        id={inputId}
        className={cx('yd-input', className)}
        type={currentType}
        value={value ?? ''}
        placeholder={placeholder ?? t('input.placeholder')}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-readonly={readOnly || undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          // Programmatic edits must not surface while disabled or read-only. | 禁用或只读时不上报程序化修改。
          if (disabled || readOnly) return
          onChange?.(event.target.value)
        }}
        onKeyDown={(event) => {
          rest.onKeyDown?.(event)
          if (event.defaultPrevented) return
          // Escape clears an existing value and keeps focus in the field. | Escape 清除已有值并保持输入框焦点。
          if (event.key === 'Escape' && canClear) {
            event.preventDefault()
            onChange?.('')
            inputRef.current?.focus()
          }
        }}
      />
      {loading && <YdSpinner size={14} decorative />}
      {canClear && (
        <button
          type="button"
          className="yd-affix rounded-sm p-0.5"
          aria-label={t('input.clear')}
          onClick={() => {
            onChange?.('')
            inputRef.current?.focus()
          }}
        >
          <YdIcon name="circle-x" size={14} decorative />
        </button>
      )}
      {showPasswordToggle && type === 'password' && (
        <button
          type="button"
          className="yd-affix rounded-sm p-0.5"
          aria-label={passwordVisible ? t('input.hide_password') : t('input.show_password')}
          aria-pressed={passwordVisible}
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
  size?: YdSize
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
    size,
    invalid = false,
    disabled,
    readOnly,
    autoResize = false,
    maxRows = 12,
    showCounter = false,
    maxLength,
    placeholder,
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
  const resolvedSize = useYdSize(size)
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
        placeholder={placeholder ?? t('input.placeholder')}
        maxLength={maxLength}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-readonly={readOnly || undefined}
        aria-describedby={describedBy}
        data-size={resolvedSize}
        data-invalid={invalid ? 'true' : undefined}
        onChange={(event) => {
          // Programmatic edits must not surface while disabled or read-only. | 禁用或只读时不上报程序化修改。
          if (disabled || readOnly) return
          onChange?.(event.target.value)
        }}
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
  const labelId = `${id}-label`
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedby = [hint && !error ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id,
        'aria-describedby': describedby,
        ...(label ? { 'aria-labelledby': labelId } : {}),
        invalid: Boolean(error),
      })
    : children
  return (
    <div className={cx('yd-field', className)}>
      {label && (
        <label
          id={labelId}
          className={cx('yd-label', labelHidden && 'sr-only')}
          htmlFor={id}
          data-required={required || undefined}
        >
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
    readonly?: boolean
    size?: YdSize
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
    readonly = false,
    size,
    id,
    name,
    ariaLabel,
    'aria-describedby': describedBy,
  },
  ref,
) {
  const resolvedSize = useYdSize(size)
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
    <label
      className={cx('yd-check', (disabled || readonly) && 'opacity-60')}
      data-size={resolvedSize}
      data-disabled={disabled || readonly || undefined}
      data-readonly={readonly || undefined}
      htmlFor={inputId}
    >
      <input
        ref={setRef}
        id={inputId}
        type="checkbox"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-label={hideLabel ? ariaLabel || label : undefined}
        aria-describedby={describedBy}
        aria-readonly={readonly || undefined}
        onClick={(event) => {
          // A read-only checkbox accepts focus but never toggles. | 只读复选框可聚焦但不可切换。
          if (disabled || readonly) event.preventDefault()
        }}
        onChange={(event) => {
          // React restores the controlled checked state after a blocked change. | 被拦截的修改由 React 恢复受控选中态。
          if (disabled || readonly) return
          onChange?.(event.target.checked)
        }}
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
  readonly = false,
  size,
}: {
  options: Array<{ value: T; label: string; description?: string; disabled?: boolean }>
  value?: T
  onChange?: (value: T) => void
  label?: string
  name?: string
  direction?: 'row' | 'column'
  disabled?: boolean
  readonly?: boolean
  size?: YdSize
}) {
  const autoId = useId()
  const resolvedSize = useYdSize(size)
  const groupName = name ?? `yd-radio-${autoId}`
  return (
    <fieldset
      className="m-0 min-w-0 border-0 p-0"
      disabled={disabled}
      data-size={resolvedSize}
      data-readonly={readonly || undefined}
    >
      {label && <legend className="yd-label mb-2">{label}</legend>}
      <div className={direction === 'row' ? 'flex flex-wrap gap-2' : 'flex flex-col gap-2'} role="radiogroup" aria-label={label} aria-readonly={readonly || undefined}>
        {options.map((option) => (
          <label
            key={String(option.value)}
            className="yd-check"
            htmlFor={`${groupName}-${String(option.value)}`}
            data-disabled={option.disabled || disabled || readonly || undefined}
          >
            <input
              id={`${groupName}-${String(option.value)}`}
              type="radio"
              name={groupName}
              checked={value === option.value}
              disabled={disabled || option.disabled}
              aria-readonly={readonly || undefined}
              onClick={(event) => {
                // A read-only group keeps focus but never changes values. | 只读单选组可聚焦但不可改变值。
                if (disabled || readonly || option.disabled) event.preventDefault()
              }}
              onChange={() => {
                if (disabled || readonly || option.disabled) return
                onChange?.(option.value)
              }}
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

/**
 * Standalone radio input for custom groups. Mirrors Vue `YdRadio`; use
 * `YdRadioGroup` for data-driven option lists.
 * 独立单选框，对应 Vue `YdRadio`；数据驱动的选项列表请使用 `YdRadioGroup`。
 */
export function YdRadio<T extends string | number | boolean>({
  value,
  checked,
  defaultChecked = false,
  name,
  id,
  label = '',
  hideLabel = false,
  disabled = false,
  readonly = false,
  invalid = false,
  ariaLabel,
  onChange,
  className,
}: {
  value: T
  checked?: boolean
  defaultChecked?: boolean
  name?: string
  id?: string
  label?: string
  hideLabel?: boolean
  disabled?: boolean
  readonly?: boolean
  invalid?: boolean
  ariaLabel?: string
  onChange?: (value: T) => void
  className?: string
}) {
  const autoId = useId()
  const inputId = id ?? `yd-radio-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const [internalChecked, setInternalChecked] = useState(defaultChecked)
  const isChecked = checked ?? internalChecked
  const accessibleLabel = ariaLabel || label || undefined
  return (
    <label
      className={cx('yd-check', className)}
      htmlFor={inputId}
      data-disabled={disabled || readonly ? 'true' : undefined}
    >
      <input
        id={inputId}
        type="radio"
        name={name}
        value={String(value)}
        checked={isChecked}
        disabled={disabled}
        aria-label={hideLabel ? accessibleLabel : undefined}
        aria-invalid={invalid || undefined}
        aria-readonly={readonly || undefined}
        onClick={(event) => {
          if (disabled || readonly) event.preventDefault()
        }}
        onChange={() => {
          if (disabled || readonly) return
          if (checked === undefined) setInternalChecked(true)
          onChange?.(value)
        }}
      />
      <span className="yd-check-box yd-radio-box" aria-hidden="true">
        <span className="yd-radio-dot" />
      </span>
      {!hideLabel && <span className="min-w-0 leading-snug">{label}</span>}
    </label>
  )
}

export function YdSwitch({
  checked,
  onChange,
  label = '',
  hideLabel = false,
  disabled = false,
  readonly = false,
  size,
  id,
  name,
  ariaLabel,
}: {
  checked: boolean
  onChange?: (checked: boolean) => void
  label?: string
  hideLabel?: boolean
  disabled?: boolean
  readonly?: boolean
  size?: 'sm' | 'md'
  id?: string
  name?: string
  ariaLabel?: string
}) {
  const { t } = useYdI18n()
  const autoId = useId()
  // The provider sizes map onto the two supported switch visuals. | Provider 尺寸映射到开关的两种视觉尺寸。
  const providerSize = useYdSize()
  const resolvedSize = size ?? (providerSize === 'xs' || providerSize === 'sm' ? 'sm' : 'md')
  const inputId = id ?? `yd-switch-${autoId}`
  const accessibleLabel = ariaLabel || label || (checked ? t('switch.on') : t('switch.off'))
  return (
    <label
      className="yd-switch-label"
      data-size={resolvedSize}
      data-disabled={disabled || readonly || undefined}
      data-readonly={readonly || undefined}
      htmlFor={inputId}
    >
      <input
        id={inputId}
        type="checkbox"
        role="switch"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-label={hideLabel || !label ? accessibleLabel : ariaLabel}
        aria-readonly={readonly || undefined}
        onClick={(event) => {
          // A read-only switch keeps focus but never toggles. | 只读开关可聚焦但不可切换。
          if (disabled || readonly) event.preventDefault()
        }}
        onChange={(event) => {
          // React restores the controlled checked state after a blocked change. | 被拦截的修改由 React 恢复受控选中态。
          if (disabled || readonly) return
          onChange?.(event.target.checked)
        }}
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
  readonly = false,
  size,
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
  readonly?: boolean
  size?: YdSize
  id?: string
  name?: string
}) {
  const autoId = useId()
  const { t } = useYdI18n()
  const resolvedSize = useYdSize(size)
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
        readOnly={readonly}
        data-size={resolvedSize}
        data-readonly={readonly || undefined}
        aria-label={label || t('slider.label')}
        aria-readonly={readonly || undefined}
        onChange={(event) => {
          // Keep the visual thumb at the controlled value while read-only. | 只读时让滑块保持受控值。
          if (disabled || readonly) {
            event.currentTarget.value = String(displayValue)
            return
          }
          onChange?.(Number(event.target.value))
        }}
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
  readonly?: boolean
  invalid?: boolean
  clearable?: boolean
  loading?: boolean
  size?: YdSize
  id?: string
  name?: string
  ariaLabel?: string
  ariaLabelledby?: string
  ariaDescribedby?: string
  'aria-labelledby'?: string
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
  readonly = false,
  invalid = false,
  clearable = true,
  loading = false,
  size,
  id,
  name,
  ariaLabel,
  ariaLabelledby,
  ariaDescribedby,
  'aria-labelledby': rawLabelledBy,
  'aria-describedby': rawDescribedBy,
  maxTagCount = 3,
  className,
}: YdSelectProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const resolvedSize = useYdSize(size)
  const labelledby = ariaLabelledby ?? rawLabelledBy
  const describedBy = ariaDescribedby ?? rawDescribedBy
  const searchEnabled = searchable
  // The search combobox needs its own name derived from the field label or placeholder.
  // 搜索组合框需要有独立名称，由字段标签或占位文案派生。
  const searchLabel = ariaLabel
    ? `${ariaLabel} — ${t('select.search_placeholder')}`
    : placeholder
      ? `${placeholder} — ${t('select.search_placeholder')}`
      : t('select.search_placeholder')
  const autoId = useId()
  const selectId = id ?? `yd-select-${autoId}`
  const listboxId = `${selectId}-listbox`
  const optionId = (index: number) => `${listboxId}-option-${index}`
  const triggerRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const escapeGuardRef = useRef<OverlayEscapeGuard | null>(null)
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
  type SelectRow =
    | { kind: 'group'; label: string; key: string }
    | { kind: 'option'; option: YdSelectOption; index: number; key: string }
  const rows = useMemo<SelectRow[]>(() => {
    const result: SelectRow[] = []
    let lastGroup: string | undefined
    displayOptions.forEach((option, index) => {
      if (option.group && option.group !== lastGroup) {
        result.push({ kind: 'group', label: option.group, key: `group:${option.group}` })
      }
      lastGroup = option.group
      result.push({ kind: 'option', option, index, key: `option:${String(option.value)}` })
    })
    return result
  }, [displayOptions])
  const activeRowIndex = rows.findIndex(
    (row) => row.kind === 'option' && row.index === active,
  )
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
    count: virtualized ? rows.length : 0,
    rowHeight: virtualRowHeight,
    activeIndex: activeRowIndex,
    open: open && virtualized,
  })
  useYdDomStyle(
    panelRef,
    position ? { left: `${position.x}px`, top: `${position.y}px` } : null,
  )
  // The virtual window supplies its own row spacing, so the list inset is removed.
  // 虚拟窗口自带行间距，因此移除列表上下内边距。
  useYdDomStyle(
    virtual.containerRef,
    virtualized ? { paddingTop: '0px', paddingBottom: '0px' } : null,
  )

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
      if (activeRowIndex >= 0) virtual.scrollToIndex(activeRowIndex)
      return
    }
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active, activeRowIndex, displayOptions, open, virtualized, virtual.scrollToIndex])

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
    if (!open || (!disabled && !readonly)) return
    setOpen(false)
    triggerRef.current?.focus()
  }, [disabled, readonly, open])

  useYdIsomorphicLayoutEffect(() => {
    // Measure and place the panel before paint so opening never flashes at 0,0.
    // 在绘制前测量并定位，避免打开时在 0,0 处闪烁。
    if (open) updatePosition()
  }, [open])

  useEffect(() => {
    if (!open) return
    // Escape belongs to the newest overlay; a dialog above keeps the select open.
    // Escape 归属最新浮层；其上方打开的对话框不会同时关闭该选择器。
    const escapeGuard = createOverlayEscapeGuard()
    escapeGuardRef.current = escapeGuard
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !escapeGuard.isTopmost()) return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    let focusTimer: number | undefined
    if (searchEnabled) {
      focusTimer = window.setTimeout(() => searchRef.current?.focus(), 0)
    } else {
      triggerRef.current?.focus()
    }
    return () => {
      escapeGuard.release()
      if (escapeGuardRef.current === escapeGuard) escapeGuardRef.current = null
      if (focusTimer !== undefined) window.clearTimeout(focusTimer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeydown, true)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, searchEnabled])

  const commit = (option: YdSelectOption) => {
    if (option.disabled || disabled || readonly) return
    if (multiple) {
      const set = new Set(selectedValues)
      if (set.has(option.value)) set.delete(option.value)
      else set.add(option.value)
      onChange?.([...set])
      setQuery('')
      ;(searchEnabled ? searchRef.current : triggerRef.current)?.focus()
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
    if (readonly && event.key !== 'Tab' && event.key !== 'Escape') return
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
      if (open && escapeGuardRef.current && !escapeGuardRef.current.isTopmost()) return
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
        ref={(node) =>
          applyYdStyle(
            node,
            virtualItem
              ? {
                  position: 'absolute',
                  top: `${virtualItem.start}px`,
                  left: '0',
                  right: '0',
                  height: `${virtualRowHeight}px`,
                  minHeight: `${virtualRowHeight}px`,
                  boxSizing: 'border-box',
                  overflow: 'hidden',
                }
              : null,
          )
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
        data-size={resolvedSize === 'md' ? undefined : resolvedSize}
        data-invalid={invalid || undefined}
        data-disabled={disabled || undefined}
        data-readonly={readonly || undefined}
        data-open={open || undefined}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeOption ? optionId(active) : undefined}
        aria-label={labelledby ? undefined : ariaLabel}
        aria-labelledby={labelledby}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-disabled={disabled || undefined}
        aria-readonly={readonly || undefined}
        onClick={() => {
          if (!disabled && !readonly) setOpen((value) => !value)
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
                    // Read-only and disabled selects never mutate tags. | 只读或禁用选择器不得修改标签。
                    if (disabled || readonly) return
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
        {clearable && selectedValues.length > 0 && !disabled && !readonly && (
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
          >
            {searchEnabled && (
              <div className="yd-select-search">
                <YdIcon name="search" size={14} decorative className="text-subtle" />
                <input
                  ref={searchRef}
                  className="yd-input"
                  type="search"
                  role="combobox"
                  aria-label={searchLabel}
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
              ref={virtual.containerRef}
              id={listboxId}
              className="yd-select-options"
              role="listbox"
              aria-multiselectable={multiple || undefined}
              aria-label={ariaLabel || t('select.placeholder')}
              onScroll={virtualized ? virtual.onScroll : undefined}
            >
              {virtualized ? (
                <div
                  data-yd-select-virtual="true"
                  ref={(node) =>
                    applyYdStyle(node, {
                      position: 'relative',
                      width: '100%',
                      height: `${virtual.totalSize}px`,
                    })
                  }
                >
                  {virtual.items.map((item) => {
                    const row = rows[item.index]
                    if (!row) return null
                    if (row.kind === 'group') {
                      return (
                        <div
                          key={row.key}
                          className="yd-menu-label"
                          ref={(node) =>
                            applyYdStyle(node, {
                              position: 'absolute',
                              top: `${item.start}px`,
                              left: '0',
                              right: '0',
                              height: `${item.size}px`,
                              margin: '0',
                              overflow: 'hidden',
                            })
                          }
                        >
                          {row.label}
                        </div>
                      )
                    }
                    return <Fragment key={row.key}>{renderOption(row.option, row.index, item)}</Fragment>
                  })}
                </div>
              ) : (
                rows.map((row) =>
                  row.kind === 'group' ? (
                    <div key={row.key} className="yd-menu-label">{row.label}</div>
                  ) : (
                    <Fragment key={row.key}>{renderOption(row.option, row.index)}</Fragment>
                  ),
                )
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

export interface YdSearchSelectProps extends Omit<YdSelectProps, 'searchable'> {
  /**
   * Async option provider. The signal is aborted when the query changes or the panel closes.
   * 异步选项提供者。查询变化或面板关闭时会中止 signal。
   */
  search?: (
    query: string,
    signal: AbortSignal,
  ) => Promise<YdSelectOption[]> | YdSelectOption[]
  /** Called immediately for every query change, before debounce. | 每次查询变化时立即回调（去抖前）。 */
  onSearch?: (query: string) => void
  /** Called with the rejection reason of the latest search only. | 仅在最新检索失败时回调错误原因。 */
  onSearchError?: (error: unknown) => void
  /** Debounce in milliseconds for async search. | 异步检索去抖毫秒数。 */
  searchDelay?: number
  /** User-facing error text; also sets aria-invalid. | 用户可见错误文案，同时设置 aria-invalid。 */
  error?: string
}

/*
 * Searchable combobox with optional async option loading. Local fuzzy filtering
 * remains the default when no `search` function is provided.
 * 可检索组合框，支持可选的异步选项加载。未提供 `search` 时仍默认使用本地模糊过滤。
 */
export function YdSearchSelect({
  options,
  value,
  onChange,
  placeholder,
  multiple = false,
  disabled = false,
  readonly = false,
  invalid = false,
  clearable = true,
  loading = false,
  size,
  id,
  name,
  ariaLabel,
  ariaLabelledby,
  ariaDescribedby,
  'aria-labelledby': rawLabelledBy,
  'aria-describedby': rawDescribedBy,
  maxTagCount = 3,
  className,
  search,
  onSearch,
  onSearchError,
  searchDelay = 220,
  error = '',
}: YdSearchSelectProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const resolvedSize = useYdSize(size)
  const labelledby = ariaLabelledby ?? rawLabelledBy
  const describedBy = ariaDescribedby ?? rawDescribedBy
  // The search combobox needs its own name derived from the field label or placeholder.
  // 搜索组合框需要有独立名称，由字段标签或占位文案派生。
  const searchLabel = ariaLabel
    ? `${ariaLabel} — ${t('select.search_placeholder')}`
    : placeholder
      ? `${placeholder} — ${t('select.search_placeholder')}`
      : t('select.search_placeholder')
  const autoId = useId()
  const selectId = id ?? `yd-search-select-${autoId}`
  const listboxId = `${selectId}-listbox`
  const optionId = (index: number) => `${listboxId}-option-${index}`
  const triggerRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const escapeGuardRef = useRef<OverlayEscapeGuard | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [remoteOptions, setRemoteOptions] = useState<YdSelectOption[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState<PositionResult | null>(null)
  const labelCache = useRef(new Map<string | number, string>())
  const latestSearch = useRef(search)
  const latestOnSearch = useRef(onSearch)
  const latestOnSearchError = useRef(onSearchError)
  const hasRemoteSearch = Boolean(search)

  // Event handlers and effects read the newest callbacks without restarting requests.
  // 事件处理器与副作用读取最新回调，避免无谓重启检索。
  useEffect(() => {
    latestSearch.current = search
    latestOnSearch.current = onSearch
    latestOnSearchError.current = onSearchError
  })

  const selectedValues = useMemo<Array<string | number>>(() => {
    if (Array.isArray(value)) return value
    if (value === null || value === undefined || value === '') return []
    return [value]
  }, [value])
  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues])
  const optionMap = useMemo(() => {
    const map = new Map<string | number, YdSelectOption>()
    for (const option of options) map.set(option.value, option)
    for (const option of remoteOptions ?? []) map.set(option.value, option)
    return map
  }, [options, remoteOptions])
  const selectedOptions = selectedValues.map(
    (selected) =>
      optionMap.get(selected) ?? {
        value: selected,
        label: labelCache.current.get(selected) ?? String(selected),
      },
  )

  useEffect(() => {
    // Keep labels for selected values that disappear from the latest async result set.
    // 为不在最新异步结果中的已选值保留标签。
    for (const option of options) labelCache.current.set(option.value, option.label)
    for (const option of remoteOptions ?? []) labelCache.current.set(option.value, option.label)
  }, [options, remoteOptions])

  const displayOptions = useMemo(() => {
    if (hasRemoteSearch) {
      if (!query.trim()) return options
      return remoteOptions ?? []
    }
    if (!query.trim()) return options
    return filterFuzzy(options, query, (option) => [
      option.label,
      option.description ?? '',
      String(option.value),
    ])
  }, [hasRemoteSearch, options, query, remoteOptions])

  const awaitingRemote =
    hasRemoteSearch && query.trim().length > 0 && remoteOptions === null
  const busy = loading || searching || awaitingRemote
  const resolvedError = error || searchError

  useEffect(() => {
    if (!open) {
      setRemoteOptions(null)
      setSearching(false)
      setSearchError('')
      return
    }
    latestOnSearch.current?.(query)
    const fetcher = latestSearch.current
    if (!fetcher || !query.trim()) {
      setRemoteOptions(null)
      setSearching(false)
      setSearchError('')
      return
    }
    let cancelled = false
    const controller = new AbortController()
    setRemoteOptions(null)
    setSearching(true)
    setSearchError('')
    const timer = setTimeout(() => {
      const run = async () => {
        try {
          const result = await fetcher(query, controller.signal)
          // Only the newest request may write results; late responses are discarded.
          // 只有最新请求可以写入结果；迟到响应会被丢弃。
          if (cancelled || controller.signal.aborted) return
          setRemoteOptions(Array.isArray(result) ? result : [])
          setSearching(false)
          setActive(0)
        } catch (reason: unknown) {
          if (cancelled || controller.signal.aborted) return
          // Raw rejection details stay with the caller; the UI shows a safe fallback.
          // 原始错误细节交给调用方，界面显示安全的回退文案。
          setRemoteOptions([])
          setSearching(false)
          setSearchError(t('state.error_title'))
          latestOnSearchError.current?.(reason)
        }
      }
      void run()
    }, Math.max(0, searchDelay))
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, query, searchDelay, hasRemoteSearch, t])

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const preferred = selectedValues.length
      ? displayOptions.findIndex((option) => option.value === selectedValues[0])
      : -1
    const fallback = displayOptions.findIndex((option) => !option.disabled)
    setActive(preferred >= 0 ? preferred : fallback >= 0 ? fallback : 0)
  }, [open])

  useEffect(() => {
    if (!open) return
    const option = displayOptions[active]
    if (option && !option.disabled) return
    const next = displayOptions.findIndex((entry) => !entry.disabled)
    if (next >= 0 && next !== active) setActive(next)
  }, [active, displayOptions, open])

  const activeOption = displayOptions[active]
  type SearchSelectRow =
    | { kind: 'group'; label: string; key: string }
    | { kind: 'option'; option: YdSelectOption; index: number; key: string }
  const rows = useMemo<SearchSelectRow[]>(() => {
    const result: SearchSelectRow[] = []
    let lastGroup: string | undefined
    displayOptions.forEach((option, index) => {
      if (option.group && option.group !== lastGroup) {
        result.push({ kind: 'group', label: option.group, key: `group:${option.group}` })
      }
      lastGroup = option.group
      result.push({ kind: 'option', option, index, key: `option:${String(option.value)}` })
    })
    return result
  }, [displayOptions])
  const activeRowIndex = rows.findIndex(
    (row) => row.kind === 'option' && row.index === active,
  )
  const virtualized = displayOptions.length >= SELECT_VIRTUAL_THRESHOLD
  const coarsePointer = useCoarsePointer()
  const virtualRowHeight = useMemo(() => {
    if (virtualized && displayOptions.some((option) => Boolean(option.description))) {
      return SELECT_VIRTUAL_DESCRIPTION_ROW_HEIGHT
    }
    return coarsePointer ? SELECT_VIRTUAL_TOUCH_ROW_HEIGHT : SELECT_VIRTUAL_SINGLE_ROW_HEIGHT
  }, [coarsePointer, displayOptions, virtualized])
  const virtual = useSelectVirtualizer({
    count: virtualized ? rows.length : 0,
    rowHeight: virtualRowHeight,
    activeIndex: activeRowIndex,
    open: open && virtualized,
  })
  useYdDomStyle(
    panelRef,
    position ? { left: `${position.x}px`, top: `${position.y}px` } : null,
  )
  useYdDomStyle(
    virtual.containerRef,
    virtualized ? { paddingTop: '0px', paddingBottom: '0px' } : null,
  )

  useEffect(() => {
    if (!open || active < 0) return
    if (virtualized) {
      if (activeRowIndex >= 0) virtual.scrollToIndex(activeRowIndex)
      return
    }
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active, activeRowIndex, displayOptions, open, virtualized, virtual.scrollToIndex])

  const updatePosition = () => {
    const trigger = triggerRef.current
    const panel = panelRef.current
    if (!trigger || !panel) return
    const rect = trigger.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const result = computePosition(
      { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      { width: panelRect.width, height: panelRect.height },
      {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      },
      { placement: 'bottom-start', offset: 6, padding: 8 },
    )
    panel.style.width = `${Math.max(rect.width, 160)}px`
    panel.style.left = `${Math.round(result.x)}px`
    panel.style.top = `${Math.round(result.y)}px`
    setPosition(result)
  }

  useEffect(() => {
    if (!open || (!disabled && !readonly)) return
    setOpen(false)
    triggerRef.current?.focus()
  }, [disabled, readonly, open])

  useYdIsomorphicLayoutEffect(() => {
    // Measure and place the panel before paint so opening never flashes at 0,0.
    // 在绘制前测量并定位，避免打开时在 0,0 处闪烁。
    if (open) updatePosition()
  }, [open])

  useEffect(() => {
    if (!open) return
    // Escape belongs to the newest overlay; a dialog above keeps the select open.
    // Escape 归属最新浮层；其上方打开的对话框不会同时关闭该选择器。
    const escapeGuard = createOverlayEscapeGuard()
    escapeGuardRef.current = escapeGuard
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !escapeGuard.isTopmost()) return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    const focusTimer = window.setTimeout(() => searchInputRef.current?.focus(), 0)
    return () => {
      escapeGuard.release()
      if (escapeGuardRef.current === escapeGuard) escapeGuardRef.current = null
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeydown, true)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      window.clearTimeout(focusTimer)
    }
  }, [open])

  const commit = (option: YdSelectOption) => {
    if (option.disabled || disabled || readonly) return
    if (multiple) {
      const set = new Set(selectedValues)
      if (set.has(option.value)) set.delete(option.value)
      else set.add(option.value)
      onChange?.([...set])
      setQuery('')
      searchInputRef.current?.focus()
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
    if (readonly && event.key !== 'Tab' && event.key !== 'Escape') return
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
      if (open && escapeGuardRef.current && !escapeGuardRef.current.isTopmost()) return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    } else if ((event.key === 'Home' || event.key === 'End') && open) {
      event.preventDefault()
      if (event.key === 'Home') {
        const index = displayOptions.findIndex((option) => !option.disabled)
        if (index >= 0) setActive(index)
      } else {
        for (let index = displayOptions.length - 1; index >= 0; index -= 1) {
          if (!displayOptions[index].disabled) {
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
    setQuery('')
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
        ref={(node) =>
          applyYdStyle(
            node,
            virtualItem
              ? {
                  position: 'absolute',
                  top: `${virtualItem.start}px`,
                  left: '0',
                  right: '0',
                  height: `${virtualRowHeight}px`,
                  minHeight: `${virtualRowHeight}px`,
                  boxSizing: 'border-box',
                  overflow: 'hidden',
                }
              : null,
          )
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
          {option.description && (
            <span className="block truncate text-xs text-subtle">{option.description}</span>
          )}
        </span>
        {isSelected && <YdIcon name="check" size={14} decorative className="yd-option-check" />}
      </div>
    )
  }

  return (
    <div className={cx('relative min-w-0', className)}>
      <div
        ref={triggerRef}
        id={selectId}
        className="yd-input-shell yd-select-trigger"
        data-size={resolvedSize === 'md' ? undefined : resolvedSize}
        data-invalid={invalid || Boolean(resolvedError) || undefined}
        data-disabled={disabled || undefined}
        data-readonly={readonly || undefined}
        data-open={open || undefined}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeOption ? optionId(active) : undefined}
        aria-label={labelledby ? undefined : ariaLabel}
        aria-labelledby={labelledby}
        aria-describedby={describedBy}
        aria-invalid={invalid || Boolean(resolvedError) || undefined}
        aria-disabled={disabled || undefined}
        aria-readonly={readonly || undefined}
        aria-busy={busy || undefined}
        onClick={() => {
          if (!disabled && !readonly) setOpen((current) => !current)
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
                    // Read-only and disabled selects never mutate tags. | 只读或禁用选择器不得修改标签。
                    if (disabled || readonly) return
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
          <span
            className={cx(
              'min-w-0 flex-1 truncate text-sm',
              selectedValues.length === 0 ? 'text-subtle' : 'text-foreground',
            )}
          >
            {selectedValues.length > 0
              ? selectedOptions[0]?.label
              : placeholder || t('select.placeholder')}
          </span>
        )}
        {busy && <YdSpinner size={14} decorative />}
        {clearable && selectedValues.length > 0 && !disabled && !readonly && (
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
        <YdIcon
          name="chevron-down"
          size={15}
          decorative
          className={cx('yd-affix transition-transform', open && 'rotate-180')}
        />
      </div>
      {name &&
        selectedValues.map((selected) => (
          <input key={String(selected)} type="hidden" name={name} value={String(selected)} />
        ))}

      {open &&
        target &&
        createPortal(
          <div ref={panelRef} className="yd-popover yd-select-popover">
            <div className="yd-select-search">
              <YdIcon name="search" size={14} decorative className="text-subtle" />
              <input
                ref={searchInputRef}
                className="yd-input"
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls={listboxId}
                aria-activedescendant={activeOption ? optionId(active) : undefined}
                aria-label={searchLabel}
                aria-invalid={invalid || Boolean(resolvedError) || undefined}
                aria-busy={busy || undefined}
                value={query}
                placeholder={t('select.search_placeholder')}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActive(0)
                }}
                onKeyDown={onSearchKeydown}
              />
            </div>
            <div
              ref={virtual.containerRef}
              id={listboxId}
              className="yd-select-options"
              role="listbox"
              aria-multiselectable={multiple || undefined}
              aria-label={ariaLabel || t('select.placeholder')}
              aria-busy={busy || undefined}
              onScroll={virtualized ? virtual.onScroll : undefined}
            >
              {resolvedError ? (
                <div className="px-3 py-6 text-center text-sm text-danger" role="alert">
                  {resolvedError}
                </div>
              ) : displayOptions.length === 0 ? (
                <div
                  className="flex items-center justify-center gap-2 px-3 py-6 text-center text-sm text-subtle"
                  role="status"
                >
                  {busy && <YdSpinner size={14} decorative />}
                  {busy ? t('select.loading') : t('select.no_options')}
                </div>
              ) : virtualized ? (
                <div
                  data-yd-select-virtual="true"
                  ref={(node) =>
                    applyYdStyle(node, {
                      position: 'relative',
                      width: '100%',
                      height: `${virtual.totalSize}px`,
                    })
                  }
                >
                  {virtual.items.map((item) => {
                    const row = rows[item.index]
                    if (!row) return null
                    if (row.kind === 'group') {
                      return (
                        <div
                          key={row.key}
                          className="yd-menu-label"
                          ref={(node) =>
                            applyYdStyle(node, {
                              position: 'absolute',
                              top: `${item.start}px`,
                              left: '0',
                              right: '0',
                              height: `${item.size}px`,
                              margin: '0',
                              overflow: 'hidden',
                            })
                          }
                        >
                          {row.label}
                        </div>
                      )
                    }
                    return (
                      <Fragment key={row.key}>
                        {renderOption(row.option, row.index, item)}
                      </Fragment>
                    )
                  })}
                </div>
              ) : (
                rows.map((row) =>
                  row.kind === 'group' ? (
                    <div key={row.key} className="yd-menu-label">
                      {row.label}
                    </div>
                  ) : (
                    <Fragment key={row.key}>{renderOption(row.option, row.index)}</Fragment>
                  ),
                )
              )}
            </div>
          </div>,
          target,
        )}
    </div>
  )
}
