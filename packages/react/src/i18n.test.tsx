/*
 * React component copy localization: placeholders, switch names, progress, pagination,
 * log counts and chart titles.
 * React 组件文案本地化：占位符、开关名称、进度、分页、日志计数与图表标题。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { YdChart } from './chart'
import { YdPagination } from './data'
import { YdLogViewer } from './log'
import { YdInput, YdProgress, YdSpinner, YdSwitch, YdTextarea } from './primitives'
import { YdProvider, type YdProviderProps } from './provider'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(
  element: ReactElement,
  providerProps: Partial<Omit<YdProviderProps, 'children'>> = {},
): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => {
    root.render(
      createElement(YdProvider, {
        persist: false,
        withToasts: false,
        ...providerProps,
        children: element,
      }),
    )
  })
  return container
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()
    if (!entry) continue
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  document.documentElement.lang = ''
  localStorage.clear()
})

describe('React localized defaults', () => {
  it('uses input.placeholder for inputs and textareas and keeps explicit values', async () => {
    const zh = await mount(
      createElement(
        'div',
        null,
        createElement(YdInput, { value: '', onChange: () => undefined }),
        createElement(YdTextarea, { value: '' }),
        createElement(YdInput, { value: '', placeholder: 'Custom', onChange: () => undefined }),
      ),
    )
    const zhInputs = Array.from(zh.querySelectorAll<HTMLInputElement>('input.yd-input'))
    expect(zhInputs[0]?.getAttribute('placeholder')).toBe('请输入')
    expect(zh.querySelector('textarea.yd-textarea')?.getAttribute('placeholder')).toBe('请输入')
    expect(zhInputs[1]?.getAttribute('placeholder')).toBe('Custom')

    const en = await mount(
      createElement(
        'div',
        null,
        createElement(YdInput, { value: '', onChange: () => undefined }),
        createElement(YdTextarea, { value: '' }),
      ),
      { locale: 'en-US' },
    )
    expect(en.querySelector('input.yd-input')?.getAttribute('placeholder')).toBe('Enter a value')
    expect(en.querySelector('textarea.yd-textarea')?.getAttribute('placeholder')).toBe(
      'Enter a value',
    )
  })

  it('names unnamed switches with switch.on/off based on the checked state', async () => {
    const zh = await mount(
      createElement(
        'div',
        null,
        createElement(YdSwitch, { checked: false }),
        createElement(YdSwitch, { checked: true }),
      ),
    )
    const zhSwitches = Array.from(zh.querySelectorAll<HTMLInputElement>('input[role="switch"]'))
    expect(zhSwitches[0]?.getAttribute('aria-label')).toBe('关')
    expect(zhSwitches[1]?.getAttribute('aria-label')).toBe('开')

    const en = await mount(
      createElement(
        'div',
        null,
        createElement(YdSwitch, { checked: false }),
        createElement(YdSwitch, { checked: true }),
      ),
      { locale: 'en-US' },
    )
    const enSwitches = Array.from(en.querySelectorAll<HTMLInputElement>('input[role="switch"]'))
    expect(enSwitches[0]?.getAttribute('aria-label')).toBe('Off')
    expect(enSwitches[1]?.getAttribute('aria-label')).toBe('On')
  })

  it('labels spinners with common.loading unless decorative', async () => {
    const container = await mount(
      createElement(
        'div',
        null,
        createElement(YdSpinner),
        createElement(YdSpinner, { decorative: true }),
      ),
    )
    const spinner = container.querySelector('[role="status"]')
    expect(spinner?.getAttribute('aria-label')).toBe('加载中…')
    expect(container.querySelector('.yd-spinner[aria-hidden="true"]')).not.toBeNull()
  })
})

describe('React localized message keys', () => {
  it('uses progress, pagination, chart and log keys from provider messages', async () => {
    const messages = {
      'zh-CN': {
        'progress.percent': '百分之 {percent}',
        'pagination.simple': '第 {page} / {pageCount} 页',
        'chart.tooltip_value': '工具 {label}={value}',
        'log.count': '日志 {count} 条',
      },
    }
    const container = await mount(
      createElement(
        'div',
        null,
        createElement(YdProgress, { value: 40, label: 'P', showValue: true }),
        createElement(YdPagination, {
          page: 2,
          total: 50,
          pageSize: 10,
          mode: 'simple',
        }),
        createElement(YdChart, {
          type: 'bar',
          categories: ['A'],
          series: [{ key: 's', label: 'S', values: [1] }],
        }),
        createElement(YdLogViewer, { entries: [] }),
      ),
      { messages },
    )

    const progress = container.querySelector('[role="progressbar"]')
    expect(progress?.getAttribute('aria-valuetext')).toBe('百分之 40')
    expect(container.textContent).toContain('百分之 40')

    expect(container.querySelector('.yd-pagination')?.textContent).toContain('第 2 / 5 页')

    const chartTitle = container.querySelector('rect title')
    expect(chartTitle?.textContent).toBe('工具 A=1')

    expect(container.querySelector('.yd-log-header .yd-numeric')?.textContent).toBe('日志 0 条')
  })
})