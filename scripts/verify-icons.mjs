import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { ICON_MANIFEST } from '../packages/icons/scripts/icon-manifest.mjs'

/*
 * Icon gate: the generated subset and manifest must match in both directions (alias parents
 * are allowed), and every shipped entry may only use the local renderer.
 * 图标门禁：生成子集与清单必须双向一致（允许别名父图标），且所有发布入口只能使用本地渲染器。
 */
const subsetPath = resolve('packages/icons/src/collections/lucide-subset.json')
if (!existsSync(subsetPath)) {
  console.error('icons: generated subset is missing; run pnpm icons:build')
  process.exit(1)
}
const subset = JSON.parse(readFileSync(subsetPath, 'utf8'))
const icons = new Set(Object.keys(subset.icons ?? {}))
const aliases = new Map(Object.entries(subset.aliases ?? {}))
const manifest = new Set(ICON_MANIFEST)
const failures = []

for (const name of manifest) {
  if (icons.has(name) || aliases.has(name)) continue
  failures.push(`manifest entry is not in the subset: ${name}`)
}
for (const [name, alias] of aliases) {
  if (!alias || typeof alias.parent !== 'string' || !icons.has(alias.parent)) {
    failures.push(`alias ${name} points at a missing parent`)
  }
  if (manifest.has(name) && icons.has(name)) {
    failures.push(`alias ${name} is also exported as an icon`)
  }
}
const allowedExtra = new Set([...aliases.values()].map((alias) => alias?.parent).filter(Boolean))
for (const name of icons) {
  if (!manifest.has(name) && !allowedExtra.has(name)) {
    failures.push(`subset contains an icon outside the manifest: ${name}`)
  }
}

const remotePattern =
  /api\.iconify\.design|cdn\.jsdelivr\.net\/npm\/@iconify-json|unpkg\.com\/@iconify-json|iconify\.design\/[^"']+/i
const scanned = []
function walk(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) {
      walk(path)
      continue
    }
    if (!['.js', '.mjs', '.cjs', '.css', '.html', '.svg'].includes(extname(path).toLowerCase())) {
      continue
    }
    scanned.push(path)
    if (remotePattern.test(readFileSync(path, 'utf8'))) {
      failures.push(`remote Iconify endpoint found in ${relative(resolve('.'), path)}`)
    }
  }
}

for (const path of [
  'packages/icons/dist',
  'packages/vue/dist',
  'packages/react/dist',
]) {
  if (!existsSync(path)) {
    failures.push(`missing build directory: ${path}`)
    continue
  }
  walk(path)
}

if (scanned.length === 0) failures.push('no build assets were scanned')
if (failures.length > 0) {
  console.error('icons: verification failed')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(
  `icons: ${icons.size} icons and ${aliases.size} aliases verified offline (${scanned.length} assets)`,
)