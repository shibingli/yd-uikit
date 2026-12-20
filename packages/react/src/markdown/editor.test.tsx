/*
 * React Markdown editor tests: controlled state, toolbar actions, shortcuts, modes and a11y.
 * React Markdown 编辑器测试：受控状态、工具栏操作、快捷键、模式与可访问性。
 */
import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdProvider } from '../provider'
import {
  YdMarkdownEditor,
  type YdMarkdownEditorHandle,
  type YdMarkdownEditorMode,
  type YdMarkdownEditorProps,
} from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => {
    root.render(
      createElement(YdProvider, {
        persist: false,
        withToasts: false,
        locale: 'zh-CN',
        children: element,
      }),
    )
  })
  return container
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()
    if (!entry) continue
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  document.documentElement.style.overflow = ''
})

function editorRoot(container: HTMLElement): HTMLElement {
  const element = container.querySelector<HTMLElement>('.yd-md-editor')
  if (!element) throw new Error('editor root not found | 未找到编辑器根节点')
  return element
}

function editorTextarea(container: HTMLElement): HTMLTextAreaElement {
  const element = container.querySelector<HTMLTextAreaElement>('textarea.yd-md-input')
  if (!element) throw new Error('editor textarea not found | 未找到编辑器文本框')
  return element
}

function toolbarButton(container: HTMLElement, label: string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.yd-md-toolbar button'))
  const button = buttons.find((item) => item.getAttribute('aria-label') === label)
  if (!button) throw new Error(`toolbar button not found: ${label} | 未找到工具栏按钮：${label}`)
  return button
}

// Position-based helper keeps history tests independent of translated labels.
// 基于位置的辅助函数使历史测试不依赖翻译后的标签。
function toolbarButtonAt(container: HTMLElement, index: number): HTMLButtonElement {
  const button = container.querySelectorAll<HTMLButtonElement>('.yd-md-toolbar button')[index]
  if (!button) throw new Error(`toolbar button missing at ${index} | 工具栏按钮缺失：${index}`)
  return button
}

/** Writes through the native setter so React's value tracker sees the edit. */
function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
}

async function typeInto(container: HTMLElement, value: string): Promise<void> {
  const textarea = editorTextarea(container)
  await act(async () => {
    setNativeValue(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(element: Element): Promise<void> {
  await act(async () => {
    ;(element as HTMLElement).click()
  })
}

async function pressKey(element: Element, init: KeyboardEventInit): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  await act(async () => {
    element.dispatchEvent(event)
  })
  return event
}

async function flushFrame(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 16))
  })
}

describe('public exports', () => {
  it('exports the editor component and its types from the markdown entry', () => {
    const mode: YdMarkdownEditorMode = 'split'
    const props: YdMarkdownEditorProps = { defaultValue: '', mode, showCount: false }
    const handle: YdMarkdownEditorHandle = { focus: () => undefined }
    expect(YdMarkdownEditor).toBeTruthy()
    expect(props.mode).toBe('split')
    handle.focus()
  })
})

describe('value ownership', () => {
  it('keeps uncontrolled text in internal state and reports characters', async () => {
    const onChange = vi.fn()
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: 'hello', onChange }),
    )
    const textarea = editorTextarea(container)
    expect(textarea.value).toBe('hello')
    await typeInto(container, 'hello world')
    expect(textarea.value).toBe('hello world')
    expect(onChange).toHaveBeenLastCalledWith('hello world')
    expect(container.querySelector('.yd-md-footer')?.textContent).toContain('11 字符')
  })

  it('follows a controlled value through onChange', async () => {
    const changes: string[] = []
    function Host(): ReactElement {
      const [value, setValue] = useState('start')
      return createElement(YdMarkdownEditor, {
        value,
        onChange: (next: string) => {
          changes.push(next)
          setValue(next)
        },
        showCount: false,
      })
    }
    const container = await mount(createElement(Host))
    const textarea = editorTextarea(container)
    expect(textarea.value).toBe('start')
    await typeInto(container, 'start!')
    expect(changes).toEqual(['start!'])
    expect(textarea.value).toBe('start!')
  })
})

