/*
 * Chat streaming controller for SSE and WebSocket transports.
 * Normalises common token/delta payloads (including OpenAI-style choices) into chat events.
 * 面向 SSE 与 WebSocket 的聊天流控制器。
 * 将常见 token/delta 载荷（包括 OpenAI 风格 choices）归一化为聊天事件。
 */
import { Emitter } from './emitter.js'

/** Maximum buffered bytes for one SSE event; larger payloads fail closed. | 单个 SSE 事件的最大缓冲字节数。 */
const MAX_SSE_BUFFER = 1024 * 1024

/** Default handshake timeout. | 默认握手超时。 */
const DEFAULT_CONNECT_TIMEOUT = 30_000
/** Default silence timeout between chunks/messages. | 默认分块/消息空闲超时。 */
const DEFAULT_IDLE_TIMEOUT = 60_000

function normalizeTimeout(value: number | undefined, fallback: number): number {
  if (value === 0) return 0
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

export type ChatStreamStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

export type ChatStreamEvent =
  | { type: 'delta'; text: string; id?: string }
  | { type: 'reasoning'; text: string; id?: string }
  | { type: 'message'; content: string; id?: string }
  | { type: 'done'; finishReason?: string }
  | { type: 'error'; message: string }
  | { type: 'status'; status: ChatStreamStatus }

export type ChatStreamParser = (
  raw: unknown,
  eventName?: string,
) => ChatStreamEvent | ChatStreamEvent[] | null

export interface ChatStreamOptions {
  url?: string
  transport?: 'sse' | 'websocket'
  headers?: Record<string, string>
  withCredentials?: boolean
  protocols?: string | string[]
  /** Parser override; return null to ignore a payload, or an array for multi-part chunks. */
  /** 解析器覆盖；返回 null 忽略载荷，多段 chunk 可返回数组。 */
  parse?: ChatStreamParser
  /** Handshake timeout in ms; 0 disables it. Defaults to 30s. | 握手超时（毫秒），0 表示禁用，默认 30 秒。 */
  connectTimeoutMs?: number
  /** Idle timeout between chunks/messages in ms; 0 disables it. Defaults to 60s. */
  /** 分块/消息空闲超时（毫秒），0 表示禁用，默认 60 秒。 */
  idleTimeoutMs?: number
}

export interface ChatSendPayload {
  text: string
  attachments?: Array<{ name: string; type?: string; size?: number }>
  messages?: Array<{ role: string; content: string }>
  [key: string]: unknown
}

interface ChatStreamEvents extends Record<string, unknown[]> {
  event: [ChatStreamEvent]
  status: [ChatStreamStatus]
  error: [string]
}

function defaultParser(
  raw: unknown,
  eventName?: string,
): ChatStreamEvent | ChatStreamEvent[] | null {
  // Missing event name means an incremental delta: WebSocket text tokens and SSE
  // `data:` blocks without an explicit `event:` field. Only an explicit
  // `event: message` carries full-message replacement semantics.
  // 缺省事件名代表增量：WebSocket 文本 token 与未显式声明 `event:` 的 SSE `data:`。
  // 仅显式 `event: message` 才具有整段替换语义。
  const effectiveEvent = eventName ?? 'delta'
  if (raw === '[DONE]' || raw === 'DONE') return { type: 'done' }
  if (effectiveEvent === 'done' || effectiveEvent === 'end') return { type: 'done' }
  if (effectiveEvent === 'error') {
    return { type: 'error', message: typeof raw === 'string' ? raw : JSON.stringify(raw) }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    if (text === '[DONE]') return { type: 'done' }
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        return defaultParser(JSON.parse(text), effectiveEvent)
      } catch {
        // plain token
      }
    }
    // A plain `event: message` payload is a complete message, not an appendable delta.
    // 纯文本 `event: message` 载荷是完整消息，而非可追加的增量。
    return effectiveEvent === 'message'
      ? { type: 'message', content: raw }
      : { type: 'delta', text: raw }
  }
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const nested = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : null
  if (record.type === 'done' || record.done === true || record.finished === true) {
    return {
      type: 'done',
      ...(typeof record.finish_reason === 'string' ? { finishReason: record.finish_reason } : {}),
    }
  }
  if (record.error) {
    const error = record.error
    return {
      type: 'error',
      message:
        typeof error === 'string'
          ? error
          : typeof error === 'object' && error && 'message' in error
            ? String((error as { message: unknown }).message)
            : JSON.stringify(error),
    }
  }
  // OpenAI Responses completion events carry the full text; replace rather than append.
  // OpenAI Responses 完成事件携带完整文本，应替换而非追加。
  if (record.type === 'response.output_text.done') {
    return typeof record.text === 'string' && record.text
      ? { type: 'message', content: record.text }
      : null
  }
  if (
    record.type === 'response.reasoning_summary_text.done' ||
    record.type === 'response.reasoning_text.done'
  ) {
    return null
  }
  if (record.type === 'response.completed') {
    return {
      type: 'done',
      ...(typeof record.finish_reason === 'string'
        ? { finishReason: record.finish_reason }
        : {}),
    }
  }
  // Anthropic stream completion markers. | Anthropic 流结束标记。
  if (record.type === 'message_stop') return { type: 'done' }
  if (record.type === 'content_block_stop' || record.type === 'content_block_start') return null
  // Anthropic thinking deltas and OpenAI Responses reasoning summaries.
  // Anthropic 思考增量与 OpenAI Responses 推理摘要。
  const deltaObject = record.delta
  if (deltaObject && typeof deltaObject === 'object') {
    const deltaRecord = deltaObject as Record<string, unknown>
    // Anthropic native text deltas: {"type":"content_block_delta","delta":{"type":"text_delta","text":"..."}}.
    // Anthropic 原生文本增量：{"type":"content_block_delta","delta":{"type":"text_delta","text":"..."}}。
    if (deltaRecord.type === 'text_delta' && typeof deltaRecord.text === 'string') {
      return { type: 'delta', text: deltaRecord.text }
    }
    if (deltaRecord.type === 'thinking_delta' && typeof deltaRecord.thinking === 'string') {
      return { type: 'reasoning', text: deltaRecord.thinking }
    }
    if (typeof deltaRecord.reasoning_content === 'string' && deltaRecord.reasoning_content) {
      return { type: 'reasoning', text: deltaRecord.reasoning_content }
    }
    if (typeof deltaRecord.reasoning === 'string' && deltaRecord.reasoning) {
      return { type: 'reasoning', text: deltaRecord.reasoning }
    }
    if (typeof deltaRecord.thinking === 'string' && deltaRecord.thinking) {
      return { type: 'reasoning', text: deltaRecord.thinking }
    }
  }
  if (
    (record.type === 'response.reasoning_summary_text.delta' ||
      record.type === 'response.reasoning_text.delta') &&
    typeof record.delta === 'string'
  ) {
    return { type: 'reasoning', text: record.delta }
  }
  const choices = Array.isArray(record.choices) ? record.choices : []
  if (choices.length > 0) {
    const choice = choices[0] as Record<string, unknown>
    const delta = choice.delta as Record<string, unknown> | undefined
    const events: ChatStreamEvent[] = []
    if (delta) {
      const reasoning = delta.reasoning_content ?? delta.reasoning ?? delta.thinking
      if (typeof reasoning === 'string' && reasoning) {
        events.push({ type: 'reasoning', text: reasoning })
      }
      if (typeof delta.content === 'string' && delta.content) {
        events.push({ type: 'delta', text: delta.content })
      }
    }
    if (events.length === 0 && typeof choice.text === 'string' && choice.text) {
      events.push({ type: 'delta', text: choice.text })
    }
    if (choice.finish_reason) {
      events.push({ type: 'done', finishReason: String(choice.finish_reason) })
    }
    if (events.length > 0) return events.length === 1 ? events[0]! : events
  }
  // Gemini thought parts; emit every part and honor finishReason.
  // Gemini 思考部分；输出所有 part 并处理 finishReason。
  const candidates = Array.isArray(record.candidates) ? record.candidates : []
  if (candidates.length > 0) {
    const candidate = candidates[0] as Record<string, unknown>
    const content = candidate.content as Record<string, unknown> | undefined
    const parts = content && Array.isArray(content.parts) ? content.parts : []
    const events: ChatStreamEvent[] = []
    for (const rawPart of parts) {
      if (!rawPart || typeof rawPart !== 'object') continue
      const part = rawPart as Record<string, unknown>
      if (typeof part.text !== 'string' || !part.text) continue
      events.push(
        part.thought === true
          ? { type: 'reasoning', text: part.text }
          : { type: 'delta', text: part.text },
      )
    }
    if (candidate.finishReason) {
      events.push({ type: 'done', finishReason: String(candidate.finishReason) })
    }
    if (events.length > 0) return events.length === 1 ? events[0]! : events
  }
  const reasoning =
    record.reasoning_content ?? record.reasoning ?? (eventName === 'reasoning' ? record.thinking : null)
  if (typeof reasoning === 'string' && reasoning) {
    return { type: 'reasoning', text: reasoning }
  }
  const text = record.delta ?? record.content ?? record.text ?? record.token ?? record.message
  if (typeof text === 'string' && text) {
    if (record.type === 'message' || record.complete === true) {
      return { type: 'message', content: text }
    }
    // `event: message` with a `{content}` payload is a full replacement.
    // `event: message` 携带 `{content}` 载荷时为整段替换。
    if (effectiveEvent === 'message' && typeof record.content === 'string') {
      return { type: 'message', content: record.content }
    }
    return { type: 'delta', text }
  }
  if (nested) return defaultParser(nested, effectiveEvent)
  return null
}

