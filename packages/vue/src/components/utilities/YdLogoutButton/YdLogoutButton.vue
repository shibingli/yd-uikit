<script setup lang="ts">
/*
 * Logout control with optional confirmation. The application owns session teardown.
 * 可带确认的退出控件。会话清理由应用负责。
 */
import { computed, ref } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdButtonVariant, YdSize, YdTone } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdConfirmDialog from '../../feedback/YdConfirmDialog/YdConfirmDialog.vue'

const props = withDefaults(
  defineProps<{
    display?: 'text' | 'icon' | 'both'
    label?: string
    confirm?: boolean
    confirmTitle?: string
    confirmDescription?: string
    loading?: boolean
    disabled?: boolean
    size?: YdSize
    variant?: YdButtonVariant
    tone?: YdTone
  }>(),
  {
    display: 'both',
    label: '',
    confirm: false,
    confirmTitle: '',
    confirmDescription: '',
    loading: false,
    disabled: false,
    size: 'sm',
    variant: 'ghost',
    tone: 'danger',
  },
)

const emit = defineEmits<{ logout: []; cancel: [] }>()
const { t } = useYdI18n()
const confirming = ref(false)
const label = computed(() => props.label || t('logout.label'))
const iconOnly = computed(() => props.display === 'icon')
const showIcon = computed(() => props.display !== 'text')

function request(): void {
  if (props.disabled || props.loading) return
  if (props.confirm) confirming.value = true
  else emit('logout')
}

function confirmLogout(): void {
  confirming.value = false
  emit('logout')
}

function cancel(): void {
  confirming.value = false
  emit('cancel')
}
</script>

<template>
  <YdButton
    :variant="variant"
    :tone="tone"
    :size="size"
    :icon="showIcon ? 'log-out' : undefined"
    :icon-only="iconOnly"
    :loading="loading"
    :disabled="disabled"
    :aria-label="label"
    :title="label"
    @click="request"
  >
    <span v-if="!iconOnly">{{ label }}</span>
  </YdButton>
  <YdConfirmDialog
    v-if="confirm"
    v-model="confirming"
    :title="confirmTitle || t('logout.confirm_title')"
    :description="confirmDescription || t('logout.confirm_description')"
    :confirm-label="t('logout.confirm')"
    :loading="loading"
    @confirm="confirmLogout"
    @cancel="cancel"
  />
</template>