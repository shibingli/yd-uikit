/*
 * YdFlowConnection lifecycle regression tests.
 * YdFlowConnection 生命周期回归测试。
 */
import { shallowMount } from '@vue/test-utils'
import type { Connection } from 'baklavajs'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import YdFlowConnection from './YdFlowConnection.vue'

const connection = { id: 'test-connection' } as unknown as Connection

describe('YdFlowConnection lifecycle', () => {
  it('cancels a pending marker frame on unmount', async () => {
    const request = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(17)
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {})
    const wrapper = shallowMount(YdFlowConnection, { props: { connection } })

    await wrapper.setProps({ arrow: 'both' })
    await nextTick()
    expect(request).toHaveBeenCalled()

    wrapper.unmount()
    expect(cancel).toHaveBeenCalledWith(17)
  })

  it('cancels the previous frame when settings change again before it runs', async () => {
    const request = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(2)
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {})
    const wrapper = shallowMount(YdFlowConnection, { props: { connection } })

    await wrapper.setProps({ arrow: 'none' })
    await wrapper.setProps({ arrow: 'end' })
    expect(request).toHaveBeenCalledTimes(2)
    expect(cancel).toHaveBeenCalledWith(1)

    wrapper.unmount()
    expect(cancel).toHaveBeenCalledWith(2)
  })
})
