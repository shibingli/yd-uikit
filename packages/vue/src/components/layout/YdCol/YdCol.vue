<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Responsive grid column. Span values are 1–24; breakpoint props override the base span.
 * 响应式网格列，跨度为 1–24；断点属性覆盖基础跨度。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    span?: number
    xs?: number
    sm?: number
    md?: number
    lg?: number
    xl?: number
    xxl?: number
    offset?: number
    as?: string
  }>(),
  {
    span: 24,
    xs: undefined,
    sm: undefined,
    md: undefined,
    lg: undefined,
    xl: undefined,
    xxl: undefined,
    offset: 0,
    as: 'div',
  },
)

function clampSpan(value: number | undefined, fallback?: number): string | undefined {
  if (value === undefined) return fallback === undefined ? undefined : String(fallback)
  return String(Math.min(24, Math.max(1, Math.round(value))))
}

const style = computed(() => {
  const values: Record<string, string | undefined> = {
    '--yd-col-span': clampSpan(props.span, 24),
  }
  const breakpoints: Array<[string, number | undefined]> = [
    ['xs', props.xs],
    ['sm', props.sm],
    ['md', props.md],
    ['lg', props.lg],
    ['xl', props.xl],
    ['2xl', props.xxl],
  ]
  for (const [name, value] of breakpoints) {
    if (value !== undefined) values[`--yd-col-${name}`] = clampSpan(value)
  }
  if (props.offset > 0) {
    values['--yd-col-offset'] = String(Math.min(23, Math.max(0, Math.round(props.offset))))
  }
  return values
})
</script>

<template>
  <component
    :is="as"
    class="yd-col"
    :data-offset="offset > 0 ? 'true' : undefined"
    v-yd-style="style"
  >
    <slot />
  </component>
</template>