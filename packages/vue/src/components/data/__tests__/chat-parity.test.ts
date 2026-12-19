/*
 * Vue chat parity and long-conversation boundary tests.
 * Vue 会话对等与长会话边界测试。
 */
import { ydI18n } from '@yd-uikit/headless'
import { mount, type VueWrapper } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { h, nextTick } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import type { YdChatMessage } from '../../../types'
import YdChatPanel from '../YdChatPanel/YdChatPanel.vue'

function message(patch: Partial<YdChatMessage>): YdChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    content: 'answer',
    status: 'complete',
    ...patch,
  }
}

function buttonByText(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('button').find((button) => button.text() === text)
}

describe('YdChatPanel edit and retry parity', () => {
  it('edits a user message and emits the trimmed content', async () => {
    const wrapper = mount(YdChatPanel, {
      props: {
        modelValue: [message({ id: 'u1', role: 'user', content: 'original' })],
      },
      attachTo: document.body,
    })

    const editButton = wrapper
      .findAll('button')
      .find((button) => button.attributes('aria-label') === ydI18n.t('chat.edit'))
    expect(editButton).toBeTruthy()
    await editButton?.trigger('click')

    const editor = wrapper.find(`textarea[aria-label="${ydI18n.t('chat.edit')}"]`)
    expect(editor.exists()).toBe(true)
    expect((editor.element as HTMLTextAreaElement).value).toBe('original')

    await editor.setValue('  revised  ')
    const saveButton = buttonByText(wrapper, ydI18n.t('chat.save_edit'))
    expect(saveButton).toBeTruthy()
    await saveButton?.trigger('click')

    const emitted = wrapper.emitted('edit')
    expect(emitted).toHaveLength(1)
    expect(emitted?.[0]?.[0]).toMatchObject({ id: 'u1' })
    expect(emitted?.[0]?.[1]).toBe('revised')
    expect(wrapper.find(`textarea[aria-label="${ydI18n.t('chat.edit')}"]`).exists()).toBe(false)

    wrapper.unmount()
  })

  it('emits retry for failed messages and regenerate separately', async () => {
    const wrapper = mount(YdChatPanel, {
      props: {
        modelValue: [message({ id: 'a1', content: '', status: 'error', error: 'network down' })],
      },
      attachTo: document.body,
    })

    const retry = buttonByText(wrapper, ydI18n.t('chat.retry'))
    expect(retry).toBeTruthy()
    await retry?.trigger('click')
    expect(wrapper.emitted('retry')?.[0]?.[0]).toMatchObject({ id: 'a1' })
    expect(wrapper.emitted('regenerate')).toBeUndefined()

    const regenerate = wrapper
      .findAll('button')
      .find((button) => button.attributes('aria-label') === ydI18n.t('chat.regenerate'))
    expect(regenerate).toBeTruthy()
    await regenerate?.trigger('click')
    expect(wrapper.emitted('regenerate')?.[0]?.[0]).toMatchObject({ id: 'a1' })
    expect(wrapper.emitted('retry')).toHaveLength(1)

    wrapper.unmount()
  })

  it('mirrors the React thinking-change contract', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [] },
      attachTo: document.body,
    })

    await wrapper.find('.yd-chat-thinking').trigger('click')
    expect(wrapper.emitted('thinking-change')?.[0]).toEqual([true])

    wrapper.unmount()
  })
})

describe('YdChatPanel submission and performance boundaries', () => {
  it('shows a visible prompt for empty submissions', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: [] },
      attachTo: document.body,
    })
    const input = wrapper.find('textarea')
    await input.trigger('keydown', { key: 'Enter' })

    expect(wrapper.emitted('send')).toBeUndefined()
    expect(wrapper.text()).toContain(ydI18n.t('chat.empty_prompt'))

    await input.setValue('hello')
    expect(wrapper.text()).not.toContain(ydI18n.t('chat.empty_prompt'))
    await input.trigger('keydown', { key: 'Enter' })

    const emitted = wrapper.emitted('send')
    expect(emitted).toHaveLength(1)
    expect(emitted?.[0]?.[0]).toMatchObject({ text: 'hello' })

    wrapper.unmount()
  })

  it('opts long conversations into content-visibility without touching short lists', async () => {
    const short = mount(YdChatPanel, {
      props: {
        modelValue: [
          message({ id: 's1', content: 'one' }),
          message({ id: 's2', content: 'two' }),
          message({ id: 's3', content: 'three' }),
        ],
      },
    })
    expect(short.find('[role="log"]').attributes('data-long-list')).toBeUndefined()
    short.unmount()

    const conversation = Array.from({ length: 60 }, (_, index) =>
      message({ id: `m${index}`, content: `answer ${index}` }),
    )
    const long = mount(YdChatPanel, { props: { modelValue: conversation } })
    const log = long.find('[role="log"]')
    expect(log.attributes('data-long-list')).toBe('true')
    expect(long.findAll('.yd-chat-row')).toHaveLength(60)

    const css = readFileSync(
      resolve(process.cwd(), 'packages/tokens/src/components.css'),
      'utf8',
    )
    expect(css).toMatch(
      /\.yd-chat-messages\[data-long-list='true'\]\s*\.yd-chat-row\s*\{[^}]*content-visibility:\s*auto/,
    )
    expect(css).toContain('contain-intrinsic-size: auto 7rem')

    long.unmount()
  })

  it('reports oversized attachments with an explicit limit', async () => {
    const wrapper = mount(YdConfigProvider, {
      props: {
        locale: 'zh-CN',
        persist: false,
        withToasts: false,
        messages: {
          'zh-CN': { 'chat.attachment_too_large': 'Attachment {name} exceeds {max}' },
        },
      },
      slots: {
        default: () =>
          h(YdChatPanel, {
            modelValue: [],
            maxAttachmentSize: 10,
          }),
      },
      attachTo: document.body,
    })
    const panel = wrapper.findComponent(YdChatPanel)
    const input = panel.find('input[type="file"]')
    const file = new File(['012345678901'], 'huge.txt', { type: 'text/plain' })
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })

    await input.trigger('change')
    await nextTick()

    expect(panel.emitted('attachment-error')?.[0]).toEqual(['Attachment huge.txt exceeds 10 B'])

    wrapper.unmount()
  })
})
