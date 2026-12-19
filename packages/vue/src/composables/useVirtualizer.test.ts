import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { useVirtualizer } from './useVirtualizer'

type VirtualizerApi = ReturnType<typeof useVirtualizer>

function fakeElement(height: number): Element {
  return {
    getBoundingClientRect: () => ({ height, width: height, top: 0, left: 0, bottom: height, right: height, x: 0, y: 0, toJSON: () => ({}) }),
  } as unknown as Element
}

function mountProbe(keys: { value: string[] }, count: { value: number }): {
  api: VirtualizerApi
  unmount: () => void
} {
  let api: VirtualizerApi | undefined
  const Probe = defineComponent({
    setup() {
      api = useVirtualizer({
        count: () => count.value,
        estimateSize: () => 20,
        overscan: 0,
        getKey: (index) => keys.value[index] ?? index,
      })
      return () => null
    },
  })
  const wrapper = mount(Probe)
  if (!api) throw new Error('composable did not initialise')
  return { api, unmount: () => wrapper.unmount() }
}

describe('useVirtualizer', () => {
  it('keeps keyed measurements across a prepend and resets explicitly', async () => {
    const keys = ref(['row-0', 'row-1', 'row-2'])
    const count = ref(3)
    const { api, unmount } = mountProbe(keys, count)

    api.measureItem(0, fakeElement(50))
    expect(api.virtualizer.getSizeForIndex(0)).toBe(50)

    // Prepend one row; the measured row shifts to index 1 but keeps its key.
    // 前插一行；已测量行移到索引 1，但行键保持不变。
    keys.value = ['row-new', 'row-0', 'row-1', 'row-2']
    count.value = 4
    await nextTick()
    expect(api.virtualizer.getSizeForIndex(0)).toBe(20)
    expect(api.virtualizer.getSizeForIndex(1)).toBe(50)

    api.resetMeasurements()
    expect(api.virtualizer.getSizeForIndex(1)).toBe(20)
    unmount()
  })
})