<script setup lang="ts">
/*
 * Avatar with image error fallback to initials or a person icon.
 * 头像，图像加载失败时回退到首字母或用户图标。
 */
import { computed, ref, watch } from 'vue'
import YdIcon from '../YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    src?: string
    alt?: string
    name?: string
    size?: 'sm' | 'md' | 'lg'
    icon?: string
  }>(),
  {
    src: undefined,
    alt: '',
    name: '',
    size: 'md',
    icon: 'user',
  },
)

const failed = ref(false)
watch(
  () => props.src,
  () => {
    failed.value = false
  },
)
const initials = computed(() => {
  const text = props.name.trim()
  if (!text) return ''
  const parts = text.split(/\s+/)
  if (parts.length > 1) return `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase()
  return text.slice(0, 2).toUpperCase()
})
const accessibleLabel = computed(() => props.alt || props.name || undefined)
</script>

<template>
  <span class="yd-avatar" :data-size="size" :role="accessibleLabel ? 'img' : undefined" :aria-label="accessibleLabel">
    <img v-if="src && !failed" :src="src" :alt="alt" loading="lazy" decoding="async" @error="failed = true" />
    <template v-else-if="initials">{{ initials }}</template>
    <YdIcon v-else :name="icon" :size="size === 'lg' ? 22 : size === 'sm' ? 14 : 18" decorative />
  </span>
</template>