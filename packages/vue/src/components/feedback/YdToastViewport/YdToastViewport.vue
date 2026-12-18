<script setup lang="ts">
/*
 * Fixed toast region. Mounted once by YdConfigProvider or by the application.
 * 固定轻提示区域。由 YdConfigProvider 或应用挂载一次。
 */
import { computed, watch } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import type { YdToastItem } from '../../../types'
import { dismissToast, pauseToast, resumeToast, useToast } from '../useToast'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const { t } = useYdI18n()
const config = useYdConfig()
const { toasts } = useToast()
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const pauseReasons = new Map<string, Set<'hover' | 'focus'>>()

function holdToast(id: string, reason: 'hover' | 'focus'): void {
  const reasons = pauseReasons.get(id) ?? new Set<'hover' | 'focus'>()
  const first = reasons.size === 0
  reasons.add(reason)
  pauseReasons.set(id, reasons)
  if (first) pauseToast(id)
}

function releaseToast(id: string, reason: 'hover' | 'focus'): void {
  const reasons = pauseReasons.get(id)
  if (!reasons) return
  reasons.delete(reason)
  if (reasons.size > 0) return
  pauseReasons.delete(id)
  resumeToast(id)
}

function runAction(toast: YdToastItem): void {
  toast.action?.onClick()
  if (toast.action?.dismissOnClick !== false) dismissToast(toast.id)
}

function onFocusOut(event: FocusEvent, id: string): void {
  const next = event.relatedTarget
  if (next instanceof Node && (event.currentTarget as HTMLElement).contains(next)) return
  releaseToast(id, 'focus')
}

watch(toasts, (list) => {
  const ids = new Set(list.map((toast) => toast.id))
  for (const id of pauseReasons.keys()) {
    if (!ids.has(id)) pauseReasons.delete(id)
  }
})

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
        @mouseenter="holdToast(toast.id, 'hover')"
        @mouseleave="releaseToast(toast.id, 'hover')"
        @focusin="holdToast(toast.id, 'focus')"
        @focusout="onFocusOut($event, toast.id)"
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
          <button
            v-if="toast.action"
            type="button"
            class="yd-btn mt-1.5"
            data-variant="link"
            data-size="sm"
            @click="runAction(toast)"
          >
            {{ toast.action.label }}
          </button>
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