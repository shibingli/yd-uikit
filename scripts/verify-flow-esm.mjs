import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * Node ESM smoke test for every published Vue entry. The test runs from a temporary consumer
 * directory and imports by package name, so `exports` maps and Node ESM linking are exercised.
 * 对全部 Vue 发布入口做 Node ESM 冒烟：在临时消费目录中按包名导入，覆盖 exports 映射与 Node 链接。
 */
const temp = resolve('.cache/flow-esm')
rmSync(temp, { recursive: true, force: true })
mkdirSync(resolve(temp, 'node_modules/@yd-uikit'), { recursive: true })
symlinkSync(
  resolve('packages/vue'),
  resolve(temp, 'node_modules/@yd-uikit/vue'),
  process.platform === 'win32' ? 'junction' : 'dir',
)
writeFileSync(resolve(temp, 'package.json'), JSON.stringify({ type: 'module', private: true }))
writeFileSync(
  resolve(temp, 'smoke.mjs'),
  `const entries = ['', '/flow', '/a2ui', '/markdown', '/resolver']
for (const entry of entries) {
  await import('@yd-uikit/vue' + entry)
}
console.log('ok')
`,
)

const result = spawnSync(process.execPath, ['smoke.mjs'], { cwd: temp, encoding: 'utf8' })
rmSync(temp, { recursive: true, force: true })

if (result.status !== 0) {
  console.error('flow-esm: Node ESM entry smoke failed')
  if (result.stderr) console.error(result.stderr.trim())
  process.exit(1)
}
console.log('flow-esm: Node ESM import passed for core/flow/a2ui/markdown/resolver')