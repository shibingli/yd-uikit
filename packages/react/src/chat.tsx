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
import { useYdDomStyle } from './style'
import type { YdChatAttachment, YdChatMessage } from './types'

/** Conversations at or above this size render message rows off-screen. | 达到该消息数后，消息行改为离屏渲染。 */
const CHAT_LONG_LIST_THRESHOLD = 50

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

export interface YdChatPanelProps {
  messages: YdChatMessage[]
  streaming?: boolean
  loading?: boolean
  error?: string
  title?: string
  placeholder?: string
  height?: string
  suggestions?: string[]
  /** Multi-line composer (default) or single-line composer. | 多行（默认）或单行输入框。 */
  multiline?: boolean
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
  /** Maximum attachment size in bytes. | 附件大小上限（字节）。 */
  maxAttachmentSize?: number
  disabled?: boolean
  renderMessage?: (message: YdChatMessage, index: number) => ReactNode
  renderReasoning?: (message: YdChatMessage) => ReactNode
  renderA2ui?: (messages: unknown[], message: YdChatMessage) => ReactNode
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
  height = '34rem',
  suggestions = [],
  multiline = true,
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
  disabled = false,
  renderMessage,
  renderReasoning,
  renderA2ui,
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
  const [internalThinking, setInternalThinking] = useState(false)
  const [managedStreaming, setManagedStreaming] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [emptyPrompt, setEmptyPrompt] = useState(false)
  const thinking = controlledThinking ?? internalThinking
  const chatRef = useRef<HTMLElement | null>(null)
  useYdDomStyle(chatRef, { height })
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const editRef = useRef<HTMLTextAreaElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const composing = useRef(false)
  const objectUrls = useRef(new Set<string>())
  const messagesRef = useRef(messages)
  const activeAssistant = useRef<string | null>(null)
  const streamRef = useRef<ChatStreamController | null>(null)
  const streamBuffers = useRef(new Map<string, { content: string; reasoning: string }>())
  const streamFrame = useRef<number | null>(null)
  const onMessagesChangeRef = useRef(onMessagesChange)
  // Sync the callback in an effect instead of during render to stay safe under concurrent rendering.
  // 在副作用中同步回调，而不是在渲染期写入，从而在并发渲染下保持安全。
  useEffect(() => {
    onMessagesChangeRef.current = onMessagesChange
  }, [onMessagesChange])
  const isStreaming = streaming || managedStreaming
  useEffect(() => {
    if (editingId) editRef.current?.focus()
  }, [editingId])
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])
  const updateMessages = (next: YdChatMessage[]) => {
    messagesRef.current = next
    onMessagesChangeRef.current?.(next)
  }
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
  }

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
      for (const url of objectUrls.current) URL.revokeObjectURL(url)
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
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    for (const file of files) {
      if (file.size > maxAttachmentSize) {
        // Report the concrete limit instead of the type-support hint.
        // 明确报告超出的大小上限，而不是复用文件类型提示。
        onAttachmentError?.(
          t('chat.attachment_too_large', {
            name: file.name,
            max: formatFileSize(maxAttachmentSize),
          }),
        )
        continue
      }
      setEmptyPrompt(false)
      const url = URL.createObjectURL(file)
      objectUrls.current.add(url)
      setAttachments((list) => [
        ...list,
        {
          id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `att-${Date.now()}`,
          name: file.name,
          size: file.size,
          type: file.type,
          url,
        },
      ])
    }
    event.target.value = ''
  }

  const copy = async (message: YdChatMessage) => {
    const result = await copyText(message.content)
    if (!result.ok) return
    setCopiedId(message.id)
    onCopy?.(message)
    setTimeout(() => setCopiedId(null), 1600)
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

  return (
    <section ref={chatRef} className={cx('yd-chat', className)} aria-label={title || t('chat.label')}>
      <header className="yd-chat-header">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-foreground">{title || t('chat.label')}</h2>
          <p className="text-[11px] text-subtle">{t('chat.message_count', { count: messages.length })}</p>
        </div>
        {allowClear && messages.length > 0 && (
          <YdButton variant="ghost" tone="neutral" size="sm" iconOnly icon="trash" aria-label={t('chat.clear')} onClick={onClear} />
        )}
      </header>

      <div
        ref={scrollRef}
        className="yd-chat-messages"
        data-long-list={messages.length >= CHAT_LONG_LIST_THRESHOLD ? 'true' : undefined}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        onScroll={() => {
          const element = scrollRef.current
          if (!element) return
          const distance = element.scrollHeight - element.scrollTop - element.clientHeight
          setFollowing(distance < 28)
        }}
      >
        {messages.length === 0 ? (
          <div className="m-auto max-w-lg text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-primary-soft text-primary" aria-hidden="true">
              <YdIcon name="bot" size={22} decorative />
            </span>
            <p className="mt-3 text-sm font-semibold text-foreground">{t('chat.empty_title')}</p>
            <p className="mt-1 text-xs text-muted">{t('chat.empty_description')}</p>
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
          </div>
        ) : (
          messages.map((message, index) => (
            <div key={message.id} className="yd-chat-row" data-role={message.role}>
              {showAvatar && (
                <YdAvatar size="sm" icon={roleIcon(message)} name={message.role === 'assistant' ? 'AI' : ''} alt={roleLabel(message)} />
              )}
              <div className="yd-chat-content">
                <div className="yd-chat-meta">
                  <span className="font-medium text-muted">{roleLabel(message)}</span>
                  {message.createdAt && <span>{formatTime(message.createdAt)}</span>}
                  {message.status === 'streaming' && (
                    <span className="inline-flex items-center gap-1 text-primary">
                      <YdSpinner size={10} decorative />
                      {t('chat.streaming')}
                    </span>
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
                        tone={message.feedback === 'up' ? 'success' : 'neutral'}
                        size="xs"
                        iconOnly
                        icon="thumbs-up"
                        aria-label={t('chat.feedback_helpful')}
                        title={t('chat.feedback_helpful')}
                        onClick={() => onFeedback?.(message, message.feedback === 'up' ? null : 'up')}
                      />
                      <YdButton
                        variant="ghost"
                        tone={message.feedback === 'down' ? 'danger' : 'neutral'}
                        size="xs"
                        iconOnly
                        icon="thumbs-down"
                        aria-label={t('chat.feedback_not_helpful')}
                        title={t('chat.feedback_not_helpful')}
                        onClick={() => onFeedback?.(message, message.feedback === 'down' ? null : 'down')}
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
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        {(loading || isStreaming) && (
          <div className="flex items-center gap-2 px-1 text-xs text-muted" role="status">
            <YdSpinner size={13} />
            {t('chat.thinking')}
          </div>
        )}
      </div>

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
                  if (attachment.url?.startsWith('blob:')) URL.revokeObjectURL(attachment.url)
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
              <input ref={fileRef} type="file" className="hidden" multiple accept="image/*,.pdf,.txt,.md,.json" onChange={onFiles} />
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
        </div>
      </form>
    </section>
  )
}