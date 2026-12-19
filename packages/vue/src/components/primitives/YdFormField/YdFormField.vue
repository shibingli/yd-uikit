<script setup lang="ts">
/*
 * Form field shell wiring label, hint and error ids through a scoped slot.
 * 表单字段外壳，通过作用域插槽串联标签、提示与错误 ID。
 */
import { computed, useId } from 'vue'
import { useYdI18n } from '../../../config'
import YdIcon from '../YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    label?: string
    hint?: string
    error?: string
    required?: boolean
    optional?: boolean
    labelHidden?: boolean
    id?: string
    forId?: string
  }>(),
  {
    label: '',
    hint: '',
    error: '',
    required: false,
    optional: false,
    labelHidden: false,
    id: undefined,
    forId: undefined,
  },
)

defineSlots<{
  label?: () => unknown
  default?: (scope: {
    id: string
    labelId: string
    describedby: string | undefined
    invalid: boolean
  }) => unknown
}>()

const { t } = useYdI18n()
const autoId = useId()
const controlId = computed(() => props.id ?? `yd-field-${autoId}`)
const labelId = computed(() => `${controlId.value}-label`)
const hintId = computed(() => `${controlId.value}-hint`)
const errorId = computed(() => `${controlId.value}-error`)
const describedby = computed(() =>
  [props.hint && !props.error ? hintId.value : '', props.error ? errorId.value : '']
    .filter(Boolean)
    .join(' ') || undefined,
)
const labelText = computed(() => props.label)
</script>

<template>
  <div class="yd-field">
    <label
      v-if="label || $slots.label"
      :id="labelId"
      class="yd-label"
      :class="labelHidden ? 'sr-only' : undefined"
      :for="forId ?? controlId"
      :data-required="required ? 'true' : undefined"
    >
      <slot name="label">{{ labelText }}</slot>
      <span v-if="optional" class="text-xs font-normal text-subtle">({{ t('common.optional') }})</span>
    </label>
    <slot
      :id="controlId"
      :label-id="labelId"
      :describedby="describedby"
      :invalid="Boolean(error)"
    />
    <p v-if="hint && !error" :id="hintId" class="yd-hint">{{ hint }}</p>
    <p v-if="error" :id="errorId" class="yd-error-text" role="alert">
      <YdIcon name="circle-exclamation-point" :size="13" decorative class="mt-0.5 shrink-0" />
      <span>{{ error }}</span>
    </p>
  </div>
</template>