/*
 * React chat link safety regression tests.
 * React 会话链接安全回归测试。
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { YdChatPanel } from './chat'
import type { YdChatMessage } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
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

describe('YdChatPanel link safety', () => {
  it('links only safe citations and attachments', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push({ container, root })
    await act(async () =>
      root.render(
        createElement(YdChatPanel, {
          messages: [
            message({
              attachments: [
                { id: 'a1', name: 'safe-file', url: 'https://example.com/file.pdf' },
                { id: 'a2', name: 'bad-file', url: 'javascript:alert(1)' },
              ],
              citations: [
                { title: 'safe-source', url: 'https://example.com/doc' },
                { title: 'bad-source', url: 'javascript:alert(1)' },
                { title: 'plain-source' },
              ],
            }),
          ],
        }),
      ),
    )

    const hrefs = Array.from(container.querySelectorAll('a')).map((anchor) =>
      anchor.getAttribute('href'),
    )
    expect(hrefs).toContain('https://example.com/file.pdf')
    expect(hrefs).toContain('https://example.com/doc')
    expect(hrefs.some((href) => href?.startsWith('javascript:'))).toBe(false)
    expect(container.textContent).toContain('bad-file')
    expect(container.textContent).toContain('bad-source')
    expect(container.textContent).toContain('plain-source')
  })
})