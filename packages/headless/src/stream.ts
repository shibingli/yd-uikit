/*
 * Log stream controller for SSE and WebSocket sources with bounded buffering and reconnects.
 * 面向 SSE 与 WebSocket 的日志流控制器，提供有界缓冲与重连。
 */
import { Emitter } from './emitter.js'

export type YdLogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | (string & {})

export interface YdLogEntry {
  id: string
  timestamp: number
  level: YdLogLevel
  message: string
  source?: string
  data?: Record<string, unknown>
}

export type YdStreamStatus =
  | 'idle'
  | 'connecting'
  | 'open'
  | 'reconnecting'
  | 'closed'
  | 'error'

export type YdLogParser = (raw: unknown) => YdLogEntry | YdLogEntry[] | null

export interface LogStreamOptions {
  url?: string
  transport?: 'sse' | 'websocket'
  protocols?: string | string[]
  headers?: Record<string, string>
  withCredentials?: boolean
  maxEntries?: number
  autoConnect?: boolean
  eventName?: string
  reconnect?: boolean
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  parse?: YdLogParser
}

interface LogStreamEvents extends Record<string, unknown[]> {
  entry: [YdLogEntry]
  entries: [YdLogEntry[]]
  status: [YdStreamStatus]
  error: [string]
  clear: []
}

let sequence = 0
function nextId(): string {
  sequence += 1
  return `log-${Date.now().toString(36)}-${sequence.toString(36)}`
}

function normalizeLevel(value: unknown): YdLogLevel {
  if (typeof value !== 'string') return 'info'
  const level = value.toLowerCase()
  if (level === 'warning') return 'warn'
  if (level === 'critical' || level === 'crit') return 'fatal'
  return level
}

function timestampOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return Date.now()
}

/** Default parser understands JSON logs and plain text lines. */
export function defaultLogParser(raw: unknown): YdLogEntry | null {
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
      try {
        return defaultLogParser(JSON.parse(text))
      } catch {
        // Not JSON; keep the raw line. | 非 JSON，保留原始行。
      }
    }
    return {
      id: nextId(),
      timestamp: Date.now(),
      level: 'info',
      message: text,
    }
  }
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    const message = record.message ?? record.msg ?? record.text ?? record.log
    if (message === undefined && !record.data) return null
    return {
      id: typeof record.id === 'string' ? record.id : nextId(),
      timestamp: timestampOf(record.timestamp ?? record.time ?? record.ts),
      level: normalizeLevel(record.level ?? record.severity),
      message: typeof message === 'string' ? message : message === undefined ? '' : JSON.stringify(message),
      ...(typeof record.source === 'string' ? { source: record.source } : {}),
      ...(record.data && typeof record.data === 'object'
        ? { data: record.data as Record<string, unknown> }
        : {}),
    }
  }
  return null
}

/**
 * Owns the transport, reconnect loop and in-memory buffer. UI components subscribe and decide
 * how to render; no rendering or DOM work happens here.
 * 负责传输、重连循环与内存缓冲。界面组件订阅并决定渲染方式；此处不做渲染或 DOM 操作。
 */
export class LogStreamController {
  private readonly options: Required<
    Pick<LogStreamOptions, 'maxEntries' | 'reconnect' | 'maxRetries' | 'baseDelayMs' | 'maxDelayMs'>
  > &
    LogStreamOptions
  private readonly emitter = new Emitter<LogStreamEvents>()
  private buffer: YdLogEntry[] = []
  private start = 0
  private statusValue: YdStreamStatus = 'idle'
  private abortController: AbortController | null = null
  private socket: WebSocket | null = null
  private retryCount = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = true

  constructor(options: LogStreamOptions = {}) {
    this.options = {
      transport: 'sse',
      maxEntries: 10_000,
      autoConnect: true,
      reconnect: true,
      maxRetries: 8,
      baseDelayMs: 500,
      maxDelayMs: 15_000,
      ...options,
    }
    if (this.options.autoConnect && this.options.url) this.connect()
  }

  get status(): YdStreamStatus {
    return this.statusValue
  }

  get entries(): YdLogEntry[] {
    return this.start === 0 ? this.buffer : this.buffer.slice(this.start)
  }

  get size(): number {
    return this.buffer.length - this.start
  }

  on = this.emitter.on.bind(this.emitter)

  connect(): void {
    if (!this.options.url) {
      this.setStatus('error')
      this.emitter.emit('error', 'A URL is required to connect. | 连接需要 URL。')
      return
    }
    this.stopped = false
    if (this.options.transport === 'websocket') this.connectWebSocket()
    else this.connectSse()
  }

  disconnect(): void {
    this.stopped = true
    this.clearReconnectTimer()
    this.abortController?.abort()
    this.abortController = null
    this.socket?.close(1000, 'client disconnect')
    this.socket = null
    if (this.statusValue !== 'closed') this.setStatus('closed')
  }

  reconnect(): void {
    this.disconnect()
    this.retryCount = 0
    this.connect()
  }

  clear(): void {
    this.buffer = []
    this.start = 0
    this.emitter.emit('clear')
    if (this.emitter.hasListeners('entries')) this.emitter.emit('entries', this.entries)
  }

