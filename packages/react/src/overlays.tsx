/*
 * React overlays: dialog, drawer, confirm dialog and anchored popover.
 * React 浮层：对话框、抽屉、确认框与锚定浮层。
 */
import {
  computePosition,
  createFocusTrap,
  createOverlayEscapeGuard,
  cx,
  getFocusableElements,
  isTypingTarget,
  lockBodyScroll,
  type PositionResult,
} from '@yd-uikit/headless'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { YdButton } from './primitives'
import { YdIcon } from './icon'
import { useYdConfig, useYdI18n, useYdSize } from './provider'
import { useYdDomStyle, useYdIsomorphicLayoutEffect } from './style'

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
  panelClass?: string
}

export function YdDialog({
  open,
  onOpenChange,
  title,
  size,
  closable = true,
  closeOnOverlay = true,
  closeOnEscape = true,
  persistent = false,
  footer,
  children,
  ariaLabel,
  panelClass,
}: YdDialogProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const configuredSize = useYdSize()
  // Context size defaults the dialog; an explicit size still wins. `xs` maps to `sm`.
  // 上下文尺寸作为对话框默认值，显式 size 优先；`xs` 映射为 `sm`。
  const resolvedSize = size ?? (configuredSize === 'xs' ? 'sm' : configuredSize)
  const autoId = useId()
  const titleId = `yd-dialog-title-${autoId}`
  const panelRef = useRef<HTMLElement | null>(null)
  // Keep the latest close policy and callback available to the mount-time focus trap.
  // 让挂载时创建的焦点陷阱始终读到最新的关闭策略与回调。
  const latest = useRef({ onOpenChange, persistent, closeOnEscape })
  useEffect(() => {
    latest.current = { onOpenChange, persistent, closeOnEscape }
  })

  const requestClose = () => {
    const current = latest.current
    if (current.persistent) return
    current.onOpenChange?.(false)
  }

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const release = lockBodyScroll()
    // Rebuild the trap only when visibility changes so prop updates never move focus.
    // 仅在可见性变化时重建陷阱，属性更新不会移动焦点。
    const releaseTrap = createFocusTrap(panelRef.current!, {
      onEscape: () => {
        const current = latest.current
        if (current.persistent || !current.closeOnEscape) return
        current.onOpenChange?.(false)
      },
    })
    return () => {
      releaseTrap()
      release()
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div
      className="yd-overlay"
      onClick={(event) => {
        if (closeOnOverlay && event.target === event.currentTarget) requestClose()
      }}
    >
      <section
        ref={panelRef}
        className={cx('yd-dialog', panelClass)}
        data-size={resolvedSize}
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
                onClick={requestClose}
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
  size,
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
  const configuredSize = useYdSize()
  // Context size defaults the drawer; an explicit size still wins. `xs` maps to `sm`.
  // 上下文尺寸作为抽屉默认值，显式 size 优先；`xs` 映射为 `sm`。
  const resolvedSize = size ?? (configuredSize === 'xs' ? 'sm' : configuredSize)
  const autoId = useId()
  const titleId = `yd-drawer-title-${autoId}`
  const panelRef = useRef<HTMLElement | null>(null)
  // Keep the latest close policy and callback available to the mount-time focus trap.
  // 让挂载时创建的焦点陷阱始终读到最新的关闭策略与回调。
  const latest = useRef({ onOpenChange, persistent, closeOnEscape })
  useEffect(() => {
    latest.current = { onOpenChange, persistent, closeOnEscape }
  })
  const requestClose = () => {
    const current = latest.current
    if (current.persistent) return
    current.onOpenChange?.(false)
  }
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const release = lockBodyScroll()
    // Rebuild the trap only when visibility changes so prop updates never move focus.
    // 仅在可见性变化时重建陷阱，属性更新不会移动焦点。
    const releaseTrap = createFocusTrap(panelRef.current!, {
      onEscape: () => {
        const current = latest.current
        if (current.persistent || !current.closeOnEscape) return
        current.onOpenChange?.(false)
      },
    })
    return () => {
      releaseTrap()
      release()
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div
      className="yd-overlay"
      data-drawer="true"
      onClick={(event) => {
        if (closeOnOverlay && event.target === event.currentTarget) requestClose()
      }}
    >
      <aside
        ref={panelRef}
        className="yd-drawer"
        data-placement={placement}
        data-size={resolvedSize}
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
              onClick={requestClose}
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
  closeOnConfirm = true,
  hideCancel = false,
  onConfirm,
  onCancel,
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
  /** Close after confirming unless loading. | 非加载状态下确认后关闭。 */
  closeOnConfirm?: boolean
  /** Hide the cancel action. | 隐藏取消操作。 */
  hideCancel?: boolean
  onConfirm?: () => void
  onCancel?: () => void
  children?: ReactNode
}) {
  const { t } = useYdI18n()
  const close = () => onOpenChange?.(false)
  const cancel = () => {
    onCancel?.()
    close()
  }
  const confirm = () => {
    onConfirm?.()
    if (closeOnConfirm && !loading) close()
  }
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
          {!hideCancel && (
            <YdButton variant="outline" tone="neutral" disabled={loading} onClick={cancel}>
              {cancelLabel || t('common.cancel')}
            </YdButton>
          )}
          <YdButton tone={tone} loading={loading} onClick={confirm}>
            {confirmLabel || t('common.confirm')}
          </YdButton>
        </>
      }
    >
      {children ?? <p className="text-sm text-muted">{description || t('confirm.description')}</p>}
    </YdDialog>
  )
}

