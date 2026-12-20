/*
 * Mermaid data-attribute safety tests: malformed percent sequences and lone surrogates
 * must degrade readably instead of aborting the whole Markdown render.
 * Mermaid data 属性安全测试：非法百分号序列与孤立代理项必须可读降级，
 * 而不是中断整段 Markdown 渲染。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enhanceMarkdownActions, safeDecode, safeEncode } from './markdownActions'

const labels = {
  copyCode: '复制代码',
  copyDiagram: '复制图表源码',
  exportDiagram: '导出 SVG',
  copied: '已复制',
  copyFailed: '复制失败',
  exportFailed: '导出失败',
}

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function stubClipboard(writeText: () => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
}

afterEach(() => {
  document.body.innerHTML = ''
  if (originalClipboard) {
    Object.defineProperty(navigator, 'clipboard', originalClipboard)
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
})

describe('safeEncode / safeDecode', () => {
  it('round-trips normal text and percent signs', () => {
    const source = 'graph TD; A["100%"] --> B'
    expect(safeDecode(safeEncode(source))).toBe(source)
  })

  it('replaces lone surrogates instead of throwing URIError', () => {
    const broken = `graph TD\n  A["${String.fromCharCode(0xd800)}"] --> B`
    const encoded = safeEncode(broken)
    expect(encoded).toContain('%EF%BF%BD')
    expect(safeDecode(encoded)).toContain('\ufffd')
    expect(() => safeEncode(String.fromCharCode(0xdc00))).not.toThrow()
  })

  it('keeps malformed percent sequences readable', () => {
    expect(safeDecode('100%')).toBe('100%')
    expect(safeDecode('%E0%A4%A')).toBe('%E0%A4%A')
    expect(safeDecode('')).toBe('')
  })
})

describe('enhanceMarkdownActions Mermaid actions', () => {
  it('survives a data attribute that is not valid percent encoding', () => {
    const container = document.createElement('div')
    container.innerHTML = '<div class="yd-mermaid" data-mermaid="100%"><svg></svg></div>'
    expect(() => enhanceMarkdownActions(container, labels)).not.toThrow()
    const toolbar = container.querySelector('.yd-mermaid-toolbar')
    expect(toolbar).not.toBeNull()
    expect(container.querySelectorAll('.yd-mermaid-action')).toHaveLength(2)
  })

  it('is idempotent across repeated enhancement calls', () => {
    const container = document.createElement('div')
    container.innerHTML = '<div class="yd-mermaid" data-mermaid="graph%20TD"></div>'
    enhanceMarkdownActions(container, labels)
    enhanceMarkdownActions(container, labels)
    expect(container.querySelectorAll('.yd-mermaid-toolbar')).toHaveLength(1)
  })
})

describe('enhanceMarkdownActions copy announcements', () => {
  it('announces successful copies in a polite live region', async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined))
    const container = document.createElement('div')
    container.innerHTML = '<pre><code>const a = 1</code></pre>'
    enhanceMarkdownActions(container, labels)

    const status = container.querySelector('[role="status"]')
    expect(status?.getAttribute('aria-live')).toBe('polite')
    expect(status?.textContent).toBe('')

    container.querySelector<HTMLButtonElement>('.yd-md-copy')?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(status?.textContent).toBe(labels.copied)
  })

  it('fails closed with a copy-failed announcement', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')))
    const container = document.createElement('div')
    container.innerHTML = '<pre><code>const a = 1</code></pre>'
    enhanceMarkdownActions(container, labels)

    const button = container.querySelector<HTMLButtonElement>('.yd-md-copy')
    button?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(container.querySelector('[role="status"]')?.textContent).toBe(labels.copyFailed)
    expect(button?.getAttribute('aria-label')).toBe(labels.copyCode)
  })
})