  append(entry: YdLogEntry | YdLogEntry[]): void {
    const entries = Array.isArray(entry) ? entry : [entry]
    for (const item of entries) {
      this.buffer.push(item)
      this.emitter.emit('entry', item)
    }
    const overflow = this.size - this.options.maxEntries
    if (overflow > 0) {
      this.start += overflow
      // Compact occasionally so the backing array stays bounded without O(n) copies per line.
      // 偶尔压缩底层数组，避免每条日志都产生 O(n) 复制。
      if (this.start > 1024 && this.start * 2 > this.buffer.length) {
        this.buffer = this.buffer.slice(this.start)
        this.start = 0
      }
    }
    if (this.emitter.hasListeners('entries')) this.emitter.emit('entries', this.entries)
  }

  send(data: string | ArrayBuffer | Blob): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) this.socket.send(data)
  }

  private setStatus(status: YdStreamStatus): void {
    if (status === this.statusValue) return
    this.statusValue = status
    this.emitter.emit('status', status)
  }

  private parse(raw: unknown): void {
    const parser = this.options.parse ?? defaultLogParser
    const result = parser(raw)
    if (result) this.append(result)
  }

  private async connectSse(): Promise<void> {
    this.clearReconnectTimer()
    this.abortController?.abort()
    const controller = new AbortController()
    this.abortController = controller
    this.setStatus(this.retryCount > 0 ? 'reconnecting' : 'connecting')
    try {
      const response = await fetch(this.options.url!, {
        headers: {
          Accept: 'text/event-stream',
          ...(this.options.headers ?? {}),
        },
        credentials: this.options.withCredentials ? 'include' : 'same-origin',
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok || !response.body) {
        throw new Error(`SSE request failed with ${response.status}`)
      }
      this.setStatus('open')
      this.retryCount = 0
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        buffer = buffer.replace(/\r\n/g, '\n')
        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          this.dispatchSseChunk(chunk)
          boundary = buffer.indexOf('\n\n')
        }
      }
      if (!controller.signal.aborted) {
        this.setStatus('closed')
        this.scheduleReconnect()
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      this.emitter.emit('error', message)
      this.setStatus('error')
      this.scheduleReconnect()
    }
  }

  private dispatchSseChunk(chunk: string): void {
    let eventName = 'message'
    const dataLines: string[] = []
    let id = ''
    for (const line of chunk.split('\n')) {
      if (line.startsWith(':')) continue
      const separator = line.indexOf(':')
      const field = separator === -1 ? line : line.slice(0, separator)
      let value = separator === -1 ? '' : line.slice(separator + 1)
      if (value.startsWith(' ')) value = value.slice(1)
      if (field === 'event') eventName = value
      else if (field === 'data') dataLines.push(value)
      else if (field === 'id') id = value
    }
    if (this.options.eventName && eventName !== this.options.eventName) return
    if (dataLines.length === 0) return
    const data = dataLines.join('\n')
    let parsed: unknown = data
    try {
      parsed = JSON.parse(data)
    } catch {
      // Plain text event. | 纯文本事件。
    }
    if (parsed && typeof parsed === 'object' && id) {
      ;(parsed as Record<string, unknown>).id ??= id
    }
    this.parse(parsed)
  }

  private connectWebSocket(): void {
    this.clearReconnectTimer()
    this.socket?.close()
    this.setStatus(this.retryCount > 0 ? 'reconnecting' : 'connecting')
    try {
      const socket = new WebSocket(this.options.url!, this.options.protocols)
      this.socket = socket
      socket.onopen = () => {
        this.setStatus('open')
        this.retryCount = 0
      }
      socket.onmessage = (event) => {
        let data: unknown = event.data
        if (typeof data === 'string') {
          try {
            data = JSON.parse(data)
          } catch {
            // Plain text message. | 纯文本消息。
          }
        }
        this.parse(data)
      }
      socket.onerror = () => {
        this.emitter.emit('error', 'WebSocket error | WebSocket 错误')
        this.setStatus('error')
      }
      socket.onclose = () => {
        this.socket = null
        if (this.stopped) {
          this.setStatus('closed')
          return
        }
        this.setStatus('closed')
        this.scheduleReconnect()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.emitter.emit('error', message)
      this.setStatus('error')
      this.scheduleReconnect()
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || !this.options.reconnect) return
    if (this.retryCount >= this.options.maxRetries) {
      this.setStatus('error')
      this.emitter.emit('error', 'Reconnect limit reached. | 已达到重连上限。')
      return
    }
    this.retryCount += 1
    this.setStatus('reconnecting')
    const delay = Math.min(
      this.options.maxDelayMs,
      this.options.baseDelayMs * 2 ** (this.retryCount - 1),
    )
    const jitter = Math.random() * Math.min(400, delay * 0.2)
    this.reconnectTimer = setTimeout(() => {
      if (this.options.transport === 'websocket') this.connectWebSocket()
      else void this.connectSse()
    }, delay + jitter)
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  destroy(): void {
    this.disconnect()
    this.buffer = []
    this.start = 0
    this.emitter.clear()
  }
}

export function createLogStream(options: LogStreamOptions = {}): LogStreamController {
  return new LogStreamController(options)
}