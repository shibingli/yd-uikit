/*
 * Imperative message stack contracts shared by the component and its docs.
 * 命令式消息栈契约，由组件与文档共同使用。
 */
import type { YdTone } from '../../../types'

export interface YdMessageOptions {
  /** Stable id; a repeated id updates the existing message. | 稳定 ID；重复 ID 会更新现有消息。 */
  id?: string
  /** Visible message body. | 可见消息正文。 */
  message: string
  title?: string
  tone?: YdTone
  /** Auto-dismiss delay in milliseconds; `0` keeps it until closed. | 自动关闭毫秒数；`0` 表示保持到手动关闭。 */
  duration?: number
  closable?: boolean
  showIcon?: boolean
}

export interface YdMessageItem extends YdMessageOptions {
  id: string
  tone: YdTone
  duration: number
  closable: boolean
  showIcon: boolean
}

/** Methods exposed through the component ref. | 通过组件 ref 暴露的方法。 */
export interface YdMessageApi {
  open(options: YdMessageOptions | string): string
  /** Alias of `open` shared with React. | 与 React 共用的 `open` 别名。 */
  show(options: YdMessageOptions | string): string
  success(message: string, title?: string, options?: Partial<YdMessageOptions>): string
  error(message: string, title?: string, options?: Partial<YdMessageOptions>): string
  warning(message: string, title?: string, options?: Partial<YdMessageOptions>): string
  info(message: string, title?: string, options?: Partial<YdMessageOptions>): string
  close(id: string): void
  /** Alias of `close` shared with React. | 与 React 共用的 `close` 别名。 */
  dismiss(id: string): void
  clear(): void
}