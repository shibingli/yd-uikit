/*
 * React chat parity and long-conversation boundary tests.
 * React 会话对等与长会话边界测试。
 */
import { ydI18n } from '@yd-uikit/headless'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdChatPanel } from './chat'
import { YdProvider } from './provider'
import type { YdChatMessage } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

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

function click(element: Element | null): void {
  if (!element) throw new Error('missing element | 缺少元素')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find(
    (item) => item.textContent?.trim() === text,
  )
  if (!button) throw new Error(`missing button: ${text}`)
  return button
}

function buttonByLabel(container: HTMLElement, label: string): HTMLButtonElement | null {
  return (
    Array.from(container.querySelectorAll('button')).find(
      (item) => item.getAttribute('aria-label') === label,
    ) ?? null
  )
}

function setTextareaValue(element: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    setter?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function pressEnter(element: HTMLElement): void {
  act(() => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
  })
}

describe('YdChatPanel edit and retry parity', () => {
  it('edits a user message through onEdit', async () => {
    const onEdit = vi.fn()
    const container = await mount(
      <YdChatPanel
        messages={[message({ id: 'u1', role: 'user', content: 'original' })]}
        onEdit={onEdit}
      />,
    )

    click(buttonByLabel(container, ydI18n.t('chat.edit')))
    const textarea = container.querySelector<HTMLTextAreaElement>(
      `textarea[aria-label="${ydI18n.t('chat.edit')}"]`,
    )
    expect(textarea?.value).toBe('original')
    if (!textarea) throw new Error('missing editor | 缺少编辑器')

    setTextareaValue(textarea, '  revised  ')
    click(buttonByText(container, ydI18n.t('chat.save_edit')))

    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit.mock.calls[0]?.[0]).toMatchObject({ id: 'u1' })
    expect(onEdit.mock.calls[0]?.[1]).toBe('revised')
    expect(container.querySelector(`textarea[aria-label="${ydI18n.t('chat.edit')}"]`)).toBeNull()
  })

  it('routes the error retry button to onRetry and keeps onRegenerate separate', async () => {
    const onRetry = vi.fn()
    const onRegenerate = vi.fn()
    const container = await mount(
      <YdChatPanel
        messages={[message({ id: 'a1', content: '', status: 'error', error: 'network down' })]}
        onRetry={onRetry}
        onRegenerate={onRegenerate}
      />,
    )

    click(buttonByText(container, ydI18n.t('chat.retry')))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry.mock.calls[0]?.[0]).toMatchObject({ id: 'a1' })
    expect(onRegenerate).not.toHaveBeenCalled()

    click(buttonByLabel(container, ydI18n.t('chat.regenerate')))
    expect(onRegenerate).toHaveBeenCalledTimes(1)
  })

  it('falls back to onRegenerate when onRetry is omitted', async () => {
    const onRegenerate = vi.fn()
    const container = await mount(
      <YdChatPanel
        messages={[message({ id: 'a2', content: '', status: 'error', error: 'boom' })]}
        onRegenerate={onRegenerate}
      />,
    )

    click(buttonByText(container, ydI18n.t('chat.retry')))
    expect(onRegenerate).toHaveBeenCalledTimes(1)
    expect(onRegenerate.mock.calls[0]?.[0]).toMatchObject({ id: 'a2' })
  })
})

describe('YdChatPanel submission and performance boundaries', () => {
  it('shows a visible prompt for empty submissions', async () => {
    const onSend = vi.fn()
    const container = await mount(<YdChatPanel messages={[]} onSend={onSend} />)
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')
    if (!textarea) throw new Error('missing composer | 缺少输入框')

    pressEnter(textarea)
    expect(onSend).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      ydI18n.t('chat.empty_prompt'),
    )

    setTextareaValue(textarea, 'hello')
    expect(container.querySelector('[role="alert"]')).toBeNull()
    pressEnter(textarea)
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(onSend.mock.calls[0]?.[0]).toMatchObject({ text: 'hello' })
  })

  it('opts long conversations into content-visibility without touching short lists', async () => {
    const short = await mount(
      <YdChatPanel
        messages={[
          message({ id: 's1', content: 'one' }),
          message({ id: 's2', content: 'two' }),
          message({ id: 's3', content: 'three' }),
        ]}
      />,
    )
    expect(short.querySelector('.yd-chat-messages')?.getAttribute('data-long-list')).toBeNull()

    const conversation = Array.from({ length: 60 }, (_, index) =>
      message({ id: `m${index}`, content: `answer ${index}` }),
    )
    const long = await mount(<YdChatPanel messages={conversation} />)
    const log = long.querySelector('.yd-chat-messages')
    expect(log?.getAttribute('data-long-list')).toBe('true')
    expect(log?.getAttribute('role')).toBe('log')
    expect(long.querySelectorAll('.yd-chat-row')).toHaveLength(60)

    const css = readFileSync(
      resolve(process.cwd(), 'packages/tokens/src/components.css'),
      'utf8',
    )
    expect(css).toMatch(
      /\.yd-chat-messages\[data-long-list='true'\]\s*\.yd-chat-row\s*\{[^}]*content-visibility:\s*auto/,
    )
    expect(css).toContain('contain-intrinsic-size: auto 7rem')
  })

  it('reports oversized attachments with an explicit limit', async () => {
    const onAttachmentError = vi.fn()
    const container = await mount(
      <YdProvider
        locale="zh-CN"
        persist={false}
        withToasts={false}
        messages={{
          'zh-CN': { 'chat.attachment_too_large': 'Attachment {name} exceeds {max}' },
        }}
      >
        <YdChatPanel messages={[]} maxAttachmentSize={10} onAttachmentError={onAttachmentError} />
      </YdProvider>,
    )
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!input) throw new Error('missing file input | 缺少文件输入框')
    const file = new File(['012345678901'], 'huge.txt', { type: 'text/plain' })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })

    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(onAttachmentError).toHaveBeenCalledTimes(1)
    expect(onAttachmentError).toHaveBeenCalledWith('Attachment huge.txt exceeds 10 B')
  })
})
