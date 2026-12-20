/*
 * React chat hardening regression tests: composer parity, optimistic feedback,
 * attachment limits, URL ownership, accessibility and long conversations.
 * React 会话加固回归测试：输入区对等、乐观反馈、附件限制、URL 归属、
 * 可访问性与长会话。
 */
import { ydI18n } from '@yd-uikit/headless'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdChatPanel } from './chat'
import type { YdChatMessage } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []
const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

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
  if (originalCreateObjectURL) {
    Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL)
  } else {
    Reflect.deleteProperty(URL, 'createObjectURL')
  }
  if (originalRevokeObjectURL) {
    Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL)
  } else {
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  }
  if (originalClipboard) {
    Object.defineProperty(navigator, 'clipboard', originalClipboard)
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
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

function click(element: Element | null): void {
  if (!element) throw new Error('missing element | 缺少元素')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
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

function pressEnter(element: HTMLElement, modifiers: { ctrlKey?: boolean } = {}): void {
  act(() => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        ...modifiers,
      }),
    )
  })
}

function selectFiles(container: HTMLElement, files: File[]): void {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('missing file input | 缺少文件输入框')
  Object.defineProperty(input, 'files', { configurable: true, value: files })
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function stubObjectUrls(create: (blob: Blob) => string = () => 'blob:panel'): {
  createObjectURL: ReturnType<typeof vi.fn>
  revokeObjectURL: ReturnType<typeof vi.fn>
} {
  const createObjectURL = vi.fn(create)
  const revokeObjectURL = vi.fn()
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createObjectURL,
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  })
  return { createObjectURL, revokeObjectURL }
}

function stubClipboard(writeText: () => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
}

describe('YdChatPanel composer parity', () => {
  it('submits on Enter by default', async () => {
    const onSend = vi.fn()
    const container = await mount(<YdChatPanel messages={[]} onSend={onSend} />)
    const textarea = container.querySelector('textarea')
    if (!textarea) throw new Error('missing composer | 缺少输入框')
    setTextareaValue(textarea, 'hello')
    pressEnter(textarea)
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('keeps Enter for newlines and uses Ctrl+Enter when submitOnEnter is false', async () => {
    const onSend = vi.fn()
    const container = await mount(
      <YdChatPanel messages={[]} submitOnEnter={false} onSend={onSend} />,
    )
    const textarea = container.querySelector('textarea')
    if (!textarea) throw new Error('missing composer | 缺少输入框')
    setTextareaValue(textarea, 'hello')

    pressEnter(textarea)
    expect(onSend).not.toHaveBeenCalled()

    pressEnter(textarea, { ctrlKey: true })
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('honours showHeader, empty copy and accept props', async () => {
    const hidden = await mount(<YdChatPanel messages={[]} showHeader={false} />)
    expect(hidden.querySelector('header')).toBeNull()

    const empty = await mount(
      <YdChatPanel
        messages={[]}
        emptyTitle="No conversations"
        emptyDescription="Ask something"
        accept=".pdf"
      />,
    )
    expect(empty.textContent).toContain('No conversations')
    expect(empty.textContent).toContain('Ask something')
    expect(empty.querySelector<HTMLInputElement>('input[type="file"]')?.accept).toBe('.pdf')
  })
})

describe('YdChatPanel optimistic feedback', () => {
  it('updates messages, reports the updated snapshot and toggles aria-pressed', async () => {
    const onFeedback = vi.fn()
    const onMessagesChange = vi.fn()
    const container = await mount(
      <YdChatPanel messages={[message({ id: 'a1' })]} onFeedback={onFeedback} onMessagesChange={onMessagesChange} />,
    )

    const up = buttonByLabel(container, ydI18n.t('chat.feedback_helpful'))
    expect(up?.getAttribute('aria-pressed')).toBe('false')
    click(up)

    expect(onFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a1', feedback: 'up' }), 'up')
    expect(onMessagesChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'a1', feedback: 'up' }),
    ])
    expect(buttonByLabel(container, ydI18n.t('chat.feedback_helpful'))?.getAttribute('aria-pressed')).toBe('true')

    click(buttonByLabel(container, ydI18n.t('chat.feedback_helpful')))
    expect(onFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a1', feedback: null }), null)
    expect(buttonByLabel(container, ydI18n.t('chat.feedback_helpful'))?.getAttribute('aria-pressed')).toBe('false')
    expect(onMessagesChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'a1', feedback: null }),
    ])
  })
})

