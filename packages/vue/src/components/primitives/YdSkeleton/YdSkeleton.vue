<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Skeleton placeholder with one or more animated lines.
 * 一行或多行动画占位骨架。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    width?: string | number
    height?: string | number
    lines?: number
    circle?: boolean
  }>(),
  {
    width: '100%',
    height: 12,
    lines: 1,
    circle: false,
  },
)

const toSize = (value: string | number): string =>
  typeof value === 'number' ? `${value}px` : value
const style = computed(() => ({
  width: props.circle ? toSize(props.height) : toSize(props.width),
  height: toSize(props.height),
  borderRadius: props.circle ? '50%' : undefined,
}))
</script>

<template>
  <div :class="lines > 1 ? 'flex flex-col gap-2' : undefined" aria-hidden="true">
    <span
      v-for="line in lines"
      :key="line"
      class="yd-skeleton"
      v-yd-style="line === lines && lines > 1 ? { ...style, width: '65%' } : style"
    />
  </div>
</template>