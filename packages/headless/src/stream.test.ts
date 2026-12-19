import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLogStream, type YdLogEntry, type LogStreamController } from './stream'

function entry(index: number): YdLogEntry {
  return { id: `log-${index}`, timestamp: index, level: 'info', message: `line ${index}` }
}

const encoder = new TextEncoder()

function sseResponse(chunks: string[], close = true): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      if (close) controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('LogStreamController HTTP policy', () => {
  it('does not retry non-retryable 4xx responses', async () => {
    const fetchMock = vi.fn(
      async () => new Response('denied', { status: 401, headers: { 'content-type': 'text/plain' } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const errors: string[] = []
    const stream = createLogStream({
      url: 'https://example.com/logs',
      autoConnect: true,
      reconnect: true,
      maxRetries: 3,
      baseDelayMs: 1,
      maxDelayMs: 1,
      connectTimeoutMs: 0,
    })
    stream.on('error', (message) => errors.push(message))
    await vi.waitFor(() => expect(stream.status).toBe('error'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(errors.some((message) => message.includes('401'))).toBe(true)
    stream.destroy()
  })

  it('retries 429 rate-limit responses', async () => {
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      return calls === 1
        ? new Response('slow down', { status: 429, headers: { 'content-type': 'text/plain' } })
        : sseResponse([], true)
    })
    vi.stubGlobal('fetch', fetchMock)
    const stream = createLogStream({
      url: 'https://example.com/logs',
      autoConnect: true,
      reconnect: true,
      maxRetries: 1,
      baseDelayMs: 1,
      maxDelayMs: 1,
      connectTimeoutMs: 0,
    })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 2_000 })
    stream.destroy()
  })

  it('backs off after immediate 200 EOF instead of resetting the retry counter', async () => {
    const fetchMock = vi.fn(async () => sseResponse([], true))
    vi.stubGlobal('fetch', fetchMock)
    const stream = createLogStream({
      url: 'https://example.com/logs',
      autoConnect: true,
      reconnect: true,
      maxRetries: 2,
      baseDelayMs: 1,
      maxDelayMs: 1,
      connectTimeoutMs: 0,
    })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3), { timeout: 2_000 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(stream.status).toBe('error')
    stream.destroy()
  })
})

describe('LogStreamController SSE safety', () => {
  it('fails closed when a single event exceeds the buffer limit', async () => {
    const oversized = new Uint8Array(1024 * 1024 + 1).fill(97)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(oversized)
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })),
    )
    const errors: string[] = []
    const stream = createLogStream({
      url: 'https://example.com/logs',
      autoConnect: true,
      reconnect: false,
      connectTimeoutMs: 0,
    })
    stream.on('error', (message) => errors.push(message))
    await vi.waitFor(() => expect(stream.status).toBe('error'))
    expect(errors.some((message) => message.includes('too large'))).toBe(true)
    stream.destroy()
  })

  it('sends Last-Event-ID and dedupes replayed ids', async () => {
    let call = 0
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      call += 1
      if (call === 1) {
        return sseResponse(['id: 7\ndata: {"id":"7","message":"hello"}\n\n'], true)
      }
      return sseResponse(
        [
          'id: 7\ndata: {"id":"7","message":"hello"}\n\n',
          'id: 8\ndata: {"id":"8","message":"next"}\n\n',
        ],
        false,
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    const stream = createLogStream({
      url: 'https://example.com/logs',
      autoConnect: true,
      reconnect: true,
      maxRetries: 3,
      baseDelayMs: 1,
      maxDelayMs: 1,
      connectTimeoutMs: 0,
    })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(stream.entries.map((item) => item.id)).toEqual(['7', '8']))
    const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>
    expect(secondHeaders['Last-Event-ID']).toBe('7')
    expect(stream.entries).toHaveLength(2)
    stream.destroy()
  })
})

describe('LogStreamController WebSocket identity', () => {
  class FakeWebSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    static instances: FakeWebSocket[] = []
    readyState = FakeWebSocket.CONNECTING
    onopen: (() => void) | null = null
    onmessage: ((event: { data: string }) => void) | null = null
    onerror: (() => void) | null = null
    onclose: (() => void) | null = null
    constructor(readonly url: string) {
      FakeWebSocket.instances.push(this)
    }
    send(): void {}
    close(): void {
      this.readyState = FakeWebSocket.CLOSED
    }
    open(): void {
      this.readyState = FakeWebSocket.OPEN
      this.onopen?.()
    }
    closeFromServer(): void {
      this.readyState = FakeWebSocket.CLOSED
      this.onclose?.()
    }
  }

  it('ignores a stale close after reconnecting', async () => {
    FakeWebSocket.instances = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const stream: LogStreamController = createLogStream({
      url: 'wss://example.com/logs',
      transport: 'websocket',
      autoConnect: true,
      reconnect: true,
      maxRetries: 3,
      baseDelayMs: 1,
      maxDelayMs: 1,
      connectTimeoutMs: 0,
    })
    expect(FakeWebSocket.instances).toHaveLength(1)
    const first = FakeWebSocket.instances[0]!
    // Handshake failure triggers backoff and a second socket.
    // 握手失败触发退避并创建第二个套接字。
    first.closeFromServer()
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2))
    const second = FakeWebSocket.instances[1]!
    second.open()
    expect(stream.status).toBe('open')
    first.closeFromServer()
    expect(stream.status).toBe('open')
    expect(FakeWebSocket.instances).toHaveLength(2)
    stream.destroy()
  })
})

describe('LogStreamController connect timeout', () => {
  it('aborts a hanging SSE handshake', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          }),
      ),
    )
    const errors: string[] = []
    const stream = createLogStream({
      url: 'https://example.com/logs',
      autoConnect: true,
      reconnect: false,
      connectTimeoutMs: 10,
    })
    stream.on('error', (message) => errors.push(message))
    await vi.waitFor(() => expect(stream.status).toBe('error'), { timeout: 2_000 })
    expect(errors.some((message) => message.includes('timed out'))).toBe(true)
    stream.destroy()
  })
})

describe('LogStreamController append dedupe', () => {
  it('skips duplicate ids until the buffer is cleared', () => {
    const stream = createLogStream({ autoConnect: false })
    stream.append(entry(1))
    stream.append(entry(1))
    expect(stream.entries).toHaveLength(1)
    stream.clear()
    stream.append(entry(1))
    expect(stream.entries).toHaveLength(1)
    stream.destroy()
  })
})

describe('LogStreamController buffer', () => {
  it('keeps a bounded window without leaking old entries', () => {
    const stream = createLogStream({ autoConnect: false, maxEntries: 100 })
    for (let index = 0; index < 2_000; index += 1) stream.append(entry(index))
    expect(stream.size).toBe(100)
    expect(stream.entries).toHaveLength(100)
    expect(stream.entries[0]?.id).toBe('log-1900')
    expect(stream.entries.at(-1)?.id).toBe('log-1999')
    stream.destroy()
  })

  it('emits entries snapshots only to subscribers', () => {
    const stream = createLogStream({ autoConnect: false, maxEntries: 3 })
    const snapshots: YdLogEntry[][] = []
    const dispose = stream.on('entries', (entries) => snapshots.push(entries))
    for (let index = 0; index < 5; index += 1) stream.append(entry(index))
    expect(snapshots).toHaveLength(5)
    expect(snapshots.at(-1)?.map((item) => item.id)).toEqual(['log-2', 'log-3', 'log-4'])
    dispose()
    stream.append(entry(5))
    expect(snapshots).toHaveLength(5)
    stream.destroy()
  })
})