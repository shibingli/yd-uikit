/*
 * Framework-neutral token metadata shared by Vue, React, docs and tooling.
 * 由 Vue、React、文档与工具共享的框架无关 Token 元数据。
 */

export const YD_THEMES = ['system', 'light', 'dark'] as const
export type YdThemeMode = (typeof YD_THEMES)[number]
export type YdResolvedTheme = Exclude<YdThemeMode, 'system'>

export const YD_DENSITIES = ['comfortable', 'compact'] as const
export type YdDensity = (typeof YD_DENSITIES)[number]

export const YD_CONTROL_SIZES = ['xs', 'sm', 'md', 'lg', 'xl'] as const
export type YdControlSize = (typeof YD_CONTROL_SIZES)[number]

export const YD_TONES = [
  'primary',
  'neutral',
  'danger',
  'success',
  'warning',
  'info',
] as const
export type YdTone = (typeof YD_TONES)[number]

export const YD_BREAKPOINTS = {
  xs: 480,
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1440,
  '3xl': 1920,
  '4xl': 2560,
} as const
export type YdBreakpoint = keyof typeof YD_BREAKPOINTS

export const YD_LOCALES = ['zh-CN', 'en-US'] as const
export type YdBuiltinLocale = (typeof YD_LOCALES)[number]

/** CSS custom properties that consumers may override for white-label themes. */
export const YD_THEME_VARIABLES = [
  '--color-background',
  '--color-surface',
  '--color-surface-2',
  '--color-surface-3',
  '--color-foreground',
  '--color-muted',
  '--color-subtle',
  '--color-border',
  '--color-border-strong',
  '--color-primary',
  '--color-primary-hover',
  '--color-primary-active',
  '--color-on-primary',
  '--color-primary-soft',
  '--color-primary-soft-hover',
  '--color-danger',
  '--color-danger-hover',
  '--color-on-danger',
  '--color-danger-soft',
  '--color-success',
  '--color-success-hover',
  '--color-on-success',
  '--color-success-soft',
  '--color-warning',
  '--color-warning-hover',
  '--color-on-warning',
  '--color-warning-soft',
  '--color-info',
  '--color-info-soft',
  '--color-chart-1',
  '--color-chart-2',
  '--color-chart-3',
  '--color-chart-4',
  '--color-chart-5',
  '--color-chart-6',
  '--color-focus',
  '--color-overlay',
  '--color-selection',
  '--radius-control',
  '--radius-card',
  '--radius-overlay',
  '--shadow-card',
  '--shadow-raised',
  '--shadow-overlay',
] as const

export type YdThemeVariable = (typeof YD_THEME_VARIABLES)[number]

/** Indirection that lets tooling read the same token names from TS. */
export const YD_TOKEN_CONTRACT = {
  version: '1.0.0',
  themes: YD_THEMES,
  densities: YD_DENSITIES,
  sizes: YD_CONTROL_SIZES,
  tones: YD_TONES,
  breakpoints: YD_BREAKPOINTS,
  variables: YD_THEME_VARIABLES,
} as const