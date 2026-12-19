/*
 * Chat streaming controller for SSE and WebSocket transports.
 * Normalises common token/delta payloads (including OpenAI-style choices) into chat events.
 * 面向 SSE 与 WebSocket 的聊天流控制器。
 * 将常见 token/delta 载荷（包括 OpenAI 风格 choices）归一化为聊天事件。
 */
import { Emitter } from './emitter.js'

/** Maximum buffered bytes for one SSE event; larger payloads fail closed. | 单个 SSE 事件的最大缓冲字节数。 */
const MAX_SSE_BUFFER = 1024 * 1024

export type ChatStreamStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

export type ChatStreamEvent =
  | { type: 'delta'; text: string; id?: string }
  | { type: 'reasoning'; text: string; id?: string }
  | { type: 'message'; content: string; id?: string }
  | { type: 'done'; finishReason?: string }
  | { type: 'error'; message: string }
  | { type: 'status'; status: ChatStreamStatus }

export interface ChatStreamOptions {
  url?: string
  transport?: 'sse' | 'websocket'
  headers?: Record<string, string>
  withCredentials?: boolean
  protocols?: string | string[]
  /** Parser override; return null to ignore a payload. | 解析器覆盖；返回 null 忽略载荷。 */
  parse?: (raw: unknown, eventName?: string) => ChatStreamEvent | null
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

function defaultParser(raw: unknown, eventName = 'message'): ChatStreamEvent | null {
  if (raw === '[DONE]' || raw === 'DONE') return { type: 'done' }
  if (eventName === 'done' || eventName === 'end') return { type: 'done' }
  if (eventName === 'error') {
    return { type: 'error', message: typeof raw === 'string' ? raw : JSON.stringify(raw) }
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    if (text === '[DONE]') return { type: 'done' }
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        return defaultParser(JSON.parse(text), eventName)
      } catch {
        // plain token
      }
    }
    return eventName === 'message' || eventName === 'delta'
      ? { type: 'delta', text: raw }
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
  // Anthropic thinking deltas and OpenAI Responses reasoning summaries.
  // Anthropic 思考增量与 OpenAI Responses 推理摘要。
  const deltaObject = record.delta
  if (deltaObject && typeof deltaObject === 'object') {
    const deltaRecord = deltaObject as Record<string, unknown>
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
    if (delta) {
      const reasoning =
        delta.reasoning_content ?? delta.reasoning ?? delta.thinking
      if (typeof reasoning === 'string' && reasoning) {
        return { type: 'reasoning', text: reasoning }
      }
      if (typeof delta.content === 'string' && delta.content) {
        return { type: 'delta', text: delta.content }
      }
    }
    if (typeof choice.text === 'string' && choice.text) return { type: 'delta', text: choice.text }
    if (choice.finish_reason) return { type: 'done', finishReason: String(choice.finish_reason) }
  }
  // Gemini thought parts. | Gemini 思考部分。
  const candidates = Array.isArray(record.candidates) ? record.candidates : []
  if (candidates.length > 0) {
    const candidate = candidates[0] as Record<string, unknown>
    const content = candidate.content as Record<string, unknown> | undefined
    const parts = content && Array.isArray(content.parts) ? content.parts : []
    const part = parts[0] as Record<string, unknown> | undefined
    if (part && typeof part.text === 'string') {
      return part.thought === true
        ? { type: 'reasoning', text: part.text }
        : { type: 'delta', text: part.text }
    }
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
    return { type: 'delta', text }
  }
  if (nested) return defaultParser(nested, eventName)
  return null
}

export class ChatStreamController {
  private readonly options: ChatStreamOptions
  private readonly emitter = new Emitter<ChatStreamEvents>()
  private statusValue: ChatStreamStatus = 'idle'
  private socket: WebSocket | null = null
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
      // Queue while connecting; flush in order once the socket opens.
      // 连接中排队，握手完成后按顺序发送。
      this.pendingPayloads.push(payload)
      const state = this.socket?.readyState
      if (state === WebSocket.OPEN) {
        this.setStatus('open')
        this.flushPendingPayloads()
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
    this.socket?.close(1000, 'client close')
    this.socket = null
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
    this.setStatus('error')
    this.emitter.emit('error', message)
    this.emit({ type: 'error', message })
  }

  private parse(raw: unknown, eventName?: string): void {
    const parser = this.options.parse ?? defaultParser
    const event = parser(raw, eventName)
    if (!event) return
    this.emit(event)
    if (event.type === 'done') {
      this.streamFinished = true
      this.setStatus('closed')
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
      if (!response.ok || !response.body) throw new Error(`Chat stream failed with ${response.status}`)
      this.setStatus('open')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read()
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
      if (controller.signal.aborted) return
      this.fail(error instanceof Error ? error.message : String(error))
    }
  }

  private dispatchSseChunk(chunk: string): void {
    let eventName = 'message'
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
    this.socket?.close()
    this.streamFinished = false
    this.setStatus('connecting')
    try {
      const socket = new WebSocket(this.options.url!, this.options.protocols)
      this.socket = socket
      socket.onopen = () => {
        if (this.socket !== socket) return
        this.setStatus('open')
        this.flushPendingPayloads()
      }
      socket.onmessage = (event) => {
        if (this.socket !== socket) return
        let raw: unknown = event.data
        if (typeof raw === 'string') {
          try {
            raw = JSON.parse(raw)
          } catch {
            // plain token
          }
        }
        this.parse(raw)
      }
      socket.onerror = () => {
        if (this.socket !== socket) return
        this.fail('WebSocket error. | WebSocket 错误。')
      }
      socket.onclose = () => {
        if (this.socket === socket) this.socket = null
        if (this.statusValue !== 'error') this.setStatus('closed')
      }
    } catch (error) {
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