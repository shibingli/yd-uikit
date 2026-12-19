/*
 * React provider size, toast lifecycle and StrictMode recovery tests.
 * React Provider 尺寸、轻提示生命周期与 StrictMode 恢复测试。
 */
import { StrictMode, act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdProvider, useToast, useYdI18n, useYdTheme } from './provider'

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

async function unmountLast(): Promise<void> {
  const entry = mounted.pop()
  if (!entry) return
  await act(async () => entry.root.unmount())
  entry.container.remove()
}

async function rerender(element: ReactElement): Promise<void> {
  const entry = mounted[mounted.length - 1]
  if (!entry) throw new Error('no mounted tree | 没有已挂载的组件树')
  await act(async () => entry.root.render(element))
}

afterEach(async () => {
  while (mounted.length > 0) await unmountLast()
  document.body.innerHTML = ''
  document.documentElement.lang = ''
  localStorage.clear()
  vi.useRealTimers()
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.themeMode
  delete document.documentElement.dataset.density
  document.documentElement.style.colorScheme = ''
})

type ToastApi = ReturnType<typeof useToast>

function ToastProbe({ apiRef }: { apiRef: { current: ToastApi | null } }) {
  apiRef.current = useToast()
  return null
}

function ProviderProbe() {
  const { locale, setLocale } = useYdI18n()
  const { mode, resolved, setMode } = useYdTheme()
  return createElement(
    'div',
    null,
    createElement('span', { id: 'locale-value' }, locale),
    createElement('span', { id: 'mode-value' }, `${mode}:${resolved}`),
    createElement('button', { id: 'set-locale', type: 'button', onClick: () => setLocale('en-US') }, 'locale'),
    createElement('button', { id: 'set-theme', type: 'button', onClick: () => setMode('dark') }, 'theme'),
  )
}

function toastProvider(apiRef: { current: ToastApi | null }): ReactElement {
  return createElement(YdProvider, {
    persist: false,
    locale: 'zh-CN',
    children: createElement(ToastProbe, { apiRef }),
  })
}

function toastElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.yd-toast')
}

function I18nProbe() {
  const { locale, setLocale, t } = useYdI18n()
  return createElement(
    'div',
    null,
    createElement('span', { id: 'save' }, t('common.save')),
    createElement('span', { id: 'custom' }, t('app.title')),
    createElement('span', { id: 'fallback' }, t('app.only')),
    createElement('span', { id: 'locale' }, locale),
    createElement(
      'button',
      { id: 'switch-locale', type: 'button', onClick: () => setLocale('en-US') },
      'switch',
    ),
  )
}

function i18nProvider(
  messages?: Record<string, Record<string, string>>,
  fallbackLocale?: string,
): ReactElement {
  return createElement(YdProvider, {
    persist: false,
    withToasts: false,
    locale: 'zh-CN',
    messages,
    fallbackLocale,
    children: createElement(I18nProbe),
  })
}

describe('YdProvider i18n defaults', () => {
  it('defaults to zh-CN without browser detection and syncs <html lang> on mount', async () => {
    await mount(
      createElement(YdProvider, {
        persist: false,
        withToasts: false,
        children: createElement(I18nProbe),
      }),
    )

    expect(document.querySelector('#save')?.textContent).toBe('保存')
    expect(document.querySelector('#locale')?.textContent).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')

    await act(async () => {
      document.querySelector<HTMLButtonElement>('#switch-locale')?.click()
    })
    expect(document.querySelector('#save')?.textContent).toBe('Save')
    expect(document.querySelector('#locale')?.textContent).toBe('en-US')
    expect(document.documentElement.lang).toBe('en-US')
  })

  it('applies messages and fallbackLocale prop updates without remounting', async () => {
    await mount(
      i18nProvider(
        {
          'zh-CN': { 'app.title': '标题 A' },
          'ja-JP': { 'app.only': 'フォールバック' },
        },
        'en-US',
      ),
    )

    expect(document.querySelector('#custom')?.textContent).toBe('标题 A')
    expect(document.querySelector('#fallback')?.textContent).toBe('app.only')

    await rerender(
      i18nProvider(
        {
          'zh-CN': { 'app.title': '标题 B' },
          'ja-JP': { 'app.only': 'フォールバック' },
        },
        'ja-JP',
      ),
    )
    expect(document.querySelector('#custom')?.textContent).toBe('标题 B')
    expect(document.querySelector('#fallback')?.textContent).toBe('フォールバック')
  })
})

