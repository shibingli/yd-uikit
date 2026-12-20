/*
 * React Markdown renderer tests: cache bounds, streaming throttle, sanitisation and markup parity.
 * React Markdown 渲染器测试：缓存上限、流式节流、净化与标记一致性。
 */
import DOMPurify from 'dompurify'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enhanceMarkdownActions } from '@yd-uikit/headless'
import {
  clearMarkdownCache,
  createMarkdownRenderThrottle,
  getMarkdownCacheStats,
  renderMarkdown,
} from './renderer'
import { YdMarkdownRenderer } from './rendererComponent'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  clearMarkdownCache()
})

describe('sanitisation contract', () => {
  it('escapes raw HTML and neutralises javascript: links', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script><img src=x onerror=alert(1)> [x](javascript:alert(1))',
    )
    const container = document.createElement('div')
    container.innerHTML = html
    // Escaped source text stays readable, but no executable node or attribute survives.
    // 转义后的源码文本仍可读，但不会留下可执行节点或属性。
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[onerror]')).toBeNull()
    expect(container.querySelector('a[href^="javascript"]')).toBeNull()
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('href="javascript:')
  })

  it('opens external links safely while in-page anchors stay local', () => {
    const container = document.createElement('div')
    container.innerHTML = renderMarkdown('[out](https://example.com) [in](#section)')
    const links = Array.from(container.querySelectorAll('a'))
    expect(links).toHaveLength(2)
    expect(links[0].getAttribute('target')).toBe('_blank')
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer')
    expect(links[1].hasAttribute('target')).toBe(false)
    expect(links[1].hasAttribute('rel')).toBe(false)
  })

  it('renders KaTeX without trusting dangerous commands', () => {
    const html = renderMarkdown('$\\href{javascript:alert(1)}{x}$')
    expect(html).not.toContain('href="javascript:')
    expect(html).not.toContain('<script')
  })
})

describe('render cache bounds', () => {
  it('keeps the cache bounded after 200 distinct oversized sources', () => {
    const chunk = 'x'.repeat(200 * 1024)
    for (let index = 0; index < 200; index += 1) {
      renderMarkdown(`${chunk}${index}`)
    }
    expect(getMarkdownCacheStats()).toEqual({ entries: 0, characters: 0 })
  }, 60000)

  it('evicts oldest entries when the total character budget is exceeded', () => {
    const body = 'a'.repeat(8 * 1024)
    for (let index = 0; index < 200; index += 1) {
      renderMarkdown(`${body}-${index}`)
    }
    const stats = getMarkdownCacheStats()
    expect(stats.entries).toBeGreaterThan(0)
    expect(stats.entries).toBeLessThan(200)
    expect(stats.characters).toBeLessThanOrEqual(512 * 1024)
  })

  it('reuses cached sanitised HTML for a repeated small source', () => {
    const sanitize = vi.spyOn(DOMPurify, 'sanitize')
    const source = '# cached message'
    const first = renderMarkdown(source)
    expect(renderMarkdown(source)).toBe(first)
    expect(sanitize).toHaveBeenCalledTimes(1)
  })

  it('skips caching for partial, disabled and oversized renders', () => {
    renderMarkdown('# partial one', { partial: true })
    renderMarkdown('# partial two', { cache: false })
    renderMarkdown(`${'y'.repeat(200 * 1024)} oversized one`)
    expect(getMarkdownCacheStats()).toEqual({ entries: 0, characters: 0 })
  })
})

describe('streaming render throttle', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('coalesces rapid source changes and ignores unchanged values', () => {
    vi.useFakeTimers()
    const applied: string[] = []
    const throttle = createMarkdownRenderThrottle('start', (value) => applied.push(value))

    for (let index = 0; index < 5; index += 1) {
      vi.advanceTimersByTime(10)
      throttle.push(`chunk-${index}`)
    }
    expect(applied).toEqual(['chunk-0'])

    vi.advanceTimersByTime(200)
    expect(applied).toEqual(['chunk-0', 'chunk-4'])

    throttle.push('chunk-4')
    vi.advanceTimersByTime(200)
    expect(applied).toEqual(['chunk-0', 'chunk-4'])
    throttle.cancel()
  })

  it('coalesces rapid streaming updates into fewer component renders', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root: Root = createRoot(container)
    try {
      await act(async () => {
        root.render(createElement(YdMarkdownRenderer, { source: 'start' }))
      })
      const sanitize = vi.spyOn(DOMPurify, 'sanitize')
      vi.useFakeTimers()

      for (let index = 0; index < 6; index += 1) {
        await act(async () => {
          root.render(createElement(YdMarkdownRenderer, { source: `stream chunk ${index}` }))
        })
        vi.advanceTimersByTime(10)
      }
      await act(async () => {
        vi.advanceTimersByTime(200)
      })

      expect(container.textContent).toContain('stream chunk 5')
      expect(sanitize.mock.calls.length).toBeLessThan(6)
      expect(sanitize.mock.calls.length).toBeLessThanOrEqual(3)
    } finally {
      vi.useRealTimers()
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })
})

describe('shared Markdown markup', () => {
  it('emits the code-block, copy and table structure shared with Vue', () => {
    const container = document.createElement('div')
    container.innerHTML = renderMarkdown(
      '```ts\nconst value = 1\n```\n\n| A | B |\n| - | - |\n| 1 | 2 |',
    )
    expect(container.querySelector('pre.hljs > code.language-ts')).not.toBeNull()
    expect(container.querySelector('table th')?.textContent).toBe('A')

    enhanceMarkdownActions(container, {
      copyCode: 'copy',
      copyDiagram: 'copy diagram',
      exportDiagram: 'export',
      copied: 'copied',
      exportFailed: 'failed',
    })
    expect(container.querySelector('pre.hljs > button.yd-md-copy')).not.toBeNull()
  })
})
