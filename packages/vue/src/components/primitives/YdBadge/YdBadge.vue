<script setup lang="ts">
/*
 * Count, dot or status badge. When a default slot exists it anchors to the wrapped content.
 * 计数、圆点或状态角标。存在默认插槽时附着在被包裹内容上。
 */
import { computed, useSlots } from 'vue'
import type { YdTone } from '../../../types'

const props = withDefaults(
  defineProps<{
    count?: number
    max?: number
    dot?: boolean
    showZero?: boolean
    tone?: YdTone
    variant?: 'solid' | 'soft'
    label?: string
    ariaLabel?: string
  }>(),
  {
    count: undefined,
    max: 99,
    dot: false,
    showZero: false,
    tone: 'danger',
    variant: 'solid',
    label: '',
    ariaLabel: undefined,
  },
)

const slots = useSlots()
// A default slot is an anchor only when there is badge data; otherwise it is badge content.
// 默认插槽在存在角标数据时作为锚点，否则作为角标内容。
const hasAnchor = computed(
  () =>
    Boolean(slots.default) &&
    (props.dot || props.label !== '' || props.count !== undefined),
)
const hasContent = computed(() => Boolean(slots.default) && !hasAnchor.value)
const displayCount = computed(() => {
  if (props.count === undefined) return ''
  return props.count > props.max ? `${props.max}+` : String(props.count)
})
const visible = computed(() => {
  if (hasContent.value) return true
  if (props.dot) return true
  if (props.label) return true
  if (props.count === undefined) return false
  return props.count > 0 || props.showZero
})
const accessibleLabel = computed(() => {
  if (props.ariaLabel) return props.ariaLabel
  if (props.label) return props.label
  if (props.dot) return ''
  return displayCount.value
})
</script>

<template>
  <span v-if="hasAnchor" class="yd-badge-anchor">
    <slot />
    <span
      v-if="visible"
      class="yd-badge"
      :data-tone="tone"
      :data-variant="variant"
      :data-dot="dot ? 'true' : undefined"
      :aria-label="accessibleLabel || undefined"
      :role="accessibleLabel ? 'status' : undefined"
    >
      <template v-if="!dot">{{ label || displayCount }}</template>
    </span>
  </span>
  <span
    v-else-if="visible"
    class="yd-badge"
    :data-tone="tone"
    :data-variant="variant"
    :data-dot="dot ? 'true' : undefined"
    :aria-label="accessibleLabel || undefined"
    :role="accessibleLabel ? 'status' : undefined"
  >
    <template v-if="!dot">
      <slot>{{ label || displayCount }}</slot>
    </template>
  </span>
</template>