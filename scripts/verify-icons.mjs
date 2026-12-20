import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ICON_MANIFEST } from '../packages/icons/scripts/icon-manifest.mjs'

/*
 * Icon gate: the generated subset and manifest must match in both directions (alias parents
 * are allowed), the manifest must not repeat entries, and every shipped source literal that
 * names an icon must exist in the generated subset. Dynamic names are skipped because they
 * cannot be verified statically.
 * 图标门禁：生成子集与清单必须双向一致（允许别名父图标），清单不得重复条目，
 * 且发布源码中每个字面图标名都必须存在于生成子集。动态名称无法静态校验，直接跳过。
 */
const subsetPath = resolve('packages/icons/src/collections/lucide-subset.json')

const sourceRoots = [
  resolve('packages/vue/src'),
  resolve('packages/react/src'),
  resolve('packages/headless/src'),
  resolve('apps/playground/src'),
]
const sourceExtensions = new Set(['.ts', '.tsx', '.vue'])
const iconNamePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/*
 * Comparison operands such as `trend === 'up'` are control-flow values, not icon names.
 * 诸如 `trend === 'up'` 的比较操作数是控制流取值，不是图标名。
 */
function stripComparisons(expression) {
  return expression.replace(/[=!]==?\s*(['"`])[a-z0-9-]+\1/g, '')
}

/*
 * Extracts literal icon names from YdIcon usage and icon props. Only icon-oriented syntax is
 * read so unrelated `name:` fields (tokens, records, slot names) cannot create false positives.
 * 从 YdIcon 用法与 icon 属性中提取字面图标名。仅解析图标语法的位置，避免无关的
 * `name:` 字段（Token、记录、插槽名）产生误报。
 */
export function extractIconLiterals(source) {
  const names = new Set()
  const add = (name) => {
    if (iconNamePattern.test(name)) names.add(name)
  }

  for (const tagMatch of source.matchAll(/<YdIcon\b[\s\S]*?(?<![=])\/?>/g)) {
    const tag = tagMatch[0]
    for (const match of tag.matchAll(/(?<![:\w-])name\s*=\s*['"]([^'"]+)['"]/g)) {
      add(match[1])
    }
    for (const match of tag.matchAll(/(?::|v-bind:)name\s*=\s*"([^"]*)"/g)) {
      for (const literal of stripComparisons(match[1]).matchAll(/['"`]([a-z0-9-]+)['"`]/g)) {
        add(literal[1])
      }
    }
    for (const match of tag.matchAll(/\bname\s*=\s*\{([^}]*)\}/g)) {
      for (const literal of stripComparisons(match[1]).matchAll(/['"]([a-z0-9-]+)['"]/g)) {
        add(literal[1])
      }
    }
  }

  for (const match of source.matchAll(/(?<![:\w-])icon\s*=\s*['"]([a-z0-9-]+)['"]/g)) {
    add(match[1])
  }
  for (const match of source.matchAll(/\bicon\s*:\s*['"]([a-z0-9-]+)['"]/g)) {
    add(match[1])
  }
  for (const match of source.matchAll(/\bA2UI_ICON_MAP\b[\s\S]*?=\s*\{([\s\S]*?)\n\s*\}/g)) {
    for (const literal of match[1].matchAll(/:\s*'([a-z0-9-]+)'/g)) add(literal[1])
  }
  return names
}

export function findDuplicateManifestEntries(manifest) {
  const counts = new Map()
  for (const name of manifest) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts].filter(([, count]) => count > 1).map(([name]) => name)
}

function collectSourceFiles() {
  const files = []
  function walk(directory) {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry)
      const stat = statSync(path)
      if (stat.isDirectory()) {
        if (entry === 'node_modules' || entry === '__tests__') continue
        walk(path)
        continue
      }
      if (!sourceExtensions.has(extname(path))) continue
      if (/\.(?:test|spec)\.[^.]+$/.test(path)) continue
      files.push(path)
    }
  }
  for (const root of sourceRoots) walk(root)
  return files
}

const remotePattern =
  /api\.iconify\.design|cdn\.jsdelivr\.net\/npm\/@iconify-json|unpkg\.com\/@iconify-json|iconify\.design\/[^"']+/i

function scanBuildAssets(failures) {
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

  for (const path of ['packages/icons/dist', 'packages/vue/dist', 'packages/react/dist']) {
    if (!existsSync(path)) {
      failures.push(`missing build directory: ${path}`)
      continue
    }
    walk(path)
  }
  return scanned
}

export function verifySourceUsage(sources, known) {
  const failures = []
  for (const source of sources) {
    for (const name of extractIconLiterals(source.content)) {
      if (!known.has(name)) {
        failures.push(`${source.path}: icon "${name}" is not in the generated subset`)
      }
    }
  }
  return failures
}

export function verifyIconUsage({ icons, aliases, manifest, sources }) {
  const failures = []
  const known = new Set([...icons, ...aliases.keys()])
  const manifestSet = manifest instanceof Set ? manifest : new Set(manifest)

  for (const name of findDuplicateManifestEntries(manifest)) {
    failures.push(`manifest entry is duplicated: ${name}`)
  }
  for (const name of manifestSet) {
    if (icons.has(name) || aliases.has(name)) continue
    failures.push(`manifest entry is not in the subset: ${name}`)
  }
  for (const [name, alias] of aliases) {
    if (!alias || typeof alias.parent !== 'string' || !icons.has(alias.parent)) {
      failures.push(`alias ${name} points at a missing parent`)
    }
    if (manifestSet.has(name) && icons.has(name)) {
      failures.push(`alias ${name} is also exported as an icon`)
    }
  }
  const allowedExtra = new Set([...aliases.values()].map((alias) => alias?.parent).filter(Boolean))
  for (const name of icons) {
    if (!manifestSet.has(name) && !allowedExtra.has(name)) {
      failures.push(`subset contains an icon outside the manifest: ${name}`)
    }
  }

  failures.push(...verifySourceUsage(sources, known))
  return failures
}

function main() {
  if (!existsSync(subsetPath)) {
    console.error('icons: generated subset is missing; run pnpm icons:build')
    process.exit(1)
  }
  const subset = JSON.parse(readFileSync(subsetPath, 'utf8'))
  const icons = new Set(Object.keys(subset.icons ?? {}))
  const aliases = new Map(Object.entries(subset.aliases ?? {}))
  const failures = verifyIconUsage({
    icons,
    aliases,
    manifest: ICON_MANIFEST,
    sources: collectSourceFiles().map((path) => ({
      path: relative(resolve('.'), path),
      content: readFileSync(path, 'utf8'),
    })),
  })
  const scanned = scanBuildAssets(failures)

  if (scanned.length === 0) failures.push('no build assets were scanned')
  if (failures.length > 0) {
    console.error('icons: verification failed')
    for (const failure of failures) console.error(`  - ${failure}`)
    process.exit(1)
  }
  console.log(
    `icons: ${icons.size} icons and ${aliases.size} aliases verified offline (${scanned.length} assets)`,
  )
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (invokedPath === import.meta.url) main()
