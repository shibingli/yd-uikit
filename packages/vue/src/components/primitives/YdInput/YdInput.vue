<script setup lang="ts">
/*
 * Single-line input with prefix/suffix slots, clear action, password toggle and counter.
 * 单行输入框，支持前后缀插槽、清除、密码显隐与字数计数。
 */
import { computed, ref, useAttrs, useId, watch } from 'vue'
import type { YdSize } from '../../../types'
import { useYdControlSize, useYdI18n } from '../../../config'
import YdIcon from '../YdIcon/YdIcon.vue'
import YdSpinner from '../YdSpinner/YdSpinner.vue'

type InputType = 'text' | 'password' | 'email' | 'search' | 'url' | 'tel' | 'number'

/*
 * Accessibility attributes such as aria-labelledby must reach the native control, not the shell.
 * class/style keep decorating the shell; every other fallthrough attribute lands on the input.
 * aria-labelledby 等可访问属性必须落到原生控件而非外壳；class/style 仍装饰外壳，
 * 其余透传属性全部绑定到 input。
 */
defineOptions({ inheritAttrs: false })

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
    size: undefined,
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
const resolvedSize = useYdControlSize(() => props.size)
const attrs = useAttrs()
const shellAttrs = computed<Record<string, unknown>>(() => {
  const result: Record<string, unknown> = {}
  if ('class' in attrs) result.class = attrs.class
  if ('style' in attrs) result.style = attrs.style
  return result
})
const controlAttrs = computed<Record<string, unknown>>(() => {
  const result: Record<string, unknown> = { ...attrs }
  delete result.class
  delete result.style
  return result
})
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
    v-bind="shellAttrs"
    :data-size="resolvedSize === 'md' ? undefined : resolvedSize"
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
      v-bind="controlAttrs"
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
      aria-keyshortcuts="Escape"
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
      :aria-pressed="passwordVisible ? 'true' : 'false'"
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