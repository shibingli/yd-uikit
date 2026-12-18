/*
 * React overlays: dialog, drawer, confirm dialog and anchored popover.
 * React 浮层：对话框、抽屉、确认框与锚定浮层。
 */
import {
  computePosition,
  createFocusTrap,
  cx,
  lockBodyScroll,
  type PositionResult,
} from '@yd-uikit/headless'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { YdButton } from './primitives'
import { YdIcon } from './icon'
import { useYdConfig, useYdI18n } from './provider'

function portalTarget(target: HTMLElement | string | null): HTMLElement {
  if (target instanceof HTMLElement) return target
  if (typeof target === 'string') return document.querySelector<HTMLElement>(target) ?? document.body
  return document.body
}

export interface YdDialogProps {
  open: boolean
  onOpenChange?: (open: boolean) => void
  title?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  closable?: boolean
  closeOnOverlay?: boolean
  closeOnEscape?: boolean
  persistent?: boolean
  footer?: ReactNode
  children: ReactNode
  ariaLabel?: string
}

export function YdDialog({
  open,
  onOpenChange,
  title,
  size = 'md',
  closable = true,
  closeOnOverlay = true,
  closeOnEscape = true,
  persistent = false,
  footer,
  children,
  ariaLabel,
}: YdDialogProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const autoId = useId()
  const titleId = `yd-dialog-title-${autoId}`
  const panelRef = useRef<HTMLElement | null>(null)

  const close = () => {
    if (persistent) return
    onOpenChange?.(false)
  }

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const release = lockBodyScroll()
    const releaseTrap = createFocusTrap(panelRef.current!, {
      onEscape: persistent || !closeOnEscape ? undefined : close,
    })
    return () => {
      releaseTrap()
      release()
    }
  }, [open, persistent, closeOnEscape])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div
      className="yd-overlay"
      onClick={(event) => {
        if (closeOnOverlay && event.target === event.currentTarget) close()
      }}
    >
      <section
        ref={panelRef}
        className="yd-dialog"
        data-size={size}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel || t('dialog.title') : undefined}
        tabIndex={-1}
      >
        {(title || closable) && (
          <header className="yd-dialog-header">
            {title && (
              <h2 id={titleId} className="yd-dialog-title">
                {title}
              </h2>
            )}
            {closable && (
              <button
                type="button"
                className="rounded-sm p-1 text-subtle"
                aria-label={t('dialog.close')}
                onClick={close}
              >
                <YdIcon name="x" size={16} decorative />
              </button>
            )}
          </header>
        )}
        <div className="yd-dialog-body">{children}</div>
        {footer && <footer className="yd-dialog-footer">{footer}</footer>}
      </section>
    </div>,
    portalTarget(config.teleportTo),
  )
}

export function YdDrawer({
  open,
  onOpenChange,
  title,
  placement = 'right',
  size = 'md',
  closable = true,
  closeOnOverlay = true,
  closeOnEscape = true,
  persistent = false,
  footer,
  children,
  ariaLabel,
}: {
  open: boolean
  onOpenChange?: (open: boolean) => void
  title?: string
  placement?: 'left' | 'right'
  size?: 'sm' | 'md' | 'lg' | 'xl'
  closable?: boolean
  closeOnOverlay?: boolean
  closeOnEscape?: boolean
  persistent?: boolean
  footer?: ReactNode
  children: ReactNode
  ariaLabel?: string
}) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const autoId = useId()
  const titleId = `yd-drawer-title-${autoId}`
  const panelRef = useRef<HTMLElement | null>(null)
  const close = () => {
    if (!persistent) onOpenChange?.(false)
  }
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const release = lockBodyScroll()
    const releaseTrap = createFocusTrap(panelRef.current!, {
      onEscape: persistent || !closeOnEscape ? undefined : close,
    })
    return () => {
      releaseTrap()
      release()
    }
  }, [open, persistent, closeOnEscape])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div
      className="yd-overlay"
      data-drawer="true"
      onClick={(event) => {
        if (closeOnOverlay && event.target === event.currentTarget) close()
      }}
    >
      <aside
        ref={panelRef}
        className="yd-drawer"
        data-placement={placement}
        data-size={size}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel || t('drawer.title') : undefined}
        tabIndex={-1}
      >
        <header className="flex items-center gap-3 border-b border-border px-4 py-3">
          {title && (
            <h2 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">
              {title}
            </h2>
          )}
          {closable && (
            <button
              type="button"
              className="rounded-sm p-1 text-subtle"
              aria-label={t('drawer.close')}
              onClick={close}
            >
              <YdIcon name="x" size={16} decorative />
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">{footer}</footer>}
      </aside>
    </div>,
    portalTarget(config.teleportTo),
  )
}

