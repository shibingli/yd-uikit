/*
 * React layout shell structure and CSS variable regression tests.
 * React 布局外壳结构与 CSS 变量回归测试。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { YdLayout } from './layout'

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

describe('YdLayout', () => {
  it('renders header, aside, content and footer with collapsed CSS variables', async () => {
    const { container } = await mount(
      createElement(YdLayout, {
        header: createElement('span', null, 'Header'),
        aside: createElement('nav', null, 'Aside'),
        footer: createElement('span', null, 'Footer'),
        headerHeight: 64,
        asideWidth: '18rem',
        collapsedWidth: 48,
        collapsed: true,
        contentPadding: 20,
        children: createElement('p', null, 'Content'),
      }),
    )
    const layout = container.firstElementChild as HTMLElement
    expect(layout.classList.contains('yd-layout')).toBe(true)
    expect(layout.style.getPropertyValue('--yd-layout-header-height')).toBe('64px')
    expect(layout.style.getPropertyValue('--yd-layout-aside-width')).toBe('48px')
    expect(layout.style.getPropertyValue('--yd-layout-content-padding')).toBe('20px')

    const header = container.querySelector('.yd-layout-header')
    expect(header?.classList.contains('sticky')).toBe(true)
    expect(header?.textContent).toBe('Header')

    const aside = container.querySelector('.yd-layout-aside')
    expect(aside?.getAttribute('data-collapsed')).toBe('true')
    expect(aside?.classList.contains('sticky')).toBe(true)
    expect(aside?.classList.contains('order-1')).toBe(true)

    const main = container.querySelector('.yd-layout-main')
    expect(main?.classList.contains('order-2')).toBe(true)
    const content = container.querySelector('main.yd-layout-content')
    expect(content?.tagName).toBe('MAIN')
    expect(content?.getAttribute('tabindex')).toBe('-1')
    expect(content?.textContent).toBe('Content')
    expect(container.querySelector('.yd-layout-footer')?.textContent).toBe('Footer')
    expect(layout.getAttribute('aria-label')).toBeTruthy()
  })

  it('supports a right aside and non-sticky surfaces', async () => {
    const { container } = await mount(
      createElement(YdLayout, {
        header: createElement('span', null, 'Header'),
        aside: createElement('nav', null, 'Aside'),
        asidePosition: 'right',
        asideWidth: '15rem',
        collapsed: false,
        stickyHeader: false,
        stickyAside: false,
        headerHeight: '4rem',
        contentPadding: '2rem',
        ariaLabel: 'Workspace layout',
        children: createElement('p', null, 'Content'),
      }),
    )
    const layout = container.firstElementChild as HTMLElement
    expect(layout.style.getPropertyValue('--yd-layout-header-height')).toBe('4rem')
    expect(layout.style.getPropertyValue('--yd-layout-aside-width')).toBe('15rem')
    expect(layout.style.getPropertyValue('--yd-layout-content-padding')).toBe('2rem')
    expect(layout.getAttribute('aria-label')).toBe('Workspace layout')

    const header = container.querySelector('.yd-layout-header')
    expect(header?.classList.contains('sticky')).toBe(false)
    const aside = container.querySelector('.yd-layout-aside')
    expect(aside?.classList.contains('sticky')).toBe(false)
    expect(aside?.classList.contains('order-2')).toBe(true)
    expect(aside?.getAttribute('data-collapsed')).toBeNull()
    expect(container.querySelector('.yd-layout-main')?.classList.contains('order-1')).toBe(true)
  })

  it('uses the documented default measurements', async () => {
    const { container } = await mount(
      createElement(YdLayout, {
        header: createElement('span', null, 'Header'),
        aside: createElement('nav', null, 'Aside'),
        children: createElement('p', null, 'Content'),
      }),
    )
    const layout = container.firstElementChild as HTMLElement
    expect(layout.style.getPropertyValue('--yd-layout-header-height')).toBe('3.5rem')
    expect(layout.style.getPropertyValue('--yd-layout-aside-width')).toBe('16rem')
    expect(layout.style.getPropertyValue('--yd-layout-content-padding')).toBe('1.25rem')
  })
})