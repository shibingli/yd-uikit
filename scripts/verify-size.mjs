import { gzipSync } from 'node:zlib'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

/*
 * Consumer-style tree-shaken bundle budget check. The 45 KB target is a warning;
 * the hard ceiling prevents large regressions until the target is reached.
 * 消费端摇树后的体积检查：45 KB 为告警目标，硬上限用于阻止大幅回归。
 */
const targetBytes = 45 * 1024
const hardLimitBytes = 50 * 1024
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
}

const vueCore = results.find((result) => result.name === 'vue-core')
if (vueCore && vueCore.gzip > hardLimitBytes) {
  console.error(`size: vue-core exceeds the 50 KB hard limit (${(vueCore.gzip / 1024).toFixed(1)} KB)`)
  failed = true
} else if (vueCore && vueCore.gzip > targetBytes) {
  console.warn(`size: vue-core is above the 45 KB target (${(vueCore.gzip / 1024).toFixed(1)} KB)`)
}

if (failed) process.exit(1)