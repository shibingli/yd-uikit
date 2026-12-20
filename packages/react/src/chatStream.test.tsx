/*
 * React native-stream batching regression: many tokens in one frame must result in
 * exactly one onMessagesChange notification.
 * React 原生流批处理回归：一帧内多个 token 只能触发一次 onMessagesChange。
 */
import type { ChatStreamController, ChatStreamEvent } from '@yd-uikit/headless'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdChatPanel } from './chat'
import type { YdChatMessage } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const streamMock = vi.hoisted(() => {
  const handlers = new Map<string, (payload: unknown) => void>()
  const controller = {
    on: (type: string, handler: (payload: unknown) => void) => {
      handlers.set(type, handler)
      return () => {
        handlers.delete(type)
      }
    },
    send: vi.fn(),
    close: vi.fn(),
    destroy: vi.fn(),
    connect: vi.fn(),
  }
  return { handlers, controller }
})

vi.mock('@yd-uikit/headless', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@yd-uikit/headless')>()
  return {
    ...actual,
    createChatStream: () => streamMock.controller as unknown as ChatStreamController,
  }
})

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  vi.unstubAllGlobals()
  streamMock.handlers.clear()
  streamMock.controller.send.mockClear()
})

describe('YdChatPanel native stream batching', () => {
  it('notifies onMessagesChange once per animation frame', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})

    const onMessagesChange = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push({ container, root })
    await act(async () =>
      root.render(
        <YdChatPanel
          messages={[]}
          stream={{ url: '/chat', transport: 'sse' }}
          onMessagesChange={onMessagesChange}
        />,
      ),
    )

    const textarea = container.querySelector('textarea')
    if (!textarea) throw new Error('missing composer | 缺少输入框')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    act(() => {
      setter?.call(textarea, 'hello')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    })
    expect(streamMock.controller.send).toHaveBeenCalledTimes(1)

    const baseline = onMessagesChange.mock.calls.length
    expect(baseline).toBeGreaterThan(0)
    const handler = streamMock.handlers.get('event')
    if (!handler) throw new Error('missing stream handler | 缺少流事件处理器')

    act(() => {
      for (const text of ['a', 'b', 'c']) {
        handler({ type: 'delta', text } satisfies ChatStreamEvent)
      }
    })
    expect(onMessagesChange).toHaveBeenCalledTimes(baseline)

    act(() => {
      const pending = frames.splice(0)
      for (const frame of pending) frame(0)
    })
    expect(onMessagesChange).toHaveBeenCalledTimes(baseline + 1)

    const latest = onMessagesChange.mock.calls.at(-1)?.[0] as YdChatMessage[]
    const assistant = latest.find((item) => item.role === 'assistant')
    expect(assistant?.content).toBe('abc')
    expect(assistant?.status).toBe('streaming')
  })
})