/*
 * React configuration, i18n, theme and toast providers.
 * React 配置、i18n、主题与轻提示 Provider。
 */
import {
  createI18nController,
  createThemeController,
  ydI18n,
  ydTheme,
  type I18nController,
  type ThemeController,
  type YdDensity,
  type YdLocaleMessages,
  type YdThemeMode,
} from '@yd-uikit/headless'
import type { YdControlSize } from '@yd-uikit/tokens'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { YdLocaleOption, YdToastItem, YdTone } from './types'
import { YdIcon } from './icon'

export interface YdConfig {
  i18n: I18nController
  theme: ThemeController
  size: YdControlSize
  localeOptions: YdLocaleOption[]
  teleportTo: HTMLElement | string | null
}

const defaultConfig: YdConfig = {
  i18n: ydI18n,
  theme: ydTheme,
  size: 'md',
  localeOptions: [
    { value: 'zh-CN', labelKey: 'locale.zh_cn' },
    { value: 'en-US', labelKey: 'locale.en_us' },
  ],
  teleportTo: null,
}

const YdConfigContext = createContext<YdConfig>(defaultConfig)

export interface YdProviderProps {
  children: ReactNode
  i18n?: I18nController
  theme?: ThemeController
  locale?: string
  fallbackLocale?: string
  messages?: YdLocaleMessages
  themeMode?: YdThemeMode
  density?: YdDensity
  size?: YdControlSize
  localeOptions?: YdLocaleOption[]
  teleportTo?: HTMLElement | string
  persist?: boolean
  withToasts?: boolean
}

export function YdProvider({
  children,
  i18n: externalI18n,
  theme: externalTheme,
  locale,
  fallbackLocale,
  messages,
  themeMode,
  density,
  size = 'md',
  localeOptions,
  teleportTo,
  persist = true,
  withToasts = true,
}: YdProviderProps) {
  const [i18n] = useState(
    () =>
      externalI18n ??
      createI18nController({
        locale,
        fallbackLocale,
        messages,
        persist,
        detect: true,
      }),
  )
  const [theme] = useState(
    () =>
      externalTheme ??
      createThemeController({
        mode: themeMode ?? 'system',
        density: density ?? 'comfortable',
        persist,
      }),
  )
  const ownsTheme = useRef(!externalTheme)

  useEffect(
    () => () => {
      if (ownsTheme.current) theme.destroy()
    },
    [theme],
  )

  useEffect(() => {
    if (locale) i18n.setLocale(locale)
  }, [i18n, locale])
  useEffect(() => {
    if (themeMode) theme.setMode(themeMode)
  }, [theme, themeMode])
  useEffect(() => {
    if (density) theme.setDensity(density)
  }, [theme, density])

  const options = useMemo<YdLocaleOption[]>(
    () =>
      localeOptions ?? [
        { value: 'zh-CN', labelKey: 'locale.zh_cn' },
        { value: 'en-US', labelKey: 'locale.en_us' },
      ],
    [localeOptions],
  )
  const config = useMemo<YdConfig>(
    () => ({ i18n, theme, size, localeOptions: options, teleportTo: teleportTo ?? null }),
    [i18n, theme, size, options, teleportTo],
  )

  return (
    <YdConfigContext.Provider value={config}>
      <ToastProvider withViewport={withToasts}>{children}</ToastProvider>
    </YdConfigContext.Provider>
  )
}

export function useYdConfig(): YdConfig {
  return useContext(YdConfigContext)
}

export function useYdI18n(): {
  t: (key: string, params?: Record<string, string | number | boolean | null | undefined>) => string
  locale: string
  controller: I18nController
  setLocale: (locale: string) => void
  availableLocales: string[]
} {
  const { i18n } = useYdConfig()
  const subscribe = useCallback((listener: () => void) => i18n.subscribe(listener), [i18n])
  const locale = useSyncExternalStore(
    subscribe,
    () => i18n.locale,
    () => i18n.locale,
  )
  const t = useCallback(
    (key: string, params?: Record<string, string | number | boolean | null | undefined>) =>
      i18n.t(key, params),
    [i18n, locale],
  )
  return {
    t,
    locale,
    controller: i18n,
    setLocale: (value) => i18n.setLocale(value),
    availableLocales: i18n.availableLocales,
  }
}

export function useYdTheme(): {
  mode: YdThemeMode
  resolved: 'light' | 'dark'
  density: YdDensity
  theme: ThemeController
  setMode: (mode: YdThemeMode) => void
  setDensity: (density: YdDensity) => void
  toggle: () => YdThemeMode
} {
  const { theme } = useYdConfig()
  const subscribe = useCallback((listener: () => void) => theme.subscribe(() => listener()), [theme])
  const mode = useSyncExternalStore(
    subscribe,
    () => theme.mode,
    () => theme.mode,
  )
  const resolved = useSyncExternalStore(
    subscribe,
    () => theme.resolved,
    () => theme.resolved,
  )
  const density = useSyncExternalStore(
    subscribe,
    () => theme.density,
    () => theme.density,
  )
  return {
    mode,
    resolved,
    density,
    theme,
    setMode: (value) => theme.setMode(value),
    setDensity: (value) => theme.setDensity(value),
    toggle: () => theme.toggle(),
  }
}

