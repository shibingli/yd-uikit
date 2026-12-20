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

/** Maximum number of reconnect attempts. | 最大重连次数。 */
const MAX_RECONNECT_ATTEMPTS = 5
/** Maximum reconnect base delay in ms. | 最大重连基础延迟（毫秒）。 */
const MAX_RECONNECT_BASE_DELAY = 30_000
/** Maximum reconnect delay cap in ms. | 最大重连延迟上限（毫秒）。 */
const MAX_RECONNECT_DELAY = 60_000
/** Default attempts when reconnection is enabled without an explicit count. | 启用重连但未指定次数时的默认值。 */
const DEFAULT_RECONNECT_ATTEMPTS = 3
/** Default base delay when reconnection is enabled. | 启用重连时的默认基础延迟。 */
const DEFAULT_RECONNECT_BASE_DELAY = 1_000
/** Default delay cap when reconnection is enabled. | 启用重连时的默认延迟上限。 */
const DEFAULT_RECONNECT_MAX_DELAY = 30_000

const CONNECT_TIMEOUT_MESSAGE = 'Chat stream connection timed out. | 聊天流连接超时。'
const IDLE_TIMEOUT_MESSAGE = 'Chat stream idle timeout. | 聊天流空闲超时。'
const EOF_MESSAGE = 'Chat stream ended before completion. | 聊天流在完成前结束。'
const ABNORMAL_CLOSE_MESSAGE = 'WebSocket closed abnormally. | WebSocket 异常关闭。'

/**
 * Standard close codes that signal an abnormal termination rather than completion.
 * 1001 (going away), 1012 (service restart) and 1013 (try again later) describe
 * temporary unavailability, so they stay retryable instead of counting as completion.
 * 1005 (no status code) is a clean close, so it is not listed.
 * 表示异常终止而非正常完成的标准关闭码。
 * 1001（离开）、1012（服务重启）与 1013（稍后重试）表示临时不可用，
 * 因此保持可重试，而非视为完成；1005（无状态码）属于干净关闭，故不列入。
 */
const ABNORMAL_CLOSE_CODES = new Set([
  1001, 1002, 1003, 1006, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 1015,
])

function isGracefulClose(code: number | undefined): boolean {
  // A missing code (older clients) still counts as an orderly close. | 缺失关闭码（旧客户端）仍视为有序关闭。
  if (typeof code !== 'number') return true
  return !ABNORMAL_CLOSE_CODES.has(code)
}

