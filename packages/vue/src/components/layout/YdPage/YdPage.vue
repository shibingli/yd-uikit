<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Centered page container with consistent maximum width and spacing.
 * 居中的页面容器，提供一致的最大宽度与间距。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    maxWidth?: 'md' | 'lg' | 'xl' | 'full' | string
    padding?: 'none' | 'sm' | 'md' | 'lg'
    gap?: 'none' | 'sm' | 'md' | 'lg'
  }>(),
  {
    maxWidth: 'full',
    padding: 'md',
    gap: 'md',
  },
)

const maxWidth = computed(() => {
  const map: Record<string, string> = {
    md: '56rem',
    lg: '72rem',
    xl: '90rem',
    full: '100%',
  }
  return map[props.maxWidth] ?? props.maxWidth
})
const padding = computed(() => {
  const map = { none: '0', sm: '0.75rem', md: '1.25rem', lg: '2rem' }
  return map[props.padding]
})
const gap = computed(() => {
  const map = { none: '0', sm: '0.75rem', md: '1rem', lg: '1.5rem' }
  return map[props.gap]
})
</script>

<template>
  <div class="yd-page flex w-full flex-col" v-yd-style="{ maxWidth, padding, gap }">
    <slot name="header" />
    <slot />
    <slot name="footer" />
  </div>
</template>