export function useYdSize(): YdControlSize {
  return useYdConfig().size
}

// ---------------------------------------------------------------------------
// Toast context
// ---------------------------------------------------------------------------

interface ToastApi {
  toasts: YdToastItem[]
  show: (options: Omit<YdToastItem, 'id'> & { id?: string }) => string
  dismiss: (id: string) => void
  clear: () => void
  success: (message: string, title?: string) => string
  error: (message: string, title?: string) => string
  warning: (message: string, title?: string) => string
  info: (message: string, title?: string) => string
}

const ToastContext = createContext<ToastApi | null>(null)

let toastSequence = 0

function ToastProvider({ children, withViewport }: { children: ReactNode; withViewport: boolean }) {
  const [toasts, setToasts] = useState<YdToastItem[]>([])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
    setToasts((list) => list.filter((item) => item.id !== id))
  }, [])

  const show = useCallback(
    (options: Omit<YdToastItem, 'id'> & { id?: string }) => {
      toastSequence += 1
      const id = options.id ?? `yd-toast-${Date.now().toString(36)}-${toastSequence}`
      const item: YdToastItem = { ...options, id }
      setToasts((list) => {
        const index = list.findIndex((toast) => toast.id === id)
        if (index >= 0) return list.map((toast, position) => (position === index ? item : toast))
        return [...list.slice(-4), item]
      })
      const duration = options.duration ?? 4000
      const existing = timers.current.get(id)
      if (existing) clearTimeout(existing)
      timers.current.delete(id)
      if (duration > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), duration),
        )
      }
      return id
    },
    [dismiss],
  )

  useEffect(() => {
    const map = timers.current
    return () => {
      for (const timer of map.values()) clearTimeout(timer)
      map.clear()
    }
  }, [])

  const api = useMemo<ToastApi>(
    () => ({
      toasts,
      show,
      dismiss,
      clear: () => {
        setToasts([])
        for (const timer of timers.current.values()) clearTimeout(timer)
        timers.current.clear()
      },
      success: (message, title) => show({ message, title, tone: 'success' }),
      error: (message, title) => show({ message, title, tone: 'danger', duration: 6000 }),
      warning: (message, title) => show({ message, title, tone: 'warning', duration: 5000 }),
      info: (message, title) => show({ message, title, tone: 'info' }),
    }),
    [toasts, show, dismiss],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      {withViewport && <YdToastViewport />}
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used inside YdProvider. | useToast 必须在 YdProvider 内使用。')
  }
  return context
}

export function YdToastViewport() {
  const { toasts, dismiss } = useToast()
  const { t } = useYdI18n()
  const config = useYdConfig()
  if (typeof document === 'undefined') return null
  const target =
    config.teleportTo instanceof HTMLElement
      ? config.teleportTo
      : typeof config.teleportTo === 'string'
        ? document.querySelector(config.teleportTo) ?? document.body
        : document.body
  const icons: Record<string, string> = {
    success: 'circle-check',
    danger: 'circle-x',
    warning: 'triangle-exclamation-point',
    info: 'info',
    primary: 'info',
    neutral: 'info',
  }
  return createPortal(
    <div className="yd-toast-region" aria-live="polite" aria-relevant="additions">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="yd-toast"
          data-tone={toast.tone}
          role={toast.tone === 'danger' ? 'alert' : 'status'}
        >
          <YdIcon
            name={icons[toast.tone ?? 'info'] ?? 'info'}
            size={16}
            decorative
            className={cxToastTone(toast.tone)}
          />
          <div className="min-w-0 flex-1">
            {toast.title && <p className="text-sm font-semibold">{toast.title}</p>}
            <p className="text-sm text-muted">{toast.message}</p>
          </div>
          <button
            type="button"
            className="rounded-sm p-0.5 text-subtle"
            aria-label={t('toast.close')}
            onClick={() => dismiss(toast.id)}
          >
            <YdIcon name="x" size={14} decorative />
          </button>
        </div>
      ))}
    </div>,
    target,
  )
}

function cxToastTone(tone?: YdTone): string {
  if (tone === 'danger') return 'mt-0.5 shrink-0 text-danger'
  if (tone === 'success') return 'mt-0.5 shrink-0 text-success'
  if (tone === 'warning') return 'mt-0.5 shrink-0 text-warning'
  return 'mt-0.5 shrink-0 text-info'
}