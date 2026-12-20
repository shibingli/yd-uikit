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
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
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
    /** Maximum size per attachment in bytes. | 单个附件大小上限（字节）。 */
    maxAttachmentSize?: number
    /** Maximum number of pending attachments (default 10). | 待发送附件数量上限（默认 10）。 */
    maxAttachmentCount?: number
    /** Maximum total size of pending attachments in bytes (default 20 MiB). | 待发送附件总大小上限（字节，默认 20 MiB）。 */
    maxTotalAttachmentSize?: number
    accept?: string
    height?: string
    /** Multi-line composer (textarea) or single-line composer (input). */
    /** 多行输入（textarea）或单行输入（input）。 */
    multiline?: boolean
    /** Native SSE/WebSocket transport. When set, the panel manages the assistant reply. */
    /** 原生 SSE/WebSocket 传输。设置后由面板管理助手回复。 */
    stream?: ChatStreamOptions
    /** Maximum rendered messages; 0 renders all (default 100). | 最多渲染的消息数；0 表示全部渲染（默认 100）。 */
    windowSize?: number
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
    maxAttachmentCount: 10,
    maxTotalAttachmentSize: 20 * 1024 * 1024,
    accept: 'image/*,.pdf,.txt,.md,.json',
    height: '34rem',
    multiline: true,
    stream: undefined,
    windowSize: 100,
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
const autoId = useId()
const draft = ref('')
const draftAttachments = ref<YdChatAttachment[]>([])
const editingId = ref<string | null>(null)
const editDraft = ref('')
const emptyPrompt = ref(false)
const copiedId = ref<string | null>(null)
const copyStatus = ref<'copied' | 'failed' | ''>('')
const following = ref(true)
const scrollRef = ref<HTMLElement | null>(null)
const loadEarlierRef = ref<HTMLButtonElement | null>(null)
const inputRef = ref<HTMLTextAreaElement | HTMLInputElement | null>(null)
const editRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
let composing = false
let copyTimer: ReturnType<typeof setTimeout> | null = null
const objectUrls = new Set<string>()
const managedStreaming = ref(false)
const reconnecting = ref(false)
const streamStatus = ref<string>('idle')
const activeAssistantId = ref<string | null>(null)
let streamController: ChatStreamController | null = null
let streamDisposers: Array<() => void> = []
let messageSequence = 0
let streamFrame: number | null = null
const streamBuffers = new Map<string, { content: string; reasoning: string }>()

/** Conversations at or above this size render message rows off-screen. | 达到该消息数后，消息行改为离屏渲染。 */
const CHAT_LONG_LIST_THRESHOLD = 50

/** Normalized message window; 0 disables windowing. | 规范化消息窗口；0 表示关闭窗口化。 */
const windowLimit = computed(() => {
  const size = Math.floor(props.windowSize)
  return Number.isFinite(size) && size > 0 ? size : 0
})
/** Explicit window start; null follows the latest window. | 显式窗口起点；null 表示跟随最新窗口。 */
const windowStart = ref<number | null>(null)
/** Start of the latest N messages. | 最近 N 条消息的起点。 */
const latestWindowStart = computed(() =>
  windowLimit.value > 0 ? Math.max(0, messages.value.length - windowLimit.value) : 0,
)
/** First rendered message index. | 首个渲染消息索引。 */
const visibleStart = computed(() => {
  if (windowLimit.value === 0) return 0
  if (following.value || windowStart.value === null) return latestWindowStart.value
  return Math.min(windowStart.value, latestWindowStart.value)
})
const visibleMessages = computed(() => messages.value.slice(visibleStart.value))
/** Maps window indexes back to the original messages. | 将窗口索引映射回原始消息。 */
const indexOffset = computed(() => visibleStart.value)
const hasEarlierMessages = computed(() => visibleStart.value > 0)
const windowedHint = computed(() =>
  t('chat.windowed_hint', { count: visibleMessages.value.length, total: messages.value.length }),
)
watch(windowLimit, () => {
  // A caller-driven window change resets manual expansion. | 调用方调整窗口大小时重置手动展开。
  windowStart.value = null
})
watch(following, (active) => {
  // Returning to the latest window discards a frozen expansion. | 回到最新窗口时丢弃冻结的展开状态。
  if (active) windowStart.value = null
})

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/** Keeps only the basename so errors never echo a full path. | 仅保留文件名，错误信息不会泄露完整路径。 */
function safeFileName(name: string): string {
  const trimmed = name.trim()
  const separator = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  const basename = separator >= 0 ? trimmed.slice(separator + 1) : trimmed
  return basename || 'file'
}

