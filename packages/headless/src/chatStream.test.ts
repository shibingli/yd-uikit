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

  it('keeps whitespace-only tokens as deltas', () => {
    expect(defaultChatStreamParser(' ')).toEqual({ type: 'delta', text: ' ' })
    expect(defaultChatStreamParser(' \n ')).toEqual({ type: 'delta', text: ' \n ' })
  })

  it('keeps primitive JSON-looking tokens as text', () => {
    expect(defaultChatStreamParser('42')).toEqual({ type: 'delta', text: '42' })
    expect(defaultChatStreamParser('true')).toEqual({ type: 'delta', text: 'true' })
    expect(defaultChatStreamParser('null')).toEqual({ type: 'delta', text: 'null' })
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

function sseErrorResponse(chunks: string[], error: Error): Response {
  // Deliver queued chunks through pull so the error only surfaces after the
  // reader has consumed them; erroring in start() would discard the queue.
  // 通过 pull 逐个交付分块，使错误在读取方消费后才出现；在 start() 中报错会丢弃队列。
  let index = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]!))
        index += 1
        return
      }
      controller.error(error)
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

function reconnectEvents(events: ChatStreamEvent[]): ChatStreamEvent[] {
  return events.filter((event) => event.type === 'reconnect')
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
  onclose: ((event: { code?: number }) => void) | null = null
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
  emitClose(code = 1000): void {
    this.readyState = FakeChatSocket.CLOSED
    this.onclose?.({ code })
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

  it('keeps primitive JSON-looking SSE tokens as text deltas', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(['data: 42\n\n'])))
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(events.some((event) => event.type === 'done')).toBe(true))
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '42' },
    ])
    controller.destroy()
  })

  it('dispatches the final unterminated SSE event before the fallback done', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(['data: tail'])))
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(events.some((event) => event.type === 'done')).toBe(true))
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'tail' },
    ])
    const deltaIndex = events.findIndex((event) => event.type === 'delta')
    const doneIndex = events.findIndex((event) => event.type === 'done')
    expect(deltaIndex).toBeGreaterThanOrEqual(0)
    expect(doneIndex).toBeGreaterThan(deltaIndex)
    controller.destroy()
  })

  it('accepts many small events delivered in one oversized read', async () => {
    const text = 'x'.repeat(5_400)
    const chunk = `data: ${JSON.stringify({ delta: text })}\n\n`.repeat(200)
    expect(chunk.length).toBeGreaterThan(1024 * 1024)
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([chunk])))
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() =>
      expect(events.filter((event) => event.type === 'delta')).toHaveLength(200),
    )
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).not.toBe('error')
    controller.destroy()
  })

  it('does not emit deltas after an explicit done in the same read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse(['data: [DONE]\n\ndata: late\n\n'])),
    )
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })
    await vi.waitFor(() => expect(events.some((event) => event.type === 'done')).toBe(true))
    expect(events.some((event) => event.type === 'delta')).toBe(false)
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

  it('keeps primitive WebSocket tokens as text deltas', () => {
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
    const socket = FakeChatSocket.instances[0]!
    socket.emitOpen()
    socket.emitMessage('true')
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'true' },
    ])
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
    // A failed handshake is not a completed stream. | 握手失败不视为流完成。
    expect(events.some((event) => event.type === 'done')).toBe(false)
    controller.destroy()
  })

  it('emits exactly one done when a graceful close arrives without an explicit done', () => {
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
    const socket = FakeChatSocket.instances[0]!
    socket.emitOpen()
    socket.emitMessage(JSON.stringify({ delta: '回答' }))
    socket.emitClose(1000)

    expect(controller.status).toBe('closed')
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '回答' },
    ])
    expect(events.filter((event) => event.type === 'done')).toEqual([{ type: 'done' }])
    const deltaIndex = events.findIndex((event) => event.type === 'delta')
    const doneIndex = events.findIndex((event) => event.type === 'done')
    expect(deltaIndex).toBeGreaterThanOrEqual(0)
    expect(doneIndex).toBeGreaterThan(deltaIndex)

    // Repeated teardown must not synthesize a duplicate. | 重复清理不得产生重复 done。
    controller.close()
    socket.emitClose(1000)
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    controller.destroy()
  })

  it('does not synthesize done on abnormal server closes', () => {
    for (const code of [1001, 1006, 1011]) {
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
      const socket = FakeChatSocket.instances[0]!
      socket.emitOpen()
      socket.emitMessage(JSON.stringify({ delta: '部分' }))
      socket.emitClose(code)

      expect(controller.status).toBe('closed')
      expect(events.some((event) => event.type === 'done')).toBe(false)
      expect(events.some((event) => event.type === 'error')).toBe(false)
      controller.destroy()
    }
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
    socket.emitClose(1000)
    expect(controller.status).toBe('closed')
    expect(errors).toHaveLength(0)
    // The explicit done already terminated the run; close must not duplicate it.
    // 显式 done 已结束本轮，close 不得重复发送。
    expect(events.filter((event) => event.type === 'done')).toEqual([{ type: 'done' }])
    controller.destroy()
  })
})

