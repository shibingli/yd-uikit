<script setup lang="ts">
/*
 * 24-hour time picker with hour/minute/second columns, step and min/max bounds.
 * 24 小时制时间选择器，提供时分秒列、步长与最小/最大边界。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import type { YdSize } from '../../../types'
import { useFloating } from '../../../composables/useFloating'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    id?: string
    name?: string
    size?: YdSize
    withSeconds?: boolean
    step?: number
    min?: string
    max?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    invalid?: boolean
    required?: boolean
    clearable?: boolean
    ariaLabel?: string
    ariaDescribedby?: string
  }>(),
  {
    id: undefined,
    name: undefined,
    size: 'md',
    withSeconds: false,
    step: 1,
    min: undefined,
    max: undefined,
    placeholder: undefined,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    clearable: true,
    ariaLabel: undefined,
    ariaDescribedby: undefined,
  },
)

interface TimeParts {
  hour: number
  minute: number
  second: number
}

const model = defineModel<string>()
const emit = defineEmits<{ change: [value: string] }>()
const { t } = useYdI18n()
const config = useYdConfig()
const autoId = useId()
const inputId = computed(() => props.id ?? `yd-time-${autoId}`)
const floating = useFloating({ placement: 'bottom-start', matchWidth: true })
const { anchorRef, floatingRef } = floating
const triggerRef = anchorRef
const isOpen = ref(false)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const resolvedPlaceholder = computed(() => props.placeholder ?? t('time.placeholder'))

function parseTime(value: string | undefined): TimeParts | null {
  if (!value) return null
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  const second = Number(match[3] ?? 0)
  if (hour > 23 || minute > 59 || second > 59) return null
  return { hour, minute, second }
}

const parts = computed(() => parseTime(model.value))
const display = computed(() => {
  const value = parts.value
  if (!value) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return props.withSeconds
    ? `${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}`
    : `${pad(value.hour)}:${pad(value.minute)}`
})
const hasValue = computed(() => Boolean(parts.value))

const hours = Array.from({ length: 24 }, (_, index) => index)
const minutes = computed(() =>
  Array.from({ length: Math.ceil(60 / Math.max(1, props.step)) }, (_, index) =>
    Math.min(59, index * Math.max(1, props.step)),
  ),
)
const seconds = computed(() =>
  Array.from({ length: Math.ceil(60 / Math.max(1, props.step)) }, (_, index) =>
    Math.min(59, index * Math.max(1, props.step)),
  ),
)

function toSeconds(partsValue: TimeParts): number {
  return partsValue.hour * 3600 + partsValue.minute * 60 + partsValue.second
}
const minSeconds = computed(() => {
  const parsed = parseTime(props.min)
  return parsed ? toSeconds(parsed) : null
})
const maxSeconds = computed(() => {
  const parsed = parseTime(props.max)
  return parsed ? toSeconds(parsed) : null
})

function boundCheck(partsValue: TimeParts): boolean {
  const total = toSeconds(partsValue)
  if (minSeconds.value !== null && total < minSeconds.value) return false
  if (maxSeconds.value !== null && total > maxSeconds.value) return false
  return true
}

function withPart(part: 'hour' | 'minute' | 'second', value: number): TimeParts {
  const current = parts.value ?? { hour: 0, minute: 0, second: 0 }
  const next = { ...current, [part]: value }
  if (!props.withSeconds) next.second = 0
  return next
}

function commit(part: 'hour' | 'minute' | 'second', value: number): void {
  if (props.disabled || props.readonly) return
  const next = withPart(part, value)
  if (!boundCheck(next)) return
  const pad = (n: number) => String(n).padStart(2, '0')
  const valueString = props.withSeconds
    ? `${pad(next.hour)}:${pad(next.minute)}:${pad(next.second)}`
    : `${pad(next.hour)}:${pad(next.minute)}`
  model.value = valueString
  emit('change', valueString)
  const shouldClose =
    part === 'second' || (part === 'minute' && !props.withSeconds) || (part === 'hour' && !props.withSeconds && false)
  if (shouldClose) closePanel(true)
}

function openPanel(): void {
  if (props.disabled || props.readonly || isOpen.value) return
  isOpen.value = true
  floating.show()
  void nextTick(() => {
    const panel = floatingRef.value
    if (!panel) return
    panel.querySelectorAll<HTMLElement>('[data-selected="true"]').forEach((element) => {
      element.scrollIntoView?.({ block: 'center' })
    })
    const target =
      panel.querySelector<HTMLElement>('[data-selected="true"]') ??
      panel.querySelector<HTMLElement>('button:not(:disabled)')
    target?.focus()
  })
}

function closePanel(focusTrigger = false): void {
  if (!isOpen.value) return
  isOpen.value = false
  floating.hide()
  if (focusTrigger) triggerRef.value?.focus()
}

function toggle(): void {
  if (isOpen.value) closePanel()
  else openPanel()
}

watch(
  () => floating.open.value,
  (value) => {
    if (!value && isOpen.value) isOpen.value = false
  },
)

function setNow(): void {
  const now = new Date()
  const next: TimeParts = {
    hour: now.getHours(),
    minute: Math.floor(now.getMinutes() / Math.max(1, props.step)) * Math.max(1, props.step),
    second: props.withSeconds ? now.getSeconds() : 0,
  }
  if (!boundCheck(next)) return
  const pad = (n: number) => String(n).padStart(2, '0')
  const valueString = props.withSeconds
    ? `${pad(next.hour)}:${pad(next.minute)}:${pad(next.second)}`
    : `${pad(next.hour)}:${pad(next.minute)}`
  model.value = valueString
  emit('change', valueString)
  closePanel(true)
}

function clear(): void {
  model.value = ''
  emit('change', '')
  closePanel(true)
}

function onTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openPanel()
  } else if (event.key === 'Escape') {
    closePanel(true)
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closePanel(true)
}

defineExpose({ focus: () => triggerRef.value?.focus(), open: openPanel, close: closePanel })
</script>

<template>
  <div class="relative min-w-0">
    <div
      :id="inputId"
      ref="triggerRef"
      class="yd-input-shell yd-select-trigger"
      :data-size="size === 'md' ? undefined : size"
      :data-invalid="invalid ? 'true' : undefined"
      :data-disabled="disabled ? 'true' : undefined"
      :data-readonly="readonly ? 'true' : undefined"
      :data-open="isOpen ? 'true' : undefined"
      role="combobox"
      aria-haspopup="dialog"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :aria-label="ariaLabel || t('time.placeholder')"
      :aria-describedby="ariaDescribedby"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-required="required ? 'true' : undefined"
      :tabindex="disabled ? -1 : 0"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <YdIcon name="clock" :size="15" decorative class="text-subtle" />
      <span class="min-w-0 flex-1 truncate text-sm" :class="hasValue ? 'text-foreground' : 'text-subtle'">
        {{ display || resolvedPlaceholder }}
      </span>
      <button
        v-if="clearable && hasValue && !disabled && !readonly"
        type="button"
        class="yd-affix rounded-sm p-0.5"
        :aria-label="t('common.clear')"
        tabindex="-1"
        @click.stop="clear"
      >
        <YdIcon name="circle-x" :size="14" decorative />
      </button>
    </div>
    <input v-if="name" type="hidden" :name="name" :value="display" />

    <Teleport :to="teleportTarget">
      <div
        v-if="isOpen"
        ref="floatingRef"
        class="yd-popover yd-time-popover"
        role="dialog"
        :aria-label="t('time.placeholder')"
        @keydown="onKeydown"
      >
        <div class="yd-time-columns">
          <div class="yd-time-column">
            <p class="yd-menu-label">{{ t('time.hour') }}</p>
            <div class="yd-time-scroll" role="listbox" :aria-label="t('time.hour')">
              <button
                v-for="hour in hours"
                :key="hour"
                type="button"
                class="yd-time-option"
                role="option"
                :aria-selected="parts?.hour === hour ? 'true' : 'false'"
                :data-selected="parts?.hour === hour ? 'true' : undefined"
                :disabled="!boundCheck(withPart('hour', hour))"
                @click="commit('hour', hour)"
              >
                {{ String(hour).padStart(2, '0') }}
              </button>
            </div>
          </div>
          <div class="yd-time-column">
            <p class="yd-menu-label">{{ t('time.minute') }}</p>
            <div class="yd-time-scroll" role="listbox" :aria-label="t('time.minute')">
              <button
                v-for="minute in minutes"
                :key="minute"
                type="button"
                class="yd-time-option"
                role="option"
                :aria-selected="parts?.minute === minute ? 'true' : 'false'"
                :data-selected="parts?.minute === minute ? 'true' : undefined"
                :disabled="!boundCheck(withPart('minute', minute))"
                @click="commit('minute', minute)"
              >
                {{ String(minute).padStart(2, '0') }}
              </button>
            </div>
          </div>
          <div v-if="withSeconds" class="yd-time-column">
            <p class="yd-menu-label">{{ t('time.second') }}</p>
            <div class="yd-time-scroll" role="listbox" :aria-label="t('time.second')">
              <button
                v-for="second in seconds"
                :key="second"
                type="button"
                class="yd-time-option"
                role="option"
                :aria-selected="parts?.second === second ? 'true' : 'false'"
                :data-selected="parts?.second === second ? 'true' : undefined"
                :disabled="!boundCheck(withPart('second', second))"
                @click="commit('second', second)"
              >
                {{ String(second).padStart(2, '0') }}
              </button>
            </div>
          </div>
        </div>
        <div class="flex items-center justify-between border-t border-border px-2 py-1.5">
          <button type="button" class="yd-menu-item min-h-7 w-auto px-2" @click="setNow">
            {{ t('time.now') }}
          </button>
          <button
            v-if="clearable && hasValue"
            type="button"
            class="yd-menu-item min-h-7 w-auto px-2 text-subtle"
            @click="clear"
          >
            {{ t('common.clear') }}
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>