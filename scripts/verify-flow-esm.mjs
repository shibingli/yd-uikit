import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/*
 * Node ESM smoke test for the optional flow entry. BaklavaJS has no exports map, so
 * the flow build must import its ESM file; falling back to the CJS main entry fails
 * named-export linking in Node.
 * 可选 flow 入口的 Node ESM 冒烟。BaklavaJS 无 exports 映射，flow 构建必须导入其
 * ESM 文件；退回 CJS 主入口会导致 Node 命名导出链接失败。
 */
const entry = resolve('packages/vue/dist/flow.js')
const module = await import(pathToFileURL(entry).href)

if (!('YdWorkflowDesigner' in module) || module.YdWorkflowDesigner == null) {
  console.error('flow-esm: YdWorkflowDesigner export is missing')
  process.exit(1)
}

if (!Array.isArray(module.BUILTIN_WORKFLOW_NODES) || module.BUILTIN_WORKFLOW_NODES.length === 0) {
  console.error('flow-esm: workflow node catalog re-export is missing')
  process.exit(1)
}

console.log('flow-esm: Node ESM import passed')