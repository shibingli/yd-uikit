import { mount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, nextTick, ref, withDirectives } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { vYdStyle } from './ydStyle'
import YdProgress from '../components/primitives/YdProgress/YdProgress.vue'
import YdVirtualList from '../components/data/YdVirtualList/YdVirtualList.vue'

describe('CSP-safe style directive', () => {
  it('applies, updates and removes CSSOM properties', async () => {
    const value = ref<Record<string, string> | undefined>({
      height: '10px',
      transform: 'translateY(2px)',
    })
    const Component = defineComponent({
      setup() {
        return () => withDirectives(h('div', { id: 'target' }), [[vYdStyle, value.value]])
      },
    })
    const wrapper = mount(Component)
    const element = wrapper.find('#target').element as HTMLElement
    expect(element.style.height).toBe('10px')
    expect(element.style.transform).toBe('translateY(2px)')

    value.value = { height: '20px' }
    await nextTick()
    expect(element.style.height).toBe('20px')
    expect(element.style.transform).toBe('')
    wrapper.unmount()
  })

  it('renders no inline style attributes during SSR', async () => {
    const app = createSSRApp({
      render: () =>
        h('div', [
          h(YdProgress, { value: 50 }),
          h(YdVirtualList, { items: [{ id: 1 }, { id: 2 }] }, {
            default: ({ item }: { item: { id: number } }) => h('div', String(item.id)),
          }),
        ]),
    })
    const html = await renderToString(app)
    expect(html).toContain('yd-progress-bar')
    expect(html).not.toMatch(/\sstyle=/)
  })
})