describe('chat stream reconnection', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('retries a transient SSE failure before any output and reports the backoff', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => sseResponse([]),
    )
    fetchMock
      .mockResolvedValueOnce(sseErrorResponse([], new TypeError('network down')))
      .mockResolvedValueOnce(sseResponse(['data: Hello\n\ndata: [DONE]\n\n']))
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 2, baseDelayMs: 100, maxDelayMs: 400 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 100 },
    ])
    expect(controller.status).toBe('connecting')

    await vi.advanceTimersByTimeAsync(100)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'Hello' },
    ])
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).toBe('closed')
    controller.destroy()
  })

  it('retries after a delta with Last-Event-ID from the SSE id field', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => sseResponse([]),
    )
    fetchMock
      .mockResolvedValueOnce(
        sseErrorResponse(
          ['id: 7\ndata: {"choices":[{"delta":{"content":"A"}}]}\n\n'],
          new TypeError('connection reset'),
        ),
      )
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"B"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 1, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'A' },
    ])
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 100 },
    ])

    await vi.advanceTimersByTimeAsync(100)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const firstHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers)
    const secondHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers)
    expect(firstHeaders.get('Last-Event-ID')).toBeNull()
    expect(secondHeaders.get('Last-Event-ID')).toBe('7')
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'A' },
      { type: 'delta', text: 'B' },
    ])
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    expect(controller.status).toBe('closed')
    controller.destroy()
  })

  it('uses ids carried by parsed events for Last-Event-ID', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => sseResponse([]),
    )
    fetchMock
      .mockResolvedValueOnce(
        sseErrorResponse(['data: first\n\n'], new TypeError('connection reset')),
      )
      .mockResolvedValueOnce(sseResponse(['data: [DONE]\n\n']))
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 1, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
      parse: (raw) =>
        raw === '[DONE]'
          ? { type: 'done' }
          : { type: 'delta', text: String(raw), id: 'evt-1' },
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(100)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers)
    expect(secondHeaders.get('Last-Event-ID')).toBe('evt-1')
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'first', id: 'evt-1' },
    ])
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    controller.destroy()
  })

  it('retries after an SSE idle timeout when reconnection is enabled', async () => {
    const hangingResponse = (): Response =>
      new Response(new ReadableStream<Uint8Array>({ start() {} }), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      })
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => sseResponse([]),
    )
    fetchMock
      .mockResolvedValueOnce(hangingResponse())
      .mockResolvedValueOnce(sseResponse(['data: [DONE]\n\n']))
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 1, baseDelayMs: 50 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 100,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(100)
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 50 },
    ])
    expect(controller.status).toBe('connecting')

    await vi.advanceTimersByTimeAsync(50)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).toBe('closed')
    controller.destroy()
  })

  it('does not retry non-transient 4xx responses', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        new Response('denied', { status: 429 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 3, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(events).toContainEqual({ type: 'error', message: 'Chat stream failed with 429' })
    expect(reconnectEvents(events)).toEqual([])
    expect(controller.status).toBe('error')

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(errors).toHaveLength(1)
    controller.destroy()
  })

  it('emits exactly one error once SSE reconnect attempts are exhausted', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
        throw new TypeError('network down')
      },
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 2, baseDelayMs: 100, maxDelayMs: 150 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 100 },
    ])
    await vi.advanceTimersByTimeAsync(100)
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 100 },
      { type: 'reconnect', attempt: 2, delayMs: 150 },
    ])
    await vi.advanceTimersByTimeAsync(149)
    expect(errors).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(errors).toEqual(['network down'])
    expect(events.filter((event) => event.type === 'error')).toEqual([
      { type: 'error', message: 'network down' },
    ])
    expect(controller.status).toBe('error')

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    controller.destroy()
  })

  it('completes a partial SSE answer exactly once on EOF without a resume id', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        sseResponse(['data: hi\n\n']),
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 1, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    // A replay without an id would append the partial answer twice, so the
    // controller must finish the observed partial output exactly once.
    // 无 id 的重放会把部分回答追加两次，因此控制器必须让已观察到的部分输出只完成一次。
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'hi' },
    ])
    expect(reconnectEvents(events)).toEqual([])
    expect(events.filter((event) => event.type === 'done')).toEqual([{ type: 'done' }])
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).toBe('closed')

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    controller.destroy()
  })

  it('retries an SSE EOF after a delta that carried a resume id', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => sseResponse([]),
    )
    fetchMock
      .mockResolvedValueOnce(sseResponse(['id: 3\ndata: A\n\n']))
      .mockResolvedValueOnce(sseResponse(['data: B\n\ndata: [DONE]\n\n']))
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 1, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(reconnectEvents(events)).toEqual([{ type: 'reconnect', attempt: 1, delayMs: 100 }])

    await vi.advanceTimersByTimeAsync(100)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers)
    expect(secondHeaders.get('Last-Event-ID')).toBe('3')
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'A' },
      { type: 'delta', text: 'B' },
    ])
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    expect(controller.status).toBe('closed')
    controller.destroy()
  })

  it('does not retry an SSE idle timeout after a delta without a resume id', async () => {
    let chunksSent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunksSent > 0) return
        chunksSent += 1
        controller.enqueue(encoder.encode('data: partial\n\n'))
      },
    })
    const fetchMock = vi.fn(
      async () =>
        new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 2, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 50,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(50)
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'partial' },
    ])
    expect(reconnectEvents(events)).toEqual([])
    expect(events.filter((event) => event.type === 'error')).toEqual([
      { type: 'error', message: 'Chat stream idle timeout. | 聊天流空闲超时。' },
    ])
    expect(errors).toEqual(['Chat stream idle timeout. | 聊天流空闲超时。'])
    expect(controller.status).toBe('error')

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    controller.destroy()
  })

  it('does not retry an SSE transport failure after a delta without a resume id', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
        sseErrorResponse(['data: partial\n\n'], new TypeError('connection reset')),
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 2, baseDelayMs: 100 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'partial' },
    ])
    expect(reconnectEvents(events)).toEqual([])
    expect(events.filter((event) => event.type === 'error')).toEqual([
      { type: 'error', message: 'connection reset' },
    ])
    expect(errors).toEqual(['connection reset'])
    expect(controller.status).toBe('error')

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    controller.destroy()
  })

  it('cancels a pending SSE retry when the caller closes the stream', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
        throw new TypeError('network down')
      },
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const errors: string[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 3, baseDelayMs: 1_000 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.on('error', (message) => errors.push(message))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(reconnectEvents(events)).toHaveLength(1)
    controller.close()
    expect(controller.status).toBe('closed')
    const eventCountAfterClose = events.length

    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(events).toHaveLength(eventCountAfterClose)
    expect(errors).toHaveLength(0)
    controller.destroy()
  })

  it('clamps reconnect options to their safe ranges', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
        throw new TypeError('network down')
      },
    )
    vi.stubGlobal('fetch', fetchMock)

    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'https://example.com/stream',
      reconnect: { attempts: 99, baseDelayMs: 99_999, maxDelayMs: 99_999 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'hello' })

    await vi.advanceTimersByTimeAsync(0)
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 30_000 },
    ])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 30_000 },
      { type: 'reconnect', attempt: 2, delayMs: 60_000 },
    ])
    controller.close()
    controller.destroy()
  })

  it('cancels a pending WebSocket retry when closed during backoff', () => {
    FakeChatSocket.instances = []
    vi.stubGlobal('WebSocket', FakeChatSocket)
    const events: ChatStreamEvent[] = []
    const controller = createChatStream({
      url: 'wss://example.com/stream',
      transport: 'websocket',
      reconnect: { attempts: 2, baseDelayMs: 1_000 },
      connectTimeoutMs: 0,
      idleTimeoutMs: 0,
    })
    controller.on('event', (event) => events.push(event))
    controller.send({ text: 'first' })
    const socket = FakeChatSocket.instances[0]!
    socket.emitOpen()
    socket.emitClose(1006)

    expect(reconnectEvents(events)).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 1_000 },
    ])
    expect(controller.status).toBe('connecting')
    controller.close()
    expect(controller.status).toBe('closed')
    const eventCountAfterClose = events.length

    vi.advanceTimersByTime(10_000)
    expect(FakeChatSocket.instances).toHaveLength(1)
    expect(events).toHaveLength(eventCountAfterClose)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    controller.destroy()
  })

  it.each([1012, 1013])(
    'retries WebSocket close code %i before any output when reconnection is enabled',
    (code) => {
      FakeChatSocket.instances = []
      vi.stubGlobal('WebSocket', FakeChatSocket)
      const events: ChatStreamEvent[] = []
      const controller = createChatStream({
        url: 'wss://example.com/stream',
        transport: 'websocket',
        reconnect: { attempts: 1, baseDelayMs: 100 },
        connectTimeoutMs: 0,
        idleTimeoutMs: 0,
      })
      controller.on('event', (event) => events.push(event))
      controller.send({ text: 'first' })
      const socket = FakeChatSocket.instances[0]!
      socket.emitOpen()
      socket.emitClose(code)

      // A restart or temporary outage is not completion: retry before output.
      // 重启或临时故障并非完成：无输出时应重试。
      expect(reconnectEvents(events)).toEqual([{ type: 'reconnect', attempt: 1, delayMs: 100 }])
      expect(controller.status).toBe('connecting')
      expect(events.some((event) => event.type === 'done')).toBe(false)

      vi.advanceTimersByTime(100)
      expect(FakeChatSocket.instances).toHaveLength(2)
      controller.destroy()
    },
  )

  it.each([1012, 1013])(
    'does not synthesize done on WebSocket close code %i when reconnection is disabled',
    (code) => {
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
      const socket = FakeChatSocket.instances[0]!
      socket.emitOpen()
      socket.emitClose(code)

      expect(controller.status).toBe('closed')
      expect(events.some((event) => event.type === 'done')).toBe(false)
      expect(events.some((event) => event.type === 'error')).toBe(false)
      expect(FakeChatSocket.instances).toHaveLength(1)
      controller.destroy()
    },
  )
})