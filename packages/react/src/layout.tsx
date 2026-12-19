/*
 * React page layout: app shell, page container, page header, breadcrumb and grid.
 * React 页面布局：应用外壳、页面容器、页头、面包屑与栅格。
 */
import { createFocusTrap, cx, lockBodyScroll } from '@yd-uikit/headless'
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { YdButton } from './primitives'
import { YdIcon } from './icon'
import { useYdI18n } from './provider'
import { useYdDomStyle } from './style'

export function YdAppShell({
  brand,
  sidebar,
  header,
  headerActions,
  footer,
  children,
  sidebarWidth = '16rem',
  collapsedWidth = '3.75rem',
  headerHeight = '3.5rem',
  mobileBreakpoint = 768,
  collapsed = false,
  onCollapsedChange,
  ariaLabel,
  brandLabel = 'YD',
}: {
  brand?: ReactNode
  sidebar: ReactNode
  header?: ReactNode
  headerActions?: ReactNode
  footer?: ReactNode
  children: ReactNode
  sidebarWidth?: string
  collapsedWidth?: string
  headerHeight?: string
  mobileBreakpoint?: number
  collapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  ariaLabel?: string
  brandLabel?: string
}) {
  const { t } = useYdI18n()
  const [isMobile, setIsMobile] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const releaseScroll = useRef<(() => void) | null>(null)
  const mobileTriggerRef = useRef<HTMLButtonElement | null>(null)
  const mobileDrawerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${mobileBreakpoint - 1}px)`)
    const sync = () => {
      setIsMobile(media.matches)
      if (!media.matches) setMobileOpen(false)
    }
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [mobileBreakpoint])

  useEffect(() => {
    if (mobileOpen) {
      releaseScroll.current ??= lockBodyScroll()
    } else {
      releaseScroll.current?.()
      releaseScroll.current = null
    }
  }, [mobileOpen])

  useEffect(() => {
    if (!isMobile || !mobileOpen || !mobileDrawerRef.current) return
    return createFocusTrap(mobileDrawerRef.current, {
      onEscape: () => setMobileOpen(false),
    })
  }, [isMobile, mobileOpen])

  useEffect(
    () => () => {
      releaseScroll.current?.()
    },
    [],
  )

  const shellRef = useRef<HTMLDivElement | null>(null)
  useYdDomStyle(shellRef, {
    '--yd-shell-sidebar-width': collapsed ? collapsedWidth : sidebarWidth,
    '--yd-shell-header-height': headerHeight,
  })
  useYdDomStyle(mobileDrawerRef, { width: 'min(18rem, 88vw)' })

  const sidebarContent = (
    <>
      <div className="yd-shell-brand">
        {brand ?? (
          <>
            <span className="yd-shell-brand-mark">{brandLabel.slice(0, 2)}</span>
            {!collapsed && <span className="truncate text-sm font-semibold">{brandLabel}</span>}
          </>
        )}
      </div>
      <div className="yd-shell-sidebar-scroll">{sidebar}</div>
    </>
  )

  return (
    <div ref={shellRef} className="yd-app-shell" aria-label={ariaLabel || t('layout.label')}>
      {!isMobile && (
        <aside className="yd-shell-sidebar" data-collapsed={collapsed || undefined} aria-label={t('nav.label')}>
          {sidebarContent}
        </aside>
      )}
      <div className="yd-shell-main">
        <header className="yd-shell-header">
          <button
            ref={mobileTriggerRef}
            type="button"
            className="yd-page-btn"
            aria-label={isMobile ? t('layout.open_sidebar') : collapsed ? t('nav.expand') : t('nav.collapse')}
            aria-expanded={isMobile ? mobileOpen : !collapsed}
            onClick={() => {
              if (isMobile) setMobileOpen((value) => !value)
              else onCollapsedChange?.(!collapsed)
            }}
          >
            <YdIcon name={isMobile ? 'menu' : collapsed ? 'panel-left-open' : 'panel-left-close'} size={17} decorative />
          </button>
          <div className="min-w-0 flex-1">{header}</div>
          {headerActions && <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">{headerActions}</div>}
        </header>
        <main id="yd-main-content" className="yd-shell-content" tabIndex={-1}>
          {children}
        </main>
        {footer && <footer className="yd-shell-footer">{footer}</footer>}
      </div>
      {isMobile && mobileOpen && (
        <div className="yd-overlay" data-drawer="true" onClick={(event) => event.target === event.currentTarget && setMobileOpen(false)}>
          <aside ref={mobileDrawerRef} className="yd-drawer" data-placement="left" role="dialog" aria-modal="true" aria-label={t('nav.label')}>
            <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
              <span className="text-sm font-semibold">{brandLabel}</span>
              <button type="button" className="yd-page-btn" aria-label={t('layout.close_sidebar')} onClick={() => setMobileOpen(false)}>
                <YdIcon name="x" size={16} decorative />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">{sidebar}</div>
          </aside>
        </div>
      )}
    </div>
  )
}

export interface YdLayoutProps {
  /** Optional page header. | 可选页眉。 */
  header?: ReactNode
  /** Optional sidebar. | 可选侧栏。 */
  aside?: ReactNode
  /** Optional footer inside the content column. | 内容列中的可选页脚。 */
  footer?: ReactNode
  /** Main content. | 主要内容。 */
  children: ReactNode
  headerHeight?: string | number
  asideWidth?: string | number
  collapsedWidth?: string | number
  collapsed?: boolean
  stickyHeader?: boolean
  stickyAside?: boolean
  asidePosition?: 'left' | 'right'
  contentPadding?: string | number
  ariaLabel?: string
  className?: string
}

/*
 * Classic application layout with optional header, aside, content and footer.
 * 经典应用布局，支持可选页眉、侧栏、内容与页脚。
 */
export function YdLayout({
  header,
  aside,
  footer,
  children,
  headerHeight = '3.5rem',
  asideWidth = '16rem',
  collapsedWidth = '3.5rem',
  collapsed = false,
  stickyHeader = true,
  stickyAside = true,
  asidePosition = 'left',
  contentPadding = '1.25rem',
  ariaLabel,
  className,
}: YdLayoutProps) {
  const { t } = useYdI18n()
  const toCssSize = (value: string | number): string =>
    typeof value === 'number' ? `${value}px` : /^\d+$/.test(value) ? `${value}px` : value
  const layoutRef = useRef<HTMLDivElement | null>(null)
  useYdDomStyle(layoutRef, {
    '--yd-layout-header-height': toCssSize(headerHeight),
    '--yd-layout-aside-width': toCssSize(collapsed ? collapsedWidth : asideWidth),
    '--yd-layout-content-padding': toCssSize(contentPadding),
  })
  return (
    <div
      ref={layoutRef}
      className={cx('yd-layout', className)}
      aria-label={ariaLabel || t('layout.label')}
    >
      {header && (
        <header className={cx('yd-layout-header', stickyHeader && 'sticky top-0')}>{header}</header>
      )}
      <div className="yd-layout-body">
        {aside && (
          <aside
            className={cx(
              'yd-layout-aside',
              stickyAside && 'sticky',
              asidePosition === 'right' ? 'order-2' : 'order-1',
            )}
            data-collapsed={collapsed ? 'true' : undefined}
          >
            {aside}
          </aside>
        )}
        <div className={cx('yd-layout-main', asidePosition === 'right' ? 'order-1' : 'order-2')}>
          <main className="yd-layout-content" tabIndex={-1}>
            {children}
          </main>
          {footer && <footer className="yd-layout-footer">{footer}</footer>}
        </div>
      </div>
    </div>
  )
}

export function YdPage({
  maxWidth = 'full',
  padding = 'md',
  gap = 'md',
  children,
  className,
}: {
  maxWidth?: number | string
  padding?: 'none' | 'sm' | 'md' | 'lg'
  gap?: 'none' | 'sm' | 'md' | 'lg'
  children: ReactNode
  className?: string
}) {
  const width = typeof maxWidth === 'number' ? `${maxWidth}px` : maxWidth
  const paddingValue = { none: '0', sm: '0.75rem', md: '1.25rem', lg: '2rem' }[padding]
  const gapValue = { none: '0', sm: '0.75rem', md: '1rem', lg: '1.5rem' }[gap]
  const pageRef = useRef<HTMLDivElement | null>(null)
  useYdDomStyle(pageRef, {
    // `full` means no cap; the stylesheet already stretches the page to 100%.
    // `full` 表示不设上限；样式表已让页面铺满宽度。
    maxWidth: width === 'full' ? undefined : width,
    padding: paddingValue,
    gap: gapValue,
  })
  return (
    <div ref={pageRef} className={cx('yd-page flex w-full flex-col', className)}>
      {children}
    </div>
  )
}

export function YdPageHeader({
  title,
  description,
  breadcrumb,
  actions,
  showBack = false,
  backLabel,
  backHref,
  onBack,
  children,
}: {
  title?: string
  description?: string
  breadcrumb?: ReactNode
  actions?: ReactNode
  showBack?: boolean
  backLabel?: string
  /** Renders the back control as a real link, preserving middle-click/new-tab. | 返回控件渲染为真实链接，支持中键与新标签打开。 */
  backHref?: string
  onBack?: (event: ReactMouseEvent<HTMLElement>) => void
  children?: ReactNode
}) {
  const { t } = useYdI18n()
  const backText = backLabel || t('common.back')
  return (
    <header className="yd-page-header">
      {breadcrumb && <div className="mb-2">{breadcrumb}</div>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {showBack &&
            (backHref ? (
              <a
                className="yd-page-btn mt-0.5 shrink-0"
                href={backHref}
                aria-label={backText}
                title={backText}
                onClick={(event) => onBack?.(event)}
              >
                <YdIcon name="arrow-left" size={16} decorative />
              </a>
            ) : (
              <YdButton variant="ghost" tone="neutral" size="sm" iconOnly icon="arrow-left" aria-label={backText} onClick={onBack} />
            ))}
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold leading-tight text-foreground">{title}</h1>
            {description && <p className="mt-1 break-words text-sm text-muted">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
      </div>
      {children}
    </header>
  )
}

export interface YdBreadcrumbItem {
  key?: string
  label: string
  href?: string
  icon?: string
}

export function YdBreadcrumb({
  items,
  ariaLabel,
  onSelect,
}: {
  items: YdBreadcrumbItem[]
  ariaLabel?: string
  onSelect?: (item: YdBreadcrumbItem, index: number) => void
}) {
  const { t } = useYdI18n()
  return (
    <nav aria-label={ariaLabel || t('breadcrumb.label')}>
      <ol className="flex flex-wrap items-center gap-1 text-xs text-muted">
        {items.map((item, index) => (
          <li key={item.key ?? `${item.label}-${index}`} className="flex items-center gap-1">
            {index > 0 && <YdIcon name="chevron-right" size={12} decorative className="shrink-0 text-subtle" />}
            {item.href && index < items.length - 1 ? (
              <a
                href={item.href}
                className="inline-flex items-center gap-1 rounded-sm px-0.5 focus-visible:outline-2 focus-visible:outline-primary"
                onClick={() => onSelect?.(item, index)}
              >
                {item.icon && <YdIcon name={item.icon} size={12} decorative />}
                {item.label}
              </a>
            ) : (
              <span
                className={cx('inline-flex items-center gap-1 px-0.5', index === items.length - 1 && 'font-medium text-foreground')}
                aria-current={index === items.length - 1 ? 'page' : undefined}
              >
                {item.icon && <YdIcon name={item.icon} size={12} decorative />}
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function YdRow({
  gutter = 16,
  rowGutter = 16,
  align = 'stretch',
  children,
  className,
}: {
  gutter?: number | string
  rowGutter?: number | string
  align?: 'start' | 'center' | 'end' | 'stretch'
  children: ReactNode
  className?: string
}) {
  const rowRef = useRef<HTMLDivElement | null>(null)
  useYdDomStyle(rowRef, {
    '--yd-row-gap': typeof gutter === 'number' ? `${gutter}px` : gutter,
    '--yd-row-row-gap': typeof rowGutter === 'number' ? `${rowGutter}px` : rowGutter,
    '--yd-row-align': align,
  })
  return (
    <div ref={rowRef} className={cx('yd-row', className)}>
      {children}
    </div>
  )
}

export function YdCol({
  span = 24,
  xs,
  sm,
  md,
  lg,
  xl,
  xxl,
  children,
  className,
}: {
  span?: number
  xs?: number
  sm?: number
  md?: number
  lg?: number
  xl?: number
  xxl?: number
  children: ReactNode
  className?: string
}) {
  const clamp = (value?: number) => (value === undefined ? undefined : String(Math.min(24, Math.max(1, value))))
  const colRef = useRef<HTMLDivElement | null>(null)
  useYdDomStyle(colRef, {
    '--yd-col-span': clamp(span),
    '--yd-col-xs': clamp(xs),
    '--yd-col-sm': clamp(sm),
    '--yd-col-md': clamp(md),
    '--yd-col-lg': clamp(lg),
    '--yd-col-xl': clamp(xl),
    '--yd-col-2xl': clamp(xxl),
  })
  return (
    <div ref={colRef} className={cx('yd-col', className)}>
      {children}
    </div>
  )
}