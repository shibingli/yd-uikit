import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick, reactive } from 'vue'
import type { YdTreeNode } from '../../../types'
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

  it('keeps cached check states correct through filtering and data replacement', async () => {
    const wrapper = mount(YdMenuTree, {
      props: {
        nodes,
        checkable: true,
        searchable: true,
        expandedKeys: ['root'],
      },
    })
    await nextTick()

    await wrapper.find('[data-tree-key="root"] input[type="checkbox"]').setValue(true)
    await nextTick()
    expect(wrapper.emitted('check')?.at(-1)?.[0]).toEqual(
      expect.arrayContaining(['root', 'a', 'b']),
    )

    await wrapper.find('input').setValue('B')
    await nextTick()
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-tree-key="b"]').attributes('aria-checked')).toBe('true')

    await wrapper.find('[data-tree-key="b"] input[type="checkbox"]').setValue(false)
    await nextTick()
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('mixed')

    await wrapper.find('input').setValue('')
    await nextTick()
    expect(wrapper.find('[data-tree-key="a"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-tree-key="b"]').attributes('aria-checked')).toBe('false')
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('mixed')

    await wrapper.setProps({
      nodes: [
        {
          key: 'root',
          label: 'Root renamed',
          children: [
            { key: 'a', label: 'A renamed' },
            { key: 'b', label: 'B renamed' },
          ],
        },
      ],
    })
    await nextTick()
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('mixed')
    expect(wrapper.find('[data-tree-key="a"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-tree-key="b"]').attributes('aria-checked')).toBe('false')

    wrapper.unmount()
  })

  it('rebuilds check counters when nested children mutate in place', async () => {
    const liveNodes = reactive<YdTreeNode[]>([
      {
        key: 'root',
        label: 'Root',
        children: [{ key: 'a', label: 'A' }],
      },
    ])
    const wrapper = mount(YdMenuTree, {
      props: {
        nodes: liveNodes,
        checkable: true,
        expandedKeys: ['root'],
        checkedKeys: ['a'],
      },
    })
    await nextTick()
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('true')

    liveNodes[0]?.children?.push({ key: 'b', label: 'B' })
    await nextTick()
    expect(wrapper.find('[data-tree-key="b"]').exists()).toBe(true)
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-checked')).toBe('mixed')
    expect(wrapper.find('[data-tree-key="b"]').attributes('aria-checked')).toBe('false')

    wrapper.unmount()
  })
})