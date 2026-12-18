<script setup lang="ts">
/*
 * Radio input bound to a shared group value.
 * 绑定共享组值的单选框。
 */
import { computed, useId } from 'vue'

type RadioValue = string | number | boolean

const props = withDefaults(
  defineProps<{
    value: RadioValue
    modelValue?: RadioValue | null
    name?: string
    id?: string
    label?: string
    hideLabel?: boolean
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    ariaLabel?: string
  }>(),
  {
    modelValue: null,
    name: undefined,
    id: undefined,
    label: '',
    hideLabel: false,
    disabled: false,
    readonly: false,
    invalid: false,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: RadioValue] }>()
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-radio-${autoId}`)
const checked = computed(() => props.modelValue === props.value)
const accessibleLabel = computed(() => props.ariaLabel || props.label || undefined)

function onChange(event: Event): void {
  if (props.readonly) {
    ;(event.target as HTMLInputElement).checked = checked.value
    return
  }
  emit('update:modelValue', props.value)
}

function onClick(event: MouseEvent): void {
  if (props.disabled || props.readonly) event.preventDefault()
}
</script>

<template>
  <label
    class="yd-check"
    :data-disabled="disabled || readonly ? 'true' : undefined"
    :for="inputId"
  >
    <input
      :id="inputId"
      type="radio"
      :name="name"
      :value="String(value)"
      :checked="checked"
      :disabled="disabled"
      :aria-label="hideLabel ? accessibleLabel : undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-readonly="readonly ? 'true' : undefined"
      @change="onChange"
      @click="onClick"
    />
    <span class="yd-check-box yd-radio-box" aria-hidden="true">
      <span class="yd-radio-dot" />
    </span>
    <span v-if="!hideLabel" class="min-w-0 leading-snug">
      <slot>{{ label }}</slot>
    </span>
  </label>
</template>