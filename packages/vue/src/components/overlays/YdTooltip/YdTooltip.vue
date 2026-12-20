<script setup lang="ts">
/*
 * Lightweight tooltip with hover/focus delays and accessible description wiring.
 * 带悬停/聚焦延迟与可访问描述关联的轻量提示。
 */
import { computed, onBeforeUnmount, ref, useId, useSlots, watch } from 'vue'
import type { YdPlacement } from '@yd-uikit/headless'
import { useYdConfig } from '../../../config'
import { useFloating } from '../../../composables/useFloating'

const props = withDefaults(
  defineProps<{
    content?: string
    placement?: YdPlacement
    showDelay?: number
    hideDelay?: number
    disabled?: boolean
  }>(),
  {
    content: '',
    placement: 'top',
    showDelay: 300,
    hideDelay: 80,
    disabled: false,
  },
)

const autoId = useId()
const slots = useSlots()
const config = useYdConfig()
const tooltipId = `yd-tooltip-${autoId}`
// Honour the provider teleport target instead of hardcoding body. | 遵循提供者配置的传送目标，而非硬编码 body。
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const visible = ref(false)
const floating = useFloating({ placement: props.placement, offset: 6, closeOnOutside: true })
const { floatingRef } = floating
let showTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null

const hasContent = computed(() => Boolean(props.content) || Boolean(slots.content))

function clearTimers(): void {
  if (showTimer) clearTimeout(showTimer)
  if (hideTimer) clearTimeout(hideTimer)
  showTimer = null
  hideTimer = null
}

function scheduleShow(): void {
  if (props.disabled || !hasContent.value) return
  clearTimers()
  showTimer = setTimeout(() => {
    visible.value = true
  }, props.showDelay)
}

function scheduleHide(): void {
  if (props.disabled) return
  clearTimers()
  hideTimer = setTimeout(() => {
    visible.value = false
  }, props.hideDelay)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    visible.value = false
    clearTimers()
  }
}

watch(visible, (open) => {
  if (open) floating.show()
  else floating.hide()
})

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) visible.value = false
  },
)

onBeforeUnmount(clearTimers)
</script>

<template>
  <span
    class="inline-flex"
    @pointerenter="scheduleShow"
    @pointerleave="scheduleHide"
    @focusin="scheduleShow"
    @focusout="scheduleHide"
    @keydown="onKeydown"
  >
    <slot :describedby="tooltipId" :open="visible" />
  </span>
  <Teleport :to="teleportTarget">
    <div
      v-if="visible"
      :id="tooltipId"
      ref="floatingRef"
      class="yd-popover max-w-xs p-1.5 text-xs"
      role="tooltip"
    >
      <slot name="content">{{ content }}</slot>
    </div>
  </Teleport>
</template>