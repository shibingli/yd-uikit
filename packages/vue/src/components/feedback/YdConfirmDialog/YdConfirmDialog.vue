<script setup lang="ts">
/*
 * Short destructive or consequential confirmation built on the standard dialog.
 * 基于标准对话框的短确认，用于危险或高后果操作。
 */
import { computed } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdTone } from '../../../types'
import YdDialog from '../../overlays/YdDialog/YdDialog.vue'
import YdButton from '../../primitives/YdButton/YdButton.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    description?: string
    confirmLabel?: string
    cancelLabel?: string
    tone?: YdTone
    loading?: boolean
    closeOnConfirm?: boolean
    hideCancel?: boolean
  }>(),
  {
    title: '',
    description: '',
    confirmLabel: '',
    cancelLabel: '',
    tone: 'danger',
    loading: false,
    closeOnConfirm: true,
    hideCancel: false,
  },
)

const open = defineModel<boolean>({ default: false })
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const { t } = useYdI18n()
const resolvedTitle = computed(() => props.title || t('confirm.title'))
const resolvedDescription = computed(() => props.description || t('confirm.description'))

function cancel(): void {
  open.value = false
  emit('cancel')
}

function confirm(): void {
  emit('confirm')
  if (props.closeOnConfirm && !props.loading) open.value = false
}
</script>

<template>
  <YdDialog
    v-model="open"
    :title="resolvedTitle"
    size="sm"
    :closable="!loading"
    :persistent="loading"
    @close="emit('cancel')"
  >
    <slot>
      <p class="text-sm text-muted">{{ resolvedDescription }}</p>
    </slot>
    <template #footer>
      <YdButton
        v-if="!hideCancel"
        variant="outline"
        tone="neutral"
        :disabled="loading"
        @click="cancel"
      >
        {{ cancelLabel || t('common.cancel') }}
      </YdButton>
      <YdButton :tone="tone" :loading="loading" @click="confirm">
        {{ confirmLabel || t('common.confirm') }}
      </YdButton>
    </template>
  </YdDialog>
</template>