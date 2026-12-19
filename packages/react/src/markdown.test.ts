/*
 * React Markdown safety tests: SSR/hydration consistency, XSS escaping and Mermaid degradation.
 * React Markdown 安全测试：SSR/hydration 一致性、XSS 转义与 Mermaid 降级。
 */
import { act, createElement } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareInlineStyleHtml } from '@yd-uikit/headless'
import { YdMarkdownRenderer } from './markdown'
import { renderMarkdown, renderMarkdownPlaceholder, renderMermaidBlocks } from './markdown/renderer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/*
 * Count CSP style-restoration calls while delegating to the real headless helpers.
 * 在委托真实 headless 辅助函数的同时统计 CSP 样式恢复调用次数。
 */
const styleCalls = vi.hoisted(() => ({
  prepare: 0,
  restore: 0,
  adopt: 0,
  release: 0,
  restoredCounts: [] as number[],
  adoptedCounts: [] as number[],
  adoptedCss: [] as string[],
}))

vi.mock('@yd-uikit/headless', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@yd-uikit/headless')>()
  return {
    ...actual,
    prepareInlineStyleHtml: (html: string): { html: string; css: string } => {
      styleCalls.prepare += 1
      return actual.prepareInlineStyleHtml(html)
    },
    restoreInlineStyles: (root: ParentNode): number => {
      const count = actual.restoreInlineStyles(root)
      styleCalls.restore += 1
      styleCalls.restoredCounts.push(count)
      return count
    },
    adoptInlineStyleElements: (root: ParentNode, cssText?: string): number => {
      const count = actual.adoptInlineStyleElements(root, cssText)
      styleCalls.adopt += 1
      styleCalls.adoptedCounts.push(count)
      styleCalls.adoptedCss.push(cssText ?? '')
      return count
    },
    releaseInlineStyleElements: (root: ParentNode): void => {
      styleCalls.release += 1
      actual.releaseInlineStyleElements(root)
    },
  }
})

// Force the diagram renderer down its failure path, except for the CSP fixture.
// 强制图表渲染走失败分支，CSP 夹具除外。
vi.mock('mermaid', () => ({
  default: {
    initialize: () => undefined,
    render: async (_id: string, code: string) => {
      if (code.includes('inline-style')) {
        return {
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><style>.yd-test{fill:red}</style><rect class="yd-test" style="width: 12px; height: 8px"></rect></svg>',
        }
      }
      throw new Error('invalid diagram | 图表无效')
    },
  },
}))

const roots: Array<{ container: HTMLDivElement; root: Root }> = []

beforeEach(() => {
  styleCalls.prepare = 0
  styleCalls.restore = 0
  styleCalls.adopt = 0
  styleCalls.release = 0
  styleCalls.restoredCounts.length = 0
  styleCalls.adoptedCounts.length = 0
  styleCalls.adoptedCss.length = 0
})

function captureConsole(): string[] {
  const messages: string[] = []
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    messages.push(args.map((arg) => String(arg)).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    messages.push(args.map((arg) => String(arg)).join(' '))
  })
  return messages
}

