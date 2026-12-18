<script setup lang="ts">
/*
 * Anchored popover/dropdown surface with controlled or uncontrolled open state.
 * 支持受控或非受控开关状态的锚定浮层/下拉面板。
 */
import { computed, useId, watch } from 'vue'
import type { YdPlacement } from '@yd-uikit/headless'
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
const floating = useFloating({ placement: props.placement, matchWidth: props.matchWidth })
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

function close(): void {
  open.value = false
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
    event.preventDefault()
    open.value = true
  }
}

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
      :aria-label="title || ariaLabel || t('popover.label')"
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
          @click="close"
        >
          <YdIcon name="x" :size="14" decorative />
        </button>
      </header>
      <slot :close="close" />
    </div>
  </Teleport>
</template>