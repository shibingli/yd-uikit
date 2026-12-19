/*
 * Incremental cascade-check index tests, including a deep-chain cost probe.
 * 级联勾选增量索引测试，含深链成本探测。
 */
import { describe, expect, it } from 'vitest'
import type { YdTreeNode } from '../../../types'
import { createTreeCheckIndex, type TreeCheckState } from './checkIndex'

function flatten(nodes: readonly YdTreeNode[]): YdTreeNode[] {
  const result: YdTreeNode[] = []
  const stack = [...nodes]
  while (stack.length > 0) {
    const current = stack.shift()
    if (!current) continue
    result.push(current)
    stack.unshift(...(current.children ?? []))
  }
  return result
}

function findNode(nodes: YdTreeNode[], key: string): YdTreeNode | null {
  const stack = [...nodes]
  while (stack.length > 0) {
    const node = stack.shift()
    if (!node) continue
    if (node.key === key) return node
    stack.unshift(...(node.children ?? []))
  }
  return null
}

function naiveState(node: YdTreeNode, checked: Set<string>): TreeCheckState {
  if (checked.has(node.key)) return 'checked'
  const descendants = flatten(node.children ?? [])
  if (descendants.length === 0) return 'unchecked'
  const checkedCount = descendants.filter((child) => checked.has(child.key)).length
  if (checkedCount === 0) return 'unchecked'
  return checkedCount === descendants.length ? 'checked' : 'indeterminate'
}

function parentOf(nodes: YdTreeNode[], key: string): YdTreeNode | null {
  const stack = [...nodes]
  while (stack.length > 0) {
    const node = stack.shift()
    if (!node) continue
    if ((node.children ?? []).some((child) => child.key === key)) return node
    stack.unshift(...(node.children ?? []))
  }
  return null
}

function naiveToggle(
  nodes: YdTreeNode[],
  keys: readonly string[],
  key: string,
  checked: boolean,
): string[] {
  const node = findNode(nodes, key)
  if (!node) return [...keys]
  const next = new Set(keys)
  const subtree = [node.key, ...flatten(node.children ?? []).map((child) => child.key)]
  for (const entry of subtree) {
    if (checked) next.add(entry)
    else next.delete(entry)
  }
  let parent = parentOf(nodes, key)
  while (parent) {
    const descendants = flatten(parent.children ?? [])
    if (descendants.length > 0 && descendants.every((child) => next.has(child.key))) {
      next.add(parent.key)
    } else {
      next.delete(parent.key)
    }
    parent = parentOf(nodes, parent.key)
  }
  return [...next]
}

const tree: YdTreeNode[] = [
  {
    key: 'root',
    label: 'Root',
    children: [
      {
        key: 'a',
        label: 'A',
        children: [
          { key: 'a1', label: 'A1' },
          { key: 'a2', label: 'A2' },
        ],
      },
      { key: 'b', label: 'B' },
    ],
  },
  { key: 'other', label: 'Other' },
]

function deepChain(count: number): YdTreeNode[] {
  const root: YdTreeNode = { key: 'node-0', label: 'Node 0', children: [] }
  let current = root
  for (let index = 1; index < count; index += 1) {
    const child: YdTreeNode = { key: `node-${index}`, label: `Node ${index}`, children: [] }
    current.children = [child]
    current = child
  }
  return [root]
}

describe('createTreeCheckIndex', () => {
  it('matches a naive cascade implementation across mixed toggles', () => {
    const index = createTreeCheckIndex(tree)
    let keys: string[] = []
    index.rebuild(keys)

    const toggles: Array<[string, boolean]> = [
      ['a', true],
      ['b', true],
      ['a1', false],
      ['a2', true],
      ['a', true],
      ['root', false],
      ['other', true],
      ['b', false],
    ]

    for (const [key, checked] of toggles) {
      const previous = keys
      keys = index.toggle(key, checked)
      const naiveKeys = naiveToggle(tree, previous, key, checked)
      const expected = new Set(naiveKeys)
      expect(new Set(keys)).toEqual(expected)
      const checkedSet = new Set(keys)
      for (const node of [...flatten(tree), ...tree]) {
        expect(index.state(node.key)).toBe(naiveState(node, checkedSet))
      }
    }
  })

  it('matches the naive implementation across 200 pseudo-random toggles', () => {
    const index = createTreeCheckIndex(tree)
    let keys: string[] = []
    index.rebuild(keys)
    const allKeys = [...tree.map((node) => node.key), ...flatten(tree).map((node) => node.key)]
    let seed = 7

    for (let iteration = 0; iteration < 200; iteration += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0
      const key = allKeys[seed % allKeys.length] ?? 'root'
      const checked = (seed >>> 8) % 2 === 0
      const previous = keys
      keys = index.toggle(key, checked)
      const naiveKeys = naiveToggle(tree, previous, key, checked)
      expect(new Set(keys)).toEqual(new Set(naiveKeys))
      const checkedSet = new Set(keys)
      for (const node of [...flatten(tree), ...tree]) {
        expect(index.state(node.key)).toBe(naiveState(node, checkedSet))
      }
    }
  })

  it('rebuilds authoritative keys without losing unknown external keys', () => {
    const index = createTreeCheckIndex(tree)
    index.rebuild(['a1', 'external-key'])
    expect(index.state('a')).toBe('indeterminate')
    expect(index.state('a1')).toBe('checked')
    expect(index.keys()).toContain('external-key')
  })

  it('toggles a 20,000-node chain in linear cost without recursion overflow', () => {
    const nodes = deepChain(20000)
    const index = createTreeCheckIndex(nodes)
    expect(index.size).toBe(20000)
    index.rebuild([])

    const allKeys = index.toggle('node-19999', true)
    expect(allKeys).toHaveLength(20000)
    expect(index.lastOperationCost).toBeLessThanOrEqual(20000)
    expect(index.state('node-0')).toBe('checked')
    expect(index.state('node-19999')).toBe('checked')

    const cleared = index.toggle('node-10000', false)
    expect(cleared).toHaveLength(0)
    expect(index.lastOperationCost).toBeLessThanOrEqual(30000)
    expect(index.state('node-0')).toBe('unchecked')
    expect(index.state('node-9999')).toBe('unchecked')

    const restored = index.toggle('node-0', true)
    expect(restored).toHaveLength(20000)
    expect(index.lastOperationCost).toBe(20000)
    expect(index.state('node-12000')).toBe('checked')
  })
})