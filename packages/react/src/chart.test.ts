/*
 * React YdChart and A2UI Chart extension regression tests.
 * React YdChart 与 A2UI Chart 扩展回归测试。
 */
import { createA2uiStore } from '@yd-uikit/headless'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { YdA2uiRenderer } from './a2ui'
import { YdChart, type YdChartSeries } from './chart'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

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
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

const categories = ['Jan', 'Feb', 'Mar', 'Apr']
const series: YdChartSeries[] = [
  { key: 'tasks', label: 'Tasks', values: [10, 20, 30, 40] },
  { key: 'agents', label: 'Agents', values: [5, 15, 25, 35] },
]
const formatValue = (value: number): string => `${value} u`

describe('YdChart', () => {
  it.each(['line', 'area', 'bar', 'pie', 'sparkline'] as const)(
    'renders %s geometry with token colors and a data table',
    async (type) => {
      const container = await mount(
        createElement(YdChart, {
          type,
          categories,
          series,
          ariaLabel: 'Quarterly usage',
          formatValue,
        }),
      )
      const svg = container.querySelector('svg')
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('height')).toBe('240')
      expect(svg?.getAttribute('aria-label')).toBe('Quarterly usage')

      if (type === 'bar') {
        const bars = Array.from(container.querySelectorAll('rect'))
        expect(bars).toHaveLength(8)
        expect(bars[0]?.getAttribute('fill')).toBe('var(--color-chart-1)')
        expect(bars[4]?.getAttribute('fill')).toBe('var(--color-chart-2)')
      } else if (type === 'pie') {
        const slices = Array.from(container.querySelectorAll('svg path'))
        expect(slices).toHaveLength(4)
        expect(slices[0]?.getAttribute('fill')).toBe('var(--color-chart-1)')
        expect(slices[1]?.getAttribute('fill')).toBe('var(--color-chart-2)')
        expect(slices[0]?.querySelector('title')?.textContent).toBe('Jan: 10 u (10%)')
      } else {
        const paths = Array.from(container.querySelectorAll('svg path'))
        expect(paths.length).toBeGreaterThanOrEqual(2)
        if (type === 'area') {
          expect(paths[0]?.getAttribute('fill')).toBe('var(--color-chart-1)')
          expect(paths[0]?.getAttribute('opacity')).toBe('0.14')
          expect(paths[1]?.getAttribute('stroke')).toBe('var(--color-chart-1)')
        } else {
          expect(paths[0]?.getAttribute('stroke')).toBe('var(--color-chart-1)')
          expect(paths[0]?.getAttribute('fill')).toBe('none')
        }
      }

      if (type === 'line') {
        expect(container.querySelectorAll('svg circle')).toHaveLength(8)
        expect(container.querySelectorAll('.yd-chart-grid')).toHaveLength(5)
      }
      if (type === 'sparkline') {
        expect(container.querySelectorAll('.yd-chart-grid')).toHaveLength(0)
        expect(container.querySelectorAll('svg text')).toHaveLength(0)
        expect(container.querySelectorAll('svg circle')).toHaveLength(0)
      }

      const table = container.querySelector('table')
      expect(table).not.toBeNull()
      expect(table?.classList.contains('sr-only')).toBe(true)
      expect(table?.querySelector('caption')?.textContent).toBe('Quarterly usage')
      expect(table?.querySelectorAll('tbody tr')).toHaveLength(4)
    },
  )

  it('replaces the plot with an empty state when data is missing', async () => {
    const noCategories = await mount(
      createElement(YdChart, { categories: [], series, formatValue }),
    )
    expect(noCategories.querySelector('svg[role="img"]')).toBeNull()
    const empty = noCategories.querySelector('.yd-empty')
    expect(empty).not.toBeNull()
    expect(empty?.getAttribute('role')).toBe('status')
    expect(empty?.textContent).toMatch(/No chart data|暂无图表数据/)

    const noValues = await mount(
      createElement(YdChart, {
        categories,
        series: [{ key: 'empty', label: 'Empty', values: [] }],
        formatValue,
      }),
    )
    expect(noValues.querySelector('svg[role="img"]')).toBeNull()
    expect(noValues.querySelector('.yd-empty')).not.toBeNull()
  })

  it('shows a spinner and skeleton while loading', async () => {
    const container = await mount(
      createElement(YdChart, { loading: true, categories, series, height: 200 }),
    )
    expect(container.querySelector('svg[role="img"]')).toBeNull()
    expect(container.querySelector('.yd-spinner')).not.toBeNull()
    expect(container.querySelector('.yd-skeleton')).not.toBeNull()
    const status = container.querySelector('[role="status"]')
    expect(status?.textContent).toMatch(/Loading chart|正在加载图表/)
  })

  it('exposes formatted table cells for keyboard and screen reader access', async () => {
    const container = await mount(
      createElement(YdChart, {
        categories,
        series,
        ariaLabel: 'Quarterly usage',
        formatValue,
      }),
    )
    const headers = Array.from(container.querySelectorAll('thead th')).map(
      (header) => header.textContent,
    )
    expect(headers).toEqual([expect.any(String), 'Tasks', 'Agents'])
    const rows = Array.from(container.querySelectorAll('tbody tr'))
    expect(rows[0]?.querySelector('th')?.textContent).toBe('Jan')
    expect(
      Array.from(rows[0]?.querySelectorAll('td') ?? []).map((cell) => cell.textContent),
    ).toEqual(['10 u', '5 u'])
    expect(rows[3]?.querySelector('th')?.textContent).toBe('Apr')
  })

  it('renders a readable legend and can hide it', async () => {
    const withLegend = await mount(createElement(YdChart, { categories, series, formatValue }))
    const legend = withLegend.querySelector('figcaption')
    expect(legend).not.toBeNull()
    expect(legend?.textContent).toContain('Tasks')
    expect(legend?.textContent).toContain('Agents')

    const withoutLegend = await mount(
      createElement(YdChart, { categories, series, formatValue, showLegend: false }),
    )
    expect(withoutLegend.querySelector('figcaption')).toBeNull()
  })

  it('honors a custom height and per-series token color', async () => {
    const container = await mount(
      createElement(YdChart, {
        type: 'line',
        categories,
        series: [
          { key: 'answer', label: 'Answer', color: 'var(--color-success)', values: [1, 2, 3, 4] },
        ],
        height: 320,
      }),
    )
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('viewBox')).toBe('0 0 640 320')
    expect(svg?.getAttribute('height')).toBe('320')
    expect(container.querySelector('svg path')?.getAttribute('stroke')).toBe(
      'var(--color-success)',
    )
  })
})

