<script setup lang="ts">
/*
 * Single-line input with prefix/suffix slots, clear action, password toggle and counter.
 * 单行输入框，支持前后缀插槽、清除、密码显隐与字数计数。
 */
import { computed, ref, useId, watch } from 'vue'
import type { YdSize } from '../../../types'
import { useYdI18n } from '../../../config'
import YdIcon from '../YdIcon/YdIcon.vue'
import YdSpinner from '../YdSpinner/YdSpinner.vue'

type InputType = 'text' | 'password' | 'email' | 'search' | 'url' | 'tel' | 'number'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    type?: InputType
    placeholder?: string
    size?: YdSize
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    required?: boolean
    clearable?: boolean
    showPasswordToggle?: boolean
    loading?: boolean
    prefixIcon?: string
    suffixIcon?: string
    maxlength?: number
    min?: number | string
    max?: number | string
    step?: number | string
    showCounter?: boolean
    autocomplete?: string
    inputmode?:
      | 'none'
      | 'text'
      | 'decimal'
      | 'numeric'
      | 'tel'
      | 'search'
      | 'email'
      | 'url'
    ariaLabel?: string
    ariaDescribedby?: string
    autofocus?: boolean
  }>(),
  {
    id: undefined,
    name: undefined,
    type: 'text',
    placeholder: undefined,
    size: 'md',
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    clearable: false,
    showPasswordToggle: false,
    loading: false,
    prefixIcon: undefined,
    suffixIcon: undefined,
    maxlength: undefined,
    min: undefined,
    max: undefined,
    step: undefined,
    showCounter: false,
    autocomplete: undefined,
    inputmode: undefined,
    ariaLabel: undefined,
    ariaDescribedby: undefined,
    autofocus: false,
  },
)

const model = defineModel<string | number | null>()
const emit = defineEmits<{
  clear: []
  enter: [event: KeyboardEvent]
  input: [value: string | number | null]
  focus: [event: FocusEvent]
  blur: [event: FocusEvent]
}>()

const { t } = useYdI18n()
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-input-${autoId}`)
const inputRef = ref<HTMLInputElement | null>(null)
const passwordVisible = ref(false)
const currentType = computed<InputType>(() => {
  if (props.type === 'password' && passwordVisible.value) return 'text'
  return props.type
})
const hasValue = computed(
  () => model.value !== '' && model.value !== null && model.value !== undefined,
)
const showClear = computed(
  () => props.clearable && !props.disabled && !props.readonly && hasValue.value,
)
const canTogglePassword = computed(() => props.type === 'password' || props.showPasswordToggle)
const counter = computed(() => {
  if (!props.showCounter || props.maxlength === undefined) return ''
  return t('common.character_count', {
    count: String(model.value ?? '').length,
    max: props.maxlength,
  })
})
const atLimit = computed(
  () => props.maxlength !== undefined && String(model.value ?? '').length >= props.maxlength,
)

watch(
  () => props.type,
  () => {
    passwordVisible.value = false
  },
)

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement
  const raw = target.value
  const next = props.type === 'number' && raw !== '' ? Number(raw) : raw
  model.value = next
  emit('input', next)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') emit('enter', event)
  if (event.key === 'Escape' && showClear.value) {
    event.preventDefault()
    clear()
  }
}

function clear(): void {
  model.value = ''
  emit('input', '')
  emit('clear')
  inputRef.value?.focus()
}

function focus(): void {
  inputRef.value?.focus()
}

function select(): void {
  inputRef.value?.select()
}

function onShellClick(event: MouseEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest('button')) return
  focus()
}

defineExpose({ focus, select, blur: () => inputRef.value?.blur(), inputRef })
</script>

<template>
  <div
    class="yd-input-shell"
    :data-size="size === 'md' ? undefined : size"
    :data-invalid="invalid ? 'true' : undefined"
    :data-disabled="disabled ? 'true' : undefined"
    :data-readonly="readonly ? 'true' : undefined"
    @click="onShellClick"
  >
    <span v-if="prefixIcon" class="yd-affix">
      <YdIcon :name="prefixIcon" :size="16" decorative />
    </span>
    <slot name="prefix" />
    <input
      :id="inputId"
      ref="inputRef"
      class="yd-input"
      :type="currentType"
      :name="name"
      :value="model ?? ''"
      :placeholder="placeholder ?? t('input.placeholder')"
      :disabled="disabled"
      :readonly="readonly"
      :required="required"
      :maxlength="maxlength"
      :min="min"
      :max="max"
      :step="step"
      :autocomplete="autocomplete"
      :inputmode="inputmode"
      :aria-label="ariaLabel"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-required="required ? 'true' : undefined"
      :aria-describedby="ariaDescribedby"
      :autofocus="autofocus"
      @input="onInput"
      @keydown="onKeydown"
      @focus="emit('focus', $event)"
      @blur="emit('blur', $event)"
    />
    <slot name="suffix" />
    <span v-if="loading" class="yd-affix" aria-hidden="true">
      <YdSpinner :size="14" decorative />
    </span>
    <button
      v-if="showClear"
      type="button"
      class="yd-affix rounded-sm p-0.5"
      :aria-label="t('input.clear')"
      :title="t('input.clear')"
      tabindex="-1"
      @click.stop="clear"
    >
      <YdIcon name="circle-x" :size="14" decorative />
    </button>
    <button
      v-if="canTogglePassword"
      type="button"
      class="yd-affix rounded-sm p-0.5"
      :aria-label="passwordVisible ? t('input.hide_password') : t('input.show_password')"
      :title="passwordVisible ? t('input.hide_password') : t('input.show_password')"
      tabindex="-1"
      @click.stop="passwordVisible = !passwordVisible"
    >
      <YdIcon :name="passwordVisible ? 'eye-off' : 'eye'" :size="15" decorative />
    </button>
    <span v-else-if="suffixIcon" class="yd-affix">
      <YdIcon :name="suffixIcon" :size="16" decorative />
    </span>
    <span v-if="counter" class="yd-input-counter" :data-limit="atLimit ? 'true' : undefined">
      {{ counter }}
    </span>
  </div>
</template>