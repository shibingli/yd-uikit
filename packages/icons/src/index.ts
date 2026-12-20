/*
 * Offline Iconify core. All icon data is bundled at build time; there is no network code path.
 * The minimal renderer below covers the curated Lucide subset and avoids a runtime dependency
 * on the generic Iconify utils package.
 * 离线 Iconify 核心。所有图标数据在构建期内联，不存在任何网络代码路径。
 * 以下最小渲染器覆盖精选 Lucide 子集，避免在运行时依赖通用 Iconify utils 包。
 */
import lucideSubset from './collections/lucide-subset.json' with { type: 'json' }

export interface IconifyIcon {
  body: string
  left?: number
  top?: number
  width?: number
  height?: number
  rotate?: number
  hFlip?: boolean
  vFlip?: boolean
  hidden?: boolean
}

interface IconifyAlias {
  parent: string
  left?: number
  top?: number
  width?: number
  height?: number
  rotate?: number
  hFlip?: boolean
  vFlip?: boolean
  hidden?: boolean
}

interface YdIconCollectionData {
  prefix?: string
  provider?: string
  info?: unknown
  left?: number
  top?: number
  width?: number
  height?: number
  icons: Record<string, IconifyIcon | undefined>
  aliases?: Record<string, IconifyAlias | undefined>
  /** Additional Iconify JSON metadata is preserved for consumers. | 保留其余 Iconify JSON 元数据供调用方使用。 */
  [key: string]: unknown
}

/** Curated local collection. | 精选本地图标集合。 */
export const ydIconCollection = lucideSubset as unknown as YdIconCollectionData

export type YdIconName = keyof typeof lucideSubset.icons | keyof typeof lucideSubset.aliases

export const YD_ICON_PREFIX = 'lucide'

/** All canonical icon names, sorted for stable documentation and pickers. */
export const ydIconNames = Object.freeze(
  Object.keys(lucideSubset.icons).sort(),
) as readonly string[]

/** All legacy aliases accepted by the renderer. */
export const ydIconAliases = Object.freeze(
  Object.keys(lucideSubset.aliases ?? {}).sort(),
) as readonly string[]

const canonicalNames = new Set(ydIconNames)
const collection = ydIconCollection

/** Normalizes `lucide:name`, `lucide-name` and bare names into a bare icon name. */
export function normalizeYdIconName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.startsWith(`${YD_ICON_PREFIX}:`)) return trimmed.slice(YD_ICON_PREFIX.length + 1)
  if (trimmed.startsWith(`${YD_ICON_PREFIX}-`)) return trimmed.slice(YD_ICON_PREFIX.length + 1)
  return trimmed
}

/** Returns true when the icon or alias exists in the offline collection. */
export function hasYdIcon(name: string): boolean {
  const normalized = normalizeYdIconName(name)
  return canonicalNames.has(normalized) || Boolean(collection.aliases?.[normalized])
}

function mergeAlias(parent: IconifyIcon, alias: IconifyAlias): IconifyIcon {
  const merged: IconifyIcon = { ...parent }
  if (alias.left !== undefined) merged.left = alias.left
  if (alias.top !== undefined) merged.top = alias.top
  if (alias.width !== undefined) merged.width = alias.width
  if (alias.height !== undefined) merged.height = alias.height
  if (alias.hidden !== undefined) merged.hidden = alias.hidden
  if (parent.rotate !== undefined || alias.rotate !== undefined) {
    merged.rotate = (parent.rotate ?? 0) + (alias.rotate ?? 0)
  }
  if (parent.hFlip !== undefined || alias.hFlip !== undefined) {
    merged.hFlip = Boolean(parent.hFlip) !== Boolean(alias.hFlip)
  }
  if (parent.vFlip !== undefined || alias.vFlip !== undefined) {
    merged.vFlip = Boolean(parent.vFlip) !== Boolean(alias.vFlip)
  }
  return merged
}

function resolveYdIcon(name: string, visited: Set<string>): IconifyIcon | null {
  if (visited.has(name)) return null
  visited.add(name)

  const direct = collection.icons[name]
  if (direct) {
    return {
      ...direct,
      left: direct.left ?? collection.left,
      top: direct.top ?? collection.top,
      width: direct.width ?? collection.width,
      height: direct.height ?? collection.height,
    }
  }

  const alias = collection.aliases?.[name]
  if (!alias) return null
  const parent = resolveYdIcon(alias.parent, visited)
  if (!parent) return null
  const merged = mergeAlias(parent, alias)
  return {
    ...merged,
    left: merged.left ?? collection.left,
    top: merged.top ?? collection.top,
    width: merged.width ?? collection.width,
    height: merged.height ?? collection.height,
  }
}

