import { describe, expect, it } from 'vitest'
import { createVirtualizer } from './virtualizer'

describe('virtualizer', () => {
  it('computes a fixed-size window with overscan', () => {
    const virtualizer = createVirtualizer({ count: 1000, estimateSize: 30, overscan: 2 })
    virtualizer.setViewportSize(300)
    virtualizer.setScrollOffset(300)
    const items = virtualizer.getVirtualItems()
    expect(virtualizer.getTotalSize()).toBe(30000)
    expect(items[0].index).toBe(8)
    expect(items.some((item) => item.index === 10)).toBe(true)
    expect(items.every((item) => item.end - item.start === 30)).toBe(true)
  })

  it('supports measured variable heights and binary search', () => {
    const virtualizer = createVirtualizer({ count: 5, estimateSize: () => 20, overscan: 0 })
    virtualizer.measureItem(0, 50)
    virtualizer.measureItem(1, 30)
    expect(virtualizer.getTotalSize()).toBe(20 + 50 + 30 + 20 + 20)
    expect(virtualizer.getOffsetForIndex(2)).toBe(80)
    virtualizer.setViewportSize(40)
    virtualizer.setScrollOffset(80)
    const items = virtualizer.getVirtualItems()
    expect(items[0].index).toBe(2)
  })

  it('preserves measured sizes when rows are appended', () => {
    const virtualizer = createVirtualizer({ count: 3, estimateSize: () => 20, overscan: 0 })
    virtualizer.measureItem(0, 50)
    expect(virtualizer.getTotalSize()).toBe(90)
    virtualizer.setOptions({ count: 4 })
    expect(virtualizer.getTotalSize()).toBe(110)
    expect(virtualizer.getSizeForIndex(0)).toBe(50)
  })

  it('resets measured sizes when the estimator changes', () => {
    const virtualizer = createVirtualizer({ count: 3, estimateSize: () => 20, overscan: 0 })
    virtualizer.measureItem(0, 50)
    virtualizer.setOptions({ estimateSize: () => 10 })
    expect(virtualizer.getTotalSize()).toBe(30)
    expect(virtualizer.getSizeForIndex(0)).toBe(10)
  })

  it('keeps keyed measurements aligned across a prepend', () => {
    const keys = ['row-0', 'row-1', 'row-2']
    const keyAt = (index: number): string => keys[index] ?? `row-${index}`
    const virtualizer = createVirtualizer({
      count: 3,
      estimateSize: () => 20,
      overscan: 0,
      getKey: keyAt,
    })
    virtualizer.measureItem(0, 50)
    expect(virtualizer.getSizeForIndex(0)).toBe(50)

    // Simulate a prepend: the same measured row moves from index 0 to index 1.
    // 模拟前插：同一已测量行从索引 0 移到索引 1。
    keys.unshift('row-new')
    virtualizer.setOptions({ count: 4, getKey: keyAt })
    expect(virtualizer.getSizeForIndex(0)).toBe(20)
    expect(virtualizer.getSizeForIndex(1)).toBe(50)
    expect(virtualizer.getTotalSize()).toBe(110)
  })

  it('resets measured sizes explicitly', () => {
    const virtualizer = createVirtualizer({ count: 3, estimateSize: () => 20, overscan: 0 })
    virtualizer.measureItem(0, 50)
    expect(virtualizer.getTotalSize()).toBe(90)
    virtualizer.resetMeasurements()
    expect(virtualizer.getSizeForIndex(0)).toBe(20)
    expect(virtualizer.getTotalSize()).toBe(60)
  })

  it('recomputes offsets when paddingStart changes', () => {
    const virtualizer = createVirtualizer({ count: 3, estimateSize: () => 20, overscan: 0 })
    expect(virtualizer.getOffsetForIndex(1)).toBe(20)
    virtualizer.setOptions({ paddingStart: 5 })
    expect(virtualizer.getOffsetForIndex(1)).toBe(25)
    // Scroll offsets share the padded coordinate space and must not add padding twice.
    // 滚动偏移与含内边距的坐标一致，不得重复叠加内边距。
    expect(virtualizer.getScrollOffsetForIndex(1, { align: 'start' })).toBe(25)
    virtualizer.setViewportSize(100)
    expect(virtualizer.getVirtualItems()[0].start).toBe(5)
  })

  it('normalises invalid fixed sizes and counts', () => {
    const virtualizer = createVirtualizer({ count: -3, estimateSize: 0 })
    expect(virtualizer.count).toBe(0)
    expect(virtualizer.getTotalSize()).toBe(0)
    expect(virtualizer.getVirtualItems()).toEqual([])

    virtualizer.setOptions({ count: 5, estimateSize: Number.NaN })
    expect(virtualizer.getSizeForIndex(0)).toBe(1)
    expect(virtualizer.getTotalSize()).toBe(5)
    virtualizer.setOptions({ count: 5, estimateSize: -10 })
    expect(virtualizer.getSizeForIndex(0)).toBe(1)
    expect(virtualizer.getVirtualItems().every((item) => item.start >= 0)).toBe(true)
  })

  it('computes scroll offsets for alignment', () => {
    const virtualizer = createVirtualizer({ count: 100, estimateSize: 20 })
    virtualizer.setViewportSize(100)
    expect(virtualizer.getScrollOffsetForIndex(20, { align: 'start' })).toBe(400)
    expect(virtualizer.getScrollOffsetForIndex(20, { align: 'end' })).toBe(320)
    virtualizer.setScrollOffset(0)
    expect(virtualizer.getScrollOffsetForIndex(2)).toBe(0)
  })

  it('notifies subscribers and can be destroyed', () => {
    const virtualizer = createVirtualizer({ count: 10, estimateSize: 10 })
    let calls = 0
    const unsubscribe = virtualizer.subscribe(() => {
      calls += 1
    })
    virtualizer.setScrollOffset(10)
    expect(calls).toBe(1)
    unsubscribe()
    virtualizer.setScrollOffset(20)
    expect(calls).toBe(1)
  })
})