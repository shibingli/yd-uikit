<script setup lang="ts">
/*
 * Checkbox with native input semantics and a token-styled box.
 * 保留原生输入语义、使用 Token 样式的复选框。
 */
import { computed, onMounted, ref, useId, watch } from 'vue'
import { useYdControlSize } from '../../../config'
import type { YdSize } from '../../../types'
import YdIcon from '../YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    label?: string
    size?: YdSize
    hideLabel?: boolean
    indeterminate?: boolean
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    ariaLabel?: string
    ariaDescribedby?: string
    tabindex?: number | string
  }>(),
  {
    id: undefined,
    name: undefined,
    label: '',
    size: undefined,
    hideLabel: false,
    indeterminate: false,
    disabled: false,
    readonly: false,
    invalid: false,
    ariaLabel: undefined,
    ariaDescribedby: undefined,
    tabindex: undefined,
  },
)

const model = defineModel<boolean>({ default: false })
const emit = defineEmits<{ change: [checked: boolean] }>()
const autoId = useId()
const resolvedSize = useYdControlSize(() => props.size)
const inputId = computed(() => props.id ?? `yd-checkbox-${autoId}`)
const inputRef = ref<HTMLInputElement | null>(null)
const accessibleLabel = computed(() => props.ariaLabel || props.label || undefined)

watch(
  () => props.indeterminate,
  (value) => {
    if (inputRef.value) inputRef.value.indeterminate = value
  },
  { immediate: true, flush: 'post' },
)

onMounted(() => {
  if (inputRef.value) inputRef.value.indeterminate = props.indeterminate
})

function onChange(event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  model.value = checked
  emit('change', checked)
}

function onClick(event: MouseEvent): void {
  if (props.disabled || props.readonly) event.preventDefault()
}
</script>

<template>
  <label
    class="yd-check"
    :data-size="resolvedSize"
    :data-disabled="disabled || readonly ? 'true' : undefined"
    :for="inputId"
  >
    <input
      :id="inputId"
      ref="inputRef"
      type="checkbox"
      :name="name"
      :checked="model"
      :disabled="disabled"
      :tabindex="tabindex"
      :aria-label="hideLabel ? accessibleLabel : undefined"
      :aria-describedby="ariaDescribedby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-readonly="readonly ? 'true' : undefined"
      @change="onChange"
      @click="onClick"
    />
    <span class="yd-check-box" aria-hidden="true">
      <YdIcon v-if="indeterminate" name="minus" :size="12" decorative />
      <YdIcon v-else name="check" :size="12" decorative />
    </span>
    <span v-if="!hideLabel" class="min-w-0 leading-snug">
      <slot>{{ label }}</slot>
    </span>
  </label>
</template>