export class ChatStreamController {
  private readonly options: ChatStreamOptions
  private readonly emitter = new Emitter<ChatStreamEvents>()
  private statusValue: ChatStreamStatus = 'idle'
  private socket: WebSocket | null = null
  private socketConnectTimer: ReturnType<typeof setTimeout> | null = null
  private socketIdleTimer: ReturnType<typeof setTimeout> | null = null
  private abortController: AbortController | null = null
  private pendingPayloads: ChatSendPayload[] = []
  private streamFinished = false

  constructor(options: ChatStreamOptions = {}) {
    this.options = { transport: 'sse', ...options }
  }

  get status(): ChatStreamStatus {
    return this.statusValue
  }

  on = this.emitter.on.bind(this.emitter)

  connect(): void {
    if (this.options.transport === 'websocket') this.connectWebSocket()
  }

  send(payload: ChatSendPayload): void {
    if (!this.options.url) {
      this.fail('A stream URL is required. | 需要流地址。')
      return
    }
    if (this.options.transport === 'websocket') {
      // A new turn starts a new stream, even if the socket idled after a previous done.
      // 新一轮发送开启新的流，即使套接字在上一次 done 后保持空闲。
      this.streamFinished = false
      // Queue while connecting; flush in order once the socket opens.
      // 连接中排队，握手完成后按顺序发送。
      this.pendingPayloads.push(payload)
      const state = this.socket?.readyState
      if (state === WebSocket.OPEN) {
        this.setStatus('open')
        this.flushPendingPayloads()
        this.armSocketIdle()
      } else if (state !== WebSocket.CONNECTING) {
        this.connectWebSocket()
      }
      return
    }
    void this.connectSse(payload)
  }