/** Enforces the accept list because the input attribute is only a chooser hint. | 输入框的 accept 只是选择提示，此处执行实际校验。 */
function matchesAccept(file: { name: string; type?: string }, accept: string): boolean {
  const tokens = accept
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
  if (tokens.length === 0) return true
  const name = file.name.toLowerCase()
  const type = (file.type ?? '').toLowerCase()
  return tokens.some((token) => {
    if (token === '*' || token === '*/*') return true
    if (token.startsWith('.')) return name.endsWith(token)
    if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1))
    return type === token
  })
}

let attachmentSequence = 0
/** Collision-free attachment id even without crypto.randomUUID. | 即使没有 crypto.randomUUID 也不会冲突的附件 id。 */
function nextAttachmentId(): string {
  attachmentSequence += 1
  const unique =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return `att-${unique}-${attachmentSequence}`
}

function createOwnedObjectUrl(file: File): string | undefined {
  if (typeof URL.createObjectURL !== 'function') return undefined
  const url = URL.createObjectURL(file)
  if (url) objectUrls.add(url)
  return url
}

function revokeOwnedObjectUrl(url?: string): void {
  if (!url || !url.startsWith('blob:') || !objectUrls.has(url)) return
  objectUrls.delete(url)
  if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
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
  if (event.type === 'reconnect') {
    // A retry is pending; keep the streaming affordance and label it clearly.
    // 重试等待中；保留流式反馈并明确标注。
    reconnecting.value = true
    managedStreaming.value = true
    return
  }
  reconnecting.value = false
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

/** Sums the rendered height of rows about to leave the window. | 累计即将移出窗口的消息行高度。 */
function measureRemovedRows(from: number, to: number): number {
  const element = scrollRef.value
  if (!element) return 0
  let height = 0
  for (const row of element.querySelectorAll<HTMLElement>('.yd-chat-row')) {
    const index = Number(row.dataset.messageIndex)
    if (!Number.isFinite(index) || index < from || index >= to) continue
    height += row.offsetHeight || row.getBoundingClientRect().height || 0
  }
  return height
}

let pendingTrimScroll = 0
/** Subtracts trimmed row height from scrollTop after the DOM updates. | DOM 更新后从 scrollTop 扣除被裁剪行的高度。 */
function compensateTrim(height: number): void {
  if (height <= 0) return
  pendingTrimScroll += height
  void nextTick(() => {
    const element = scrollRef.value
    const total = pendingTrimScroll
    pendingTrimScroll = 0
    if (!element || total <= 0) return
    element.scrollTop = Math.max(0, element.scrollTop - total)
  })
}

/** Reveals the previous window while preserving the reading anchor. | 展开上一窗口消息并保持阅读锚点。 */
async function loadEarlier(): Promise<void> {
  const element = scrollRef.value
  if (!element || !hasEarlierMessages.value || windowLimit.value === 0) return
  const previousHeight = element.scrollHeight
  // Capture the pre-update first-visible index before the window moves.
  // 窗口移动前记录更新前的首个可见索引。
  const firstRevealed = visibleStart.value
  following.value = false
  windowStart.value = Math.max(0, firstRevealed - windowLimit.value)
  await nextTick()
  // Older rows appeared above, so shift the offset by the added height.
  // 更早的消息出现在上方，用新增高度修正滚动偏移。
  const delta = element.scrollHeight - previousHeight
  if (delta > 0) element.scrollTop += delta
  await nextTick()
  // Keep focus on the button while it remains; otherwise stay on the reading anchor.
  // 按钮仍存在时保持焦点，否则保持在阅读锚点所在行。
  const button = loadEarlierRef.value
  if (button) {
    button.focus({ preventScroll: true })
    return
  }
  const focusTarget =
    scrollRef.value?.querySelector<HTMLElement>(
      `.yd-chat-row[data-message-index="${firstRevealed}"]`,
    ) ?? scrollRef.value
  focusTarget?.focus({ preventScroll: true })
}

const lastSignature = computed(() => {
  const last = messages.value[messages.value.length - 1]
  return `${messages.value.length}:${last?.content.length ?? 0}:${last?.reasoning?.length ?? 0}:${last?.status ?? ''}`
})

// Announce a finished answer once instead of streaming every token to screen readers.
// 完成一条回答只播报一次，而不是把每个 token 都交给读屏器。
const completionAnnouncement = computed(() => {
  const last = messages.value[messages.value.length - 1]
  if (!last || last.role !== 'assistant' || last.status !== 'complete') return ''
  return `${roleLabel(last)}: ${last.content}`
})

watch(
  lastSignature,
  () => {
    if (following.value) void nextTick(scrollToBottom)
  },
  { flush: 'post' },
)

watch(
  () => [messages.value[0]?.id ?? '', messages.value.length] as const,
  ([firstId, length], [previousFirstId, previousLength]) => {
    if (length === 0) {
      // An empty conversation always resumes follow mode. | 空会话恢复跟随模式。
      windowStart.value = null
      following.value = true
      return
    }
    if (windowLimit.value === 0) {
      windowStart.value = null
      return
    }
    const limit = windowLimit.value
    const previousLatest = Math.max(0, previousLength - limit)
    const previousStart =
      windowStart.value === null ? previousLatest : Math.min(windowStart.value, previousLatest)
    const previousRendered = previousLength - previousStart
    // A replaced or truncated conversation must not inherit a huge window.
    // 被替换或缩短的会话不得继承过大的窗口。
    if ((previousLength > 0 && firstId !== previousFirstId) || length < previousRendered) {
      windowStart.value = null
      if (following.value) void nextTick(scrollToBottom)
      return
    }
    if (following.value) {
      // Follow mode always pins to the latest window. | 跟随模式始终固定最新窗口。
      windowStart.value = null
      void nextTick(scrollToBottom)
      return
    }
    if (length <= previousLength) return
    // Freeze the window start so appended rows never hide content being read.
    // 冻结窗口起点，追加消息不会隐藏正在阅读的内容。
    const start =
      windowStart.value === null ? previousLatest : Math.min(windowStart.value, previousLatest)
    windowStart.value = start
    const cap = limit * 2
    if (length - start <= cap) return
    // Drop the oldest rows once the window exceeds its hard cap.
    // 窗口超过硬上限后丢弃最旧的消息行。
    const nextStart = length - cap
    compensateTrim(measureRemovedRows(start, nextStart))
    windowStart.value = nextStart
  },
  { flush: 'pre' },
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
  if (event.key !== 'Enter') return
  const withModifier = event.ctrlKey || event.metaKey
  const shouldSubmit = !event.shiftKey && (props.submitOnEnter || withModifier)
  if (shouldSubmit) {
    event.preventDefault()
    submit()
    return
  }
  // A single-line input has no newline; block its implicit form submission.
  // 单行输入无法换行，阻止浏览器隐式提交表单。
  if (!props.multiline) event.preventDefault()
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
  const next = [...draftAttachments.value]
  let totalBytes = next.reduce((sum, item) => sum + (item.size ?? 0), 0)
  for (const file of files) {
    const name = safeFileName(file.name)
    // The picker accept attribute is a hint; enforce the same list here.
    // 选择器的 accept 只是提示，这里执行同样的白名单校验。
    if (!matchesAccept({ name: file.name, type: file.type }, props.accept)) {
      emit('attachment-error', t('chat.upload_hint'))
      continue
    }
    if (next.length >= props.maxAttachmentCount) {
      emit(
        'attachment-error',
        t('chat.attachment_count_limit', { max: props.maxAttachmentCount }),
      )
      break
    }
    if (file.size > props.maxAttachmentSize) {
      // Report the concrete limit instead of the type-support hint.
      // 明确报告超出的大小上限，而不是复用文件类型提示。
      emit(
        'attachment-error',
        t('chat.attachment_too_large', {
          name,
          max: formatFileSize(props.maxAttachmentSize),
        }),
      )
      continue
    }
    if (totalBytes + file.size > props.maxTotalAttachmentSize) {
      emit(
        'attachment-error',
        t('chat.attachment_too_large', {
          name,
          max: formatFileSize(props.maxTotalAttachmentSize),
        }),
      )
      continue
    }
    totalBytes += file.size
    next.push({
      id: nextAttachmentId(),
      name: file.name,
      size: file.size,
      type: file.type,
      url: createOwnedObjectUrl(file),
      uploaded: false,
    })
  }
  emptyPrompt.value = false
  draftAttachments.value = next
  input.value = ''
  void nextTick(resizeInput)
}

function removeAttachment(id: string): void {
  const target = draftAttachments.value.find((item) => item.id === id)
  revokeOwnedObjectUrl(target?.url)
  draftAttachments.value = draftAttachments.value.filter((item) => item.id !== id)
}

async function copyMessage(message: YdChatMessage): Promise<void> {
  const result = await copyText(message.content)
  if (copyTimer) clearTimeout(copyTimer)
  if (!result.ok) {
    // Copy failures must be announced, never reported as success.
    // 复制失败必须播报，绝不能冒充成功。
    copiedId.value = null
    copyStatus.value = 'failed'
    copyTimer = setTimeout(() => {
      copyStatus.value = ''
    }, 1600)
    return
  }
  copiedId.value = message.id
  copyStatus.value = 'copied'
  emit('copy', message)
  copyTimer = setTimeout(() => {
    copiedId.value = null
    copyStatus.value = ''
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
  // Only revoke Blob URLs created by this panel; caller-owned URLs stay valid.
  // 仅回收本面板创建的 Blob URL，调用方自有的 URL 保持可用。
  for (const attachment of draftAttachments.value) revokeOwnedObjectUrl(attachment.url)
  for (const message of messages.value) {
    for (const attachment of message.attachments ?? []) revokeOwnedObjectUrl(attachment.url)
  }
  draftAttachments.value = []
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
  for (const url of objectUrls) {
    if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
  }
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
      aria-live="off"
      tabindex="-1"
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

      <div v-if="hasEarlierMessages" class="flex flex-col items-center gap-1 py-1">
        <button
          ref="loadEarlierRef"
          type="button"
          class="yd-btn"
          data-variant="outline"
          data-tone="neutral"
          data-size="xs"
          data-yd-chat-load-earlier
          :aria-describedby="`yd-chat-window-${autoId}`"
          @click="loadEarlier"
        >
          <YdIcon name="arrow-up" :size="12" decorative />
          {{ t('chat.load_earlier') }}
        </button>
        <span
          :id="`yd-chat-window-${autoId}`"
          class="sr-only"
          aria-live="off"
          data-yd-chat-window-hint
        >
          {{ windowedHint }}
        </span>
      </div>

      <div
        v-for="(message, index) in visibleMessages"
        :key="message.id"
        class="yd-chat-row"
        :data-role="message.role"
        :data-message-index="index + indexOffset"
        tabindex="-1"
      >
        <slot name="avatar" :message="message" :index="index + indexOffset">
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
              {{ reconnecting ? t('chat.reconnecting') : t('chat.streaming') }}
            </span>
            <span v-else-if="message.status === 'error'" class="text-danger" role="status">{{ t('chat.error') }}</span>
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
              <slot name="message" :message="message" :index="index + indexOffset">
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
                :aria-pressed="message.feedback === 'up' ? 'true' : 'false'"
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
                :aria-pressed="message.feedback === 'down' ? 'true' : 'false'"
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
            <slot name="message-actions" :message="message" :index="index + indexOffset" />
          </div>
        </div>
      </div>

      <div v-if="loading || (streamingState && !messages.some((message) => message.status === 'streaming'))" class="flex items-center gap-2 px-1 text-xs text-muted" role="status">
        <YdSpinner :size="13" />
        {{ t('chat.thinking') }}
      </div>
    </div>

    <span class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-yd-chat-announcement="completion">{{ completionAnnouncement }}</span>
    <span class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-yd-chat-announcement="copy">{{ copyStatus === 'copied' ? t('chat.copied') : copyStatus === 'failed' ? t('common.copy_failed') : '' }}</span>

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