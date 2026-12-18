import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

/*
 * Offline gate: built assets must not reference remote stylesheets, fonts, icons, scripts or CDNs.
 * Documentation URLs inside JS comments/strings are allowed; actual asset URLs are not.
 * 离线门禁：构建资产不得引用远程样式、字体、图标、脚本或 CDN。
 * JS 注释/字符串中的文档链接允许存在；实际资源地址不允许。
 */
const roots = [
  resolve('packages/tokens/dist'),
  resolve('packages/icons/dist'),
  resolve('packages/headless/dist'),
  resolve('packages/vue/dist'),
  resolve('packages/react/dist'),
  resolve('apps/playground/dist'),
].filter((path) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
})

const forbidden = [
  /url\(\s*['"]?https?:\/\//i,
  /@import\s+(?:url\()?\s*['"]https?:\/\//i,
  /(?:src|href)\s*=\s*["']https?:\/\//i,
  /api\.iconify\.design/i,
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
  /cdnjs\.cloudflare\.com/i,
]
const allowedDocumentation = [/https:\/\/tailwindcss\.com/i, /https:\/\/vuejs\.org/i, /https:\/\/katex\.org/i]

const failures = []
let scanned = 0

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) {
      walk(path)
      continue
    }
    const extension = extname(path).toLowerCase()
    if (extension === '.map') {
      failures.push(`${relative(resolve('.'), path)} is a source map`)
      continue
    }
    if (!['.js', '.mjs', '.cjs', '.css', '.html', '.svg'].includes(extension)) continue
    scanned += 1
    let content = readFileSync(path, 'utf8')
    for (const pattern of allowedDocumentation) content = content.replace(pattern, '')
    for (const pattern of forbidden) {
      if (pattern.test(content)) {
        failures.push(`${relative(resolve('.'), path)} matches ${pattern}`)
      }
    }
    if (/sourceMappingURL=/i.test(content)) {
      failures.push(`${relative(resolve('.'), path)} contains sourceMappingURL`)
    }
    if (extension === '.html' && /<script[^>]+src=["'](?!\/|\.|data:)/i.test(content)) {
      failures.push(`${relative(resolve('.'), path)} loads a non-local script`)
    }
  }
}

for (const root of roots) walk(root)

if (failures.length > 0) {
  console.error('Offline verification failed:')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`offline: verified ${scanned} assets across ${roots.length} build directories`)