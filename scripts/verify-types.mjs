import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

/*
 * Published declaration gate: fail when a `.d.ts` escapes its package or points at
 * unpublished sources such as `headless/src`. Consumers with `skipLibCheck` would
 * otherwise hide these broken references until they disable it.
 * 发布声明门禁：阻止声明文件逃逸包目录或引用 headless/src 等未发布源码；
 * 消费方开启 skipLibCheck 时会掩盖这些失效引用。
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

const failures = []
let scanned = 0

for (const name of packages) {
  const packageDir = resolve(packagesRoot, name)
  const distDir = resolve(packageDir, 'dist')
  if (!existsSync(distDir)) continue
  for (const file of declarationFiles(distDir)) {
    scanned += 1
    const content = readFileSync(file, 'utf8')
    for (const match of content.matchAll(specifierPattern)) {
      const specifier = match[1]
      const displayFile = relative('.', file)
      if (specifier.startsWith('.')) {
        const target = resolve(dirname(file), specifier)
        const outside = relative(packageDir, target)
        const insidePackage =
          !outside.startsWith('..') && !isAbsolute(outside)
        if (!insidePackage) {
          failures.push(`${displayFile} -> ${specifier} (escapes package)`)
        } else if (sourcePattern.test(specifier) || specifier.endsWith('.ts')) {
          failures.push(`${displayFile} -> ${specifier} (references source)`)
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

console.log(`types: ${scanned} declaration files checked`)