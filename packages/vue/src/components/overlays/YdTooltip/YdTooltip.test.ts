/*
 * Vue tooltip teleport target regression.
 * Vue 提示浮层传送目标回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { h, nextTick } from 'vue'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdTooltip from './YdTooltip.vue'

const layers: HTMLElement[] = []

afterEach(() => {
  while (layers.length > 0) layers.pop()?.remove()
  document.body.innerHTML = ''
})

async function flush(): Promise<void> {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 10))
  await nextTick()
}

describe('YdTooltip teleport target', () => {
  it('renders the tooltip inside the configured teleport layer', async () => {
    const layer = document.createElement('div')
    layer.id = 'layer'
    document.body.appendChild(layer)
    layers.push(layer)

    const wrapper = mount(YdConfigProvider, {
      props: { persist: false, withToasts: false, teleportTo: '#layer' },
      slots: {
        default: () =>
          h(
            YdTooltip,
            { content: 'Hint', showDelay: 0 },
            { default: () => h('button', { type: 'button' }, 'Trigger') },
          ),
      },
    })

    await wrapper.find('span').trigger('focusin')
    await flush()

    const tooltip = layer.querySelector('[role="tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.textContent).toBe('Hint')
    // The hardcoded body fallback must not be used when a target is configured. | 配置了目标时不得回退到硬编码的 body。
    expect(document.body.querySelector(':scope > [role="tooltip"]')).toBeNull()

    wrapper.unmount()
  })
})