/** Resolves an icon or alias to Iconify data, or null when it is not bundled. */
export function getYdIcon(name: string): IconifyIcon | null {
  const normalized = normalizeYdIconName(name)
  if (!hasYdIcon(normalized)) return null
  return resolveYdIcon(normalized, new Set())
}

export interface RenderYdIconOptions {
  /** Any CSS length; numbers are treated as pixels. | 任意 CSS 长度；数字按像素处理。 */
  size?: number | string
  /** Any CSS colour; Lucide paths use currentColor. | 任意 CSS 颜色；Lucide 路径使用 currentColor。 */
  color?: string
  title?: string
  decorative?: boolean
  className?: string
  strokeWidth?: number
}

export interface RenderedYdIcon {
  name: string
  body: string
  attributes: Record<string, string | number | undefined>
}

interface IconBox {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Applies icon-level transformations exactly like the Iconify SVG builder. The curated subset
 * has plain bodies, but aliases or future icons may carry flips and rotations.
 * 按 Iconify SVG 构建器的方式应用图标级变换。精选子集目前为普通主体，但别名或未来图标可能带翻转与旋转。
 */
function applyTransforms(icon: IconifyIcon): { body: string; box: IconBox } {
  const box: IconBox = {
    left: icon.left ?? 0,
    top: icon.top ?? 0,
    width: icon.width ?? 16,
    height: icon.height ?? 16,
  }
  let body = icon.body
  const transformations: string[] = []
  const hFlip = icon.hFlip === true
  const vFlip = icon.vFlip === true
  let rotation = icon.rotate ?? 0

  if (hFlip) {
    if (vFlip) {
      rotation += 2
    } else {
      transformations.push(`translate(${box.width + box.left} ${0 - box.top})`, 'scale(-1 1)')
      box.top = 0
      box.left = 0
    }
  } else if (vFlip) {
    transformations.push(`translate(${0 - box.left} ${box.height + box.top})`, 'scale(1 -1)')
    box.top = 0
    box.left = 0
  }

  if (rotation < 0) rotation -= Math.floor(rotation / 4) * 4
  rotation %= 4
  if (rotation === 1) {
    const value = box.height / 2 + box.top
    transformations.unshift(`rotate(90 ${value} ${value})`)
  } else if (rotation === 2) {
    transformations.unshift(`rotate(180 ${box.width / 2 + box.left} ${box.height / 2 + box.top})`)
  } else if (rotation === 3) {
    const value = box.width / 2 + box.left
    transformations.unshift(`rotate(-90 ${value} ${value})`)
  }

  if (rotation % 2 === 1) {
    if (box.left !== box.top) {
      const value = box.left
      box.left = box.top
      box.top = value
    }
    if (box.width !== box.height) {
      const value = box.width
      box.width = box.height
      box.height = value
    }
  }

  if (transformations.length > 0) {
    body = `<g transform="${transformations.join(' ')}">${body}</g>`
  }
  return { body, box }
}

/**
 * Builds SVG attributes and body for a local icon. The body comes only from the curated
 * bundle and is never fetched or generated from user input.
 * 为本地图标生成 SVG 属性与主体。主体只来自精选包，绝不从网络或用户输入生成。
 */
export function renderYdIcon(
  name: string,
  options: RenderYdIconOptions = {},
): RenderedYdIcon | null {
  const icon = getYdIcon(name)
  if (!icon) return null
  const size = typeof options.size === 'number' ? `${options.size}px` : (options.size ?? '1em')
  const { body, box } = applyTransforms(icon)
  /*
   * The curated bodies omit Lucide's repeated stroke defaults; applying them once on the root
   * keeps rendering identical, and explicit element attributes in a body still override them.
   * 精选主体已省略 Lucide 重复的描边默认值；在根节点统一应用可保持渲染一致，
   * 主体内的元素级显式属性仍会覆盖根节点默认值。
   */
  const attributes: Record<string, string | number | undefined> = {
    width: size,
    height: size,
    viewBox: `${box.left} ${box.top} ${box.width} ${box.height}`,
    xmlns: 'http://www.w3.org/2000/svg',
    focusable: 'false',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': options.strokeWidth ?? 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    ...(options.color ? { color: options.color } : {}),
    ...(options.className ? { class: options.className } : {}),
    ...(options.decorative
      ? { 'aria-hidden': 'true' }
      : options.title
        ? { role: 'img', 'aria-label': options.title }
        : { 'aria-hidden': 'true' }),
  }
  return {
    name: normalizeYdIconName(name),
    body,
    attributes,
  }
}

/** Simple local search used by documentation and icon pickers. */
export function searchYdIcons(query: string, limit = 50): string[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return ydIconNames.slice(0, limit)
  return ydIconNames.filter((name) => name.includes(needle)).slice(0, limit)
}
