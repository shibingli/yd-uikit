/*
 * Resolver for unplugin-vue-components / unplugin-auto-import style on-demand imports.
 * 供 unplugin-vue-components / unplugin-auto-import 风格按需引用使用的解析器。
 */
export interface YdResolverResult {
  name: string
  from: string
}

const FLOW_COMPONENTS = new Set(['YdWorkflowDesigner'])
const A2UI_COMPONENTS = new Set(['YdA2uiRenderer', 'YdA2uiSurface'])
const MARKDOWN_COMPONENTS = new Set(['YdMarkdownEditor', 'YdMarkdownRenderer', 'YdMarkdownChat'])

export function YdResolver(name: string): YdResolverResult | undefined {
  if (!name.startsWith('Yd')) return undefined
  if (FLOW_COMPONENTS.has(name)) return { name, from: '@yd-uikit/vue/flow' }
  if (A2UI_COMPONENTS.has(name)) return { name, from: '@yd-uikit/vue/a2ui' }
  if (MARKDOWN_COMPONENTS.has(name)) return { name, from: '@yd-uikit/vue/markdown' }
  return { name, from: '@yd-uikit/vue' }
}

export default YdResolver