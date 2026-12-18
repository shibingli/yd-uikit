<script setup lang="ts">
/*
 * Empty state with optional icon and action.
 * 带可选图标与操作的空状态。
 */
import { computed } from 'vue'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdButton from '../../primitives/YdButton/YdButton.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    description?: string
    icon?: string
    actionLabel?: string
    compact?: boolean
  }>(),
  {
    title: '',
    description: '',
    icon: 'file-text',
    actionLabel: '',
    compact: false,
  },
)

const emit = defineEmits<{ action: [] }>()
const { t } = useYdI18n()
const resolvedTitle = computed(() => props.title || t('state.empty_title'))
const resolvedDescription = computed(() => props.description || t('state.empty_description'))
</script>

<template>
  <div class="yd-empty" :data-compact="compact ? 'true' : undefined" role="status">
    <span class="yd-empty-icon" aria-hidden="true">
      <YdIcon :name="icon" :size="22" decorative />
    </span>
    <p class="text-sm font-semibold text-foreground">{{ resolvedTitle }}</p>
    <p class="max-w-md text-xs text-muted">{{ resolvedDescription }}</p>
    <div v-if="actionLabel || $slots.action" class="mt-1">
      <slot name="action">
        <YdButton size="sm" variant="outline" @click="emit('action')">{{ actionLabel }}</YdButton>
      </slot>
    </div>
  </div>
</template>