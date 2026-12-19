<script setup lang="ts">
/*
 * Range slider with label, value display and step support.
 * 带标签、数值显示与步长的范围滑块。
 */
import { computed, useId } from 'vue'
import { useYdControlSize, useYdI18n } from '../../../config'
import type { YdSize } from '../../../types'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    min?: number
    max?: number
    step?: number
    label?: string
    size?: YdSize
    hideLabel?: boolean
    showValue?: boolean
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    ariaLabel?: string
  }>(),
  {
    id: undefined,
    name: undefined,
    min: 0,
    max: 100,
    step: 1,
    label: '',
    size: undefined,
    hideLabel: false,
    showValue: true,
    disabled: false,
    readonly: false,
    invalid: false,
    ariaLabel: undefined,
  },
)

const model = defineModel<number>({ default: 0 })
const emit = defineEmits<{ change: [value: number] }>()
const { t } = useYdI18n()
const autoId = useId()
const resolvedSize = useYdControlSize(() => props.size)
const inputId = computed(() => props.id ?? `yd-slider-${autoId}`)
const displayValue = computed(() =>
  Math.min(props.max, Math.max(props.min, Number.isFinite(model.value) ? model.value : props.min)),
)

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement
  if (props.readonly) {
    target.value = String(model.value)
    return
  }
  const value = Number(target.value)
  model.value = value
  emit('change', value)
}
</script>

<template>
  <div class="yd-field" :data-size="resolvedSize">
    <div v-if="label || showValue" class="flex items-center justify-between gap-2">
      <label v-if="label" class="yd-label" :class="hideLabel ? 'sr-only' : undefined" :for="inputId">
        {{ label }}
      </label>
      <span v-if="showValue" class="yd-numeric text-xs text-muted">{{ displayValue }}</span>
    </div>
    <input
      :id="inputId"
      class="yd-slider"
      type="range"
      :data-size="resolvedSize"
      :name="name"
      :min="min"
      :max="max"
      :step="step"
      :value="displayValue"
      :disabled="disabled"
      :readonly="readonly"
      :aria-label="ariaLabel || label || t('slider.label')"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-readonly="readonly ? 'true' : undefined"
      @input="onInput"
    />
  </div>
</template>