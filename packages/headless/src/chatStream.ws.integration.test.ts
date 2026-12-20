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
import {
  WebSocket as WsWebSocket,
  WebSocketServer,
  type RawData,
  type ServerOptions,
} from 'ws'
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

async function startServer(
  onConnection?: (socket: WsWebSocket) => void,
  serverOptions: ServerOptions = {},
): Promise<TestServer> {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, ...serverOptions })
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

  it('synthesizes one done when the server closes gracefully without an explicit done', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => {
        socket.send(JSON.stringify({ delta: '完整回答' }))
        socket.close(1000, 'stream complete')
      })
    })
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'closed',
      'a graceful server close should close the stream. | 服务端优雅关闭应结束流。',
    )
    await waitFor(
      () => events.filter((event) => event.type === 'done').length === 1,
      'a graceful close without done should synthesize one done. | 无 done 的优雅关闭应合成一次 done。',
    )

    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '完整回答' },
    ])
    expect(events.filter((event) => event.type === 'done')).toEqual([{ type: 'done' }])
    const deltaIndex = events.findIndex((event) => event.type === 'delta')
    const doneIndex = events.findIndex((event) => event.type === 'done')
    expect(deltaIndex).toBeGreaterThanOrEqual(0)
    expect(doneIndex).toBeGreaterThan(deltaIndex)
    expect(controller.status).toBe('closed')

    // Later teardown must not synthesize a second done. | 后续清理不得再合成 done。
    controller.close()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
  })

  it('keeps a single done when an explicit done is followed by a normal close', async () => {
    let serverSawClose = false
    const server = await startServer((socket) => {
      socket.on('close', () => {
        serverSawClose = true
      })
      socket.on('message', () => {
        socket.send(JSON.stringify({ done: true, finish_reason: 'stop' }))
        socket.close(1000, 'after done')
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

    controller.send({ text: 'hello' })
    await waitFor(
      () => events.some((event) => event.type === 'done'),
      'the explicit done should arrive. | 应收到显式 done。',
    )
    await waitFor(
      () => serverSawClose,
      'the close handshake should complete. | 关闭握手应完成。',
    )
    // Allow the client close handler to run before asserting no duplicate.
    // 留出客户端 close 处理时间，再断言没有重复 done。
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(events.filter((event) => event.type === 'done')).toEqual([
      { type: 'done', finishReason: 'stop' },
    ])
    expect(statuses).toEqual(['connecting', 'open', 'closed'])
    expect(controller.status).toBe('closed')
  })

  it('does not synthesize done on an abnormal server close', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => {
        socket.send(JSON.stringify({ delta: '部分' }))
        socket.close(1011, 'internal error')
      })
    })
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'closed',
      'an abnormal close should still reach the closed state. | 异常关闭仍应进入 closed 状态。',
    )
    // Allow any late events from the close to be delivered. | 留出关闭后的事件投递时间。
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '部分' },
    ])
    expect(events.some((event) => event.type === 'done')).toBe(false)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).toBe('closed')
  })

  it('does not synthesize done when the handshake fails before open', async () => {
    const server = await startServer(undefined, {
      verifyClient: (_info, callback) => callback(false, 401, 'Unauthorized'),
    })
    const controller = trackController(
      createChatStream({ url: server.url, transport: 'websocket' }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'error',
      'a rejected handshake should produce an error state. | 握手被拒应产生错误状态。',
    )
    expect(events.some((event) => event.type === 'done')).toBe(false)
    expect(events).toContainEqual({
      type: 'error',
      message: 'WebSocket error. | WebSocket 错误。',
    })
    expect(controller.status).toBe('error')
  })

  it('reconnects and resends after an abnormal close before any output', async () => {
    let connections = 0
    const server = await startServer((socket) => {
      connections += 1
      const firstConnection = connections === 1
      socket.on('message', () => {
        if (firstConnection) {
          socket.close(1011, 'transient')
          return
        }
        socket.send(JSON.stringify({ delta: '重连成功' }))
        socket.send(JSON.stringify({ done: true }))
      })
    })
    const controller = trackController(
      createChatStream({
        url: server.url,
        transport: 'websocket',
        reconnect: { attempts: 2, baseDelayMs: 20, maxDelayMs: 50 },
        connectTimeoutMs: 0,
        idleTimeoutMs: 0,
      }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'closed',
      'the reconnected stream should finish. | 重连后的流应结束。',
    )
    await waitFor(
      () => server.sockets.length === 2,
      'the client should open a second socket. | 客户端应建立第二个套接字。',
    )

    expect(messageTexts(server)).toEqual(['hello', 'hello'])
    expect(events).toContainEqual({ type: 'reconnect', attempt: 1, delayMs: 20 })
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '重连成功' },
    ])
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    expect(events.some((event) => event.type === 'error')).toBe(false)
  })

  it('does not retry an abnormal close after a delta', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => {
        socket.send(JSON.stringify({ delta: '部分' }))
        socket.close(1011, 'boom')
      })
    })
    const controller = trackController(
      createChatStream({
        url: server.url,
        transport: 'websocket',
        reconnect: { attempts: 2, baseDelayMs: 20, maxDelayMs: 50 },
        connectTimeoutMs: 0,
        idleTimeoutMs: 0,
      }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'closed',
      'an abnormal close after output should reach the closed state. | 有输出后的异常关闭应进入 closed 状态。',
    )
    // Leave enough time for an incorrect retry to open a second socket.
    // 留出足够时间，让错误的重试有机会建立第二个套接字。
    await new Promise((resolve) => setTimeout(resolve, 150))

    expect(server.sockets).toHaveLength(1)
    expect(events.some((event) => event.type === 'reconnect')).toBe(false)
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '部分' },
    ])
    expect(events.some((event) => event.type === 'done')).toBe(false)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).toBe('closed')
  })

  it('reconnects after a 1012 service restart before any output', async () => {
    let connections = 0
    const server = await startServer((socket) => {
      connections += 1
      const firstConnection = connections === 1
      socket.on('message', () => {
        if (firstConnection) {
          socket.close(1012, 'service restart')
          return
        }
        socket.send(JSON.stringify({ delta: '重启后恢复' }))
        socket.send(JSON.stringify({ done: true }))
      })
    })
    const controller = trackController(
      createChatStream({
        url: server.url,
        transport: 'websocket',
        reconnect: { attempts: 2, baseDelayMs: 20, maxDelayMs: 50 },
        connectTimeoutMs: 0,
        idleTimeoutMs: 0,
      }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'closed' && server.sockets.length === 2,
      'a restart close should reconnect and finish. | 重启关闭应重连并结束。',
    )

    expect(messageTexts(server)).toEqual(['hello', 'hello'])
    expect(events).toContainEqual({ type: 'reconnect', attempt: 1, delayMs: 20 })
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: '重启后恢复' },
    ])
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    expect(events.some((event) => event.type === 'error')).toBe(false)
  })

  it('does not synthesize done on a 1013 temporary-outage close with reconnection disabled', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => socket.close(1013, 'try again later'))
    })
    const controller = trackController(
      createChatStream({
        url: server.url,
        transport: 'websocket',
        connectTimeoutMs: 0,
        idleTimeoutMs: 0,
      }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'closed',
      'a temporary-outage close should still reach closed. | 临时故障关闭仍应进入 closed。',
    )
    // Allow any late close events to be delivered. | 留出关闭后的事件投递时间。
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(server.sockets).toHaveLength(1)
    expect(events.some((event) => event.type === 'done')).toBe(false)
    expect(events.some((event) => event.type === 'error')).toBe(false)
    expect(controller.status).toBe('closed')
  })

  it('emits one error once WebSocket reconnect attempts are exhausted', async () => {
    const server = await startServer((socket) => {
      socket.on('message', () => socket.close(1011, 'always failing'))
    })
    const controller = trackController(
      createChatStream({
        url: server.url,
        transport: 'websocket',
        reconnect: { attempts: 1, baseDelayMs: 10 },
        connectTimeoutMs: 0,
        idleTimeoutMs: 0,
      }),
    )
    const events: ChatStreamEvent[] = []
    controller.on('event', (event) => events.push(event))

    controller.send({ text: 'hello' })
    await waitFor(
      () => controller.status === 'error',
      'exhausted retries should produce an error state. | 重试耗尽应产生错误状态。',
    )
    await waitFor(
      () => server.sockets.length === 2,
      'the client should try exactly one reconnect. | 客户端应只重连一次。',
    )

    expect(events.filter((event) => event.type === 'reconnect')).toEqual([
      { type: 'reconnect', attempt: 1, delayMs: 10 },
    ])
    expect(events.filter((event) => event.type === 'error')).toEqual([
      { type: 'error', message: 'WebSocket closed abnormally. | WebSocket 异常关闭。' },
    ])
    expect(events.some((event) => event.type === 'done')).toBe(false)
  })
})