  close(): void {
    this.abortController?.abort()
    this.abortController = null
    this.clearSocketTimers()
    const socket = this.socket
    this.socket = null
    try {
      socket?.close(1000, 'client close')
    } catch {
      // Ignore close races. | 忽略关闭竞态。
    }
    this.pendingPayloads = []
    this.streamFinished = false
    this.setStatus('closed')
  }

  private setStatus(status: ChatStreamStatus): void {
    if (this.statusValue === status) return
    this.statusValue = status
    this.emit({ type: 'status', status })
  }

  private emit(event: ChatStreamEvent): void {
    this.emitter.emit('event', event)
  }

  private fail(message: string): void {
    // Deliver the detailed error before the status transition clears the active message.
    // 先交付详细错误，避免状态切换清空活动消息后错误文案丢失。
    this.clearSocketTimers()
    this.pendingPayloads = []
    this.emitter.emit('error', message)
    this.emit({ type: 'error', message })
    this.setStatus('error')
  }

  private clearSocketTimers(): void {
    if (this.socketConnectTimer) {
      clearTimeout(this.socketConnectTimer)
      this.socketConnectTimer = null
    }
    if (this.socketIdleTimer) {
      clearTimeout(this.socketIdleTimer)
      this.socketIdleTimer = null
    }
  }

