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

  it('avoids ambiguous English plurals in count messages', () => {
    const pluralKeys = [
      'common.total',
      'common.count',
      'pagination.total',
      'select.selected_count',
      'table.virtual_hint',
      'table.total_rows',
      'table.selected_rows',
      'log.count',
      'log.new_lines',
      'markdown.words',
      'markdown.characters',
      'transfer.selected',
      'flow.errors',
      'flow.warnings',
      'chat.message_count',
    ] as const
    for (const key of pluralKeys) {
      // A colon label stays grammatical for every count, including one. | 冒号标签对任意数量（含 1）都语法正确。
      expect(enUS[key], `en-US ${key}`).toMatch(/\{(?:count|total)\}/)
      expect(enUS[key], `en-US ${key}`).not.toMatch(/^\{count\} /)
    }
    expect(enUS['flow.confirm_delete']).toBe('Delete selected nodes ({count})?')
  })

  it('localizes Markdown insertion placeholders', () => {
    expect(zhCN['markdown.insert_text']).toBe('文本')
    expect(zhCN['markdown.insert_code']).toBe('代码')
    expect(zhCN['markdown.insert_link']).toBe('链接')
    expect(zhCN['markdown.insert_image']).toBe('图片')
    expect(enUS['markdown.insert_text']).toBe('Text')
    expect(enUS['markdown.insert_code']).toBe('Code')
    expect(enUS['markdown.insert_link']).toBe('Link')
    expect(enUS['markdown.insert_image']).toBe('Image')
  })
})