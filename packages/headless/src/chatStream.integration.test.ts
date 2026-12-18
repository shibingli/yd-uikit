import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { createChatStream, type ChatStreamEvent } from './chatStream'

describe('ChatStreamController SSE integration', () => {
  it('normalises a local SSE stream into delta, reasoning and done events', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
      })
      response.write('data: {"choices":[{"delta":{"reasoning_content":"think "}}]}\n\n')
      response.write('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')
      response.write('data: {"choices":[{"delta":{"content":" world"}}]}\n\n')
      response.write('data: [DONE]\n\n')
      response.end()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    const controller = createChatStream({
      url: `http://127.0.0.1:${port}/`,
      transport: 'sse',
    })
    const events: ChatStreamEvent[] = []
    const done = new Promise<void>((resolve) => {
      controller.on('event', (event) => {
        events.push(event)
        if (event.type === 'done') resolve()
      })
    })
    controller.send({ text: 'hi' })
    await done

    expect(events.filter((event) => event.type === 'reasoning')).toEqual([
      { type: 'reasoning', text: 'think ' },
    ])
    expect(
      events
        .filter((event): event is Extract<ChatStreamEvent, { type: 'delta' }> => event.type === 'delta')
        .map((event) => event.text)
        .join(''),
    ).toBe('Hello world')
    expect(events.some((event) => event.type === 'done')).toBe(true)

    controller.destroy()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
})