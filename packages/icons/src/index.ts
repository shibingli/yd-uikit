/*
 * Offline Iconify core. All icon data is bundled at build time; there is no network code path.
 * 离线 Iconify 核心。所有图标数据在构建期内联，不存在任何网络代码路径。
 */
import { getIconData, iconToSVG, type IconifyIcon } from '@iconify/utils'
import lucideSubset from './collections/lucide-subset.json' with { type: 'json' }

type IconifyCollection = Parameters<typeof getIconData>[0]

/** Curated local collection. | 精选本地图标集合。 */
export const ydIconCollection = lucideSubset as unknown as IconifyCollection

export type YdIconName =
  | keyof typeof lucideSubset.icons
  | keyof typeof lucideSubset.aliases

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
  const aliases = lucideSubset.aliases as Record<string, { parent: string }> | undefined
  return canonicalNames.has(normalized) || Boolean(aliases?.[normalized])
}

/** Resolves an icon or alias to Iconify data, or null when it is not bundled. */
export function getYdIcon(name: string): IconifyIcon | null {
  const normalized = normalizeYdIconName(name)
  if (!hasYdIcon(normalized)) return null
  return getIconData(ydIconCollection, normalized) ?? null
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
  const size =
    typeof options.size === 'number' ? `${options.size}px` : (options.size ?? '1em')
  const built = iconToSVG(icon, { height: size, width: size })
  const attributes: Record<string, string | number | undefined> = {
    ...built.attributes,
    xmlns: 'http://www.w3.org/2000/svg',
    focusable: 'false',
    ...(options.color ? { color: options.color } : {}),
    ...(options.className ? { class: options.className } : {}),
    ...(options.decorative
      ? { 'aria-hidden': 'true' }
      : options.title
        ? { role: 'img', 'aria-label': options.title }
        : { 'aria-hidden': 'true' }),
  }
  let body = built.body
  if (options.strokeWidth !== undefined) {
    body = body.replaceAll('stroke-width="2"', `stroke-width="${options.strokeWidth}"`)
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

export type { IconifyIcon }