/*
 * Mermaid data-attribute safety tests: malformed percent sequences and lone surrogates
 * must degrade readably instead of aborting the whole Markdown render.
 * Mermaid data 属性安全测试：非法百分号序列与孤立代理项必须可读降级，
 * 而不是中断整段 Markdown 渲染。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { enhanceMarkdownActions, safeDecode, safeEncode } from './markdownActions'

const labels = {
  copyCode: '复制代码',
  copyDiagram: '复制图表源码',
  exportDiagram: '导出 SVG',
  copied: '已复制',
  exportFailed: '导出失败',
}

afterEach(() => {
  document.body.innerHTML = ''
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
