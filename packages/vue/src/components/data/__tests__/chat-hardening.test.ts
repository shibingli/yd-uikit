/*
 * Vue chat hardening regression tests: composer parity, optimistic feedback,
 * attachment limits, URL ownership, accessibility and long conversations.
 * Vue 会话加固回归测试：输入区对等、乐观反馈、附件限制、URL 归属、
 * 可访问性与长会话。
 */
import { ydI18n } from '@yd-uikit/headless'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import type { YdChatMessage } from '../../../types'
import YdChatPanel from '../YdChatPanel/YdChatPanel.vue'

const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

afterEach(() => {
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

function buttonByLabel(wrapper: VueWrapper, label: string) {
  return wrapper.findAll('button').find((button) => button.attributes('aria-label') === label)
}

function stubObjectUrls(create: (blob: Blob) => string = () => 'blob:panel') {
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

async function selectFiles(wrapper: VueWrapper, files: File[]): Promise<void> {
  const input = wrapper.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: files })
  await input.trigger('change')
  await nextTick()
}

describe('YdChatPanel composer parity', () => {
  it('submits on Enter by default', async () => {
    const wrapper = mount(YdChatPanel, { props: { modelValue: [] }, attachTo: document.body })
    const input = wrapper.find('textarea')
    await input.setValue('hello')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')?.[0]?.[0]).toMatchObject({ text: 'hello' })
    wrapper.unmount()
  })

  it('keeps Enter for newlines and uses Ctrl+Enter when submitOnEnter is false', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [], submitOnEnter: false },
      attachTo: document.body,
    })
    const input = wrapper.find('textarea')
    await input.setValue('hello')

    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('send')).toBeUndefined()

    await input.trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(wrapper.emitted('send')).toHaveLength(1)
    wrapper.unmount()
  })

  it('honours showHeader and empty copy props', async () => {
    const wrapper = mount(YdChatPanel, {
      props: {
        modelValue: [],
        showHeader: false,
        emptyTitle: 'No conversations',
        emptyDescription: 'Ask something',
      },
      attachTo: document.body,
    })
    expect(wrapper.find('header').exists()).toBe(false)
    expect(wrapper.text()).toContain('No conversations')
    expect(wrapper.text()).toContain('Ask something')
    wrapper.unmount()
  })
})

describe('YdChatPanel optimistic feedback', () => {
  it('updates the model, emits the updated message and toggles aria-pressed', async () => {
    const state = ref<YdChatMessage[]>([message({ id: 'a1' })])
    const onFeedback = vi.fn()
    const Parent = defineComponent({
      setup() {
        return () =>
          h(YdChatPanel, {
            modelValue: state.value,
            'onUpdate:modelValue': (value: YdChatMessage[]) => {
              state.value = value
            },
            onFeedback,
          })
      },
    })
    const wrapper = mount(Parent, { attachTo: document.body })
    await nextTick()

    expect(
      buttonByLabel(wrapper, ydI18n.t('chat.feedback_helpful'))?.attributes('aria-pressed'),
    ).toBe('false')

    await buttonByLabel(wrapper, ydI18n.t('chat.feedback_helpful'))?.trigger('click')
    await nextTick()

    expect(state.value[0]?.feedback).toBe('up')
    expect(onFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a1', feedback: 'up' }), 'up')
    expect(
      buttonByLabel(wrapper, ydI18n.t('chat.feedback_helpful'))?.attributes('aria-pressed'),
    ).toBe('true')

    await buttonByLabel(wrapper, ydI18n.t('chat.feedback_helpful'))?.trigger('click')
    await nextTick()
    expect(state.value[0]?.feedback).toBeNull()
    expect(onFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a1', feedback: null }), null)
    expect(
      buttonByLabel(wrapper, ydI18n.t('chat.feedback_helpful'))?.attributes('aria-pressed'),
    ).toBe('false')
    wrapper.unmount()
  })
})

describe('YdChatPanel status and accessibility', () => {
  it('renders a visible error indicator without error text', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [message({ id: 'e1', content: '', status: 'error' })] },
      attachTo: document.body,
    })
    const indicator = wrapper
      .findAll('[role="status"]')
      .find((element) => element.text() === ydI18n.t('chat.error'))
    expect(indicator).toBeTruthy()
    wrapper.unmount()
  })

  it('does not duplicate the thinking row while a message is streaming', async () => {
    const wrapper = mount(YdChatPanel, {
      props: {
        modelValue: [message({ id: 's1', content: 'partial', status: 'streaming' })],
        streaming: true,
      },
      attachTo: document.body,
    })
    const thinking = wrapper
      .findAll('[role="status"]')
      .filter((element) => element.text() === ydI18n.t('chat.thinking'))
    expect(thinking).toHaveLength(0)
    wrapper.unmount()
  })

  it('keeps the log quiet while announcing completed messages and copy results politely', async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined))
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [message({ id: 'a1', content: 'finished answer' })] },
      attachTo: document.body,
    })

    const log = wrapper.find('[role="log"]')
    expect(log.attributes('aria-live')).toBe('off')
    expect(log.attributes('aria-relevant')).toBeUndefined()

    const completion = wrapper.find('[data-yd-chat-announcement="completion"]')
    expect(completion.attributes('aria-live')).toBe('polite')
    expect(completion.text()).toContain('finished answer')

    await buttonByLabel(wrapper, ydI18n.t('chat.copy'))?.trigger('click')
    await flushPromises()
    await nextTick()
    expect(wrapper.find('[data-yd-chat-announcement="copy"]').text()).toBe(ydI18n.t('chat.copied'))
    wrapper.unmount()
  })

  it('announces clipboard failures instead of silently succeeding', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')))
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [message({ id: 'a1', content: 'copy me' })] },
      attachTo: document.body,
    })

    await buttonByLabel(wrapper, ydI18n.t('chat.copy'))?.trigger('click')
    await flushPromises()
    await nextTick()

    expect(wrapper.find('[data-yd-chat-announcement="copy"]').text()).toBe(
      ydI18n.t('common.copy_failed'),
    )
    wrapper.unmount()
  })
})

