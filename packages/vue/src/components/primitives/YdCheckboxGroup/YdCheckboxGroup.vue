<script setup lang="ts">
/*
 * Checkbox group with optional select-all and inline layout.
 * 复选框组，支持全选与横向排列。
 */
import { computed, useId } from 'vue'
import { useYdI18n } from '../../../config'
import YdCheckbox from '../YdCheckbox/YdCheckbox.vue'

interface CheckboxOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    options: CheckboxOption[]
    label?: string
    hideLabel?: boolean
    direction?: 'row' | 'column'
    disabled?: boolean
    readonly?: boolean
    showSelectAll?: boolean
    name?: string
  }>(),
  {
    label: '',
    hideLabel: false,
    direction: 'column',
    disabled: false,
    readonly: false,
    showSelectAll: false,
    name: undefined,
  },
)

const model = defineModel<string[]>({ default: () => [] })
const emit = defineEmits<{ change: [values: string[]] }>()
const { t } = useYdI18n()
const autoId = useId()
const labelId = computed(() => `yd-checkbox-group-${autoId}`)
const enabledValues = computed(() =>
  props.options.filter((option) => !option.disabled).map((option) => option.value),
)
const allSelected = computed(
  () =>
    enabledValues.value.length > 0 &&
    enabledValues.value.every((value) => model.value.includes(value)),
)
const someSelected = computed(
  () => model.value.length > 0 && !allSelected.value,
)

function toggle(value: string, checked: boolean): void {
  const next = new Set(model.value)
  if (checked) next.add(value)
  else next.delete(value)
  model.value = [...next]
  emit('change', model.value)
}

function toggleAll(checked: boolean): void {
  const next = new Set(model.value)
  for (const value of enabledValues.value) {
    if (checked) next.add(value)
    else next.delete(value)
  }
  model.value = [...next]
  emit('change', model.value)
}
</script>

<template>
  <fieldset class="m-0 min-w-0 border-0 p-0" :disabled="disabled">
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
      role="group"
      :aria-labelledby="label || $slots.label ? labelId : undefined"
    >
      <YdCheckbox
        v-if="showSelectAll"
        :model-value="allSelected"
        :indeterminate="someSelected"
        :label="t('checkbox.select_all')"
        :disabled="disabled || readonly"
        @update:model-value="toggleAll"
      />
      <div
        v-for="option in options"
        :key="option.value"
        class="flex flex-col gap-0.5"
      >
        <YdCheckbox
          :model-value="model.includes(option.value)"
          :label="option.label"
          :name="name"
          :disabled="disabled || option.disabled"
          :readonly="readonly"
          @update:model-value="(checked) => toggle(option.value, checked)"
        />
        <span v-if="option.description" class="pl-6 text-xs text-subtle">
          {{ option.description }}
        </span>
      </div>
    </div>
  </fieldset>
</template>