describe('YdProvider in StrictMode', () => {
  it('keeps theme and locale switching working after the simulated remount', async () => {
    await mount(
      createElement(
        StrictMode,
        null,
        createElement(YdProvider, {
          persist: false,
          locale: 'zh-CN',
          themeMode: 'light',
          children: createElement(ProviderProbe),
        }),
      ),
    )
    expect(document.querySelector('#locale-value')?.textContent).toBe('zh-CN')
    expect(document.documentElement.dataset.theme).toBe('light')

    await act(async () => {
      document.querySelector<HTMLButtonElement>('#set-locale')?.click()
    })
    expect(document.querySelector('#locale-value')?.textContent).toBe('en-US')

    await act(async () => {
      document.querySelector<HTMLButtonElement>('#set-theme')?.click()
    })
    expect(document.querySelector('#mode-value')?.textContent).toBe('dark:dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.themeMode).toBe('dark')
  })
})

describe('YdToast viewport', () => {
  it('renders the close button unless dismissible is false and dismisses on click', async () => {
    const apiRef: { current: ToastApi | null } = { current: null }
    await mount(toastProvider(apiRef))

    let stickyId = ''
    await act(async () => {
      stickyId = apiRef.current?.show({ message: 'sticky', duration: 0, dismissible: false }) ?? ''
    })
    expect(toastElement()).not.toBeNull()
    expect(document.querySelector('.yd-toast button')).toBeNull()

    await act(async () => {
      apiRef.current?.dismiss(stickyId)
    })
    expect(toastElement()).toBeNull()

    await act(async () => {
      apiRef.current?.show({ message: 'closable', duration: 0 })
    })
    const close = document.querySelector<HTMLButtonElement>('.yd-toast button')
    expect(close).not.toBeNull()
    await act(async () => {
      close?.click()
    })
    expect(toastElement()).toBeNull()
  })

  it('pauses auto-dismiss while hovered and resumes the remaining time', async () => {
    vi.useFakeTimers()
    const apiRef: { current: ToastApi | null } = { current: null }
    await mount(toastProvider(apiRef))

    await act(async () => {
      apiRef.current?.show({ message: 'hover me', duration: 1000 })
    })
    const toast = toastElement()
    expect(toast).not.toBeNull()

    await act(async () => {
      toast?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: null }))
    })
    await act(async () => {
      vi.advanceTimersByTime(1500)
    })
    expect(toastElement()).not.toBeNull()

    await act(async () => {
      toast?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    })
    await act(async () => {
      vi.advanceTimersByTime(999)
    })
    expect(toastElement()).not.toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(toastElement()).toBeNull()
  })

  it('pauses auto-dismiss while a toast control has keyboard focus', async () => {
    vi.useFakeTimers()
    const apiRef: { current: ToastApi | null } = { current: null }
    await mount(toastProvider(apiRef))

    await act(async () => {
      apiRef.current?.show({ message: 'focus me', duration: 1000 })
    })
    const close = document.querySelector<HTMLButtonElement>('.yd-toast button')
    expect(close).not.toBeNull()

    await act(async () => {
      close?.focus()
    })
    await act(async () => {
      vi.advanceTimersByTime(1500)
    })
    expect(toastElement()).not.toBeNull()

    await act(async () => {
      close?.blur()
    })
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(toastElement()).toBeNull()
  })

  it('clears pending auto-dismiss timers on unmount', async () => {
    vi.useFakeTimers()
    const apiRef: { current: ToastApi | null } = { current: null }
    await mount(toastProvider(apiRef))
    const baseline = vi.getTimerCount()

    await act(async () => {
      apiRef.current?.show({ message: 'cleanup', duration: 5000 })
    })
    expect(vi.getTimerCount()).toBe(baseline + 1)

    await unmountLast()
    expect(vi.getTimerCount()).toBe(baseline)
  })
})