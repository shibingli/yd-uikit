/*
 * Real WebSocket transport integration tests backed by a local `ws` server.
 * 基于本地 `ws` 服务的真实 WebSocket 传输集成测试。
 *
 * The suite keeps the shared jsdom environment (the global setup needs `window`)
 * but replaces the global WebSocket with the `ws` client. Handshakes, sends and
 * closes therefore travel over real TCP sockets on 127.0.0.1 with no mocks.
 * 测试沿用共享的 jsdom 环境（全局 setup 依赖 `window`），但将全局 WebSocket
 * 替换为 `ws` 客户端；握手、发送与关闭均通过 127.0.0.1 的真实 TCP 套接字完成，
 * 不使用 mock。
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { WebSocket as WsWebSocket, WebSocketServer, type RawData } from 'ws'
import {
  createChatStream,
  type ChatStreamController,
  type ChatStreamEvent,
  type ChatStreamStatus,
} from './chatStream'

const NativeWebSocket = globalThis.WebSocket
// A real ws client over TCP; the server below is also a real WebSocketServer.
// 使用真实 ws 客户端走 TCP，下方服务端同样是真实 WebSocketServer。
globalThis.WebSocket = WsWebSocket as unknown as typeof WebSocket

interface TestServer {
  server: WebSocketServer
  url: string
  port: number
  messages: string[]
  sockets: WsWebSocket[]
}

const servers: TestServer[] = []
const controllers: ChatStreamController[] = []

function trackController(controller: ChatStreamController): ChatStreamController {
  controllers.push(controller)
  return controller
}

async function startServer(onConnection?: (socket: WsWebSocket) => void): Promise<TestServer> {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('WebSocket server did not expose a TCP port. | WebSocket 服务未暴露 TCP 端口。')
  }
  const testServer: TestServer = {
    server,
    url: `ws://127.0.0.1:${address.port}`,
    port: address.port,
    messages: [],
    sockets: [],
  }
  server.on('connection', (socket) => {
    testServer.sockets.push(socket)
    socket.on('message', (data: RawData) => {
      testServer.messages.push(data.toString())
    })
    onConnection?.(socket)
  })
  servers.push(testServer)
  return testServer
}

async function closeServer(testServer: TestServer): Promise<void> {
  for (const socket of testServer.sockets) {
    if (socket.readyState === WsWebSocket.OPEN || socket.readyState === WsWebSocket.CONNECTING) {
      socket.terminate()
    }
  }
  await new Promise<void>((resolve) => {
    testServer.server.close(() => resolve())
  })
}

async function waitFor(predicate: () => boolean, message: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(message)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

function messageTexts(testServer: TestServer): string[] {
  return testServer.messages.map((raw) => JSON.parse(raw).text as string)
}

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.destroy()
  for (const testServer of servers.splice(0)) await closeServer(testServer)
})

afterAll(() => {
  globalThis.WebSocket = NativeWebSocket
})

describe('chat stream WebSocket integration', () => {
  it('sends two ordered messages and receives JSON deltas and done', async () => {
    const server = await startServer((socket) => {
      socket.on('message', (data: RawData) => {
        const text = data.toString()
        if (text.includes('first')) {
          socket.send(JSON.stringify({ delta: '你' }))
        } else {
          socket.send(JSON.stringify({ delta: '好' }))
          socket.send(JSON.stringify({ done: true, finish_reason: 'stop' }))
        }
      })
    })
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )
    const events: ChatStreamEvent[] = []
    const statuses: ChatStreamStatus[] = []
    controller.on('event', (event) => {
      events.push(event)
      if (event.type === 'status') statuses.push(event.status)
    })

    expect(controller.status).toBe('idle')
    controller.send({ text: 'first' })
    expect(controller.status).toBe('connecting')
    controller.send({ text: 'second' })

    await waitFor(
      () => server.messages.length === 2,
      'server should receive both client messages. | 服务端应收到两条客户端消息。',
    )
    expect(messageTexts(server)).toEqual(['first', 'second'])
    await waitFor(
      () => controller.status === 'closed',
      'done payload should close the stream. | done 载荷应结束流。',
    )

    expect(events.filter((event) => event.type === 'delta').map((event) => event.text)).toEqual([
      '你',
      '好',
    ])
    expect(events).toContainEqual({ type: 'done', finishReason: 'stop' })
    expect(statuses).toEqual(['connecting', 'open', 'closed'])
  })

  it('queues consecutive sends during the real handshake and flushes them in order', async () => {
    const server = await startServer()
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )

    // Both sends happen synchronously before the handshake can complete.
    // 两次发送都在握手完成前同步发生。
    controller.send({ text: 'queued-1' })
    controller.send({ text: 'queued-2' })
    expect(controller.status).toBe('connecting')
    expect(server.messages).toHaveLength(0)

    await waitFor(
      () => server.messages.length === 2,
      'queued payloads should flush after open. | 排队载荷应在 open 后发送。',
    )
    expect(messageTexts(server)).toEqual(['queued-1', 'queued-2'])

    // Sends after open still use the same socket and keep ordering.
    // open 之后的发送仍复用同一连接并保持顺序。
    controller.send({ text: 'after-open' })
    await waitFor(
      () => server.messages.length === 3,
      'post-open payload should arrive last. | open 后的载荷应最后到达。',
    )
    expect(messageTexts(server)).toEqual(['queued-1', 'queued-2', 'after-open'])
    expect(controller.status).toBe('open')
  })

  it('treats the [DONE] marker as completion and reports closed', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => socket.send('[DONE]'))
    })
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'finish' })
    await waitFor(
      () => controller.status === 'closed',
      '[DONE] should close the stream. | [DONE] 应结束流。',
    )
    expect(events.filter((event) => event.type === 'done')).toEqual([{ type: 'done' }])
    expect(events).toContainEqual({ type: 'status', status: 'open' })
    expect(controller.status).toBe('closed')
  })

  it('reports closed when the server closes the connection', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => socket.close(1000, 'server close'))
    })
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )
    const statuses: ChatStreamStatus[] = []
    controller.on('event', (event) => {
      if (event.type === 'status') statuses.push(event.status)
    })

    controller.send({ text: 'bye' })
    await waitFor(
      () => controller.status === 'closed',
      'server close should reach the closed state. | 服务端关闭应进入 closed 状态。',
    )
    expect(statuses).toEqual(['connecting', 'open', 'closed'])
  })

  it('surfaces connection errors and does not let the later close overwrite them', async () => {
    // Reserve a port, then release it so the client connects to a closed listener.
    // 先占用再释放端口，使客户端连接到已关闭的监听端口。
    const reserved = await startServer()
    const refusedUrl = reserved.url
    await closeServer(reserved)
    const reservedIndex = servers.indexOf(reserved)
    if (reservedIndex >= 0) servers.splice(reservedIndex, 1)

    const controller = trackController(
      createChatStream({ url: refusedUrl, transport: 'websocket' }),
    )
    const errors: string[] = []
    const events: ChatStreamEvent[] = []
    controller.on('error', (message) => errors.push(message))
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'unreachable' })
    await waitFor(
      () => controller.status === 'error',
      'connection refusal should produce an error state. | 连接拒绝应产生错误状态。',
    )
    expect(errors).toEqual(['WebSocket error. | WebSocket 错误。'])
    expect(events).toContainEqual({ type: 'error', message: 'WebSocket error. | WebSocket 错误。' })

    controller.close()
    expect(controller.status).toBe('closed')
  })

  it('drops queued payloads when the client closes before the handshake completes', async () => {
    const server = await startServer()
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )

    controller.send({ text: 'dropped' })
    controller.close()
    expect(controller.status).toBe('closed')

    // Give a rejected handshake enough time to surface any stray send.
    // 给被中止的握手留出时间，确认没有残留发送。
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(server.messages).toHaveLength(0)
  })

  it('reuses one socket for repeated send calls after the handshake', async () => {
    const server = await startServer()
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )

    controller.send({ text: 'one' })
    await waitFor(() => controller.status === 'open', 'socket should open. | 套接字应进入 open。')
    controller.send({ text: 'two' })
    controller.send({ text: 'three' })
    await waitFor(
      () => server.messages.length === 3,
      'all sends should arrive. | 所有发送都应到达。',
    )

    expect(server.sockets).toHaveLength(1)
    expect(messageTexts(server)).toEqual(['one', 'two', 'three'])
  })
})