function normalizeTimeout(value: number | undefined, fallback: number): number {
  if (value === 0) return 0
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

interface NormalizedReconnectOptions {
  attempts: number
  baseDelayMs: number
  maxDelayMs: number
}

function normalizeReconnect(value: ChatReconnectOptions | undefined): NormalizedReconnectOptions {
  // Omitting the option disables reconnection entirely. | 省略该选项即完全禁用重连。
  if (!value) return { attempts: 0, baseDelayMs: 0, maxDelayMs: 0 }
  const attempts = clampInteger(
    value.attempts,
    0,
    MAX_RECONNECT_ATTEMPTS,
    DEFAULT_RECONNECT_ATTEMPTS,
  )
  const baseDelayMs = clampInteger(
    value.baseDelayMs,
    0,
    MAX_RECONNECT_BASE_DELAY,
    DEFAULT_RECONNECT_BASE_DELAY,
  )
  const fallbackMaxDelay = Math.min(
    MAX_RECONNECT_DELAY,
    Math.max(baseDelayMs, DEFAULT_RECONNECT_MAX_DELAY),
  )
  const maxDelayMs = clampInteger(
    value.maxDelayMs,
    baseDelayMs,
    MAX_RECONNECT_DELAY,
    fallbackMaxDelay,
  )
  return { attempts, baseDelayMs, maxDelayMs }
}

function reconnectDelay(options: NormalizedReconnectOptions, attempt: number): number {
  // Attempt numbers are 1-based; the first retry waits baseDelayMs. | 次数从 1 开始；首次重试等待 baseDelayMs。
  const exponential = options.baseDelayMs * 2 ** Math.max(0, attempt - 1)
  return Math.min(options.maxDelayMs, Math.max(0, exponential))
}

type SseAttemptOutcome = { kind: 'terminal' } | { kind: 'retry'; message: string }

const SSE_TERMINAL: SseAttemptOutcome = { kind: 'terminal' }

/**
 * Parses a transport token as JSON only when it is a structured object/array payload.
 * Primitive, whitespace and marker tokens stay verbatim so they reach the parser as text.
 * 仅当传输 token 是结构化对象/数组载荷时才按 JSON 解析；基元、空白与标记 token
 * 原样保留，以文本形式进入解析器。
 */
function parseStructuredToken(raw: string): unknown {
  const text = raw.trim()
  if (!text.startsWith('{') && !text.startsWith('[')) return raw
  try {
    return JSON.parse(text)
  } catch {
    return raw
  }
}

export type ChatStreamStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

export type ChatStreamEvent =
  | { type: 'delta'; text: string; id?: string }
  | { type: 'reasoning'; text: string; id?: string }
  | { type: 'message'; content: string; id?: string }
  | { type: 'done'; finishReason?: string }
  | { type: 'error'; message: string }
  | { type: 'status'; status: ChatStreamStatus }
  | { type: 'reconnect'; attempt: number; delayMs: number }

export interface ChatReconnectOptions {
  /** Maximum retry attempts, clamped to 0..5. Defaults to 3 when reconnection is enabled. */
  /** 最大重试次数，限制在 0..5；启用重连时默认 3。 */
  attempts?: number
  /** Base backoff delay in ms, clamped to 0..30000. Defaults to 1000. */
  /** 基础退避延迟（毫秒），限制在 0..30000，默认 1000。 */
  baseDelayMs?: number
  /** Backoff delay cap in ms, clamped to baseDelayMs..60000. Defaults to 30000. */
  /** 退避延迟上限（毫秒），限制在 baseDelayMs..60000，默认 30000。 */
  maxDelayMs?: number
}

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
  /** Opt-in stream reconnection; omitted disables retries. | 可选流重连；省略即禁用重试。 */
  reconnect?: ChatReconnectOptions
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
    if (!text) {
      // Whitespace-only tokens are real deltas; only an empty string is ignored.
      // 纯空白 token 是真实增量；仅空字符串被忽略。
      if (!raw) return null
      return effectiveEvent === 'message'
        ? { type: 'message', content: raw }
        : { type: 'delta', text: raw }
    }
    if (text === '[DONE]') return { type: 'done' }
    // Parse JSON only for structured payloads; primitives such as `42`, `true` and
    // `null` stay plain text deltas instead of being rejected by the object branch.
    // 仅对结构化载荷解析 JSON；`42`、`true`、`null` 等基元保持文本增量，不会被对象分支丢弃。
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
  private readonly reconnect: NormalizedReconnectOptions
  private readonly emitter = new Emitter<ChatStreamEvents>()
  private statusValue: ChatStreamStatus = 'idle'
  private socket: WebSocket | null = null
  private socketConnectTimer: ReturnType<typeof setTimeout> | null = null
  private socketIdleTimer: ReturnType<typeof setTimeout> | null = null
  private abortController: AbortController | null = null
  private pendingPayloads: ChatSendPayload[] = []
  private streamFinished = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectResolve: (() => void) | null = null
  private streamGeneration = 0
  private lastEventId: string | undefined
  /** Observable output (delta/message/reasoning) in the active stream turn. */
  /** 当前流轮次已产生的可见输出（delta/message/reasoning）。 */
  private hasOutput = false
  private wsRetryPayloads: ChatSendPayload[] = []
  private wsReconnectAttempt = 0

  constructor(options: ChatStreamOptions = {}) {
    this.options = { transport: 'sse', ...options }
    this.reconnect = normalizeReconnect(options.reconnect)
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
      const finishedBeforeSend = this.streamFinished
      this.streamFinished = false
      // A new send supersedes any pending retry and starts a fresh retry budget.
      // 新发送取代待执行的重试，并开启新的重试预算。
      if (this.reconnectTimer) {
        this.cancelReconnect()
        this.pendingPayloads = []
        this.wsRetryPayloads = []
      } else if (finishedBeforeSend || this.hasOutput) {
        // A new turn after output or completion starts a clean retry batch.
        // 有输出或已完成后开启新轮次时，重试批次从空开始。
        this.wsRetryPayloads = []
      }
      this.hasOutput = false
      this.wsRetryPayloads.push(payload)
      this.wsReconnectAttempt = 0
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
    // Invalidate every pending async continuation before tearing down transport state.
    // 在拆除传输状态前使所有待执行的异步续体失效。
    this.streamGeneration += 1
    this.cancelReconnect()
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
    this.lastEventId = undefined
    this.hasOutput = false
    this.wsRetryPayloads = []
    this.wsReconnectAttempt = 0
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
    this.cancelReconnect()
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

  private cancelReconnect(): void {
    const timer = this.reconnectTimer
    if (timer) {
      clearTimeout(timer)
      this.reconnectTimer = null
    }
    const resolve = this.reconnectResolve
    this.reconnectResolve = null
    resolve?.()
  }

  private waitForReconnect(
    delayMs: number,
    generation: number,
    runController: AbortController,
  ): Promise<boolean> {
    if (this.streamGeneration !== generation || runController.signal.aborted) {
      return Promise.resolve(false)
    }
    this.cancelReconnect()
    return new Promise<boolean>((resolve) => {
      // Cancellation resolves false; only an intact timer proceeds with the retry.
      // 取消时以 false 结束；仅完整等待到期的定时器才继续重试。
      this.reconnectResolve = () => resolve(false)
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null
        this.reconnectResolve = null
        resolve(this.streamGeneration === generation && !runController.signal.aborted)
      }, delayMs)
    })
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
      if (this.scheduleWebSocketRetry()) {
        // A reconnect listener may already have replaced the socket. | 重连监听者可能已替换套接字。
        if (this.socket === socket) this.socket = null
        try {
          socket?.close()
        } catch {
          // Ignore close races. | 忽略关闭竞态。
        }
        return
      }
      this.socket = null
      this.fail(IDLE_TIMEOUT_MESSAGE)
      try {
        socket?.close()
      } catch {
        // Ignore close races. | 忽略关闭竞态。
      }
    }, idleTimeout)
  }

  private scheduleWebSocketRetry(): boolean {
    // Retrying after observable output would duplicate text, so it is forbidden.
    // 已有可见输出后重试会重复文本，因此禁止。
    if (this.streamFinished || this.hasOutput) return false
    if (this.reconnect.attempts <= 0 || this.wsReconnectAttempt >= this.reconnect.attempts) {
      return false
    }
    this.wsReconnectAttempt += 1
    const attempt = this.wsReconnectAttempt
    const delayMs = reconnectDelay(this.reconnect, attempt)
    this.cancelReconnect()
    this.clearSocketTimers()
    // Resend every payload of the current turn that has not produced output.
    // 重发当前轮次中尚未产生输出的所有载荷。
    this.pendingPayloads = [...this.wsRetryPayloads]
    this.setStatus('connecting')
    // Arm the timer before announcing so a listener that calls send()/close()
    // synchronously can cancel it; the announcement still precedes the wait.
    // 先装载定时器再公布，使同步调用 send()/close() 的监听者可取消它；
    // 公布仍发生在等待之前。
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.reconnectResolve = null
      if (this.streamFinished) return
      this.connectWebSocket()
    }, delayMs)
    this.emit({ type: 'reconnect', attempt, delayMs })
    return true
  }

  private parse(raw: unknown, eventName?: string): void {
    const parser = this.options.parse ?? defaultParser
    const result = parser(raw, eventName)
    if (!result) return
    const events = Array.isArray(result) ? result : [result]
    for (const event of events) {
      // A done/error closes the run; never surface later events from the same payload.
      // done/error 结束本轮；同一载荷中的后续事件不得再派发。
      if (this.streamFinished) break
      if (event.type === 'delta' || event.type === 'reasoning' || event.type === 'message') {
        // Partial output blocks unsafe replays for both transports; SSE additionally
        // requires a Last-Event-ID before it may retry after output.
        // 部分输出会阻止两种传输的不安全重放；SSE 在有输出后还须具备
        // Last-Event-ID 才可重试。
        this.hasOutput = true
        // Parsed events may carry the resume id instead of an SSE `id:` field.
        // 解析后的事件可能携带恢复 id，而非 SSE `id:` 字段。
        if (event.id) this.lastEventId = event.id
      }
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
    this.cancelReconnect()
    const runController = new AbortController()
    this.abortController = runController
    this.streamFinished = false
    this.lastEventId = undefined
    // A new request starts with no observable output; retries within it may only
    // replay when the server provided a resume id.
    // 新请求从无可见输出开始；请求内的重试仅在服务端提供续传 id 时才可重放。
    this.hasOutput = false
    const generation = ++this.streamGeneration
    this.setStatus('connecting')
    let attempt = 0
    while (true) {
      const outcome = await this.runSseAttempt(payload, runController, generation)
      if (this.streamGeneration !== generation || runController.signal.aborted) return
      if (outcome.kind === 'terminal') return
      if (attempt >= this.reconnect.attempts) {
        // No retry budget remains: surface exactly one terminal error.
        // 无剩余重试预算：只抛出一个终止错误。
        this.fail(outcome.message)
        return
      }
      attempt += 1
      const delayMs = reconnectDelay(this.reconnect, attempt)
      // Backoff keeps the stream in the connecting state and announces the retry.
      // 退避期间保持连接状态并公布重试信息。
      this.setStatus('connecting')
      this.emit({ type: 'reconnect', attempt, delayMs })
      const shouldRetry = await this.waitForReconnect(delayMs, generation, runController)
      if (!shouldRetry) return
    }
  }

  private canRetrySse(): boolean {
    // Replaying after partial output without a resume id would duplicate text.
    // 部分输出后若无续传 id 就重放会重复文本。
    return !this.hasOutput || this.lastEventId !== undefined
  }

  private retrySseOrFail(message: string): SseAttemptOutcome {
    if (!this.canRetrySse()) {
      // Stop with one terminal error instead of replaying the partial answer.
      // 以单个终止错误停止，避免重放部分回答。
      this.fail(message)
      return SSE_TERMINAL
    }
    return { kind: 'retry', message }
  }

  private async runSseAttempt(
    payload: ChatSendPayload,
    runController: AbortController,
    generation: number,
  ): Promise<SseAttemptOutcome> {
    const attemptController = new AbortController()
    const abortAttempt = (): void => attemptController.abort()
    if (runController.signal.aborted) attemptController.abort()
    else runController.signal.addEventListener('abort', abortAttempt, { once: true })
    const connectTimeout = normalizeTimeout(this.options.connectTimeoutMs, DEFAULT_CONNECT_TIMEOUT)
    const idleTimeout = normalizeTimeout(this.options.idleTimeoutMs, DEFAULT_IDLE_TIMEOUT)
    let connectTimedOut = false
    let idleTimedOut = false
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
    const connectTimer =
      connectTimeout > 0
        ? setTimeout(() => {
            connectTimedOut = true
            attemptController.abort()
          }, connectTimeout)
        : null
    try {
      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...(this.options.headers ?? {}),
      }
      // Resume from the last observed event id when retrying. | 重试时从最后观察到的事件 id 续传。
      if (this.lastEventId) headers['Last-Event-ID'] = this.lastEventId
      const response = await fetch(this.options.url!, {
        method: 'POST',
        headers,
        credentials: this.options.withCredentials ? 'include' : 'same-origin',
        body: JSON.stringify(payload),
        signal: attemptController.signal,
        cache: 'no-store',
      })
      if (connectTimer) clearTimeout(connectTimer)
      if (this.streamGeneration !== generation) return SSE_TERMINAL
      if (connectTimedOut) return this.retrySseOrFail(CONNECT_TIMEOUT_MESSAGE)
      if (!response.ok) {
        const message = `Chat stream failed with ${response.status}`
        // 4xx responses are explicit rejections and must never be retried.
        // 4xx 响应是明确拒绝，绝不能重试。
        if (response.status >= 400 && response.status < 500) {
          this.fail(message)
          return SSE_TERMINAL
        }
        return this.retrySseOrFail(message)
      }
      if (!response.body) {
        return this.retrySseOrFail(`Chat stream failed with ${response.status}`)
      }
      this.setStatus('open')
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!attemptController.signal.aborted) {
        const result =
          idleTimeout > 0
            ? await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
                let settled = false
                const idleTimer = setTimeout(() => {
                  if (settled) return
                  settled = true
                  idleTimedOut = true
                  attemptController.abort()
                  reject(new Error(IDLE_TIMEOUT_MESSAGE))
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
        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          if (chunk.length > MAX_SSE_BUFFER) {
            this.fail('SSE event is too large. | SSE 事件过大。')
            await reader.cancel().catch(() => undefined)
            attemptController.abort()
            return SSE_TERMINAL
          }
          this.dispatchSseChunk(chunk)
          // A done event ends the run; later events in this read must not be emitted.
          // done 事件结束本轮；本次读取中的后续事件不得再派发。
          if (this.streamFinished) break
          boundary = buffer.indexOf('\n\n')
        }
        if (this.streamFinished) {
          // Stop reading the body even if the server keeps it open.
          // 即使服务端保持连接也应停止读取。
          await reader.cancel().catch(() => undefined)
          attemptController.abort()
          return SSE_TERMINAL
        }
        // The cap applies to the unterminated remainder; complete events were already dispatched.
        // 上限仅作用于未终止的剩余缓冲；完整事件已经派发。
        if (buffer.length > MAX_SSE_BUFFER) {
          this.fail('SSE event is too large. | SSE 事件过大。')
          await reader.cancel().catch(() => undefined)
          attemptController.abort()
          return SSE_TERMINAL
        }
      }
      if (this.streamGeneration !== generation) return SSE_TERMINAL
      if (this.streamFinished) return SSE_TERMINAL
      if (attemptController.signal.aborted) {
        if (idleTimedOut) return this.retrySseOrFail(IDLE_TIMEOUT_MESSAGE)
        if (connectTimedOut) return this.retrySseOrFail(CONNECT_TIMEOUT_MESSAGE)
        // Caller abort: terminate silently. | 调用方中止：静默终止。
        return SSE_TERMINAL
      }
      // Flush decoder bytes and dispatch the final unterminated event before deciding EOF.
      // 在判定 EOF 前冲刷解码器字节并派发最后一个未终止事件。
      buffer += decoder.decode()
      buffer = buffer.replace(/\r\n/g, '\n')
      if (buffer.length > MAX_SSE_BUFFER) {
        this.fail('SSE event is too large. | SSE 事件过大。')
        return SSE_TERMINAL
      }
      if (buffer.trim()) this.dispatchSseChunk(buffer)
      if (this.streamFinished) return SSE_TERMINAL
      if (this.reconnect.attempts > 0 && this.canRetrySse()) {
        // EOF without a done marker is ambiguous when reconnection is enabled: retry.
        // A partial answer without a resume id completes through the fallback done
        // below instead, so its deltas are never replayed.
        // 启用重连时，无 done 标记的 EOF 具有歧义：应重试。
        // 无续传 id 的部分回答改为经下方兜底 done 完成，其增量绝不重放。
        return { kind: 'retry', message: EOF_MESSAGE }
      }
      // Emit the fallback done only after the tail event. | 仅在尾块之后发送兜底 done。
      this.setStatus('closed')
      this.streamFinished = true
      this.emit({ type: 'done' })
      return SSE_TERMINAL
    } catch (error) {
      if (connectTimer) clearTimeout(connectTimer)
      if (this.streamGeneration !== generation) return SSE_TERMINAL
      if (this.streamFinished) return SSE_TERMINAL
      if (reader) void reader.cancel().catch(() => undefined)
      if (connectTimedOut) return this.retrySseOrFail(CONNECT_TIMEOUT_MESSAGE)
      if (idleTimedOut) return this.retrySseOrFail(IDLE_TIMEOUT_MESSAGE)
      if (attemptController.signal.aborted) return SSE_TERMINAL
      return this.retrySseOrFail(error instanceof Error ? error.message : String(error))
    } finally {
      if (connectTimer) clearTimeout(connectTimer)
      runController.signal.removeEventListener('abort', abortAttempt)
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
      else if (field === 'id') {
        // An empty id resets resumption, matching the SSE specification.
        // 空 id 会重置续传位置，符合 SSE 规范。
        this.lastEventId = value || undefined
      }
    }
    if (data.length === 0) return
    this.parse(parseStructuredToken(data.join('\n')), eventName)
  }

  private connectWebSocket(): void {
    this.cancelReconnect()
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
          if (this.scheduleWebSocketRetry()) {
            // Detach first so the close below cannot rewrite the retry state.
            // A reconnect listener may already have replaced the socket.
            // 先解绑，避免下方关闭操作改写重试状态；重连监听者可能已替换套接字。
            if (this.socket === socket) this.socket = null
            try {
              socket.close()
            } catch {
              // Ignore close races. | 忽略关闭竞态。
            }
            return
          }
          failCurrent(CONNECT_TIMEOUT_MESSAGE)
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
        if (typeof raw === 'string') raw = parseStructuredToken(raw)
        this.parse(raw)
        if (this.streamFinished && this.socketIdleTimer) {
          clearTimeout(this.socketIdleTimer)
          this.socketIdleTimer = null
        }
      }
      socket.onerror = () => {
        if (this.socket !== socket) return
        if (this.scheduleWebSocketRetry()) {
          // Detach first so the close below cannot rewrite the retry state.
          // A reconnect listener may already have replaced the socket.
          // 先解绑，避免下方关闭操作改写重试状态；重连监听者可能已替换套接字。
          if (this.socket === socket) this.socket = null
          try {
            socket.close()
          } catch {
            // Ignore close races. | 忽略关闭竞态。
          }
          return
        }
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
      socket.onclose = (event: CloseEvent) => {
        this.clearSocketTimers()
        if (this.socket !== socket) return
        this.socket = null
        if (failed) return
        // Closing before the handshake completes is a transient failure, not completion.
        // 握手完成前关闭属于瞬时失败，而非正常结束。
        if (!opened) {
          if (this.scheduleWebSocketRetry()) return
          this.fail('WebSocket closed before opening. | WebSocket 在打开前关闭。')
          return
        }
        if (!this.streamFinished && !isGracefulClose(event?.code)) {
          // An abnormal close can be retried only before any observable output.
          // 异常关闭仅在尚无可见输出时才能重试。
          if (this.scheduleWebSocketRetry()) return
          if (!this.hasOutput && this.reconnect.attempts > 0) {
            // The retry budget is exhausted: surface exactly one terminal error.
            // 重试预算耗尽：只抛出一个终止错误。
            this.fail(ABNORMAL_CLOSE_MESSAGE)
            return
          }
          // Partial output or reconnection disabled: keep the existing closed semantics.
          // 已有部分输出或未启用重连：保持既有 closed 语义。
          this.setStatus('closed')
          return
        }
        // A graceful close after a successful stream still terminates the run when the
        // server omitted an explicit done, so done-only consumers cannot wait forever.
        // 流成功建立后服务端若未显式发送 done 便优雅关闭，仍需结束本轮，
        // 避免仅监听 done 的消费方永久等待。
        if (!this.streamFinished && isGracefulClose(event?.code)) {
          this.streamFinished = true
          this.emit({ type: 'done' })
        }
        // Error closes and explicit error events keep their error/closed state.
        // 异常关闭与显式错误事件保持原有 error/closed 状态。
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