import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useYdLogStream, type UseLogStreamReturn } from './useLogStream'
import type { YdLogEntry } from '@yd-uikit/headless'

function entry(index: number): YdLogEntry {
  return { id: `log-${index}`, timestamp: index, level: 'info', message: `line ${index}` }
}

function mountProbe(): {
  api: UseLogStreamReturn
  unmount: () => void
} {
  let api: UseLogStreamReturn | undefined
  const Probe = defineComponent({
    setup() {
      api = useYdLogStream(() => ({
        url: 'https://example.com/logs',
        autoConnect: false,
        maxEntries: 3,
      }))
      return () => null
    },
  })
  const wrapper = mount(Probe)
  if (!api) throw new Error('composable did not initialise')
  return { api, unmount: () => wrapper.unmount() }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useYdLogStream', () => {
  it('keeps receivedCount monotonic while entries cap and reset on clear', async () => {
    vi.useFakeTimers()
    const { api, unmount } = mountProbe()
    for (let index = 0; index < 5; index += 1) api.append(entry(index))
    expect(api.receivedCount.value).toBe(5)
    vi.advanceTimersByTime(20)
    expect(api.entries.value.map((item) => item.id)).toEqual(['log-2', 'log-3', 'log-4'])
    expect(api.receivedCount.value).toBe(5)

    api.append(entry(5))
    vi.advanceTimersByTime(20)
    expect(api.entries.value).toHaveLength(3)
    expect(api.receivedCount.value).toBe(6)

    api.clear()
    expect(api.entries.value).toHaveLength(0)
    expect(api.receivedCount.value).toBe(0)
    unmount()
  })

  it('uses a shallow entries ref so flushes replace the array', async () => {
    vi.useFakeTimers()
    const { api, unmount } = mountProbe()
    const first = api.entries.value
    api.append(entry(0))
    vi.advanceTimersByTime(20)
    expect(api.entries.value).not.toBe(first)
    unmount()
  })
})