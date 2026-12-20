<script setup lang="ts">
/*
 * Token-driven button with solid, soft, outline, ghost and link variants.
 * 使用 Token 的按钮，支持实心、柔和、描边、幽灵与链接变体。
 */
import { computed, useSlots } from 'vue'
import { useYdControlSize } from '../../../config'
import type { YdButtonVariant, YdSize, YdTone } from '../../../types'
import YdIcon from '../YdIcon/YdIcon.vue'
import YdSpinner from '../YdSpinner/YdSpinner.vue'

const props = withDefaults(
  defineProps<{
    variant?: YdButtonVariant
    tone?: YdTone
    size?: YdSize
    type?: 'button' | 'submit' | 'reset'
    icon?: string
    iconSize?: number
    iconOnly?: boolean
    loading?: boolean
    disabled?: boolean
    block?: boolean
    ariaLabel?: string
    title?: string
  }>(),
  {
    variant: 'solid',
    tone: 'primary',
    size: undefined,
    type: 'button',
    icon: undefined,
    iconSize: undefined,
    iconOnly: false,
    loading: false,
    disabled: false,
    block: false,
    ariaLabel: undefined,
    title: undefined,
  },
)

const emit = defineEmits<{ click: [event: MouseEvent] }>()
const slots = useSlots()
const hasText = computed(() => Boolean(slots.default))
const isIconOnly = computed(() => props.iconOnly || (!hasText.value && Boolean(props.icon)))
const resolvedSize = useYdControlSize(() => props.size)
const resolvedIconSize = computed(() => {
  if (props.iconSize !== undefined) return props.iconSize
  const size = resolvedSize.value
  if (size === 'xs' || size === 'sm') return 14
  if (size === 'lg' || size === 'xl') return 18
  return 16
})

function onClick(event: MouseEvent): void {
  if (props.disabled || props.loading) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  emit('click', event)
}
</script>

<template>
  <button
    :type="type"
    class="yd-btn"
    :data-variant="variant"
    :data-tone="tone"
    :data-size="resolvedSize"
    :data-icon-only="isIconOnly ? 'true' : undefined"
    :data-block="block ? 'true' : undefined"
    :data-loading="loading ? 'true' : undefined"
    :disabled="disabled"
    :aria-busy="loading ? 'true' : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-label="ariaLabel"
    :title="title"
    @click="onClick"
  >
    <YdSpinner v-if="loading" :size="resolvedIconSize" decorative />
    <YdIcon v-else-if="icon" :name="icon" :size="resolvedIconSize" decorative />
    <slot v-if="!isIconOnly" />
  </button>
</template>