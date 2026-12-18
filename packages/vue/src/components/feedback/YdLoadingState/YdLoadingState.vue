<script setup lang="ts">
/*
 * Loading state with a status message and optional skeleton block.
 * 带状态消息与可选骨架块的加载状态。
 */
import { useYdI18n } from '../../../config'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'
import YdSkeleton from '../../primitives/YdSkeleton/YdSkeleton.vue'

withDefaults(
  defineProps<{
    label?: string
    description?: string
    skeleton?: boolean
    rows?: number
  }>(),
  {
    label: '',
    description: '',
    skeleton: false,
    rows: 3,
  },
)

const { t } = useYdI18n()
</script>

<template>
  <div class="flex flex-col items-center gap-3 py-8" role="status" aria-live="polite">
    <YdSpinner :size="20" />
    <p class="text-sm text-muted">{{ label || t('common.loading') }}</p>
    <p v-if="description" class="text-xs text-subtle">{{ description }}</p>
    <div v-if="skeleton" class="mt-2 w-full max-w-lg">
      <YdSkeleton :lines="rows" :height="10" />
    </div>
  </div>
</template>