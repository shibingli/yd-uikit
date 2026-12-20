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

function editorTextarea(wrapper: ReturnType<typeof mount>): HTMLTextAreaElement {
  return wrapper.get('textarea.yd-md-input').element as HTMLTextAreaElement
}

// Position-based helpers keep history tests independent of translated labels.
// 基于位置的辅助函数使历史测试不依赖翻译后的标签。
function toolbarButtons(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('.yd-md-toolbar button')
}

function toolbarButtonAt(wrapper: ReturnType<typeof mount>, index: number) {
  const button = toolbarButtons(wrapper)[index]
  if (!button) throw new Error(`toolbar button missing at ${index} | 工具栏按钮缺失：${index}`)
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

describe('Vue Markdown editor history', () => {
  it('restores the previous text on Ctrl+Z and redoes with Ctrl+Shift+Z and Ctrl+Y', async () => {
    const wrapper = mount(Host)
    const textarea = editorTextarea(wrapper)
    textarea.value = 'hi'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    textarea.focus()
    textarea.setSelectionRange(0, 2)

    await toolbarButtonAt(wrapper, 0).trigger('click')
    await nextTick()
    expect(textarea.value).toBe('**hi**')

    await wrapper.get('textarea.yd-md-input').trigger('keydown', { key: 'z', ctrlKey: true })
    await nextTick()
    expect(textarea.value).toBe('hi')

    await wrapper
      .get('textarea.yd-md-input')
      .trigger('keydown', { key: 'z', ctrlKey: true, shiftKey: true })
    await nextTick()
    expect(textarea.value).toBe('**hi**')

    await wrapper.get('textarea.yd-md-input').trigger('keydown', { key: 'z', ctrlKey: true })
    await nextTick()
    expect(textarea.value).toBe('hi')

    await wrapper.get('textarea.yd-md-input').trigger('keydown', { key: 'y', ctrlKey: true })
    await nextTick()
    expect(textarea.value).toBe('**hi**')
    wrapper.unmount()
  })

  it('coalesces consecutive typing into a single undo step', async () => {
    const wrapper = mount(Host)
    const textarea = editorTextarea(wrapper)
    for (const value of ['h', 'he', 'hel']) {
      textarea.value = value
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
    }
    expect(textarea.value).toBe('hel')

    await wrapper.get('textarea.yd-md-input').trigger('keydown', { key: 'z', ctrlKey: true })
    await nextTick()
    expect(textarea.value).toBe('')
    wrapper.unmount()
  })

  it('keeps the cursor inside the restored text after undo', async () => {
    const wrapper = mount(Host)
    const textarea = editorTextarea(wrapper)
    textarea.value = 'abcdef'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    textarea.focus()
    textarea.setSelectionRange(2, 4)

    await toolbarButtonAt(wrapper, 0).trigger('click')
    await nextTick()
    await wrapper.get('textarea.yd-md-input').trigger('keydown', { key: 'z', ctrlKey: true })
    await nextTick()
    await nextTick()

    expect(textarea.value).toBe('abcdef')
    expect(textarea.selectionStart).toBeGreaterThanOrEqual(0)
    expect(textarea.selectionEnd).toBeLessThanOrEqual(textarea.value.length)
    wrapper.unmount()
  })

  it('also exposes undo and redo as toolbar buttons', async () => {
    const wrapper = mount(Host)
    const textarea = editorTextarea(wrapper)
    const undo = toolbarButtonAt(wrapper, 15)
    const redo = toolbarButtonAt(wrapper, 16)
    expect(undo.attributes('disabled')).toBeDefined()
    expect(redo.attributes('disabled')).toBeDefined()

    textarea.value = 'hi'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    textarea.focus()
    textarea.setSelectionRange(0, 2)
    await toolbarButtonAt(wrapper, 0).trigger('click')
    await nextTick()
    expect(textarea.value).toBe('**hi**')
    expect(undo.attributes('disabled')).toBeUndefined()

    await undo.trigger('click')
    await nextTick()
    expect(textarea.value).toBe('hi')
    await redo.trigger('click')
    await nextTick()
    expect(textarea.value).toBe('**hi**')
    wrapper.unmount()
  })
})

describe('Vue Markdown editor accessibility', () => {
  it('exposes aria-pressed on mode and full screen toggles', async () => {
    const wrapper = mount(Host)
    const toggles = () => wrapper.findAll('.yd-md-toolbar button[aria-pressed]')
    expect(toggles()).toHaveLength(4)
    // Toggle order: edit, split, preview, full screen. | 切换按钮顺序：编辑、分栏、预览、全屏。
    expect(toggles()[0].attributes('aria-pressed')).toBe('false')
    expect(toggles()[1].attributes('aria-pressed')).toBe('true')
    expect(toggles()[2].attributes('aria-pressed')).toBe('false')
    expect(toggles()[3].attributes('aria-pressed')).toBe('false')

    await toggles()[0].trigger('click')
    await nextTick()
    expect(toggles()[0].attributes('aria-pressed')).toBe('true')
    expect(toggles()[1].attributes('aria-pressed')).toBe('false')

    await toggles()[3].trigger('click')
    await nextTick()
    expect(toggles()[3].attributes('aria-pressed')).toBe('true')
    wrapper.unmount()
  })

  it('labels the textarea when no ariaLabel prop is provided', () => {
    const wrapper = mount(Host)
    expect(wrapper.get('textarea.yd-md-input').attributes('aria-label')?.length).toBeGreaterThan(0)
    wrapper.unmount()
  })
})