describe('A2UI Chart extension', () => {
  it('renders Chart nodes with mapped type, categories, series and height', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'chart-surface',
        components: [
          {
            id: 'root',
            component: 'Chart',
            chartType: 'bar',
            categories: ['A', 'B', 'C'],
            series: [{ key: 's1', label: 'S1', values: [2, 4, 6] }],
            height: 180,
            title: 'Usage',
          },
        ],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('height')).toBe('180')
    expect(container.querySelector('figure')?.getAttribute('aria-label')).toBe('Usage')
    expect(container.querySelector('[data-a2ui-type="Chart"]')).not.toBeNull()
    const bars = Array.from(container.querySelectorAll('rect'))
    expect(bars).toHaveLength(3)
    expect(bars[0]?.getAttribute('fill')).toBe('var(--color-chart-1)')
    expect(container.textContent).toContain('S1')
    expect(container.querySelector('tbody tr th')?.textContent).toBe('A')
  })

  it('keeps charts visible in readonly mode', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'readonly-chart',
        components: [
          {
            id: 'root',
            component: 'Chart',
            chartType: 'line',
            categories: ['A', 'B'],
            series: [{ key: 's1', label: 'S1', values: [1, 2] }],
          },
        ],
      },
    })
    const container = await mount(
      createElement(YdA2uiRenderer, { store, messages: [], readonly: true }),
    )
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.querySelector('[data-a2ui-type="Chart"]')).not.toBeNull()
  })

  it('falls back to a line chart for unknown types and degrades empty data', async () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'fallback-chart',
        components: [
          {
            id: 'root',
            component: 'Chart',
            chartType: 'radar',
            categories: ['A', 'B'],
            series: [{ key: 's1', label: 'S1', values: [1, 2] }],
          },
        ],
      },
    })
    const container = await mount(createElement(YdA2uiRenderer, { store, messages: [] }))
    const line = container.querySelector('svg path[stroke]')
    expect(line).not.toBeNull()
    expect(line?.getAttribute('fill')).toBe('none')
    expect(container.textContent).not.toMatch(/Unsupported component|暂不支持/)

    const emptyStore = createA2uiStore()
    emptyStore.process({
      createSurface: {
        surfaceId: 'empty-chart',
        components: [{ id: 'root', component: 'Chart' }],
      },
    })
    const empty = await mount(
      createElement(YdA2uiRenderer, { store: emptyStore, messages: [] }),
    )
    expect(empty.querySelector('svg[role="img"]')).toBeNull()
    expect(empty.querySelector('.yd-empty')).not.toBeNull()
  })
})