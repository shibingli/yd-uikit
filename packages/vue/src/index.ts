/*
 * Public exports for @yd-uikit/vue. Every component is individually tree-shakeable.
 * @yd-uikit/vue 的公共出口。每个组件均可独立摇树优化。
 */
export * from './components-map'

export {
  useToast,
  useMessage,
  message,
  showToast,
  dismissToast,
  clearToasts,
  pauseToast,
  resumeToast,
  toastSuccess,
  toastError,
  toastWarning,
  toastInfo,
} from './components/feedback/useToast'
export { useYdLogStream } from './composables/useLogStream'

export {
  useYdConfig,
  useYdI18n,
  useYdTheme,
  useYdControlSize,
  buildConfigContext,
  getDefaultYdConfig,
  provideYdConfig,
  YD_CONFIG_KEY,
} from './config'
export type { YdConfigContext, YdI18nApi, YdThemeApi, YdLocaleOption } from './config'
export type { YdContentState } from './components/feedback/YdStateShell/types'
export type {
  YdMessageApi,
  YdMessageItem,
  YdMessageOptions,
} from './components/feedback/YdMessage/types'
export type { YdBreadcrumbItem } from './components/navigation/YdBreadcrumb/types'
export type { YdVirtualListActiveItem } from './components/data/YdVirtualList/types'

export * from './types'

export { default as YdUIKit, createYdUIKit, install as installYdUIKit } from './plugin'