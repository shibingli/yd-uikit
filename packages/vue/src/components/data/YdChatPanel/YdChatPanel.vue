<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * AI conversation surface: messages, streaming, attachments, feedback and a composer.
 * Markdown/A2UI rendering is supplied by a message slot or the markdown entry point.
 * AI 会话界面：消息、流式输出、附件、反馈与输入区。
 * Markdown/A2UI 渲染由消息插槽或 Markdown 入口提供。
 */
import {
  copyText,
  createChatStream,
  formatTime,
  isSafeLinkUrl,
  type ChatStreamController,
  type ChatStreamEvent,
  type ChatStreamOptions,
} from '@yd-uikit/headless'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdChatAttachment, YdChatMessage } from '../../../types'
import YdAvatar from '../../primitives/YdAvatar/YdAvatar.vue'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'

const props = withDefaults(
  defineProps<{
    title?: string
    placeholder?: string
    emptyTitle?: string
    emptyDescription?: string
    suggestions?: string[]
    streaming?: boolean
    loading?: boolean
    error?: string
    disabled?: boolean
    showHeader?: boolean
    showAvatar?: boolean
    showFeedback?: boolean
    allowAttachments?: boolean
    allowRegenerate?: boolean
    /** Show the inline editor for user messages. | 是否显示用户消息的内联编辑器。 */
    allowEdit?: boolean
    allowClear?: boolean
    submitOnEnter?: boolean
    /** Maximum attachment size in bytes. | 附件大小上限（字节）。 */
    maxAttachmentSize?: number
    accept?: string
    height?: string
    /** Multi-line composer (textarea) or single-line composer (input). */
    /** 多行输入（textarea）或单行输入（input）。 */
    multiline?: boolean
    /** Native SSE/WebSocket transport. When set, the panel manages the assistant reply. */
    /** 原生 SSE/WebSocket 传输。设置后由面板管理助手回复。 */
    stream?: ChatStreamOptions
  }>(),
  {
    title: '',
    placeholder: '',
    emptyTitle: '',
    emptyDescription: '',
    suggestions: () => [],
    streaming: false,
    loading: false,
    error: '',
    disabled: false,
    showHeader: true,
    showAvatar: true,
    showFeedback: true,
    allowAttachments: true,
    allowRegenerate: true,
    allowEdit: true,
    allowClear: true,
    submitOnEnter: true,
    maxAttachmentSize: 20 * 1024 * 1024,
    accept: 'image/*,.pdf,.txt,.md,.json',
    height: '34rem',
    multiline: true,
    stream: undefined,
  },
)

const messages = defineModel<YdChatMessage[]>({ default: () => [] })
const thinking = defineModel<boolean>('thinking', { default: false })
const emit = defineEmits<{
  send: [payload: { text: string; attachments: YdChatAttachment[]; thinking: boolean }]
  /** Mirrors React `onThinkingChange`. | 与 React 的 `onThinkingChange` 对齐。 */
  'thinking-change': [enabled: boolean]
  stop: []
  regenerate: [message: YdChatMessage]
  /** Mirrors React `onRetry`. | 与 React 的 `onRetry` 对齐。 */
  retry: [message: YdChatMessage]
  feedback: [message: YdChatMessage, value: 'up' | 'down' | null]
  copy: [message: YdChatMessage]
  /** Mirrors React `onEdit(message, content)`. | 与 React 的 `onEdit(message, content)` 对齐。 */
  edit: [message: YdChatMessage, content: string]
  clear: []
  /** Mirrors React `onAttachmentError`. | 与 React 的 `onAttachmentError` 对齐。 */
  'attachment-error': [message: string]
}>()

const { t } = useYdI18n()
const draft = ref('')
const draftAttachments = ref<YdChatAttachment[]>([])
const editingId = ref<string | null>(null)
const editDraft = ref('')
const emptyPrompt = ref(false)
const copiedId = ref<string | null>(null)
const following = ref(true)
const scrollRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLTextAreaElement | HTMLInputElement | null>(null)
const editRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
let composing = false
let copyTimer: ReturnType<typeof setTimeout> | null = null
const objectUrls = new Set<string>()
const managedStreaming = ref(false)
const streamStatus = ref<string>('idle')
const activeAssistantId = ref<string | null>(null)
let streamController: ChatStreamController | null = null
let streamDisposers: Array<() => void> = []
let messageSequence = 0
let streamFrame: number | null = null
const streamBuffers = new Map<string, { content: string; reasoning: string }>()

