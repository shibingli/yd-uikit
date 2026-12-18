<script setup lang="ts">
/*
 * Actionable error state that never exposes stack traces or secrets.
 * 可操作的错误状态，不暴露堆栈或敏感信息。
 */
import { computed } from 'vue'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdButton from '../../primitives/YdButton/YdButton.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    description?: string
    code?: string
    requestId?: string
    retryable?: boolean
    retryLabel?: string
    compact?: boolean
  }>(),
  {
    title: '',
    description: '',
    code: '',
    requestId: '',
    retryable: true,
    retryLabel: '',
    compact: false,
  },
)

const emit = defineEmits<{ retry: [] }>()
const { t } = useYdI18n()
const resolvedTitle = computed(() => props.title || t('state.error_title'))
const resolvedDescription = computed(() => props.description || t('state.error_description'))
</script>

<template>
  <div class="yd-empty" :data-compact="compact ? 'true' : undefined" role="alert">
    <span class="yd-empty-icon" data-tone="danger" aria-hidden="true">
      <YdIcon name="circle-x" :size="22" decorative />
    </span>
    <p class="text-sm font-semibold text-foreground">{{ resolvedTitle }}</p>
    <p class="max-w-md text-xs text-muted">{{ resolvedDescription }}</p>
    <p v-if="code || requestId" class="yd-numeric text-[11px] text-subtle">
      <span v-if="code">{{ code }}</span>
      <span v-if="code && requestId"> · </span>
      <span v-if="requestId">{{ t('state.request_id', { id: requestId }) }}</span>
    </p>
    <div v-if="retryable || $slots.action" class="mt-1 flex items-center gap-2">
      <slot name="action">
        <YdButton v-if="retryable" size="sm" variant="outline" icon="refresh-cw" @click="emit('retry')">
          {{ retryLabel || t('common.retry') }}
        </YdButton>
      </slot>
    </div>
  </div>
</template>