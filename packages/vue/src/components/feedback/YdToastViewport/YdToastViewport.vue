<script setup lang="ts">
/*
 * Fixed toast region. Mounted once by YdConfigProvider or by the application.
 * 固定轻提示区域。由 YdConfigProvider 或应用挂载一次。
 */
import { computed } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import { dismissToast, useToast } from '../useToast'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const { t } = useYdI18n()
const config = useYdConfig()
const { toasts } = useToast()
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const icons: Record<string, string> = {
  success: 'circle-check',
  danger: 'circle-x',
  warning: 'triangle-exclamation-point',
  info: 'info',
  primary: 'info',
  neutral: 'info',
}
</script>

<template>
  <Teleport :to="teleportTarget">
    <div class="yd-toast-region" aria-live="polite" aria-relevant="additions">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="yd-toast"
        :data-tone="toast.tone"
        :role="toast.tone === 'danger' ? 'alert' : 'status'"
      >
        <YdIcon
          :name="icons[toast.tone ?? 'info'] ?? 'info'"
          :size="16"
          decorative
          class="mt-0.5 shrink-0"
          :class="toast.tone === 'danger' ? 'text-danger' : toast.tone === 'success' ? 'text-success' : toast.tone === 'warning' ? 'text-warning' : 'text-info'"
        />
        <div class="min-w-0 flex-1">
          <p v-if="toast.title" class="text-sm font-semibold">{{ toast.title }}</p>
          <p class="text-sm text-muted">{{ toast.message }}</p>
        </div>
        <button
          v-if="toast.dismissible"
          type="button"
          class="rounded-sm p-0.5 text-subtle"
          :aria-label="t('toast.close')"
          @click="dismissToast(toast.id)"
        >
          <YdIcon name="x" :size="14" decorative />
        </button>
      </div>
    </div>
  </Teleport>
</template>