/** Conversations at or above this size render message rows off-screen. | 达到该消息数后，消息行改为离屏渲染。 */
const CHAT_LONG_LIST_THRESHOLD = 50

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

function scheduleStreamFlush(): void {
  if (streamFrame !== null) return
  const run = (): void => {
    streamFrame = null
    flushStreamBuffers()
  }
  streamFrame =
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(run)
      : (setTimeout(run, 16) as unknown as number)
}

function flushStreamBuffers(): void {
  if (streamBuffers.size === 0) return
  const pending = new Map(streamBuffers)
  streamBuffers.clear()
  messages.value = messages.value.map((message) => {
    const buffer = pending.get(message.id)
    if (!buffer) return message
    return {
      ...message,
      ...(buffer.content ? { content: `${message.content ?? ''}${buffer.content}` } : {}),
      ...(buffer.reasoning ? { reasoning: `${message.reasoning ?? ''}${buffer.reasoning}` } : {}),
      status: 'streaming',
    }
  })
}

function nextMessageId(role: string): string {
  messageSequence += 1
  return `${role}-${Date.now().toString(36)}-${messageSequence}`
}

function patchMessage(id: string, patch: Partial<YdChatMessage>): void {
  messages.value = messages.value.map((message) =>
    message.id === id ? { ...message, ...patch } : message,
  )
}

function onStreamEvent(event: ChatStreamEvent): void {
  const id = activeAssistantId.value
  if (!id) return
  if (event.type === 'delta' || event.type === 'reasoning') {
    const buffer = streamBuffers.get(id) ?? { content: '', reasoning: '' }
    if (event.type === 'delta') buffer.content += event.text
    else buffer.reasoning += event.text
    streamBuffers.set(id, buffer)
    managedStreaming.value = true
    scheduleStreamFlush()
    return
  }
  // Flush pending text before terminal or replacement events.
  // 终端事件或整段替换前先刷新已缓冲文本。
  flushStreamBuffers()
  if (event.type === 'message') {
    patchMessage(id, { content: event.content, status: 'streaming' })
  } else if (event.type === 'done') {
    patchMessage(id, { status: 'complete' })
    managedStreaming.value = false
    activeAssistantId.value = null
  } else if (event.type === 'error') {
    patchMessage(id, { status: 'error', error: event.message })
    managedStreaming.value = false
    activeAssistantId.value = null
  }
}

function ensureStreamController(): ChatStreamController | null {
  if (streamController) return streamController
  if (!props.stream?.url) return null
  const controller = createChatStream(props.stream)
  streamController = controller
  streamDisposers.push(
    controller.on('event', onStreamEvent),
    controller.on('status', (status) => {
      streamStatus.value = status
      if ((status === 'closed' || status === 'error') && managedStreaming.value) {
        flushStreamBuffers()
        const id = activeAssistantId.value
        if (id) patchMessage(id, { status: status === 'error' ? 'error' : 'complete' })
        managedStreaming.value = false
        activeAssistantId.value = null
      }
    }),
  )
  if (props.stream.transport === 'websocket') controller.connect()
  return controller
}

// Endpoint, transport, parser or header changes must not reuse a stale controller.
// `parse` is compared by reference, so callers should pass a stable callback.
// 端点、传输、解析器或请求头变化时不得复用旧控制器；`parse` 按引用比较，调用方应传入稳定回调。
watch(
  () => [
    props.stream?.url,
    props.stream?.transport,
    props.stream?.withCredentials,
    JSON.stringify(props.stream?.headers ?? {}),
    JSON.stringify(props.stream?.protocols ?? ''),
    props.stream?.parse,
    props.stream?.connectTimeoutMs,
    props.stream?.idleTimeoutMs,
  ],
  () => {
    if (!streamController) return
    if (managedStreaming.value) {
      flushStreamBuffers()
      const id = activeAssistantId.value
      if (id) patchMessage(id, { status: 'complete' })
      managedStreaming.value = false
      activeAssistantId.value = null
    }
    for (const dispose of streamDisposers) dispose()
    streamDisposers = []
    streamController.destroy()
    streamController = null
    streamStatus.value = 'idle'
  },
)

