/*
 * Focus, scroll locking and dismissal for modal surfaces.
 * 模态界面的焦点、滚动锁定与关闭行为。
 */
import { createFocusTrap, lockBodyScroll } from '@yd-uikit/headless'
import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue'

export interface UseOverlayOptions {
  open: Ref<boolean>
  containerRef: Ref<HTMLElement | null>
  initialFocus?: Ref<HTMLElement | null>
  onClose: () => void
  closeOnEscape?: boolean
  lockScroll?: boolean
}

export function useOverlay(options: UseOverlayOptions): void {
  let releaseTrap: (() => void) | null = null
  let releaseScroll: (() => void) | null = null
  let activation = 0

  function activate(): void {
    if (typeof document === 'undefined') return
    const current = ++activation
    if (options.lockScroll !== false) releaseScroll = lockBodyScroll()
    void nextTick(() => {
      if (current !== activation || !options.containerRef.value) return
      releaseTrap = createFocusTrap(options.containerRef.value, {
        initialFocus: options.initialFocus?.value ?? null,
        onEscape: options.closeOnEscape === false ? undefined : options.onClose,
      })
    })
  }

  function deactivate(): void {
    activation += 1
    releaseTrap?.()
    releaseTrap = null
    releaseScroll?.()
    releaseScroll = null
  }

  watch(
    options.open,
    (open) => {
      if (open) activate()
      else deactivate()
    },
    { immediate: true },
  )

  onBeforeUnmount(deactivate)
}