<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Accessible loading indicator with a token-driven size.
 * 使用 Token 尺寸的无障碍加载指示器。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    size?: number | string
    label?: string
    decorative?: boolean
  }>(),
  {
    size: 16,
    label: '',
    decorative: false,
  },
)

const style = computed(() => {
  const size = typeof props.size === 'number' ? `${props.size}px` : props.size
  return { width: size, height: size, borderWidth: `${Math.max(1.5, Number.parseInt(size) / 8 || 2)}px` }
})
</script>

<template>
  <span
    class="yd-spinner"
    v-yd-style="style"
    :role="decorative ? undefined : 'status'"
    :aria-label="decorative ? undefined : label || undefined"
    :aria-hidden="decorative ? 'true' : undefined"
    data-testid="yd-spinner"
  >
    <span v-if="label && !decorative" class="sr-only">{{ label }}</span>
  </span>
</template>