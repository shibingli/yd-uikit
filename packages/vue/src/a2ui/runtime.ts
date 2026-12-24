/*
 * Shared A2UI runtime provided by a surface and consumed by recursive nodes.
 * 由表面提供、由递归节点消费的共享 A2UI 运行时。
 */
import type {
  A2uiActionMessage,
  A2uiComponent,
  A2uiFunctionCallMessage,
  A2uiStore,
} from '@yd-uikit/headless'
import type { Component, InjectionKey, Ref, VNode } from 'vue'

/**
 * Host catalogs keyed by catalog id, then component type.
 * 宿主目录按目录 ID 与组件类型分层索引。
 */
export type A2uiCatalogs = Record<string, Record<string, Component>>

/**
 * Optional text renderer for the basic Text component.
 * 基础 Text 组件的可选文本渲染器。
 */
export type A2uiRenderText = (text: string, node: A2uiComponent) => string | VNode

export interface A2uiRuntime {
  store: A2uiStore
  surfaceId: string
  version: Ref<number>
  localValues: Record<string, unknown>
  activeTabs: Record<string, string>
  modals: Record<string, boolean>
  readonly: boolean
  catalogs?: A2uiCatalogs
  renderText?: A2uiRenderText
  dispatch: (
    sourceId: string,
    action: unknown,
    scope: string,
  ) => A2uiActionMessage | A2uiFunctionCallMessage | null
  setData: (path: string, value: unknown) => void
}

export const A2UI_RUNTIME: InjectionKey<A2uiRuntime> = Symbol('yd-uikit-a2ui-runtime')

export interface A2uiRecursionContext {
  /** Ancestor component ids, nearest last. | 祖先组件 ID，最近的在后。 */
  ids: readonly string[]
  /** Current nesting depth. | 当前嵌套深度。 */
  depth: number
}

export const A2UI_RECURSION: InjectionKey<A2uiRecursionContext> = Symbol(
  'yd-uikit-a2ui-recursion',
)
export const A2UI_MAX_DEPTH = 64
