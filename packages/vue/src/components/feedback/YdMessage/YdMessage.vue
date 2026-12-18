<script setup lang="ts">
/*
 * Compact inline message. Global transient messages use useMessage()/useToast().
 * 紧凑行内消息。全局瞬时消息使用 useMessage()/useToast()。
 */
import type { YdTone } from '../../../types'
import YdAlert from '../YdAlert/YdAlert.vue'

withDefaults(
  defineProps<{
    message?: string
    title?: string
    tone?: YdTone
    closable?: boolean
    showIcon?: boolean
  }>(),
  {
    message: '',
    title: '',
    tone: 'info',
    closable: false,
    showIcon: true,
  },
)

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <YdAlert
    :tone="tone"
    :title="title"
    :dismissible="closable"
    :show-icon="showIcon"
    @dismiss="emit('close')"
  >
    <slot>{{ message }}</slot>
  </YdAlert>
</template>