  private armSocketIdle(): void {
    if (this.socketIdleTimer) {
      clearTimeout(this.socketIdleTimer)
      this.socketIdleTimer = null
    }
    const idleTimeout = normalizeTimeout(this.options.idleTimeoutMs, DEFAULT_IDLE_TIMEOUT)
    if (idleTimeout <= 0) return
    this.socketIdleTimer = setTimeout(() => {
      this.socketIdleTimer = null
      const socket = this.socket
      this.socket = null
      this.fail('Chat stream idle timeout. | 聊天流空闲超时。')
      try {
        socket?.close()
      } catch {
        // Ignore close races. | 忽略关闭竞态。
      }
    }, idleTimeout)
  }

  private parse(raw: unknown, eventName?: string): void {
    const parser = this.options.parse ?? defaultParser
    const result = parser(raw, eventName)
    if (!result) return
    const events = Array.isArray(result) ? result : [result]
    for (const event of events) {
      this.emit(event)
      if (event.type === 'done') {
        this.streamFinished = true
        this.setStatus('closed')
      } else if (event.type === 'error') {
        this.streamFinished = true
        this.setStatus('error')
      }
    }
  }

  private flushPendingPayloads(): void {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    const pending = this.pendingPayloads
    this.pendingPayloads = []
    for (const payload of pending) socket.send(JSON.stringify(payload))
  }

