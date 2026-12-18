/*
 * Row virtualization regression tests for YdMenuTree.
 * YdMenuTree 行虚拟化回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import type { YdTreeNode } from '../../../types'
import YdMenuTree from './YdMenuTree.vue'

const VIEWPORT_HEIGHT = 320
const MAX_MOUNTED_ROWS = 40
const originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')

function flatNodes(count: number): YdTreeNode[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `node-${index}`,
    label: `Node ${index}`,
  }))
}

function nestedNodes(count: number): YdTreeNode[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `root-${index}`,
    label: `Root ${index}`,
    children: [
      { key: `child-${index}-0`, label: `Child ${index}-0` },
      { key: `child-${index}-1`, label: `Child ${index}-1` },
    ],
  }))
}

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => VIEWPORT_HEIGHT,
  })
})

afterEach(() => {
  if (originalClientHeight) {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  }
})

describe('YdMenuTree virtualization', () => {
  it('mounts a bounded row window for 5,000 nodes', async () => {
    const wrapper = mount(YdMenuTree, {
      props: { nodes: flatNodes(5000) },
      attachTo: document.body,
    })
    await settle()

    const rows = wrapper.findAll('[role="treeitem"]')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS)

    const tree = wrapper.find('[role="tree"]')
    const treeStyle = tree.attributes('style') ?? ''
    expect(treeStyle).toContain('max-height')
    expect(treeStyle).toContain('overflow-y: auto')

    const spacer = wrapper.find('[data-tree-spacer]')
    expect(spacer.exists()).toBe(true)
    expect(spacer.attributes('style') ?? '').toContain('height: 180000px')

    wrapper.unmount()
  })

  it('keeps roving focus and keyboard navigation working across the window', async () => {
    const wrapper = mount(YdMenuTree, {
      props: { nodes: flatNodes(5000) },
      attachTo: document.body,
    })
    await settle()

    expect(wrapper.find('[data-tree-key="node-0"]').attributes('tabindex')).toBe('0')
    const tree = wrapper.find('[role="tree"]')

    await tree.trigger('keydown', { key: 'ArrowDown' })
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('node-1')

    await tree.trigger('keydown', { key: 'ArrowUp' })
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('node-0')

    await tree.trigger('keydown', { key: 'End' })
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('node-4999')
    expect(wrapper.find('[data-tree-key="node-4999"]').attributes('tabindex')).toBe('0')
    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS)

    // Scrolling the focused row out of the window keeps it mounted and focused.
    // 将焦点行滚出窗口后仍需保持挂载与焦点。
    const treeElement = tree.element as HTMLElement
    treeElement.scrollTop = 0
    await tree.trigger('scroll')
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('node-4999')
    expect(wrapper.find('[data-tree-key="node-4999"]').attributes('tabindex')).toBe('0')
    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS)

    await tree.trigger('keydown', { key: 'Home' })
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('node-0')

    await tree.trigger('keydown', { key: ' ' })
    const selectedBySpace = wrapper.emitted('select')?.at(-1)?.[0] as YdTreeNode | undefined
    expect(selectedBySpace?.key).toBe('node-0')

    await tree.trigger('keydown', { key: 'Enter' })
    const selected = wrapper.emitted('select')?.at(-1)?.[0] as YdTreeNode | undefined
    expect(selected?.key).toBe('node-0')

    wrapper.unmount()
  })

  it('keeps ArrowLeft and ArrowRight expansion working on the virtual window', async () => {
    const wrapper = mount(YdMenuTree, {
      props: { nodes: nestedNodes(1000), expandedKeys: [] },
      attachTo: document.body,
    })
    await settle()

    const tree = wrapper.find('[role="tree"]')
    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-expanded')).toBe('false')

    await tree.trigger('keydown', { key: 'ArrowRight' })
    await settle()
    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[data-tree-key="child-0-0"]').exists()).toBe(true)

    await tree.trigger('keydown', { key: 'ArrowRight' })
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('child-0-0')

    await tree.trigger('keydown', { key: 'ArrowLeft' })
    await settle()
    expect(document.activeElement?.getAttribute('data-tree-key')).toBe('root-0')

    await tree.trigger('keydown', { key: 'ArrowLeft' })
    await settle()
    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-expanded')).toBe('false')

    wrapper.unmount()
  })

  it('keeps label and actions slots rendered for virtual rows', async () => {
    const wrapper = mount(YdMenuTree, {
      props: { nodes: flatNodes(5000) },
      slots: {
        label: '<span data-test="row-label">Label</span>',
        actions: '<span data-test="row-actions">Actions</span>',
      },
      attachTo: document.body,
    })
    await settle()

    const firstRow = wrapper.find('[data-tree-key="node-0"]')
    expect(firstRow.find('[data-test="row-label"]').exists()).toBe(true)
    expect(firstRow.find('[data-test="row-actions"]').exists()).toBe(true)

    wrapper.unmount()
  })

  it('refreshes the window when expanding and collapsing rows', async () => {
    const nodes = nestedNodes(1000)
    const wrapper = mount(YdMenuTree, {
      props: { nodes, expandedKeys: [] },
      attachTo: document.body,
    })
    await settle()

    expect(wrapper.find('[data-tree-key="child-0-0"]').exists()).toBe(false)

    await wrapper.find('[data-tree-key="root-0"] .yd-tree-toggle').trigger('click')
    await settle()

    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[data-tree-key="child-0-0"]').exists()).toBe(true)
    expect(wrapper.emitted('expand')?.at(-1)?.[0]).toContain('root-0')
    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS)

    await wrapper.find('[data-tree-key="root-0"] .yd-tree-toggle').trigger('click')
    await settle()

    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-tree-key="child-0-0"]').exists()).toBe(false)

    wrapper.unmount()
  })

  it('keeps filtering working without losing the visible window bounds', async () => {
    const wrapper = mount(YdMenuTree, {
      props: { nodes: flatNodes(5000), searchable: true },
      attachTo: document.body,
    })
    await settle()

    await wrapper.find('input').setValue('Node 4321')
    await settle()

    const rows = wrapper.findAll('[role="treeitem"]')
    expect(rows.length).toBe(1)
    expect(rows[0].attributes('data-tree-key')).toBe('node-4321')

    await wrapper.find('input').setValue('')
    await settle()
    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS)

    wrapper.unmount()
  })

  it('keeps cascading checks and mixed states working with virtualization', async () => {
    const nodes = nestedNodes(500)
    const wrapper = mount(YdMenuTree, {
      props: {
        nodes,
        checkable: true,
        expandedKeys: nodes.map((node) => node.key),
      },
      attachTo: document.body,
    })
    await settle()

    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThanOrEqual(MAX_MOUNTED_ROWS)

    await wrapper.find('[data-tree-key="root-0"] input[type="checkbox"]').setValue(true)
    await nextTick()

    const checkedKeys = wrapper.emitted('check')?.at(-1)?.[0] as string[] | undefined
    expect(checkedKeys).toContain('root-0')
    expect(checkedKeys).toContain('child-0-0')
    expect(checkedKeys).toContain('child-0-1')
    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-checked')).toBe('true')

    await wrapper.find('[data-tree-key="child-0-0"] input[type="checkbox"]').setValue(false)
    await nextTick()

    expect(wrapper.find('[data-tree-key="root-0"]').attributes('aria-checked')).toBe('mixed')

    wrapper.unmount()
  })

  it('keeps small trees in normal flow without a scroll viewport', async () => {
    const wrapper = mount(YdMenuTree, {
      props: {
        nodes: [
          { key: 'root', label: 'Root', children: [{ key: 'a', label: 'A' }] },
          { key: 'b', label: 'B' },
        ],
        expandedKeys: ['root'],
        selectable: true,
      },
    })
    await settle()

    const treeStyle = wrapper.find('[role="tree"]').attributes('style') ?? ''
    expect(treeStyle).not.toContain('max-height')
    expect(treeStyle).not.toContain('overflow')

    expect(wrapper.findAll('[role="treeitem"]').length).toBe(3)
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-level')).toBe('1')
    expect(wrapper.find('[data-tree-key="root"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[data-tree-key="a"]').attributes('aria-level')).toBe('2')
    expect(wrapper.find('[data-tree-spacer]').attributes('style')).toBeUndefined()

    wrapper.unmount()
  })
})
