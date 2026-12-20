import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

/*
 * Published declaration gate: every package must produce a dist, every declared types target
 * must exist, and every relative declaration import must resolve to a shipped declaration.
 * Consumers with `skipLibCheck` would otherwise hide broken references until they disable it.
 * 发布声明门禁：每个包必须产出 dist，声明的类型目标必须存在，声明的相对导入必须解析到
 * 已发布声明文件；否则消费方启用 `skipLibCheck` 时会掩盖失效引用。
 */
const packagesRoot = resolve('packages')
const packages = readdirSync(packagesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

const specifierPattern = /\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g
const sourcePattern = /(^|[/\\])src[/\\]/

function declarationFiles(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) files.push(...declarationFiles(path))
    else if (entry.name.endsWith('.d.ts')) files.push(path)
  }
  return files
}

/*
 * A runtime specifier maps to a declaration through TypeScript's extension substitution:
 * `./x.js` -> `./x.d.ts`, `./x.vue` -> `./x.vue.d.ts`, directories -> `index.d.ts`.
 * 运行时限定符按 TypeScript 的扩展替换规则映射到声明文件：
 * `./x.js` -> `./x.d.ts`，`./x.vue` -> `./x.vue.d.ts`，目录 -> `index.d.ts`。
 */
function declarationCandidates(target) {
  const candidates = [target]
  if (target.endsWith('.js')) candidates.push(target.slice(0, -3) + '.d.ts')
  if (target.endsWith('.mjs')) candidates.push(target.slice(0, -4) + '.d.mts')
  if (target.endsWith('.cjs')) candidates.push(target.slice(0, -4) + '.d.cts')
  candidates.push(target + '.d.ts')
  candidates.push(resolve(target, 'index.d.ts'))
  return candidates
}

function hasDeclaration(target) {
  return declarationCandidates(target).some((candidate) => {
    try {
      return statSync(candidate).isFile()
    } catch {
      return false
    }
  })
}

function declaredTypeTargets(packageDir) {
  const manifest = JSON.parse(readFileSync(resolve(packageDir, 'package.json'), 'utf8'))
  const targets = []
  const collect = (value) => {
    if (typeof value === 'string') return
    if (!value || typeof value !== 'object') return
    if (typeof value.types === 'string') targets.push(value.types)
    for (const nested of Object.values(value)) collect(nested)
  }
  collect(manifest.exports)
  if (typeof manifest.types === 'string') targets.push(manifest.types)
  return targets
}

const failures = []
let scanned = 0

for (const name of packages) {
  const packageDir = resolve(packagesRoot, name)
  const distDir = resolve(packageDir, 'dist')
  if (!existsSync(distDir)) {
    failures.push(`${name}: dist directory is missing; run the package build first`)
    continue
  }

  for (const target of declaredTypeTargets(packageDir)) {
    if (!existsSync(resolve(packageDir, target))) {
      failures.push(`${name}: declared types target is missing: ${target}`)
    }
  }

  const files = declarationFiles(distDir)
  if (files.length === 0) {
    failures.push(`${name}: dist contains no declaration files`)
    continue
  }

  for (const file of files) {
    scanned += 1
    const content = readFileSync(file, 'utf8')
    for (const match of content.matchAll(specifierPattern)) {
      const specifier = match[1]
      const displayFile = relative('.', file)
      if (specifier.startsWith('.')) {
        const target = resolve(dirname(file), specifier)
        const outside = relative(packageDir, target)
        const insidePackage = !outside.startsWith('..') && !isAbsolute(outside)
        if (!insidePackage) {
          failures.push(`${displayFile} -> ${specifier} (escapes package)`)
        } else if (sourcePattern.test(specifier) || specifier.endsWith('.ts')) {
          failures.push(`${displayFile} -> ${specifier} (references source)`)
        } else if (!hasDeclaration(target)) {
          failures.push(`${displayFile} -> ${specifier} (declaration target is missing)`)
        }
      } else if (specifier.startsWith('@yd-uikit/') && sourcePattern.test(specifier)) {
        failures.push(`${displayFile} -> ${specifier} (references source)`)
      }
    }
  }
}

if (scanned === 0) {
  console.error('types: no declaration files found; run the package builds first')
  process.exit(1)
}

if (failures.length > 0) {
  console.error(`types: ${failures.length} invalid declaration reference(s)`)
  for (const failure of failures) console.error(`  ${failure}`)
  process.exit(1)
}

console.log(`types: ${scanned} declaration files checked across ${packages.length} packages`)
