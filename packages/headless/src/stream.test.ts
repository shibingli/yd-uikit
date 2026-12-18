import { describe, expect, it } from 'vitest'
import { createLogStream, type YdLogEntry } from './stream'

function entry(index: number): YdLogEntry {
  return { id: `log-${index}`, timestamp: index, level: 'info', message: `line ${index}` }
}

describe('LogStreamController buffer', () => {
  it('keeps a bounded window without leaking old entries', () => {
    const stream = createLogStream({ autoConnect: false, maxEntries: 100 })
    for (let index = 0; index < 2_000; index += 1) stream.append(entry(index))
    expect(stream.size).toBe(100)
    expect(stream.entries).toHaveLength(100)
    expect(stream.entries[0]?.id).toBe('log-1900')
    expect(stream.entries.at(-1)?.id).toBe('log-1999')
    stream.destroy()
  })

  it('emits entries snapshots only to subscribers', () => {
    const stream = createLogStream({ autoConnect: false, maxEntries: 3 })
    const snapshots: YdLogEntry[][] = []
    const dispose = stream.on('entries', (entries) => snapshots.push(entries))
    for (let index = 0; index < 5; index += 1) stream.append(entry(index))
    expect(snapshots).toHaveLength(5)
    expect(snapshots.at(-1)?.map((item) => item.id)).toEqual(['log-2', 'log-3', 'log-4'])
    dispose()
    stream.append(entry(5))
    expect(snapshots).toHaveLength(5)
    stream.destroy()
  })
})