const streamingState = computed(() => props.streaming || managedStreaming.value)

const resolvedTitle = computed(() => props.title || t('chat.label'))
const resolvedPlaceholder = computed(() => props.placeholder || t('chat.placeholder'))
const resolvedEmptyTitle = computed(() => props.emptyTitle || t('chat.empty_title'))
const resolvedEmptyDescription = computed(() => props.emptyDescription || t('chat.empty_description'))
const sendHint = computed(() =>
  props.multiline ? t('chat.send_hint') : t('chat.send_hint_single'),
)
const canSend = computed(
  () =>
    !props.disabled &&
    !streamingState.value &&
    (draft.value.trim().length > 0 || draftAttachments.value.length > 0),
)

function roleLabel(message: YdChatMessage): string {
  const map: Record<string, string> = {
    user: t('chat.you'),
    assistant: t('chat.assistant'),
    system: t('chat.system'),
    tool: t('chat.tool'),
  }
  return map[message.role] ?? message.role
}

function roleIcon(message: YdChatMessage): string {
  if (message.role === 'assistant') return 'bot'
  if (message.role === 'tool') return 'wrench'
  if (message.role === 'system') return 'settings'
  return 'user'
}

function timeLabel(message: YdChatMessage): string {
  if (!message.createdAt) return ''
  return formatTime(message.createdAt)
}

function pinToBottom(element: HTMLElement): void {
  element.scrollTop = element.scrollHeight
  // Long lists use content-visibility; re-pin once off-screen rows expand.
  // 长列表启用 content-visibility，待离屏消息行展开后再贴底一次。
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (scrollRef.value === element) element.scrollTop = element.scrollHeight
    })
  }
}

function scrollToBottom(): void {
  const element = scrollRef.value
  if (!element) return
  pinToBottom(element)
  following.value = true
}

function onScroll(): void {
  const element = scrollRef.value
  if (!element) return
  const distance = element.scrollHeight - element.scrollTop - element.clientHeight
  following.value = distance < 28
}

const lastSignature = computed(() => {
  const last = messages.value[messages.value.length - 1]
  return `${messages.value.length}:${last?.content.length ?? 0}:${last?.reasoning?.length ?? 0}:${last?.status ?? ''}`
})

watch(
  lastSignature,
  () => {
    if (following.value) void nextTick(scrollToBottom)
  },
  { flush: 'post' },
)

watch(
  () => messages.value.length,
  (length) => {
    // External appends must not steal the user's reading position.
    // 外部追加消息不得打断用户当前阅读位置。
    if (length === 0) {
      following.value = true
      return
    }
    if (following.value) void nextTick(scrollToBottom)
  },
)

function resizeInput(): void {
  const element = inputRef.value
  if (!(element instanceof HTMLTextAreaElement)) return
  element.style.height = 'auto'
  element.style.height = `${Math.min(element.scrollHeight, 160)}px`
}

watch(draft, () => {
  emptyPrompt.value = false
  void nextTick(resizeInput)
})

function dispatchSend(text: string, attachments: YdChatAttachment[]): void {
  emptyPrompt.value = false
  emit('send', { text, attachments, thinking: thinking.value })
  if (!props.stream?.url) return
  const userId = nextMessageId('user')
  const assistantId = nextMessageId('assistant')
  const userMessage: YdChatMessage = {
    id: userId,
    role: 'user',
    content: text,
    createdAt: Date.now(),
    status: 'complete',
    attachments: attachments.length > 0 ? attachments : undefined,
  }
  const assistantMessage: YdChatMessage = {
    id: assistantId,
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    status: 'streaming',
  }
  const history = messages.value.map((message) => ({
    role: message.role,
    content: message.content,
  }))
  messages.value = [...messages.value, userMessage, assistantMessage]
  activeAssistantId.value = assistantId
  managedStreaming.value = true
  const controller = ensureStreamController()
  controller?.send({
    text,
    thinking: thinking.value,
    attachments: attachments.map((attachment) => ({
      name: attachment.name,
      type: attachment.type,
      size: attachment.size,
    })),
    messages: history,
  })
}

