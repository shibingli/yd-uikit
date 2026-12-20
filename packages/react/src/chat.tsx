/*
 * React AI conversation panel. Message rendering is injectable so Markdown or A2UI can be used.
 * React AI 会话面板。消息渲染可注入，以支持 Markdown 或 A2UI。
 */
import {
  copyText,
  createChatStream,
  cx,
  formatTime,
  isSafeLinkUrl,
  type ChatStreamController,
  type ChatStreamEvent,
  type ChatStreamOptions,
} from '@yd-uikit/headless'
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { YdAvatar, YdButton, YdSpinner, YdTag } from './primitives'
import { YdIcon } from './icon'
import { useYdI18n } from './provider'
import { useYdDomStyle, useYdIsomorphicLayoutEffect } from './style'
import type { YdChatAttachment, YdChatMessage } from './types'

/** Conversations at or above this size render message rows off-screen. | 达到该消息数后，消息行改为离屏渲染。 */
const CHAT_LONG_LIST_THRESHOLD = 50
/** Latest messages rendered by default; `0` disables windowing. | 默认渲染的最近消息数；`0` 表示关闭窗口化。 */
const DEFAULT_CHAT_WINDOW_SIZE = 100
/** Hard bound for append-driven growth, as a multiple of the window size. | 追加导致窗口增长的硬上限，按窗口大小的倍数计。 */
const CHAT_WINDOW_HARD_CAP_FACTOR = 2
/** Default attachment count cap. | 默认附件数量上限。 */
const DEFAULT_MAX_ATTACHMENT_COUNT = 10
/** Default total attachment budget (20 MiB). | 默认附件总大小预算（20 MiB）。 */
const DEFAULT_MAX_TOTAL_ATTACHMENT_SIZE = 20 * 1024 * 1024
/** Default picker hint and enforced allowlist. | 默认选择提示与实际强制的白名单。 */
const DEFAULT_ACCEPT = 'image/*,.pdf,.txt,.md,.json'

/**
 * Reading window frozen while the reader is scrolled away from the latest message.
 * `budget` is the largest number of rendered rows before oldest rows are trimmed.
 *
 * 读者离开最新消息后冻结的阅读窗口。
 * `budget` 是裁剪最旧行前允许渲染的最大行数。
 */
interface ChatFrozenWindow {
  conversationId: string
  start: number
  budget: number
}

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

export interface YdChatPanelProps {
  messages: YdChatMessage[]
  streaming?: boolean
  loading?: boolean
  error?: string
  title?: string
  placeholder?: string
  /** Empty-state heading override. | 空状态标题覆盖。 */
  emptyTitle?: string
  /** Empty-state description override. | 空状态描述覆盖。 */
  emptyDescription?: string
  /** Show the panel header (default true). | 是否显示面板头部（默认 true）。 */
  showHeader?: boolean
  height?: string
  suggestions?: string[]
  /** Multi-line composer (default) or single-line composer. | 多行（默认）或单行输入框。 */
  multiline?: boolean
  /** Whether Enter submits; false keeps Enter for newlines and uses Ctrl/Cmd+Enter. | Enter 是否提交；为 false 时 Enter 换行，仅 Ctrl/Cmd+Enter 提交。 */
  submitOnEnter?: boolean
  thinking?: boolean
  /** Mirrors the Vue `thinking-change` event. | 与 Vue 的 `thinking-change` 事件对齐。 */
  onThinkingChange?: (enabled: boolean) => void
  /** Required for the native stream mode to append and patch messages. */
  /** 原生流模式下追加与更新消息所必需。 */
  onMessagesChange?: (messages: YdChatMessage[]) => void
  stream?: ChatStreamOptions
  showFeedback?: boolean
  showAvatar?: boolean
  allowAttachments?: boolean
  allowRegenerate?: boolean
  /** Show the inline editor for user messages. | 是否显示用户消息的内联编辑器。 */
  allowEdit?: boolean
  allowClear?: boolean
  /** Maximum size per attachment in bytes. | 单个附件大小上限（字节）。 */
  maxAttachmentSize?: number
  /** Maximum number of pending attachments (default 10). | 待发送附件数量上限（默认 10）。 */
  maxAttachmentCount?: number
  /** Maximum total size of pending attachments in bytes (default 20 MiB). | 待发送附件总大小上限（字节，默认 20 MiB）。 */
  maxTotalAttachmentSize?: number
  /** File picker hint and enforced MIME/extension allowlist. | 文件选择提示与强制的 MIME/扩展名白名单。 */
  accept?: string
  disabled?: boolean
  renderMessage?: (message: YdChatMessage, index: number) => ReactNode
  renderReasoning?: (message: YdChatMessage) => ReactNode
  renderA2ui?: (messages: unknown[], message: YdChatMessage) => ReactNode
  /**
   * Render the header content, replacing the default title and message count.
   * The context exposes the resolved title and the full message list.
   *
   * 渲染头部内容，替换默认标题与消息数。
   * 上下文提供解析后的标题与完整消息列表。
   */
  renderHeader?: (context: { title: string; messages: YdChatMessage[] }) => ReactNode
  /** Render extra header actions before the clear button. | 在清空按钮前渲染额外的头部操作。 */
  renderHeaderActions?: () => ReactNode
  /** Render the empty state, replacing the default illustration and copy. | 渲染空状态，替换默认插画与文案。 */
  renderEmpty?: () => ReactNode
  /** Render a custom avatar, replacing the default avatar. | 渲染自定义头像，替换默认头像。 */
  renderAvatar?: (message: YdChatMessage, index: number) => ReactNode
  /** Append custom actions after the default message toolbar. | 在默认消息工具栏之后追加自定义操作。 */
  renderMessageActions?: (message: YdChatMessage, index: number) => ReactNode
  /** Append custom content after the composer hint. | 在输入区提示之后追加自定义内容。 */
  renderComposerActions?: () => ReactNode
  /**
   * Number of latest messages rendered at once; `0` renders all messages (default 100).
   * 一次渲染的最近消息数；`0` 表示全部渲染（默认 100）。
   */
  windowSize?: number
  onSend?: (payload: { text: string; attachments: YdChatAttachment[]; thinking: boolean }) => void
  onStop?: () => void
  /** Regenerate an assistant answer. | 重新生成助手回答。 */
  onRegenerate?: (message: YdChatMessage) => void
  /**
   * Save an edited user message; mirrors the Vue `edit` event.
   * The inline editor closes even when omitted.
   * 保存编辑后的用户消息，与 Vue 的 `edit` 事件对齐；省略时编辑器仍会关闭。
   */
  onEdit?: (message: YdChatMessage, content: string) => void
  /**
   * Retry a failed message; mirrors the Vue `retry` event.
   * Falls back to `onRegenerate` when omitted for backward compatibility.
   * 重试失败的消息，与 Vue 的 `retry` 事件对齐；省略时回退到 `onRegenerate` 以保持兼容。
   */
  onRetry?: (message: YdChatMessage) => void
  onFeedback?: (message: YdChatMessage, value: 'up' | 'down' | null) => void
  onClear?: () => void
  onCopy?: (message: YdChatMessage) => void
  /** Mirrors the Vue `attachment-error` event. | 与 Vue 的 `attachment-error` 事件对齐。 */
  onAttachmentError?: (message: string) => void
  className?: string
}

