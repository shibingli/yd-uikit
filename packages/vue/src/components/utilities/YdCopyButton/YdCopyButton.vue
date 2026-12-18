<script setup lang="ts">
/*
 * Copy text or image with inline success feedback and a legacy fallback.
 * 复制文本或图像，提供内联成功反馈与旧版回退。
 */
import { copyImage, copyText } from '@yd-uikit/headless'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdButtonVariant, YdSize, YdTone } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'

const props = withDefaults(
  defineProps<{
    text?: string
    image?: string | Blob | HTMLCanvasElement
    label?: string
    copiedLabel?: string
    size?: YdSize
    variant?: YdButtonVariant
    tone?: YdTone
    iconOnly?: boolean
    disabled?: boolean
    feedbackDuration?: number
  }>(),
  {
    text: '',
    image: undefined,
    label: '',
    copiedLabel: '',
    size: 'sm',
    variant: 'outline',
    tone: 'neutral',
    iconOnly: false,
    disabled: false,
    feedbackDuration: 1600,
  },
)

const emit = defineEmits<{ copied: []; 'copy-error': [error: unknown] }>()
const { t } = useYdI18n()
const copied = ref(false)
const busy = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null

const isImage = computed(() => props.image !== undefined)
const defaultLabel = computed(() =>
  isImage.value ? t('copy.image') : props.label || t('copy.text'),
)
const currentLabel = computed(() => (copied.value ? props.copiedLabel || t('common.copied') : defaultLabel.value))

async function copy(): Promise<void> {
  if (props.disabled || busy.value) return
  busy.value = true
  try {
    const result = props.image !== undefined ? await copyImage(props.image) : await copyText(props.text)
    if (!result.ok) throw new Error(t('copy.failed'))
    copied.value = true
    emit('copied')
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      copied.value = false
    }, props.feedbackDuration)
  } catch (error) {
    emit('copy-error', error)
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})

defineExpose({ copy })
</script>

<template>
  <YdButton
    :variant="variant"
    :tone="tone"
    :size="size"
    :icon="copied ? 'check' : 'copy'"
    :icon-only="iconOnly"
    :disabled="disabled"
    :loading="busy"
    :aria-label="currentLabel"
    :title="currentLabel"
    @click="copy"
  >
    <span v-if="!iconOnly" aria-live="polite">{{ currentLabel }}</span>
  </YdButton>
</template>