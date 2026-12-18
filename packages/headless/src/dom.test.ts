import { describe, expect, it } from 'vitest'
import { createFocusTrap } from './dom'

function nextFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 16))
}

describe('focus trap', () => {
  it('focuses the first control and restores the previous focus on release', async () => {
    const trigger = document.createElement('button')
    const container = document.createElement('div')
    const first = document.createElement('button')
    const second = document.createElement('button')
    container.append(first, second)
    document.body.append(trigger, container)
    trigger.focus()

    const release = createFocusTrap(container)
    await nextFrame()
    expect(document.activeElement).toBe(first)
    release()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    container.remove()
  })

  it('does not steal focus when released before the focus frame', async () => {
    const trigger = document.createElement('button')
    const container = document.createElement('div')
    container.append(document.createElement('button'))
    document.body.append(trigger, container)
    trigger.focus()

    const release = createFocusTrap(container)
    release()
    await nextFrame()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    container.remove()
  })
})