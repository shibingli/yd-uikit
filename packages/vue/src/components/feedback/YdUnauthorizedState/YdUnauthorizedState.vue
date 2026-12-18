<script setup lang="ts">
/*
 * Permission boundary state; never reveals whether a protected object exists.
 * 权限边界状态；不泄露受保护对象是否存在。
 */
import { computed } from 'vue'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdButton from '../../primitives/YdButton/YdButton.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    description?: string
    actionLabel?: string
  }>(),
  {
    title: '',
    description: '',
    actionLabel: '',
  },
)

const emit = defineEmits<{ action: [] }>()
const { t } = useYdI18n()
const resolvedTitle = computed(() => props.title || t('state.unauthorized_title'))
const resolvedDescription = computed(() => props.description || t('state.unauthorized_description'))
</script>

<template>
  <div class="yd-empty" role="status">
    <span class="yd-empty-icon" aria-hidden="true">
      <YdIcon name="lock" :size="22" decorative />
    </span>
    <p class="text-sm font-semibold text-foreground">{{ resolvedTitle }}</p>
    <p class="max-w-md text-xs text-muted">{{ resolvedDescription }}</p>
    <div v-if="actionLabel || $slots.action" class="mt-1">
      <slot name="action">
        <YdButton size="sm" variant="ghost" @click="emit('action')">{{ actionLabel }}</YdButton>
      </slot>
    </div>
  </div>
</template>