function submit(): void {
  if (props.disabled || streamingState.value) return
  const text = draft.value.trim()
  if (!text && draftAttachments.value.length === 0) {
    // Keep empty submissions explicit instead of silently doing nothing.
    // 空消息提交给出明确提示，而不是静默忽略。
    emptyPrompt.value = true
    void nextTick(() => inputRef.value?.focus())
    return
  }
  const attachments = [...draftAttachments.value]
  emptyPrompt.value = false
  dispatchSend(text, attachments)
  draft.value = ''
  draftAttachments.value = []
  editingId.value = null
  following.value = true
  void nextTick(() => {
    scrollToBottom()
    resizeInput()
    inputRef.value?.focus()
  })
}

function submitSuggestion(text: string): void {
  if (props.disabled || streamingState.value) return
  dispatchSend(text, [])
  following.value = true
}

function toggleThinking(): void {
  thinking.value = !thinking.value
  emit('thinking-change', thinking.value)
}

function stopStreaming(): void {
  streamController?.close()
  flushStreamBuffers()
  const id = activeAssistantId.value
  if (id) patchMessage(id, { status: 'complete' })
  activeAssistantId.value = null
  managedStreaming.value = false
  emit('stop')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing || composing || event.keyCode === 229) return
  const withModifier = event.ctrlKey || event.metaKey
  if (event.key === 'Enter') {
    if (event.shiftKey) return
    if (props.submitOnEnter || withModifier) {
      event.preventDefault()
      submit()
    }
  }
}

function onCompositionStart(): void {
  composing = true
}

function onCompositionEnd(): void {
  composing = false
}

function triggerAttach(): void {
  fileInputRef.value?.click()
}

function onFiles(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  for (const file of files) {
    if (file.size > props.maxAttachmentSize) {
      // Report the concrete limit instead of the type-support hint.
      // 明确报告超出的大小上限，而不是复用文件类型提示。
      emit(
        'attachment-error',
        t('chat.attachment_too_large', {
          name: file.name,
          max: formatFileSize(props.maxAttachmentSize),
        }),
      )
      continue
    }
    emptyPrompt.value = false
    const url = URL.createObjectURL(file)
    objectUrls.add(url)
    draftAttachments.value.push({
      id:
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      size: file.size,
      type: file.type,
      url,
      uploaded: false,
    })
  }
  input.value = ''
  void nextTick(resizeInput)
}

function removeAttachment(id: string): void {
  const target = draftAttachments.value.find((item) => item.id === id)
  if (target?.url?.startsWith('blob:')) {
    URL.revokeObjectURL(target.url)
    objectUrls.delete(target.url)
  }
  draftAttachments.value = draftAttachments.value.filter((item) => item.id !== id)
}

async function copyMessage(message: YdChatMessage): Promise<void> {
  const result = await copyText(message.content)
  if (!result.ok) return
  copiedId.value = message.id
  emit('copy', message)
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copiedId.value = null
  }, 1600)
}

function toggleFeedback(message: YdChatMessage, value: 'up' | 'down'): void {
  const next = message.feedback === value ? null : value
  messages.value = messages.value.map((item) =>
    item.id === message.id ? { ...item, feedback: next } : item,
  )
  emit('feedback', { ...message, feedback: next }, next)
}

function startEdit(message: YdChatMessage): void {
  editingId.value = message.id
  editDraft.value = message.content
  void nextTick(() => {
    const target = editRef.value as unknown as HTMLTextAreaElement[] | HTMLTextAreaElement | null
    const element = Array.isArray(target) ? target[0] : target
    element?.focus()
  })
}

function saveEdit(message: YdChatMessage): void {
  const content = editDraft.value.trim()
  if (!content) return
  emit('edit', message, content)
  editingId.value = null
  editDraft.value = ''
}

function cancelEdit(): void {
  editingId.value = null
  editDraft.value = ''
}

function clearChat(): void {
  emit('clear')
}

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
  // Persist the last buffered tokens and close the active assistant message before teardown.
  // 卸载前提交最后一批缓冲 token，并结束活动助手消息。
  flushStreamBuffers()
  if (activeAssistantId.value) {
    patchMessage(activeAssistantId.value, { status: 'complete' })
    activeAssistantId.value = null
  }
  managedStreaming.value = false
  if (streamFrame !== null) {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(streamFrame)
    else clearTimeout(streamFrame)
    streamFrame = null
  }
  for (const dispose of streamDisposers) dispose()
  streamDisposers = []
  streamController?.destroy()
  streamController = null
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls.clear()
})