describe('toolbar actions', () => {
  it('wraps the selection and restores it after insertion', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
    )
    const textarea = editorTextarea(container)
    textarea.focus()
    textarea.setSelectionRange(0, 0)
    await click(toolbarButton(container, '加粗'))
    expect(textarea.value).toBe('**文本**')
    await flushFrame()
    expect(textarea.selectionStart).toBe(2)
    expect(textarea.selectionEnd).toBe(4)
  })

  it('wraps selected text instead of the placeholder', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: 'hello', showCount: false }),
    )
    const textarea = editorTextarea(container)
    textarea.focus()
    textarea.setSelectionRange(0, 5)
    await click(toolbarButton(container, '斜体'))
    expect(textarea.value).toBe('*hello*')
  })

  it('prefixes heading lines', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: 'line', showCount: false }),
    )
    const textarea = editorTextarea(container)
    textarea.focus()
    textarea.setSelectionRange(0, 4)
    await click(toolbarButton(container, '标题'))
    expect(textarea.value).toBe('# line')
  })

  it('undoes and redoes toolbar edits', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
    )
    const undoButton = toolbarButton(container, '撤销')
    const redoButton = toolbarButton(container, '重做')
    expect(undoButton.disabled).toBe(true)
    expect(redoButton.disabled).toBe(true)
    const textarea = editorTextarea(container)
    textarea.focus()
    await click(toolbarButton(container, '加粗'))
    expect(textarea.value).toBe('**文本**')
    expect(undoButton.disabled).toBe(false)
    await click(undoButton)
    expect(textarea.value).toBe('')
    expect(redoButton.disabled).toBe(false)
    await click(redoButton)
    expect(textarea.value).toBe('**文本**')
  })

  it('inserts localized placeholders for code, links and images without a selection', async () => {
    const cases: Array<[string, string]> = [
      ['行内代码', '`代码`'],
      ['链接', '[链接](https://)'],
      ['图片', '![图片](https://)'],
    ]
    for (const [label, expected] of cases) {
      const container = await mount(
        createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
      )
      const textarea = editorTextarea(container)
      textarea.focus()
      textarea.setSelectionRange(0, 0)
      await click(toolbarButton(container, label))
      expect(textarea.value).toBe(expected)
    }
  })
})

describe('keyboard shortcuts', () => {
  it('handles Ctrl/Cmd+B, I, K and submits on Ctrl+Enter', async () => {
    const onSubmit = vi.fn()
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', onSubmit, showCount: false }),
    )
    const textarea = editorTextarea(container)
    textarea.focus()
    textarea.setSelectionRange(0, 0)

    const bold = await pressKey(textarea, { key: 'b', ctrlKey: true })
    expect(bold.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('**文本**')
    await flushFrame()

    await click(toolbarButton(container, '撤销'))
    expect(textarea.value).toBe('')
    await pressKey(textarea, { key: 'i', metaKey: true })
    expect(textarea.value).toBe('*文本*')
    await flushFrame()

    await pressKey(textarea, { key: 'k', ctrlKey: true })
    expect(textarea.value).toBe('*[文本](https://)*')

    await pressKey(textarea, { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenLastCalledWith('*[文本](https://)*')
  })

  it('indents on Tab until Escape releases the editor', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
    )
    const textarea = editorTextarea(container)
    textarea.focus()
    textarea.setSelectionRange(0, 0)

    const first = await pressKey(textarea, { key: 'Tab' })
    expect(first.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('  ')

    const escape = await pressKey(textarea, { key: 'Escape' })
    expect(escape.defaultPrevented).toBe(false)

    const second = await pressKey(textarea, { key: 'Tab' })
    expect(second.defaultPrevented).toBe(false)
    expect(textarea.value).toBe('  ')
  })

  it('undoes with Ctrl+Z and redoes with Ctrl+Shift+Z / Ctrl+Y', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
    )
    const textarea = editorTextarea(container)
    await typeInto(container, 'hi')
    textarea.focus()
    textarea.setSelectionRange(0, 2)

    await click(toolbarButtonAt(container, 0))
    expect(textarea.value).toBe('**hi**')

    const undoEvent = await pressKey(textarea, { key: 'z', ctrlKey: true })
    expect(undoEvent.defaultPrevented).toBe(true)
    expect(textarea.value).toBe('hi')

    await pressKey(textarea, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(textarea.value).toBe('**hi**')

    await pressKey(textarea, { key: 'z', ctrlKey: true })
    expect(textarea.value).toBe('hi')

    await pressKey(textarea, { key: 'y', ctrlKey: true })
    expect(textarea.value).toBe('**hi**')
  })
})

