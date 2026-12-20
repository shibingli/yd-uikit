/*
 * Offline Iconify icon for React. SVG body is curated local data.
 * React 离线 Iconify 图标。SVG 主体为精选本地数据。
 */
import { renderYdIcon } from '@yd-uikit/icons'
import { useMemo } from 'react'
import { cx } from '@yd-uikit/headless'

/**
 * React expects camelCase SVG presentation attributes; the shared renderer emits
 * standards-based kebab-case names for every framework.
 * React 要求 SVG 表示属性使用 camelCase；共享渲染器为所有框架输出标准 kebab-case。
 */
const REACT_SVG_ATTRIBUTES: Record<string, string> = {
  'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'fill-rule': 'fillRule',
  'clip-rule': 'clipRule',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-dashoffset': 'strokeDashoffset',
}

function toReactSvgAttributes(
  attributes: Record<string, string | number | undefined>,
): Record<string, string | number> {
  const result: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(attributes)) {
    // `class` is merged into className below; undefined values must not reach the DOM.
    // `class` 在下方合并到 className；undefined 值不得进入 DOM。
    if (key === 'class' || value === undefined) continue
    result[REACT_SVG_ATTRIBUTES[key] ?? key] = value
  }
  return result
}

export interface YdIconProps {
  name: string
  size?: number | string
  title?: string
  decorative?: boolean
  strokeWidth?: number
  color?: string
  className?: string
}

export function YdIcon({
  name,
  size = '1em',
  title,
  decorative = !title,
  strokeWidth,
  color,
  className,
}: YdIconProps) {
  const rendered = useMemo(
    () =>
      renderYdIcon(name, {
        size,
        title,
        decorative,
        strokeWidth,
        color,
        className: undefined,
      }),
    [name, size, title, decorative, strokeWidth, color],
  )
  if (!rendered) {
    return <span className={cx('yd-icon-missing', className)} aria-hidden="true" data-icon={name} />
  }
  return (
    <svg
      {...toReactSvgAttributes(rendered.attributes)}
      className={cx(String(rendered.attributes.class ?? ''), className)}
      dangerouslySetInnerHTML={{ __html: rendered.body }}
    />
  )
}