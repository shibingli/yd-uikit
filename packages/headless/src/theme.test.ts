/*
 * Theme controller hydration: deterministic first render, persisted state after mount and pre-paint ordering.
 * 主题控制器水合：确定性首帧、挂载后持久化状态与首屏绘制顺序。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createThemeController, themeInitScript } from './theme'

function prefersDark(matches: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList,
  )
}

function resetDocument(): void {
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.themeMode
  delete document.documentElement.dataset.density
  document.documentElement.style.colorScheme = ''
}

beforeEach(() => {
  localStorage.clear()
  resetDocument()
})

afterEach(() => {
  localStorage.clear()
  resetDocument()
})

describe('ThemeController hydration', () => {
  it('starts from light defaults and adopts a persisted dark mode after hydrate', () => {
    localStorage.setItem('yd-uikit:theme', 'dark')
    const theme = createThemeController()

    expect(theme.mode).toBe('system')
    expect(theme.resolved).toBe('light')
    expect(document.documentElement.dataset.theme).toBeUndefined()

    theme.hydrate()
    expect(theme.mode).toBe('dark')
    expect(theme.resolved).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.themeMode).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
    theme.destroy()
  })

  it('keeps explicit mode and density ahead of persisted values', () => {
    localStorage.setItem('yd-uikit:theme', 'dark')
    localStorage.setItem('yd-uikit:density', 'compact')
    const theme = createThemeController({ mode: 'light', density: 'comfortable' })

    expect(theme.mode).toBe('light')
    theme.hydrate()
    expect(theme.mode).toBe('light')
    expect(theme.density).toBe('comfortable')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.density).toBe('comfortable')
    theme.destroy()
  })

  it('defers persisted density until hydrate', () => {
    localStorage.setItem('yd-uikit:density', 'compact')
    const theme = createThemeController({ mode: 'light' })

    expect(theme.density).toBe('comfortable')
    theme.hydrate()
    expect(theme.density).toBe('compact')
    expect(document.documentElement.dataset.density).toBe('compact')
    theme.destroy()
  })

  it('resolves system mode against prefers-color-scheme only after hydrate', () => {
    prefersDark(true)
    const theme = createThemeController()

    expect(theme.mode).toBe('system')
    expect(theme.resolved).toBe('light')

    theme.hydrate()
    expect(theme.resolved).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    theme.destroy()
  })

  it('does not overwrite the pre-paint data-theme applied by themeInitScript', () => {
    localStorage.setItem('yd-uikit:theme', 'dark')
    document.documentElement.dataset.theme = 'dark'

    expect(themeInitScript()).toContain('yd-uikit:theme')
    const theme = createThemeController()
    // Construction must keep the pre-paint result instead of resetting to light.
    // 构造阶段必须保留首屏绘制前的结果，不得重置为 light。
    expect(document.documentElement.dataset.theme).toBe('dark')

    theme.hydrate()
    expect(document.documentElement.dataset.theme).toBe('dark')
    theme.destroy()
  })

  it('honours applyToDocument: false while still adopting persisted state', () => {
    localStorage.setItem('yd-uikit:theme', 'dark')
    const theme = createThemeController({ applyToDocument: false })

    theme.hydrate()
    expect(theme.mode).toBe('dark')
    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(document.documentElement.style.colorScheme).toBe('')
    theme.destroy()
  })

  it('notifies subscribers only when hydrate changes the snapshot', () => {
    localStorage.setItem('yd-uikit:theme', 'dark')
    const theme = createThemeController()
    const listener = vi.fn()
    theme.subscribe(listener)

    theme.hydrate()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenLastCalledWith({
      mode: 'dark',
      resolved: 'dark',
      density: 'comfortable',
    })

    theme.hydrate()
    expect(listener).toHaveBeenCalledTimes(1)
    theme.destroy()
  })

  it('reattaches cross-tab storage listening when hydrated after destroy', () => {
    const theme = createThemeController()
    theme.hydrate()
    theme.destroy()

    window.dispatchEvent(new StorageEvent('storage', { key: 'yd-uikit:theme', newValue: 'dark' }))
    expect(theme.mode).toBe('system')

    theme.hydrate()
    window.dispatchEvent(new StorageEvent('storage', { key: 'yd-uikit:theme', newValue: 'dark' }))
    expect(theme.mode).toBe('dark')
    theme.destroy()
  })
})