import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ICON_MANIFEST } from '../packages/icons/scripts/icon-manifest.mjs'

/*
 * Icon gate: curated manifest entries must exist in the generated offline subset, and no
 * remote Iconify endpoint may appear in source or build output.
 * 图标门禁：精选清单必须存在于生成的离线子集中，源码与构建产物不得出现远程 Iconify 端点。
 */
const subsetPath = resolve('packages/icons/src/collections/lucide-subset.json')
if (!existsSync(subsetPath)) {
  console.error('icons: generated subset is missing; run pnpm icons:build')
  process.exit(1)
}
const subset = JSON.parse(readFileSync(subsetPath, 'utf8'))
const icons = new Set(Object.keys(subset.icons ?? {}))
const aliases = new Set(Object.keys(subset.aliases ?? {}))
const missing = []
for (const name of new Set(ICON_MANIFEST)) {
  if (icons.has(name) || aliases.has(name)) continue
  const alias = subset.aliases?.[name]
  if (alias && icons.has(alias.parent)) continue
  missing.push(name)
}
if (missing.length > 0) {
  console.error(`icons: ${missing.length} manifest entries are not in the subset: ${missing.join(', ')}`)
  process.exit(1)
}

const remotePattern = /api\.iconify\.design|cdn\.jsdelivr\.net\/npm\/@iconify-json|unpkg\.com\/@iconify-json/i
for (const path of [
  'packages/icons/src/index.ts',
  'packages/vue/dist/index.js',
  'packages/react/dist/index.js',
]) {
  if (!existsSync(path)) continue
  if (remotePattern.test(readFileSync(path, 'utf8'))) {
    console.error(`icons: remote Iconify endpoint found in ${path}`)
    process.exit(1)
  }
}
console.log(`icons: ${icons.size} icons and ${aliases.size} aliases verified offline`)