export function YdChatPanel({
  messages,
  streaming = false,
  loading = false,
  error = '',
  title,
  placeholder,
  emptyTitle = '',
  emptyDescription = '',
  showHeader = true,
  height = '34rem',
  suggestions = [],
  multiline = true,
  submitOnEnter = true,
  thinking: controlledThinking,
  onThinkingChange,
  onMessagesChange,
  stream,
  showFeedback = true,
  showAvatar = true,
  allowAttachments = true,
  allowRegenerate = true,
  allowEdit = true,
  allowClear = true,
  maxAttachmentSize = 20 * 1024 * 1024,
  maxAttachmentCount = DEFAULT_MAX_ATTACHMENT_COUNT,
  maxTotalAttachmentSize = DEFAULT_MAX_TOTAL_ATTACHMENT_SIZE,
  accept = DEFAULT_ACCEPT,
  disabled = false,
  renderMessage,
  renderReasoning,
  renderA2ui,
  renderHeader,
  renderHeaderActions,
  renderEmpty,
  renderAvatar,
  renderMessageActions,
  renderComposerActions,
  windowSize = DEFAULT_CHAT_WINDOW_SIZE,
  onSend,
  onStop,
  onRegenerate,
  onEdit,
  onRetry,
  onFeedback,
  onClear,
  onCopy,
  onAttachmentError,
  className,
}: YdChatPanelProps) {
  const { t } = useYdI18n()
  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<YdChatAttachment[]>([])
  const [following, setFollowing] = useState(true)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | ''>('')
  const [feedbackOverrides, setFeedbackOverrides] = useState<Record<string, 'up' | 'down' | null>>({})
  const [internalThinking, setInternalThinking] = useState(false)
  const [managedStreaming, setManagedStreaming] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [emptyPrompt, setEmptyPrompt] = useState(false)
  const [frozenWindow, setFrozenWindow] = useState<ChatFrozenWindow | null>(null)
  const thinking = controlledThinking ?? internalThinking
  const chatRef = useRef<HTMLElement | null>(null)
  useYdDomStyle(chatRef, { height })
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const loadEarlierRef = useRef<HTMLButtonElement | null>(null)
  const pendingWindowReveal = useRef<{ scrollHeight: number; nextStartIndex: number } | null>(null)
  const rowHeights = useRef(new Map<string, number>())
  const previousWindowStart = useRef<number | null>(null)
  const previousConversationId = useRef('')
  const totalMessageCount = messages.length
  const windowLimit = Number.isFinite(windowSize) ? Math.max(0, Math.floor(windowSize)) : 0
  const conversationId = messages[0]?.id ?? ''
  // Latest window plus the hard bound applied to append-driven growth.
  // 最新窗口以及追加导致增长的硬上限。
  const hardCapRows = windowLimit > 0 ? windowLimit * CHAT_WINDOW_HARD_CAP_FACTOR : 0
  const latestWindowStart = windowLimit > 0 ? Math.max(0, totalMessageCount - windowLimit) : 0
  // Freeze the reading window while scrolled up so appends never remove a visible row.
  // A different conversation invalidates the frozen window immediately.
  // 向上滚动时冻结阅读窗口，追加消息绝不移除可见行。
  // 会话变化会立即作废冻结窗口。
  const activeFrozenWindow =
    !following && frozenWindow && frozenWindow.conversationId === conversationId
      ? frozenWindow
      : null
  const frozenRowBudget = activeFrozenWindow
    ? Math.max(hardCapRows, activeFrozenWindow.budget)
    : hardCapRows
  const frozenWindowStart = activeFrozenWindow
    ? Math.min(activeFrozenWindow.start, latestWindowStart)
    : latestWindowStart
  // Explicit expansion may exceed the cap; only appends beyond the frozen budget trim rows.
  // 显式展开可以超过上限；仅当追加超出自冻结预算时才裁剪最旧的行。
  const windowStartIndex =
    activeFrozenWindow && windowLimit > 0
      ? Math.max(frozenWindowStart, totalMessageCount - frozenRowBudget)
      : latestWindowStart
  const visibleMessages = windowStartIndex > 0 ? messages.slice(windowStartIndex) : messages
  const inputRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const editRef = useRef<HTMLTextAreaElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const composing = useRef(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const objectUrls = useRef(new Set<string>())
  const messagesRef = useRef(messages)
  const activeAssistant = useRef<string | null>(null)
  const streamRef = useRef<ChatStreamController | null>(null)
  const streamBuffers = useRef(new Map<string, { content: string; reasoning: string }>())
  const streamFrame = useRef<number | null>(null)
  const onMessagesChangeRef = useRef(onMessagesChange)
  const conversationIdRef = useRef<string | null>(null)
  // Sync the callback in an effect instead of during render to stay safe under concurrent rendering.
  // 在副作用中同步回调，而不是在渲染期写入，从而在并发渲染下保持安全。
  useEffect(() => {
    onMessagesChangeRef.current = onMessagesChange
  }, [onMessagesChange])
  useEffect(() => {
    if (conversationIdRef.current === conversationId) return
    // A replacement conversation starts at the latest window and follows again.
    // 替换后的会话从最新窗口开始并恢复贴底。
    conversationIdRef.current = conversationId
    setFrozenWindow(null)
    setFollowing(true)
  }, [conversationId])
  const isStreaming = streaming || managedStreaming
  useEffect(() => {
    if (editingId) editRef.current?.focus()
  }, [editingId])
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])
  // Drop optimistic overrides once the parent echoes them back or the message is gone.
  // 父组件回传新值或消息被移除后，丢弃本地乐观覆盖。
  useEffect(() => {
    setFeedbackOverrides((previous) => {
      const entries = Object.entries(previous)
      if (entries.length === 0) return previous
      const next: Record<string, 'up' | 'down' | null> = {}
      let changed = false
      for (const [id, value] of entries) {
        const target = messages.find((item) => item.id === id)
        if (!target || (target.feedback ?? null) === value) {
          changed = true
          continue
        }
        next[id] = value
      }
      return changed ? next : previous
    })
  }, [messages])
  const updateMessages = (next: YdChatMessage[]) => {
    messagesRef.current = next
    onMessagesChangeRef.current?.(next)
  }
  const feedbackOf = (message: YdChatMessage): 'up' | 'down' | null =>
    message.id in feedbackOverrides ? feedbackOverrides[message.id] ?? null : message.feedback ?? null
  const patchStreamedMessage = (id: string, patch: Partial<YdChatMessage>) => {
    updateMessages(
      messagesRef.current.map((message) => (message.id === id ? { ...message, ...patch } : message)),
    )
  }
  const flushStreamBuffers = () => {
    if (streamBuffers.current.size === 0) return
    const pending = new Map(streamBuffers.current)
    streamBuffers.current.clear()
    updateMessages(
      messagesRef.current.map((message) => {
        const buffer = pending.get(message.id)
        if (!buffer) return message
        return {
          ...message,
          ...(buffer.content ? { content: `${message.content ?? ''}${buffer.content}` } : {}),
          ...(buffer.reasoning ? { reasoning: `${message.reasoning ?? ''}${buffer.reasoning}` } : {}),
          status: 'streaming',
        }
      }),
    )
  }
  const scheduleStreamFlush = () => {
    if (streamFrame.current !== null) return
    const run = () => {
      streamFrame.current = null
      flushStreamBuffers()
    }
    streamFrame.current =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(run)
        : (setTimeout(run, 16) as unknown as number)
  }
  const lastSignature = (() => {
    const last = messages[messages.length - 1]
    return `${messages.length}:${last?.content.length ?? 0}:${last?.reasoning?.length ?? 0}:${last?.status ?? ''}`
  })()

  const streamHeadersKey = JSON.stringify(stream?.headers ?? {})
  const streamProtocolsKey = JSON.stringify(stream?.protocols ?? '')
  // Rebuild for every transport-affecting option. `parse` is compared by reference:
  // pass a stable callback, otherwise each parent render reconnects the stream.
  // 所有影响传输的配置都会触发重建。`parse` 按引用比较：请传入稳定回调，
  // 否则父组件每次渲染都会重连数据流。
  useEffect(() => {
    if (!stream?.url) return
    const controller = createChatStream(stream)
    streamRef.current = controller
    const dispose = controller.on('event', (event: ChatStreamEvent) => {
      if (event.type === 'reconnect') {
        // A retry is pending; keep the streaming affordance and label it clearly.
        // 重试等待中；保留流式反馈并明确标注。
        setReconnecting(true)
        setManagedStreaming(true)
        return
      }
      setReconnecting(false)
      const id = activeAssistant.current
      if (!id) return
      if (event.type === 'delta' || event.type === 'reasoning') {
        const buffer = streamBuffers.current.get(id) ?? { content: '', reasoning: '' }
        if (event.type === 'delta') buffer.content += event.text
        else buffer.reasoning += event.text
        streamBuffers.current.set(id, buffer)
        setManagedStreaming(true)
        scheduleStreamFlush()
        return
      }
      // Flush pending text before terminal or replacement events.
      // 终端事件或整段替换前先刷新已缓冲文本。
      flushStreamBuffers()
      if (event.type === 'message') {
        patchStreamedMessage(id, { content: event.content, status: 'streaming' })
      } else if (event.type === 'done') {
        patchStreamedMessage(id, { status: 'complete' })
        setManagedStreaming(false)
        activeAssistant.current = null
      } else if (event.type === 'error') {
        patchStreamedMessage(id, { status: 'error', error: event.message })
        setManagedStreaming(false)
        activeAssistant.current = null
      }
    })
    if (stream.transport === 'websocket') controller.connect()
    const disposeStatus = controller.on('status', (status) => {
      if ((status === 'closed' || status === 'error') && activeAssistant.current) {
        flushStreamBuffers()
        const id = activeAssistant.current
        if (id) patchStreamedMessage(id, { status: status === 'error' ? 'error' : 'complete' })
        activeAssistant.current = null
        setManagedStreaming(false)
      }
    })
    return () => {
      dispose()
      disposeStatus()
      controller.destroy()
      if (streamRef.current === controller) streamRef.current = null
      if (streamFrame.current !== null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(streamFrame.current)
        else clearTimeout(streamFrame.current)
        streamFrame.current = null
      }
      // A changed or removed stream must not leave the old assistant message streaming.
      // Flush the final buffered tokens before tearing the buffers down.
      // 流地址变化或移除后，旧助手消息不得停留在 streaming 状态；
      // 拆除缓冲前先提交最后一批 token。
      flushStreamBuffers()
      streamBuffers.current.clear()
      const activeId = activeAssistant.current
      if (activeId) {
        patchStreamedMessage(activeId, { status: 'complete' })
        activeAssistant.current = null
      }
      setManagedStreaming(false)
    }
  }, [
    stream?.url,
    stream?.transport,
    stream?.withCredentials,
    stream?.parse,
    stream?.connectTimeoutMs,
    stream?.idleTimeoutMs,
    streamHeadersKey,
    streamProtocolsKey,
  ])

  const pinToBottom = (element: HTMLDivElement) => {
    element.scrollTop = element.scrollHeight
    // Long lists use content-visibility; re-pin once off-screen rows expand.
    // 长列表启用 content-visibility，待离屏消息行展开后再贴底一次。
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (scrollRef.current === element) element.scrollTop = element.scrollHeight
      })
    }
  }

  const scrollToBottom = () => {
    const element = scrollRef.current
    if (!element) return
    pinToBottom(element)
    setFollowing(true)
    // Following the latest message discards any manually loaded history.
    // 贴底时丢弃手动展开的历史。
    setFrozenWindow(null)
  }

  const revealEarlier = () => {
    if (windowLimit <= 0 || windowStartIndex <= 0) return
    const element = scrollRef.current
    const nextStartIndex = Math.max(0, windowStartIndex - windowLimit)
    // Capture the pre-update height so the layout effect can restore the reading position.
    // 记录更新前高度，供布局副作用恢复阅读位置。
    pendingWindowReveal.current = {
      scrollHeight: element?.scrollHeight ?? 0,
      nextStartIndex,
    }
    // Freeze the revealed range; later appends keep every loaded row visible.
    // 冻结已展开区间，后续追加消息时已加载的行保持可见。
    setFollowing(false)
    setFrozenWindow({
      conversationId,
      start: nextStartIndex,
      budget: Math.max(hardCapRows, totalMessageCount - nextStartIndex),
    })
  }

  useYdIsomorphicLayoutEffect(() => {
    const pending = pendingWindowReveal.current
    if (!pending) return
    pendingWindowReveal.current = null
    const element = scrollRef.current
    if (element) {
      const delta = element.scrollHeight - pending.scrollHeight
      if (delta > 0) element.scrollTop += delta
    }
    // Keep the reading position stable while moving focus to the control or the first new row.
    // 移动焦点到控件或首条新显示消息时保持阅读位置稳定。
    const button = loadEarlierRef.current
    if (button) {
      button.focus({ preventScroll: true })
      return
    }
    element
      ?.querySelector<HTMLElement>(`[data-yd-chat-message-index="${pending.nextStartIndex}"]`)
      ?.focus({ preventScroll: true })
  }, [windowStartIndex])

  useYdIsomorphicLayoutEffect(() => {
    const element = scrollRef.current
    const previousStart = previousWindowStart.current
    const sameConversation = previousConversationId.current === conversationId
    if (
      element &&
      sameConversation &&
      !following &&
      previousStart !== null &&
      windowStartIndex > previousStart
    ) {
      // Oldest rows were trimmed to respect the hard cap; shift the offset by their
      // measured heights so the content the reader sees does not jump.
      // 为遵守硬上限裁掉了最旧的行；按实测高度修正滚动偏移，
      // 使读者看到的内容不跳动。
      let removedHeight = 0
      for (let index = previousStart; index < windowStartIndex; index += 1) {
        const id = messages[index]?.id
        if (id) removedHeight += rowHeights.current.get(id) ?? 0
      }
      if (removedHeight > 0) {
        element.scrollTop = Math.max(0, element.scrollTop - removedHeight)
      }
    }
    // Cache measured row heights for the next trim adjustment.
    // 缓存实测行高，供下次裁剪时修正偏移。
    const heights = new Map<string, number>()
    if (element) {
      for (const row of element.querySelectorAll<HTMLElement>('.yd-chat-row')) {
        const index = Number(row.getAttribute('data-yd-chat-message-index'))
        const item = messages[index]
        if (item) heights.set(item.id, row.offsetHeight)
      }
    }
    rowHeights.current = heights
    previousWindowStart.current = windowStartIndex
    previousConversationId.current = conversationId
    // Keyed to window changes, not every content patch, so streaming frames do not remeasure rows.
    // 只在窗口变化时触发，而不是每次内容补丁，避免流式帧重复测量行高。
  }, [windowStartIndex, totalMessageCount, conversationId, following])

  useEffect(() => {
    if (following) scrollToBottom()
  }, [lastSignature])

  useEffect(() => {
    // External appends must not steal the user's reading position.
    // 外部追加消息不得打断用户当前阅读位置。
    if (messages.length === 0) {
      setFollowing(true)
      return
    }
    if (following) requestAnimationFrame(scrollToBottom)
  }, [messages.length])

  useEffect(
    () => () => {
      if (streamFrame.current !== null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(streamFrame.current)
        else clearTimeout(streamFrame.current)
        streamFrame.current = null
      }
      if (copyTimer.current !== null) clearTimeout(copyTimer.current)
      for (const url of objectUrls.current) {
        if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
      }
      objectUrls.current.clear()
    },
    [],
  )

  const canSend = !disabled && !isStreaming && (draft.trim().length > 0 || attachments.length > 0)

  const dispatchSend = (text: string, files: YdChatAttachment[]) => {
    setEmptyPrompt(false)
    onSend?.({ text, attachments: files, thinking })
    if (!stream?.url) return
    const assistantId = `assistant-${Date.now().toString(36)}`
    const userMessage: YdChatMessage = {
      id: `user-${Date.now().toString(36)}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
      status: 'complete',
      attachments: files.length > 0 ? files : undefined,
    }
    const assistantMessage: YdChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      status: 'streaming',
    }
    const history = messagesRef.current.map((message) => ({ role: message.role, content: message.content }))
    updateMessages([...messagesRef.current, userMessage, assistantMessage])
    activeAssistant.current = assistantId
    setManagedStreaming(true)
    streamRef.current?.send({
      text,
      thinking,
      attachments: files.map((file) => ({ name: file.name, type: file.type, size: file.size })),
      messages: history,
    })
  }

  const submit = () => {
    if (disabled || isStreaming) return
    const text = draft.trim()
    if (text.length === 0 && attachments.length === 0) {
      // Keep empty submissions explicit instead of silently doing nothing.
      // 空消息提交给出明确提示，而不是静默忽略。
      setEmptyPrompt(true)
      inputRef.current?.focus()
      return
    }
    setEmptyPrompt(false)
    dispatchSend(text, [...attachments])
    setDraft('')
    setAttachments([])
    setFollowing(true)
    setFrozenWindow(null)
  }

  const stop = () => {
    streamRef.current?.close()
    flushStreamBuffers()
    const id = activeAssistant.current
    if (id) patchStreamedMessage(id, { status: 'complete' })
    activeAssistant.current = null
    setManagedStreaming(false)
    onStop?.()
  }

  const toggleThinking = () => {
    const next = !thinking
    if (controlledThinking === undefined) setInternalThinking(next)
    onThinkingChange?.(next)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || composing.current) return
    if (event.key !== 'Enter') return
    const withModifier = event.ctrlKey || event.metaKey
    const shouldSubmit = !event.shiftKey && (submitOnEnter || withModifier)
    if (shouldSubmit) {
      event.preventDefault()
      submit()
      return
    }
    // A single-line input has no newline; block its implicit form submission.
    // 单行输入无法换行，阻止浏览器隐式提交表单。
    if (!multiline) event.preventDefault()
  }

  const createOwnedObjectUrl = (file: File): string | undefined => {
    if (typeof URL.createObjectURL !== 'function') return undefined
    const url = URL.createObjectURL(file)
    if (url) objectUrls.current.add(url)
    return url
  }

  const revokeOwnedObjectUrl = (url?: string) => {
    if (!url || !url.startsWith('blob:') || !objectUrls.current.has(url)) return
    objectUrls.current.delete(url)
    if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
  }

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    const next = [...attachments]
    let totalBytes = next.reduce((sum, item) => sum + (item.size ?? 0), 0)
    for (const file of files) {
      const name = safeFileName(file.name)
      // The picker accept attribute is a hint; enforce the same list here.
      // 选择器的 accept 只是提示，这里执行同样的白名单校验。
      if (!matchesAccept({ name: file.name, type: file.type }, accept)) {
        onAttachmentError?.(t('chat.upload_hint'))
        continue
      }
      if (next.length >= maxAttachmentCount) {
        onAttachmentError?.(t('chat.attachment_count_limit', { max: maxAttachmentCount }))
        break
      }
      if (file.size > maxAttachmentSize) {
        // Report the concrete limit instead of the type-support hint.
        // 明确报告超出的大小上限，而不是复用文件类型提示。
        onAttachmentError?.(
          t('chat.attachment_too_large', {
            name,
            max: formatFileSize(maxAttachmentSize),
          }),
        )
        continue
      }
      if (totalBytes + file.size > maxTotalAttachmentSize) {
        onAttachmentError?.(
          t('chat.attachment_too_large', {
            name,
            max: formatFileSize(maxTotalAttachmentSize),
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
      })
    }
    setEmptyPrompt(false)
    setAttachments(next)
    event.target.value = ''
  }

  const copy = async (message: YdChatMessage) => {
    const result = await copyText(message.content)
    if (copyTimer.current !== null) clearTimeout(copyTimer.current)
    if (!result.ok) {
      // Copy failures must be announced, never reported as success.
      // 复制失败必须播报，绝不能冒充成功。
      setCopiedId(null)
      setCopyStatus('failed')
      copyTimer.current = setTimeout(() => setCopyStatus(''), 1600)
      return
    }
    setCopiedId(message.id)
    setCopyStatus('copied')
    onCopy?.(message)
    copyTimer.current = setTimeout(() => {
      setCopiedId(null)
      setCopyStatus('')
    }, 1600)
  }

  const toggleFeedback = (message: YdChatMessage, value: 'up' | 'down') => {
    const current = feedbackOf(message)
    const next = current === value ? null : value
    setFeedbackOverrides((previous) => ({ ...previous, [message.id]: next }))
    const base = messagesRef.current.find((item) => item.id === message.id) ?? message
    const updated: YdChatMessage = { ...base, feedback: next }
    updateMessages(
      messagesRef.current.map((item) => (item.id === message.id ? updated : item)),
    )
    onFeedback?.(updated, next)
  }

  const clearChat = () => {
    // Only revoke Blob URLs created by this panel; caller-owned URLs stay valid.
    // 仅回收本面板创建的 Blob URL，调用方自有的 URL 保持可用。
    for (const attachment of attachments) revokeOwnedObjectUrl(attachment.url)
    for (const message of messagesRef.current) {
      for (const attachment of message.attachments ?? []) revokeOwnedObjectUrl(attachment.url)
    }
    setAttachments([])
    setFeedbackOverrides({})
    onClear?.()
  }

  const startEdit = (message: YdChatMessage) => {
    setEditingId(message.id)
    setEditDraft(message.content)
  }

  const cancelEdit = () => {
    setEditingId(null)
    setEditDraft('')
  }

  const saveEdit = (message: YdChatMessage) => {
    const content = editDraft.trim()
    if (!content) return
    onEdit?.(message, content)
    cancelEdit()
  }

  const retryMessage = (message: YdChatMessage) => {
    if (onRetry) onRetry(message)
    else onRegenerate?.(message)
  }

  const roleLabel = (message: YdChatMessage) =>
    message.role === 'user'
      ? t('chat.you')
      : message.role === 'assistant'
        ? t('chat.assistant')
        : message.role === 'system'
          ? t('chat.system')
          : t('chat.tool')
  const roleIcon = (message: YdChatMessage) =>
    message.role === 'assistant' ? 'bot' : message.role === 'tool' ? 'wrench' : message.role === 'system' ? 'settings' : 'user'
  const lastMessage = messages[messages.length - 1]
  // Announce a finished answer once instead of streaming every token to screen readers.
  // 完成一条回答只播报一次，而不是把每个 token 都交给读屏器。
  const completionAnnouncement =
    lastMessage && lastMessage.role === 'assistant' && lastMessage.status === 'complete'
      ? `${roleLabel(lastMessage)}: ${lastMessage.content}`
      : ''

  return (
    <section ref={chatRef} className={cx('yd-chat', className)} aria-label={title || t('chat.label')}>
      {showHeader && (
        <header className="yd-chat-header">
          {renderHeader ? (
            renderHeader({ title: title || t('chat.label'), messages })
          ) : (
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-foreground">{title || t('chat.label')}</h2>
              <p className="text-[11px] text-subtle">{t('chat.message_count', { count: messages.length })}</p>
            </div>
          )}
          <div className="flex items-center gap-1">
            {renderHeaderActions?.()}
            {allowClear && messages.length > 0 && (
              <YdButton variant="ghost" tone="neutral" size="sm" iconOnly icon="trash" aria-label={t('chat.clear')} onClick={clearChat} />
            )}
          </div>
        </header>
      )}

      <div
        ref={scrollRef}
        className="yd-chat-messages"
        data-long-list={messages.length >= CHAT_LONG_LIST_THRESHOLD ? 'true' : undefined}
        role="log"
        aria-live="off"
        onScroll={() => {
          const element = scrollRef.current
          if (!element) return
          const distance = element.scrollHeight - element.scrollTop - element.clientHeight
          if (distance < 28) {
            setFollowing(true)
            // Reaching the latest message discards any manually loaded history.
            // 回到最新消息时丢弃手动展开的历史。
            setFrozenWindow(null)
            return
          }
          setFollowing(false)
          // Freeze the currently rendered range so appends cannot slide it away.
          // 冻结当前渲染区间，追加消息不会让窗口向前滑动。
          setFrozenWindow((current) =>
            current && current.conversationId === conversationId
              ? current
              : {
                  conversationId,
                  start: windowStartIndex,
                  budget: Math.max(hardCapRows, visibleMessages.length),
                },
          )
        }}
      >
        {messages.length === 0 ? (
          <div className="m-auto max-w-lg text-center">
            {renderEmpty ? (
              renderEmpty()
            ) : (
              <>
                <span className="mx-auto grid size-11 place-items-center rounded-full bg-primary-soft text-primary" aria-hidden="true">
                  <YdIcon name="bot" size={22} decorative />
                </span>
                <p className="mt-3 text-sm font-semibold text-foreground">{emptyTitle || t('chat.empty_title')}</p>
                <p className="mt-1 text-xs text-muted">{emptyDescription || t('chat.empty_description')}</p>
                {suggestions.length > 0 && (
                  <div className="mt-4">
                    <p className="mb-2 text-[11px] font-medium text-subtle">{t('chat.suggestions')}</p>
                    <div className="yd-chat-suggestions justify-center">
                      {suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          className="yd-chat-suggestion"
                          disabled={disabled || isStreaming}
                          onClick={() => dispatchSend(suggestion, [])}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {windowStartIndex > 0 && (
              <div className="flex flex-col items-center gap-1 pb-1" data-yd-chat-window="true">
                <button
                  ref={loadEarlierRef}
                  type="button"
                  className="yd-btn"
                  data-variant="outline"
                  data-tone="neutral"
                  data-size="xs"
                  aria-label={t('chat.load_earlier')}
                  onClick={revealEarlier}
                >
                  <YdIcon name="arrow-up" size={12} decorative />
                  {t('chat.load_earlier')}
                </button>
                {/*
                  Keep the window hint out of the polite live regions; focus movement already announces the change.
                  窗口提示不进入礼貌播报区；焦点移动本身已告知变化。
                */}
                <p className="text-[11px] text-subtle" aria-live="off">
                  {t('chat.windowed_hint', { count: visibleMessages.length, total: totalMessageCount })}
                </p>
              </div>
            )}
            {visibleMessages.map((message, offset) => {
              const index = windowStartIndex + offset
              return (
                <div
                  key={message.id}
                  className="yd-chat-row"
                  data-role={message.role}
                  data-yd-chat-message-index={index}
                  tabIndex={-1}
                >
                  {renderAvatar ? (
                    renderAvatar(message, index)
                  ) : showAvatar ? (
                    <YdAvatar size="sm" icon={roleIcon(message)} name={message.role === 'assistant' ? 'AI' : ''} alt={roleLabel(message)} />
                  ) : null}
              <div className="yd-chat-content">
                <div className="yd-chat-meta">
                  <span className="font-medium text-muted">{roleLabel(message)}</span>
                  {message.createdAt && <span>{formatTime(message.createdAt)}</span>}
                  {message.status === 'streaming' && (
                    <span className="inline-flex items-center gap-1 text-primary">
                      <YdSpinner size={10} decorative />
                      {reconnecting ? t('chat.reconnecting') : t('chat.streaming')}
                    </span>
                  )}
                  {message.status === 'error' && (
                    <span className="text-danger" role="status">{t('chat.error')}</span>
                  )}
                </div>
                {message.reasoning && (
                  <details className="yd-chat-reasoning" open={message.status === 'streaming'}>
                    <summary className="yd-chat-reasoning-summary">
                      <YdIcon name="brain" size={13} decorative />
                      <span>{message.status === 'streaming' ? t('chat.reasoning_streaming') : t('chat.reasoning')}</span>
                      {message.status === 'streaming' && <YdSpinner size={11} decorative />}
                    </summary>
                    <div className="yd-chat-reasoning-body">
                      {renderReasoning ? renderReasoning(message) : message.reasoning}
                    </div>
                  </details>
                )}
                <div className="yd-chat-bubble">
                  {editingId === message.id ? (
                    <div className="flex flex-col gap-2">
                      <textarea
                        ref={editRef}
                        className="yd-textarea min-h-24 text-sm"
                        aria-label={t('chat.edit')}
                        value={editDraft}
                        onChange={(event) => setEditDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                            event.preventDefault()
                            saveEdit(message)
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            cancelEdit()
                          }
                        }}
                      />
                      <div className="flex justify-end gap-1.5">
                        <YdButton size="xs" variant="ghost" tone="neutral" onClick={cancelEdit}>
                          {t('chat.cancel_edit')}
                        </YdButton>
                        <YdButton size="xs" disabled={!editDraft.trim()} onClick={() => saveEdit(message)}>
                          {t('chat.save_edit')}
                        </YdButton>
                      </div>
                    </div>
                  ) : (
                    <>
                      {renderMessage ? (
                        renderMessage(message, index)
                      ) : (
                        <div className="whitespace-pre-wrap">
                          {message.content}
                          {message.status === 'streaming' && <span className="yd-chat-cursor" aria-hidden="true" />}
                        </div>
                      )}
                  {message.a2ui && message.a2ui.length > 0 && renderA2ui && (
                    <div className="mt-2">{renderA2ui(message.a2ui, message)}</div>
                  )}
                  {message.error && (
                    <div className="mt-2 flex items-center gap-2 rounded-control bg-danger-soft px-2 py-1.5 text-xs text-danger">
                      <span>{message.error}</span>
                      <button type="button" className="underline" onClick={() => retryMessage(message)}>
                        {t('chat.retry')}
                      </button>
                    </div>
                  )}
                  {message.attachments && message.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {message.attachments.map((attachment) => (
                        <YdTag key={attachment.id} icon={attachment.type?.startsWith('image/') ? 'image' : 'file-text'}>
                          {attachment.url && isSafeLinkUrl(attachment.url) ? (
                            <a href={attachment.url} target="_blank" rel="noopener noreferrer">{attachment.name}</a>
                          ) : (
                            attachment.name
                          )}
                        </YdTag>
                      ))}
                    </div>
                  )}
                  {message.citations && message.citations.length > 0 && (
                    <div className="mt-2 border-t border-border pt-1.5">
                      <p className="mb-1 text-[11px] font-medium text-subtle">{t('chat.citations')}</p>
                      <ol className="flex flex-col gap-0.5 text-xs">
                        {message.citations.map((citation, citationIndex) => (
                          <li key={`${message.id}-citation-${citationIndex}`}>
                            {citation.url && isSafeLinkUrl(citation.url) ? (
                              <a
                                href={citation.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline"
                              >
                                [{citationIndex + 1}] {citation.title}
                              </a>
                            ) : (
                              <span>[{citationIndex + 1}] {citation.title}</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                    </>
                  )}
                </div>
                {editingId !== message.id && (
                  <div className="yd-chat-actions">
                    <YdButton
                      variant="ghost"
                      tone="neutral"
                      size="xs"
                      iconOnly
                      icon={copiedId === message.id ? 'check' : 'copy'}
                    aria-label={t('chat.copy')}
                    onClick={() => copy(message)}
                  />
                  {showFeedback && (
                    <>
                      <YdButton
                        variant="ghost"
                        tone={feedbackOf(message) === 'up' ? 'success' : 'neutral'}
                        size="xs"
                        iconOnly
                        icon="thumbs-up"
                        aria-label={t('chat.feedback_helpful')}
                        aria-pressed={feedbackOf(message) === 'up'}
                        title={t('chat.feedback_helpful')}
                        onClick={() => toggleFeedback(message, 'up')}
                      />
                      <YdButton
                        variant="ghost"
                        tone={feedbackOf(message) === 'down' ? 'danger' : 'neutral'}
                        size="xs"
                        iconOnly
                        icon="thumbs-down"
                        aria-label={t('chat.feedback_not_helpful')}
                        aria-pressed={feedbackOf(message) === 'down'}
                        title={t('chat.feedback_not_helpful')}
                        onClick={() => toggleFeedback(message, 'down')}
                      />
                    </>
                  )}
                  {message.role === 'assistant' && allowRegenerate && (
                    <YdButton
                      variant="ghost"
                      tone="neutral"
                      size="xs"
                      iconOnly
                      icon="refresh-cw"
                      aria-label={t('chat.regenerate')}
                      title={t('chat.regenerate')}
                      disabled={isStreaming}
                      onClick={() => onRegenerate?.(message)}
                    />
                  )}
                  {allowEdit && message.role === 'user' && (
                    <YdButton
                      variant="ghost"
                      tone="neutral"
                      size="xs"
                      iconOnly
                      icon="pencil"
                      aria-label={t('chat.edit')}
                      title={t('chat.edit')}
                      onClick={() => startEdit(message)}
                    />
                  )}
                  {renderMessageActions?.(message, index)}
                  </div>
                )}
              </div>
                </div>
              )
            })}
          </>
        )}
        {(loading || (isStreaming && !messages.some((message) => message.status === 'streaming'))) && (
          <div className="flex items-center gap-2 px-1 text-xs text-muted" role="status">
            <YdSpinner size={13} />
            {t('chat.thinking')}
          </div>
        )}
      </div>

      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-yd-chat-announcement="completion"
      >
        {completionAnnouncement}
      </span>
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-yd-chat-announcement="copy"
      >
        {copyStatus === 'copied' ? t('chat.copied') : copyStatus === 'failed' ? t('common.copy_failed') : ''}
      </span>

      {!following && messages.length > 0 && (
        <button type="button" className="yd-btn mx-auto -mt-8 mb-1" data-variant="outline" data-size="xs" onClick={scrollToBottom}>
          <YdIcon name="arrow-down" size={12} decorative />
          {t('chat.scroll_to_bottom')}
        </button>
      )}
      {error && <p className="mx-3 mt-2 rounded-control bg-danger-soft px-2.5 py-1.5 text-xs text-danger" role="alert">{error}</p>}

      <form
        className="yd-chat-composer"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {attachments.length > 0 && (
          <div className="yd-chat-attachments">
            {attachments.map((attachment) => (
              <YdTag
                key={attachment.id}
                icon={attachment.type?.startsWith('image/') ? 'image' : 'file-text'}
                closable
                closeLabel={t('chat.remove_attachment', { name: attachment.name })}
                onClose={() => {
                  revokeOwnedObjectUrl(attachment.url)
                  setAttachments((list) => list.filter((item) => item.id !== attachment.id))
                }}
              >
                {attachment.name}
              </YdTag>
            ))}
          </div>
        )}
        <div className="yd-chat-input-wrap">
          {allowAttachments && (
            <>
              <input ref={fileRef} type="file" className="hidden" multiple accept={accept} onChange={onFiles} />
              <button type="button" className="yd-page-btn shrink-0 self-end" aria-label={t('chat.attach')} disabled={disabled} onClick={() => fileRef.current?.click()}>
                <YdIcon name="paperclip" size={16} decorative />
              </button>
            </>
          )}
          <button
            type="button"
            className="yd-chat-thinking"
            data-active={thinking || undefined}
            aria-pressed={thinking}
            aria-label={thinking ? t('chat.thinking_on') : t('chat.thinking_off')}
            title={t('chat.thinking_toggle')}
            disabled={disabled}
            onClick={toggleThinking}
          >
            <YdIcon name="brain" size={14} decorative />
            <span className="yd-chat-thinking-label">{t('chat.thinking_toggle')}</span>
          </button>
          {multiline ? (
            <textarea
              ref={(element) => {
                inputRef.current = element
              }}
              className="yd-chat-input"
              rows={1}
              value={draft}
              placeholder={placeholder || t('chat.placeholder')}
              aria-label={placeholder || t('chat.placeholder')}
              disabled={disabled}
              onChange={(event) => {
                setDraft(event.target.value)
                setEmptyPrompt(false)
              }}
              onKeyDown={onKeyDown}
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={() => {
                composing.current = false
              }}
            />
          ) : (
            <input
              ref={(element) => {
                inputRef.current = element
              }}
              className="yd-chat-input"
              type="text"
              value={draft}
              placeholder={placeholder || t('chat.placeholder')}
              aria-label={placeholder || t('chat.placeholder')}
              disabled={disabled}
              onChange={(event) => {
                setDraft(event.target.value)
                setEmptyPrompt(false)
              }}
              onKeyDown={onKeyDown}
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={() => {
                composing.current = false
              }}
            />
          )}
          {isStreaming ? (
            <YdButton variant="soft" tone="danger" size="sm" icon="circle-stop" aria-label={t('chat.stop')} onClick={stop}>
              {t('chat.stop')}
            </YdButton>
          ) : (
            <YdButton type="submit" size="sm" icon="send" disabled={!canSend} aria-label={t('chat.send')}>
              {t('chat.send')}
            </YdButton>
          )}
        </div>
        {emptyPrompt && (
          <p className="text-[11px] text-danger" role="alert">
            {t('chat.empty_prompt')}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-subtle">
          <span className="min-w-0 break-words">{t('chat.input_hint')} · {multiline ? t('chat.send_hint') : t('chat.send_hint_single')}</span>
          {renderComposerActions?.()}
        </div>
      </form>
    </section>
  )
}