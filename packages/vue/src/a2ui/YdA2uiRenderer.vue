<script setup lang="ts">
/*
 * A2UI message renderer. Feed it streamed messages; it processes only new envelopes and
 * renders every surface produced by the agent.
 * A2UI 消息渲染器。传入流式消息；仅处理新增消息并渲染智能体创建的所有表面。
 */
import { createA2uiStore, type A2uiStore } from '@yd-uikit/headless'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useYdI18n } from '../config'
import YdEmptyState from '../components/feedback/YdEmptyState/YdEmptyState.vue'
import YdErrorState from '../components/feedback/YdErrorState/YdErrorState.vue'
import YdSpinner from '../components/primitives/YdSpinner/YdSpinner.vue'
import YdA2uiSurface from './YdA2uiSurface.vue'
import type { A2uiCatalogs, A2uiRenderText } from './runtime'

const props = withDefaults(
  defineProps<{
    messages?: unknown
    store?: A2uiStore
    loading?: boolean
    error?: string
    emptyTitle?: string
    emptyDescription?: string
    ariaLabel?: string
    readonly?: boolean
    /** Host catalogs keyed by catalog id, then component type. | 宿主目录：目录 ID → 组件类型 → 组件。 */
    catalogs?: A2uiCatalogs
    /** Optional renderer for basic Text content. | 基础 Text 内容的可选渲染器。 */
    renderText?: A2uiRenderText
  }>(),
  {
    messages: undefined,
    store: undefined,
    loading: false,
    error: '',
    emptyTitle: '',
    emptyDescription: '',
    ariaLabel: undefined,
    readonly: false,
    catalogs: undefined,
    renderText: undefined,
  },
)

const emit = defineEmits<{
  action: [payload: unknown]
  'function-call': [payload: unknown]
  error: [errors: string[]]
}>()
const { t } = useYdI18n()
const store = props.store ?? createA2uiStore()
const version = ref(store.version)
const internalErrors = ref<string[]>([])
let processed = 0
let firstMessage: unknown = null
let unsubscribe: (() => void) | null = null

onMounted(() => {
  unsubscribe = store.subscribe(() => {
    version.value = store.version
  })
})

onBeforeUnmount(() => {
  unsubscribe?.()
})

const surfaces = computed(() => {
  void version.value
  return store.surfaces
})
// Protocol errors stay raw in the emitted event and logs; the surface shows one localized message.
// 协议错误仍以原文通过事件与日志暴露；界面只显示一条本地化提示。
const resolvedError = computed(
  () => props.error || (internalErrors.value.length > 0 ? t('a2ui.invalid_message') : ''),
)

function messageList(input: unknown): unknown[] {
  if (input === undefined || input === null) return []
  if (Array.isArray(input)) return input
  if (typeof input === 'object' && input !== null && Array.isArray((input as { messages?: unknown }).messages)) {
    return (input as { messages: unknown[] }).messages
  }
  return [input]
}

watch(
  () => props.messages,
  (input) => {
    const list = messageList(input)
    if (list.length === 0) {
      if (processed > 0) store.clear()
      processed = 0
      firstMessage = null
      internalErrors.value = []
      version.value = store.version
      return
    }
    if (list.length < processed || (processed > 0 && list[0] !== firstMessage)) {
      store.clear()
      processed = 0
    }
    firstMessage = list[0]
    if (list.length <= processed) return
    const batch = list.slice(processed)
    const result = store.process(batch)
    processed = list.length
    internalErrors.value = result.errors
    if (result.errors.length > 0) emit('error', result.errors)
    version.value = store.version
  },
  { deep: true, immediate: true },
)

function onAction(payload: unknown): void {
  emit('action', payload)
}

function onFunctionCall(payload: unknown): void {
  emit('function-call', payload)
}

defineExpose({ store, process: (input: unknown) => store.process(input) })
</script>

<template>
  <div class="yd-a2ui flex min-w-0 flex-col gap-3" :aria-label="ariaLabel || t('a2ui.surface')">
    <div v-if="loading" class="flex items-center justify-center gap-2 py-8 text-sm text-muted" role="status">
      <YdSpinner :size="16" />
      {{ t('a2ui.loading') }}
    </div>
    <YdErrorState v-else-if="resolvedError" :description="resolvedError" :retryable="false" compact />
    <YdEmptyState
      v-else-if="surfaces.length === 0"
      icon="bot"
      :title="emptyTitle || t('a2ui.empty')"
      :description="emptyDescription || t('a2ui.empty_description')"
      compact
    />
    <template v-else>
      <YdA2uiSurface
        v-for="surface in surfaces"
        :key="surface.id"
        :store="store"
        :surface-id="surface.id"
        :readonly="readonly"
        :catalogs="catalogs"
        :render-text="renderText"
        @action="onAction"
        @function-call="onFunctionCall"
      />
    </template>
  </div>
</template>