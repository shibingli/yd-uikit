/*
 * React feedback, state boundaries and card surfaces.
 * React 反馈、状态边界与卡片表面。
 */
import { cx } from '@yd-uikit/headless'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { YdButton, YdSkeleton, YdSpinner } from './primitives'
import { YdIcon } from './icon'
import { useYdI18n } from './provider'
import type { YdTone } from './types'

export function YdAlert({
  tone = 'info',
  title,
  icon,
  dismissible = false,
  showIcon = true,
  code,
  requestId,
  onDismiss,
  children,
  className,
}: {
  tone?: YdTone
  title?: string
  icon?: string
  dismissible?: boolean
  /** Hide the leading semantic icon. | 隐藏前置语义图标。 */
  showIcon?: boolean
  /** Machine-readable error code for structured inline errors. | 结构化行内错误的机器可读错误码。 */
  code?: string
  /** Request ID for support correlation; never contains user data. | 用于支持排查的请求 ID，不含用户数据。 */
  requestId?: string
  onDismiss?: () => void
  /** Optional body; a title-only alert is valid. | 正文可选；仅标题的提示合法。 */
  children?: ReactNode
  className?: string
}) {
  const { t } = useYdI18n()
  const icons: Record<string, string> = {
    info: 'info',
    success: 'circle-check',
    warning: 'triangle-exclamation-point',
    danger: 'circle-x',
    primary: 'info',
    neutral: 'info',
  }
  return (
    <div
      className={cx('yd-alert', className)}
      data-tone={tone}
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
    >
      {showIcon && (
        <YdIcon
          name={icon ?? icons[tone] ?? 'info'}
          size={16}
          decorative
          className={cx(
            'mt-0.5 shrink-0',
            tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-info',
          )}
        />
      )}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children ? (
          <div className={title ? 'mt-0.5 text-muted' : undefined}>{children}</div>
        ) : null}
        {(code || requestId) && (
          <p className="yd-numeric mt-1 text-[11px] text-subtle">
            {code}
            {code && requestId ? ' · ' : ''}
            {requestId ? t('state.request_id', { id: requestId }) : ''}
          </p>
        )}
      </div>
      {dismissible && (
        <button
          type="button"
          className="rounded-sm p-0.5 text-subtle"
          aria-label={t('common.dismiss')}
          onClick={onDismiss}
        >
          <YdIcon name="x" size={14} decorative />
        </button>
      )}
    </div>
  )
}

export function YdEmptyState({
  title,
  description,
  icon = 'file-text',
  actionLabel,
  onAction,
  compact = false,
}: {
  title?: string
  description?: string
  icon?: string
  actionLabel?: string
  onAction?: () => void
  compact?: boolean
}) {
  const { t } = useYdI18n()
  return (
    <div className="yd-empty" data-compact={compact || undefined} role="status">
      <span className="yd-empty-icon" aria-hidden="true">
        <YdIcon name={icon} size={22} decorative />
      </span>
      <p className="text-sm font-semibold text-foreground">{title || t('state.empty_title')}</p>
      <p className="max-w-md text-xs text-muted">{description || t('state.empty_description')}</p>
      {actionLabel && (
        <YdButton size="sm" variant="outline" onClick={onAction}>
          {actionLabel}
        </YdButton>
      )}
    </div>
  )
}

export function YdErrorState({
  title,
  description,
  code,
  requestId,
  retryable = true,
  onRetry,
  compact = false,
}: {
  title?: string
  description?: string
  code?: string
  requestId?: string
  retryable?: boolean
  onRetry?: () => void
  compact?: boolean
}) {
  const { t } = useYdI18n()
  return (
    <div className="yd-empty" data-compact={compact || undefined} role="alert">
      <span className="yd-empty-icon" data-tone="danger" aria-hidden="true">
        <YdIcon name="circle-x" size={22} decorative />
      </span>
      <p className="text-sm font-semibold text-foreground">{title || t('state.error_title')}</p>
      <p className="max-w-md text-xs text-muted">{description || t('state.error_description')}</p>
      {(code || requestId) && (
        <p className="yd-numeric text-[11px] text-subtle">
          {code}
          {code && requestId ? ' · ' : ''}
          {requestId ? t('state.request_id', { id: requestId }) : ''}
        </p>
      )}
      {retryable && (
        <YdButton size="sm" variant="outline" icon="refresh-cw" onClick={onRetry}>
          {t('common.retry')}
        </YdButton>
      )}
    </div>
  )
}

export function YdLoadingState({
  label,
  skeleton = false,
  rows = 3,
}: {
  label?: string
  skeleton?: boolean
  rows?: number
}) {
  const { t } = useYdI18n()
  return (
    <div className="flex flex-col items-center gap-3 py-8" role="status" aria-live="polite">
      <YdSpinner size={20} />
      <p className="text-sm text-muted">{label || t('common.loading')}</p>
      {skeleton && <YdSkeleton lines={rows} height={10} />}
    </div>
  )
}

export type YdContentState = 'loading' | 'error' | 'empty' | 'partial' | 'unauthorized' | 'success'

