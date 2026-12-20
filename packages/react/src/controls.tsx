/*
 * React identity and preference controls.
 * React 身份与偏好控件。
 */
import { copyImage, copyText, type YdThemeMode } from '@yd-uikit/headless'
import { useEffect, useRef, useState } from 'react'
import { YdAvatar, YdButton, YdInput, YdSpinner } from './primitives'
import { YdConfirmDialog, YdPopover } from './overlays'
import { YdIcon } from './icon'
import { useYdConfig, useYdI18n, useYdTheme } from './provider'
import type { YdLocaleOption, YdTenant } from './types'
import { useToast } from './provider'

export function YdThemeSwitch({
  variant = 'button',
  showLabel = false,
  className,
}: {
  variant?: 'button' | 'dropdown'
  showLabel?: boolean
  className?: string
}) {
  const { t } = useYdI18n()
  const { mode, resolved, setMode, toggle } = useYdTheme()
  const modes: Array<{ value: YdThemeMode; icon: string; label: string }> = [
    { value: 'light', icon: 'sun', label: t('theme.light') },
    { value: 'dark', icon: 'moon', label: t('theme.dark') },
    { value: 'system', icon: 'monitor', label: t('theme.system') },
  ]
  const currentLabel = modes.find((item) => item.value === mode)?.label ?? ''
  if (variant === 'button') {
    return (
      <YdButton
        variant="outline"
        tone="neutral"
        size="sm"
        icon={resolved === 'dark' ? 'moon' : 'sun'}
        aria-label={t('theme.switch')}
        title={t('theme.current', { theme: currentLabel })}
        className={className}
        onClick={() => toggle()}
      >
        {showLabel ? currentLabel : null}
      </YdButton>
    )
  }
  return (
    <span className={className}>
      <YdPopover
        title={t('theme.switch')}
        trigger={(attrs) => (
          <YdButton
            {...attrs}
            variant="outline"
            tone="neutral"
            size="sm"
            icon={mode === 'system' ? 'monitor' : resolved === 'dark' ? 'moon' : 'sun'}
            aria-label={t('theme.switch')}
          >
            {showLabel ? currentLabel : null}
            <YdIcon name="chevron-down" size={12} decorative />
          </YdButton>
        )}
      >
        <div role="menu" aria-label={t('theme.label')} className="flex flex-col gap-0.5">
          {modes.map((item) => (
            <button
              key={item.value}
              type="button"
              className="yd-menu-item"
              role="menuitemradio"
              aria-checked={mode === item.value}
              onClick={() => setMode(item.value)}
            >
              <YdIcon name={item.icon} size={15} decorative />
              <span className="flex-1">{item.label}</span>
              {mode === item.value && <YdIcon name="check" size={14} decorative className="text-primary" />}
            </button>
          ))}
        </div>
      </YdPopover>
    </span>
  )
}

export function YdLocaleSwitch({
  variant = 'button',
  showLabel = false,
  locales,
  className,
}: {
  variant?: 'button' | 'dropdown'
  showLabel?: boolean
  locales?: YdLocaleOption[]
  className?: string
}) {
  const { locale, t, controller } = useYdI18n()
  const config = useYdConfig()
  const options = locales ?? config.localeOptions
  const labelFor = (option: YdLocaleOption) =>
    option.label ||
    (option.labelKey ? t(option.labelKey) : option.value === 'zh-CN' ? t('locale.zh_cn') : option.value === 'en-US' ? t('locale.en_us') : option.value)
  const current = options.find((option) => option.value === locale)
  const short = locale.startsWith('zh')
    ? t('locale.short_zh')
    : locale.startsWith('en')
      ? t('locale.short_en')
      : locale.slice(0, 2).toUpperCase()
  const cycle = () => {
    const index = options.findIndex((option) => option.value === locale)
    const next = options[(index + 1) % Math.max(1, options.length)]
    if (next) controller.setLocale(next.value)
  }
  if (variant === 'button') {
    return (
      <YdButton
        variant="outline"
        tone="neutral"
        size="sm"
        icon="languages"
        aria-label={t('locale.switch')}
        className={className}
        onClick={cycle}
      >
        {showLabel ? (current ? labelFor(current) : locale) : short}
      </YdButton>
    )
  }
  return (
    <span className={className}>
      <YdPopover
        title={t('locale.switch')}
        trigger={(attrs) => (
          <YdButton {...attrs} variant="outline" tone="neutral" size="sm" icon="languages" aria-label={t('locale.switch')}>
            {showLabel ? (current ? labelFor(current) : locale) : short}
            <YdIcon name="chevron-down" size={12} decorative />
          </YdButton>
        )}
      >
        <div role="menu" aria-label={t('locale.label')} className="flex flex-col gap-0.5">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className="yd-menu-item"
              role="menuitemradio"
              aria-checked={option.value === locale}
              onClick={() => controller.setLocale(option.value)}
            >
              <span className="flex-1">{labelFor(option)}</span>
              {option.value === locale && <YdIcon name="check" size={14} decorative className="text-primary" />}
            </button>
          ))}
        </div>
      </YdPopover>
    </span>
  )
}

