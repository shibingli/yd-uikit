/*
 * Public Vue component types. Names stay framework-neutral where React reuses them.
 * Vue 组件公共类型。尽量保持框架无关，便于 React 复用。
 */
import type { YdControlSize, YdDensity, YdTone } from '@yd-uikit/tokens'
import type { YdLogEntry, YdLogLevel, YdResolvedTheme, YdThemeMode } from '@yd-uikit/headless'

export type YdSize = YdControlSize
export type { YdDensity, YdTone, YdThemeMode, YdResolvedTheme, YdLogEntry, YdLogLevel }

export type YdButtonVariant = 'solid' | 'soft' | 'outline' | 'ghost' | 'link'
export type YdAlign = 'left' | 'center' | 'right'

export interface YdSelectOption<T extends string | number = string | number> {
  value: T
  label: string
  description?: string
  icon?: string
  disabled?: boolean
  group?: string
}

export interface YdTableColumn<Row = Record<string, unknown>> {
  key: string
  label: string
  width?: number | string
  minWidth?: number
  align?: YdAlign
  sortable?: boolean
  fixed?: 'left' | 'right'
  mono?: boolean
  ellipsis?: boolean
  hidden?: boolean
  /** Custom cell text; the default renders `row[key]`. | 自定义单元格文本；默认渲染 row[key]。 */
  format?: (row: Row, value: unknown) => string
}

export type YdSortDirection = 'asc' | 'desc'

export interface YdSortState {
  key: string
  direction: YdSortDirection
}

export interface YdTabItem {
  key: string
  label: string
  icon?: string
  disabled?: boolean
  badge?: string | number
  closable?: boolean
}

export interface YdWizardStep {
  key: string
  title: string
  description?: string
  icon?: string
  optional?: boolean
  disabled?: boolean
  /** Validation hook; return false or an error string to block Next. | 校验钩子。 */
  validate?: () => boolean | string | Promise<boolean | string>
}

export type YdNavItemKind = 'link' | 'group' | 'divider'

export interface YdNavItem {
  key: string
  label: string
  icon?: string
  href?: string
  badge?: string | number
  disabled?: boolean
  active?: boolean
  kind?: YdNavItemKind
  children?: YdNavItem[]
}

export interface YdTreeNode {
  key: string
  label: string
  icon?: string
  disabled?: boolean
  selectable?: boolean
  checkable?: boolean
  children?: YdTreeNode[]
  /** Additional searchable text. | 额外可检索文本。 */
  keywords?: string
  data?: unknown
}

export interface YdTenant {
  value: string
  label: string
  description?: string
  avatar?: string
  disabled?: boolean
}

export interface YdTransferItem {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

export type YdChatRole = 'user' | 'assistant' | 'system' | 'tool'

export interface YdChatAttachment {
  id: string
  name: string
  size?: number
  type?: string
  url?: string
  /** Existing attachments uploaded by the application. | 应用已上传的附件。 */
  uploaded?: boolean
}

export interface YdChatMessage {
  id: string
  role: YdChatRole
  content: string
  createdAt?: number | string
  status?: 'pending' | 'streaming' | 'complete' | 'error'
  error?: string
  attachments?: YdChatAttachment[]
  reasoning?: string
  citations?: Array<{ title: string; url?: string; snippet?: string }>
  /** A2UI protocol messages embedded in this message. | 此消息内嵌的 A2UI 协议消息。 */
  a2ui?: unknown[]
  /** Tool call or model metadata rendered by a consumer slot. | 由调用方插槽渲染的工具或模型元数据。 */
  meta?: Record<string, unknown>
  feedback?: 'up' | 'down' | null
}

export interface YdToastAction {
  /** Action label shown inside the toast. | 轻提示内显示的操作文案。 */
  label: string
  /** Runs before the toast is dismissed by default. | 默认在关闭轻提示前执行。 */
  onClick: () => void
  /** Set false to keep the toast after the action runs. | 设为 false 时执行操作后不关闭。 */
  dismissOnClick?: boolean
}

export interface YdToastItem {
  id: string
  title?: string
  message: string
  tone?: YdTone
  duration?: number
  dismissible?: boolean
  action?: YdToastAction
}

export interface YdCommandItem {
  id: string
  label: string
  description?: string
  icon?: string
  group?: string
  keywords?: string
  disabled?: boolean
  action: () => void | Promise<void>
}

export interface YdLogViewerSource {
  url: string
  transport?: 'sse' | 'websocket'
  protocols?: string | string[]
  headers?: Record<string, string>
  withCredentials?: boolean
  eventName?: string
  maxEntries?: number
  reconnect?: boolean
}

export interface YdLocaleOption {
  value: string
  label?: string
  labelKey?: string
}

export type YdChartType = 'line' | 'bar' | 'area' | 'pie' | 'sparkline'

export interface YdChartSeries {
  key: string
  label: string
  color?: string
  /** Values aligned with categories. | 与分类对齐的值。 */
  values: number[]
}

export interface YdChartPoint {
  category: string
  seriesKey: string
  value: number
}

export interface YdLogFilter {
  level?: YdLogLevel | 'all'
  query?: string
}