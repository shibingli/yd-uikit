import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * Node ESM smoke test for core, workflow, Markdown and A2UI entries across Vue, React,
 * headless and icons. The test runs from a temporary consumer directory and imports by
 * package name, so `exports` maps and Node ESM linking are exercised. It also proves the
 * React core no longer carries the workflow designer code or stylesheet.
 * 对 Vue、React、headless 与 icons 的核心、工作流、Markdown、A2UI 入口做 Node ESM 冒烟：
 * 在临时消费目录中按包名导入，覆盖 exports 映射与 Node 链接；同时证明 React 核心
 * 不再包含工作流设计器代码或样式。
 */
const entries = [
  '@yd-uikit/headless',
  '@yd-uikit/headless/script',
  '@yd-uikit/headless/script/go',
  '@yd-uikit/icons',
  '@yd-uikit/tokens',
  '@yd-uikit/vue',
  '@yd-uikit/vue/flow',
  '@yd-uikit/vue/a2ui',
  '@yd-uikit/vue/markdown',
  '@yd-uikit/vue/resolver',
  '@yd-uikit/react',
  '@yd-uikit/react/flow',
  '@yd-uikit/react/a2ui',
  '@yd-uikit/react/markdown',
]

const requiredFiles = [
  'packages/headless/dist/index.js',
  'packages/headless/dist/script/index.js',
  'packages/headless/dist/script/index.d.ts',
  'packages/headless/dist/script/go.js',
  'packages/headless/dist/script/go.d.ts',
  'packages/headless/dist/cjs/script/index.js',
  'packages/headless/dist/cjs/script/go.js',
  'packages/icons/dist/index.js',
  'packages/tokens/dist/index.js',
  'packages/vue/dist/flow.js',
  'packages/vue/dist/flow.cjs',
  'packages/vue/dist/flow.d.ts',
  'packages/vue/dist/flow.css',
  'packages/react/dist/flow.js',
  'packages/react/dist/flow.cjs',
  'packages/react/dist/flow.d.ts',
  'packages/react/dist/flow/index.d.ts',
  'packages/react/dist/flow.css',
  'packages/react/dist/index.js',
  'packages/react/dist/index.cjs',
  'packages/react/dist/style.css',
]

const failures = []
for (const file of requiredFiles) {
  if (!existsSync(resolve(file))) failures.push(`missing build artifact: ${file}`)
}

/*
 * The React core entry and stylesheet must not mention the designer. Flow-only code lives in
 * `dist/flow.js` and flow-only CSS lives in `dist/flow.css`.
 * React 核心入口与样式不得出现设计器；仅工作流使用的代码位于 `dist/flow.js`，
 * 仅工作流使用的样式位于 `dist/flow.css`。
 */
if (existsSync(resolve('packages/react/dist/index.js'))) {
  const core = readFileSync(resolve('packages/react/dist/index.js'), 'utf8')
  if (/YdWorkflowDesigner|yd-flow-designer/.test(core)) {
    failures.push('React core index.js still references the workflow designer')
  }
}
if (existsSync(resolve('packages/react/dist/style.css'))) {
  const css = readFileSync(resolve('packages/react/dist/style.css'), 'utf8')
  if (css.includes('yd-flow-designer')) {
    failures.push('React core style.css still contains workflow designer styles')
  }
}

if (failures.length === 0) {
  const temp = resolve('.cache/flow-esm')
  rmSync(temp, { recursive: true, force: true })
  mkdirSync(resolve(temp, 'node_modules/@yd-uikit'), { recursive: true })
  for (const name of ['headless', 'icons', 'tokens', 'vue', 'react']) {
    symlinkSync(
      resolve('packages', name),
      resolve(temp, 'node_modules/@yd-uikit', name),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
  }
  writeFileSync(resolve(temp, 'package.json'), JSON.stringify({ type: 'module', private: true }))
  writeFileSync(
    resolve(temp, 'smoke.mjs'),
    `const entries = ${JSON.stringify(entries)}
const modules = {}
for (const entry of entries) modules[entry] = await import(entry)
const failures = []
const expectExport = (entry, name) => {
  if (!(name in modules[entry])) failures.push(entry + ': missing export ' + name)
}
expectExport('@yd-uikit/headless', 'runWorkflowGraph')
expectExport('@yd-uikit/headless/script/go', 'createGoWorkflowRuntime')
expectExport('@yd-uikit/icons', 'getYdIcon')
expectExport('@yd-uikit/vue/flow', 'YdWorkflowDesigner')
expectExport('@yd-uikit/react/flow', 'YdWorkflowDesigner')
if ('YdWorkflowDesigner' in modules['@yd-uikit/react']) {
  failures.push('@yd-uikit/react: core must not export YdWorkflowDesigner')
}
if (failures.length > 0) {
  for (const failure of failures) console.error(failure)
  process.exit(1)
}
console.log('ok')
`,
  )

  const result = spawnSync(process.execPath, ['smoke.mjs'], { cwd: temp, encoding: 'utf8' })
  rmSync(temp, { recursive: true, force: true })

  if (result.status !== 0) {
    console.error('flow-esm: Node ESM entry smoke failed')
    if (result.stdout) console.error(result.stdout.trim())
    if (result.stderr) console.error(result.stderr.trim())
    process.exit(1)
  }
}

if (failures.length > 0) {
  console.error('flow-esm: workflow entry verification failed')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log('flow-esm: Node ESM import passed for core/flow/a2ui/markdown/resolver')
console.log(`flow-esm: ${requiredFiles.length} flow artifacts present; React core is designer-free`)
