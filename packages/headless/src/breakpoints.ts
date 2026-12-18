/*
 * Runtime breakpoint helpers. Values mirror the documented tokens for scripting only.
 * 运行时断点辅助函数。数值仅用于脚本判断，与文档化 Token 保持一致。
 */
export const YD_BREAKPOINTS = {
  xs: 480,
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1440,
  '3xl': 1920,
  '4xl': 2560,
} as const

export type YdBreakpoint = keyof typeof YD_BREAKPOINTS

const ORDERED = Object.entries(YD_BREAKPOINTS) as Array<[YdBreakpoint, number]>

export function getBreakpointName(width: number): YdBreakpoint {
  let name: YdBreakpoint = 'xs'
  for (const [key, value] of ORDERED) {
    if (width >= value) name = key
  }
  return name
}

export interface MediaQueryHandle {
  readonly matches: boolean
  subscribe: (listener: (matches: boolean) => void) => () => void
  destroy: () => void
}

/** Small media-query subscription that degrades to false during SSR. */
export function createMediaQuery(query: string): MediaQueryHandle {
  const media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query)
      : null
  const listeners = new Set<(matches: boolean) => void>()
  const onChange = (event: MediaQueryListEvent): void => {
    for (const listener of listeners) listener(event.matches)
  }
  media?.addEventListener?.('change', onChange)
  return {
    get matches() {
      return media?.matches ?? false
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy() {
      media?.removeEventListener?.('change', onChange)
      listeners.clear()
    },
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

export function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false
}