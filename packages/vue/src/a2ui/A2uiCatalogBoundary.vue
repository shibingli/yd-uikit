<script setup lang="ts">
/*
 * Error boundary for host-registered A2UI catalog components. A failing component degrades
 * into a visible warning instead of unmounting the whole surface.
 * 宿主注册 A2UI 目录组件的错误边界。组件失败时降级为可见警告，而不是卸载整个表面。
 */
import type { A2uiComponentContext } from '@yd-uikit/headless'
import type { Component } from 'vue'
import { onErrorCaptured, ref, watch } from 'vue'
import { useYdI18n } from '../config'
import YdAlert from '../components/feedback/YdAlert/YdAlert.vue'

const props = defineProps<{
  component: Component
  context: A2uiComponentContext
  type: string
}>()
const { t } = useYdI18n()
const failed = ref(false)

onErrorCaptured(() => {
  failed.value = true
  // Stop propagation: the surface keeps rendering its remaining nodes.
  // 阻止向上传播：表面继续渲染其余节点。
  return false
})

watch(
  () => props.component,
  () => {
    failed.value = false
  },
)
</script>

<template>
  <YdAlert v-if="failed" tone="warning" :title="t('a2ui.component_error', { type })" />
  <component :is="component" v-else v-bind="context" />
</template>
