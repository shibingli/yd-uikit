/*
 * Wrapped-line virtualization regression tests for YdLogViewer.
 * YdLogViewer 换行虚拟化回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import type { YdLogEntry } from '../../../types'
import YdLogViewer from './YdLogViewer.vue'

const VIEWPORT_HEIGHT = 200
const ROW_HEIGHT = 24
const WRAPPED_HEIGHT = 48
const originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
const originalGetRect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')

function makeEntries(count: number): YdLogEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `log-${index}`,
    timestamp: 1_700_000_000_000 + index,
    level: index % 50 === 0 ? 'warn' : 'info',
    message: `line ${index} ${'wrapped '.repeat(12)}`,
  }))
}

function translateY(style: string | undefined): number {
  return Number(style?.match(/translateY\((-?[\d.]+)px\)/)?.[1] ?? Number.NaN)
}

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
  await nextTick()
  await nextTick()
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => VIEWPORT_HEIGHT,
  })
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: Element): DOMRect {
      const element = this as HTMLElement
      const height = element.classList.contains('yd-log-row') ? WRAPPED_HEIGHT : 0
      return {
        x: 0,
        y: 0,
        width: 600,
        height,
        top: 0,
        right: 600,
        bottom: height,
        left: 0,
        toJSON: () => ({}),
      } as DOMRect
    },
  })
})

afterEach(() => {
  document.body.innerHTML = ''
  if (originalClientHeight) {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight)
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  }
  if (originalGetRect) {
    Object.defineProperty(Element.prototype, 'getBoundingClientRect', originalGetRect)
  } else {
    Reflect.deleteProperty(Element.prototype, 'getBoundingClientRect')
  }
})

describe('YdLogViewer wrapped lines', () => {
  it('keeps a bounded window for 10,000 wrapped lines and measures variable heights', async () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries: makeEntries(10000), wrapLines: true, height: '200px' },
      attachTo: document.body,
    })
    await settle()

    const rendered = wrapper.findAll('.yd-log-row')
    expect(rendered.length).toBeGreaterThan(0)
    expect(rendered.length).toBeLessThan(80)
    expect(wrapper.find('.yd-log-inner').exists()).toBe(true)

    const first = rendered[0].element as HTMLElement
    const second = rendered[1].element as HTMLElement
    expect(first.dataset.wrap).toBe('true')
    expect(first.classList.contains('whitespace-pre-wrap')).toBe(true)
    expect(first.style.height).toBe('auto')
    expect(first.style.minHeight).toBe(`${ROW_HEIGHT}px`)
    expect(translateY(second.getAttribute('style') ?? '')).toBe(WRAPPED_HEIGHT)

    // Measured heights raise the total size above the fixed 24px estimate.
    // 实测行高使总高度超过固定的 24px 估算。
    const innerHeight = Number(
      wrapper.find('.yd-log-inner').attributes('style')?.match(/height:\s*(\d+)px/)?.[1] ?? 0,
    )
    expect(innerHeight).toBeGreaterThan(10000 * ROW_HEIGHT)

    wrapper.unmount()
  })

  it('stays bounded and ordered while scrolling through wrapped lines', async () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries: makeEntries(10000), wrapLines: true, height: '200px' },
      attachTo: document.body,
    })
    await settle()

    const body = wrapper.get('.yd-log-body').element as HTMLElement
    body.scrollTop = 120_000
    body.dispatchEvent(new Event('scroll'))
    await settle()

    const rendered = wrapper.findAll<HTMLElement>('.yd-log-row')
    expect(rendered.length).toBeLessThan(80)
    let previousStart = -1
    for (const row of rendered) {
      const start = translateY(row.attributes('style') ?? '')
      expect(Number.isFinite(start)).toBe(true)
      expect(start).toBeGreaterThan(previousStart)
      previousStart = start
    }
    expect(previousStart).toBeGreaterThan(100_000)

    body.scrollTop = 0
    body.dispatchEvent(new Event('scroll'))
    await settle()
    expect(wrapper.find('[data-index="0"]').exists()).toBe(true)

    wrapper.unmount()
  })

  it('keeps filtering and paused follow behavior with wrapped virtualization', async () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries: makeEntries(10000), wrapLines: true, height: '200px' },
      attachTo: document.body,
    })
    await settle()

    const search = wrapper.get('input')
    await search.setValue('line 9999 ')
    await settle()
    const filteredRows = wrapper.findAll('.yd-log-row')
    expect(filteredRows).toHaveLength(1)
    expect(filteredRows[0].text()).toContain('line 9999')

    await search.setValue('')
    await settle()

    // Pause at the tail, then append: the new-line counter must survive wrapping.
    // 暂停在尾部后追加日志：新行计数在换行虚拟化下仍需保留。
    await wrapper.setProps({ follow: false })
    await settle()
    await wrapper.setProps({ entries: makeEntries(10001) })
    await settle()
    expect(wrapper.text()).toContain('1')

    wrapper.unmount()
  })

  it('keeps wrapped content windowed even when virtual=false is requested', async () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries: makeEntries(10000), wrapLines: true, virtual: false, height: '200px' },
      attachTo: document.body,
    })
    await settle()

    expect(wrapper.find('.yd-log-inner').exists()).toBe(true)
    expect(wrapper.findAll('.yd-log-row').length).toBeLessThan(80)

    wrapper.unmount()
  })

  it('keeps fixed-height virtualization when wrapLines is off', async () => {
    const wrapper = mount(YdLogViewer, {
      props: { entries: makeEntries(10000), wrapLines: false, height: '200px' },
      attachTo: document.body,
    })
    await settle()

    const first = wrapper.get<HTMLElement>('.yd-log-row')
    expect(first.attributes('data-wrap')).toBeUndefined()
    expect(first.element.style.height).toBe(`${ROW_HEIGHT}px`)
    expect(wrapper.findAll('.yd-log-row').length).toBeLessThan(80)

    wrapper.unmount()
  })
})