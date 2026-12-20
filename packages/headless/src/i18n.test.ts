/*
 * i18n controller: document language, fallback chain, persistence and cross-tab sync.
 * i18n 控制器：文档语言、回退链、持久化与跨标签页同步。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18nController, ydI18n } from './i18n'

function dispatchStorage(key: string, newValue: string): void {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
}

describe('i18n controller document language', () => {
  beforeEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  afterEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  it('keeps the shared singleton at the documented default without rewriting the host document', () => {
    // navigator.language is en-US in jsdom; detection must stay opt-in.
    // jsdom 中 navigator.language 为 en-US；语言检测必须保持显式开启。
    expect(ydI18n.locale).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('')
  })

  it('applies <html lang> only when a locale is explicitly set', () => {
    document.documentElement.lang = 'fr'
    const i18n = createI18nController({ detect: false, persist: false })

    expect(i18n.locale).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('fr')

    i18n.setLocale('en-US')
    expect(document.documentElement.lang).toBe('en-US')
  })

  it('respects applyDocumentLang: false during explicit switches', () => {
    document.documentElement.lang = 'fr'
    const i18n = createI18nController({
      detect: false,
      persist: false,
      applyDocumentLang: false,
    })

    i18n.setLocale('en-US')
    expect(i18n.locale).toBe('en-US')
    expect(document.documentElement.lang).toBe('fr')
  })
})

describe('i18n controller fallback resolution', () => {
  beforeEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  it('keeps has() aligned with the t() fallback chain', () => {
    const i18n = createI18nController({
      locale: 'fr-FR',
      fallbackLocale: 'fr-FR',
      detect: false,
      persist: false,
      messages: { 'fr-FR': { 'app.title': 'Titre' } },
    })

    // Missing in fr-FR and its fallback, present in built-in en-US.
    // fr-FR 与回退词表都缺失，但内置 en-US 存在。
    expect(i18n.t('common.loading')).toBe('Loading…')
    expect(i18n.has('common.loading')).toBe(true)
    expect(i18n.t('app.title')).toBe('Titre')
    expect(i18n.has('app.title')).toBe(true)
    expect(i18n.t('app.missing')).toBe('app.missing')
    expect(i18n.has('app.missing')).toBe(false)
  })

  it('updates translations when the fallback locale or dictionaries change', () => {
    const i18n = createI18nController({
      locale: 'zh-CN',
      fallbackLocale: 'zh-CN',
      detect: false,
      persist: false,
      messages: {
        'zh-CN': { 'app.title': '标题' },
        'ja-JP': { 'app.fallback_only': 'フォールバック' },
      },
    })
    const listener = vi.fn()
    i18n.subscribe(listener)

    expect(i18n.t('app.fallback_only')).toBe('app.fallback_only')
    i18n.setFallbackLocale('ja-JP')
    expect(i18n.t('app.fallback_only')).toBe('フォールバック')
    expect(i18n.has('app.fallback_only')).toBe(true)
    expect(listener).toHaveBeenLastCalledWith('zh-CN')

    i18n.addMessages('zh-CN', { 'app.dynamic': '动态' })
    expect(i18n.t('app.dynamic')).toBe('动态')
    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('i18n controller persistence', () => {
  beforeEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  afterEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  it('persists explicit switches and mirrors cross-tab storage events', () => {
    const key = 'yd-uikit:test-locale'
    const i18n = createI18nController({ detect: false, storageKey: key })
    const listener = vi.fn()
    i18n.subscribe(listener)

    i18n.setLocale('en-US')
    expect(localStorage.getItem(key)).toBe('en-US')
    expect(document.documentElement.lang).toBe('en-US')

    dispatchStorage(key, 'zh-CN')
    expect(i18n.locale).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(listener).toHaveBeenLastCalledWith('zh-CN')

    i18n.destroy()
  })

  it('ignores storage reads and writes when persist is false', () => {
    const key = 'yd-uikit:test-locale'
    localStorage.setItem(key, 'en-US')
    const i18n = createI18nController({ detect: false, persist: false, storageKey: key })

    expect(i18n.locale).toBe('zh-CN')
    i18n.setLocale('en-US')
    expect(localStorage.getItem(key)).toBe('en-US')

    // The stored value would switch back to zh-CN if the listener were attached.
    // 若监听了存储事件，这里会切回 zh-CN。
    dispatchStorage(key, 'zh-CN')
    expect(i18n.locale).toBe('en-US')
    i18n.destroy()
  })
})

describe('i18n controller hydration', () => {
  beforeEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  afterEach(() => {
    document.documentElement.lang = ''
    localStorage.clear()
  })

  it('ignores persisted locale during construction and adopts it on hydrate', () => {
    const key = 'yd-uikit:hydrate-locale'
    localStorage.setItem(key, 'en-US')
    const i18n = createI18nController({ detect: false, storageKey: key })

    // SSR and the first client render must both start from the documented default.
    // SSR 与客户端首帧必须都从文档约定的默认值开始。
    expect(i18n.locale).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('')

    i18n.hydrate()
    expect(i18n.locale).toBe('en-US')
    expect(i18n.fallback).toBe('en-US')
    expect(document.documentElement.lang).toBe('en-US')
    i18n.destroy()
  })

  it('keeps an explicit locale ahead of the persisted choice', () => {
    const key = 'yd-uikit:explicit-locale'
    localStorage.setItem(key, 'en-US')
    const i18n = createI18nController({ locale: 'zh-CN', detect: false, storageKey: key })

    i18n.hydrate()
    expect(i18n.locale).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    i18n.destroy()
  })

  it('defers browser detection until hydrate and lets a persisted choice win', () => {
    const detected = createI18nController({ detect: true, persist: false })
    // jsdom reports en-US; detection must not run before mount. | jsdom 报告 en-US；检测不得在挂载前运行。
    expect(detected.locale).toBe('zh-CN')
    detected.hydrate()
    expect(detected.locale).toBe('en-US')
    detected.destroy()

    const key = 'yd-uikit:detect-locale'
    localStorage.setItem(key, 'zh-CN')
    const persisted = createI18nController({ detect: true, storageKey: key })
    persisted.hydrate()
    // A stored choice wins even when detection would pick another locale. | 已存储的选择优先于浏览器检测。
    expect(persisted.locale).toBe('zh-CN')
    persisted.destroy()
  })

  it('notifies subscribers only when hydrate changes the active locale', () => {
    const key = 'yd-uikit:notify-locale'
    localStorage.setItem(key, 'en-US')
    const i18n = createI18nController({ detect: false, storageKey: key })
    const listener = vi.fn()
    i18n.subscribe(listener)

    i18n.hydrate()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenLastCalledWith('en-US')

    i18n.hydrate()
    expect(listener).toHaveBeenCalledTimes(1)
    i18n.destroy()
  })
})