defineExpose({ scrollToBottom, focus: () => inputRef.value?.focus(), submit })
</script>

<template>
  <section class="yd-chat" v-yd-style="{ height }" :aria-label="resolvedTitle">
    <header v-if="showHeader" class="yd-chat-header">
      <slot name="header">
        <div class="min-w-0">
          <h2 class="truncate text-sm font-semibold text-foreground">{{ resolvedTitle }}</h2>
          <p class="text-[11px] text-subtle">{{ t('chat.message_count', { count: messages.length }) }}</p>
        </div>
      </slot>
      <div class="flex items-center gap-1">
        <slot name="header-actions" />
        <YdButton
          v-if="allowClear && messages.length > 0"
          variant="ghost"
          tone="neutral"
          size="sm"
          icon="trash"
          icon-only
          :aria-label="t('chat.clear')"
          :title="t('chat.clear')"
          @click="clearChat"
        />
      </div>
    </header>

    <div
      ref="scrollRef"
      class="yd-chat-messages"
      :data-long-list="messages.length >= CHAT_LONG_LIST_THRESHOLD ? 'true' : undefined"
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
      @scroll.passive="onScroll"
    >
      <div v-if="messages.length === 0" class="m-auto max-w-lg text-center">
        <slot name="empty">
          <span class="mx-auto grid size-11 place-items-center rounded-full bg-primary-soft text-primary" aria-hidden="true">
            <YdIcon name="bot" :size="22" decorative />
          </span>
          <p class="mt-3 text-sm font-semibold text-foreground">{{ resolvedEmptyTitle }}</p>
          <p class="mt-1 text-xs text-muted">{{ resolvedEmptyDescription }}</p>
          <div v-if="suggestions.length > 0" class="mt-4">
            <p class="mb-2 text-[11px] font-medium text-subtle">{{ t('chat.suggestions') }}</p>
            <div class="yd-chat-suggestions justify-center">
              <button
                v-for="suggestion in suggestions"
                :key="suggestion"
                type="button"
                class="yd-chat-suggestion"
                :disabled="disabled || streamingState"
                @click="submitSuggestion(suggestion)"
              >
                {{ suggestion }}
              </button>
            </div>
          </div>
        </slot>
      </div>

      <div
        v-for="(message, index) in messages"
        :key="message.id"
        class="yd-chat-row"
        :data-role="message.role"
      >
        <slot name="avatar" :message="message" :index="index">
          <YdAvatar
            v-if="showAvatar"
            size="sm"
            :icon="roleIcon(message)"
            :name="message.role === 'assistant' ? 'AI' : ''"
            :alt="roleLabel(message)"
          />
        </slot>
        <div class="yd-chat-content">
          <div class="yd-chat-meta">
            <span class="font-medium text-muted">{{ roleLabel(message) }}</span>
            <span v-if="timeLabel(message)">{{ timeLabel(message) }}</span>
            <span v-if="message.status === 'streaming'" class="inline-flex items-center gap-1 text-primary">
              <YdSpinner :size="10" decorative />
              {{ t('chat.streaming') }}
            </span>
            <span v-else-if="message.status === 'error'" class="text-danger">{{ t('chat.error') }}</span>
          </div>

          <details
            v-if="message.reasoning"
            class="yd-chat-reasoning"
            :open="message.status === 'streaming'"
          >
            <summary class="yd-chat-reasoning-summary">
              <YdIcon name="brain" :size="13" decorative />
              <span>{{ message.status === 'streaming' ? t('chat.reasoning_streaming') : t('chat.reasoning') }}</span>
              <YdSpinner v-if="message.status === 'streaming'" :size="11" decorative />
            </summary>
            <div class="yd-chat-reasoning-body">
              <slot name="reasoning" :message="message">{{ message.reasoning }}</slot>
            </div>
          </details>

          <div class="yd-chat-bubble">
            <div v-if="editingId === message.id" class="flex flex-col gap-2">
              <textarea
                ref="editRef"
                v-model="editDraft"
                class="yd-textarea min-h-24 text-sm"
                :aria-label="t('chat.edit')"
                @keydown.ctrl.enter.prevent="saveEdit(message)"
                @keydown.esc.prevent="cancelEdit"
              />
              <div class="flex justify-end gap-1.5">
                <YdButton size="xs" variant="ghost" tone="neutral" @click="cancelEdit">
                  {{ t('chat.cancel_edit') }}
                </YdButton>
                <YdButton size="xs" :disabled="!editDraft.trim()" @click="saveEdit(message)">
                  {{ t('chat.save_edit') }}
                </YdButton>
              </div>
            </div>
            <template v-else>
              <slot name="message" :message="message" :index="index">
                <div class="whitespace-pre-wrap">{{ message.content }}<span v-if="message.status === 'streaming'" class="yd-chat-cursor" aria-hidden="true" /></div>
              </slot>
              <div v-if="message.a2ui?.length" class="mt-2">
                <slot name="a2ui" :message="message" />
              </div>
              <div v-if="message.error" class="mt-2 flex flex-wrap items-center gap-2 rounded-control bg-danger-soft px-2 py-1.5 text-xs text-danger">
                <span>{{ message.error }}</span>
                <button type="button" class="underline" @click="emit('retry', message)">{{ t('chat.retry') }}</button>
              </div>
              <div v-if="message.attachments?.length" class="mt-2 flex flex-wrap gap-1.5">
                <span v-for="attachment in message.attachments" :key="attachment.id" class="yd-tag">
                  <YdIcon :name="attachment.type?.startsWith('image/') ? 'image' : 'file-text'" :size="12" decorative />
                  <a v-if="attachment.url && isSafeLinkUrl(attachment.url)" :href="attachment.url" target="_blank" rel="noopener noreferrer" class="truncate max-w-48">{{ attachment.name }}</a>
                  <span v-else class="truncate max-w-48">{{ attachment.name }}</span>
                </span>
              </div>
              <div v-if="message.citations?.length" class="mt-2 border-t border-border pt-1.5">
                <p class="mb-1 text-[11px] font-medium text-subtle">{{ t('chat.citations') }}</p>
                <ol class="flex flex-col gap-0.5 text-xs">
                  <li v-for="(citation, citationIndex) in message.citations" :key="citationIndex">
                    <a v-if="citation.url && isSafeLinkUrl(citation.url)" :href="citation.url" target="_blank" rel="noopener noreferrer" class="text-primary underline">
                      [{{ citationIndex + 1 }}] {{ citation.title }}
                    </a>
                    <span v-else>[{{ citationIndex + 1 }}] {{ citation.title }}</span>
                  </li>
                </ol>
              </div>
            </template>
          </div>

          <div v-if="editingId !== message.id" class="yd-chat-actions">
            <YdButton
              variant="ghost"
              tone="neutral"
              size="xs"
              icon-only
              :icon="copiedId === message.id ? 'check' : 'copy'"
              :aria-label="t('chat.copy')"
              :title="t('chat.copy')"
              @click="copyMessage(message)"
            />
            <template v-if="showFeedback">
              <YdButton
                variant="ghost"
                :tone="message.feedback === 'up' ? 'success' : 'neutral'"
                size="xs"
                icon-only
                icon="thumbs-up"
                :aria-label="t('chat.feedback_helpful')"
                :title="t('chat.feedback_helpful')"
                @click="toggleFeedback(message, 'up')"
              />
              <YdButton
                variant="ghost"
                :tone="message.feedback === 'down' ? 'danger' : 'neutral'"
                size="xs"
                icon-only
                icon="thumbs-down"
                :aria-label="t('chat.feedback_not_helpful')"
                :title="t('chat.feedback_not_helpful')"
                @click="toggleFeedback(message, 'down')"
              />
            </template>
            <YdButton
              v-if="allowRegenerate && message.role === 'assistant'"
              variant="ghost"
              tone="neutral"
              size="xs"
              icon-only
              icon="refresh-cw"
              :aria-label="t('chat.regenerate')"
              :title="t('chat.regenerate')"
              :disabled="streamingState"
              @click="emit('regenerate', message)"
            />
            <YdButton
              v-if="allowEdit && message.role === 'user'"
              variant="ghost"
              tone="neutral"
              size="xs"
              icon-only
              icon="pencil"
              :aria-label="t('chat.edit')"
              :title="t('chat.edit')"
              @click="startEdit(message)"
            />
            <slot name="message-actions" :message="message" :index="index" />
          </div>
        </div>
      </div>

      <div v-if="loading || (streamingState && !messages.some((message) => message.status === 'streaming'))" class="flex items-center gap-2 px-1 text-xs text-muted" role="status">
        <YdSpinner :size="13" />
        {{ t('chat.thinking') }}
      </div>
    </div>

    <button
      v-if="!following && messages.length > 0"
      type="button"
      class="yd-btn mx-auto -mt-8 mb-1"
      data-variant="outline"
      data-tone="neutral"
      data-size="xs"
      @click="scrollToBottom"
    >
      <YdIcon name="arrow-down" :size="12" decorative />
      {{ t('chat.scroll_to_bottom') }}
    </button>

    <p v-if="error" class="mx-3 mt-2 rounded-control bg-danger-soft px-2.5 py-1.5 text-xs text-danger" role="alert">
      {{ error }}
    </p>

    <form class="yd-chat-composer" @submit.prevent="submit">
      <div v-if="draftAttachments.length > 0" class="yd-chat-attachments">
        <span v-for="attachment in draftAttachments" :key="attachment.id" class="yd-tag">
          <YdIcon :name="attachment.type?.startsWith('image/') ? 'image' : 'file-text'" :size="12" decorative />
          <span class="max-w-40 truncate">{{ attachment.name }}</span>
          <button
            type="button"
            class="text-subtle"
            :aria-label="t('chat.remove_attachment', { name: attachment.name })"
            @click="removeAttachment(attachment.id)"
          >
            <YdIcon name="x" :size="11" decorative />
          </button>
        </span>
      </div>
      <div class="yd-chat-input-wrap">
        <input
          v-if="allowAttachments"
          ref="fileInputRef"
          type="file"
          class="hidden"
          multiple
          :accept="accept"
          @change="onFiles"
        />
        <button
          v-if="allowAttachments"
          type="button"
          class="yd-page-btn shrink-0 self-center"
          :aria-label="t('chat.attach')"
          :title="t('chat.attach')"
          :disabled="disabled"
          @click="triggerAttach"
        >
          <YdIcon name="paperclip" :size="16" decorative />
        </button>
        <button
          type="button"
          class="yd-chat-thinking"
          :data-active="thinking ? 'true' : undefined"
          :aria-pressed="thinking ? 'true' : 'false'"
          :aria-label="thinking ? t('chat.thinking_on') : t('chat.thinking_off')"
          :title="t('chat.thinking_toggle')"
          :disabled="disabled"
          @click="toggleThinking"
        >
          <YdIcon name="brain" :size="14" decorative />
          <span class="yd-chat-thinking-label">{{ t('chat.thinking_toggle') }}</span>
        </button>
        <textarea
          v-if="multiline"
          ref="inputRef"
          v-model="draft"
          class="yd-chat-input"
          rows="1"
          :placeholder="resolvedPlaceholder"
          :aria-label="resolvedPlaceholder"
          :disabled="disabled"
          @keydown="onKeydown"
          @compositionstart="onCompositionStart"
          @compositionend="onCompositionEnd"
        />
        <input
          v-else
          ref="inputRef"
          v-model="draft"
          class="yd-chat-input"
          type="text"
          :placeholder="resolvedPlaceholder"
          :aria-label="resolvedPlaceholder"
          :disabled="disabled"
          @keydown="onKeydown"
          @compositionstart="onCompositionStart"
          @compositionend="onCompositionEnd"
        />
        <YdButton
          v-if="streamingState"
          variant="soft"
          tone="danger"
          size="sm"
          icon="circle-stop"
          :aria-label="t('chat.stop')"
          :title="t('chat.stop')"
          @click="stopStreaming"
        >
          {{ t('chat.stop') }}
        </YdButton>
        <YdButton
          v-else
          type="submit"
          size="sm"
          icon="send"
          :disabled="!canSend"
          :aria-label="t('chat.send')"
          :title="t('chat.send')"
        >
          {{ t('chat.send') }}
        </YdButton>
      </div>
      <p v-if="emptyPrompt" class="text-[11px] text-danger" role="alert">
        {{ t('chat.empty_prompt') }}
      </p>
      <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-subtle">
        <span class="min-w-0 break-words">{{ t('chat.input_hint') }} · {{ sendHint }}</span>
        <slot name="composer-actions" />
      </div>
    </form>
  </section>
</template>