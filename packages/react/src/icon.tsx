/*
 * Offline Iconify icon for React. SVG body is curated local data.
 * React 离线 Iconify 图标。SVG 主体为精选本地数据。
 */
import { renderYdIcon } from '@yd-uikit/icons'
import { useMemo } from 'react'
import { cx } from '@yd-uikit/headless'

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
      {...rendered.attributes}
      className={cx(String(rendered.attributes.class ?? ''), className)}
      dangerouslySetInnerHTML={{ __html: rendered.body }}
    />
  )
}