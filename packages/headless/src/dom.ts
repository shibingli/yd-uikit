/*
 * DOM helpers shared by overlays, menus and focus-managed surfaces.
 * 由浮层、菜单和焦点管理界面共享的 DOM 辅助函数。
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/** Returns keyboard-reachable elements in DOM order, filtering hidden nodes. */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return nodes.filter((node) => {
    if (node.hasAttribute('disabled') || node.getAttribute('aria-hidden') === 'true') return false
    if (node.closest('[inert]')) return false
    const style = window.getComputedStyle(node)
    return style.display !== 'none' && style.visibility !== 'hidden'
  })
}

/** True for inputs where global single-key shortcuts must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return Boolean(target.closest('[contenteditable="true"]'))
}

export interface FocusTrapOptions {
  initialFocus?: HTMLElement | null
  returnFocus?: boolean
  onEscape?: () => void
}

/**
 * Traps Tab focus inside a container and restores the previous target on release.
 * 将 Tab 焦点限制在容器内，并在释放时恢复之前的焦点目标。
 */
export function createFocusTrap(container: HTMLElement, options: FocusTrapOptions = {}): () => void {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const initial = options.initialFocus ?? getFocusableElements(container)[0] ?? container
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && options.onEscape) {
      event.preventDefault()
      options.onEscape()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = getFocusableElements(container)
    if (focusable.length === 0) {
      event.preventDefault()
      container.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || !container.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }
  document.addEventListener('keydown', onKeydown, true)
  const focusFrame = requestAnimationFrame(() => {
    if (document.contains(initial)) initial.focus({ preventScroll: true })
  })
  return () => {
    cancelAnimationFrame(focusFrame)
    document.removeEventListener('keydown', onKeydown, true)
    if (options.returnFocus !== false && previous && document.contains(previous)) {
      previous.focus({ preventScroll: true })
    }
  }
}

let scrollLockCount = 0
let previousOverflow = ''
let previousPaddingRight = ''

/** Reference-counted body scroll lock that compensates for scrollbar width. */
export function lockBodyScroll(): () => void {
  if (scrollLockCount === 0 && typeof document !== 'undefined') {
    const body = document.body
    previousOverflow = body.style.overflow
    previousPaddingRight = body.style.paddingRight
    const gap = window.innerWidth - document.documentElement.clientWidth
    body.style.overflow = 'hidden'
    if (gap > 0) body.style.paddingRight = `${gap}px`
  }
  scrollLockCount += 1
  let released = false
  return () => {
    if (released) return
    released = true
    scrollLockCount = Math.max(0, scrollLockCount - 1)
    if (scrollLockCount === 0 && typeof document !== 'undefined') {
      document.body.style.overflow = previousOverflow
      document.body.style.paddingRight = previousPaddingRight
    }
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Throttles to one call per animation frame; the latest arguments win. */
export function rafThrottle<Args extends unknown[]>(
  fn: (...args: Args) => void,
): (...args: Args) => void {
  let queued = false
  let latest: Args | null = null
  return (...args: Args) => {
    latest = args
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      if (latest) fn(...latest)
    })
  }
}

/** Returns the nearest scrollable ancestor, or the viewport element. */
export function getScrollParent(element: HTMLElement | null): HTMLElement {
  let current = element?.parentElement ?? null
  while (current) {
    const style = window.getComputedStyle(current)
    const overflow = `${style.overflow}${style.overflowY}`
    if (/(auto|scroll|overlay)/.test(overflow) && current.scrollHeight > current.clientHeight) {
      return current
    }
    current = current.parentElement
  }
  return document.documentElement
}

export function nextFrame(fn: () => void): () => void {
  const handle = requestAnimationFrame(fn)
  return () => cancelAnimationFrame(handle)
}