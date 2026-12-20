import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ICON_MANIFEST, ICON_SET } from './icon-manifest.mjs'

/*
 * Builds a deterministic, minimal Iconify collection subset from local JSON.
 * 从本地 JSON 构建确定性的最小 Iconify 图标集合子集。
 *
 * Lucide repeats the same stroke defaults on every element. The generated subset removes them
 * and the renderer applies them once on the <svg> root, which is visually identical while
 * cutting most of the per-icon payload. Explicit element attributes such as
 * `fill="currentColor"` are preserved and still override the inherited defaults.
 * Lucide 在每个元素上重复相同的描边默认值。生成子集移除这些属性，由渲染器在 <svg> 根节点
 * 一次性应用，视觉完全一致且大幅削减逐图标载荷。`fill="currentColor"` 等元素级显式属性
 * 仍会保留并覆盖继承的默认值。
 */
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const sourcePath = require.resolve(`@iconify-json/${ICON_SET}/icons.json`)
const source = JSON.parse(readFileSync(sourcePath, 'utf8'))

const DEFAULT_ATTRIBUTES =
  'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"'
const DEFAULT_ATTRIBUTE_PREFIX = ` ${DEFAULT_ATTRIBUTES}`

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

/*
 * Removes the repeated Lucide defaults. A body becomes either bare geometry elements or a
 * single default-only <g> wrapper, which is unwrapped because the root defaults cover it.
 * 移除重复的 Lucide 默认属性。主体随后要么是裸几何元素，要么只剩一个仅含默认值的 <g>
 * 包装；该包装会被展开，因为根节点默认值已经覆盖它。
 */
function compactBody(body) {
  let compact = body.replaceAll(DEFAULT_ATTRIBUTE_PREFIX, '')
  if (compact.includes(DEFAULT_ATTRIBUTES)) {
    throw new Error(`default attributes were not fully stripped: ${body}`)
  }
  if (
    compact.startsWith('<g>') &&
    compact.endsWith('</g>') &&
    !compact.slice(3, -4).includes('<g')
  ) {
    compact = compact.slice(3, -4)
  }
  return compact
}

/*
 * Uses single quotes for attribute values and drops quotes around numeric values. The body is
 * only ever injected through innerHTML, where both forms are valid HTML/SVG, and the output is
 * smaller without changing parsed values. Values containing a single quote keep double quotes.
 * 属性值改用单引号，并为纯数字值去掉引号。主体只通过 innerHTML 注入，两种写法都是合法
 * HTML/SVG，解析后的值不变而输出更小。包含单引号的值继续使用双引号。
 */
function compactAttributes(body) {
  const compacted = body.replace(/="([^"]*)"/g, (match, value) => {
    if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return `=${value}`
    return value.includes("'") ? match : `='${value}'`
  })
  // HTML parsing includes an adjacent `/` in an unquoted attribute value, so
  // `<circle r=8/>` becomes `r="8/"`. Keep a space before self-closing slashes.
  // HTML 解析会把紧邻的 `/` 并入无引号属性值，`<circle r=8/>` 会变成 `r="8/"`；
  // 因此自闭合斜杠前必须保留空格。
  return compacted.replace(/\s*\/>/g, ' />')
}

/*
 * Guards the compacted body before it is committed: no defaults may survive, no executable
 * markup or external reference may enter the offline bundle, and every element stays closed.
 * 提交前校验压缩后的主体：不得残留默认属性，不得进入可执行标记或外部引用，且元素保持闭合。
 */
function validateBody(name, body) {
  if (!body.startsWith('<') || !body.endsWith('>')) {
    throw new Error(`icon ${name} has an empty or malformed body`)
  }
  if (/<script|javascript:|\son[a-z]+\s*=/i.test(body)) {
    throw new Error(`icon ${name} contains an unsafe attribute or element`)
  }
  if (/https?:\/\/|url\(/i.test(body)) {
    throw new Error(`icon ${name} references an external resource`)
  }
  if (/[^\s"']\/>/.test(body)) {
    throw new Error(`icon ${name} has an unquoted attribute adjacent to a self-closing slash`)
  }
  const open = [...body.matchAll(/<([a-z]+)\b/g)].length
  const close = [...body.matchAll(/<\/[a-z]+>/g)].length + [...body.matchAll(/\/>/g)].length
  if (open !== close) {
    throw new Error(`icon ${name} has unbalanced tags`)
  }
}

const compactIcons = {}
for (const [name, data] of Object.entries(icons)) {
  const body = compactAttributes(compactBody(data.body))
  validateBody(name, body)
  compactIcons[name] = { ...data, body }
}

/*
 * Runtime data only: prefix, canvas size, icons and aliases. Author/license metadata lives in
 * THIRD-PARTY-NOTICES.md, so it is not duplicated into the shipped subset.
 * 仅保留运行时数据：前缀、画布尺寸、图标与别名。作者/许可信息位于
 * THIRD-PARTY-NOTICES.md，不再重复写入发布子集。
 */
const subset = {
  prefix: source.prefix ?? ICON_SET,
  ...(source.width ? { width: source.width } : {}),
  ...(source.height ? { height: source.height } : {}),
  icons: compactIcons,
  ...(Object.keys(aliases).length > 0 ? { aliases } : {}),
}

const outDir = resolve(packageDir, 'src/collections')
mkdirSync(outDir, { recursive: true })
const outPath = resolve(outDir, `${ICON_SET}-subset.json`)
writeFileSync(outPath, `${JSON.stringify(subset)}\n`, 'utf8')
console.log(
  `icons: wrote ${Object.keys(compactIcons).length} icons and ${Object.keys(aliases).length} aliases to ${outPath}`,
)
