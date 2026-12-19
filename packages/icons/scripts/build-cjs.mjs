import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * TypeScript rejects `import ... with { type: 'json' }` under `module: CommonJS`, so the CJS
 * build compiles a staged copy with the attribute stripped. Published sources stay unchanged.
 * TypeScript 在 `module: CommonJS` 下拒绝 JSON import attributes，因此 CJS 构建编译一份
 * 去掉该属性的暂存副本；发布源码本身保持不变。
 */
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const stagingRoot = resolve(packageDir, '../../.cache/icons-cjs')
const stagingSrc = resolve(stagingRoot, 'src')

rmSync(stagingRoot, { recursive: true, force: true })
mkdirSync(stagingRoot, { recursive: true })
cpSync(resolve(packageDir, 'src'), stagingSrc, {
  recursive: true,
  filter: (path) => !path.endsWith('.test.ts'),
})

function stripJsonAttributes(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) {
      stripJsonAttributes(path)
      continue
    }
    if (!entry.name.endsWith('.ts')) continue
    const source = readFileSync(path, 'utf8')
    const stripped = source.replace(/\s+with\s*\{\s*type:\s*['"]json['"]\s*\}/g, '')
    if (stripped !== source) writeFileSync(path, stripped)
  }
}
stripJsonAttributes(stagingSrc)

const tsc = spawnSync(
  process.execPath,
  [
    resolve(packageDir, '../../node_modules/typescript/bin/tsc'),
    '-p',
    resolve(packageDir, 'tsconfig.cjs.json'),
  ],
  { stdio: 'inherit' },
)
rmSync(stagingRoot, { recursive: true, force: true })
if (tsc.status !== 0) process.exit(tsc.status ?? 1)
console.log('icons: built dist/cjs')