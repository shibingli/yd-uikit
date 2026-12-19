/*
 * Floating surface state and positioning for selects, menus, tooltips and popovers.
 * 供选择器、菜单、提示与浮层共用的浮层状态与定位。
 */
import {
  autoUpdate,
  computePosition,
  createOverlayEscapeGuard,
  elementRect,
  viewportSize,
  type OverlayEscapeGuard,
  type PositionResult,
  type YdPlacement,
} from '@yd-uikit/headless'
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'

export interface UseFloatingOptions {
  placement?: YdPlacement
  offset?: number
  padding?: number
  matchWidth?: boolean
  closeOnOutside?: boolean
  closeOnEscape?: boolean
  onOutside?: () => void
  /** Custom Escape handling; defaults to hiding the panel and focusing the anchor. */
  onEscape?: () => void
}

export interface UseFloatingReturn {
  anchorRef: Ref<HTMLElement | null>
  floatingRef: Ref<HTMLElement | null>
  open: Ref<boolean>
  position: Ref<PositionResult | null>
  show: () => void
  hide: () => void
  toggle: () => void
  update: () => void
}

export function useFloating(options: UseFloatingOptions = {}): UseFloatingReturn {
  const anchorRef = ref<HTMLElement | null>(null)
  const floatingRef = ref<HTMLElement | null>(null)
  const open = ref(false)
  const position = ref<PositionResult | null>(null)
  let stopAutoUpdate: (() => void) | null = null
  let globalListenersBound = false
  // Each open panel owns one Escape layer so stacked overlays close one at a time.
  // 每个打开的面板持有一个 Escape 层，确保叠放浮层逐层关闭。
  let escapeGuard: OverlayEscapeGuard | null = null

  function update(): void {
    const anchor = anchorRef.value
    const floating = floatingRef.value
    if (!anchor || !floating) return
    const rect = elementRect(anchor)
    const floatingRect = floating.getBoundingClientRect()
    const result = computePosition(rect, floatingRect, viewportSize(), {
      placement: options.placement ?? 'bottom-start',
      offset: options.offset ?? 6,
      padding: options.padding ?? 8,
      flip: true,
      shift: true,
      arrow: true,
    })
    position.value = result
    if (options.matchWidth) {
      floating.style.width = `${Math.max(rect.width, 120)}px`
    }
    floating.style.left = `${Math.round(result.x)}px`
    floating.style.top = `${Math.round(result.y)}px`
    floating.dataset.placement = result.placement
  }

  function bindListeners(): void {
    stopAutoUpdate = autoUpdate(anchorRef.value, floatingRef.value, update)
  }

  function unbindListeners(): void {
    stopAutoUpdate?.()
    stopAutoUpdate = null
  }

  function show(): void {
    if (open.value) return
    escapeGuard?.release()
    escapeGuard = createOverlayEscapeGuard()
    open.value = true
    bindGlobalListeners()
    void nextTick(() => {
      update()
      bindListeners()
    })
  }

  function hide(): void {
    if (!open.value) {
      escapeGuard?.release()
      escapeGuard = null
      return
    }
    open.value = false
    escapeGuard?.release()
    escapeGuard = null
    unbindListeners()
    unbindGlobalListeners()
  }

  function toggle(): void {
    if (open.value) hide()
    else show()
  }

  function onPointerDown(event: PointerEvent): void {
    const target = event.target
    if (!(target instanceof Node)) return
    if (anchorRef.value?.contains(target) || floatingRef.value?.contains(target)) return
    options.onOutside?.()
    if (options.closeOnOutside !== false) hide()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || options.closeOnEscape === false || !open.value) return
    // A dialog or newer panel above this surface owns Escape instead.
    // 位于其上的对话框或更新的面板优先处理 Escape。
    if (escapeGuard && !escapeGuard.isTopmost()) return
    event.stopPropagation()
    if (options.onEscape) options.onEscape()
    else anchorRef.value?.focus()
    hide()
  }

  function bindGlobalListeners(): void {
    if (globalListenersBound || typeof document === 'undefined') return
    globalListenersBound = true
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
  }

  function unbindGlobalListeners(): void {
    if (!globalListenersBound || typeof document === 'undefined') return
    globalListenersBound = false
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeydown, true)
  }

  watch(open, (value) => {
    if (!value) {
      unbindListeners()
      unbindGlobalListeners()
    }
  })

  onBeforeUnmount(() => {
    escapeGuard?.release()
    escapeGuard = null
    unbindListeners()
    unbindGlobalListeners()
  })

  return { anchorRef, floatingRef, open, position, show, hide, toggle, update }
}