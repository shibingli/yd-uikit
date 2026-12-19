/*
 * Vue configuration context: i18n, theme, density, control size and teleport target.
 * Vue 配置上下文：i18n、主题、密度、控件尺寸与传送目标。
 */
import {
  I18nController,
  ThemeController,
  ydI18n,
  ydTheme,
  type YdDensity,
  type YdResolvedTheme,
  type YdThemeMode,
} from '@yd-uikit/headless'
import type { YdControlSize } from '@yd-uikit/tokens'
import {
  computed,
  inject,
  provide,
  shallowRef,
  type ComputedRef,
  type InjectionKey,
  type Ref,
} from 'vue'

export interface YdLocaleOption {
  value: string
  label?: string
  labelKey?: string
}

export interface YdConfigContext {
  i18n: I18nController
  theme: ThemeController
  locale: Ref<string>
  themeMode: Ref<YdThemeMode>
  resolvedTheme: Ref<YdResolvedTheme>
  density: Ref<YdDensity>
  size: Ref<YdControlSize>
  localeOptions: Ref<YdLocaleOption[]>
  teleportTo: Ref<string | HTMLElement | undefined>
  /** Increments on locale or dictionary changes so translations re-render. | 语言或词表变化时递增，驱动译文重新渲染。 */
  revision: Ref<number>
}

export const YD_CONFIG_KEY: InjectionKey<YdConfigContext> = Symbol('yd-uikit-config')

export function buildConfigContext(
  i18n: I18nController,
  theme: ThemeController,
  options: {
    size?: YdControlSize
    localeOptions?: YdLocaleOption[]
    teleportTo?: string | HTMLElement
  } = {},
): { context: YdConfigContext; dispose: () => void } {
  const locale = shallowRef(i18n.locale)
  const revision = shallowRef(i18n.revision)
  const themeSnapshot = theme.snapshot
  const themeMode = shallowRef<YdThemeMode>(themeSnapshot.mode)
  const resolvedTheme = shallowRef<YdResolvedTheme>(themeSnapshot.resolved)
  const density = shallowRef<YdDensity>(themeSnapshot.density)
  const size = shallowRef<YdControlSize>(options.size ?? 'md')
  const localeOptions = shallowRef<YdLocaleOption[]>(
    options.localeOptions ?? [
      { value: 'zh-CN', labelKey: 'locale.zh_cn' },
      { value: 'en-US', labelKey: 'locale.en_us' },
    ],
  )
  const teleportTo = shallowRef<string | HTMLElement | undefined>(options.teleportTo)

  const unsubscribeI18n = i18n.subscribe((next) => {
    locale.value = next
    revision.value = i18n.revision
  })
  const unsubscribeTheme = theme.subscribe((snapshot) => {
    themeMode.value = snapshot.mode
    resolvedTheme.value = snapshot.resolved
    density.value = snapshot.density
  })

  const context: YdConfigContext = {
    i18n,
    theme,
    locale,
    themeMode,
    resolvedTheme,
    density,
    size,
    localeOptions,
    teleportTo,
    revision,
  }
  return {
    context,
    dispose: () => {
      unsubscribeI18n()
      unsubscribeTheme()
    },
  }
}

let defaultContext: YdConfigContext | null = null

/** Lazily creates the standalone context backed by the global controllers. */
export function getDefaultYdConfig(): YdConfigContext {
  if (!defaultContext) {
    defaultContext = buildConfigContext(ydI18n, ydTheme).context
  }
  return defaultContext
}

export function provideYdConfig(context: YdConfigContext): void {
  provide(YD_CONFIG_KEY, context)
}

export function useYdConfig(): YdConfigContext {
  return inject(YD_CONFIG_KEY, null) ?? getDefaultYdConfig()
}

export interface YdI18nApi {
  t: (key: string, params?: Record<string, string | number | boolean | null | undefined>) => string
  locale: Ref<string>
  availableLocales: ComputedRef<string[]>
  controller: I18nController
  setLocale: (locale: string) => void
}

/** Translation helper that tracks locale changes for template reactivity. */
export function useYdI18n(): YdI18nApi {
  const config = useYdConfig()
  const t: YdI18nApi['t'] = (key, params) => {
    // Reading the refs registers dependencies. | 读取 ref 以建立响应式依赖。
    void config.locale.value
    void config.revision.value
    return config.i18n.t(key, params)
  }
  return {
    t,
    locale: config.locale,
    availableLocales: computed(() => config.i18n.availableLocales),
    controller: config.i18n,
    setLocale: (locale) => config.i18n.setLocale(locale),
  }
}

export interface YdThemeApi {
  mode: Ref<YdThemeMode>
  resolved: Ref<YdResolvedTheme>
  density: Ref<YdDensity>
  controller: ThemeController
  setMode: (mode: YdThemeMode) => void
  toggle: () => YdThemeMode
  setDensity: (density: YdDensity) => void
}

export function useYdTheme(): YdThemeApi {
  const config = useYdConfig()
  return {
    mode: config.themeMode,
    resolved: config.resolvedTheme,
    density: config.density,
    controller: config.theme,
    setMode: (mode) => config.theme.setMode(mode),
    toggle: () => config.theme.toggle(),
    setDensity: (density) => config.theme.setDensity(density),
  }
}

export function useYdControlSize(override?: () => YdControlSize | undefined): ComputedRef<YdControlSize> {
  const config = useYdConfig()
  return computed(() => override?.() ?? config.size.value)
}