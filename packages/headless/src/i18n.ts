/*
 * Built-in i18n controller. Components never hard-code user-visible copy; applications can
 * supply extra locales or override any key without adding vue-i18n or react-i18next.
 * 内置 i18n 控制器。组件不硬编码可见文案；应用可补充语言或覆盖任意键，无需引入 vue-i18n 或 react-i18next。
 */
import { enUS } from './locales/en-US.js'
import { zhCN } from './locales/zh-CN.js'

export type YdMessages = Record<string, string>
export type YdLocaleMessages = Record<string, YdMessages>
export type YdMessageParams = Record<string, string | number | boolean | null | undefined>

export const YD_BUILTIN_MESSAGES = {
  'zh-CN': zhCN,
  'en-US': enUS,
} satisfies YdLocaleMessages

export type YdBuiltinLocale = keyof typeof YD_BUILTIN_MESSAGES

export interface I18nControllerOptions {
  locale?: string
  fallbackLocale?: string
  messages?: YdLocaleMessages
  detect?: boolean
  storageKey?: string
  persist?: boolean
  applyDocumentLang?: boolean
}

type Listener = (locale: string) => void

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage?.setItem(key, value)
  } catch {
    // Storage can be unavailable in private or sandboxed contexts. | 隐私或沙箱环境中存储可能不可用。
  }
}

function detectLocale(available: readonly string[]): string {
  if (typeof navigator === 'undefined') return available[0] ?? 'zh-CN'
  const languages = [navigator.language, ...(navigator.languages ?? [])]
  for (const language of languages) {
    const exact = available.find((item) => item.toLowerCase() === language.toLowerCase())
    if (exact) return exact
    const languageOnly = language.split('-')[0]?.toLowerCase()
    const partial = available.find((item) => item.toLowerCase().startsWith(`${languageOnly}-`))
    if (partial) return partial
    if (languageOnly === 'zh') {
      const chinese = available.find((item) => item.toLowerCase().startsWith('zh'))
      if (chinese) return chinese
    }
  }
  return available[0] ?? 'zh-CN'
}

/** Replaces `{name}` placeholders without compiling or evaluating user content. */
export function interpolateMessage(template: string, params?: YdMessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key]
    return value === null || value === undefined ? match : String(value)
  })
}

export class I18nController {
  private currentLocale: string
  private fallbackLocale: string
  private readonly messages: YdLocaleMessages
  private readonly listeners = new Set<Listener>()
  private readonly options: I18nControllerOptions
  private readonly storageKey: string
  private storageListener: ((event: StorageEvent) => void) | null = null
  private storageAttached = false
  private revisionValue = 0

  constructor(options: I18nControllerOptions = {}) {
    this.options = options
    this.messages = { ...YD_BUILTIN_MESSAGES }
    for (const [locale, dictionary] of Object.entries(options.messages ?? {})) {
      this.messages[locale] = { ...(this.messages[locale] ?? {}), ...dictionary }
    }
    this.storageKey = options.storageKey ?? 'yd-uikit:locale'
    const available = Object.keys(this.messages)
    // Constructors stay deterministic for SSR: explicit options or built-in defaults only.
    // 构造函数为 SSR 保持确定性：仅使用显式选项或内置默认值。
    const initial = options.locale ?? available[0]
    this.currentLocale = initial && this.messages[initial] ? initial : available[0] ?? 'zh-CN'
    this.fallbackLocale =
      options.fallbackLocale && this.messages[options.fallbackLocale]
        ? options.fallbackLocale
        : this.deriveFallback(this.currentLocale)
    // Never rewrite the host document during module evaluation. | 模块求值阶段绝不改写宿主文档。
    this.attachStorage()
  }

  /**
   * Applies persisted or detected preferences after the host mounts. Constructors keep deterministic
   * defaults so SSR markup matches the first client render; providers call this from effects
   * (React `useEffect` / Vue `onMounted`), and an explicit `locale` always wins over storage.
   * 宿主挂载后应用持久化或检测到的偏好。构造函数保持确定默认值，使 SSR 标记与客户端首帧一致；
   * Provider 在副作用（React `useEffect` / Vue `onMounted`）中调用；显式 `locale` 始终优先于存储。
   */
  hydrate(): void {
    this.attachStorage()
    const hasExplicitLocale = this.options.locale !== undefined
    const stored =
      !hasExplicitLocale && this.options.persist !== false
        ? safeStorageGet(this.storageKey)
        : null
    const previous = this.currentLocale
    const next =
      !hasExplicitLocale && stored && this.messages[stored]
        ? stored
        : !hasExplicitLocale && this.options.detect === true
          ? detectLocale(Object.keys(this.messages))
          : previous
    this.currentLocale = next
    this.syncDocumentLang()
    if (next === previous) return
    if (this.options.fallbackLocale === undefined) {
      this.fallbackLocale = this.deriveFallback(next)
    }
    this.emit(next)
  }