export function YdStateShell({
  state = 'success',
  loadingLabel,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  errorTitle,
  errorDescription,
  errorCode,
  requestId,
  partialTitle,
  partialDescription,
  onRetry,
  onEmptyAction,
  children,
}: {
  state?: YdContentState
  loadingLabel?: string
  emptyTitle?: string
  emptyDescription?: string
  emptyActionLabel?: string
  errorTitle?: string
  errorDescription?: string
  errorCode?: string
  requestId?: string
  partialTitle?: string
  partialDescription?: string
  onRetry?: () => void
  onEmptyAction?: () => void
  children?: ReactNode
}) {
  const { t } = useYdI18n()
  if (state === 'loading') return <YdLoadingState label={loadingLabel} skeleton />
  if (state === 'error') {
    return (
      <YdErrorState
        title={errorTitle}
        description={errorDescription}
        code={errorCode}
        requestId={requestId}
        onRetry={onRetry}
      />
    )
  }
  if (state === 'empty') {
    return (
      <YdEmptyState
        title={emptyTitle}
        description={emptyDescription}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    )
  }
  if (state === 'unauthorized') {
    return (
      <div className="yd-empty" role="status">
        <span className="yd-empty-icon" aria-hidden="true">
          <YdIcon name="lock" size={22} decorative />
        </span>
        <p className="text-sm font-semibold text-foreground">{t('state.unauthorized_title')}</p>
        <p className="max-w-md text-xs text-muted">{t('state.unauthorized_description')}</p>
      </div>
    )
  }
  return (
    <div className="min-w-0">
      {state === 'partial' && (
        <YdAlert tone="warning" title={partialTitle || t('state.partial_title')} className="mb-3">
          {partialDescription || t('state.partial_description')}
        </YdAlert>
      )}
      {children}
    </div>
  )
}

export function YdCard({
  title,
  description,
  padding = 'md',
  hoverable = false,
  footer,
  header,
  children,
  className,
  as: Tag = 'section',
}: {
  title?: string
  description?: string
  padding?: 'none' | 'sm' | 'md' | 'lg'
  hoverable?: boolean
  footer?: ReactNode
  header?: ReactNode
  children: ReactNode
  className?: string
  as?: 'section' | 'div' | 'article'
}) {
  const paddingClass = padding === 'none' ? '' : padding === 'sm' ? 'p-3' : padding === 'lg' ? 'p-5' : 'p-4'
  return (
    <Tag className={cx('yd-card min-w-0 transition-shadow', hoverable && 'hover:shadow-raised', className)}>
      {(title || description || header) && (
        <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          {header ?? (
            <div className="min-w-0">
              {title && <h3 className="text-sm font-semibold text-foreground">{title}</h3>}
              {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
            </div>
          )}
        </header>
      )}
      <div className={paddingClass}>{children}</div>
      {footer && <footer className="border-t border-border px-4 py-3">{footer}</footer>}
    </Tag>
  )
}

export function YdStatCard({
  title,
  value,
  description,
  icon,
  tone = 'primary',
  trend = 'flat',
  delta,
  loading = false,
  clickable = false,
  onClick,
}: {
  title: string
  value?: string | number
  description?: string
  icon?: string
  tone?: YdTone
  trend?: 'up' | 'down' | 'flat'
  delta?: string
  loading?: boolean
  clickable?: boolean
  onClick?: (event: ReactMouseEvent | ReactKeyboardEvent) => void
}) {
  const toneClass =
    tone === 'danger'
      ? 'bg-danger-soft text-danger'
      : tone === 'success'
        ? 'bg-success-soft text-success'
        : tone === 'warning'
          ? 'bg-warning-soft text-warning'
          : tone === 'neutral'
            ? 'bg-surface-2 text-muted'
            : tone === 'info'
              ? 'bg-info-soft text-info'
              : 'bg-primary-soft text-primary'
  return (
    <div
      className={cx(
        'yd-card flex min-w-0 flex-col gap-2 p-4',
        clickable && 'cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2',
      )}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={(event) => {
        if (!clickable || !onClick) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onClick(event)
        }
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted">{title}</p>
        {icon && (
          <span className={cx('grid size-8 place-items-center rounded-full', toneClass)} aria-hidden="true">
            <YdIcon name={icon} size={16} decorative />
          </span>
        )}
      </div>
      {loading ? (
        <YdSkeleton width="55%" height={24} />
      ) : (
        <p className="yd-numeric text-2xl font-semibold leading-tight text-foreground">{value}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {delta && (
          <span
            className={cx(
              'inline-flex items-center gap-0.5 font-medium',
              trend === 'up' ? 'text-success' : trend === 'down' ? 'text-danger' : 'text-muted',
            )}
          >
            <YdIcon name={trend === 'up' ? 'trending-up' : trend === 'down' ? 'trending-down' : 'minus'} size={13} decorative />
            {delta}
          </span>
        )}
        {description && <span className="text-subtle">{description}</span>}
      </div>
    </div>
  )
}