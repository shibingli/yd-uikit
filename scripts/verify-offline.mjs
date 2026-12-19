import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

/*
 * Offline gate: built assets must not reference remote stylesheets, fonts, icons, scripts or
 * network endpoints. Documentation URLs inside vendor error strings are allowed; resource URLs,
 * telemetry calls and inline handlers are not.
 * 离线门禁：构建资产不得引用远程样式、字体、图标、脚本或网络端点。
 * 供应商错误字符串中的文档链接允许存在；资源地址、遥测调用与内联处理器不允许。
 */
const requiredRoots = [
  resolve('packages/tokens/dist'),
  resolve('packages/icons/dist'),
  resolve('packages/headless/dist'),
  resolve('packages/vue/dist'),
  resolve('packages/react/dist'),
  resolve('apps/playground/dist'),
]

const missingRoots = requiredRoots.filter((path) => {
  try {
    return !statSync(path).isDirectory()
  } catch {
    return true
  }
})
if (missingRoots.length > 0) {
  console.error('Offline verification failed: missing build directories')
  for (const path of missingRoots) console.error(`  - ${relative(resolve('.'), path)}`)
  process.exit(1)
}

const roots = requiredRoots

const forbidden = [
  /url\(\s*['"]?https?:\/\//i,
  /@import\s+(?:url\()?\s*['"]https?:\/\//i,
  /(?:src|href|srcset|poster)\s*=\s*["']https?:\/\//i,
  /(?:f(?:etch|rom)|sendBeacon|EventSource|importScripts|WebSocket)\s*\(\s*['"`](?:https?|wss?):\/\//i,
  /\.open\s*\(\s*['"](?:GET|POST|PUT|PATCH|DELETE)['"]\s*,\s*['"`]https?:\/\//i,
  /(?:src|href)\s*=\s*["']javascript:/i,
  /(?:src|href)\s*=\s*["']data:text\/javascript/i,
  /\son[a-z]+\s*=\s*["']/i,
  /api\.iconify\.design/i,
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
  /cdnjs\.cloudflare\.com/i,
]
const allowedDocumentation = [
  /https:\/\/tailwindcss\.com/i,
  /https:\/\/vuejs\.org/i,
  /https:\/\/katex\.org/i,
]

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
    const content = readFileSync(path, 'utf8')
    // Test forbidden patterns on the raw content first: removing allowed documentation hosts
    // must never mask a resource URL on an allowed domain.
    // 先在原始内容上检测禁用模式：删除允许的文档域名不得掩盖同域名的资源地址。
    for (const pattern of forbidden) {
      if (pattern.test(content)) {
        failures.push(`${relative(resolve('.'), path)} matches ${pattern}`)
      }
    }
    let sanitized = content
    for (const pattern of allowedDocumentation) sanitized = sanitized.replace(pattern, '')
    if (/sourceMappingURL=/i.test(sanitized)) {
      failures.push(`${relative(resolve('.'), path)} contains sourceMappingURL`)
    }
    if (extension === '.html' && /<script[^>]+src=["'](?!\/|\.|data:)/i.test(sanitized)) {
      failures.push(`${relative(resolve('.'), path)} loads a non-local script`)
    }
  }
}

for (const root of roots) walk(root)

if (scanned === 0) failures.push('no build assets were scanned')
if (failures.length > 0) {
  console.error('Offline verification failed:')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`offline: verified ${scanned} assets across ${roots.length} build directories`)