<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Linear progress with determinate and indeterminate modes.
 * 支持确定与不确定模式的线性进度条。
 */
import { computed } from 'vue'
import type { YdTone } from '../../../types'
import { useYdI18n } from '../../../config'

const props = withDefaults(
  defineProps<{
    value?: number
    max?: number
    indeterminate?: boolean
    tone?: YdTone
    size?: 'sm' | 'md' | 'lg'
    label?: string
    showValue?: boolean
  }>(),
  {
    value: 0,
    max: 100,
    indeterminate: false,
    tone: 'primary',
    size: 'md',
    label: '',
    showValue: false,
  },
)

const { t } = useYdI18n()
const percent = computed(() => {
  if (props.max <= 0) return 0
  return Math.min(100, Math.max(0, (props.value / props.max) * 100))
})
const ariaLabel = computed(() => props.label || t('progress.label'))
</script>

<template>
  <div class="flex w-full flex-col gap-1">
    <div class="flex items-center justify-between gap-2 text-xs text-muted">
      <span v-if="label">{{ label }}</span>
      <span v-if="showValue" class="yd-numeric ml-auto">{{ Math.round(percent) }}%</span>
    </div>
    <div
      class="yd-progress"
      :data-size="size"
      :data-tone="tone"
      :data-indeterminate="indeterminate ? 'true' : undefined"
      role="progressbar"
      :aria-label="ariaLabel"
      :aria-valuemin="0"
      :aria-valuemax="max"
      :aria-valuenow="indeterminate ? undefined : value"
      :aria-valuetext="indeterminate ? t('progress.indeterminate') : `${Math.round(percent)}%`"
    >
      <div class="yd-progress-bar" v-yd-style="indeterminate ? undefined : { width: `${percent}%` }" />
    </div>
  </div>
</template>