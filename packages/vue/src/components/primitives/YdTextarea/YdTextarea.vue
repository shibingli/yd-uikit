<script setup lang="ts">
/*
 * Multi-line input with auto-resize, counter and modifier submit.
 * 多行输入框，支持自适应高度、计数与组合键提交。
 */
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue'
import { useYdControlSize, useYdI18n } from '../../../config'
import type { YdSize } from '../../../types'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    placeholder?: string
    rows?: number
    size?: YdSize
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    required?: boolean
    maxlength?: number
    showCounter?: boolean
    autoResize?: boolean
    maxRows?: number
    ariaLabel?: string
    ariaDescribedby?: string
    autofocus?: boolean
  }>(),
  {
    id: undefined,
    name: undefined,
    placeholder: undefined,
    rows: 4,
    size: undefined,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    maxlength: undefined,
    showCounter: false,
    autoResize: false,
    maxRows: 12,
    ariaLabel: undefined,
    ariaDescribedby: undefined,
    autofocus: false,
  },
)

const model = defineModel<string>()
const emit = defineEmits<{
  enter: [event: KeyboardEvent]
  submit: [value: string]
  focus: [event: FocusEvent]
  blur: [event: FocusEvent]
}>()

const { t } = useYdI18n()
const autoId = useId()
const resolvedSize = useYdControlSize(() => props.size)
const textareaId = computed(() => props.id ?? `yd-textarea-${autoId}`)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const counter = computed(() => {
  if (!props.showCounter || props.maxlength === undefined) return ''
  return t('common.character_count', {
    count: (model.value ?? '').length,
    max: props.maxlength,
  })
})
const atLimit = computed(
  () => props.maxlength !== undefined && (model.value ?? '').length >= props.maxlength,
)

function resize(): void {
  if (!props.autoResize) return
  const element = textareaRef.value
  if (!element) return
  element.style.height = 'auto'
  const lineHeight = Number.parseFloat(window.getComputedStyle(element).lineHeight) || 20
  const maxHeight = lineHeight * props.maxRows + 20
  element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`
}

function onInput(event: Event): void {
  const target = event.target as HTMLTextAreaElement
  model.value = target.value
  resize()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    emit('submit', model.value ?? '')
    return
  }
  if (event.key === 'Enter' && !event.shiftKey) emit('enter', event)
}

watch(
  () => model.value,
  () => {
    void nextTick(resize)
  },
)

onMounted(resize)

defineExpose({ focus: () => textareaRef.value?.focus(), textareaRef })
</script>

<template>
  <div class="flex w-full flex-col gap-1" :data-size="resolvedSize">
    <textarea
      :id="textareaId"
      ref="textareaRef"
      class="yd-textarea"
      :data-size="resolvedSize"
      :name="name"
      :rows="rows"
      :value="model ?? ''"
      :placeholder="placeholder ?? t('input.placeholder')"
      :disabled="disabled"
      :readonly="readonly"
      :required="required"
      :maxlength="maxlength"
      :aria-label="ariaLabel"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-required="required ? 'true' : undefined"
      :aria-describedby="ariaDescribedby"
      :autofocus="autofocus"
      :data-invalid="invalid ? 'true' : undefined"
      @input="onInput"
      @keydown="onKeydown"
      @focus="emit('focus', $event)"
      @blur="emit('blur', $event)"
    />
    <div v-if="counter" class="flex justify-end">
      <span class="yd-input-counter" :data-limit="atLimit ? 'true' : undefined">{{ counter }}</span>
    </div>
  </div>
</template>