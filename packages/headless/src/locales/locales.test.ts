/*
 * Built-in locale alignment and default-controller coverage.
 * 内置词表对齐与默认控制器覆盖。
 */
import { describe, expect, it } from 'vitest'
import { createI18nController } from '../i18n'
import { enUS } from './en-US'
import { YD_MESSAGE_KEYS } from './messages'
import { zhCN } from './zh-CN'

describe('built-in locales', () => {
  it('keeps both dictionaries aligned with the shared key list', () => {
    expect(Object.keys(zhCN)).toEqual([...YD_MESSAGE_KEYS])
    expect(Object.keys(enUS)).toEqual([...YD_MESSAGE_KEYS])
    for (const key of YD_MESSAGE_KEYS) {
      expect(zhCN[key], `zh-CN ${key}`).toBeTypeOf('string')
      expect(enUS[key], `en-US ${key}`).toBeTypeOf('string')
      expect(zhCN[key].length, `zh-CN ${key}`).toBeGreaterThan(0)
      expect(enUS[key].length, `en-US ${key}`).toBeGreaterThan(0)
    }
  })

  it('translates both built-in locales through the controller', () => {
    const i18n = createI18nController({ detect: false, persist: false, applyDocumentLang: false })
    expect(i18n.availableLocales).toEqual(['zh-CN', 'en-US'])
    expect(i18n.t('common.loading')).toBe('加载中…')
    i18n.setLocale('en-US')
    expect(i18n.t('common.loading')).toBe('Loading…')
    expect(i18n.t('pagination.page', { page: 2 })).toBe('Page 2')
  })
})