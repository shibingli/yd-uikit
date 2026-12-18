<script setup lang="ts">
/*
 * Side drawer for forms and details; becomes full width on narrow screens.
 * 用于表单与详情的侧边抽屉；窄屏时占满宽度。
 */
import { computed, ref, useId } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import { useOverlay } from '../../../composables/useOverlay'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    placement?: 'left' | 'right'
    size?: 'sm' | 'md' | 'lg' | 'xl'
    closable?: boolean
    closeOnOverlay?: boolean
    closeOnEscape?: boolean
    ariaLabel?: string
    persistent?: boolean
  }>(),
  {
    title: '',
    placement: 'right',
    size: 'md',
    closable: true,
    closeOnOverlay: true,
    closeOnEscape: true,
    ariaLabel: undefined,
    persistent: false,
  },
)

const open = defineModel<boolean>({ default: false })
const emit = defineEmits<{ close: [] }>()
const { t } = useYdI18n()
const config = useYdConfig()
const autoId = useId()
const titleId = `yd-drawer-title-${autoId}`
const drawerRef = ref<HTMLElement | null>(null)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')

function close(): void {
  if (props.persistent) return
  open.value = false
  emit('close')
}

useOverlay({
  open,
  containerRef: drawerRef,
  onClose: close,
  closeOnEscape: props.closeOnEscape && !props.persistent,
})

function onOverlayClick(event: MouseEvent): void {
  if (props.closeOnOverlay && event.target === event.currentTarget) close()
}
</script>

<template>
  <Teleport :to="teleportTarget">
    <div v-if="open" class="yd-overlay" data-drawer="true" @click="onOverlayClick">
      <aside
        ref="drawerRef"
        class="yd-drawer"
        :data-placement="placement"
        :data-size="size"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="title ? titleId : undefined"
        :aria-label="!title ? ariaLabel || t('drawer.title') : undefined"
        tabindex="-1"
      >
        <header class="flex items-center gap-3 border-b border-border px-4 py-3">
          <slot name="header">
            <h2 v-if="title" :id="titleId" class="min-w-0 flex-1 truncate text-base font-semibold">
              {{ title }}
            </h2>
          </slot>
          <button
            v-if="closable"
            type="button"
            class="rounded-sm p-1 text-subtle"
            :aria-label="t('drawer.close')"
            @click="close"
          >
            <YdIcon name="x" :size="16" decorative />
          </button>
        </header>
        <div class="min-h-0 flex-1 overflow-auto p-4">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <slot name="footer" :close="close" />
        </footer>
      </aside>
    </div>
  </Teleport>
</template>