export function YdTenantSwitch({
  tenants,
  value,
  onChange,
  variant = 'dropdown',
  searchable = true,
  loading = false,
  className,
}: {
  tenants: YdTenant[]
  value?: string
  onChange?: (tenant: YdTenant) => void
  variant?: 'dropdown' | 'list'
  searchable?: boolean
  loading?: boolean
  className?: string
}) {
  const { t, locale } = useYdI18n()
  const [query, setQuery] = useState('')
  const current = tenants.find((tenant) => tenant.value === value)
  /*
   * Keep the visible tenant name inside the trigger's accessible name so
   * label-content-name-mismatch never hides which tenant is selected.
   * 让触发按钮的可访问名称包含可见租户名，避免 label-content-name-mismatch 隐藏当前租户。
   */
  const baseTriggerLabel = t('tenant.switch')
  const visibleTenantName = current?.label || baseTriggerLabel
  const triggerLabel = baseTriggerLabel.includes(visibleTenantName)
    ? baseTriggerLabel
    : `${baseTriggerLabel}${locale.startsWith('zh') ? '，' : ', '}${visibleTenantName}`
  const filtered = tenants.filter((tenant) => {
    const needle = query.trim().toLowerCase()
    if (!needle) return true
    return tenant.label.toLowerCase().includes(needle) || (tenant.description ?? '').toLowerCase().includes(needle)
  })
  const choose = (tenant: YdTenant) => {
    if (tenant.disabled) return
    onChange?.(tenant)
  }
  const list = (
    <div className="flex flex-col gap-1">
      {searchable && <YdInput value={query} onChange={setQuery} size="sm" prefixIcon="search" placeholder={t('tenant.search')} ariaLabel={t('tenant.search')} />}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-subtle">
          <YdSpinner size={14} decorative />
          {t('tenant.loading')}
        </div>
      ) : (
        <div className="max-h-64 overflow-y-auto" role="listbox" aria-label={t('tenant.label')}>
          {filtered.map((tenant) => (
            <button
              key={tenant.value}
              type="button"
              className="yd-menu-item"
              role="option"
              aria-selected={tenant.value === value}
              disabled={tenant.disabled}
              onClick={() => choose(tenant)}
            >
              <YdAvatar src={tenant.avatar} name={tenant.label} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{tenant.label}</span>
                {tenant.description && <span className="block truncate text-[11px] text-subtle">{tenant.description}</span>}
              </span>
              {tenant.value === value && <YdIcon name="check" size={14} decorative className="text-primary" />}
            </button>
          ))}
          {filtered.length === 0 && <p className="py-4 text-center text-xs text-subtle">{t('tenant.empty')}</p>}
        </div>
      )}
    </div>
  )
  if (variant === 'list') return <div className={className}>{list}</div>
  return (
    <span className={className}>
      <YdPopover
        title={t('tenant.switch')}
        trigger={(attrs) => (
          <button
            {...attrs}
            type="button"
            className="yd-input-shell yd-select-trigger min-w-44"
            data-size="sm"
            aria-label={triggerLabel}
          >
            {current ? <YdAvatar src={current.avatar} icon="building-complex" size="sm" /> : null}
            <span className="min-w-0 flex-1 truncate text-left text-sm text-foreground">{current?.label || t('tenant.switch')}</span>
            <YdIcon name="chevron-down" size={14} decorative className="text-subtle" />
          </button>
        )}
      >
        {list}
      </YdPopover>
    </span>
  )
}

export function YdLogoutButton({
  display = 'both',
  label,
  confirm = false,
  onLogout,
  loading = false,
  disabled = false,
  confirmTitle,
  confirmDescription,
}: {
  display?: 'text' | 'icon' | 'both'
  label?: string
  confirm?: boolean
  onLogout?: () => void
  loading?: boolean
  disabled?: boolean
  confirmTitle?: string
  confirmDescription?: string
}) {
  const { t } = useYdI18n()
  const [confirming, setConfirming] = useState(false)
  const text = label || t('logout.label')
  return (
    <>
      <YdButton
        variant="ghost"
        tone="danger"
        size="sm"
        icon={display === 'text' ? undefined : 'log-out'}
        iconOnly={display === 'icon'}
        loading={loading}
        disabled={disabled}
        aria-label={text}
        onClick={() => {
          if (confirm) setConfirming(true)
          else onLogout?.()
        }}
      >
        {display !== 'icon' ? text : null}
      </YdButton>
      {confirm && (
        <YdConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={confirmTitle || t('logout.confirm_title')}
          description={confirmDescription || t('logout.confirm_description')}
          confirmLabel={t('logout.confirm')}
          onConfirm={() => {
            setConfirming(false)
            onLogout?.()
          }}
        />
      )}
    </>
  )
}

export function YdCopyButton({
  text = '',
  image,
  label,
  iconOnly = false,
  onCopied,
  onError,
  className,
}: {
  text?: string
  image?: string | Blob | HTMLCanvasElement
  label?: string
  iconOnly?: boolean
  onCopied?: () => void
  onError?: (error: unknown) => void
  className?: string
}) {
  const { t } = useYdI18n()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  const copy = async () => {
    setBusy(true)
    try {
      const result = image !== undefined ? await copyImage(image) : await copyText(text)
      if (!result.ok) throw new Error(t('copy.failed'))
      setCopied(true)
      onCopied?.()
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      onError?.(error)
    } finally {
      setBusy(false)
    }
  }
  const current = copied ? t('common.copied') : label || (image ? t('copy.image') : t('copy.text'))
  return (
    <YdButton
      variant="outline"
      tone="neutral"
      size="sm"
      icon={copied ? 'check' : 'copy'}
      iconOnly={iconOnly}
      loading={busy}
      className={className}
      aria-label={current}
      onClick={copy}
    >
      {!iconOnly ? current : null}
    </YdButton>
  )
}

export { useToast }