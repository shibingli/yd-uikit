/*
 * Optional global registration plugin. On-demand imports remain the recommended path.
 * 可选的全局注册插件。仍推荐按需引用。
 */
import type { App, Component } from 'vue'
import { ydComponents } from './components-map'

type ComponentMap = Record<string, Component>

export function install(app: App, options: { components?: ComponentMap } = {}): void {
  const components: ComponentMap = { ...ydComponents, ...(options.components ?? {}) }
  for (const [name, component] of Object.entries(components)) {
    app.component(name, component)
  }
}

export const YdUIKit = { install }

export function createYdUIKit(options: { components?: ComponentMap } = {}): {
  install: (app: App) => void
} {
  return {
    install: (app: App) => install(app, options),
  }
}

export default YdUIKit