<script setup lang="ts">
/*
 * Modal dialog with focus trap, scroll lock and labelled structure.
 * 带焦点陷阱、滚动锁定与标签结构的模态对话框。
 */
import { computed, ref, useId } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import { useOverlay } from '../../../composables/useOverlay'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    size?: 'sm' | 'md' | 'lg' | 'xl'
    closable?: boolean
    closeOnOverlay?: boolean
    closeOnEscape?: boolean
    ariaLabel?: string
    persistent?: boolean
    panelClass?: string
  }>(),
  {
    title: '',
    size: 'md',
    closable: true,
    closeOnOverlay: true,
    closeOnEscape: true,
    ariaLabel: undefined,
    persistent: false,
    panelClass: undefined,
  },
)

const open = defineModel<boolean>({ default: false })
const emit = defineEmits<{ close: [] }>()
const { t } = useYdI18n()
const config = useYdConfig()
const autoId = useId()
const titleId = `yd-dialog-title-${autoId}`
const dialogRef = ref<HTMLElement | null>(null)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')

function close(): void {
  if (props.persistent) return
  open.value = false
  emit('close')
}

useOverlay({
  open,
  containerRef: dialogRef,
  onClose: close,
  closeOnEscape: props.closeOnEscape && !props.persistent,
})

function onOverlayClick(event: MouseEvent): void {
  if (props.closeOnOverlay && event.target === event.currentTarget) close()
}
</script>

<template>
  <Teleport :to="teleportTarget">
    <div v-if="open" class="yd-overlay" @click="onOverlayClick">
      <section
        ref="dialogRef"
        class="yd-dialog"
        :class="panelClass"
        :data-size="size"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="title ? titleId : undefined"
        :aria-label="!title ? ariaLabel || t('dialog.title') : undefined"
        tabindex="-1"
      >
        <header v-if="title || $slots.header || closable" class="yd-dialog-header">
          <slot name="header">
            <h2 v-if="title" :id="titleId" class="yd-dialog-title">{{ title }}</h2>
          </slot>
          <button
            v-if="closable"
            type="button"
            class="rounded-sm p-1 text-subtle"
            :aria-label="t('dialog.close')"
            @click="close"
          >
            <YdIcon name="x" :size="16" decorative />
          </button>
        </header>
        <div class="yd-dialog-body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="yd-dialog-footer">
          <slot name="footer" :close="close" />
        </footer>
      </section>
    </div>
  </Teleport>
</template>