describe('YdChatPanel status and accessibility', () => {
  it('renders a visible error indicator without error text', async () => {
    const container = await mount(
      <YdChatPanel messages={[message({ id: 'e1', content: '', status: 'error' })]} />,
    )
    const indicator = Array.from(container.querySelectorAll('[role="status"]')).find(
      (element) => element.textContent === ydI18n.t('chat.error'),
    )
    expect(indicator).toBeTruthy()
  })

  it('does not duplicate the thinking row while a message is streaming', async () => {
    const container = await mount(
      <YdChatPanel
        messages={[message({ id: 's1', content: 'partial', status: 'streaming' })]}
        streaming
      />,
    )
    const thinking = Array.from(container.querySelectorAll('[role="status"]')).filter(
      (element) => element.textContent === ydI18n.t('chat.thinking'),
    )
    expect(thinking).toHaveLength(0)
  })

  it('keeps the log quiet while announcing completed messages and copy results politely', async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined))
    const container = await mount(
      <YdChatPanel messages={[message({ id: 'a1', content: 'finished answer' })]} />,
    )

    const log = container.querySelector('.yd-chat-messages')
    expect(log?.getAttribute('role')).toBe('log')
    expect(log?.getAttribute('aria-live')).toBe('off')
    expect(log?.getAttribute('aria-relevant')).toBeNull()

    const completion = container.querySelector('[data-yd-chat-announcement="completion"]')
    expect(completion?.getAttribute('aria-live')).toBe('polite')
    expect(completion?.textContent).toContain('finished answer')

    click(buttonByLabel(container, ydI18n.t('chat.copy')))
    await act(async () => {})
    const copyStatus = container.querySelector('[data-yd-chat-announcement="copy"]')
    expect(copyStatus?.textContent).toBe(ydI18n.t('chat.copied'))
  })

  it('announces clipboard failures instead of silently succeeding', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')))
    const container = await mount(<YdChatPanel messages={[message({ id: 'a1', content: 'copy me' })]} />)

    click(buttonByLabel(container, ydI18n.t('chat.copy')))
    await act(async () => {})

    const copyStatus = container.querySelector('[data-yd-chat-announcement="copy"]')
    expect(copyStatus?.textContent).toBe(ydI18n.t('common.copy_failed'))
    expect(buttonByLabel(container, ydI18n.t('chat.copy'))?.getAttribute('aria-label')).toBe(
      ydI18n.t('chat.copy'),
    )
  })
})

