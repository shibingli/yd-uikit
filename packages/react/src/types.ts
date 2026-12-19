/*
 * Public React types. Data contracts mirror the Vue package and headless core.
 * React 公共类型。数据契约与 Vue 包及无头核心保持一致。
 */
import type { YdControlSize, YdTone } from '@yd-uikit/tokens'
import type { YdLogEntry } from '@yd-uikit/headless'
import type { ReactNode } from 'react'

export type YdSize = YdControlSize
export type { YdTone, YdLogEntry }
export type YdButtonVariant = 'solid' | 'soft' | 'outline' | 'ghost' | 'link'
export type YdAlign = 'left' | 'center' | 'right'
export type YdSortDirection = 'asc' | 'desc'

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
  align?: YdAlign
  sortable?: boolean
  mono?: boolean
  ellipsis?: boolean
  render?: (row: Row, value: unknown, index: number) => ReactNode
}

export interface YdTabItem {
  key: string
  label: string
  icon?: string
  disabled?: boolean
  badge?: string | number
}

export interface YdTenant {
  value: string
  label: string
  description?: string
  avatar?: string
  disabled?: boolean
}

export interface YdChatAttachment {
  id: string
  name: string
  size?: number
  type?: string
  url?: string
}

export interface YdChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  createdAt?: number | string
  status?: 'pending' | 'streaming' | 'complete' | 'error'
  error?: string
  attachments?: YdChatAttachment[]
  reasoning?: string
  citations?: Array<{ title: string; url?: string; snippet?: string }>
  /** A2UI messages embedded in this chat message. | 此聊天消息内嵌的 A2UI 消息。 */
  a2ui?: unknown[]
  /** Tool call or model metadata rendered by a consumer. | 由调用方渲染的工具或模型元数据。 */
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

export interface YdLocaleOption {
  value: string
  label?: string
  labelKey?: string
}