describe('YdChatPanel attachment hardening', () => {
  it('caps the selection at the maximum file count', async () => {
    stubObjectUrls()
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [] },
      attachTo: document.body,
    })
    const files = Array.from({ length: 100 }, (_, index) =>
      new File(['x'], `note-${index}.txt`, { type: 'text/plain' }),
    )
    await selectFiles(wrapper, files)

    expect(wrapper.findAll('.yd-chat-attachments .yd-tag')).toHaveLength(10)
    expect(wrapper.emitted('attachment-error')?.[0]).toEqual([
      ydI18n.t('chat.attachment_count_limit', { max: 10 }),
    ])
    wrapper.unmount()
  })

  it('rejects files outside the accept allowlist even when the picker allowed them', async () => {
    stubObjectUrls()
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [], accept: '.pdf' },
      attachTo: document.body,
    })
    await selectFiles(wrapper, [new File(['x'], 'note.txt', { type: 'text/plain' })])

    expect(wrapper.findAll('.yd-chat-attachments .yd-tag')).toHaveLength(0)
    expect(wrapper.emitted('attachment-error')?.[0]).toEqual([ydI18n.t('chat.upload_hint')])
    wrapper.unmount()
  })

  it('rejects attachments that exceed the total byte budget', async () => {
    stubObjectUrls()
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [], maxTotalAttachmentSize: 5 },
      attachTo: document.body,
    })
    await selectFiles(wrapper, [
      new File(['abcd'], 'first.txt', { type: 'text/plain' }),
      new File(['abcd'], 'second.txt', { type: 'text/plain' }),
    ])

    expect(wrapper.findAll('.yd-chat-attachments .yd-tag')).toHaveLength(1)
    const errors = wrapper.emitted('attachment-error')
    expect(errors).toHaveLength(1)
    expect(String(errors?.[0]?.[0])).toContain('second.txt')
    wrapper.unmount()
  })

  it('creates distinct attachment ids for files selected in the same millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000)
    stubObjectUrls((blob) => `blob:${(blob as File).name}`)
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [] },
      attachTo: document.body,
    })
    await selectFiles(wrapper, [
      new File(['a'], 'first.txt', { type: 'text/plain' }),
      new File(['b'], 'second.txt', { type: 'text/plain' }),
    ])
    await wrapper.find('form').trigger('submit')

    const payload = wrapper.emitted('send')?.[0]?.[0] as {
      attachments: Array<{ id: string }>
    }
    expect(payload.attachments).toHaveLength(2)
    expect(payload.attachments[0]?.id).toBeTruthy()
    expect(payload.attachments[0]?.id).not.toBe(payload.attachments[1]?.id)
    wrapper.unmount()
  })

  it('revokes panel-owned URLs on clear and leaves caller-owned URLs alone', async () => {
    const { revokeObjectURL } = stubObjectUrls(() => 'blob:panel-1')
    const wrapper = mount(YdChatPanel, {
      props: {
        modelValue: [
          message({
            id: 'a1',
            attachments: [{ id: 'caller', name: 'caller.txt', url: 'blob:caller' }],
          }),
        ],
      },
      attachTo: document.body,
    })
    await selectFiles(wrapper, [new File(['x'], 'owned.txt', { type: 'text/plain' })])

    await buttonByLabel(wrapper, ydI18n.t('chat.clear'))?.trigger('click')

    expect(wrapper.emitted('clear')).toHaveLength(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:panel-1')
    expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:caller')
    wrapper.unmount()
  })

  it('revokes panel-owned URLs on unmount', async () => {
    const { revokeObjectURL } = stubObjectUrls(() => 'blob:panel-unmount')
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [] },
      attachTo: document.body,
    })
    await selectFiles(wrapper, [new File(['x'], 'owned.txt', { type: 'text/plain' })])
    wrapper.unmount()

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:panel-unmount')
  })

  it('does not leak file paths in attachment errors', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [], maxAttachmentSize: 1 },
      attachTo: document.body,
    })
    await selectFiles(wrapper, [
      new File(['0123456789'], 'C:\\Users\\alice\\secret.txt', { type: 'text/plain' }),
    ])

    const reported = String(wrapper.emitted('attachment-error')?.[0]?.[0] ?? '')
    expect(reported).toContain('secret.txt')
    expect(reported).not.toContain('Users')
    expect(reported).not.toContain('C:')
    expect(consoleError).not.toHaveBeenCalled()
    expect(consoleWarn).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('YdChatPanel long conversation smoke', () => {
  it('renders a 500-message conversation with the long-list opt-in', async () => {
    const conversation = Array.from({ length: 500 }, (_, index) =>
      message({ id: `m${index}`, content: `answer ${index}` }),
    )
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation, windowSize: 0 },
      attachTo: document.body,
    })
    expect(wrapper.findAll('.yd-chat-row')).toHaveLength(500)
    expect(wrapper.find('[role="log"]').attributes('data-long-list')).toBe('true')
    wrapper.unmount()
  })
})