/*
 * React chat windowing and render-prop slot parity tests.
 * React 会话窗口化与渲染属性插槽对等测试。
 */
import { ydI18n } from '@yd-uikit/headless'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdChatPanel } from './chat'
import type { YdChatMessage } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []
const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
const originalOffsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')

/** Simulates a laid-out row grid because jsdom has no layout. | jsdom 没有布局，用固定行高模拟行网格。 */
function stubRowMetrics(rowHeight: number): void {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('yd-chat-row') ? rowHeight : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const index = Number(this.getAttribute('data-yd-chat-message-index'))
      return Number.isFinite(index) ? index * rowHeight : 0
    },
  })
}

function mockScrollBox(
  container: HTMLElement,
  log: HTMLElement,
  rowHeight: number,
  clientHeight: number,
): void {
  Object.defineProperty(log, 'scrollHeight', {
    configurable: true,
    get: () => rows(container).length * rowHeight,
  })
  Object.defineProperty(log, 'clientHeight', {
    configurable: true,
    get: () => clientHeight,
  })
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    // Allow queued follow frames from mount to settle before simulating scrolling.
    // 先让挂载时排队的贴底帧完成，再模拟滚动。
    await new Promise((resolve) => setTimeout(resolve, 100))
  })
}

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return container
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  if (originalOffsetHeight) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originalOffsetHeight)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetHeight')
  }
  if (originalOffsetTop) {
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', originalOffsetTop)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetTop')
  }
})

function message(patch: Partial<YdChatMessage>): YdChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    content: 'answer',
    status: 'complete',
    ...patch,
  }
}

function conversation(count: number): YdChatMessage[] {
  return Array.from({ length: count }, (_, index) =>
    message({ id: `m${index}`, content: `answer ${index}` }),
  )
}

