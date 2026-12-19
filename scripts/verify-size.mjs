import { gzipSync } from 'node:zlib'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

/*
 * Consumer-style tree-shaken bundle budget check. The 45 KB target is a warning for the
 * core entries; hard ceilings stop large regressions until each target is reached.
 * 消费端摇树后的体积检查：核心入口 45 KB 为告警目标，硬上限用于阻止大幅回归。
 */
const KB = 1024
const budgets = {
  'vue-button': { hardLimitBytes: 20 * KB },
  'vue-core': { targetBytes: 45 * KB, hardLimitBytes: 50 * KB },
  'react-core': { targetBytes: 45 * KB, hardLimitBytes: 50 * KB },
}
const tempDir = resolve('.cache/size')

mkdirSync(tempDir, { recursive: true })

const vueEntry = `
import { YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdTooltip } from '@yd-uikit/vue'
console.log(YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdTooltip)
`
const vueButtonEntry = `
import { YdButton } from '@yd-uikit/vue'
console.log(YdButton)
`
const reactEntry = `
import { YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdPopover } from '@yd-uikit/react'
console.log(YdButton, YdInput, YdSelect, YdTable, YdPagination, YdDialog, YdTabs, YdPopover)
`

async function measure(name, source, alias, externals) {
  const entry = resolve(tempDir, `${name}.js`)
  writeFileSync(entry, source)
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: { [alias]: resolve(alias === '@yd-uikit/vue' ? 'packages/vue/dist/index.js' : 'packages/react/dist/index.js') } },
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
  for (const item of outputs) {
    if (item.type !== 'chunk') continue
    raw += Buffer.byteLength(item.code)
    gzip += gzipSync(Buffer.from(item.code)).length
  }
  return { name, raw, gzip }
}

const results = []
try {
  results.push(await measure('vue-button', vueButtonEntry, '@yd-uikit/vue', ['vue']))
  results.push(await measure('vue-core', vueEntry, '@yd-uikit/vue', ['vue']))
  results.push(await measure('react-core', reactEntry, '@yd-uikit/react', ['react', 'react-dom', 'react/jsx-runtime']))
} finally {
  rmSync(tempDir, { recursive: true, force: true })
}

let failed = false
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
}

if (failed) process.exit(1)