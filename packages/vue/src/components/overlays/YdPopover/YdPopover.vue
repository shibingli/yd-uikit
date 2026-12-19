<script setup lang="ts">
/*
 * Anchored popover/dropdown surface with controlled or uncontrolled open state.
 * 支持受控或非受控开关状态的锚定浮层/下拉面板。
 */
import { computed, nextTick, useId, watch } from 'vue'
import { getFocusableElements, isTypingTarget, type YdPlacement } from '@yd-uikit/headless'
import { useFloating } from '../../../composables/useFloating'
import { useYdConfig, useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    placement?: YdPlacement
    matchWidth?: boolean
    disabled?: boolean
    closable?: boolean
    ariaLabel?: string
    panelClass?: string
  }>(),
  {
    title: '',
    placement: 'bottom-start',
    matchWidth: false,
    disabled: false,
    closable: false,
    ariaLabel: undefined,
    panelClass: undefined,
  },
)

const open = defineModel<boolean>('open', { default: false })
const { t } = useYdI18n()
const config = useYdConfig()
const autoId = useId()
const titleId = `yd-popover-title-${autoId}`
const floating = useFloating({
  placement: props.placement,
  matchWidth: props.matchWidth,
  onEscape: closeWithFocus,
})
const anchorRef = floating.anchorRef
const floatingRef = floating.floatingRef

const isOpen = computed({
  get: () => open.value,
  set: (value: boolean) => {
    open.value = value
  },
})

watch(
  () => open.value,
  (value) => {
    if (value) floating.show()
    else floating.hide()
  },
  { immediate: true },
)

watch(
  () => floating.open.value,
  (value) => {
    if (open.value !== value) open.value = value
  },
)

function toggle(): void {
  if (props.disabled) return
  open.value = !open.value
}

function focusTrigger(): void {
  const trigger = anchorRef.value?.querySelector<HTMLElement>('button, a, [tabindex]')
  ;(trigger ?? anchorRef.value)?.focus({ preventScroll: true })
}

function close(): void {
  open.value = false
}

function closeWithFocus(): void {
  close()
  focusTrigger()
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
    event.preventDefault()
    open.value = true
  }
}

function onPanelKeydown(event: KeyboardEvent): void {
  if (
    event.key !== 'ArrowDown' &&
    event.key !== 'ArrowUp' &&
    event.key !== 'Home' &&
    event.key !== 'End'
  ) {
    return
  }
  // Leave caret navigation inside text fields untouched.
  // 不干扰文本输入框内的光标移动。
  if (isTypingTarget(event.target)) return
  const panel = floatingRef.value
  if (!panel) return
  const items = Array.from(
    panel.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled]):not([aria-disabled="true"]), ' +
        '[role="menuitemradio"]:not([disabled]):not([aria-disabled="true"]), ' +
        '[role="menuitemcheckbox"]:not([disabled]):not([aria-disabled="true"])',
    ),
  )
  if (items.length === 0) return
  event.preventDefault()
  const active = document.activeElement
  const currentIndex = items.findIndex((item) => item === active || item.contains(active))
  let nextIndex: number
  if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = items.length - 1
  else if (currentIndex < 0) nextIndex = event.key === 'ArrowDown' ? 0 : items.length - 1
  else {
    nextIndex =
      (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
  }
  items[nextIndex]?.focus()
}

// Move focus into the panel once it opens so keyboard users land on the first action.
// 面板打开后将焦点移入，让键盘用户直接落到第一个操作上。
watch(
  () => open.value,
  (value) => {
    if (!value) return
    void nextTick(() => {
      const panel = floatingRef.value
      if (!panel) return
      const first = getFocusableElements(panel)[0]
      ;(first ?? panel).focus({ preventScroll: true })
    })
  },
  { flush: 'post' },
)

const triggerAttrs = computed(() => ({
  'aria-expanded': open.value,
  'aria-haspopup': 'dialog' as const,
  'aria-controls': open.value ? titleId : undefined,
  onClick: toggle,
  onKeydown: onTriggerKeydown,
}))

const teleportTarget = computed(() => {
  const target = config.teleportTo.value
  if (!target) return 'body'
  return target
})
</script>

<template>
  <span ref="anchorRef" class="inline-flex">
    <slot
      name="trigger"
      :open="isOpen"
      :toggle="toggle"
      :close="close"
      :attrs="triggerAttrs"
    />
  </span>
  <Teleport :to="teleportTarget">
    <div
      v-if="open"
      :id="titleId"
      ref="floatingRef"
      class="yd-popover"
      :class="panelClass"
      role="dialog"
      tabindex="-1"
      :aria-label="title || ariaLabel || t('popover.label')"
      @keydown="onPanelKeydown"
    >
      <header
        v-if="title || closable"
        class="mb-1 flex items-center justify-between gap-2 border-b border-border px-1.5 pb-1.5"
      >
        <span class="text-xs font-semibold text-foreground">{{ title }}</span>
        <button
          v-if="closable"
          type="button"
          class="rounded-sm p-0.5 text-subtle"
          :aria-label="t('popover.close')"
          @click="closeWithFocus"
        >
          <YdIcon name="x" :size="14" decorative />
        </button>
      </header>
      <slot :close="close" />
    </div>
  </Teleport>
</template>