function click(element: Element | null): void {
  if (!element) throw new Error('missing element | 缺少元素')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | null {
  return (
    Array.from(container.querySelectorAll('button')).find(
      (item) => item.textContent?.trim() === text,
    ) ?? null
  )
}

function buttonByLabel(container: HTMLElement, label: string): HTMLButtonElement | null {
  return (
    Array.from(container.querySelectorAll('button')).find(
      (item) => item.getAttribute('aria-label') === label,
    ) ?? null
  )
}

function rows(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.yd-chat-row'))
}

describe('YdChatPanel long-conversation windowing', () => {
  it('renders the latest window and expands it while preserving scroll position', async () => {
    const messages = conversation(500)
    const container = await mount(<YdChatPanel messages={messages} />)
    const log = container.querySelector<HTMLElement>('.yd-chat-messages')
    if (!log) throw new Error('missing log | 缺少消息区')

    expect(rows(container)).toHaveLength(100)
    expect(rows(container)[0]?.textContent).toContain('answer 400')
    expect(rows(container).at(-1)?.textContent).toContain('answer 499')
    expect(container.textContent).not.toContain('answer 399')

    const earlier = buttonByText(container, ydI18n.t('chat.load_earlier'))
    expect(earlier).toBeTruthy()
    expect(earlier?.getAttribute('aria-label')).toBe(ydI18n.t('chat.load_earlier'))
    expect(container.textContent).toContain(
      ydI18n.t('chat.windowed_hint', { count: 100, total: 500 }),
    )
    expect(
      container.querySelector('[data-yd-chat-window="true"] p')?.getAttribute('aria-live'),
    ).toBe('off')

    // jsdom has no layout; derive scrollHeight from the rendered row count.
    // jsdom 没有布局；按已渲染行数模拟 scrollHeight。
    Object.defineProperty(log, 'scrollHeight', {
      configurable: true,
      get: () => rows(container).length * 20,
    })
    log.scrollTop = 500

    click(earlier)

    expect(rows(container)).toHaveLength(200)
    expect(rows(container)[0]?.textContent).toContain('answer 300')
    // The 100 rows revealed above add 2000px; scrollTop follows the same content.
    // 上方新增的 100 行带来 2000px 高度，scrollTop 跟随同一内容。
    expect(log.scrollTop).toBe(2500)
    expect(document.activeElement).toBe(buttonByText(container, ydI18n.t('chat.load_earlier')))
    expect(container.textContent).toContain(
      ydI18n.t('chat.windowed_hint', { count: 200, total: 500 }),
    )

    click(buttonByText(container, ydI18n.t('chat.load_earlier')))
    click(buttonByText(container, ydI18n.t('chat.load_earlier')))
    click(buttonByText(container, ydI18n.t('chat.load_earlier')))

    expect(rows(container)).toHaveLength(500)
    expect(rows(container)[0]?.textContent).toContain('answer 0')
    expect(rows(container).at(-1)?.textContent).toContain('answer 499')
    expect(buttonByText(container, ydI18n.t('chat.load_earlier'))).toBeNull()
    expect(container.querySelector('[data-yd-chat-window="true"]')).toBeNull()
    const focused = document.activeElement as HTMLElement | null
    expect(focused?.classList.contains('yd-chat-row')).toBe(true)
    expect(focused?.getAttribute('data-yd-chat-message-index')).toBe('0')
  })

  it('renders every message when windowSize is 0', async () => {
    const container = await mount(<YdChatPanel messages={conversation(500)} windowSize={0} />)
    expect(rows(container)).toHaveLength(500)
    expect(buttonByText(container, ydI18n.t('chat.load_earlier'))).toBeNull()
    expect(container.querySelector('[data-yd-chat-window="true"]')).toBeNull()
  })

  it('expands to every message when fewer than N remain hidden', async () => {
    const container = await mount(<YdChatPanel messages={conversation(150)} />)
    expect(rows(container)).toHaveLength(100)

    click(buttonByText(container, ydI18n.t('chat.load_earlier')))

    expect(rows(container)).toHaveLength(150)
    expect(rows(container)[0]?.textContent).toContain('answer 0')
    expect(buttonByText(container, ydI18n.t('chat.load_earlier'))).toBeNull()
  })

  it('passes original message indices to render callbacks when windowed', async () => {
    const messages = conversation(500)
    const renderMessage = vi.fn((item: YdChatMessage, index: number) => (
      <span>{`rendered-${index}-${item.id}`}</span>
    ))
    const renderMessageActions = vi.fn((_item: YdChatMessage, index: number) => (
      <span>{`actions-${index}`}</span>
    ))
    const container = await mount(
      <YdChatPanel
        messages={messages}
        renderMessage={renderMessage}
        renderMessageActions={renderMessageActions}
      />,
    )

    expect(renderMessage).toHaveBeenCalledTimes(100)
    expect(renderMessage.mock.calls[0]?.[1]).toBe(400)
    expect(renderMessage.mock.calls[99]?.[1]).toBe(499)
    expect(renderMessageActions).toHaveBeenCalledTimes(100)
    expect(renderMessageActions.mock.calls[0]?.[1]).toBe(400)
    expect(container.textContent).toContain('rendered-400-m400')
    expect(container.textContent).toContain('rendered-499-m499')
    expect(container.textContent).not.toContain('rendered-399-m399')
  })

  it('keeps streaming appends in the window and respects the scrolled-up guard', async () => {
    const initial = conversation(150)
    const container = await mount(<YdChatPanel messages={initial} windowSize={100} />)
    const log = container.querySelector<HTMLElement>('.yd-chat-messages')
    if (!log) throw new Error('missing log | 缺少消息区')

    // Let the mount-time follow effect settle before simulating a scrolled-up reader.
    // 先让挂载时的自动贴底完成，再模拟向上滚动的读者。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    Object.defineProperty(log, 'scrollHeight', {
      configurable: true,
      get: () => rows(container).length * 20,
    })
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 100 })
    log.scrollTop = 0
    act(() => {
      log.dispatchEvent(new Event('scroll', { bubbles: true }))
    })

    const root = mounted.at(-1)?.root
    if (!root) throw new Error('missing root | 缺少根节点')
    const streaming = message({ id: 'stream-1', content: 'partial', status: 'streaming' })
    await act(async () =>
      root.render(<YdChatPanel messages={[...initial, streaming]} windowSize={100} />),
    )
    // Flush any queued follow frame so a regression would move scrollTop before the assertion.
    // 刷新可能排队的贴底帧，使回归在断言前就会改变 scrollTop。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(rows(container)).toHaveLength(101)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('50')
    expect(rows(container)[0]?.textContent).toContain('answer 50')
    expect(rows(container).at(-1)?.textContent).toContain('partial')
    expect(log.scrollTop).toBe(0)

    await act(async () =>
      root.render(
        <YdChatPanel
          messages={[...initial, { ...streaming, content: 'partial answer' }]}
          windowSize={100}
        />,
      ),
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(rows(container)).toHaveLength(101)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('50')
    expect(rows(container).at(-1)?.textContent).toContain('partial answer')
    expect(log.scrollTop).toBe(0)
  })

  it('keeps the scrolled-up anchor row rendered when a message is appended', async () => {
    stubRowMetrics(20)
    const initial = conversation(500)
    const container = await mount(<YdChatPanel messages={initial} />)
    const log = container.querySelector<HTMLElement>('.yd-chat-messages')
    if (!log) throw new Error('missing log | 缺少消息区')
    mockScrollBox(container, log, 20, 400)
    await flushEffects()

    // Show rows 440..459 in a 400px viewport. | 在 400px 视口展示 440..459 行。
    log.scrollTop = 800
    await act(async () => {
      log.dispatchEvent(new Event('scroll', { bubbles: true }))
    })

    const anchor = container.querySelector<HTMLElement>('[data-yd-chat-message-index="440"]')
    if (!anchor) throw new Error('missing anchor | 缺少锚点行')
    const anchorText = anchor.textContent
    const anchorOffset = anchor.offsetTop

    const root = mounted.at(-1)?.root
    if (!root) throw new Error('missing root | 缺少根节点')
    await act(async () =>
      root.render(
        <YdChatPanel
          messages={[...initial, message({ id: 'm500', content: 'answer 500' })]}
        />,
      ),
    )
    await flushEffects()

    // Appending must not slide the frozen window; the anchor keeps its id and offset.
    // 追加消息不得滑动冻结窗口；锚点行保持同一 id 与偏移。
    const retained = container.querySelector<HTMLElement>('[data-yd-chat-message-index="440"]')
    expect(retained).not.toBeNull()
    expect(retained?.textContent).toBe(anchorText)
    expect(retained?.offsetTop).toBe(anchorOffset)
    expect(rows(container)).toHaveLength(101)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('400')
    expect(rows(container).at(-1)?.textContent).toContain('answer 500')
    expect(log.scrollTop).toBe(800)
  })

  it('resets expanded history to the latest window when following and appending', async () => {
    const initial = conversation(500)
    const container = await mount(<YdChatPanel messages={initial} />)
    const log = container.querySelector<HTMLElement>('.yd-chat-messages')
    if (!log) throw new Error('missing log | 缺少消息区')

    click(buttonByText(container, ydI18n.t('chat.load_earlier')))
    expect(rows(container)).toHaveLength(200)
    mockScrollBox(container, log, 20, 400)
    log.scrollTop = log.scrollHeight - 400
    await act(async () => {
      log.dispatchEvent(new Event('scroll', { bubbles: true }))
    })
    await flushEffects()

    // Following discards the manual expansion before the appends arrive.
    // 贴底会在追加消息到达前丢弃手动展开。
    expect(rows(container)).toHaveLength(100)

    const appended = Array.from({ length: 200 }, (_, index) =>
      message({ id: `m${500 + index}`, content: `answer ${500 + index}` }),
    )
    const root = mounted.at(-1)?.root
    if (!root) throw new Error('missing root | 缺少根节点')
    await act(async () =>
      root.render(<YdChatPanel messages={[...initial, ...appended]} />),
    )
    await flushEffects()

    // The DOM stays bounded by the hard cap (2 * windowSize) and pins the latest N.
    // DOM 保持在硬上限（窗口的两倍）以内，并钉住最新 N 条。
    expect(rows(container).length).toBeLessThanOrEqual(200)
    expect(rows(container)).toHaveLength(100)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('600')
    expect(rows(container)[0]?.textContent).toContain('answer 600')
    expect(rows(container).at(-1)?.textContent).toContain('answer 699')
  })

  it('trims the oldest frozen rows past the hard cap and compensates scrollTop', async () => {
    stubRowMetrics(20)
    const initial = conversation(500)
    const container = await mount(<YdChatPanel messages={initial} />)
    const log = container.querySelector<HTMLElement>('.yd-chat-messages')
    if (!log) throw new Error('missing log | 缺少消息区')
    mockScrollBox(container, log, 20, 100)
    await flushEffects()
    log.scrollTop = 1200
    await act(async () => {
      log.dispatchEvent(new Event('scroll', { bubbles: true }))
    })

    const appended = Array.from({ length: 150 }, (_, index) =>
      message({ id: `m${500 + index}`, content: `answer ${500 + index}` }),
    )
    const root = mounted.at(-1)?.root
    if (!root) throw new Error('missing root | 缺少根节点')
    await act(async () =>
      root.render(<YdChatPanel messages={[...initial, ...appended]} />),
    )
    await flushEffects()

    expect(rows(container)).toHaveLength(200)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('450')
    expect(rows(container).at(-1)?.getAttribute('data-yd-chat-message-index')).toBe('649')
    // 50 trimmed rows at 20px each shift the offset by 1000px.
    // 50 行 × 20px 的裁剪高度将滚动偏移修正 1000px。
    expect(log.scrollTop).toBe(200)
  })

  it('resets the window when the conversation is replaced', async () => {
    const container = await mount(<YdChatPanel messages={conversation(500)} />)
    click(buttonByText(container, ydI18n.t('chat.load_earlier')))
    expect(rows(container)).toHaveLength(200)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('300')

    const replacement = Array.from({ length: 300 }, (_, index) =>
      message({ id: `n${index}`, content: `replacement ${index}` }),
    )
    const root = mounted.at(-1)?.root
    if (!root) throw new Error('missing root | 缺少根节点')
    await act(async () => root.render(<YdChatPanel messages={replacement} />))
    await flushEffects()

    expect(rows(container)).toHaveLength(100)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('200')
    expect(rows(container)[0]?.textContent).toContain('replacement 200')
    expect(rows(container).at(-1)?.textContent).toContain('replacement 299')
    expect(container.textContent).not.toContain('answer 300')

    // A replacement shorter than the window renders in full without a stale window.
    // 短于窗口的替换会话完整渲染，不保留旧窗口。
    await act(async () => root.render(<YdChatPanel messages={replacement.slice(0, 40)} />))
    await flushEffects()

    expect(rows(container)).toHaveLength(40)
    expect(rows(container)[0]?.getAttribute('data-yd-chat-message-index')).toBe('0')
    expect(buttonByText(container, ydI18n.t('chat.load_earlier'))).toBeNull()
  })
})

