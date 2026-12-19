/*
 * SSR and CSP regression tests: server markup carries no inline style attribute,
 * while dynamic values are applied through CSSOM after hydration.
 * SSR 与 CSP 回归测试：服务端标记不含内联 style 属性，
 * 动态数值在激活后通过 CSSOM 生效。
 */
import { createA2uiStore, type YdLogEntry } from '@yd-uikit/headless'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { YdA2uiRenderer } from './a2ui'
import { YdTable, YdVirtualList } from './data'
import { YdLayout, YdPage } from './layout'
import { YdLogViewer } from './log'
import { YdProgress, YdSkeleton, YdSpinner } from './primitives'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Mounted {
  container: HTMLDivElement
  root: Root
}

const mounted: Mounted[] = []

async function mount(element: ReactElement): Promise<Mounted> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return { container, root }
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as Mounted
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
})

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 200,
  })
})

interface ListRow {
  id: number
  name: string
}

const listRows: ListRow[] = Array.from({ length: 40 }, (_, index) => ({
  id: index,
  name: `row-${index}`,
}))
const RowVirtualList = YdVirtualList<ListRow>

const listProps = {
  items: listRows,
  itemHeight: 30,
  height: 180,
  itemKey: (item: ListRow) => item.id,
  renderItem: (item: ListRow) => createElement('span', null, item.name),
}

const tableRows = Array.from({ length: 30 }, (_, index) => ({
  id: `row-${index}`,
  name: `Row ${index}`,
  status: 'ok',
}))
const tableColumns = [
  { key: 'name', label: 'Name', width: 160 },
  { key: 'status', label: 'Status' },
]

const logEntries: YdLogEntry[] = Array.from({ length: 10 }, (_, index) => ({
  id: `log-${index}`,
  timestamp: 1_700_000_000_000 + index,
  level: 'info',
  message: `entry-${index}`,
}))

const a2uiStore = createA2uiStore()
a2uiStore.process({
  createSurface: {
    surfaceId: 'ssr-surface',
    theme: {
      primaryColor: '#336699',
      backgroundColor: '#f8fafc',
      foregroundColor: '#0f172a',
    },
    components: [
      { id: 'root', component: 'Column', children: ['text', 'image'] },
      { id: 'text', component: 'Text', text: 'Hello', weight: 2 },
      {
        id: 'image',
        component: 'Image',
        url: 'https://example.com/photo.png',
        description: 'Photo',
        fit: 'cover',
      },
    ],
  },
})

function expectNoInlineStyle(element: ReactElement): string {
  const html = renderToString(element)
  expect(html).not.toMatch(/\sstyle=/i)
  return html
}

describe('server rendering without inline style attributes', () => {
  it('renders YdVirtualList server markup without style', () => {
    const html = expectNoInlineStyle(createElement(RowVirtualList, listProps))
    expect(html).toContain('row-0')
  })

  it('renders YdTable server markup without style', () => {
    const html = expectNoInlineStyle(
      createElement(YdTable, {
        columns: tableColumns,
        rows: tableRows,
        virtual: true,
        height: 200,
        rowHeight: 40,
        actionsWidth: 90,
        actions: () => createElement('button', { type: 'button' }, 'Edit'),
      }),
    )
    expect(html).toContain('Name')
  })

  it('renders YdPage and YdLayout server markup without style', () => {
    expectNoInlineStyle(
      createElement(YdLayout, {
        header: createElement('span', null, 'Header'),
        aside: createElement('nav', null, 'Aside'),
        headerHeight: 64,
        asideWidth: '18rem',
        collapsed: true,
        collapsedWidth: 48,
        contentPadding: 20,
        children: createElement(YdPage, {
          maxWidth: 640,
          padding: 'lg',
          gap: 'lg',
          children: 'Content',
        }),
      }),
    )
  })

  it('renders YdLogViewer server markup without style', () => {
    const html = expectNoInlineStyle(
      createElement(YdLogViewer, { entries: logEntries, height: '160px', rowHeight: 24 }),
    )
    expect(html).toContain('entry-0')
  })

  it('renders YdA2uiRenderer server markup without style', () => {
    const html = expectNoInlineStyle(
      createElement(YdA2uiRenderer, { store: a2uiStore, messages: [] }),
    )
    expect(html).toContain('Hello')
  })

  it('renders size-driven primitives server markup without style', () => {
    expectNoInlineStyle(
      createElement('div', null, [
        createElement(YdSpinner, { key: 'spinner', size: 28 }),
        createElement(YdProgress, { key: 'progress', value: 25 }),
        createElement(YdSkeleton, { key: 'skeleton', width: 120, height: 8, lines: 2 }),
      ]),
    )
  })
})

