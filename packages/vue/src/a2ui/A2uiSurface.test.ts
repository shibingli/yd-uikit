import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { createA2uiStore } from '@yd-uikit/headless'
import YdA2uiSurface from './YdA2uiSurface.vue'

describe('YdA2uiSurface recursion guard', () => {
  it('degrades a self-referencing component instead of recursing forever', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'cycle',
        components: [{ id: 'root', component: 'Column', children: ['root'] }],
      },
    })
    const wrapper = mount(YdA2uiSurface, {
      props: { store, surfaceId: 'cycle' },
      attachTo: document.body,
    })
    expect(wrapper.text()).toMatch(/cyclic|循环/i)
    wrapper.unmount()
  })
})