import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/*
 * Offline gate: built assets must not reference remote stylesheets, fonts, icons, scripts or
 * network endpoints. Documentation URLs inside vendor error strings are allowed; resource URLs,
 * telemetry calls, inline handlers, dynamic imports and code generation are not. JSON manifests
 * are scanned too so packaged asset metadata cannot smuggle network references.
 * 离线门禁：构建资产不得引用远程样式、字体、图标、脚本或网络端点。
 * 供应商错误字符串中的文档链接允许存在；资源地址、遥测调用、内联处理器、动态导入与
 * 代码生成不允许。同时扫描 JSON 清单，防止打包资产元数据夹带网络引用。
 */
const requiredRoots = [
  resolve('packages/tokens/dist'),
  resolve('packages/icons/dist'),
  resolve('packages/headless/dist'),
  resolve('packages/vue/dist'),
  resolve('packages/react/dist'),
  resolve('apps/playground/dist'),
]

const scannedExtensions = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.svg', '.json'])

/*
 * Protocol-relative URLs start with `//host` and inherit the page scheme, so they bypass
 * `https:` filters. The lookbehind keeps `http://` and `https://` from matching.
 * 协议相对地址以 `//host` 开头并继承页面协议，会绕过 `https:` 过滤；后行断言避免误判
 * `http://` 与 `https://`。
 */
const protocolRelativePattern = /(?<![:/\w])\/\/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?=[:/?#"'`)\s]|$)/i

/*
 * `new URL(...)` is allowed for validating relative or user-supplied links, but constructing a
 * URL from a literal remote host is not. Literal remote targets are the actionable signal.
 * 允许用 `new URL(...)` 校验相对或用户提供的链接，但禁止以字面远程主机构造 URL；
 * 字面远程目标是可执行的阻断信号。
 */
const remoteUrlConstructorPattern = /new\s+URL\s*\(\s*['"`]\s*(?:https?:|wss?:|\/\/)/i
const dynamicImportPattern = /\bimport\s*\(\s*(?!['"`])/
const dynamicImportRemotePattern = /\bimport\s*\(\s*['"`]\s*(?:https?:|wss?:|\/\/)/i
const dynamicImportTemplatePattern = /\bimport\s*\(\s*`[^`]*\$\{/i
const staticImportRemotePattern =
  /\b(?:import|export)\b[^;\n]{0,200}?\bfrom\s*['"]\s*(?:https?:|\/\/)/i
const workerPattern = /\bnew\s+(?:Shared)?Worker\s*\(/
const scriptCreationPattern = /\bcreateElement\s*\(\s*['"`]script['"`]\s*\)/i
const evalPattern = /\beval\s*\(/
const functionConstructorPattern = /\bnew\s+Function\s*\(/

/*
 * Mermaid renders Elk layouts in a same-origin blob worker. The worker URL is built from a
 * local Blob, so only this vendor chunk is exempt from the worker-creation rule.
 * Mermaid 通过同源 Blob worker 渲染 Elk 布局，worker 地址来自本地 Blob；
 * 仅该供应方分块豁免 worker 创建规则。
 */
const workerAllowlist = [/[\\/]assets[\\/]elk-[^\\/]+\.js$/]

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

/*
 * Scans one built asset and returns human-readable failures.
 * 扫描单个构建资产并返回可读的失败项。
 */
export function scanContent(displayPath, content, extension) {
  const failures = []
  // Test forbidden patterns on the raw content first: removing allowed documentation hosts
  // must never mask a resource URL on an allowed domain.
  // 先在原始内容上检测禁用模式：删除允许的文档域名不得掩盖同域名的资源地址。
  for (const pattern of forbidden) {
    if (pattern.test(content)) failures.push(`${displayPath} matches ${pattern}`)
  }
  if (protocolRelativePattern.test(content)) {
    failures.push(`${displayPath} contains a protocol-relative URL`)
  }
  if (remoteUrlConstructorPattern.test(content)) {
    failures.push(`${displayPath} constructs a remote URL with new URL()`)
  }
  if (dynamicImportPattern.test(content)) {
    failures.push(`${displayPath} uses a dynamic import() with a non-literal target`)
  }
  if (dynamicImportRemotePattern.test(content)) {
    failures.push(`${displayPath} uses a dynamic import() with a remote URL`)
  }
  if (dynamicImportTemplatePattern.test(content)) {
    failures.push(`${displayPath} uses a dynamic import() template with interpolation`)
  }
  if (staticImportRemotePattern.test(content)) {
    failures.push(`${displayPath} statically imports from a remote URL`)
  }
  if (
    !workerAllowlist.some((pattern) => pattern.test(displayPath)) &&
    workerPattern.test(content)
  ) {
    failures.push(`${displayPath} creates a Worker or SharedWorker`)
  }
  if (scriptCreationPattern.test(content)) {
    failures.push(`${displayPath} creates a script element`)
  }
  if (evalPattern.test(content)) {
    failures.push(`${displayPath} calls eval()`)
  }
  if (functionConstructorPattern.test(content)) {
    failures.push(`${displayPath} calls new Function()`)
  }

  let sanitized = content
  for (const pattern of allowedDocumentation) sanitized = sanitized.replace(pattern, '')
  if (/sourceMappingURL=/i.test(sanitized)) {
    failures.push(`${displayPath} contains sourceMappingURL`)
  }
  if (extension === '.html' && /<script[^>]+src=["'](?!\/|\.|data:)/i.test(sanitized)) {
    failures.push(`${displayPath} loads a non-local script`)
  }
  return failures
}

/*
 * Recursively scans a directory and returns every offline-gate failure.
 * 递归扫描目录并返回全部离线门禁失败项。
 */
export function scanDirectory(directory, { ignoreMissing = false } = {}) {
  const failures = []
  let scanned = 0

  function walk(current) {
    for (const entry of readdirSync(current)) {
      const path = join(current, entry)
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
      if (!scannedExtensions.has(extension)) continue
      scanned += 1
      failures.push(
        ...scanContent(relative(resolve('.'), path), readFileSync(path, 'utf8'), extension),
      )
    }
  }

  try {
    walk(directory)
  } catch (error) {
    if (!ignoreMissing) throw error
    failures.push(`${relative(resolve('.'), directory)} is missing`)
  }
  return { failures, scanned }
}

function main() {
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

  const failures = []
  let scanned = 0
  for (const root of requiredRoots) {
    const result = scanDirectory(root)
    scanned += result.scanned
    failures.push(...result.failures)
  }

  if (scanned === 0) failures.push('no build assets were scanned')
  if (failures.length > 0) {
    console.error('Offline verification failed:')
    for (const failure of failures) console.error(`  - ${failure}`)
    process.exit(1)
  }
  console.log(
    `offline: verified ${scanned} assets across ${requiredRoots.length} build directories`,
  )
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (invokedPath === import.meta.url) main()
