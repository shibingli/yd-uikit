import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * CommonJS smoke test for every published package entry. The consumer directory only links
 * the YD packages, then `require`s them by package name so `exports.require`, the
 * `dist/cjs/package.json` marker and the `.cjs` entry files are all exercised.
 * 对全部发布入口做 CommonJS 冒烟：消费目录只链接 YD 各包，再按包名 `require`，
 * 从而覆盖 `exports.require`、`dist/cjs/package.json` 标记与 `.cjs` 入口文件。
 */
const entries = [
  {
    specifier: '@yd-uikit/headless',
    file: 'dist/cjs/index.js',
    exports: ['createVirtualizer', 'createI18nController', 'runWorkflowGraph'],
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
if (failures.length > 0) {
  for (const failure of failures) console.error(failure)
  process.exit(1)
}
console.log('cjs: required ' + checks.length + ' entries')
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
console.log(
  `cjs: Node require passed for ${entries.map((entry) => entry.specifier).join(', ')}`,
)