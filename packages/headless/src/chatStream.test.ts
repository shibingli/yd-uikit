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
  })
})