describe('modes and full screen', () => {
  it('switches between edit, split and preview modes', async () => {
    const onModeChange = vi.fn()
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '# Hi', onModeChange }),
    )
    const root = editorRoot(container)
    const textarea = editorTextarea(container)
    expect(root.dataset.mode).toBe('split')
    expect(textarea.hidden).toBe(false)
    expect(root.querySelector('.yd-md-preview')).not.toBeNull()

    await click(toolbarButton(container, '编辑'))
    expect(root.dataset.mode).toBe('edit')
    expect(root.querySelector('.yd-md-preview')).toBeNull()
    expect(onModeChange).toHaveBeenLastCalledWith('edit')

    await click(toolbarButton(container, '预览'))
    expect(root.dataset.mode).toBe('preview')
    expect(textarea.hidden).toBe(true)
    expect(root.querySelector('.yd-md-preview .yd-markdown')).not.toBeNull()
    expect(onModeChange).toHaveBeenLastCalledWith('preview')

    await click(toolbarButton(container, '分栏'))
    expect(root.dataset.mode).toBe('split')
    expect(textarea.hidden).toBe(false)
  })

  it('exposes aria-pressed on mode and full screen toggles', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: 'x', showCount: false }),
    )
    const toggles = (): HTMLButtonElement[] =>
      Array.from(
        container.querySelectorAll<HTMLButtonElement>('.yd-md-toolbar button[aria-pressed]'),
      )
    expect(editorTextarea(container).getAttribute('aria-label')?.length).toBeGreaterThan(0)
    expect(toggles()).toHaveLength(4)
    // Toggle order: edit, split, preview, full screen. | 切换按钮顺序：编辑、分栏、预览、全屏。
    expect(toggles()[0].getAttribute('aria-pressed')).toBe('false')
    expect(toggles()[1].getAttribute('aria-pressed')).toBe('true')
    expect(toggles()[2].getAttribute('aria-pressed')).toBe('false')
    expect(toggles()[3].getAttribute('aria-pressed')).toBe('false')

    await click(toggles()[0])
    expect(toggles()[0].getAttribute('aria-pressed')).toBe('true')
    expect(toggles()[1].getAttribute('aria-pressed')).toBe('false')

    await click(toggles()[3])
    expect(toggles()[3].getAttribute('aria-pressed')).toBe('true')
  })

  it('toggles full screen and exits on Escape', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: 'x', showCount: false }),
    )
    const root = editorRoot(container)

    await click(toolbarButton(container, '全屏'))
    expect(root.dataset.fullscreen).toBe('true')
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(toolbarButton(container, '退出全屏').getAttribute('aria-label')).toBe('退出全屏')

    // Escape can be handled outside the textarea, for example while the toolbar has focus.
    // 焦点在工具栏时，Escape 同样可以退出全屏。
    await pressKey(root, { key: 'Escape' })
    expect(root.dataset.fullscreen).toBeUndefined()
    expect(document.documentElement.style.overflow).toBe('')
  })
})

describe('read-only and disabled states', () => {
  it('keeps read-only editors inert', async () => {
    const onChange = vi.fn()
    const container = await mount(
      createElement(YdMarkdownEditor, {
        defaultValue: 'fixed',
        readonly: true,
        onChange,
        showCount: false,
      }),
    )
    const textarea = editorTextarea(container)
    expect(textarea.readOnly).toBe(true)
    expect(toolbarButton(container, '加粗').disabled).toBe(true)

    await click(toolbarButton(container, '加粗'))
    await typeInto(container, 'changed')
    await pressKey(textarea, { key: 'b', ctrlKey: true })
    expect(textarea.value).toBe('fixed')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('disables typing and formatting when disabled', async () => {
    const onChange = vi.fn()
    const container = await mount(
      createElement(YdMarkdownEditor, {
        defaultValue: 'fixed',
        disabled: true,
        onChange,
        showCount: false,
      }),
    )
    const textarea = editorTextarea(container)
    expect(textarea.disabled).toBe(true)
    expect(toolbarButton(container, '加粗').disabled).toBe(true)

    await typeInto(container, 'changed')
    expect(textarea.value).toBe('fixed')
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('formula dialog', () => {
  function dialog(): HTMLElement {
    const element = document.querySelector<HTMLElement>('[role="dialog"]')
    if (!element) throw new Error('formula dialog not found | 未找到公式对话框')
    return element
  }

  function applyButton(): HTMLButtonElement {
    const button = Array.from(dialog().querySelectorAll('button')).find(
      (item) => item.textContent === '应用',
    )
    if (!button) throw new Error('apply button not found | 未找到应用按钮')
    return button
  }

  it('inserts an inline formula', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
    )
    await click(toolbarButton(container, '公式'))
    const input = dialog().querySelector<HTMLInputElement>('input.yd-input')
    expect(input).not.toBeNull()
    expect(applyButton().disabled).toBe(true)

    await act(async () => {
      setNativeValue(input as HTMLInputElement, 'E=mc^2')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(applyButton().disabled).toBe(false)
    await click(applyButton())

    expect(editorTextarea(container).value).toBe('$E=mc^2$')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('inserts a block formula when the switch is on', async () => {
    const container = await mount(
      createElement(YdMarkdownEditor, { defaultValue: '', showCount: false }),
    )
    await click(toolbarButton(container, '公式'))
    const input = dialog().querySelector<HTMLInputElement>('input.yd-input')
    const toggle = dialog().querySelector<HTMLInputElement>('input[role="switch"]')
    expect(input).not.toBeNull()
    expect(toggle).not.toBeNull()

    await act(async () => {
      toggle?.click()
    })
    await act(async () => {
      setNativeValue(input as HTMLInputElement, 'a^2+b^2=c^2')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(dialog().querySelector('.yd-markdown')).not.toBeNull()
    await click(applyButton())

    // Block insertion appends a newline, matching the Vue editor. | 块级插入会补一个换行，与 Vue 编辑器一致。
    expect(editorTextarea(container).value).toBe('$$\na^2+b^2=c^2\n$$\n')
  })
})