  get locale(): string {
    return this.currentLocale
  }

  get availableLocales(): string[] {
    return Object.keys(this.messages)
  }

  get fallback(): string {
    return this.fallbackLocale
  }

  /**
   * Monotonic counter incremented on locale or dictionary changes.
   * Providers use it to re-render when values change without a locale switch.
   * 语言或词表变化时递增的单调计数，供 Provider 在语言未变时也能重新渲染。
   */
  get revision(): number {
    return this.revisionValue
  }

  has(key: string, locale = this.currentLocale): boolean {
    return this.lookup(key, locale) !== undefined
  }

  t(key: string, params?: YdMessageParams): string {
    return interpolateMessage(this.lookup(key, this.currentLocale) ?? key, params)
  }

  setLocale(locale: string): void {
    if (!this.messages[locale] || locale === this.currentLocale) return
    this.currentLocale = locale
    if (this.options.persist !== false) {
      safeStorageSet(this.storageKey, locale)
    }
    this.syncDocumentLang()
    this.emit(locale)
  }

  /**
   * Updates the fallback dictionary used when the active locale lacks a key.
   * 更新当前语言缺少键时使用的回退词表。
   */
  setFallbackLocale(locale: string): void {
    if (!this.messages[locale] || locale === this.fallbackLocale) return
    this.fallbackLocale = locale
    this.emit(this.currentLocale)
  }

  /**
   * Applies the active locale to `<html lang>` unless the controller disabled it.
   * Providers call this on mount; explicit setLocale calls also sync automatically.
   * 将当前语言写入 `<html lang>`，除非控制器已禁用；Provider 挂载与显式 setLocale 都会同步。
   */
  syncDocumentLang(): void {
    if (this.options.applyDocumentLang === false) return
    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.currentLocale
    }
  }

  toggleLocale(order: readonly string[] = this.availableLocales): string {
    const index = order.indexOf(this.currentLocale)
    const next = order[(index + 1) % Math.max(1, order.length)] ?? this.currentLocale
    this.setLocale(next)
    return next
  }

  addMessages(locale: string, messages: YdMessages): void {
    this.messages[locale] = { ...(this.messages[locale] ?? {}), ...messages }
    // Dictionary edits can change the active, fallback or en-US resolution chain.
    // 词表变更可能影响当前语言、回退语言或 en-US 的解析链，因此统一通知。
    this.emit(this.currentLocale)
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Re-attaches storage listeners after destroy (React StrictMode remounts effects).
   * destroy 后重新挂载存储监听（React StrictMode 会重跑副作用）。
   */
  revive(): void {
    this.attachStorage()
  }

  destroy(): void {
    if (this.storageListener && typeof window !== 'undefined') {
      window.removeEventListener('storage', this.storageListener)
    }
    this.storageListener = null
    this.storageAttached = false
    this.listeners.clear()
  }

  formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    if (!Number.isFinite(value)) return ''
    return new Intl.NumberFormat(this.currentLocale, options).format(value)
  }

  formatDate(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string {
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) return ''
    return new Intl.DateTimeFormat(this.currentLocale, options).format(date)
  }

  private deriveFallback(locale: string): string {
    return locale.startsWith('zh') ? 'zh-CN' : 'en-US'
  }

  private lookup(key: string, locale: string): string | undefined {
    return (
      this.messages[locale]?.[key] ??
      this.messages[this.fallbackLocale]?.[key] ??
      this.messages['en-US']?.[key]
    )
  }

  private emit(locale: string): void {
    this.revisionValue += 1
    for (const listener of this.listeners) listener(locale)
  }

  private attachStorage(): void {
    if (this.storageAttached || this.options.persist === false || typeof window === 'undefined') {
      return
    }
    this.storageListener = (event) => {
      if (event.key !== this.storageKey || !event.newValue) return
      const next = event.newValue
      if (!this.messages[next] || next === this.currentLocale) return
      // Another tab owns the write; only mirror its choice. | 写入由其他标签页发起，此处只同步选择。
      this.currentLocale = next
      this.syncDocumentLang()
      this.emit(next)
    }
    window.addEventListener('storage', this.storageListener)
    this.storageAttached = true
  }
}

/** Shared controller used by standalone components. Apps can replace it via a provider. */
export const ydI18n = new I18nController({ detect: false })

/**
 * Creates a controller with deterministic SSR defaults. Call `hydrate()` after mount to adopt
 * persisted or detected preferences.
 * 创建具有确定性 SSR 默认值的控制器。挂载后调用 `hydrate()` 采纳持久化或检测到的偏好。
 */
export function createI18nController(options: I18nControllerOptions = {}): I18nController {
  return new I18nController(options)
}

export { zhCN, enUS }