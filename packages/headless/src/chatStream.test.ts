import { afterEach, describe, expect, it, vi } from 'vitest'
import { createChatStream, defaultChatStreamParser, type ChatStreamEvent } from './chatStream'

describe('chat stream parser', () => {
  it('normalises OpenAI content and reasoning deltas', () => {
    expect(
      defaultChatStreamParser({
        choices: [{ delta: { content: 'Hello' } }],
      }),
    ).toEqual({ type: 'delta', text: 'Hello' })
    expect(
      defaultChatStreamParser({
        choices: [{ delta: { reasoning_content: 'Thinking' } }],
      }),
    ).toEqual({ type: 'reasoning', text: 'Thinking' })
  })

  it('normalises Anthropic thinking deltas', () => {
    expect(
      defaultChatStreamParser({
        type: 'content_block_delta',
        delta: { type: 'thinking_delta', thinking: 'Consider' },
      }),
    ).toEqual({ type: 'reasoning', text: 'Consider' })
  })

  it('normalises Anthropic native text deltas', () => {
    expect(
      defaultChatStreamParser({
        type: 'content_block_delta',
        delta: { type: 'text_delta', text: 'Hello' },
      }),
    ).toEqual({ type: 'delta', text: 'Hello' })
  })

  it('treats SSE event message payloads as full messages', () => {
    expect(defaultChatStreamParser('Complete answer', 'message')).toEqual({
      type: 'message',
      content: 'Complete answer',
    })
    expect(defaultChatStreamParser({ content: 'Complete answer' }, 'message')).toEqual({
      type: 'message',
      content: 'Complete answer',
    })
    // WebSocket text tokens keep delta semantics because they arrive without an event name.
    // WebSocket 文本 token 没有事件名，保持增量语义。
    expect(defaultChatStreamParser('token')).toEqual({ type: 'delta', text: 'token' })
  })

  it('normalises OpenAI Responses completion events', () => {
    expect(
      defaultChatStreamParser({ type: 'response.output_text.done', text: 'Final answer' }),
    ).toEqual({ type: 'message', content: 'Final answer' })
    expect(defaultChatStreamParser({ type: 'response.completed' })).toEqual({ type: 'done' })
    expect(defaultChatStreamParser({ type: 'response.reasoning_text.done' })).toBeNull()
  })

  it('normalises Anthropic message_stop', () => {
    expect(defaultChatStreamParser({ type: 'message_stop' })).toEqual({ type: 'done' })
    expect(defaultChatStreamParser({ type: 'content_block_stop' })).toBeNull()
  })

  it('emits every Gemini part and honours finishReason', () => {
    expect(
      defaultChatStreamParser({
        candidates: [
          {
            content: { parts: [{ text: 'Plan', thought: true }, { text: 'Answer' }] },
            finishReason: 'STOP',
          },
        ],
      }),
    ).toEqual([
      { type: 'reasoning', text: 'Plan' },
      { type: 'delta', text: 'Answer' },
      { type: 'done', finishReason: 'STOP' },
    ])
  })

  it('emits reasoning, content and finish in one OpenAI chunk', () => {
    expect(
      defaultChatStreamParser({
        choices: [
          {
            delta: { reasoning_content: 'Think', content: 'Answer' },
            finish_reason: 'stop',
          },
        ],
      }),
    ).toEqual([
      { type: 'reasoning', text: 'Think' },
      { type: 'delta', text: 'Answer' },
      { type: 'done', finishReason: 'stop' },
    ])
  })

  it('normalises Gemini thought parts', () => {
    expect(
      defaultChatStreamParser({
        candidates: [{ content: { parts: [{ text: 'Plan', thought: true }] } }],
      }),
    ).toEqual({ type: 'reasoning', text: 'Plan' })
    expect(
      defaultChatStreamParser({
        candidates: [{ content: { parts: [{ text: 'Answer' }] } }],
      }),
    ).toEqual({ type: 'delta', text: 'Answer' })
  })

  it('recognises completion markers', () => {
    expect(defaultChatStreamParser('[DONE]')).toEqual({ type: 'done' })
    expect(defaultChatStreamParser({ done: true })).toEqual({ type: 'done' })
  })

  it('accepts plain text tokens', () => {
    expect(defaultChatStreamParser('token')).toEqual({ type: 'delta', text: 'token' })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('chat stream transports', () => {
  it('queues WebSocket payloads while connecting and flushes in order', () => {
    const sockets: FakeWebSocket[] = []
    class FakeWebSocket {
      static readonly CONNECTING = 0
      static readonly OPEN = 1
      static readonly CLOSING = 2
      static readonly CLOSED = 3
      readyState = FakeWebSocket.CONNECTING
      sent: string[] = []
      onopen: (() => void) | null = null
      onmessage: ((event: { data: string }) => void) | null = null
      onerror: (() => void) | null = null
      onclose: (() => void) | null = null
      constructor(
        readonly url: string,
        readonly protocols?: string | string[],
      ) {
        sockets.push(this)
      }
      send(data: string): void {
        this.sent.push(data)
      }
      close(): void {
        this.readyState = FakeWebSocket.CLOSED
      }
      open(): void {
        this.readyState = FakeWebSocket.OPEN
        this.onopen?.()
      }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket)

    const controller = createChatStream({ url: 'wss://example.com/stream', transport: 'websocket' })
    controller.send({ text: 'first' })
    controller.send({ text: 'second' })

    expect(sockets).toHaveLength(1)
    expect(sockets[0].sent).toHaveLength(0)
    sockets[0].open()
    expect(sockets[0].sent.map((item) => JSON.parse(item).text)).toEqual(['first', 'second'])
    controller.destroy()
  })

  it('stops reading an SSE body once a done event arrives', async () => {
    const encoder = new TextEncoder()
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      },
      cancel() {
        cancelled = true
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })),
    )

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({ url: 'https://example.com/stream' })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.waitFor(() => expect(cancelled).toBe(true))
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    controller.destroy()
  })
})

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

class FakeChatSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeChatSocket[] = []
  readyState = FakeChatSocket.CONNECTING
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  constructor(
    readonly url: string,
    readonly protocols?: string | string[],
  ) {
    FakeChatSocket.instances.push(this)
  }
  send(data: string): void {
    this.sent.push(data)
  }
  close(): void {
    this.readyState = FakeChatSocket.CLOSED
  }
  emitOpen(): void {
    this.readyState = FakeChatSocket.OPEN
    this.onopen?.()
  }
  emitMessage(data: string): void {
    this.onmessage?.({ data })
  }
  emitError(): void {
    this.onerror?.()
  }
  emitClose(): void {
    this.readyState = FakeChatSocket.CLOSED
    this.onclose?.()
  }
}

describe('chat stream SSE safety', () => {
  it('honours event: message as a full message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(['event: message\ndata: Hello\n\n'])))
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(events.some((event) => event.type === 'message')).toBe(true))
    expect(events).toContainEqual({ type: 'message', content: 'Hello' })
    controller.destroy()
  })

  it('keeps data without an event field as delta tokens', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse(['data: Hello\n\ndata: world\n\n'])),
    )
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() =>
      expect(events.filter((event) => event.type === 'delta')).toEqual([
        { type: 'delta', text: 'Hello' },
        { type: 'delta', text: 'world' },
      ]),
    )
    expect(events.some((event) => event.type === 'message')).toBe(false)
    controller.destroy()
  })

  it('reassembles an SSE event split across reads', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: delta\ndata: hel'))
        setTimeout(() => {
          controller.enqueue(encoder.encode('lo\n\n'))
          controller.close()
        }, 0)
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })),
    )
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() =>
      expect(events.filter((event) => event.type === 'delta')).toEqual([{ type: 'delta', text: 'hello' }]),
    )
    controller.destroy()
  })

  it('fails without emitting done on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 401 })))
    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(controller.status).toBe('error'))
    expect(events.some((event) => event.type === 'done')).toBe(false)
    expect(events).toContainEqual({ type: 'error', message: 'Chat stream failed with 401' })
    expect(errors.some((message) => message.includes('401'))).toBe(true)
    controller.destroy()
  })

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
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(controller.status).toBe('error'))
    expect(events).toContainEqual({
      type: 'error',
      message: 'SSE event is too large. | SSE 事件过大。',
    })
    controller.destroy()
  })

  it('closes without reporting an error when aborted by the client', async () => {
    const body = new ReadableStream<Uint8Array>({ start() {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })),
    )
    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(controller.status).toBe('open'))
    controller.close()
    expect(controller.status).toBe('closed')
    expect(errors).toHaveLength(0)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    controller.destroy()
  })

  it('aborts a hanging handshake after the connect timeout', async () => {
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
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 20,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(controller.status).toBe('error'), { timeout: 2_000 })
    expect(events).toContainEqual({
      type: 'error',
      message: 'Chat stream connection timed out. | 聊天流连接超时。',
    })
    controller.destroy()
  })

  it('aborts an idle SSE stream after the idle timeout', async () => {
    const body = new ReadableStream<Uint8Array>({ start() {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })),
    )
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 20,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(controller.status).toBe('error'), { timeout: 2_000 })
    expect(events).toContainEqual({
      type: 'error',
      message: 'Chat stream idle timeout. | 聊天流空闲超时。',
    })
    controller.destroy()
  })
})

