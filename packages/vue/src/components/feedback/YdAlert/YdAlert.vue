<script setup lang="ts">
/*
 * Inline alert with semantic tone, icon and optional dismissal.
 * 带语义色调、图标与可选关闭的行内提示。
 */
import { computed } from 'vue'
import type { YdTone } from '../../../types'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    tone?: YdTone
    title?: string
    icon?: string
    dismissible?: boolean
    showIcon?: boolean
  }>(),
  {
    tone: 'info',
    title: '',
    icon: undefined,
    dismissible: false,
    showIcon: true,
  },
)

const emit = defineEmits<{ dismiss: [] }>()
const { t } = useYdI18n()
const icons: Record<string, string> = {
  info: 'info',
  success: 'circle-check',
  warning: 'triangle-exclamation-point',
  danger: 'circle-x',
  primary: 'info',
  neutral: 'info',
}
const resolvedIcon = computed(() => props.icon ?? icons[props.tone] ?? 'info')
const role = computed(() => (props.tone === 'danger' || props.tone === 'warning' ? 'alert' : 'status'))
</script>

<template>
  <div class="yd-alert" :data-tone="tone" :role="role">
    <YdIcon
      v-if="showIcon"
      :name="resolvedIcon"
      :size="16"
      decorative
      class="mt-0.5 shrink-0"
      :class="tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-info'"
    />
    <div class="min-w-0 flex-1">
      <p v-if="title" class="font-semibold">{{ title }}</p>
      <div :class="title ? 'mt-0.5 text-muted' : undefined">
        <slot />
      </div>
    </div>
    <button
      v-if="dismissible"
      type="button"
      class="rounded-sm p-0.5 text-subtle"
      :aria-label="t('common.dismiss')"
      @click="emit('dismiss')"
    >
      <YdIcon name="x" :size="14" decorative />
    </button>
  </div>
</template>