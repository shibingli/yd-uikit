<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Accessible loading indicator with a token-driven size.
 * 使用 Token 尺寸的无障碍加载指示器。
 */
import { computed, inject } from 'vue'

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

// Inject the provider context directly; importing the full i18n/config module would
// pull every locale into a button-only bundle. Standalone use should pass `label`.
// 直接注入 Provider 上下文；导入完整 i18n/config 会把全部词表打进仅按钮的包。
// 独立使用时应传入 `label`。
const config = inject<{
  i18n: { t: (key: string) => string }
  locale: { value: string }
  revision: { value: number }
} | null>(Symbol.for('yd-uikit-config'), null)
const resolvedLabel = computed(() => {
  if (props.label) return props.label
  if (!config) return ''
  void config.locale.value
  void config.revision.value
  return config.i18n.t('common.loading')
})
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
    :aria-label="decorative || !resolvedLabel ? undefined : resolvedLabel"
    :aria-hidden="decorative ? 'true' : undefined"
    data-testid="yd-spinner"
  >
    <span v-if="!decorative && resolvedLabel" class="sr-only">{{ resolvedLabel }}</span>
  </span>
</template>