describe('chat stream WebSocket lifecycle', () => {
  it('clears queued payloads after a handshake failure and resends only new ones', () => {
    FakeChatSocket.instances = []
    vi.stubGlobal('WebSocket', FakeChatSocket)
    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'wss://example.com/stream',
      transport: 'websocket',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'first' })
    controller.send({ text: 'second' })
    expect(FakeChatSocket.instances).toHaveLength(1)
    const first = FakeChatSocket.instances[0]!
    first.emitError()
    first.emitClose()
    expect(controller.status).toBe('error')
    expect(events).toContainEqual({ type: 'error', message: 'WebSocket error. | WebSocket 错误。' })
    expect(errors).toHaveLength(1)

    controller.send({ text: 'third' })
    expect(FakeChatSocket.instances).toHaveLength(2)
    const second = FakeChatSocket.instances[1]!
    second.emitOpen()
    expect(second.sent.map((item) => (JSON.parse(item) as { text: string }).text)).toEqual([
      'third',
    ])
    // The stale socket must not rewrite the current status.
    // 旧套接字不得改写当前状态。
    first.emitClose()
    expect(controller.status).toBe('open')
    controller.destroy()
  })

  it('treats a close before open as a handshake failure', () => {
    FakeChatSocket.instances = []
    vi.stubGlobal('WebSocket', FakeChatSocket)
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'wss://example.com/stream',
      transport: 'websocket',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'first' })
    FakeChatSocket.instances[0]!.emitClose()
    expect(controller.status).toBe('error')
    expect(events).toContainEqual({
      type: 'error',
      message: 'WebSocket closed before opening. | WebSocket 在打开前关闭。',
    })
    controller.destroy()
  })

  it('keeps closed status after a done event followed by a server close', () => {
    FakeChatSocket.instances = []
    vi.stubGlobal('WebSocket', FakeChatSocket)
    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'wss://example.com/stream',
      transport: 'websocket',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'first' })
    const socket = FakeChatSocket.instances[0]!
    socket.emitOpen()
    socket.emitMessage(JSON.stringify({ type: 'done' }))
    expect(controller.status).toBe('closed')
    socket.emitClose()
    expect(controller.status).toBe('closed')
    expect(errors).toHaveLength(0)
    expect(events).toContainEqual({ type: 'done' })
    controller.destroy()
  })
})