describe('YdChatPanel attachment hardening', () => {
  it('caps the selection at the maximum file count', async () => {
    stubObjectUrls()
    const onAttachmentError = vi.fn()
    const container = await mount(
      <YdChatPanel messages={[]} onAttachmentError={onAttachmentError} />,
    )
    const files = Array.from({ length: 100 }, (_, index) =>
      new File(['x'], `note-${index}.txt`, { type: 'text/plain' }),
    )
    selectFiles(container, files)

    expect(container.querySelectorAll('.yd-chat-attachments .yd-tag')).toHaveLength(10)
    expect(onAttachmentError).toHaveBeenCalledTimes(1)
    // Count limits use their own wording instead of the per-file size template.
    // 数量超限使用专用文案，而不是单个文件的大小模板。
    expect(onAttachmentError).toHaveBeenCalledWith(
      ydI18n.t('chat.attachment_count_limit', { max: 10 }),
    )
    expect(onAttachmentError.mock.calls[0]?.[0]).not.toContain('note-10.txt')
  })

  it('rejects files outside the accept allowlist even when the picker allowed them', async () => {
    stubObjectUrls()
    const onAttachmentError = vi.fn()
    const container = await mount(
      <YdChatPanel messages={[]} accept=".pdf" onAttachmentError={onAttachmentError} />,
    )
    selectFiles(container, [new File(['x'], 'note.txt', { type: 'text/plain' })])

    expect(container.querySelectorAll('.yd-chat-attachments .yd-tag')).toHaveLength(0)
    expect(onAttachmentError).toHaveBeenCalledWith(ydI18n.t('chat.upload_hint'))
  })

  it('rejects attachments that exceed the total byte budget', async () => {
    stubObjectUrls()
    const onAttachmentError = vi.fn()
    const container = await mount(
      <YdChatPanel messages={[]} maxTotalAttachmentSize={5} onAttachmentError={onAttachmentError} />,
    )
    selectFiles(container, [
      new File(['abcd'], 'first.txt', { type: 'text/plain' }),
      new File(['abcd'], 'second.txt', { type: 'text/plain' }),
    ])

    expect(container.querySelectorAll('.yd-chat-attachments .yd-tag')).toHaveLength(1)
    expect(onAttachmentError).toHaveBeenCalledTimes(1)
    expect(String(onAttachmentError.mock.calls[0]?.[0])).toContain('second.txt')
  })

  it('creates distinct attachment ids for files selected in the same millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000)
    stubObjectUrls((blob) => `blob:${(blob as File).name}`)
    const onSend = vi.fn()
    const container = await mount(<YdChatPanel messages={[]} onSend={onSend} />)
    selectFiles(container, [
      new File(['a'], 'first.txt', { type: 'text/plain' }),
      new File(['b'], 'second.txt', { type: 'text/plain' }),
    ])

    click(buttonByLabel(container, ydI18n.t('chat.send')))
    const payload = onSend.mock.calls[0]?.[0] as { attachments: Array<{ id: string }> }
    expect(payload.attachments).toHaveLength(2)
    expect(payload.attachments[0]?.id).toBeTruthy()
    expect(payload.attachments[0]?.id).not.toBe(payload.attachments[1]?.id)
  })

  it('revokes panel-owned URLs on clear and leaves caller-owned URLs alone', async () => {
    const { revokeObjectURL } = stubObjectUrls(() => 'blob:panel-1')
    const onClear = vi.fn()
    const container = await mount(
      <YdChatPanel
        messages={[
          message({
            id: 'a1',
            attachments: [{ id: 'caller', name: 'caller.txt', url: 'blob:caller' }],
          }),
        ]}
        onClear={onClear}
      />,
    )
    selectFiles(container, [new File(['x'], 'owned.txt', { type: 'text/plain' })])

    click(buttonByLabel(container, ydI18n.t('chat.clear')))

    expect(onClear).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:panel-1')
    expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:caller')
  })

  it('revokes panel-owned URLs on unmount', async () => {
    const { revokeObjectURL } = stubObjectUrls(() => 'blob:panel-unmount')
    const container = await mount(<YdChatPanel messages={[]} />)
    selectFiles(container, [new File(['x'], 'owned.txt', { type: 'text/plain' })])

    const entry = mounted.pop()
    if (!entry) throw new Error('missing mounted entry | 缺少挂载记录')
    await act(async () => entry.root.unmount())
    entry.container.remove()

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:panel-unmount')
  })

  it('does not leak file paths in attachment errors', async () => {
    const onAttachmentError = vi.fn()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const container = await mount(
      <YdChatPanel messages={[]} maxAttachmentSize={1} onAttachmentError={onAttachmentError} />,
    )
    selectFiles(container, [
      new File(['0123456789'], 'C:\\Users\\alice\\secret.txt', { type: 'text/plain' }),
    ])

    const reported = String(onAttachmentError.mock.calls[0]?.[0] ?? '')
    expect(reported).toContain('secret.txt')
    expect(reported).not.toContain('Users')
    expect(reported).not.toContain('C:')
    expect(consoleError).not.toHaveBeenCalled()
    expect(consoleWarn).not.toHaveBeenCalled()
  })
})

describe('YdChatPanel long conversation smoke', () => {
  it('renders a 500-message conversation with the long-list opt-in', async () => {
    const conversation = Array.from({ length: 500 }, (_, index) =>
      message({ id: `m${index}`, content: `answer ${index}` }),
    )
    const container = await mount(<YdChatPanel messages={conversation} windowSize={0} />)
    expect(container.querySelectorAll('.yd-chat-row')).toHaveLength(500)
    expect(container.querySelector('.yd-chat-messages')?.getAttribute('data-long-list')).toBe('true')
    expect(container.querySelector('[data-yd-chat-window="true"]')).toBeNull()
  })
})
