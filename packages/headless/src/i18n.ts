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
  private readonly fallbackLocale: string
  private readonly messages: YdLocaleMessages
  private readonly listeners = new Set<Listener>()
  private readonly options: I18nControllerOptions

  constructor(options: I18nControllerOptions = {}) {
    this.options = options
    this.messages = { ...YD_BUILTIN_MESSAGES }
    for (const [locale, dictionary] of Object.entries(options.messages ?? {})) {
      this.messages[locale] = { ...(this.messages[locale] ?? {}), ...dictionary }
    }
    const available = Object.keys(this.messages)
    const storageKey = options.storageKey ?? 'yd-uikit:locale'
    const stored = options.persist === false ? null : safeStorageGet(storageKey)
    const initial =
      options.locale ??
      (stored && this.messages[stored] ? stored : options.detect === false
        ? available[0]
        : detectLocale(available))
    this.currentLocale = initial && this.messages[initial] ? initial : available[0] ?? 'zh-CN'
    this.fallbackLocale =
      options.fallbackLocale && this.messages[options.fallbackLocale]
        ? options.fallbackLocale
        : this.currentLocale.startsWith('zh')
          ? 'zh-CN'
          : 'en-US'
    if (options.applyDocumentLang !== false) this.applyDocumentLang()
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

  has(key: string, locale = this.currentLocale): boolean {
    return Boolean(this.messages[locale]?.[key] ?? this.messages[this.fallbackLocale]?.[key])
  }

  t(key: string, params?: YdMessageParams): string {
    const template =
      this.messages[this.currentLocale]?.[key] ??
      this.messages[this.fallbackLocale]?.[key] ??
      this.messages['en-US']?.[key] ??
      key
    return interpolateMessage(template, params)
  }

  setLocale(locale: string): void {
    if (!this.messages[locale] || locale === this.currentLocale) return
    this.currentLocale = locale
    if (this.options.persist !== false) {
      safeStorageSet(this.options.storageKey ?? 'yd-uikit:locale', locale)
    }
    if (this.options.applyDocumentLang !== false) this.applyDocumentLang()
    for (const listener of this.listeners) listener(locale)
  }

  toggleLocale(order: readonly string[] = this.availableLocales): string {
    const index = order.indexOf(this.currentLocale)
    const next = order[(index + 1) % Math.max(1, order.length)] ?? this.currentLocale
    this.setLocale(next)
    return next
  }

  addMessages(locale: string, messages: YdMessages): void {
    this.messages[locale] = { ...(this.messages[locale] ?? {}), ...messages }
    if (locale === this.currentLocale) {
      for (const listener of this.listeners) listener(locale)
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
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

  private applyDocumentLang(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.currentLocale
    }
  }
}

/** Shared controller used by standalone components. Apps can replace it via a provider. */
export const ydI18n = new I18nController({ detect: true })

export function createI18nController(options: I18nControllerOptions = {}): I18nController {
  return new I18nController(options)
}

export { zhCN, enUS }