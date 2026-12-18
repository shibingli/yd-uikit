import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import YdMenuTree from '../YdMenuTree/YdMenuTree.vue'

const nodes = [
  {
    key: 'root',
    label: 'Root',
    children: [
      { key: 'a', label: 'A' },
      { key: 'b', label: 'B' },
    ],
  },
]

describe('YdMenuTree check state', () => {
  it('derives checked and indeterminate states from descendant keys', async () => {
    const wrapper = mount(YdMenuTree, {
      props: { nodes, checkable: true, expandedKeys: ['root'], checkedKeys: ['a', 'b'] },
    })
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-tree-key="a"]').attributes('aria-checked')).toBe('true')

    await wrapper.setProps({ checkedKeys: ['a'] })
    await nextTick()
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('mixed')
    wrapper.unmount()
  })
})