afterEach(async () => {
  while (roots.length > 0) {
    const entry = roots.pop()
    if (!entry) continue
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  delete document.documentElement.dataset.theme
})

describe('YdMarkdownRenderer SSR and hydration', () => {
  it('escapes raw HTML in the shared placeholder', () => {
    const html = renderMarkdownPlaceholder('<img src=x onerror=alert(1)>')
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('<img')
  })

  it('renders the same safe fallback on the server as the first client render', () => {
    const source = '# 标题\n\n**粗体**\n\n<script>alert(1)</script>'
    const ssrHtml = renderToString(createElement(YdMarkdownRenderer, { source }))
    expect(ssrHtml).toContain(renderMarkdownPlaceholder(source))
    expect(ssrHtml).toContain('<pre class="hljs"><code>')
    expect(ssrHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(ssrHtml).not.toContain('<script>')
    expect(ssrHtml).not.toContain('<h1')
  })

  it('hydrates without warnings and then switches to sanitised HTML', async () => {
    const source = '# 标题\n\n**粗体**'
    const ssrHtml = renderToString(createElement(YdMarkdownRenderer, { source }))
    const container = document.createElement('div')
    container.innerHTML = ssrHtml
    document.body.appendChild(container)
    const messages = captureConsole()
    await act(async () => {
      const root = hydrateRoot(container, createElement(YdMarkdownRenderer, { source }))
      roots.push({ container, root })
    })
    expect(messages.filter((message) => /hydrat/i.test(message))).toEqual([])
    expect(container.querySelector('h1')?.textContent).toBe('标题')
    expect(container.querySelector('strong')?.textContent).toBe('粗体')
    expect(container.querySelector('pre.hljs')).toBeNull()
  })

  it('never emits executable markup after sanitisation', async () => {
    const source = '<img src=x onerror=alert(1)> [link](javascript:alert(1))'
    const ssrHtml = renderToString(createElement(YdMarkdownRenderer, { source }))
    const container = document.createElement('div')
    container.innerHTML = ssrHtml
    document.body.appendChild(container)
    await act(async () => {
      const root = hydrateRoot(container, createElement(YdMarkdownRenderer, { source }))
      roots.push({ container, root })
    })
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[onerror]')).toBeNull()
    expect(container.querySelector('a[href^="javascript"]')).toBeNull()
  })
})

describe('CSP style restoration', () => {
  it('prepares Markdown HTML without inline style attributes or text changes', () => {
    const prepared = prepareInlineStyleHtml(renderMarkdown('公式 $x^2$'))
    expect(prepared.html).not.toMatch(/\sstyle=/)
    expect(prepared.html).not.toContain('<style')
    expect(prepared.html).toContain('data-yd-style=')
    expect(prepared.html).toContain('公式')
    expect(prepared.html).toContain('x')
  })

  it('extracts style blocks while preserving text content', () => {
    const prepared = prepareInlineStyleHtml(
      '<p style="height:1em">文本 <span class="x">x</span></p><style>.x{color:red}</style>',
    )
    expect(prepared.html).not.toMatch(/\sstyle=/)
    expect(prepared.html).not.toContain('<style')
    expect(prepared.html).toContain('data-yd-style=')
    expect(prepared.html).toContain('文本')
    expect(prepared.html).toContain('x')
    expect(prepared.css).toContain('color')
    expect(prepared.css).toContain('red')
  })

  it('restores KaTeX inline styles on the first client mount', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ container, root })
    await act(async () => {
      root.render(createElement(YdMarkdownRenderer, { source: '公式 $x^2$' }))
    })

    expect(container.querySelector('.katex')).not.toBeNull()
    // Restoration reads prepared data attributes, so CSSOM values prove it ran.
    // 恢复逻辑读取准备后的 data 属性，因此 CSSOM 数值可证明其执行。
    expect(container.querySelector<HTMLElement>('.katex .strut')?.style.height).not.toBe('')
    expect(styleCalls.prepare).toBeGreaterThan(0)
    expect(styleCalls.restore).toBeGreaterThan(0)
    expect(Math.max(...styleCalls.restoredCounts)).toBeGreaterThan(0)
  })

  it('restores KaTeX styles again after source updates', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ container, root })
    await act(async () => {
      root.render(createElement(YdMarkdownRenderer, { source: '初始 $x$' }))
    })
    await vi.waitFor(() => {
      expect(container.textContent).toContain('初始')
    })
    const callsBefore = styleCalls.restore

    await act(async () => {
      root.render(createElement(YdMarkdownRenderer, { source: '更新 $y^2$' }))
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    await vi.waitFor(() => {
      expect(container.textContent).toContain('更新')
    })

    expect(styleCalls.restore).toBeGreaterThan(callsBefore)
    expect(container.querySelector<HTMLElement>('.katex .strut')?.style.height).not.toBe('')
  })

  it('adopts Mermaid styles after rendering and theme changes, then releases on unmount', async () => {
    const source = '```mermaid\ngraph TD; A["inline-style"] --> B\n```'
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ container, root })
    await act(async () => {
      root.render(createElement(YdMarkdownRenderer, { source }))
    })
    await vi.waitFor(() => {
      expect(
        container.querySelector('.yd-mermaid[data-processed="true"] svg rect.yd-test'),
      ).not.toBeNull()
    })

    const rect = container.querySelector<SVGRectElement>('.yd-mermaid svg rect.yd-test')
    expect(rect?.style.width).toBe('12px')
    expect(styleCalls.prepare).toBeGreaterThan(0)
    expect(styleCalls.adopt).toBeGreaterThan(0)
    expect(styleCalls.adoptedCss.some((css) => css.includes('.yd-test'))).toBe(true)
    // prepareInlineStyleHtml removes <style> blocks before insertion, so jsdom never sees them.
    // prepareInlineStyleHtml 会在插入前移除 <style> 块，jsdom 因此不会看到它们。
    expect(container.querySelector('.yd-mermaid svg style')).toBeNull()

    const adoptsBefore = styleCalls.adopt
    document.documentElement.dataset.theme = 'dark'
    await vi.waitFor(() => {
      expect(container.querySelector('.yd-mermaid svg rect.yd-test')).not.toBeNull()
      expect(styleCalls.adopt).toBeGreaterThan(adoptsBefore)
    })

    await act(async () => {
      root.unmount()
    })
    roots.pop()
    container.remove()
    expect(styleCalls.release).toBeGreaterThan(0)
  })
})

describe('Mermaid encoding safety', () => {
  it('keeps rendering when Mermaid source contains a lone surrogate', () => {
    const broken = String.fromCharCode(0xd800)
    const source = `\`\`\`mermaid\ngraph TD; A["${broken}"] --> B\n\`\`\``
    expect(() => renderMarkdown(source)).not.toThrow()
    const container = document.createElement('div')
    container.innerHTML = renderMarkdown(source)
    const node = container.querySelector<HTMLElement>('.yd-mermaid')
    expect(node).not.toBeNull()
    expect(node?.dataset.mermaid).toContain('%EF%BF%BD')
  })

  it('degrades a failed diagram to a code block without aborting the document', async () => {
    const source = '# 标题\n\n```mermaid\ngraph TD; A-->B\n```\n\n结尾'
    const container = document.createElement('div')
    container.innerHTML = renderMarkdown(source)
    expect(container.querySelector('h1')?.textContent).toBe('标题')
    await renderMermaidBlocks(container)
    const node = container.querySelector<HTMLElement>('.yd-mermaid')
    expect(node?.dataset.processed).toBe('error')
    expect(node?.querySelector('pre.hljs code')?.textContent?.trim()).toBe('graph TD; A-->B')
    expect(container.textContent).toContain('结尾')
  })

  it('survives a malformed percent sequence in the data attribute', async () => {
    const container = document.createElement('div')
    container.innerHTML = '<div class="yd-mermaid" data-mermaid="100%"></div>'
    await expect(renderMermaidBlocks(container)).resolves.toBeUndefined()
    const node = container.querySelector<HTMLElement>('.yd-mermaid')
    expect(node?.dataset.processed).toBe('error')
    expect(node?.textContent).toBe('100%')
  })
})
