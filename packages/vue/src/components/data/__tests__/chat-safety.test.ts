import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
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

describe('YdChatPanel link safety', () => {
  it('links only safe citations and attachments', async () => {
    const wrapper = mount(YdChatPanel, {
      props: {
        modelValue: [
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
      },
      attachTo: document.body,
    })
    await nextTick()

    const hrefs = wrapper.findAll('a').map((anchor) => anchor.attributes('href'))
    expect(hrefs).toContain('https://example.com/file.pdf')
    expect(hrefs).toContain('https://example.com/doc')
    expect(hrefs.some((href) => href?.startsWith('javascript:'))).toBe(false)
    expect(wrapper.text()).toContain('bad-file')
    expect(wrapper.text()).toContain('bad-source')
    expect(wrapper.text()).toContain('plain-source')

    wrapper.unmount()
  })
})