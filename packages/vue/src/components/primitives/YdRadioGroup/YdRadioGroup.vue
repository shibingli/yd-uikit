<script setup lang="ts">
/*
 * Radio group with native name grouping and accessible legend.
 * 使用原生 name 分组并提供可访问图例的单选组。
 */
import { computed, useId } from 'vue'
import { useYdControlSize } from '../../../config'
import type { YdSize } from '../../../types'
import YdRadio from '../YdRadio/YdRadio.vue'

type RadioValue = string | number | boolean

interface RadioOption {
  value: RadioValue
  label: string
  description?: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    options: RadioOption[]
    label?: string
    size?: YdSize
    hideLabel?: boolean
    name?: string
    direction?: 'row' | 'column'
    disabled?: boolean
    readonly?: boolean
  }>(),
  {
    label: '',
    size: undefined,
    hideLabel: false,
    name: undefined,
    direction: 'column',
    disabled: false,
    readonly: false,
  },
)

const model = defineModel<RadioValue>()
const emit = defineEmits<{ change: [value: RadioValue] }>()
const autoId = useId()
const resolvedSize = useYdControlSize(() => props.size)
const labelId = computed(() => `yd-radio-group-${autoId}`)
const groupName = computed(() => props.name ?? `yd-radio-group-${autoId}`)
</script>

<template>
  <fieldset class="m-0 min-w-0 border-0 p-0" :data-size="resolvedSize" :disabled="disabled">
    <legend
      v-if="label || $slots.label"
      :id="labelId"
      class="yd-label mb-2"
      :class="hideLabel ? 'sr-only' : undefined"
    >
      <slot name="label">{{ label }}</slot>
    </legend>
    <div
      class="flex gap-2"
      :class="direction === 'row' ? 'flex-row flex-wrap' : 'flex-col'"
      role="radiogroup"
      :aria-labelledby="label || $slots.label ? labelId : undefined"
    >
      <div
        v-for="option in options"
        :key="String(option.value)"
        class="flex flex-col gap-0.5"
      >
        <YdRadio
          :value="option.value"
          :model-value="model"
          :name="groupName"
          :label="option.label"
          :disabled="disabled || option.disabled"
          :readonly="readonly"
          @update:model-value="
            (value) => {
              model = value
              emit('change', value)
            }
          "
        />
        <span v-if="option.description" class="pl-6 text-xs text-subtle">
          {{ option.description }}
        </span>
      </div>
    </div>
  </fieldset>
</template>