describe('client styles applied through CSSOM', () => {
  it('sizes YdVirtualList container, spacer and rows', async () => {
    const { container } = await mount(createElement(RowVirtualList, listProps))
    const list = container.firstElementChild as HTMLElement
    expect(list.style.height).toBe('180px')
    const inner = list.firstElementChild as HTMLElement
    expect(inner.style.height).toBe('1200px')
    const row = inner.firstElementChild as HTMLElement
    expect(row.style.transform).toBe('translateY(0px)')
    expect(row.style.height).toBe('30px')
  })

  it('sizes YdTable wrapper, columns, action column and virtual rows', async () => {
    const { container } = await mount(
      createElement(YdTable, {
        columns: tableColumns,
        rows: tableRows,
        virtual: true,
        height: 200,
        rowHeight: 40,
        actionsWidth: 90,
        actions: () => createElement('button', { type: 'button' }, 'Edit'),
      }),
    )
    const wrap = container.querySelector('.yd-table-wrap') as HTMLElement
    expect(wrap.style.height).toBe('200px')
    const headers = Array.from(wrap.querySelectorAll<HTMLElement>('thead th'))
    expect(headers[0]?.style.width).toBe('160px')
    expect(headers[2]?.style.width).toBe('90px')
    const row = wrap.querySelector<HTMLElement>('tbody tr[aria-rowindex="2"]')
    expect(row?.style.height).toBe('40px')
  })

  it('applies and clears YdPage dimensions on prop updates', async () => {
    const { container, root } = await mount(
      createElement(YdPage, { maxWidth: 640, padding: 'lg', gap: 'lg', children: 'Content' }),
    )
    const page = container.firstElementChild as HTMLElement
    expect(page.style.maxWidth).toBe('640px')
    expect(page.style.padding).toBe('2rem')
    expect(page.style.gap).toBe('1.5rem')
    await act(async () =>
      root.render(
        createElement(YdPage, {
          maxWidth: 'full',
          padding: 'none',
          gap: 'none',
          children: 'Content',
        }),
      ),
    )
    expect(page.style.maxWidth).toBe('')
    expect(page.style.padding).toBe('0px')
    expect(page.style.gap).toBe('0px')
  })

  it('applies YdLayout CSS variables', async () => {
    const { container } = await mount(
      createElement(YdLayout, {
        header: createElement('span', null, 'Header'),
        aside: createElement('nav', null, 'Aside'),
        headerHeight: 64,
        asideWidth: '18rem',
        collapsed: true,
        collapsedWidth: 48,
        contentPadding: 20,
        children: 'Content',
      }),
    )
    const layout = container.firstElementChild as HTMLElement
    expect(layout.style.getPropertyValue('--yd-layout-header-height')).toBe('64px')
    expect(layout.style.getPropertyValue('--yd-layout-aside-width')).toBe('48px')
    expect(layout.style.getPropertyValue('--yd-layout-content-padding')).toBe('20px')
  })

  it('sizes YdLogViewer body, spacer and virtual rows', async () => {
    const { container } = await mount(
      createElement(YdLogViewer, { entries: logEntries, height: '160px', rowHeight: 24 }),
    )
    const body = container.querySelector('.yd-log-body') as HTMLElement
    expect(body.style.height).toBe('160px')
    const inner = container.querySelector('.yd-log-inner') as HTMLElement
    expect(inner.style.height).toBe('240px')
    const row = container.querySelector('.yd-log-row') as HTMLElement
    expect(row.style.transform).toBe('translateY(0px)')
    expect(row.style.height).toBe('24px')
  })

  it('applies YdA2uiRenderer theme variables and node styles', async () => {
    const { container } = await mount(
      createElement(YdA2uiRenderer, { store: a2uiStore, messages: [] }),
    )
    const surface = container.querySelector('.yd-a2ui-surface') as HTMLElement
    expect(surface.style.getPropertyValue('--color-primary')).toBe('#336699')
    expect(surface.style.getPropertyValue('--color-background')).toBe('#f8fafc')
    expect(surface.style.getPropertyValue('--color-foreground')).toBe('#0f172a')
    const textWrapper = container.querySelector('[data-a2ui-id="text"]') as HTMLElement
    expect(textWrapper.style.flexGrow).toBe('2')
    expect(textWrapper.style.flexBasis).toBe('0%')
    const image = container.querySelector('img') as HTMLImageElement
    expect(image.style.maxWidth).toBe('100%')
    expect(image.style.borderRadius).toBe('8px')
    expect(image.style.objectFit).toBe('cover')
    const column = container.querySelector('[data-a2ui-type="Column"] > div') as HTMLElement
    expect(column.style.flexDirection).toBe('column')
  })

  it('applies size-driven primitive styles', async () => {
    const { container } = await mount(
      createElement('div', null, [
        createElement(YdSpinner, { key: 'spinner', size: 28 }),
        createElement(YdProgress, { key: 'progress', value: 25 }),
        createElement(YdSkeleton, { key: 'skeleton', width: 120, height: 8, lines: 2 }),
      ]),
    )
    const spinner = container.querySelector('.yd-spinner') as HTMLElement
    expect(spinner.style.width).toBe('28px')
    expect(spinner.style.height).toBe('28px')
    const progress = container.querySelector('.yd-progress-bar') as HTMLElement
    expect(progress.style.width).toBe('25%')
    const skeletons = Array.from(container.querySelectorAll<HTMLElement>('.yd-skeleton'))
    expect(skeletons[0]?.style.width).toBe('120px')
    expect(skeletons[1]?.style.width).toBe('65%')
  })
})