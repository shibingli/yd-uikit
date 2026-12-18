import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ICON_MANIFEST, ICON_SET } from './icon-manifest.mjs'

/*
 * Builds a deterministic, minimal Iconify collection subset from local JSON.
 * 从本地 JSON 构建确定性的最小 Iconify 图标集合子集。
 */
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const sourcePath = require.resolve(`@iconify-json/${ICON_SET}/icons.json`)
const source = JSON.parse(readFileSync(sourcePath, 'utf8'))

const requested = [...new Set(ICON_MANIFEST)]
const icons = {}
const aliases = {}
const missing = []
const canonicalNames = new Set()

function addCanonical(name) {
  if (icons[name] || canonicalNames.has(name)) return
  const data = source.icons[name]
  if (!data) return
  icons[name] = data
  canonicalNames.add(name)
}

for (const name of requested) {
  if (source.icons[name]) {
    addCanonical(name)
    continue
  }
  const alias = source.aliases?.[name]
  if (alias) {
    aliases[name] = alias
    addCanonical(alias.parent)
    continue
  }
  missing.push(name)
}

if (missing.length > 0) {
  console.error(`icons: ${missing.length} requested icons are missing: ${missing.join(', ')}`)
  process.exit(1)
}

const subset = {
  prefix: source.prefix ?? ICON_SET,
  info: {
    name: 'YD-UIKit curated Lucide subset',
    author: { name: 'Lucide', url: 'https://lucide.dev' },
    license: { title: 'ISC', spdx: 'ISC' },
    total: Object.keys(icons).length,
  },
  ...(source.width ? { width: source.width } : {}),
  ...(source.height ? { height: source.height } : {}),
  icons,
  ...(Object.keys(aliases).length > 0 ? { aliases } : {}),
}

const outDir = resolve(packageDir, 'src/collections')
mkdirSync(outDir, { recursive: true })
const outPath = resolve(outDir, `${ICON_SET}-subset.json`)
writeFileSync(outPath, `${JSON.stringify(subset, null, 2)}\n`, 'utf8')
console.log(
  `icons: wrote ${Object.keys(icons).length} icons and ${Object.keys(aliases).length} aliases to ${outPath}`,
)