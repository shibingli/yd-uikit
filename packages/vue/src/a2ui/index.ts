/*
 * Optional native A2UI entry point.
 * 可选原生 A2UI 入口。
 */
export { default as YdA2uiRenderer } from './YdA2uiRenderer.vue'
export { default as YdA2uiSurface } from './YdA2uiSurface.vue'
export type { A2uiCatalogs, A2uiRenderText } from './runtime'
export {
  A2UI_ICON_MAP,
  A2uiStore,
  createA2uiStore,
  joinA2uiPath,
  mapA2uiIcon,
  resolveA2uiBoolean,
  resolveA2uiNumber,
  resolveA2uiPath,
  resolveA2uiStringList,
  resolveA2uiText,
  resolveA2uiValue,
  setA2uiPath,
} from '@yd-uikit/headless'
export type {
  A2uiAction,
  A2uiActionMessage,
  A2uiChildRef,
  A2uiComponent,
  A2uiComponentContext,
  A2uiFunctionCallMessage,
  A2uiJsonValue,
  A2uiProcessResult,
  A2uiSurface,
} from '@yd-uikit/headless'