import { gzipSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

/*
 * Consumer-style tree-shaken bundle budget check. Core entries carry the documented 45 KB
 * gzip target and a hard 50 KB ceiling; optional Flow/Markdown/A2UI entries and stylesheets
 * are measured and reported, and core bundles fail if any optional module leaks in.
 * 消费端摇树后的体积检查：核心入口使用文档规定的 45 KB gzip 目标与 50 KB 硬上限；
 * 同时测量并报告可选的 Flow/Markdown/A2UI 入口与样式，任何可选模块泄漏进核心包都会失败。
 */
const KB = 1024
const budgets = {
  // A single button necessarily pulls the shared offline icon renderer and curated subset.
  // Its budget covers that fixed payload; icon growth still fails the gate.
  // 单个按钮必然包含共享离线图标渲染器与精选子集；预算覆盖该固定载荷，图标增长仍会失败。
  'vue-button': { targetBytes: 30 * KB, hardLimitBytes: 32 * KB },
  'vue-core': { targetBytes: 45 * KB, hardLimitBytes: 50 * KB },
  'react-core': { targetBytes: 45 * KB, hardLimitBytes: 50 * KB },
}
const tempDir = resolve('.cache/size')

const coreSources = {
  'vue-button': `
import { YdButton } from '@yd-uikit/vue'
console.log(YdButton)
`,
  'vue-core': `
import { YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdTooltip } from '@yd-uikit/vue'
console.log(YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdTooltip)
`,
  'react-core': `
import { YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdPopover } from '@yd-uikit/react'
console.log(YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdPopover)
`,
}

const reactExternals = ['react', 'react-dom', 'react/jsx-runtime']
const markdownExternals = ['markdown-it', 'katex', 'dompurify', 'highlight.js', 'mermaid']
const optionalEntries = [
  {
    name: 'vue-flow',
    package: 'vue',
    source:
      "import { YdWorkflowDesigner } from '@yd-uikit/vue/flow'\nconsole.log(YdWorkflowDesigner)",
    externals: ['vue', 'baklavajs', 'baklavajs/dist/esm/index.js', /^@baklavajs\//],
  },
  {
    name: 'vue-markdown',
    package: 'vue',
    source: "import { renderMarkdown } from '@yd-uikit/vue/markdown'\nconsole.log(renderMarkdown)",
    externals: ['vue', ...markdownExternals],
  },
  {
    name: 'vue-a2ui',
    package: 'vue',
    source: "import { YdA2uiRenderer } from '@yd-uikit/vue/a2ui'\nconsole.log(YdA2uiRenderer)",
    externals: ['vue'],
  },
  {
    name: 'react-flow',
    package: 'react',
    source:
      "import { YdWorkflowDesigner } from '@yd-uikit/react/flow'\nconsole.log(YdWorkflowDesigner)",
    externals: reactExternals,
  },
  {
    name: 'react-markdown',
    package: 'react',
    source:
      "import { renderMarkdown } from '@yd-uikit/react/markdown'\nconsole.log(renderMarkdown)",
    externals: [...reactExternals, ...markdownExternals],
  },
  {
    name: 'react-a2ui',
    package: 'react',
    source: "import { YdA2uiRenderer } from '@yd-uikit/react/a2ui'\nconsole.log(YdA2uiRenderer)",
    externals: reactExternals,
  },
]

/*
 * Core bundles may ship shared primitives, but never Flow, Markdown, A2UI or their vendors.
 * 核心包可以包含共享基础组件，但不得包含 Flow、Markdown、A2UI 或其供应商依赖。
 */
const coreForbiddenModules = {
  'vue-core': [
    /packages[\\/]vue[\\/]dist[\\/](?:flow|markdown|a2ui)\.js$/,
    /packages[\\/]vue[\\/]src[\\/](?:flow|markdown|a2ui)[\\/]/,
    /node_modules[\\/](?:baklavajs|markdown-it|katex|mermaid|dompurify|highlight\.js|quickjs-emscripten|acorn)[\\/]/,
  ],
  'react-core': [
    /packages[\\/]react[\\/]dist[\\/](?:flow|markdown|a2ui)\.js$/,
    /packages[\\/]react[\\/]src[\\/](?:workflowDesigner|markdown|a2ui)[\\/]/,
    /packages[\\/]react[\\/]src[\\/]workflowDesigner\.(?:ts|tsx)$/,
    /node_modules[\\/](?:markdown-it|katex|mermaid|dompurify|highlight\.js|quickjs-emscripten|acorn)[\\/]/,
  ],
}

const cssAssets = [
  ['vue-core-css', 'packages/vue/dist/style.css'],
  ['vue-flow-css', 'packages/vue/dist/flow.css'],
  ['vue-markdown-css', 'packages/vue/dist/markdown.css'],
  ['react-core-css', 'packages/react/dist/style.css'],
  ['react-flow-css', 'packages/react/dist/flow.css'],
  ['react-markdown-css', 'packages/react/dist/markdown.css'],
]

/*
 * Optional stylesheets must never be reachable from the core stylesheet entry.
 * 可选样式表不得从核心样式入口被引入。
 */
const coreCssChecks = [
  ['vue-core-css', 'packages/vue/dist/style.css', [/\.yd-flow-designer/, /KaTeX_/]],
  ['react-core-css', 'packages/react/dist/style.css', [/\.yd-flow-designer/, /KaTeX_/]],
]

function packageAliases(name, distDir) {
  return [
    { find: new RegExp(`^@yd-uikit/${name}$`), replacement: resolve(distDir, 'index.js') },
    { find: new RegExp(`^@yd-uikit/${name}/(.+)$`), replacement: resolve(distDir, '$1.js') },
  ]
}

async function measure({ name, source, packageName, externals, isCore = false }) {
  const entry = resolve(tempDir, `${name}.js`)
  writeFileSync(entry, source)
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    resolve: {
      alias: packageAliases(packageName, resolve('packages', packageName, 'dist')),
    },
    build: {
      write: false,
      minify: true,
      target: 'es2022',
      lib: { entry, formats: ['es'], fileName: name },
      rollupOptions: { external: externals },
    },
  })
  const outputs = Array.isArray(result) ? result[0].output : result.output
  let raw = 0
  let gzip = 0
  const modules = []
  for (const item of outputs) {
    if (item.type !== 'chunk') continue
    raw += Buffer.byteLength(item.code)
    gzip += gzipSync(Buffer.from(item.code)).length
    if (isCore) modules.push(...Object.keys(item.modules ?? {}))
  }
  return { name, raw, gzip, modules }
}

