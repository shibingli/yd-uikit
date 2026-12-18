<script setup lang="ts">
/*
 * Surface card with optional header and footer slots.
 * 可选页眉与页脚插槽的表面卡片。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    title?: string
    description?: string
    padding?: 'none' | 'sm' | 'md' | 'lg'
    hoverable?: boolean
    as?: string
  }>(),
  {
    title: '',
    description: '',
    padding: 'md',
    hoverable: false,
    as: 'section',
  },
)

const paddingClass = computed(() => {
  if (props.padding === 'none') return ''
  if (props.padding === 'sm') return 'p-3'
  if (props.padding === 'lg') return 'p-5'
  return 'p-4'
})
</script>

<template>
  <component
    :is="as"
    class="yd-card min-w-0 transition-shadow"
    :class="hoverable ? 'hover:shadow-raised' : undefined"
  >
    <header
      v-if="title || description || $slots.header"
      class="flex items-start justify-between gap-3 border-b border-border px-4 py-3"
    >
      <slot name="header">
        <div class="min-w-0">
          <h3 v-if="title" class="text-sm font-semibold text-foreground">{{ title }}</h3>
          <p v-if="description" class="mt-0.5 text-xs text-muted">{{ description }}</p>
        </div>
      </slot>
    </header>
    <div :class="paddingClass">
      <slot />
    </div>
    <footer v-if="$slots.footer" class="border-t border-border px-4 py-3">
      <slot name="footer" />
    </footer>
  </component>
</template>