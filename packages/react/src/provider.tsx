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
  detect?: boolean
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
  detect = false,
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
        // Detection is opt-in so SSR and hydration both start from the documented zh-CN default.
        // 语言检测需显式开启，确保 SSR 与客户端水合都从文档约定的默认 zh-CN 开始。
        detect,
      }),
  )
  const [theme] = useState(
    () =>
      externalTheme ??
      createThemeController({
        // Only pass explicit overrides so persisted mode/density remain authoritative.
        // 仅传递显式覆盖值，使持久化的主题/密度保持最高优先级。
        ...(themeMode !== undefined ? { mode: themeMode } : {}),
        ...(density !== undefined ? { density } : {}),
        persist,
      }),
  )
  const ownsTheme = useRef(!externalTheme)
  const ownsI18n = useRef(!externalI18n)

  useEffect(() => {
    // Hydrate only after mount so server markup and the first client render share deterministic
    // defaults; external controllers are controlled by their owner and are never re-hydrated.
    // 仅在挂载后采纳持久化状态，使服务端标记与客户端首帧共享确定默认值；
    // 外部控制器由其所有者控制，Provider 不重新水合。
    i18n.revive()
    if (ownsI18n.current) i18n.hydrate()
    i18n.syncDocumentLang()
    return () => {
      if (ownsI18n.current) i18n.destroy()
    }
  }, [i18n])

  useEffect(() => {
    // StrictMode runs cleanup then re-runs this effect; revive restores media/storage listeners.
    // StrictMode 会先清理再重跑该副作用；revive 恢复媒体查询与存储监听。
    theme.revive()
    if (ownsTheme.current) theme.hydrate()
    return () => {
      if (ownsTheme.current) theme.destroy()
    }
  }, [theme])

  useEffect(() => {
    if (locale) i18n.setLocale(locale)
  }, [i18n, locale])
  useEffect(() => {
    if (!messages) return
    for (const [dictionaryLocale, dictionary] of Object.entries(messages)) {
      i18n.addMessages(dictionaryLocale, dictionary)
    }
  }, [i18n, messages])
  useEffect(() => {
    if (fallbackLocale) i18n.setFallbackLocale(fallbackLocale)
  }, [i18n, fallbackLocale])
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
  const revision = useSyncExternalStore(
    subscribe,
    () => i18n.revision,
    () => i18n.revision,
  )
  const t = useCallback(
    (key: string, params?: Record<string, string | number | boolean | null | undefined>) =>
      i18n.t(key, params),
    [i18n, locale, revision],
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

/**
 * Resolves a control size: an explicit override wins, otherwise the provider size (default `md`).
 * 解析控件尺寸：显式覆盖优先，否则使用 Provider 尺寸（默认 `md`）。
 */
export function useYdSize(override?: YdControlSize): YdControlSize {
  const { size } = useYdConfig()
  return override ?? size
}

// ---------------------------------------------------------------------------
// Toast context
// ---------------------------------------------------------------------------

interface ToastApi {
  toasts: YdToastItem[]
  show: (options: Omit<YdToastItem, 'id'> & { id?: string }) => string
  dismiss: (id: string) => void
  /** Pauses an auto-dismiss timer and remembers the remaining time. | 暂停自动关闭计时并记录剩余时间。 */
  pause: (id: string) => void
  /** Resumes the remaining auto-dismiss time after a pause. | 在暂停后恢复剩余的自动关闭时间。 */
  resume: (id: string) => void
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
  const deadlines = useRef(new Map<string, number>())
  const remaining = useRef(new Map<string, number>())

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
    deadlines.current.delete(id)
    remaining.current.delete(id)
    setToasts((list) => list.filter((item) => item.id !== id))
  }, [])

  const pause = useCallback((id: string) => {
    const timer = timers.current.get(id)
    if (!timer) return
    clearTimeout(timer)
    timers.current.delete(id)
    const deadline = deadlines.current.get(id)
    deadlines.current.delete(id)
    if (deadline !== undefined) remaining.current.set(id, Math.max(0, deadline - Date.now()))
  }, [])

  const resume = useCallback(
    (id: string) => {
      if (timers.current.has(id)) return
      const left = remaining.current.get(id)
      if (left === undefined) return
      remaining.current.delete(id)
      if (left <= 0) {
        dismiss(id)
        return
      }
      deadlines.current.set(id, Date.now() + left)
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), left),
      )
    },
    [dismiss],
  )

  const show = useCallback(
    (options: Omit<YdToastItem, 'id'> & { id?: string }) => {
      toastSequence += 1
      const id = options.id ?? `yd-toast-${Date.now().toString(36)}-${toastSequence}`
      // Normalize defaults so the viewport can rely on stable values. | 统一默认值，便于视口稳定判断。
      const item: YdToastItem = {
        ...options,
        id,
        tone: options.tone ?? 'info',
        dismissible: options.dismissible ?? true,
      }
      setToasts((list) => {
        const index = list.findIndex((toast) => toast.id === id)
        if (index >= 0) return list.map((toast, position) => (position === index ? item : toast))
        return [...list.slice(-4), item]
      })
      const duration = options.duration ?? 4000
      const existing = timers.current.get(id)
      if (existing) clearTimeout(existing)
      timers.current.delete(id)
      deadlines.current.delete(id)
      remaining.current.delete(id)
      if (duration > 0) {
        deadlines.current.set(id, Date.now() + duration)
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
    const timerMap = timers.current
    const deadlineMap = deadlines.current
    const remainingMap = remaining.current
    return () => {
      for (const timer of timerMap.values()) clearTimeout(timer)
      timerMap.clear()
      deadlineMap.clear()
      remainingMap.clear()
    }
  }, [])

  const api = useMemo<ToastApi>(
    () => ({
      toasts,
      show,
      dismiss,
      pause,
      resume,
      clear: () => {
        setToasts([])
        for (const timer of timers.current.values()) clearTimeout(timer)
        timers.current.clear()
        deadlines.current.clear()
        remaining.current.clear()
      },
      success: (message, title) => show({ message, title, tone: 'success' }),
      error: (message, title) => show({ message, title, tone: 'danger', duration: 6000 }),
      warning: (message, title) => show({ message, title, tone: 'warning', duration: 5000 }),
      info: (message, title) => show({ message, title, tone: 'info' }),
    }),
    [toasts, show, dismiss, pause, resume],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      {withViewport && <YdToastViewport />}
    </ToastContext.Provider>
  )
}

