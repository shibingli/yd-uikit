/*
 * Shared A2UI runtime provided by a surface and consumed by recursive nodes.
 * 由表面提供、由递归节点消费的共享 A2UI 运行时。
 */
import type {
  A2uiActionMessage,
  A2uiFunctionCallMessage,
  A2uiStore,
} from '@yd-uikit/headless'
import type { InjectionKey, Ref } from 'vue'

export interface A2uiRuntime {
  store: A2uiStore
  surfaceId: string
  version: Ref<number>
  localValues: Record<string, unknown>
  activeTabs: Record<string, string>
  modals: Record<string, boolean>
  readonly: boolean
  dispatch: (
    sourceId: string,
    action: unknown,
    scope: string,
  ) => A2uiActionMessage | A2uiFunctionCallMessage | null
  setData: (path: string, value: unknown) => void
}

export const A2UI_RUNTIME: InjectionKey<A2uiRuntime> = Symbol('yd-uikit-a2ui-runtime')