export function YdConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  loading = false,
  onConfirm,
  children,
}: {
  open: boolean
  onOpenChange?: (open: boolean) => void
  title?: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger' | 'success' | 'warning' | 'neutral' | 'info'
  loading?: boolean
  onConfirm?: () => void
  children?: ReactNode
}) {
  const { t } = useYdI18n()
  return (
    <YdDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title || t('confirm.title')}
      size="sm"
      closable={!loading}
      persistent={loading}
      footer={
        <>
          <YdButton variant="outline" tone="neutral" disabled={loading} onClick={() => onOpenChange?.(false)}>
            {cancelLabel || t('common.cancel')}
          </YdButton>
          <YdButton tone={tone} loading={loading} onClick={onConfirm}>
            {confirmLabel || t('common.confirm')}
          </YdButton>
        </>
      }
    >
      {children ?? <p className="text-sm text-muted">{description || t('confirm.description')}</p>}
    </YdDialog>
  )
}

export function YdPopover({
  trigger,
  children,
  title,
  placement = 'bottom-start',
  className,
}: {
  trigger: (attrs: ButtonHTMLAttributes<HTMLButtonElement>) => ReactNode
  children: ReactNode | ((close: () => void) => ReactNode)
  title?: string
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'
  className?: string
}) {
  const config = useYdConfig()
  const autoId = useId()
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<PositionResult | null>(null)

  const update = () => {
    const anchor = anchorRef.current
    const panel = panelRef.current
    if (!anchor || !panel) return
    const rect = anchor.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const result = computePosition(
      { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      { width: panelRect.width, height: panelRect.height },
      { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
      { placement, offset: 6, padding: 8 },
    )
    panel.style.left = `${Math.round(result.x)}px`
    panel.style.top = `${Math.round(result.y)}px`
    setPosition(result)
  }

  useEffect(() => {
    if (!open) return
    update()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        anchorRef.current?.querySelector<HTMLElement>('button, a, [tabindex]')?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeydown, true)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, placement])

  const close = () => setOpen(false)
  const attrs: ButtonHTMLAttributes<HTMLButtonElement> = {
    'aria-expanded': open,
    'aria-haspopup': 'dialog',
    'aria-controls': open ? `yd-popover-${autoId}` : undefined,
    onClick: () => setOpen((value) => !value),
    onKeyDown: (event) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault()
        setOpen(true)
      }
      if (event.key === 'Escape') setOpen(false)
    },
  }

  return (
    <>
      <span ref={anchorRef} className="inline-flex">
        {trigger(attrs)}
      </span>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={`yd-popover-${autoId}`}
            ref={panelRef}
            className={cx('yd-popover', className)}
            role="dialog"
            aria-label={title}
            style={{ left: position?.x, top: position?.y }}
          >
            {title && (
              <header className="mb-1 flex items-center justify-between gap-2 border-b border-border px-1.5 pb-1.5">
                <span className="text-xs font-semibold text-foreground">{title}</span>
              </header>
            )}
            {typeof children === 'function' ? children(close) : children}
          </div>,
          portalTarget(config.teleportTo),
        )}
    </>
  )
}