/*
 * Toast state belongs to the nearest YdProvider. A module-level fallback would duplicate the store
 * and split notifications between trees, so calls outside the provider fail loudly instead.
 * 轻提示状态归属于最近的 YdProvider；模块级兜底会复制状态并拆分通知，因此 Provider 外调用会显式报错。
 */
export function useToast(): ToastApi {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error(
      'useToast must be used inside <YdProvider>. Mount <YdProvider> at the application root. | useToast 必须在 <YdProvider> 内使用；请在应用根节点挂载 <YdProvider>。',
    )
  }
  return context
}

export function YdToastViewport() {
  const { toasts, dismiss, pause, resume } = useToast()
  const { t } = useYdI18n()
  const config = useYdConfig()
  const pauseReasons = useRef(new Map<string, Set<'hover' | 'focus'>>())

  useEffect(() => {
    const ids = new Set(toasts.map((toast) => toast.id))
    for (const id of pauseReasons.current.keys()) {
      if (!ids.has(id)) pauseReasons.current.delete(id)
    }
  }, [toasts])

  if (typeof document === 'undefined') return null

  const hold = (id: string, reason: 'hover' | 'focus'): void => {
    const reasons = pauseReasons.current.get(id) ?? new Set<'hover' | 'focus'>()
    const first = reasons.size === 0
    reasons.add(reason)
    pauseReasons.current.set(id, reasons)
    if (first) pause(id)
  }

  const release = (id: string, reason: 'hover' | 'focus'): void => {
    const reasons = pauseReasons.current.get(id)
    if (!reasons) return
    reasons.delete(reason)
    if (reasons.size > 0) return
    pauseReasons.current.delete(id)
    resume(id)
  }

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
          onMouseEnter={() => hold(toast.id, 'hover')}
          onMouseLeave={() => release(toast.id, 'hover')}
          onFocus={() => hold(toast.id, 'focus')}
          onBlur={(event) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
            release(toast.id, 'focus')
          }}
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
            {toast.action && (
              <button
                type="button"
                className="yd-btn mt-1.5"
                data-variant="link"
                data-size="sm"
                onClick={() => {
                  toast.action?.onClick()
                  if (toast.action?.dismissOnClick !== false) dismiss(toast.id)
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
          {toast.dismissible !== false && (
            <button
              type="button"
              className="rounded-sm p-0.5 text-subtle"
              aria-label={t('toast.close')}
              onClick={() => dismiss(toast.id)}
            >
              <YdIcon name="x" size={14} decorative />
            </button>
          )}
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