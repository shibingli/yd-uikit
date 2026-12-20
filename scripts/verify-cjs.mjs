import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * CommonJS smoke test for every published package entry and stylesheet export. The consumer
 * directory only links the YD packages, then `require`s them by package name so
 * `exports.require`, the `dist/cjs/package.json` marker and the `.cjs` entry files are all
 * exercised. Stylesheet exports are resolved (not loaded) to prove the published paths exist.
 * 对全部发布入口与样式导出做 CommonJS 冒烟：消费目录只链接 YD 各包，再按包名 `require`，
 * 从而覆盖 `exports.require`、`dist/cjs/package.json` 标记与 `.cjs` 入口文件；
 * 样式导出只解析不加载，用于证明发布路径存在。
 */
const entries = [
  {
    specifier: '@yd-uikit/headless',
    file: 'dist/cjs/index.js',
    exports: ['createVirtualizer', 'createI18nController', 'runWorkflowGraph'],
  },
  {
    specifier: '@yd-uikit/headless/script',
    file: 'dist/cjs/script/index.js',
    exports: ['auditWorkflowScript', 'createQuickJsWorkflowRuntime', 'WorkflowScriptError'],
  },
  {
    specifier: '@yd-uikit/headless/script/go',
    file: 'dist/cjs/script/go.js',
    exports: ['createGoWorkflowRuntime'],
  },
  {
    specifier: '@yd-uikit/icons',
    file: 'dist/cjs/index.js',
    exports: ['YD_ICON_PREFIX', 'ydIconNames', 'getYdIcon'],
  },
  {
    specifier: '@yd-uikit/tokens',
    file: 'dist/cjs/index.js',
    exports: ['YD_THEMES', 'YD_LOCALES'],
  },
  {
    specifier: '@yd-uikit/vue',
    file: 'dist/index.cjs',
    exports: ['YdButton', 'YdUIKit', 'createYdUIKit'],
  },
  {
    specifier: '@yd-uikit/vue/a2ui',
    file: 'dist/a2ui.cjs',
    exports: ['YdA2uiRenderer'],
  },
  {
    specifier: '@yd-uikit/vue/markdown',
    file: 'dist/markdown.cjs',
    exports: ['YdMarkdownRenderer', 'renderMarkdown'],
  },
  {
    specifier: '@yd-uikit/vue/resolver',
    file: 'dist/resolver.cjs',
    exports: ['YdResolver'],
  },
  {
    specifier: '@yd-uikit/vue/flow',
    file: 'dist/flow.cjs',
    exports: ['YdWorkflowDesigner'],
    bundlesBaklava: true,
  },
  {
    specifier: '@yd-uikit/react',
    file: 'dist/index.cjs',
    exports: ['YdButton', 'YdProvider'],
  },
  {
    specifier: '@yd-uikit/react/a2ui',
    file: 'dist/a2ui.cjs',
    exports: ['YdA2uiRenderer'],
  },
  {
    specifier: '@yd-uikit/react/markdown',
    file: 'dist/markdown.cjs',
    exports: ['renderMarkdown'],
  },
  {
    specifier: '@yd-uikit/react/flow',
    file: 'dist/flow.cjs',
    exports: ['YdWorkflowDesigner'],
  },
]

const stylesheets = [
  { specifier: '@yd-uikit/tokens/theme.css', file: 'src/theme.css' },
  { specifier: '@yd-uikit/tokens/base.css', file: 'src/base.css' },
  { specifier: '@yd-uikit/tokens/components.css', file: 'src/components.css' },
  { specifier: '@yd-uikit/vue/style.css', file: 'dist/style.css' },
  { specifier: '@yd-uikit/vue/markdown.css', file: 'dist/markdown.css' },
  { specifier: '@yd-uikit/vue/flow.css', file: 'dist/flow.css' },
  { specifier: '@yd-uikit/react/style.css', file: 'dist/style.css' },
  { specifier: '@yd-uikit/react/markdown.css', file: 'dist/markdown.css' },
  { specifier: '@yd-uikit/react/flow.css', file: 'dist/flow.css' },
]

const packages = ['headless', 'icons', 'tokens', 'vue', 'react']
const blocksBaklava = entries.some((entry) => entry.bundlesBaklava)
const temp = resolve('.cache/cjs-smoke')

rmSync(temp, { recursive: true, force: true })
mkdirSync(resolve(temp, 'node_modules/@yd-uikit'), { recursive: true })
for (const name of packages) {
  symlinkSync(
    resolve('packages', name),
    resolve(temp, 'node_modules/@yd-uikit', name),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
}
writeFileSync(resolve(temp, 'package.json'), JSON.stringify({ private: true }))
writeFileSync(
  resolve(temp, 'smoke.cjs'),
  `const Module = require('node:module')
if (${blocksBaklava}) {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'baklavajs' || request.startsWith('@baklavajs/')) {
      throw new Error('flow.cjs must bundle BaklavaJS; unexpected require: ' + request)
    }
    return originalLoad.call(this, request, parent, isMain)
  }
}
const checks = ${JSON.stringify(entries)}
const stylesheets = ${JSON.stringify(stylesheets)}
const failures = []
for (const check of checks) {
  let loaded
  try {
    loaded = require(check.specifier)
  } catch (error) {
    failures.push(check.specifier + ': require failed: ' + (error && error.message ? error.message : error))
    continue
  }
  const resolved = require.resolve(check.specifier).replace(/\\\\/g, '/')
  if (!resolved.endsWith(check.file)) {
    failures.push(check.specifier + ': require resolved to ' + resolved + ' instead of ' + check.file)
  }
  for (const name of check.exports) {
    if (!(name in loaded)) failures.push(check.specifier + ': missing export ' + name)
  }
}
for (const asset of stylesheets) {
  try {
    const resolved = require.resolve(asset.specifier).replace(/\\\\/g, '/')
    if (!resolved.endsWith(asset.file)) {
      failures.push(asset.specifier + ': resolved to ' + resolved + ' instead of ' + asset.file)
    }
  } catch (error) {
    failures.push(asset.specifier + ': resolve failed: ' + (error && error.message ? error.message : error))
  }
}
const reactCore = require('@yd-uikit/react')
if ('YdWorkflowDesigner' in reactCore) {
  failures.push('@yd-uikit/react: core must not export the workflow designer')
}
if (failures.length > 0) {
  for (const failure of failures) console.error(failure)
  process.exit(1)
}
console.log('cjs: required ' + checks.length + ' entries and resolved ' + stylesheets.length + ' stylesheets')
`,
)

const result = spawnSync(process.execPath, ['smoke.cjs'], { cwd: temp, encoding: 'utf8' })
rmSync(temp, { recursive: true, force: true })

if (result.status !== 0) {
  console.error('cjs: CommonJS require smoke failed')
  if (result.stdout) console.error(result.stdout.trim())
  if (result.stderr) console.error(result.stderr.trim())
  process.exit(1)
}
console.log(result.stdout.trim())
console.log(`cjs: Node require passed for ${entries.map((entry) => entry.specifier).join(', ')}`)
console.log(
  `cjs: stylesheet exports resolved for ${stylesheets.map((entry) => entry.specifier).join(', ')}`,
)