export interface YdPopoverProps {
  trigger: (attrs: ButtonHTMLAttributes<HTMLButtonElement>) => ReactNode
  children: ReactNode | ((close: () => void) => ReactNode)
  title?: string
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'
  className?: string
  /** Controlled open state; omit for uncontrolled usage. | 受控打开状态；省略时使用非受控模式。 */
  open?: boolean
  /** Initial open state for uncontrolled usage. | 非受控模式下的初始打开状态。 */
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Accessible name used when no title is provided. | 无标题时使用的可访问名称。 */
  ariaLabel?: string
  closable?: boolean
  disabled?: boolean
}

export function YdPopover({
  trigger,
  children,
  title,
  placement = 'bottom-start',
  className,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  ariaLabel,
  closable = false,
  disabled = false,
}: YdPopoverProps) {
  const { t } = useYdI18n()
  const config = useYdConfig()
  const autoId = useId()
  const panelId = `yd-popover-${autoId}`
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const [position, setPosition] = useState<PositionResult | null>(null)
  useYdDomStyle(
    panelRef,
    position ? { left: `${position.x}px`, top: `${position.y}px` } : null,
  )
  const controlled = controlledOpen !== undefined
  const isOpen = controlled ? controlledOpen : uncontrolledOpen
  // Event listeners outlive individual renders, so read the latest policy from a ref.
  // 事件监听器会跨渲染存活，因此从 ref 读取最新策略。
  const latest = useRef({ onOpenChange, disabled, controlled })
  useEffect(() => {
    latest.current = { onOpenChange, disabled, controlled }
  })

  const changeOpen = (next: boolean) => {
    if (!latest.current.controlled) setUncontrolledOpen(next)
    latest.current.onOpenChange?.(next)
  }
  const focusTrigger = () => {
    anchorRef.current?.querySelector<HTMLElement>('button, a, [tabindex]')?.focus()
  }
  const closeWithFocus = () => {
    changeOpen(false)
    focusTrigger()
  }
  const toggle = () => {
    if (latest.current.disabled) return
    changeOpen(!isOpen)
  }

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

  useYdIsomorphicLayoutEffect(() => {
    // Position before paint so the panel never renders at the viewport origin.
    // 在绘制前定位，避免面板在视口原点闪现。
    if (isOpen) update()
  }, [isOpen, placement])

  useEffect(() => {
    if (!isOpen) return
    // Escape belongs to the newest overlay; a dialog opened above keeps the popover intact.
    // Escape 归属最新浮层；其上方打开的对话框不会同时关闭该浮层。
    const escapeGuard = createOverlayEscapeGuard()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return
      changeOpen(false)
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || latest.current.disabled) return
      if (!escapeGuard.isTopmost()) return
      event.preventDefault()
      changeOpen(false)
      focusTrigger()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      escapeGuard.release()
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeydown, true)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [isOpen, placement])

  // Move focus into the panel once it opens so keyboard users land on the first action.
  // 面板打开后将焦点移入，让键盘用户直接落到第一个操作上。
  useEffect(() => {
    if (!isOpen) return
    const panel = panelRef.current
    if (!panel) return
    const first = getFocusableElements(panel)[0]
    ;(first ?? panel).focus({ preventScroll: true })
  }, [isOpen])

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    // Leave caret navigation inside text fields untouched.
    // 不干扰文本输入框内的光标移动。
    if (isTypingTarget(event.target)) return
    const panel = panelRef.current
    if (!panel) return
    const items = Array.from(
      panel.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]):not([aria-disabled="true"]), [role="menuitemradio"]:not([disabled]):not([aria-disabled="true"]), [role="menuitemcheckbox"]:not([disabled]):not([aria-disabled="true"])',
      ),
    )
    if (items.length === 0) return
    event.preventDefault()
    const active = document.activeElement
    const currentIndex = items.findIndex((item) => item === active || item.contains(active))
    let nextIndex: number
    if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = items.length - 1
    else if (currentIndex < 0) nextIndex = event.key === 'ArrowDown' ? 0 : items.length - 1
    else nextIndex = (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[nextIndex]?.focus()
  }

  const attrs: ButtonHTMLAttributes<HTMLButtonElement> = {
    'aria-expanded': isOpen,
    'aria-haspopup': 'dialog',
    'aria-controls': isOpen ? panelId : undefined,
    'aria-disabled': disabled || undefined,
    onClick: toggle,
    onKeyDown: (event) => {
      if (latest.current.disabled || isOpen) return
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault()
        changeOpen(true)
      }
    },
  }

  return (
    <>
      <span ref={anchorRef} className="inline-flex">
        {trigger(attrs)}
      </span>
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={panelId}
            ref={panelRef}
            className={cx('yd-popover', className)}
            role="dialog"
            aria-label={title || ariaLabel || t('popover.label')}
            tabIndex={-1}
            onKeyDown={onPanelKeyDown}
          >
            {(title || closable) && (
              <header className="mb-1 flex items-center justify-between gap-2 border-b border-border px-1.5 pb-1.5">
                <span className="text-xs font-semibold text-foreground">{title}</span>
                {closable && (
                  <button
                    type="button"
                    className="rounded-sm p-0.5 text-subtle"
                    aria-label={t('popover.close')}
                    onClick={closeWithFocus}
                  >
                    <YdIcon name="x" size={14} decorative />
                  </button>
                )}
              </header>
            )}
            {typeof children === 'function' ? children(() => changeOpen(false)) : children}
          </div>,
          portalTarget(config.teleportTo),
        )}
    </>
  )
}

/** Alias matching the Vue `YdModal` name. | 与 Vue `YdModal` 名称一致的别名。 */
export { YdDialog as YdModal }