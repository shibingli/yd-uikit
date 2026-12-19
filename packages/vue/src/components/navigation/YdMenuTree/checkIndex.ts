/*
 * Incremental cascade-check index for YdMenuTree.
 * YdMenuTree 的级联勾选增量索引。
 *
 * The index stores the tree in preorder with a contiguous subtree range per node,
 * one subtree size and one checked-node counter per key. Toggling a node touches
 * only its subtree and the ancestor chain instead of rescanning every descendant.
 * 索引以先序遍历保存树，并为每个节点记录连续子树区间、子树大小与已勾选计数。
 * 切换节点时只更新其子树与祖先链，不再逐层重扫所有后代。
 */
import type { YdTreeNode } from '../../../types'

export type TreeCheckState = 'checked' | 'indeterminate' | 'unchecked'

export interface TreeCheckIndex {
  /** Number of nodes in the index. | 索引中的节点数量。 */
  readonly size: number
  /** Nodes visited by the most recent toggle, used as a performance probe. | 最近一次切换访问的节点数，用于性能探测。 */
  readonly lastOperationCost: number
  /** Resolves the tri-state value for a key in O(1). | 以 O(1) 解析键的三态值。 */
  state(key: string): TreeCheckState
  /** Snapshot of the checked key set in insertion order. | 按插入顺序返回已勾选键快照。 */
  keys(): string[]
  /** Rebuilds counters from an authoritative key list in O(n). | 以权威键列表在 O(n) 内重建计数。 */
  rebuild(keys: readonly string[]): void
  /** Applies a cascade toggle and returns the new key list. | 应用级联切换并返回新键列表。 */
  toggle(key: string, checked: boolean): string[]
}

interface TreeNodeMeta {
  parentKey: string | null
  subtreeSize: number
}

export function createTreeCheckIndex(nodes: readonly YdTreeNode[]): TreeCheckIndex {
  const order: string[] = []
  const indexByKey = new Map<string, number>()
  const metaByKey = new Map<string, TreeNodeMeta>()

  // Iterative preorder keeps very deep trees off the call stack.
  // 使用迭代式先序遍历，避免极深树触发调用栈溢出。
  const stack: Array<{ node: YdTreeNode; parentKey: string | null }> = []
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]
    if (node) stack.push({ node, parentKey: null })
  }
  while (stack.length > 0) {
    const frame = stack.pop()
    if (!frame) break
    const { node, parentKey } = frame
    if (metaByKey.has(node.key)) continue
    indexByKey.set(node.key, order.length)
    order.push(node.key)
    metaByKey.set(node.key, { parentKey, subtreeSize: 1 })
    const children = node.children ?? []
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index]
      if (child) stack.push({ node: child, parentKey: node.key })
    }
  }

  // Subtree sizes accumulate bottom-up because preorder lists children after parents.
  // 先序遍历中子节点位于父节点之后，因此自底向上累加子树大小。
  for (let index = order.length - 1; index >= 0; index -= 1) {
    const key = order[index]
    if (key === undefined) continue
    const meta = metaByKey.get(key)
    if (!meta || meta.parentKey === null) continue
    const parent = metaByKey.get(meta.parentKey)
    if (parent) parent.subtreeSize += meta.subtreeSize
  }

  const checked = new Set<string>()
  const checkedCountByKey = new Map<string, number>()
  let lastOperationCost = 0

  function rebuild(keys: readonly string[]): void {
    checked.clear()
    for (const key of keys) checked.add(key)
    checkedCountByKey.clear()
    for (const key of order) {
      checkedCountByKey.set(key, checked.has(key) ? 1 : 0)
    }
    for (let index = order.length - 1; index >= 0; index -= 1) {
      const key = order[index]
      if (key === undefined) continue
      const meta = metaByKey.get(key)
      if (!meta || meta.parentKey === null) continue
      checkedCountByKey.set(
        meta.parentKey,
        (checkedCountByKey.get(meta.parentKey) ?? 0) + (checkedCountByKey.get(key) ?? 0),
      )
    }
    lastOperationCost = 0
  }

  function state(key: string): TreeCheckState {
    if (checked.has(key)) return 'checked'
    const meta = metaByKey.get(key)
    if (!meta) return 'unchecked'
    const count = checkedCountByKey.get(key) ?? 0
    if (count === 0) return 'unchecked'
    return count === meta.subtreeSize - 1 ? 'checked' : 'indeterminate'
  }

  function keys(): string[] {
    return [...checked]
  }

  function toggle(key: string, nextChecked: boolean): string[] {
    const start = indexByKey.get(key)
    if (start === undefined) {
      if (nextChecked) checked.add(key)
      else checked.delete(key)
      lastOperationCost = 1
      return keys()
    }

    const meta = metaByKey.get(key)
    const size = meta?.subtreeSize ?? 1
    const end = start + size
    const previousCount = checkedCountByKey.get(key) ?? 0

    // The subtree range is contiguous in preorder, so this loop is O(subtree).
    // 子树在先序数组中连续，因此该循环为 O(子树大小)。
    for (let index = start; index < end; index += 1) {
      const current = order[index]
      if (current === undefined) continue
      if (nextChecked) {
        checked.add(current)
        checkedCountByKey.set(current, metaByKey.get(current)?.subtreeSize ?? 1)
      } else {
        checked.delete(current)
        checkedCountByKey.set(current, 0)
      }
    }

    let pendingDelta = nextChecked ? size - previousCount : -previousCount
    let cost = size
    let parentKey = meta?.parentKey ?? null

    // Walk ancestors once, propagating the net change and deriving parent keys.
    // 只遍历一次祖先链，传播净变化并推导父键。
    while (parentKey !== null) {
      cost += 1
      const parentMeta = metaByKey.get(parentKey)
      const parentSize = parentMeta?.subtreeSize ?? 1
      const parentCount = (checkedCountByKey.get(parentKey) ?? 0) + pendingDelta
      checkedCountByKey.set(parentKey, parentCount)
      const parentChecked = checked.has(parentKey)
      const descendantsChecked = parentCount - (parentChecked ? 1 : 0)
      let ownDelta = 0
      if (!parentChecked && descendantsChecked === parentSize - 1) {
        checked.add(parentKey)
        checkedCountByKey.set(parentKey, parentCount + 1)
        ownDelta = 1
      } else if (parentChecked && descendantsChecked !== parentSize - 1) {
        checked.delete(parentKey)
        checkedCountByKey.set(parentKey, parentCount - 1)
        ownDelta = -1
      }
      pendingDelta += ownDelta
      parentKey = parentMeta?.parentKey ?? null
    }

    lastOperationCost = cost
    return keys()
  }

  return {
    get size() {
      return order.length
    },
    get lastOperationCost() {
      return lastOperationCost
    },
    state,
    keys,
    rebuild,
    toggle,
  }
}