describe('YdChatPanel render-prop slot parity', () => {
  it('replaces the default header and appends header actions', async () => {
    const messages = [message({ id: 'h1', content: 'hello' })]
    const renderHeader = vi.fn((context: { title: string; messages: YdChatMessage[] }) => (
      <span data-testid="custom-header">
        {context.title}:{context.messages.length}
      </span>
    ))
    const renderHeaderActions = vi.fn(() => <button type="button">header-action</button>)
    const container = await mount(
      <YdChatPanel
        title="Custom title"
        messages={messages}
        renderHeader={renderHeader}
        renderHeaderActions={renderHeaderActions}
      />,
    )

    expect(renderHeader).toHaveBeenCalledTimes(1)
    expect(renderHeader).toHaveBeenCalledWith({ title: 'Custom title', messages })
    expect(renderHeaderActions).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-testid="custom-header"]')?.textContent).toBe(
      'Custom title:1',
    )
    expect(container.querySelector('h2')).toBeNull()
    expect(buttonByText(container, 'header-action')).toBeTruthy()
    expect(buttonByLabel(container, ydI18n.t('chat.clear'))).toBeTruthy()
  })

  it('replaces the default empty state', async () => {
    const renderEmpty = vi.fn(() => <p data-testid="custom-empty">Nothing here</p>)
    const container = await mount(
      <YdChatPanel messages={[]} emptyTitle="Default title" renderEmpty={renderEmpty} />,
    )

    expect(renderEmpty).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-testid="custom-empty"]')?.textContent).toBe(
      'Nothing here',
    )
    expect(container.textContent).not.toContain('Default title')
    expect(container.textContent).not.toContain(ydI18n.t('chat.empty_description'))
  })

  it('replaces avatars and appends message and composer actions', async () => {
    const messages = [
      message({ id: 'a1', role: 'user', content: 'hello' }),
      message({ id: 'a2', role: 'assistant', content: 'hi' }),
    ]
    const renderAvatar = vi.fn((item: YdChatMessage, index: number) => (
      <span data-testid={`avatar-${index}`}>{item.id}</span>
    ))
    const renderMessageActions = vi.fn((item: YdChatMessage, index: number) => (
      <button type="button">{`action-${item.id}-${index}`}</button>
    ))
    const renderComposerActions = vi.fn(() => <button type="button">composer-action</button>)
    const container = await mount(
      <YdChatPanel
        messages={messages}
        renderAvatar={renderAvatar}
        renderMessageActions={renderMessageActions}
        renderComposerActions={renderComposerActions}
      />,
    )

    expect(renderAvatar).toHaveBeenCalledTimes(2)
    expect(renderAvatar).toHaveBeenNthCalledWith(1, messages[0], 0)
    expect(renderAvatar).toHaveBeenNthCalledWith(2, messages[1], 1)
    expect(renderMessageActions).toHaveBeenCalledTimes(2)
    expect(renderMessageActions).toHaveBeenNthCalledWith(1, messages[0], 0)
    expect(renderMessageActions).toHaveBeenNthCalledWith(2, messages[1], 1)
    expect(renderComposerActions).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-testid="avatar-0"]')?.textContent).toBe('a1')
    expect(container.querySelector('[data-testid="avatar-1"]')?.textContent).toBe('a2')
    expect(container.querySelector('.yd-avatar')).toBeNull()
    const actionRows = container.querySelectorAll('.yd-chat-actions')
    expect(actionRows[0]?.lastElementChild?.textContent).toBe('action-a1-0')
    expect(actionRows[1]?.lastElementChild?.textContent).toBe('action-a2-1')
    // The default toolbar remains alongside the appended slot content.
    // 默认工具栏与追加的插槽内容同时保留。
    expect(buttonByLabel(container, ydI18n.t('chat.copy'))).toBeTruthy()
    const composerAction = buttonByText(container, 'composer-action')
    expect(composerAction).toBeTruthy()
    expect(container.querySelector('form')?.contains(composerAction)).toBe(true)
  })
})
