/*
 * Vue Markdown editor toolbar placeholders follow the active locale.
 * Vue Markdown 编辑器工具栏占位词跟随当前语言。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import YdMarkdownEditor from './YdMarkdownEditor.vue'

const Host = defineComponent({
  setup() {
    const value = ref('')
    return () =>
      h(YdMarkdownEditor, {
        modelValue: value.value,
        'onUpdate:modelValue': (next: string) => {
          value.value = next
        },
        showCount: false,
      })
  },
})

function toolbarButton(wrapper: ReturnType<typeof mount>, label: string) {
  const button = wrapper
    .findAll('.yd-md-toolbar button')
    .find((item) => item.attributes('aria-label') === label)
  if (!button) throw new Error(`toolbar button not found: ${label} | 未找到工具栏按钮：${label}`)
  return button
}

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
  document.documentElement.lang = ''
})

describe('Vue Markdown editor placeholders', () => {
  it('inserts localized placeholders without a selection', async () => {
    const cases = [
      ['加粗', '**文本**'],
      ['行内代码', '`代码`'],
      ['链接', '[链接](https://)'],
      ['图片', '![图片](https://)'],
    ] as const

    for (const [label, expected] of cases) {
      const wrapper = mount(Host)
      const textarea = wrapper.get('textarea.yd-md-input').element as HTMLTextAreaElement
      textarea.focus()
      textarea.setSelectionRange(0, 0)
      await toolbarButton(wrapper, label).trigger('click')
      await nextTick()
      expect(textarea.value).toBe(expected)
      wrapper.unmount()
    }
  })

  it('keeps selected text instead of a placeholder', async () => {
    const wrapper = mount(Host)
    const textarea = wrapper.get('textarea.yd-md-input').element as HTMLTextAreaElement
    textarea.value = 'hello'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    textarea.focus()
    textarea.setSelectionRange(0, 5)
    await toolbarButton(wrapper, '链接').trigger('click')
    await nextTick()
    expect(textarea.value).toBe('[hello](https://)')
    wrapper.unmount()
  })
})