  private async connectSse(payload: ChatSendPayload): Promise<void> {
    this.abortController?.abort()
    const controller = new AbortController()
    this.abortController = controller
    this.streamFinished = false
    this.setStatus('connecting')
    const connectTimeout = normalizeTimeout(this.options.connectTimeoutMs, DEFAULT_CONNECT_TIMEOUT)
    const idleTimeout = normalizeTimeout(this.options.idleTimeoutMs, DEFAULT_IDLE_TIMEOUT)
    let connectTimedOut = false
    let idleTimedOut = false
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
    const connectTimer =
      connectTimeout > 0
        ? setTimeout(() => {
            connectTimedOut = true
            controller.abort()
          }, connectTimeout)
        : null
    try {
      const response = await fetch(this.options.url!, {
        method: 'POST',
        headers: {
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
          ...(this.options.headers ?? {}),
        },
        credentials: this.options.withCredentials ? 'include' : 'same-origin',
        body: JSON.stringify(payload),
        signal: controller.signal,
        cache: 'no-store',
      })
      if (connectTimer) clearTimeout(connectTimer)
      if (this.abortController !== controller) return
      if (connectTimedOut) {
        this.fail('Chat stream connection timed out. | 聊天流连接超时。')
        return
      }
      if (!response.ok || !response.body) throw new Error(`Chat stream failed with ${response.status}`)
      this.setStatus('open')
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!controller.signal.aborted) {
        const result =
          idleTimeout > 0
            ? await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
                let settled = false
                const idleTimer = setTimeout(() => {
                  if (settled) return
                  settled = true
                  idleTimedOut = true
                  controller.abort()
                  reject(new Error('Chat stream idle timeout. | 聊天流空闲超时。'))
                }, idleTimeout)
                reader!.read().then(
                  (value) => {
                    if (settled) return
                    settled = true
                    clearTimeout(idleTimer)
                    resolve(value)
                  },
                  (error: unknown) => {
                    if (settled) return
                    settled = true
                    clearTimeout(idleTimer)
                    reject(error)
                  },
                )
              })
            : await reader.read()
        const { value, done } = result
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        buffer = buffer.replace(/\r\n/g, '\n')
        if (buffer.length > MAX_SSE_BUFFER) {
          this.fail('SSE event is too large. | SSE 事件过大。')
          await reader.cancel().catch(() => undefined)
          controller.abort()
          break
        }
        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          this.dispatchSseChunk(chunk)
          boundary = buffer.indexOf('\n\n')
        }
        if (this.streamFinished) {
          // A done event ends the run; stop reading the body even if the server keeps it open.
          // done 事件表示本轮结束；即使服务端保持连接也应停止读取。
          await reader.cancel().catch(() => undefined)
          controller.abort()
          break
        }
      }
      if (!controller.signal.aborted && !this.streamFinished) {
        this.setStatus('closed')
        this.streamFinished = true
        this.emit({ type: 'done' })
      }
    } catch (error) {
      if (connectTimer) clearTimeout(connectTimer)
      if (this.abortController !== controller) return
      if (controller.signal.aborted && !connectTimedOut && !idleTimedOut) return
      if (reader) void reader.cancel().catch(() => undefined)
      if (connectTimedOut) {
        this.fail('Chat stream connection timed out. | 聊天流连接超时。')
        return
      }
      if (idleTimedOut) {
        this.fail('Chat stream idle timeout. | 聊天流空闲超时。')
        return
      }
      this.fail(error instanceof Error ? error.message : String(error))
    } finally {
      if (connectTimer) clearTimeout(connectTimer)
    }
  }

  private dispatchSseChunk(chunk: string): void {
    // Keep the name undefined when the block has no `event:` field so it stays a delta.
    // 未声明 `event:` 字段时保持 undefined，从而按增量处理。
    let eventName: string | undefined
    const data: string[] = []
    for (const line of chunk.split('\n')) {
      if (!line || line.startsWith(':')) continue
      const separator = line.indexOf(':')
      const field = separator === -1 ? line : line.slice(0, separator)
      let value = separator === -1 ? '' : line.slice(separator + 1)
      if (value.startsWith(' ')) value = value.slice(1)
      if (field === 'event') eventName = value
      else if (field === 'data') data.push(value)
    }
    if (data.length === 0) return
    const raw = data.join('\n')
    let parsed: unknown = raw
    try {
      parsed = JSON.parse(raw)
    } catch {
      // plain token
    }
    this.parse(parsed, eventName)
  }

  private connectWebSocket(): void {
    this.clearSocketTimers()
    const previous = this.socket
    this.socket = null
    try {
      previous?.close()
    } catch {
      // Ignore close races. | 忽略关闭竞态。
    }
    this.streamFinished = false
    this.setStatus('connecting')
    const connectTimeout = normalizeTimeout(this.options.connectTimeoutMs, DEFAULT_CONNECT_TIMEOUT)
    let opened = false
    let failed = false
    const failCurrent = (message: string): void => {
      if (failed) return
      failed = true
      this.fail(message)
    }
    try {
      const socket = new WebSocket(this.options.url!, this.options.protocols)
      this.socket = socket
      if (connectTimeout > 0) {
        this.socketConnectTimer = setTimeout(() => {
          this.socketConnectTimer = null
          if (opened || failed || this.socket !== socket) return
          failCurrent('Chat stream connection timed out. | 聊天流连接超时。')
          // Detach first so an asynchronous close cannot rewrite the error status.
          // 先解绑，避免异步 close 覆盖错误状态。
          this.socket = null
          try {
            socket.close()
          } catch {
            // Ignore close races. | 忽略关闭竞态。
          }
        }, connectTimeout)
      }
      socket.onopen = () => {
        if (this.socket !== socket) return
        opened = true
        if (this.socketConnectTimer) {
          clearTimeout(this.socketConnectTimer)
          this.socketConnectTimer = null
        }
        this.setStatus('open')
        this.flushPendingPayloads()
        this.armSocketIdle()
      }
      socket.onmessage = (event) => {
        if (this.socket !== socket || this.streamFinished) return
        this.armSocketIdle()
        let raw: unknown = event.data
        if (typeof raw === 'string') {
          try {
            raw = JSON.parse(raw)
          } catch {
            // plain token
          }
        }
        this.parse(raw)
        if (this.streamFinished && this.socketIdleTimer) {
          clearTimeout(this.socketIdleTimer)
          this.socketIdleTimer = null
        }
      }
      socket.onerror = () => {
        if (this.socket !== socket) return
        failCurrent('WebSocket error. | WebSocket 错误。')
        // Detach first so an asynchronous close cannot rewrite the error status.
        // 先解绑，避免异步 close 覆盖错误状态。
        this.socket = null
        try {
          socket.close()
        } catch {
          // Ignore close races. | 忽略关闭竞态。
        }
      }
      socket.onclose = () => {
        this.clearSocketTimers()
        if (this.socket !== socket) return
        this.socket = null
        if (failed) return
        // Closing before the handshake completes is a failure, not a normal completion.
        // 握手完成前关闭属于失败，而非正常结束。
        if (!opened) {
          this.fail('WebSocket closed before opening. | WebSocket 在打开前关闭。')
          return
        }
        if (this.statusValue !== 'error') this.setStatus('closed')
      }
    } catch (error) {
      this.clearSocketTimers()
      this.fail(error instanceof Error ? error.message : String(error))
    }
  }

  destroy(): void {
    this.close()
    this.emitter.clear()
  }
}

export function createChatStream(options: ChatStreamOptions = {}): ChatStreamController {
  return new ChatStreamController(options)
}

export { defaultParser as defaultChatStreamParser }