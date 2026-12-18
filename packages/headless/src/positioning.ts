/*
 * Collision-aware fixed positioning for popovers, menus, tooltips and selects.
 * No third-party floating library is required, keeping the runtime small and offline.
 * 用于浮层、菜单、提示与选择器的碰撞感知固定定位。
 * 不依赖第三方浮层库，保持运行时精简且可离线。
 */

export type YdPlacement =
  | 'top'
  | 'top-start'
  | 'top-end'
  | 'bottom'
  | 'bottom-start'
  | 'bottom-end'
  | 'left'
  | 'left-start'
  | 'left-end'
  | 'right'
  | 'right-start'
  | 'right-end'

export interface AnchorRect {
  x: number
  y: number
  width: number
  height: number
}

export interface FloatingSize {
  width: number
  height: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface PositionOptions {
  placement?: YdPlacement
  /** Gap between anchor and floating element in pixels. | 锚点与浮层间距（像素）。 */
  offset?: number
  /** Minimum distance from the viewport edge. | 距视口边缘的最小距离。 */
  padding?: number
  /** Flip to the opposite side when the preferred side overflows. | 首选方向溢出时翻转到对侧。 */
  flip?: boolean
  /** Shift along the cross axis to stay inside the viewport. | 沿交叉轴平移以留在视口内。 */
  shift?: boolean
  arrow?: boolean
}

export interface PositionResult {
  x: number
  y: number
  placement: YdPlacement
  arrow: { x: number; y: number } | null
  overflow: { top: number; right: number; bottom: number; left: number }
}

const OPPOSITE: Record<string, YdPlacement> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

function splitPlacement(placement: YdPlacement): {
  side: 'top' | 'bottom' | 'left' | 'right'
  align: 'start' | 'end' | 'center'
} {
  const [side, align] = placement.split('-') as [
    'top' | 'bottom' | 'left' | 'right',
    'start' | 'end' | undefined,
  ]
  return { side, align: align ?? 'center' }
}

function coords(
  anchor: AnchorRect,
  floating: FloatingSize,
  placement: YdPlacement,
  offset: number,
): { x: number; y: number } {
  const { side, align } = splitPlacement(placement)
  if (side === 'top' || side === 'bottom') {
    const y = side === 'top' ? anchor.y - floating.height - offset : anchor.y + anchor.height + offset
    const x =
      align === 'start'
        ? anchor.x
        : align === 'end'
          ? anchor.x + anchor.width - floating.width
          : anchor.x + anchor.width / 2 - floating.width / 2
    return { x, y }
  }
  const x = side === 'left' ? anchor.x - floating.width - offset : anchor.x + anchor.width + offset
  const y =
    align === 'start'
      ? anchor.y
      : align === 'end'
        ? anchor.y + anchor.height - floating.height
        : anchor.y + anchor.height / 2 - floating.height / 2
  return { x, y }
}

function overflowFor(
  coordsValue: { x: number; y: number },
  floating: FloatingSize,
  viewport: ViewportSize,
  padding: number,
): PositionResult['overflow'] {
  return {
    top: padding - coordsValue.y,
    left: padding - coordsValue.x,
    bottom: coordsValue.y + floating.height - (viewport.height - padding),
    right: coordsValue.x + floating.width - (viewport.width - padding),
  }
}

/**
 * Computes viewport-safe coordinates for a fixed-position floating element.
 * 为固定定位浮层计算视口安全坐标。
 */
export function computePosition(
  anchor: AnchorRect,
  floating: FloatingSize,
  viewport: ViewportSize,
  options: PositionOptions = {},
): PositionResult {
  const {
    placement = 'bottom-start',
    offset = 6,
    padding = 8,
    flip = true,
    shift = true,
    arrow = true,
  } = options
  let resolved: YdPlacement = placement
  let position = coords(anchor, floating, resolved, offset)

  if (flip) {
    const overflow = overflowFor(position, floating, viewport, padding)
    const { side } = splitPlacement(resolved)
    const primaryOverflow =
      side === 'top'
        ? overflow.top
        : side === 'bottom'
          ? overflow.bottom
          : side === 'left'
            ? overflow.left
            : overflow.right
    if (primaryOverflow > 0) {
      const oppositeSide = OPPOSITE[side] as 'top' | 'bottom' | 'left' | 'right'
      const align = splitPlacement(resolved).align
      const flipped = (align === 'center'
        ? oppositeSide
        : `${oppositeSide}-${align}`) as YdPlacement
      const flippedPosition = coords(anchor, floating, flipped, offset)
      const flippedOverflow = overflowFor(flippedPosition, floating, viewport, padding)
      const flippedPrimary =
        oppositeSide === 'top'
          ? flippedOverflow.top
          : oppositeSide === 'bottom'
            ? flippedOverflow.bottom
            : oppositeSide === 'left'
              ? flippedOverflow.left
              : flippedOverflow.right
      if (flippedPrimary <= primaryOverflow) {
        resolved = flipped
        position = flippedPosition
      }
    }
  }

  if (shift) {
    const overflow = overflowFor(position, floating, viewport, padding)
    const { side } = splitPlacement(resolved)
    if (side === 'top' || side === 'bottom') {
      if (overflow.left > 0) position.x += overflow.left
      else if (overflow.right > 0) position.x -= overflow.right
      if (overflow.left > 0 && overflow.right > 0) {
        position.x = padding
      }
    } else {
      if (overflow.top > 0) position.y += overflow.top
      else if (overflow.bottom > 0) position.y -= overflow.bottom
    }
  }

  const finalOverflow = overflowFor(position, floating, viewport, padding)
  let arrowPoint: { x: number; y: number } | null = null
  if (arrow) {
    const { side } = splitPlacement(resolved)
    if (side === 'top' || side === 'bottom') {
      arrowPoint = {
        x: Math.min(
          floating.width - 12,
          Math.max(12, anchor.x + anchor.width / 2 - position.x),
        ),
        y: side === 'top' ? floating.height : 0,
      }
    } else {
      arrowPoint = {
        x: side === 'left' ? floating.width : 0,
        y: Math.min(
          floating.height - 12,
          Math.max(12, anchor.y + anchor.height / 2 - position.y),
        ),
      }
    }
  }

  return {
    x: position.x,
    y: position.y,
    placement: resolved,
    arrow: arrowPoint,
    overflow: finalOverflow,
  }
}

export function elementRect(element: Element): AnchorRect {
  const rect = element.getBoundingClientRect()
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

export function viewportSize(): ViewportSize {
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  }
}

/**
 * Observes the anchor, floating element and viewport; calls update on every relevant change.
 * 观察锚点、浮层与视口，在相关变化时触发更新。
 */
export function autoUpdate(
  anchor: Element | null,
  floating: Element | null,
  update: () => void,
): () => void {
  if (!anchor || !floating) return () => undefined
  const observer = new ResizeObserver(update)
  observer.observe(anchor)
  observer.observe(floating)
  window.addEventListener('resize', update)
  window.addEventListener('scroll', update, true)
  const visualViewport = window.visualViewport
  visualViewport?.addEventListener('resize', update)
  visualViewport?.addEventListener('scroll', update)
  document.addEventListener('transitionend', update, true)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', update)
    window.removeEventListener('scroll', update, true)
    visualViewport?.removeEventListener('resize', update)
    visualViewport?.removeEventListener('scroll', update)
    document.removeEventListener('transitionend', update, true)
  }
}