<script setup lang="ts">
/*
 * Inline message plus an optional ref-driven message stack.
 * Use the exposed API for transient messages that should not enter the toast queue:
 * `messageRef.value?.success('已保存')`.
 * 行内消息，同时提供可选的 ref 驱动消息栈。
 * 不会进入轻提示队列的瞬时消息可使用暴露 API：`messageRef.value?.success('已保存')`。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { useYdConfig } from '../../../config'
import type { YdTone } from '../../../types'
import YdAlert from '../YdAlert/YdAlert.vue'
import type { YdMessageApi, YdMessageItem, YdMessageOptions } from './types'

const props = withDefaults(
  defineProps<{
    message?: string
    title?: string
    tone?: YdTone
    closable?: boolean
    showIcon?: boolean
    /** Default auto-dismiss delay for stack entries. | 消息栈条目的默认自动关闭时长。 */
    duration?: number
    /** Alias of `duration` shared with React. | 与 React 共用的 `duration` 别名。 */
    defaultDuration?: number
    /** Maximum simultaneously visible stack entries. | 消息栈同时可见的最大条数。 */
    max?: number
  }>(),
  {
    message: '',
    title: '',
    tone: 'info',
    closable: false,
    showIcon: true,
    duration: undefined,
    defaultDuration: undefined,
    max: 5,
  },
)

const defaultDelay = computed(() => props.duration ?? props.defaultDuration ?? 3000)

const emit = defineEmits<{ close: [] }>()
const config = useYdConfig()
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')
const items = ref<YdMessageItem[]>([])
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const deadlines = new Map<string, number>()
const remaining = new Map<string, number>()
const holdReasons = new Map<string, Set<'hover' | 'focus'>>()
let sequence = 0

function nextId(): string {
  sequence += 1
  return `yd-message-${Date.now().toString(36)}-${sequence}`
}

function clearTimer(id: string): void {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
  deadlines.delete(id)
  remaining.delete(id)
}

function armTimer(id: string, duration: number): void {
  clearTimer(id)
  if (!Number.isFinite(duration) || duration <= 0) return
  deadlines.set(id, Date.now() + duration)
  timers.set(
    id,
    setTimeout(() => close(id), duration),
  )
}

function pauseTimer(id: string): void {
  const timer = timers.get(id)
  if (!timer) return
  clearTimeout(timer)
  timers.delete(id)
  const deadline = deadlines.get(id)
  deadlines.delete(id)
  if (deadline !== undefined) remaining.set(id, Math.max(0, deadline - Date.now()))
}

function resumeTimer(id: string): void {
  if (timers.has(id)) return
  if (!items.value.some((item) => item.id === id)) {
    remaining.delete(id)
    return
  }
  const left = remaining.get(id)
  if (left === undefined) return
  remaining.delete(id)
  if (left <= 0) {
    close(id)
    return
  }
  deadlines.set(id, Date.now() + left)
  timers.set(
    id,
    setTimeout(() => close(id), left),
  )
}

function close(id: string): void {
  clearTimer(id)
  holdReasons.delete(id)
  items.value = items.value.filter((item) => item.id !== id)
}

function clear(): void {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  deadlines.clear()
  remaining.clear()
  holdReasons.clear()
  items.value = []
}

function open(options: YdMessageOptions | string): string {
  const input: YdMessageOptions =
    typeof options === 'string' ? { message: options } : { ...options }
  const id = input.id ?? nextId()
  const item: YdMessageItem = {
    ...input,
    id,
    tone: input.tone ?? 'info',
    duration: input.duration ?? defaultDelay.value,
    closable: input.closable ?? true,
    showIcon: input.showIcon ?? true,
  }
  const existing = items.value.findIndex((entry) => entry.id === id)
  if (existing >= 0) {
    items.value = items.value.map((entry) => (entry.id === id ? item : entry))
  } else {
    const limit = Math.max(1, Math.floor(props.max))
    const next = [...items.value]
    while (next.length >= limit) {
      const removed = next.shift()
      if (removed) clearTimer(removed.id)
    }
    next.push(item)
    items.value = next
  }
  armTimer(id, item.duration)
  return id
}

function push(tone: YdTone, message: string, title?: string, options?: Partial<YdMessageOptions>): string {
  return open({ ...options, message, title, tone })
}

function hold(id: string, reason: 'hover' | 'focus'): void {
  const reasons = holdReasons.get(id) ?? new Set<'hover' | 'focus'>()
  const first = reasons.size === 0
  reasons.add(reason)
  holdReasons.set(id, reasons)
  if (first) pauseTimer(id)
}

function release(id: string, reason: 'hover' | 'focus'): void {
  const reasons = holdReasons.get(id)
  if (!reasons) return
  reasons.delete(reason)
  if (reasons.size > 0) return
  holdReasons.delete(id)
  resumeTimer(id)
}

function onFocusOut(event: FocusEvent, id: string): void {
  const next = event.relatedTarget
  if (next instanceof Node && (event.currentTarget as HTMLElement).contains(next)) return
  release(id, 'focus')
}

const api: YdMessageApi = {
  open,
  show: open,
  success: (message, title, options) => push('success', message, title, options),
  error: (message, title, options) => push('danger', message, title, options),
  warning: (message, title, options) => push('warning', message, title, options),
  info: (message, title, options) => push('info', message, title, options),
  close,
  dismiss: close,
  clear,
}

defineExpose(api)

onBeforeUnmount(clear)
</script>

<template>
  <YdAlert
    v-if="title || message || $slots.default"
    :tone="tone"
    :title="title"
    :dismissible="closable"
    :show-icon="showIcon"
    @dismiss="emit('close')"
  >
    <slot>{{ message }}</slot>
  </YdAlert>
  <Teleport v-if="items.length > 0" :to="teleportTarget">
    <div class="yd-message-region" aria-live="polite" aria-relevant="additions">
      <div
        v-for="item in items"
        :key="item.id"
        class="yd-message"
        @mouseenter="hold(item.id, 'hover')"
        @mouseleave="release(item.id, 'hover')"
        @focusin="hold(item.id, 'focus')"
        @focusout="onFocusOut($event, item.id)"
      >
        <YdAlert
          :tone="item.tone"
          :title="item.title"
          :dismissible="item.closable"
          :show-icon="item.showIcon"
          @dismiss="close(item.id)"
        >
          {{ item.message }}
        </YdAlert>
      </div>
    </div>
  </Teleport>
</template>