<script setup lang="ts">
/*
 * Switch with native checkbox semantics and an optional inline label.
 * 保留原生复选框语义、可选行内标签的开关。
 */
import { computed, useId } from 'vue'
import { useYdI18n } from '../../../config'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    label?: string
    hideLabel?: boolean
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    ariaLabel?: string
    ariaDescribedby?: string
    size?: 'sm' | 'md'
  }>(),
  {
    id: undefined,
    name: undefined,
    label: '',
    hideLabel: false,
    disabled: false,
    readonly: false,
    invalid: false,
    ariaLabel: undefined,
    ariaDescribedby: undefined,
    size: 'md',
  },
)

const model = defineModel<boolean>({ default: false })
const emit = defineEmits<{ change: [checked: boolean] }>()
const { t } = useYdI18n()
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-switch-${autoId}`)
const accessibleLabel = computed(
  () => props.ariaLabel || props.label || (model.value ? t('switch.on') : t('switch.off')),
)

function onChange(event: Event): void {
  if (props.readonly) {
    ;(event.target as HTMLInputElement).checked = model.value
    return
  }
  const checked = (event.target as HTMLInputElement).checked
  model.value = checked
  emit('change', checked)
}
</script>

<template>
  <label
    class="yd-switch-label"
    :data-size="size"
    :data-disabled="disabled || readonly ? 'true' : undefined"
    :for="inputId"
  >
    <input
      :id="inputId"
      type="checkbox"
      role="switch"
      :name="name"
      :checked="model"
      :disabled="disabled"
      :aria-label="hideLabel || !label ? accessibleLabel : undefined"
      :aria-describedby="ariaDescribedby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-readonly="readonly ? 'true' : undefined"
      @change="onChange"
      @click="readonly && $event.preventDefault()"
    />
    <span class="yd-switch" aria-hidden="true">
      <span class="yd-switch-knob" />
    </span>
    <span v-if="!hideLabel && (label || $slots.default)" class="min-w-0">
      <slot>{{ label }}</slot>
    </span>
  </label>
</template>