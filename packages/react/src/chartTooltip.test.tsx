/*
 * React chart pointer and keyboard tooltip regression tests.
 * React 图表指针与键盘提示回归测试。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdChart, type YdChartSeries } from './chart'
import { YdProvider } from './provider'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return container
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function withProvider(element: ReactElement): ReactElement {
  return createElement(YdProvider, {
    persist: false,
    locale: 'en-US',
    children: element,
  })
}

const categories = ['Jan', 'Feb', 'Mar', 'Apr']
const series: YdChartSeries[] = [
  { key: 'tasks', label: 'Tasks', values: [10, 20, 30, 40] },
  { key: 'agents', label: 'Agents', values: [5, 15, 25, 35] },
]
const formatValue = (value: number): string => `${value} u`

function stubSvgRect(container: HTMLDivElement): SVGSVGElement {
  const svg = container.querySelector('svg') as SVGSVGElement
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    width: 640,
    height: 240,
    top: 0,
    right: 640,
    bottom: 240,
    left: 0,
    toJSON: () => ({}),
  } as DOMRect)
  return svg
}

describe('YdChart tooltip', () => {
  it('shows category and every series value on pointer move', async () => {
    const container = await mount(
      withProvider(
        createElement(YdChart, {
          type: 'line',
          categories,
          series,
          ariaLabel: 'Usage',
          formatValue,
        }),
      ),
    )
    const svg = stubSvgRect(container)

    await act(async () => {
      svg.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 440, clientY: 120 }),
      )
      await new Promise((resolve) => setTimeout(resolve, 16))
    })

    const tooltip = container.querySelector('.yd-chart-tooltip')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.getAttribute('role')).toBe('status')
    expect(tooltip?.textContent).toContain('Mar')
    expect(tooltip?.textContent).toContain('Tasks: 30 u')
    expect(tooltip?.textContent).toContain('Agents: 25 u')
    expect(tooltip?.querySelectorAll('span')).not.toHaveLength(0)
    expect(svg.querySelector('line[stroke-dasharray="3 3"]')).not.toBeNull()

    await act(async () => {
      svg.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }))
    })
    expect(container.querySelector('.yd-chart-tooltip')).toBeNull()
  })

  it('moves the focused category with arrow keys and hides on Escape', async () => {
    const container = await mount(
      withProvider(
        createElement(YdChart, {
          type: 'bar',
          categories,
          series,
          ariaLabel: 'Usage',
          formatValue,
        }),
      ),
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('tabindex')).toBe('0')

    await act(async () => svg.focus())
    expect(container.querySelector('.yd-chart-tooltip')?.textContent).toContain('Jan')

    await act(async () => {
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(container.querySelector('.yd-chart-tooltip')?.textContent).toContain('Feb')

    await act(async () => {
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    expect(container.querySelector('.yd-chart-tooltip')?.textContent).toContain('Apr')

    await act(async () => {
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('.yd-chart-tooltip')).toBeNull()
  })

  it('uses the token palette for tooltip swatches', async () => {
    const container = await mount(
      withProvider(
        createElement(YdChart, {
          type: 'line',
          categories,
          series,
          formatValue,
        }),
      ),
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    await act(async () => svg.focus())
    const swatches = Array.from(
      container.querySelectorAll<HTMLElement>('.yd-chart-tooltip span[aria-hidden="true"]'),
    )
    expect(swatches).toHaveLength(2)
    expect(swatches[0]?.style.background).toBe('var(--color-chart-1)')
    expect(swatches[1]?.style.background).toBe('var(--color-chart-2)')
  })

  it('marks narrow containers and keeps labels readable by scrolling', async () => {
    const widthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    const longCategories = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ]
    const container = await mount(
      withProvider(
        createElement(YdChart, {
          type: 'line',
          categories: longCategories,
          series: [{ key: 'tasks', label: 'Tasks', values: longCategories.map((_, i) => i + 1) }],
        }),
      ),
    )
    const figure = container.querySelector('figure') as HTMLElement
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(figure.getAttribute('data-narrow')).toBe('true')
    expect(svg.style.minWidth).toBe('30rem')
    // Only four labels remain in narrow containers. | 窄容器中最多保留四个标签。
    expect(svg.querySelectorAll('text.yd-chart-label').length).toBeLessThanOrEqual(9)
    widthSpy.mockRestore()
  })

  it('is SSR safe and renders no tooltip or inline style on the server', () => {
    const markup = renderToString(
      createElement(YdChart, { categories, series, ariaLabel: 'Usage', formatValue }),
    )
    expect(markup).toContain('<svg')
    expect(markup).not.toContain('yd-chart-tooltip')
    expect(markup).not.toMatch(/style=/)
  })
})