mkdirSync(tempDir, { recursive: true })

const results = []
let failed = false
try {
  for (const [name, source] of Object.entries(coreSources)) {
    results.push(
      await measure({
        name,
        source,
        packageName: name.startsWith('vue') ? 'vue' : 'react',
        externals: name.startsWith('vue') ? ['vue'] : reactExternals,
        isCore: true,
      }),
    )
  }
  for (const entry of optionalEntries) {
    results.push(
      await measure({
        name: entry.name,
        source: entry.source,
        packageName: entry.package,
        externals: entry.externals,
      }),
    )
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true })
}

for (const result of results) {
  const kb = (result.gzip / 1024).toFixed(1)
  console.log(`size: ${result.name} ${result.raw} raw / ${kb} KB gzip`)
  const budget = budgets[result.name]
  if (!budget) continue
  if (budget.hardLimitBytes && result.gzip > budget.hardLimitBytes) {
    console.error(
      `size: ${result.name} exceeds the ${(budget.hardLimitBytes / KB).toFixed(0)} KB hard limit (${kb} KB)`,
    )
    failed = true
  } else if (budget.targetBytes && result.gzip > budget.targetBytes) {
    console.warn(
      `size: ${result.name} is above the ${(budget.targetBytes / KB).toFixed(0)} KB target (${kb} KB)`,
    )
  }

  const forbidden = coreForbiddenModules[result.name]
  if (!forbidden) continue
  if (result.modules.length === 0) {
    console.error(
      `size: ${result.name} did not report its module graph; leak check is inconclusive`,
    )
    failed = true
    continue
  }
  for (const module of result.modules) {
    for (const pattern of forbidden) {
      if (pattern.test(module)) {
        console.error(`size: ${result.name} pulls optional module into core: ${module}`)
        failed = true
      }
    }
  }
}

for (const [name, file] of cssAssets) {
  if (!existsSync(file)) {
    console.error(`size: ${name} is missing (${file})`)
    failed = true
    continue
  }
  const css = readFileSync(file)
  const gzip = gzipSync(css).length
  console.log(`size: ${name} ${css.length} raw / ${(gzip / 1024).toFixed(1)} KB gzip`)
}

for (const [name, file, patterns] of coreCssChecks) {
  if (!existsSync(file)) continue
  const css = readFileSync(file, 'utf8')
  for (const pattern of patterns) {
    if (pattern.test(css)) {
      console.error(`size: ${name} contains optional stylesheet content matching ${pattern}`)
      failed = true
    }
  }
}

if (failed) process.exit(1)
